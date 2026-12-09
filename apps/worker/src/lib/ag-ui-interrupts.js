/**
 * AG-UI interrupts (Phase 2): a durable pointer for every tool call that
 * paused a run, plus the pure helpers shared by the runtime, the HTTP route
 * and the event mapper. Approvals are not duplicated here: an approval
 * interrupt references hitl_approval_requests and the HITL decision stays the
 * single source of truth (maker-checker and policy re-run on resume).
 */
import { logError } from "./worker-log.js";

/** Client-tool interrupts expire unless the HITL chain gives an earlier bound. */
export const AG_UI_INTERRUPT_TTL_SECONDS = 900;

/** Resume payload accepted for an approval interrupt. */
export const APPROVAL_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    decision: { type: "string", enum: ["approve", "deny"] },
    note: { type: "string" },
  },
  required: ["decision"],
};

const TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_CLIENT_TOOLS = 64;
const MAX_TOOL_SCHEMA_CHARS = 32_768;

export function safeParseJson(value, fallback = null) {
  if (value == null) return fallback;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return fallback;
  }
}

/**
 * Merge AG-UI client tools into the server tool set. A client tool never
 * shadows a server tool of the same name (server wins), and malformed or
 * oversized definitions are dropped rather than trusted.
 */
export function mergeClientTools(serverTools, clientTools) {
  const tools = Array.isArray(serverTools) ? [...serverTools] : [];
  const names = new Set(
    tools.map((tool) => String(tool?.function?.name || tool?.name || "")).filter(Boolean),
  );
  const clientToolNames = new Set();
  const accepted = [];
  let schemaChars = 0;
  const input = Array.isArray(clientTools) ? clientTools.slice(0, MAX_CLIENT_TOOLS) : [];
  for (const raw of input) {
    const name = typeof raw?.name === "string" ? raw.name.trim() : "";
    if (!name || !TOOL_NAME_PATTERN.test(name)) continue;
    if (names.has(name) || clientToolNames.has(name)) continue;
    const parameters =
      raw?.parameters && typeof raw.parameters === "object" && !Array.isArray(raw.parameters)
        ? raw.parameters
        : { type: "object", properties: {} };
    let serialized = "";
    try {
      serialized = JSON.stringify(parameters);
    } catch {
      continue;
    }
    if (schemaChars + serialized.length > MAX_TOOL_SCHEMA_CHARS) continue;
    schemaChars += serialized.length;
    clientToolNames.add(name);
    accepted.push({
      type: "function",
      function: {
        name,
        description: String(raw?.description || "").slice(0, 1024),
        parameters,
      },
    });
  }
  return { tools: [...tools, ...accepted], clientToolNames };
}

/** The AG-UI interrupt event for one stored row. */
export function interruptRowToAgUi(row) {
  if (!row) return null;
  const kind = row.kind === "approval" ? "approval" : "client_tool";
  const toolName = String(row.tool_name || "tool");
  return {
    id: row.id,
    reason: "tool_call",
    message:
      kind === "approval"
        ? `Tool "${toolName}" requires human approval`
        : `Client tool "${toolName}" must run on the client`,
    toolCallId: row.tool_call_id,
    ...(kind === "approval" ? { responseSchema: APPROVAL_RESPONSE_SCHEMA } : {}),
    metadata: {
      kind,
      runId: row.run_id,
      ...(row.approval_request_id ? { approvalRequestId: row.approval_request_id } : {}),
      ...(row.agent_id ? { agentId: row.agent_id } : {}),
    },
  };
}

/**
 * Validate a resume payload against the small JSON-schema subset stored on an
 * interrupt (approval interrupts). Client-tool interrupts store no schema and
 * accept any JSON payload.
 */
export function validatePayloadAgainstSchema(payload, schema) {
  if (!schema || typeof schema !== "object") return { ok: true };
  if (schema.type !== "object") return { ok: true };
  const value = payload == null ? {} : payload;
  if (typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "payload_not_object" };
  }
  for (const key of Array.isArray(schema.required) ? schema.required : []) {
    if (!(key in value)) return { ok: false, error: `payload_missing_${key}` };
  }
  const properties = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
  for (const [key, prop] of Object.entries(properties)) {
    if (!(key in value) || !prop || typeof prop !== "object") continue;
    const field = value[key];
    if (prop.type === "string" && typeof field !== "string") {
      return { ok: false, error: `payload_invalid_${key}` };
    }
    if (prop.type === "number" && typeof field !== "number") {
      return { ok: false, error: `payload_invalid_${key}` };
    }
    if (prop.type === "boolean" && typeof field !== "boolean") {
      return { ok: false, error: `payload_invalid_${key}` };
    }
    if (Array.isArray(prop.enum) && !prop.enum.includes(field)) {
      return { ok: false, error: `payload_invalid_${key}` };
    }
  }
  return { ok: true };
}

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    room_id: row.room_id,
    thread_id: row.thread_id,
    run_id: row.run_id,
    agent_id: row.agent_id ?? null,
    tool_call_id: row.tool_call_id,
    tool_name: row.tool_name,
    tool_input_json: row.tool_input_json ?? "{}",
    kind: row.kind ?? "client_tool",
    client_owned: Number(row.client_owned) === 1,
    approval_request_id: row.approval_request_id ?? null,
    response_schema_json: row.response_schema_json ?? null,
    status: row.status,
    resume_payload_json: row.resume_payload_json ?? null,
    resume_run_id: row.resume_run_id ?? null,
    decided_by: row.decided_by ?? null,
    decided_at: row.decided_at ?? null,
    expires_at: row.expires_at ?? null,
    created_at: row.created_at,
  };
}

/**
 * D1 store for open interrupts. Every query is tenant-scoped by project_id;
 * the status transition is a conditional UPDATE so two concurrent resumes
 * cannot both win.
 */
export function createAgUiInterruptStore(env) {
  return {
    async create(entry) {
      const id = entry.id || crypto.randomUUID();
      const now = new Date().toISOString();
      const expiresAt =
        entry.expiresAt ||
        new Date(Date.now() + AG_UI_INTERRUPT_TTL_SECONDS * 1000).toISOString();
      await env.DB.prepare(
        `INSERT INTO ag_ui_interrupts (
          id, project_id, room_id, thread_id, run_id, agent_id, tool_call_id, tool_name,
          tool_input_json, kind, client_owned, approval_request_id, response_schema_json,
          status, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
        .bind(
          id,
          entry.projectId,
          entry.roomId,
          entry.threadId,
          entry.runId,
          entry.agentId ?? null,
          entry.toolCallId,
          entry.toolName,
          JSON.stringify(entry.toolInput ?? {}),
          entry.kind === "approval" ? "approval" : "client_tool",
          entry.kind === "approval" ? 0 : 1,
          entry.approvalRequestId ?? null,
          entry.responseSchema ? JSON.stringify(entry.responseSchema) : null,
          expiresAt,
          now,
        )
        .run();
      return mapRow({
        id,
        project_id: entry.projectId,
        room_id: entry.roomId,
        thread_id: entry.threadId,
        run_id: entry.runId,
        agent_id: entry.agentId ?? null,
        tool_call_id: entry.toolCallId,
        tool_name: entry.toolName,
        tool_input_json: JSON.stringify(entry.toolInput ?? {}),
        kind: entry.kind === "approval" ? "approval" : "client_tool",
        client_owned: entry.kind === "approval" ? 0 : 1,
        approval_request_id: entry.approvalRequestId ?? null,
        response_schema_json: entry.responseSchema ? JSON.stringify(entry.responseSchema) : null,
        status: "pending",
        expires_at: expiresAt,
        created_at: now,
      });
    },

    async get(projectId, id) {
      const row = await env.DB.prepare(
        `SELECT * FROM ag_ui_interrupts WHERE project_id = ? AND id = ?`,
      )
        .bind(projectId, id)
        .first();
      return mapRow(row);
    },

    async listPendingByRun(projectId, runId) {
      const { results } = await env.DB.prepare(
        `SELECT * FROM ag_ui_interrupts
         WHERE project_id = ? AND run_id = ? AND status = 'pending'
         ORDER BY created_at ASC LIMIT 64`,
      )
        .bind(projectId, runId)
        .all();
      return (results || []).map(mapRow);
    },

    async listByRun(projectId, runId) {
      const { results } = await env.DB.prepare(
        `SELECT * FROM ag_ui_interrupts
         WHERE project_id = ? AND run_id = ?
         ORDER BY created_at ASC LIMIT 64`,
      )
        .bind(projectId, runId)
        .all();
      return (results || []).map(mapRow);
    },

    async resolve({ projectId, id, status, payload, decidedBy, resumeRunId }) {
      const finalStatus = status === "cancelled" ? "cancelled" : "resolved";
      const result = await env.DB.prepare(
        `UPDATE ag_ui_interrupts
         SET status = ?, resume_payload_json = ?, decided_by = ?, decided_at = ?, resume_run_id = ?
         WHERE id = ? AND project_id = ? AND status = 'pending'`,
      )
        .bind(
          finalStatus,
          JSON.stringify(payload ?? null),
          decidedBy ?? null,
          new Date().toISOString(),
          resumeRunId ?? null,
          id,
          projectId,
        )
        .run();
      return Number(result?.meta?.changes || 0) > 0;
    },

    async expire(projectId, id) {
      await env.DB.prepare(
        `UPDATE ag_ui_interrupts SET status = 'expired', decided_at = ?
         WHERE id = ? AND project_id = ? AND status = 'pending'`,
      )
        .bind(new Date().toISOString(), id, projectId)
        .run();
    },

    /** Undo a resolve when the resumed run never started (queue full, no agent). */
    async reopen({ projectId, id, resumeRunId }) {
      const result = await env.DB.prepare(
        `UPDATE ag_ui_interrupts
         SET status = 'pending', resume_payload_json = NULL, decided_by = NULL,
             decided_at = NULL, resume_run_id = NULL
         WHERE id = ? AND project_id = ? AND status = 'resolved' AND resume_run_id = ?`,
      )
        .bind(id, projectId, resumeRunId ?? null)
        .run();
      return Number(result?.meta?.changes || 0) > 0;
    },
  };
}

/** Best-effort read used by replay: a missing table means no interrupts. */
export async function loadRunInterrupts(env, projectId, runId) {
  if (!projectId || !runId) return [];
  try {
    const store = createAgUiInterruptStore(env);
    return await store.listByRun(projectId, runId);
  } catch (err) {
    logError("ag_ui.interrupts_read_failed", err, { projectId, runId });
    return [];
  }
}
