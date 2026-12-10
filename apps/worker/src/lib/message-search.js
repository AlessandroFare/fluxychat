import { canAccessRoom } from "./room-access.js";
import { getRoomEncryptionMode } from "./confidential-rooms.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function isProjectWideSearchRole(roles) {
  if (!Array.isArray(roles)) return false;
  return roles.some((r) => r === "owner" || r === "admin" || r === "moderator");
}
export { isProjectWideSearchRole };

export function sanitizeFtsQuery(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (trimmed.length > 200) return trimmed.slice(0, 200);
  return trimmed.replace(/[^\p{L}\p{N}\s"'_-]/gu, " ").replace(/\s+/g, " ").trim();
}

const FTS_OPERATORS = new Set(["AND", "OR", "NOT", "NEAR"]);

/**
 * Audit F-91: sanitizeFtsQuery kept `"` which starts an FTS5 phrase — one
 * unbalanced quote made D1 throw a syntax error (surfaced as a 500). Build a
 * MATCH string from quoted terms so the syntax is always valid.
 */
export function toFtsMatchQuery(sanitized) {
  const terms = String(sanitized || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 16);
  if (!terms.length) return "";
  return terms
    .map((term) => {
      const bare = term.replace(/"/g, "");
      if (FTS_OPERATORS.has(bare.toUpperCase())) return bare.toUpperCase();
      return bare ? `"${bare}"` : null;
    })
    .filter(Boolean)
    .join(" ");
}

export async function searchMessages(env, input) {
  const q = toFtsMatchQuery(sanitizeFtsQuery(input.query));
  if (!q) {
    return { ok: false, error: "query_required" };
  }

  const limit = Math.min(
    Math.max(Number(input.limit || DEFAULT_LIMIT), 1),
    MAX_LIMIT,
  );

  if (input.roomId) {
    const allowed = await canAccessRoom(
      env,
      {
        projectId: input.projectId,
        userId: input.userId,
        roles: input.roles,
      },
      input.roomId,
    );
    if (!allowed) {
      return { ok: false, error: "forbidden", status: 403 };
    }
  }

  // Confidential rooms never surface in global search (their FTS rows are
  // excluded by migration 0270; this filter also covers pre-0270 indexed
  // rows and any cache drift). The filter needs rooms.encryption_mode, so
  // a pre-0269 database retries the same query without it (fail-open).
  // A room-targeted search may still return metadata rows for members of
  // that room, but with ciphertext content/snippet blanked below.
  const runQuery = async (excludeConfidential) => {
    const params = [];
    let sql = `
    SELECT m.id, m.room_id, m.user_id, m.content, m.created_at,
      snippet(messages_fts, 0, '[[', ']]', '…', 24) AS snippet
    FROM messages_fts
    JOIN messages m ON m.id = messages_fts.rowid
  `;
    if (excludeConfidential) {
      sql += `
      JOIN rooms rmode ON rmode.id = m.room_id AND rmode.project_id = m.project_id
    `;
    }
    const modeFilter = excludeConfidential
      ? " AND (rmode.encryption_mode IS NULL OR rmode.encryption_mode <> 'confidential')"
      : "";

    if (input.roomId) {
      sql += `
      WHERE messages_fts MATCH ?
        AND m.project_id = ?
        AND m.room_id = ?
        AND m.deleted_at IS NULL
    `;
      params.push(q, input.projectId, input.roomId);
    } else if (isProjectWideSearchRole(input.roles)) {
      sql += `
      WHERE messages_fts MATCH ?
        AND m.project_id = ?
        AND m.deleted_at IS NULL
    `;
      sql += modeFilter;
      params.push(q, input.projectId);
    } else {
      sql += `
      JOIN room_members rm ON rm.room_id = m.room_id AND rm.user_id = ?
      WHERE messages_fts MATCH ?
        AND m.project_id = ?
        AND m.deleted_at IS NULL
    `;
      sql += modeFilter;
      params.push(input.userId, q, input.projectId);
    }

    if (input.from) {
      sql += " AND m.created_at >= ?";
      params.push(input.from);
    }
    if (input.to) {
      sql += " AND m.created_at < ?";
      params.push(input.to);
    }

    sql += " ORDER BY m.created_at DESC LIMIT ?";
    params.push(limit);

    return env.DB.prepare(sql).bind(...params).all();
  };

  let rows;
  try {
    rows = await runQuery(!input.roomId);
  } catch (err) {
    if (input.roomId || !String(err?.message || err || "").includes("encryption_mode")) throw err;
    rows = await runQuery(false);
  }

  let roomIsConfidential = false;
  if (input.roomId) {
    const { found, mode } = await getRoomEncryptionMode(env, input.projectId, input.roomId);
    roomIsConfidential = found && mode === "confidential";
  }

  const results = (rows.results || []).map((row) => ({
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    content: roomIsConfidential ? "" : row.content,
    createdAt: row.created_at,
    snippet: roomIsConfidential ? "" : row.snippet || row.content,
  }));

  return { ok: true, results, query: q };
}
