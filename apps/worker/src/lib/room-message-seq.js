/**
 * Monotonic per-room message sequence + event log for reconnect resume.
 */

let messageVersioningEnsured = false;

/**
 * Create seq tables if missing. Do not ALTER messages — that races wrangler
 * migrations (0211/0226) and fails with duplicate column name: seq.
 */
export async function ensureMessageVersioningSchema(env) {
  if (!env?.DB || messageVersioningEnsured) return;
  const statements = [
    `CREATE TABLE IF NOT EXISTS room_message_seq (
      project_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      last_seq INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (project_id, room_id)
    )`,
    `CREATE TABLE IF NOT EXISTS room_message_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      message_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE (project_id, room_id, seq)
    )`,
  ];
  for (const sql of statements) {
    try {
      await env.DB.prepare(sql).run();
    } catch {
      /* column or table already exists */
    }
  }
  messageVersioningEnsured = true;
}

function nowIso() {
  return new Date().toISOString();
}

/**
 * Allocate the next seq for a room (atomic upsert).
 * @param {*} env
 * @param {string} projectId
 * @param {string} roomId
 */
export async function allocateRoomMessageSeq(env, projectId, roomId) {
  if (!env?.DB) return null;

  await env.DB.prepare(
    `INSERT INTO room_message_seq (project_id, room_id, last_seq)
     VALUES (?, ?, 1)
     ON CONFLICT(project_id, room_id) DO UPDATE SET last_seq = last_seq + 1`,
  )
    .bind(projectId, roomId)
    .run();

  const row = await env.DB.prepare(
    `SELECT last_seq FROM room_message_seq WHERE project_id = ? AND room_id = ?`,
  )
    .bind(projectId, roomId)
    .first();

  return row?.last_seq ?? null;
}

/**
 * @param {*} env
 * @param {{
 *   projectId: string,
 *   roomId: string,
 *   messageId: number,
 *   eventType: 'create' | 'update' | 'delete',
 *   version: number,
 *   payload: Record<string, unknown>,
 *   seq?: number | null,
 * }} input
 */
export async function recordRoomMessageEvent(env, input) {
  if (!env?.DB) return null;

  const db = env.DB;
  const explicitSeq = input.seq ?? null;
  const createdAt = nowIso();
  const sequenceSubquery =
    "(SELECT last_seq FROM room_message_seq WHERE project_id = ? AND room_id = ?)";

  // The seq counter, the event row and the message stamp are one unit of
  // work: a single D1 batch is one transaction and one round trip.
  const statements = [];
  if (explicitSeq == null) {
    statements.push(
      db
        .prepare(
          `INSERT INTO room_message_seq (project_id, room_id, last_seq)
           VALUES (?, ?, 1)
           ON CONFLICT(project_id, room_id) DO UPDATE SET last_seq = last_seq + 1`,
        )
        .bind(input.projectId, input.roomId),
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO room_message_events
         (project_id, room_id, seq, message_id, event_type, version, payload_json, created_at)
         VALUES (?, ?, ${explicitSeq == null ? sequenceSubquery : "?"}, ?, ?, ?, ?, ?)`,
      )
      .bind(
        input.projectId,
        input.roomId,
        ...(explicitSeq == null ? [input.projectId, input.roomId] : [explicitSeq]),
        input.messageId,
        input.eventType,
        input.version,
        JSON.stringify(input.payload ?? {}),
        createdAt,
      ),
  );

  if (input.eventType === "create" || input.eventType === "update") {
    statements.push(
      db
        .prepare(
          `UPDATE messages SET seq = COALESCE(seq, ${
            explicitSeq == null ? sequenceSubquery : "?"
          }), version = ? WHERE id = ? AND project_id = ? AND room_id = ?`,
        )
        .bind(
          ...(explicitSeq == null ? [input.projectId, input.roomId] : [explicitSeq]),
          input.version,
          input.messageId,
          input.projectId,
          input.roomId,
        ),
    );
  }

  if (explicitSeq == null) {
    statements.push(
      db
        .prepare(
          "SELECT last_seq FROM room_message_seq WHERE project_id = ? AND room_id = ?",
        )
        .bind(input.projectId, input.roomId),
    );
  }

  if (typeof db.batch === "function") {
    const results = await db.batch(statements);
    const seq =
      explicitSeq ?? results[results.length - 1]?.results?.[0]?.last_seq ?? null;
    return { seq, version: input.version, createdAt };
  }

  // Non-D1 binding (test doubles): no batch, run the same statements in order.
  for (const statement of statements) {
    await statement.run();
  }
  const seq = explicitSeq ?? (await getRoomCurrentSeq(env, input.projectId, input.roomId));
  return { seq, version: input.version, createdAt };
}

/**
 * Replay events with seq > afterSeq for WS resume.
 * @param {*} env
 * @param {{ projectId: string, roomId: string, afterSeq?: number, limit?: number }} input
 */
export async function getRoomMessageEventsSince(env, input) {
  if (!env?.DB) return { events: [], lastSeq: 0 };

  const afterSeq = Math.max(0, Number(input.afterSeq) || 0);
  const limit = Math.min(Math.max(Number(input.limit) || 200, 1), 500);

  const { results } = await env.DB.prepare(
    `SELECT seq, message_id, event_type, version, payload_json, created_at
     FROM room_message_events
     WHERE project_id = ? AND room_id = ? AND seq > ?
     ORDER BY seq ASC LIMIT ?`,
  )
    .bind(input.projectId, input.roomId, afterSeq, limit)
    .all();

  const events = (results || []).map((row) => ({
    seq: row.seq,
    messageId: row.message_id,
    eventType: row.event_type,
    version: row.version,
    createdAt: row.created_at,
    payload: parsePayload(row.payload_json),
  }));

  const lastSeq = events.length ? events[events.length - 1].seq : afterSeq;
  return { events, lastSeq };
}

/**
 * @param {*} env
 * @param {string} projectId
 * @param {string} roomId
 */
export async function getRoomMessageVersions(env, input) {
  if (!env?.DB) return [];
  const messageId = Number(input.messageId);
  if (!Number.isFinite(messageId) || messageId < 1) return [];
  const { results } = await env.DB.prepare(
    `SELECT seq, message_id, event_type, version, payload_json, created_at
     FROM room_message_events
     WHERE project_id = ? AND room_id = ? AND message_id = ?
     ORDER BY seq ASC`,
  )
    .bind(input.projectId, input.roomId, messageId)
    .all();
  return (results || []).map((row) => ({
    seq: row.seq,
    messageId: row.message_id,
    eventType: row.event_type,
    version: row.version,
    createdAt: row.created_at,
    payload: parsePayload(row.payload_json),
  }));
}

export async function getRoomCurrentSeq(env, projectId, roomId) {
  if (!env?.DB) return 0;
  const row = await env.DB.prepare(
    `SELECT last_seq FROM room_message_seq WHERE project_id = ? AND room_id = ?`,
  )
    .bind(projectId, roomId)
    .first();
  return row?.last_seq ?? 0;
}

function parsePayload(raw) {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
