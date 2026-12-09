/**
 * One Durable Object per project-scoped stream path.
 * Implements the storage half of the Durable Streams protocol (create, append,
 * close, catch-up read, head, delete). The Worker route owns auth, long-poll
 * and SSE; the object stays responsive because it never blocks on a read.
 */

import {
  MAX_STREAM_APPEND_BYTES,
  MAX_STREAM_READ_BYTES,
  MAX_STREAM_READ_MESSAGES,
  formatStreamOffset,
  isJsonContentType,
  isStreamClosedHeader,
  normalizeContentType,
  parseJsonAppend,
  parseJsonInitial,
  parseProducerHeaders,
  parseReadOffset,
  streamEtag,
  validateExpiresAt,
  validateTtl,
} from "../lib/durable-streams.js";

const META_DDL = `CREATE TABLE IF NOT EXISTS stream_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  content_type TEXT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  ttl_seconds INTEGER,
  expires_at INTEGER,
  last_seq TEXT,
  closed_by TEXT
)`;

const MESSAGES_DDL = `CREATE TABLE IF NOT EXISTS stream_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
)`;

const PRODUCERS_DDL = `CREATE TABLE IF NOT EXISTS stream_producers (
  producer_id TEXT PRIMARY KEY,
  epoch INTEGER NOT NULL,
  last_seq INTEGER NOT NULL
)`;

const META_COLUMNS =
  "content_type, closed, created_at, ttl_seconds, expires_at, last_seq, closed_by";

/** Offset-addressed chunks are immutable, so catch-up reads can be cached. */
const CATCH_UP_CACHE_CONTROL = "private, max-age=60, stale-while-revalidate=300";

export class StreamDurableObject {
  /**
   * @param {DurableObjectState} state
   * @param {Record<string, unknown>} env
   */
  constructor(state, env) {
    this.state = state;
    this.env = env;
    /** @type {SqlStorage|null} */
    this.sql = null;
  }

  ensureSchema() {
    if (this.sql) return this.sql;
    const sql = this.state.storage.sql;
    sql.exec(META_DDL);
    sql.exec(MESSAGES_DDL);
    sql.exec(PRODUCERS_DDL);
    this.sql = sql;
    return sql;
  }

  /**
   * @param {Request} request
   * @returns {Promise<Response>}
   */
  async fetch(request) {
    const sql = this.ensureSchema();
    const now = Date.now();
    switch (request.method) {
      case "PUT":
        return this.handleCreate(sql, request, now);
      case "POST":
        return this.handleAppend(sql, request, now);
      case "GET":
        return this.handleRead(sql, new URL(request.url), request, now);
      case "HEAD":
        return this.handleHead(sql, now);
      case "DELETE":
        return this.handleDelete(sql);
      default:
        return textResponse(405, "method_not_allowed");
    }
  }

  /** @param {SqlStorage} sql */
  readMeta(sql) {
    const row = sql
      .exec(`SELECT ${META_COLUMNS} FROM stream_meta WHERE id = 1`)
      .toArray()[0];
    if (!row) return null;
    return {
      contentType: String(row.content_type),
      closed: Number(row.closed) === 1,
      createdAt: Number(row.created_at),
      ttlSeconds: row.ttl_seconds == null ? null : Number(row.ttl_seconds),
      expiresAt: row.expires_at == null ? null : Number(row.expires_at),
      lastSeq: row.last_seq == null ? null : String(row.last_seq),
      closedBy: row.closed_by == null ? null : String(row.closed_by),
    };
  }

  /**
   * Read meta, drop an expired stream, and optionally slide the TTL window.
   * @param {SqlStorage} sql
   * @param {number} now
   * @param {{ touch?: boolean }} [options]
   */
  loadMeta(sql, now, options = {}) {
    const meta = this.readMeta(sql);
    if (!meta) return null;
    if (meta.expiresAt != null && now > meta.expiresAt) {
      this.wipe(sql);
      return null;
    }
    if (options.touch && meta.ttlSeconds != null) {
      meta.expiresAt = now + meta.ttlSeconds * 1000;
      sql.exec(
        "UPDATE stream_meta SET expires_at = ? WHERE id = 1",
        meta.expiresAt,
      );
    }
    return meta;
  }

  /** @param {SqlStorage} sql */
  wipe(sql) {
    sql.exec("DELETE FROM stream_messages");
    sql.exec("DELETE FROM stream_producers");
    sql.exec("DELETE FROM stream_meta");
  }

  /** @param {SqlStorage} sql */
  tailSeq(sql) {
    const row = sql
      .exec("SELECT MAX(seq) AS seq FROM stream_messages")
      .toArray()[0];
    return row?.seq == null ? 0 : Number(row.seq);
  }

  /**
   * @param {SqlStorage} sql
   * @param {Uint8Array} bytes
   * @param {number} now
   */
  insertMessage(sql, bytes, now) {
    sql.exec(
      "INSERT INTO stream_messages (data, created_at) VALUES (?, ?)",
      bytes,
      now,
    );
    const row = sql
      .exec("SELECT last_insert_rowid() AS seq")
      .toArray()[0];
    return Number(row?.seq) || 0;
  }

  /**
   * @param {SqlStorage} sql
   * @param {number} status
   * @param {object} meta
   */
  metaResponse(sql, status, meta) {
    const headers = new Headers({
      "Content-Type": meta.contentType,
      "Stream-Next-Offset": formatStreamOffset(this.tailSeq(sql)),
      "Cache-Control": "no-store",
    });
    if (meta.ttlSeconds != null) headers.set("Stream-TTL", String(meta.ttlSeconds));
    if (meta.expiresAt != null) {
      headers.set("Stream-Expires-At", new Date(meta.expiresAt).toISOString());
    }
    if (meta.closed) headers.set("Stream-Closed", "true");
    return new Response(null, { status, headers });
  }

  /**
   * @param {SqlStorage} sql
   * @param {Request} request
   * @param {number} now
   */
  async handleCreate(sql, request, now) {
    const contentType = normalizeContentType(request.headers.get("Content-Type"));
    const ttl = validateTtl(request.headers.get("Stream-TTL"));
    if (!ttl.ok) return textResponse(400, "invalid_ttl");
    const expires = validateExpiresAt(request.headers.get("Stream-Expires-At"));
    if (!expires.ok) return textResponse(400, "invalid_expires_at");
    if (ttl.value != null && expires.value != null) {
      return textResponse(400, "ttl_and_expires_at_conflict");
    }
    const closed = isStreamClosedHeader(request.headers.get("Stream-Closed"));
    const body = new Uint8Array(await request.arrayBuffer());
    if (body.byteLength > MAX_STREAM_APPEND_BYTES) {
      return textResponse(413, "payload_too_large");
    }

    const existing = this.loadMeta(sql, now);
    if (existing) {
      // TTL streams store a sliding deadline in expires_at, so the config
      // comparison uses ttl_seconds for them and expires_at only for
      // absolute-expiry streams.
      const matches =
        existing.contentType === contentType &&
        existing.ttlSeconds === ttl.value &&
        (ttl.value != null || existing.expiresAt === expires.value) &&
        existing.closed === closed;
      if (!matches) return textResponse(409, "conflict");
      if (ttl.value != null) {
        // A successful idempotent PUT is still a write: slide the TTL window.
        existing.expiresAt = now + ttl.value * 1000;
        sql.exec(
          "UPDATE stream_meta SET expires_at = ? WHERE id = 1",
          existing.expiresAt,
        );
      }
      return this.metaResponse(sql, 200, existing);
    }

    let messages = [];
    if (body.byteLength > 0) {
      if (isJsonContentType(contentType)) {
        const parsed = parseJsonInitial(new TextDecoder().decode(body));
        if (!parsed.ok) return textResponse(400, parsed.error);
        messages = parsed.messages;
      } else {
        messages = [body];
      }
    }

    sql.exec(
      `INSERT INTO stream_meta (id, content_type, closed, created_at, ttl_seconds, expires_at, last_seq, closed_by)
       VALUES (1, ?, ?, ?, ?, ?, NULL, NULL)`,
      contentType,
      closed ? 1 : 0,
      now,
      ttl.value,
      expires.value ?? (ttl.value != null ? now + ttl.value * 1000 : null),
    );
    for (const message of messages) {
      this.insertMessage(sql, encodeMessage(message), now);
    }
    const meta = this.readMeta(sql);
    return this.metaResponse(sql, 201, meta);
  }

  /**
   * @param {SqlStorage} sql
   * @param {Request} request
   * @param {number} now
   */
  async handleAppend(sql, request, now) {
    const meta = this.loadMeta(sql, now, { touch: true });
    if (!meta) return textResponse(404, "not_found");

    const body = new Uint8Array(await request.arrayBuffer());
    if (body.byteLength > MAX_STREAM_APPEND_BYTES) {
      return textResponse(413, "payload_too_large");
    }
    const hasBody = body.byteLength > 0;
    const closeRequested = isStreamClosedHeader(request.headers.get("Stream-Closed"));
    const producer = parseProducerHeaders(request.headers);
    const producerTuple =
      producer.present && !producer.error
        ? `${producer.id}:${producer.epoch}:${producer.seq}`
        : null;

    if (meta.closed) {
      if (!hasBody && closeRequested) {
        return this.appendResponse(sql, 204, meta, { closed: true });
      }
      if (producerTuple && meta.closedBy === producerTuple) {
        return this.appendResponse(sql, 204, meta, {
          closed: true,
          producer: producer.present ? producer : undefined,
        });
      }
      return this.appendResponse(sql, 409, meta, { closed: true });
    }

    if (!hasBody && !closeRequested) return textResponse(400, "empty_body");

    if (hasBody) {
      const rawContentType = request.headers.get("Content-Type");
      if (!rawContentType) return textResponse(400, "content_type_required");
      if (normalizeContentType(rawContentType) !== meta.contentType) {
        return textResponse(409, "content_type_mismatch");
      }
    }

    if (producer.error) return textResponse(400, producer.error);
    if (producer.present) {
      const state = this.readProducer(sql, producer.id);
      const currentEpoch = state?.epoch ?? 0;
      const lastSeq = state?.lastSeq ?? -1;
      if (producer.epoch < currentEpoch) {
        return producerResponse(403, { epoch: currentEpoch });
      }
      if (producer.epoch > currentEpoch) {
        if (producer.seq !== 0) return textResponse(400, "epoch_must_start_at_seq_0");
      } else if (producer.seq <= lastSeq) {
        return this.appendResponse(sql, 204, meta, { producer });
      } else if (producer.seq > lastSeq + 1) {
        return producerResponse(409, {
          expectedSeq: lastSeq + 1,
          receivedSeq: producer.seq,
        });
      }
    }

    const streamSeq = request.headers.get("Stream-Seq");
    if (hasBody && streamSeq != null) {
      if (meta.lastSeq != null && streamSeq <= meta.lastSeq) {
        return textResponse(409, "sequence_regression");
      }
    }

    let messages = [];
    if (hasBody) {
      if (isJsonContentType(meta.contentType)) {
        const parsed = parseJsonAppend(new TextDecoder().decode(body));
        if (!parsed.ok) return textResponse(400, parsed.error);
        messages = parsed.messages;
      } else {
        messages = [body];
      }
    }

    for (const message of messages) {
      this.insertMessage(sql, encodeMessage(message), now);
    }
    if (producer.present) {
      sql.exec(
        `INSERT INTO stream_producers (producer_id, epoch, last_seq) VALUES (?, ?, ?)
         ON CONFLICT(producer_id) DO UPDATE SET epoch = excluded.epoch, last_seq = excluded.last_seq`,
        producer.id,
        producer.epoch,
        producer.seq,
      );
    }
    if (streamSeq != null) {
      sql.exec("UPDATE stream_meta SET last_seq = ? WHERE id = 1", streamSeq);
    }
    if (closeRequested) {
      sql.exec(
        "UPDATE stream_meta SET closed = 1, closed_by = ? WHERE id = 1",
        producerTuple,
      );
    }

    const updated = this.readMeta(sql);
    return this.appendResponse(
      sql,
      producer.present ? 200 : 204,
      updated,
      {
        closed: updated.closed,
        producer: producer.present ? producer : undefined,
      },
    );
  }

  /** @param {SqlStorage} sql @param {string} producerId */
  readProducer(sql, producerId) {
    const row = sql
      .exec(
        "SELECT epoch, last_seq FROM stream_producers WHERE producer_id = ?",
        producerId,
      )
      .toArray()[0];
    if (!row) return null;
    return { epoch: Number(row.epoch), lastSeq: Number(row.last_seq) };
  }

  /**
   * @param {SqlStorage} sql
   * @param {number} status
   * @param {object} meta
   * @param {{ closed?: boolean, producer?: { epoch: number, seq: number } }} [options]
   */
  appendResponse(sql, status, meta, options = {}) {
    const headers = new Headers({
      "Stream-Next-Offset": formatStreamOffset(this.tailSeq(sql)),
      "Cache-Control": "no-store",
    });
    if (options.closed) headers.set("Stream-Closed", "true");
    if (options.producer) {
      headers.set("Producer-Epoch", String(options.producer.epoch));
      headers.set("Producer-Seq", String(options.producer.seq));
    }
    return new Response(null, { status, headers });
  }

  /**
   * @param {SqlStorage} sql
   * @param {URL} url
   * @param {Request} request
   * @param {number} now
   */
  handleRead(sql, url, request, now) {
    const meta = this.loadMeta(sql, now, { touch: true });
    if (!meta) return textResponse(404, "not_found");
    const parsed = parseReadOffset(url.searchParams.get("offset"));
    if (!parsed.ok) return textResponse(400, "invalid_offset");

    const tail = this.tailSeq(sql);
    const isJson = isJsonContentType(meta.contentType);
    if (parsed.kind === "tail") {
      const headers = new Headers({
        "Content-Type": meta.contentType,
        "Stream-Next-Offset": formatStreamOffset(tail),
        "Stream-Up-To-Date": "true",
        "Cache-Control": "no-store",
      });
      if (meta.closed) headers.set("Stream-Closed", "true");
      return new Response(isJson ? "[]" : null, { status: 200, headers });
    }

    const start = parsed.kind === "start" ? 0 : parsed.seq;
    if (start > tail) return textResponse(400, "offset_beyond_tail");

    const rows = sql
      .exec(
        "SELECT seq, data FROM stream_messages WHERE seq > ? ORDER BY seq LIMIT ?",
        start,
        MAX_STREAM_READ_MESSAGES,
      )
      .toArray();

    let next = start;
    let body;
    if (isJson) {
      // Same byte cap as the binary branch: stop before the payload grows
      // past MAX_STREAM_READ_BYTES (always keep at least one message).
      const texts = [];
      let total = 0;
      for (const row of rows) {
        const bytes = toBytes(row.data);
        if (texts.length > 0 && total + bytes.byteLength > MAX_STREAM_READ_BYTES) break;
        texts.push(new TextDecoder().decode(bytes));
        total += bytes.byteLength;
        next = Number(row.seq);
      }
      body = `[${texts.join(",")}]`;
    } else {
      const chunks = [];
      let total = 0;
      for (const row of rows) {
        const bytes = toBytes(row.data);
        if (chunks.length > 0 && total + bytes.byteLength > MAX_STREAM_READ_BYTES) break;
        chunks.push(bytes);
        total += bytes.byteLength;
        next = Number(row.seq);
      }
      body = concatBytes(chunks);
    }

    const upToDate = next === tail;
    const closed = meta.closed && upToDate;
    const etag = streamEtag(
      formatStreamOffset(start),
      formatStreamOffset(next),
      closed,
      meta.createdAt,
    );
    const ifNoneMatch = request.headers.get("If-None-Match");
    if (ifNoneMatch && ifNoneMatch === etag) {
      const headers = new Headers({
        ETag: etag,
        "Stream-Next-Offset": formatStreamOffset(next),
        "Cache-Control": CATCH_UP_CACHE_CONTROL,
      });
      if (upToDate) headers.set("Stream-Up-To-Date", "true");
      if (closed) headers.set("Stream-Closed", "true");
      return new Response(null, { status: 304, headers });
    }
    const headers = new Headers({
      "Content-Type": meta.contentType,
      "Stream-Next-Offset": formatStreamOffset(next),
      ETag: etag,
      "Cache-Control": CATCH_UP_CACHE_CONTROL,
    });
    if (upToDate) headers.set("Stream-Up-To-Date", "true");
    if (closed) headers.set("Stream-Closed", "true");
    return new Response(body, { status: 200, headers });
  }

  /** @param {SqlStorage} sql @param {number} now */
  handleHead(sql, now) {
    const meta = this.loadMeta(sql, now);
    if (!meta) return textResponse(404, "not_found");
    return this.metaResponse(sql, 200, meta);
  }

  /** @param {SqlStorage} sql */
  handleDelete(sql) {
    if (!this.readMeta(sql)) return textResponse(404, "not_found");
    this.wipe(sql);
    return new Response(null, { status: 204 });
  }
}

/** @param {string|Uint8Array} message */
function encodeMessage(message) {
  return typeof message === "string" ? new TextEncoder().encode(message) : message;
}

/** @param {ArrayBuffer|Uint8Array|number[]|string|null|undefined} value */
function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return new Uint8Array(value);
  if (typeof value === "string") return new TextEncoder().encode(value);
  return new Uint8Array(0);
}

/** @param {Uint8Array[]} chunks */
function concatBytes(chunks) {
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0];
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** @param {number} status @param {string} message */
function textResponse(status, message) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** @param {number} status @param {{ epoch?: number, expectedSeq?: number, receivedSeq?: number }} headers */
function producerResponse(status, headers) {
  const out = new Headers();
  if (headers.epoch != null) out.set("Producer-Epoch", String(headers.epoch));
  if (headers.expectedSeq != null) {
    out.set("Producer-Expected-Seq", String(headers.expectedSeq));
  }
  if (headers.receivedSeq != null) {
    out.set("Producer-Received-Seq", String(headers.receivedSeq));
  }
  return new Response(null, { status, headers: out });
}
