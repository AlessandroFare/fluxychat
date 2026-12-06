/**
 * Durable Streams protocol helpers (https://github.com/durable-streams/durable-streams).
 * Offsets are opaque to clients; we mint zero-padded sequence numbers so the
 * protocol's lexicographic ordering and our integer storage agree.
 */

export const DEFAULT_STREAM_CONTENT_TYPE = "application/octet-stream";
export const STREAM_OFFSET_DIGITS = 16;
export const MAX_STREAM_APPEND_BYTES = 8 * 1024 * 1024;
export const MAX_STREAM_READ_MESSAGES = 500;
export const MAX_STREAM_READ_BYTES = 1024 * 1024;

const CURSOR_EPOCH_MS = Date.UTC(2024, 9, 9);
const CURSOR_INTERVAL_MS = 20_000;

/** @param {number} seq */
export function formatStreamOffset(seq) {
  const n = Number.isSafeInteger(seq) && seq > 0 ? seq : 0;
  return String(n).padStart(STREAM_OFFSET_DIGITS, "0");
}

/**
 * @param {string|null|undefined} raw
 * @returns {{ ok: true, kind: "start"|"tail"|"seq", seq: number } | { ok: false }}
 */
export function parseReadOffset(raw) {
  if (raw == null || raw === "") return { ok: true, kind: "start", seq: 0 };
  if (raw === "-1") return { ok: true, kind: "start", seq: 0 };
  if (raw === "now") return { ok: true, kind: "tail", seq: 0 };
  if (!/^\d{1,16}$/.test(raw)) return { ok: false };
  const seq = Number(raw);
  if (!Number.isSafeInteger(seq) || seq < 0) return { ok: false };
  return { ok: true, kind: "seq", seq };
}

/** @param {string|null|undefined} value */
export function normalizeContentType(value) {
  const raw = String(value || "").split(";")[0].trim().toLowerCase();
  return raw || DEFAULT_STREAM_CONTENT_TYPE;
}

/** @param {string|null|undefined} contentType */
export function isJsonContentType(contentType) {
  return normalizeContentType(contentType) === "application/json";
}

/** @param {string|null|undefined} contentType */
export function isTextContentType(contentType) {
  const ct = normalizeContentType(contentType);
  return ct.startsWith("text/") || ct === "application/json";
}

/** @param {string|null|undefined} value */
export function isStreamClosedHeader(value) {
  return String(value || "").toLowerCase() === "true";
}

/**
 * Parse a JSON append body. The protocol flattens exactly one array level and
 * rejects an empty array (a no-op with no meaning).
 * @param {string} rawText
 * @returns {{ ok: true, messages: string[] } | { ok: false, error: string }}
 */
export function parseJsonAppend(rawText) {
  const parsed = parseJsonBody(rawText);
  if (!parsed.ok) return parsed;
  if (parsed.messages.length === 0) return { ok: false, error: "empty_array" };
  return parsed;
}

/**
 * Parse a JSON stream body (PUT initial content). An empty array is a valid
 * way to create an empty stream.
 * @param {string} rawText
 * @returns {{ ok: true, messages: string[] } | { ok: false, error: string }}
 */
export function parseJsonInitial(rawText) {
  return parseJsonBody(rawText);
}

/** @param {string} rawText */
function parseJsonBody(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  return { ok: true, messages: items.map((item) => JSON.stringify(item)) };
}

/**
 * @param {string|null|undefined} value
 * @returns {{ ok: true, value: number|null } | { ok: false }}
 */
export function validateTtl(value) {
  if (value == null) return { ok: true, value: null };
  if (!/^(0|[1-9]\d*)$/.test(String(value))) return { ok: false };
  const seconds = Number(value);
  if (!Number.isSafeInteger(seconds)) return { ok: false };
  return { ok: true, value: seconds };
}

/**
 * @param {string|null|undefined} value
 * @returns {{ ok: true, value: number|null } | { ok: false }}
 */
export function validateExpiresAt(value) {
  if (value == null) return { ok: true, value: null };
  const ms = Date.parse(String(value));
  if (!Number.isFinite(ms)) return { ok: false };
  return { ok: true, value: ms };
}

/**
 * Producer headers MUST all be present or all absent.
 * @param {Headers} headers
 * @returns {{ present: false } | { present: true, error: string } | { present: true, id: string, epoch: number, seq: number }}
 */
export function parseProducerHeaders(headers) {
  const id = headers.get("Producer-Id");
  const epochRaw = headers.get("Producer-Epoch");
  const seqRaw = headers.get("Producer-Seq");
  if (id == null && epochRaw == null && seqRaw == null) return { present: false };
  if (id == null || epochRaw == null || seqRaw == null) {
    return { present: true, error: "producer_headers_incomplete" };
  }
  if (!id) return { present: true, error: "producer_id_empty" };
  if (!/^(0|[1-9]\d*)$/.test(epochRaw) || !/^(0|[1-9]\d*)$/.test(seqRaw)) {
    return { present: true, error: "producer_headers_invalid" };
  }
  const epoch = Number(epochRaw);
  const seq = Number(seqRaw);
  if (!Number.isSafeInteger(epoch) || !Number.isSafeInteger(seq)) {
    return { present: true, error: "producer_headers_invalid" };
  }
  return { present: true, id, epoch, seq };
}

/**
 * CDN-collapsing cursor: interval number since a fixed epoch. If a client
 * echoes a cursor at or ahead of the current interval, advance it.
 * @param {string|null|undefined} provided
 * @param {number} [now]
 */
export function streamCursor(provided, now = Date.now()) {
  const interval = Math.floor((now - CURSOR_EPOCH_MS) / CURSOR_INTERVAL_MS);
  const n = Number(provided);
  if (provided && Number.isFinite(n) && n >= interval) {
    return String(interval + 1 + Math.floor(Math.random() * 3600));
  }
  return String(interval);
}

/**
 * @param {string} start
 * @param {string} end
 * @param {boolean} closed
 * @param {number} createdAt
 */
export function streamEtag(start, end, closed, createdAt) {
  return `"${createdAt}:${start}:${end}:${closed ? "c" : "o"}"`;
}
