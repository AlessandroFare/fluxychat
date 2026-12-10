/**
 * Trust OS-lite: bulk export of HITL decisions as audit evidence.
 *
 * Reads `hitl_approval_requests` (the same rows the D1 approval store
 * writes) scoped to one project. One row per request: who asked (maker),
 * what tool and input summary, the outcome, who decided (checker), the
 * approval-chain snapshot flags including `policyVersion` when the
 * snapshot carries one, and the request/decision timestamps.
 *
 * The input is exported as a summary truncated to SUMMARY_MAX_CHARS. The
 * full input plus a sealed hash for a single decision already exists at
 * GET /api/hitl/approvals/:id/evidence (hitl-evidence-pack.js); this
 * export is the bulk trail over those same rows, not a per-row seal.
 */

export const HITL_DECISION_EXPORT_MAX_LIMIT = 10000;
export const HITL_INPUT_SUMMARY_MAX_CHARS = 500;

/** Raw DB statuses mapped to the outcome vocabulary of the export. */
export const HITL_OUTCOME_BY_STATUS = {
  approved: "approved",
  denied: "rejected",
  expired: "expired",
  pending: "pending",
  cancelled: "cancelled",
};

/**
 * Normalize a ?status= filter to the stored status, or null for no filter.
 * Accepts the export vocabulary (`rejected`) and the stored one (`denied`).
 * @param {unknown} raw
 * @returns {string | null}
 */
export function normalizeHitlStatusFilter(raw) {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value) return null;
  if (value === "rejected") return "denied";
  if (value === "denied" || value === "approved" || value === "expired" || value === "pending" || value === "cancelled") {
    return value;
  }
  return value;
}

/**
 * Truncated JSON rendering of a tool input, for the summary column.
 * @param {unknown} value parsed tool input (or raw JSON string)
 * @returns {string}
 */
export function summarizeToolInput(value) {
  let text;
  if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value ?? {});
    } catch {
      text = "";
    }
  }
  if (text.length <= HITL_INPUT_SUMMARY_MAX_CHARS) return text;
  return `${text.slice(0, HITL_INPUT_SUMMARY_MAX_CHARS)}...`;
}

function parseJsonObject(raw) {
  if (raw && typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(String(raw ?? "{}"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Map one hitl_approval_requests row to an export record.
 * @param {Record<string, unknown>} row
 * @returns {Record<string, unknown>}
 */
export function hitlDecisionToExportRow(row) {
  const toolInput = parseJsonObject(row.tool_input_json);
  const chain = parseJsonObject(row.approval_chain_snapshot_json);
  const requesterUserId = row.requester_user_id ?? null;
  const decidedBy = row.decided_by ?? null;
  const policyVersion =
    chain.policyVersion ?? toolInput.policyVersion ?? chain.version ?? null;
  return {
    id: row.id,
    projectId: row.project_id,
    roomId: row.room_id,
    agentId: row.agent_id ?? null,
    toolName: row.tool_name,
    toolCallId: row.tool_call_id ?? null,
    runId: row.run_id ?? null,
    inputSummary: summarizeToolInput(toolInput),
    status: row.status,
    outcome: HITL_OUTCOME_BY_STATUS[String(row.status)] ?? row.status,
    requesterUserId,
    decidedBy,
    currentApproverId: row.current_approver_id ?? null,
    makerChecker: chain.makerChecker === true,
    makerIsChecker:
      requesterUserId && decidedBy ? requesterUserId === decidedBy : null,
    policyVersion,
    chainSteps: Array.isArray(chain.steps) ? chain.steps.length : 0,
    decisionNote: row.decision_note ?? null,
    startedAt: row.started_at ?? null,
    createdAt: row.created_at ?? null,
    expiresAt: row.expires_at ?? null,
    decidedAt: row.decided_at ?? null,
  };
}

/**
 * Query decisions for one project, oldest first. The date range applies to
 * COALESCE(decided_at, created_at): a decision belongs to the moment it was
 * decided, a still-pending request to the moment it was created. One extra
 * row is fetched so callers can flag truncation honestly.
 * @param {*} env
 * @param {{ projectId: string, startTime?: string | null, endTime?: string | null, status?: string | null, limit: number }} opts
 * @returns {Promise<{ decisions: Array<Record<string, unknown>>, truncated: boolean }>}
 */
export async function queryHitlDecisions(env, { projectId, startTime, endTime, status, limit }) {
  const statusFilter = normalizeHitlStatusFilter(status);
  let sql = `SELECT * FROM hitl_approval_requests WHERE project_id = ?`;
  const params = /** @type {Array<string | number>} */ ([projectId]);
  if (statusFilter) {
    sql += ` AND status = ?`;
    params.push(statusFilter);
  }
  if (startTime) {
    sql += ` AND COALESCE(decided_at, created_at) >= ?`;
    params.push(startTime);
  }
  if (endTime) {
    sql += ` AND COALESCE(decided_at, created_at) <= ?`;
    params.push(endTime);
  }
  sql += ` ORDER BY created_at ASC LIMIT ?`;
  const cap = Math.min(
    Math.max(1, Math.floor(Number(limit) || HITL_DECISION_EXPORT_MAX_LIMIT)),
    HITL_DECISION_EXPORT_MAX_LIMIT,
  );
  params.push(cap + 1);

  const { results } = await env.DB.prepare(sql).bind(...params).all();
  const rows = results || [];
  const truncated = rows.length > cap;
  return {
    decisions: rows.slice(0, cap).map(hitlDecisionToExportRow),
    truncated,
  };
}

export const HITL_DECISION_CSV_COLUMNS = [
  "id",
  "projectId",
  "roomId",
  "agentId",
  "toolName",
  "toolCallId",
  "runId",
  "inputSummary",
  "status",
  "outcome",
  "requesterUserId",
  "decidedBy",
  "currentApproverId",
  "makerChecker",
  "makerIsChecker",
  "policyVersion",
  "chainSteps",
  "decisionNote",
  "startedAt",
  "createdAt",
  "expiresAt",
  "decidedAt",
];

function csvCell(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @param {Array<Record<string, unknown>>} decisions
 * @returns {string}
 */
export function hitlDecisionsToCsv(decisions) {
  const lines = [HITL_DECISION_CSV_COLUMNS.join(",")];
  for (const row of decisions || []) {
    lines.push(HITL_DECISION_CSV_COLUMNS.map((column) => csvCell(row[column])).join(","));
  }
  return `${lines.join("\n")}\n`;
}
