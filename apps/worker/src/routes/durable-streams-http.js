/**
 * Durable Streams protocol surface.
 *
 * A stream is addressed at `/durable-streams/<path>` and scoped to the
 * authenticated project. The Durable Object owns ordered storage; this route
 * owns auth, long-poll, SSE and CORS. Protocol:
 * https://github.com/durable-streams/durable-streams
 */

import { pickRouteDeps } from "./route-http-deps.js";
import { isGuestOnlyAuth } from "../lib/guest-auth.js";
import {
  isJsonContentType,
  isTextContentType,
  streamCursor,
} from "../lib/durable-streams.js";

const PREFIX = "/durable-streams/";
const LONG_POLL_MS = 20_000;
const SSE_MAX_MS = 55_000;
const POLL_MS = 300;

/**
 * @param {Request} request
 * @param {URL} url
 * @param {Record<string, unknown>} h
 * @returns {Promise<Response|null>}
 */
export async function dispatchDurableStreamsRoutes(request, url, h) {
  const path = url.pathname;
  if (!path.startsWith("/durable-streams/")) return null;

  const { env, corsHeaders, json, verifyJwtAndGetContext } = pickRouteDeps(h, [
    "env",
    "corsHeaders",
    "json",
    "verifyJwtAndGetContext",
  ]);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
  if (!auth) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  let streamPath;
  try {
    streamPath = decodeURIComponent(path.slice(PREFIX.length));
  } catch {
    return json({ error: "invalid_stream_path" }, { status: 400 });
  }
  const pathError = validateStreamPath(streamPath);
  if (pathError) {
    return json({ error: pathError }, { status: pathError === "reserved" ? 501 : 400 });
  }

  const write = request.method !== "GET" && request.method !== "HEAD";
  if (write && isGuestOnlyAuth(auth)) {
    return json({ error: "forbidden" }, { status: 403 });
  }

  if (!env.STREAM || typeof env.STREAM.idFromName !== "function") {
    return json({ error: "durable_streams_unavailable" }, { status: 503 });
  }

  const live = url.searchParams.get("live");
  if (request.method === "GET" && live === "long-poll") {
    return longPoll(request, url, env, auth.projectId, streamPath, corsHeaders);
  }
  if (request.method === "GET" && live === "sse") {
    return sse(request, url, env, auth.projectId, streamPath, corsHeaders);
  }
  if (live) {
    return json({ error: "invalid_live_mode" }, { status: 400 });
  }

  return forward(request, url, env, auth.projectId, streamPath, corsHeaders);
}

/** @param {string} streamPath */
function validateStreamPath(streamPath) {
  if (!streamPath || streamPath.length > 512) return "invalid_stream_path";
  if (streamPath.includes("\\") || /[\u0000-\u001f\u007f]/.test(streamPath)) {
    return "invalid_stream_path";
  }
  const segments = streamPath.split("/");
  if (segments.some((segment) => segment === ".." || segment === ".")) {
    return "invalid_stream_path";
  }
  if (segments[0] === "__ds") return "reserved";
  return null;
}

/**
 * @param {Record<string, unknown>} env
 * @param {string} projectId
 * @param {string} streamPath
 * @param {string} method
 * @param {Headers} headers
 * @param {ArrayBuffer|null} body
 * @param {string} [query]
 */
function callStreamDo(env, projectId, streamPath, method, headers, body, query = "") {
  const stub = env.STREAM.get(env.STREAM.idFromName(`${projectId}\n${streamPath}`));
  const forwarded = new Headers(headers);
  for (const name of [
    "host",
    "content-length",
    "accept-encoding",
    "connection",
    "transfer-encoding",
  ]) {
    forwarded.delete(name);
  }
  const init = { method, headers: forwarded };
  if (body && (method === "PUT" || method === "POST")) init.body = body;
  return stub.fetch(`https://stream.internal/stream${query}`, init);
}

/**
 * @param {Request} request
 * @param {URL} url
 * @param {Record<string, unknown>} env
 * @param {string} projectId
 * @param {string} streamPath
 * @param {Record<string, string>} corsHeaders
 */
async function forward(request, url, env, projectId, streamPath, corsHeaders) {
  const body =
    request.method === "PUT" || request.method === "POST"
      ? await request.arrayBuffer()
      : null;
  const res = await callStreamDo(
    env,
    projectId,
    streamPath,
    request.method,
    request.headers,
    body,
    url.search,
  );
  const headers = new Headers(res.headers);
  if (request.method === "PUT" && res.status === 201) {
    headers.set("Location", url.toString());
  }
  addCors(headers, corsHeaders);
  return new Response(res.body, { status: res.status, headers });
}

/**
 * @param {Request} request
 * @param {URL} url
 * @param {Record<string, unknown>} env
 * @param {string} projectId
 * @param {string} streamPath
 * @param {Record<string, string>} corsHeaders
 */
async function longPoll(request, url, env, projectId, streamPath, corsHeaders) {
  const offset = url.searchParams.get("offset");
  if (!offset) {
    return new Response("offset_required", { status: 400, headers: corsHeaders });
  }
  const cursor = streamCursor(url.searchParams.get("cursor"));
  const deadline = Date.now() + LONG_POLL_MS;
  const headers = liveHeaders(request);
  let current = offset;

  try {
    while (true) {
      if (request.signal?.aborted) {
        return new Response(null, { status: 204, headers: corsHeaders });
      }
      const res = await callStreamDo(
        env,
        projectId,
        streamPath,
        "GET",
        headers,
        null,
        `?offset=${encodeURIComponent(current)}`,
      );
      if (res.status !== 200 && res.status !== 304) {
        const out = new Headers(res.headers);
        addCors(out, corsHeaders);
        return new Response(res.body, { status: res.status, headers: out });
      }

      const contentType = res.headers.get("Content-Type") || "";
      const body = new Uint8Array(await res.arrayBuffer());
      const next = res.headers.get("Stream-Next-Offset") || current;
      const closed = res.headers.get("Stream-Closed") === "true";
      const hasData = isJsonContentType(contentType)
        ? jsonArrayLength(body) > 0
        : body.byteLength > 0;

      if (hasData) {
        const headers = new Headers(res.headers);
        headers.set("Stream-Cursor", cursor);
        headers.set("Cache-Control", "no-store");
        addCors(headers, corsHeaders);
        return new Response(body, { status: 200, headers });
      }

      if (closed || Date.now() >= deadline) {
        const headers = new Headers({
          "Stream-Next-Offset": next,
          "Stream-Up-To-Date": "true",
          "Cache-Control": "no-store",
        });
        if (closed) {
          headers.set("Stream-Closed", "true");
        } else {
          headers.set("Stream-Cursor", cursor);
        }
        addCors(headers, corsHeaders);
        return new Response(null, { status: 204, headers });
      }

      current = next;
      await sleep(POLL_MS);
    }
  } catch {
    // The client disconnected or the stream object request was aborted;
    // there is no one left to answer.
    return new Response(null, { status: 204, headers: corsHeaders });
  }
}

/**
 * @param {Request} request
 * @param {URL} url
 * @param {Record<string, unknown>} env
 * @param {string} projectId
 * @param {string} streamPath
 * @param {Record<string, string>} corsHeaders
 */
async function sse(request, url, env, projectId, streamPath, corsHeaders) {
  const offset = url.searchParams.get("offset");
  if (!offset) {
    return new Response("offset_required", { status: 400, headers: corsHeaders });
  }
  const cursor = streamCursor(url.searchParams.get("cursor"));
  const first = await readStreamChunk(
    env,
    projectId,
    streamPath,
    liveHeaders(request),
    offset,
  );
  if (!first.ok) {
    return new Response(first.body, {
      status: first.status,
      headers: corsHeaders,
    });
  }

  const encoder = new TextEncoder();
  let stopped = false;
  const stream = new ReadableStream({
    async start(controller) {
      let chunk = first;
      let sentUpToDate = false;
      const deadline = Date.now() + SSE_MAX_MS;

      try {
        while (!stopped && !request.signal.aborted && Date.now() < deadline) {
          if (chunk.data) {
            controller.enqueue(encoder.encode(sseFrame("data", chunk.data)));
            sentUpToDate = false;
          }
          if (chunk.data || chunk.closed || (chunk.upToDate && !sentUpToDate)) {
            const control = { streamNextOffset: chunk.next };
            if (!chunk.closed) control.streamCursor = cursor;
            if (chunk.upToDate) control.upToDate = true;
            if (chunk.closed) control.streamClosed = true;
            controller.enqueue(
              encoder.encode(sseFrame("control", JSON.stringify(control))),
            );
            sentUpToDate = chunk.upToDate;
          }
          if (chunk.closed) {
            controller.close();
            return;
          }
          if (!chunk.data) await sleep(POLL_MS);
          if (stopped || request.signal.aborted || Date.now() >= deadline) break;
          chunk = await readStreamChunk(
            env,
            projectId,
            streamPath,
            liveHeaders(request),
            chunk.next,
          );
          if (!chunk.ok) break;
        }
        controller.close();
      } catch {
        try {
          controller.close();
        } catch {
          // already closed by the consumer
        }
      }
    },
    cancel() {
      stopped = true;
    },
  });

  const headers = new Headers({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  });
  if (!isTextContentType(first.contentType)) {
    headers.set("stream-sse-data-encoding", "base64");
  }
  addCors(headers, corsHeaders);
  return new Response(stream, { status: 200, headers });
}

/**
 * One catch-up read from the stream object, normalised for SSE/long-poll.
 * @param {Record<string, unknown>} env
 * @param {string} projectId
 * @param {string} streamPath
 * @param {Headers} headers
 * @param {string} offset
 */
async function readStreamChunk(env, projectId, streamPath, headers, offset) {
  const res = await callStreamDo(
    env,
    projectId,
    streamPath,
    "GET",
    headers,
    null,
    `?offset=${encodeURIComponent(offset)}`,
  );
  if (res.status !== 200 && res.status !== 304) {
    return {
      ok: false,
      status: res.status,
      body: await res.text(),
    };
  }
  const contentType = res.headers.get("Content-Type") || "";
  const next = res.headers.get("Stream-Next-Offset") || offset;
  const closed = res.headers.get("Stream-Closed") === "true";
  const upToDate = res.headers.has("Stream-Up-To-Date");
  let data = "";
  if (isJsonContentType(contentType)) {
    const text = await res.text();
    try {
      const items = JSON.parse(text);
      if (Array.isArray(items) && items.length > 0) data = JSON.stringify(items);
    } catch {
      // A malformed body is not valid stream data; skip it.
    }
  } else {
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > 0) {
      data = isTextContentType(contentType)
        ? new TextDecoder().decode(bytes)
        : encodeBase64(bytes);
    }
  }
  return { ok: true, contentType, next, closed, upToDate, data };
}

/** @param {Record<string, string>} target @param {Record<string, string>} corsHeaders */
function addCors(target, corsHeaders) {
  for (const [key, value] of Object.entries(corsHeaders || {})) {
    target.set(key, value);
  }
}

/** Live reads are not cache revalidations, so never forward If-None-Match. */
function liveHeaders(request) {
  const headers = new Headers(request.headers);
  headers.delete("If-None-Match");
  return headers;
}

/** @param {Uint8Array} body */
function jsonArrayLength(body) {
  if (body.byteLength === 0) return 0;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(body));
    return Array.isArray(parsed) ? parsed.length : 1;
  } catch {
    return 1;
  }
}

/** @param {string} event @param {string} data */
function sseFrame(event, data) {
  const lines = String(data).split(/\r?\n/);
  return `event: ${event}\n${lines.map((line) => `data: ${line}`).join("\n")}\n\n`;
}

/** @param {Uint8Array} bytes */
function encodeBase64(bytes) {
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** @param {number} ms */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
