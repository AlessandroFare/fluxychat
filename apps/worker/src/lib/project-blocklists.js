/**
 * Shareable per-project blocklists. Human-curated named lists of user ids:
 * while a list is active, listed users cannot join the project's rooms or
 * send messages there. No automatic moderation claim: membership changes
 * only through admin create/import/update, and removal is manual.
 */

export const BLOCKLIST_FORMAT = "fluxychat-blocklist/v1";
export const MAX_BLOCKLIST_ENTRIES = 5000;
export const MAX_BLOCKLIST_NAME_LEN = 120;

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

export async function createProjectBlocklist(env, { projectId, name, entries, createdBy, isActive }) {
  const nameCheck = validateBlocklistName(name);
  if (nameCheck.error) return { error: nameCheck.error };
  const entriesCheck = validateBlocklistEntries(entries ?? []);
  if (entriesCheck.error) return { error: entriesCheck.error };
  if (await getByName(env, projectId, nameCheck.name)) {
    return { error: "blocklist_name_exists" };
  }
  const id = `pbl_${generateId().slice(0, 16)}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO project_blocklists (id, project_id, name, entries_json, is_active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
    )
    .run();
  const blocklist = await getProjectBlocklist(env, { projectId, id });
  return { blocklist, created: true };
}

export async function updateProjectBlocklist(env, { projectId, id, name, entries, isActive }) {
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

  await env.DB.prepare(
    `UPDATE project_blocklists
     SET name = ?, entries_json = ?, is_active = ?, updated_at = ?
     WHERE id = ? AND project_id = ?`,
  )
    .bind(nextName, JSON.stringify(nextEntries), nextActive ? 1 : 0, new Date().toISOString(), id, projectId)
    .run();
  return { blocklist: await getProjectBlocklist(env, { projectId, id }) };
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
