/**
 * Shareable per-project blocklists. Human-curated named lists of user ids:
 * while a list is active, listed users cannot join the project's rooms or
 * send messages there. No automatic moderation claim: membership changes
 * only through admin create/import/update, a manual refresh, or the
 * scheduled refresh of a source URL an admin explicitly subscribed to.
 */

import { assertSafeOutboundUrl, safeOutboundFetch } from "./url-ssrf.js";
import { isExplicitDevEnv } from "./runtime-env.js";

export const BLOCKLIST_FORMAT = "fluxychat-blocklist/v1";
export const MAX_BLOCKLIST_ENTRIES = 5000;
export const MAX_BLOCKLIST_NAME_LEN = 120;
export const MAX_BLOCKLIST_SOURCE_BYTES = 256 * 1024;
export const BLOCKLIST_SOURCE_TIMEOUT_MS = 5000;
export const BLOCKLIST_REFRESH_MIN_AGE_MS = 60 * 60 * 1000;
export const BLOCKLIST_REFRESH_BATCH_LIMIT = 10;

const MAX_BLOCKLIST_SOURCE_URL_LEN = 2048;
const MAX_FETCH_ERROR_LEN = 512;
const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function truncateFetchError(message) {
  return String(message || "source_fetch_failed").slice(0, MAX_FETCH_ERROR_LEN);
}

const USER_ID_RE = /^[A-Za-z0-9_:\-.@/]{1,128}$/;

function generateId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function validateBlocklistName(name) {
  if (typeof name !== "string") return { error: "name_required" };
  const trimmed = name.trim();
  if (!trimmed) return { error: "name_required" };
  if (trimmed.length > MAX_BLOCKLIST_NAME_LEN) return { error: "name_too_long" };
  return { name: trimmed };
}

/**
 * Validate and dedupe an entries payload.
 * @returns {{ entries: string[] } | { error: string }}
 */
export function validateBlocklistEntries(entries) {
  if (!Array.isArray(entries)) return { error: "entries_must_be_array" };
  const seen = new Set();
  const clean = [];
  for (const entry of entries) {
    if (typeof entry !== "string" || !USER_ID_RE.test(entry)) {
      return { error: `invalid_user_id:${String(entry).slice(0, 64)}` };
    }
    if (seen.has(entry)) continue;
    seen.add(entry);
    clean.push(entry);
  }
  if (clean.length > MAX_BLOCKLIST_ENTRIES) {
    return {
      error: `blocklist_too_many_entries: max ${MAX_BLOCKLIST_ENTRIES}, got ${clean.length}`,
    };
  }
  return { entries: clean };
}

/**
 * Validate a subscription source URL. HTTPS only; plain HTTP is accepted
 * solely for a loopback host in an explicit dev/test env, and every URL
 * must still pass the SSRF guard (private ranges blocked, operator
 * allowlist honoured when env carries it). `undefined` means "leave
 * unchanged" for updates; null or blank clears the subscription.
 * @returns {{ sourceUrl: string | null | undefined } | { error: string }}
 */
export function validateBlocklistSourceUrl(raw, env) {
  if (raw === undefined) return { sourceUrl: undefined };
  if (raw === null) return { sourceUrl: null };
  if (typeof raw !== "string") return { error: "source_url_invalid" };
  const trimmed = raw.trim();
  if (!trimmed) return { sourceUrl: null };
  if (trimmed.length > MAX_BLOCKLIST_SOURCE_URL_LEN) {
    return { error: "source_url_too_long" };
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return { error: "source_url_invalid" };
  }
  if (url.username || url.password) {
    return { error: "source_url_credentials_not_allowed" };
  }
  if (url.protocol === "http:") {
    const host = url.hostname.toLowerCase();
    if (!LOCALHOST_HOSTS.has(host) || !isExplicitDevEnv(env)) {
      return { error: "source_url_https_required" };
    }
  } else if (url.protocol !== "https:") {
    return { error: "source_url_https_required" };
  }
  try {
    assertSafeOutboundUrl(url.toString(), env);
  } catch {
    return { error: "source_url_ssrf_blocked" };
  }
  return { sourceUrl: url.toString() };
}

/**
 * Parse a fetched source document. Accepted shapes only: a
 * fluxychat-blocklist/v1 JSON document (its name is ignored, the local
 * list keeps its own) or a plain text list with one user id per line
 * (blank lines and `#` comments ignored). Anything else is rejected
 * without touching stored entries.
 * @returns {{ entries: string[] } | { error: string }}
 */
export function parseBlocklistSourceText(text) {
  if (typeof text !== "string" || !text.trim()) return { error: "source_empty" };
  const trimmed = text.trim();
  const first = trimmed[0];
  if (first === "{" || first === "[") {
    let payload;
    try {
      payload = JSON.parse(trimmed);
    } catch {
      return { error: "invalid_blocklist_source_json" };
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { error: "unsupported_blocklist_format:array" };
    }
    if (payload.format !== BLOCKLIST_FORMAT) {
      return {
        error: `unsupported_blocklist_format:${String(payload.format ?? "").slice(0, 64)}`,
      };
    }
    return validateBlocklistEntries(payload.entries);
  }
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  if (!lines.length) return { error: "source_empty" };
  return validateBlocklistEntries(lines);
}

/**
 * Fetch and parse a subscription source through the SSRF-guarded
 * outbound fetch (manual redirects re-validated per hop by the helper),
 * with a short timeout and a 256KB body cap.
 * @returns {Promise<{ entries: string[] } | { error: string }>}
 */
export async function fetchBlocklistSource(env, sourceUrl, fetchImpl) {
  const checked = validateBlocklistSourceUrl(sourceUrl, env);
  if (checked.error) return { error: checked.error };
  if (!checked.sourceUrl) return { error: "source_url_missing" };

  let response;
  try {
    const doFetch = fetchImpl || safeOutboundFetch;
    response = await doFetch(
      checked.sourceUrl,
      {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain;q=0.9",
          "User-Agent": "FluxyChat-Blocklist-Subscriptions/1.0",
        },
        signal: AbortSignal.timeout(BLOCKLIST_SOURCE_TIMEOUT_MS),
      },
      env,
    );
  } catch (err) {
    return { error: truncateFetchError(err?.message) };
  }
  if (!response?.ok) {
    return { error: truncateFetchError(`source_http_${response?.status ?? "unknown"}`) };
  }
  const contentLength = Number(response.headers?.get?.("content-length") || 0);
  if (contentLength > MAX_BLOCKLIST_SOURCE_BYTES) {
    return { error: `source_too_large: max ${MAX_BLOCKLIST_SOURCE_BYTES} bytes` };
  }
  let text;
  try {
    text = await response.text();
  } catch {
    return { error: "source_fetch_failed" };
  }
  if (new TextEncoder().encode(String(text)).length > MAX_BLOCKLIST_SOURCE_BYTES) {
    return { error: `source_too_large: max ${MAX_BLOCKLIST_SOURCE_BYTES} bytes` };
  }
  const parsed = parseBlocklistSourceText(String(text));
  if (parsed.error) return { error: truncateFetchError(parsed.error) };
  return { entries: parsed.entries };
}

function parseEntries(entriesJson) {
  try {
    const parsed = JSON.parse(entriesJson || "[]");
    return Array.isArray(parsed) ? parsed.filter((e) => typeof e === "string") : [];
  } catch {
    return [];
  }
}

function mapRow(row) {
  const entries = parseEntries(row.entries_json);
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    entries,
    entryCount: entries.length,
    isActive: row.is_active === 1,
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sourceUrl: row.source_url || null,
    lastFetchedAt: row.last_fetched_at || null,
    lastFetchError: row.last_fetch_error || null,
  };
}

export async function listProjectBlocklists(env, projectId) {
  const rows = await env.DB.prepare(
    "SELECT * FROM project_blocklists WHERE project_id = ? ORDER BY created_at DESC",
  )
    .bind(projectId)
    .all();
  return (rows.results || []).map(mapRow);
}

/** Scoped to the caller's project: a foreign id reads as not found. */
export async function getProjectBlocklist(env, { projectId, id }) {
  const row = await env.DB.prepare(
    "SELECT * FROM project_blocklists WHERE id = ? AND project_id = ?",
  )
    .bind(id, projectId)
    .first();
  return row ? mapRow(row) : null;
}

async function getByName(env, projectId, name) {
  const row = await env.DB.prepare(
    "SELECT * FROM project_blocklists WHERE project_id = ? AND name = ?",
  )
    .bind(projectId, name)
    .first();
  return row ? mapRow(row) : null;
}

/**
 * Persist one fetch attempt. Success replaces entries wholesale and
 * clears the error; failure leaves entries_json untouched (the last
 * good list stays active) and records the truncated error. Either way
 * last_fetched_at advances to the attempt time, which is what throttles
 * the scheduled refresh to at most once per hour per list.
 */
async function recordSourceFetchOutcome(env, { projectId, id, fetchResult }) {
  const now = new Date().toISOString();
  if (fetchResult.entries) {
    await env.DB.prepare(
      `UPDATE project_blocklists
       SET entries_json = ?, last_fetched_at = ?, last_fetch_error = NULL, updated_at = ?
       WHERE id = ? AND project_id = ?`,
    )
      .bind(JSON.stringify(fetchResult.entries), now, now, id, projectId)
      .run();
  } else {
    await env.DB.prepare(
      `UPDATE project_blocklists
       SET last_fetched_at = ?, last_fetch_error = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`,
    )
      .bind(now, truncateFetchError(fetchResult.error), now, id, projectId)
      .run();
  }
  return fetchResult.error
    ? { attempted: true, ok: false, error: truncateFetchError(fetchResult.error) }
    : { attempted: true, ok: true, error: null };
}

async function attemptSourceFetch(env, { projectId, id, sourceUrl, fetchImpl }) {
  const fetchResult = await fetchBlocklistSource(env, sourceUrl, fetchImpl);
  return recordSourceFetchOutcome(env, { projectId, id, fetchResult });
}

export async function createProjectBlocklist(env, { projectId, name, entries, createdBy, isActive, sourceUrl, fetchImpl }) {
  const nameCheck = validateBlocklistName(name);
  if (nameCheck.error) return { error: nameCheck.error };
  const entriesCheck = validateBlocklistEntries(entries ?? []);
  if (entriesCheck.error) return { error: entriesCheck.error };
  const sourceCheck = validateBlocklistSourceUrl(sourceUrl, env);
  if (sourceCheck.error) return { error: sourceCheck.error };
  const initialSourceUrl = sourceCheck.sourceUrl ?? null;
  if (await getByName(env, projectId, nameCheck.name)) {
    return { error: "blocklist_name_exists" };
  }
  const id = `pbl_${generateId().slice(0, 16)}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO project_blocklists (id, project_id, name, entries_json, is_active, created_by, created_at, updated_at, source_url, last_fetched_at, last_fetch_error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      projectId,
      nameCheck.name,
      JSON.stringify(entriesCheck.entries),
      isActive === false ? 0 : 1,
      createdBy || null,
      now,
      now,
      initialSourceUrl,
      null,
      null,
    )
    .run();
  let sourceFetch = null;
  if (initialSourceUrl) {
    sourceFetch = await attemptSourceFetch(env, { projectId, id, sourceUrl: initialSourceUrl, fetchImpl });
  }
  const blocklist = await getProjectBlocklist(env, { projectId, id });
  return { blocklist, created: true, sourceFetch };
}

export async function updateProjectBlocklist(env, { projectId, id, name, entries, isActive, sourceUrl, fetchImpl }) {
  const existing = await getProjectBlocklist(env, { projectId, id });
  if (!existing) return { error: "blocklist_not_found" };

  let nextName = existing.name;
  if (name !== undefined) {
    const nameCheck = validateBlocklistName(name);
    if (nameCheck.error) return { error: nameCheck.error };
    nextName = nameCheck.name;
    const clash = await getByName(env, projectId, nextName);
    if (clash && clash.id !== id) return { error: "blocklist_name_exists" };
  }
  let nextEntries = existing.entries;
  if (entries !== undefined) {
    const entriesCheck = validateBlocklistEntries(entries);
    if (entriesCheck.error) return { error: entriesCheck.error };
    nextEntries = entriesCheck.entries;
  }
  const nextActive =
    isActive === undefined ? existing.isActive : Boolean(isActive);

  const sourceCheck = validateBlocklistSourceUrl(sourceUrl, env);
  if (sourceCheck.error) return { error: sourceCheck.error };
  const nextSourceUrl = sourceUrl === undefined ? existing.sourceUrl : sourceCheck.sourceUrl;
  const sourceChanged = sourceUrl !== undefined && nextSourceUrl !== existing.sourceUrl;
  const nextFetchedAt = sourceChanged ? null : existing.lastFetchedAt;
  const nextFetchError = sourceChanged ? null : existing.lastFetchError;

  await env.DB.prepare(
    `UPDATE project_blocklists
     SET name = ?, entries_json = ?, is_active = ?, source_url = ?, last_fetched_at = ?, last_fetch_error = ?, updated_at = ?
     WHERE id = ? AND project_id = ?`,
  )
    .bind(
      nextName,
      JSON.stringify(nextEntries),
      nextActive ? 1 : 0,
      nextSourceUrl,
      nextFetchedAt,
      nextFetchError,
      new Date().toISOString(),
      id,
      projectId,
    )
    .run();

  let sourceFetch = null;
  if (sourceChanged && nextSourceUrl) {
    sourceFetch = await attemptSourceFetch(env, { projectId, id, sourceUrl: nextSourceUrl, fetchImpl });
  }
  return { blocklist: await getProjectBlocklist(env, { projectId, id }), sourceFetch };
}

/** Manual refresh: refetch the subscribed source now, whatever its age. */
export async function refreshProjectBlocklist(env, { projectId, id, fetchImpl }) {
  const existing = await getProjectBlocklist(env, { projectId, id });
  if (!existing) return { error: "blocklist_not_found" };
  if (!existing.sourceUrl) return { error: "blocklist_no_source_url", blocklist: existing };
  const sourceFetch = await attemptSourceFetch(env, {
    projectId,
    id,
    sourceUrl: existing.sourceUrl,
    fetchImpl,
  });
  return { blocklist: await getProjectBlocklist(env, { projectId, id }), sourceFetch };
}

/**
 * Scheduled refresh: subscribed lists whose last fetch attempt is at
 * least one hour old (or that were never fetched), oldest first, up to
 * the batch cap. Fail-open per list: one bad source never stops the
 * remaining lists in the tick.
 */
export async function refreshDueProjectBlocklists(env, { now = new Date(), limit, fetchImpl } = {}) {
  const batchLimit = Math.min(
    Math.max(Number(limit) || BLOCKLIST_REFRESH_BATCH_LIMIT, 1),
    100,
  );
  const cutoff = new Date(now.getTime() - BLOCKLIST_REFRESH_MIN_AGE_MS).toISOString();
  let rows;
  try {
    rows = await env.DB.prepare(
      `SELECT * FROM project_blocklists
       WHERE source_url IS NOT NULL AND source_url <> ''
         AND (last_fetched_at IS NULL OR last_fetched_at < ?)
       ORDER BY last_fetched_at ASC
       LIMIT ?`,
    )
      .bind(cutoff, batchLimit)
      .all();
  } catch {
    // Pre-migration (0273 pending) or unreadable table: nothing due.
    return { attempted: 0, updated: 0, failed: 0, errors: [] };
  }
  let attempted = 0;
  let updated = 0;
  let failed = 0;
  const errors = [];
  for (const row of rows?.results || []) {
    attempted += 1;
    const mapped = mapRow(row);
    try {
      const result = await refreshProjectBlocklist(env, {
        projectId: mapped.projectId,
        id: mapped.id,
        fetchImpl,
      });
      if (result.error) {
        failed += 1;
        errors.push({ id: mapped.id, error: result.error });
      } else if (result.sourceFetch?.ok) {
        updated += 1;
      } else {
        failed += 1;
        errors.push({ id: mapped.id, error: result.sourceFetch?.error || "source_fetch_failed" });
      }
    } catch (err) {
      failed += 1;
      errors.push({ id: mapped.id, error: truncateFetchError(err?.message) });
    }
  }
  return { attempted, updated, failed, errors };
}

export async function deleteProjectBlocklist(env, { projectId, id }) {
  const result = await env.DB.prepare(
    "DELETE FROM project_blocklists WHERE id = ? AND project_id = ?",
  )
    .bind(id, projectId)
    .run();
  if (!result.meta?.changes) return { error: "blocklist_not_found" };
  return { deleted: true };
}

export function buildBlocklistExport(blocklist) {
  return {
    format: BLOCKLIST_FORMAT,
    name: blocklist.name,
    exportedAt: new Date().toISOString(),
    entries: blocklist.entries,
  };
}

/**
 * Validate an import payload in the export format. Strict on format and
 * entries; `name` may be overridden by the caller when the payload has none.
 */
export function validateBlocklistImport(payload, nameOverride) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "invalid_import_payload" };
  }
  if (payload.format !== BLOCKLIST_FORMAT) {
    return { error: `unsupported_blocklist_format:${String(payload.format ?? "").slice(0, 64)}` };
  }
  const nameCheck = validateBlocklistName(nameOverride ?? payload.name);
  if (nameCheck.error) return { error: nameCheck.error };
  const entriesCheck = validateBlocklistEntries(payload.entries);
  if (entriesCheck.error) return { error: entriesCheck.error };
  return { name: nameCheck.name, entries: entriesCheck.entries };
}

/** Idempotent by name: re-importing the same file updates entries in place. */
export async function importProjectBlocklist(env, { projectId, payload, name, createdBy }) {
  const checked = validateBlocklistImport(payload, name);
  if (checked.error) return { error: checked.error };
  const existing = await getByName(env, projectId, checked.name);
  const now = new Date().toISOString();
  if (existing) {
    await env.DB.prepare(
      `UPDATE project_blocklists SET entries_json = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`,
    )
      .bind(JSON.stringify(checked.entries), now, existing.id, projectId)
      .run();
    return {
      blocklist: await getProjectBlocklist(env, { projectId, id: existing.id }),
      created: false,
    };
  }
  const id = `pbl_${generateId().slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO project_blocklists (id, project_id, name, entries_json, is_active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
  )
    .bind(id, projectId, checked.name, JSON.stringify(checked.entries), createdBy || null, now, now)
    .run();
  return {
    blocklist: await getProjectBlocklist(env, { projectId, id }),
    created: true,
  };
}

/**
 * True when userId is in any active blocklist of the project. Fails open
 * when the table is absent (pre-migration deploy order) or unreadable.
 */
export async function isUserProjectBlocklisted(env, projectId, userId) {
  if (!env?.DB || !projectId || !userId) return false;
  try {
    const rows = await env.DB.prepare(
      "SELECT entries_json FROM project_blocklists WHERE project_id = ? AND is_active = 1 LIMIT 100",
    )
      .bind(projectId)
      .all();
    for (const row of rows.results || []) {
      if (parseEntries(row.entries_json).includes(userId)) return true;
    }
    return false;
  } catch {
    return false;
  }
}
