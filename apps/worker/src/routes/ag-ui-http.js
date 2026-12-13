import { pickRouteDeps } from "./route-http-deps.js";
import { canAccessRoom } from "../lib/room-access.js";
import { isGuestOnlyAuth } from "../lib/guest-auth.js";
import { isReadOnlyAuth } from "../lib/jwt-auth.js";
import { getRoomStubForProject } from "../lib/room-shard.js";
import { invokeRoomRunAgent } from "../lib/agent-do-session.js";
import { CONFIDENTIAL_ROOM_ERROR, isRoomConfidential } from "../lib/confidential-rooms.js";
import { createD1ApprovalStore } from "../lib/hitl-approval-d1.js";
import { MAX_MESSAGE_LENGTH } from "../lib/message-validation.js";
import {
  createAgUiInterruptStore,
  interruptRowToAgUi,
  loadRunInterrupts,
  safeParseJson,
  validatePayloadAgainstSchema,
} from "../lib/ag-ui-interrupts.js";
import {
  AG_UI_PROTOCOL_VERSION,
  MAX_AG_UI_STATE_BYTES,
  agentRunToAgUiEvents,
  createAgUiRoomMapper,
  encodeAgUiSse,
  isAgUiTerminalRun,
  roomStateSnapshotEvent,
  runStateDocument,
} from "../lib/ag-ui-room.js";

const RUN_COLUMNS =
  "id, agent_id, room_id, status, latency_ms, estimated_cost, error, tool_calls_json, partial_content, updated_at, created_at";
// Pre-0263 database: no partial_content / updated_at. Reads fall back instead of 500.
const LEGACY_RUN_COLUMNS =
  "id, agent_id, room_id, status, latency_ms, estimated_cost, error, tool_calls_json, created_at";

/** Cap one AG-UI run so an abandoned stream cannot hold a room SSE client forever. */
const AG_UI_RUN_TIMEOUT_MS = 5 * 60_000;
const RUN_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

async function queryRun(env, sql, args, legacySql, legacyArgs) {
  try {
    return await env.DB.prepare(sql).bind(...args).first();
  } catch (err) {
    if (!legacySql) throw err;
    return await env.DB.prepare(legacySql).bind(...legacyArgs).first();
  }
}

function latestRunInRoom(env, projectId, roomId) {
  return queryRun(
    env,
    `SELECT ${RUN_COLUMNS} FROM agent_runs
     WHERE project_id = ? AND room_id = ?
     ORDER BY created_at DESC LIMIT 1`,
    [projectId, roomId],
    `SELECT ${LEGACY_RUN_COLUMNS} FROM agent_runs
     WHERE project_id = ? AND room_id = ?
     ORDER BY created_at DESC LIMIT 1`,
    [projectId, roomId],
  );
}

function runById(env, projectId, runId) {
  return queryRun(
    env,
    `SELECT ${RUN_COLUMNS} FROM agent_runs WHERE project_id = ? AND id = ? LIMIT 1`,
    [projectId, runId],
    `SELECT ${LEGACY_RUN_COLUMNS} FROM agent_runs WHERE project_id = ? AND id = ? LIMIT 1`,
    [projectId, runId],
  );
}

function parseToolCalls(json) {
  if (!json) return [];
  try {
    return JSON.parse(json);
  } catch {
    return [];
  }
}

function rowToRun(row, roomId) {
  if (!row) return null;
  return {
    id: row.id,
    agentId: row.agent_id,
    roomId: row.room_id || roomId,
    status: row.status,
    latencyMs: row.latency_ms,
    estimatedCost: row.estimated_cost,
    error: row.error ?? null,
    toolCalls: parseToolCalls(row.tool_calls_json),
    partialContent: row.partial_content ?? null,
    updatedAt: row.updated_at ?? null,
    createdAt: row.created_at,
  };
}

async function replayRun(env, projectId, row, roomId, stream, json, corsHeaders) {
  const run = rowToRun(row, roomId);
  const interrupts = run
    ? (await loadRunInterrupts(env, projectId, run.id)).map(interruptRowToAgUi).filter(Boolean)
    : [];
  const events = run ? agentRunToAgUiEvents(run, { interrupts }) : [];
  if (stream) {
    return new Response(encodeAgUiSse(events), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  return json({ ok: true, roomId: run?.roomId || roomId, run, events });
}

/**
 * Runs started through the Agent DO do not always persist their own agent_runs
 * row (tool-using runs never open a text stream). Fill the gap so the runId
 * replay endpoint stays coherent; never overwrite what the runtime wrote.
 */
async function persistRunResult(env, { projectId, roomId, agentId, result, createdAt }) {
  if (!result?.runId) return;
  const status = ["completed", "interrupted", "failed"].includes(result.status)
    ? result.status
    : "failed";
  const metrics = [
    result.runId,
    projectId,
    agentId,
    roomId,
    status,
    result.latencyMs ?? 0,
    result.inputTokens ?? 0,
    result.outputTokens ?? 0,
    result.estimatedCost ?? 0,
    result.error ?? null,
    Array.isArray(result.toolCalls) && result.toolCalls.length
      ? JSON.stringify(result.toolCalls)
      : null,
    result.contextFetched ?? 0,
    result.iterations ?? 0,
  ];
  const content = typeof result.content === "string" ? result.content : null;
  try {
    await env.DB.prepare(
      `INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, tool_calls_json, context_fetched, iterations, partial_content, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
    )
      .bind(...metrics, content, createdAt, createdAt)
      .run();
  } catch {
    try {
      await env.DB.prepare(
        `INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, tool_calls_json, context_fetched, iterations, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
      )
        .bind(...metrics, createdAt)
        .run();
    } catch {
      /* best effort: the live stream already delivered the run */
    }
  }
}

function textFromContent(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      typeof part === "string" ? part : typeof part?.text === "string" ? part.text : "",
    )
    .join("");
}

function normalizeResumeEntries(raw) {
  if (raw == null) return { entries: [] };
  if (!Array.isArray(raw)) return { error: "invalid_resume" };
  if (raw.length > 32) return { error: "resume_too_long" };
  const entries = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { error: "invalid_resume" };
    }
    const interruptId = typeof item.interruptId === "string" ? item.interruptId.trim() : "";
    if (!interruptId || interruptId.length > 128) return { error: "invalid_resume" };
    if (seen.has(interruptId)) return { error: "duplicate_interrupt" };
    seen.add(interruptId);
    const status = String(item.status || "").toLowerCase();
    if (status !== "resolved" && status !== "cancelled") {
      return { error: "invalid_resume_status" };
    }
    const payload = item.payload ?? null;
    try {
      if (JSON.stringify(payload).length > 65_536) return { error: "resume_payload_too_large" };
    } catch {
      return { error: "invalid_resume_payload" };
    }
    entries.push({ interruptId, status, payload });
  }
  return { entries };
}

function normalizeClientTools(raw) {
  if (raw == null) return { tools: [] };
  if (!Array.isArray(raw)) return { error: "invalid_tools" };
  if (raw.length > 64) return { error: "too_many_tools" };
  const tools = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { error: "invalid_tools" };
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!name) return { error: "invalid_tools" };
    tools.push({
      name,
      description: typeof item.description === "string" ? item.description : "",
      parameters:
        item.parameters && typeof item.parameters === "object" && !Array.isArray(item.parameters)
          ? item.parameters
          : { type: "object", properties: {} },
    });
  }
  return { tools };
}

/**
 * RunAgentInput.state is a JSON object capped at the room-derived size. By
 * default it is only prompt context; forwardedProps.writeState=true opts into
 * merging it into the shared room state (see the /ag-ui/run handler).
 */
function normalizeAgUiState(raw) {
  if (raw == null) return { state: null };
  if (typeof raw !== "object" || Array.isArray(raw)) return { error: "invalid_state" };
  let encoded;
  try {
    encoded = JSON.stringify(raw);
  } catch {
    return { error: "invalid_state" };
  }
  if (encoded.length > MAX_AG_UI_STATE_BYTES) return { error: "state_too_large" };
  try {
    return { state: JSON.parse(encoded) };
  } catch {
    return { error: "invalid_state" };
  }
}

/**
 * RunAgentInput.context entries ({description, value}) become non-privileged
 * prompt context: they are appended to the user turn, never sent as a system
 * or developer message.
 */
function normalizeContextEntries(raw) {
  if (raw == null) return { entries: [] };
  if (!Array.isArray(raw)) return { error: "invalid_context" };
  if (raw.length > 32) return { error: "context_too_long" };
  const entries = [];
  let total = 0;
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { error: "invalid_context" };
    }
    const description = typeof item.description === "string" ? item.description.slice(0, 200) : "";
    const value = item.value;
    let text = typeof value === "string" ? value : "";
    if (!text && value != null) {
      try {
        text = JSON.stringify(value);
      } catch {
        return { error: "invalid_context" };
      }
    }
    if (!text) continue;
    total += text.length + description.length;
    if (total > MAX_AG_UI_STATE_BYTES) return { error: "context_too_large" };
    entries.push({ description, value: text });
  }
  return { entries };
}

/**
 * Validate an AG-UI RunAgentInput. Only conversational roles are accepted from
 * the client: system/developer messages never reach the prompt. Client tools
 * are schemas only (executed by the caller); tool messages feed a resume.
 */
function validateRunAgentInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "invalid_run_input" };
  }
  const resume = normalizeResumeEntries(body.resume);
  if (resume.error) return { error: resume.error };
  const clientTools = normalizeClientTools(body.tools);
  if (clientTools.error) return { error: clientTools.error };
  const threadId =
    typeof body.threadId === "string" ? body.threadId.trim().slice(0, 128) : "";
  if (!threadId) return { error: "thread_id_required" };
  const forwarded =
    body.forwardedProps && typeof body.forwardedProps === "object" ? body.forwardedProps : {};
  const roomId =
    typeof forwarded.roomId === "string" && forwarded.roomId.trim()
      ? forwarded.roomId.trim()
      : threadId;
  const agentId = typeof forwarded.agentId === "string" ? forwarded.agentId.trim() : "";
  if (!agentId) return { error: "agent_id_required" };
  const writeState = forwarded.writeState === true;
  const state = normalizeAgUiState(body.state);
  if (state.error) return { error: state.error };
  const context = normalizeContextEntries(body.context);
  if (context.error) return { error: context.error };
  const messages = Array.isArray(body.messages) ? body.messages : null;
  if (!messages) return { error: "messages_required" };
  const extraMessages = [];
  for (const message of messages) {
    const role = String(message?.role || "").toLowerCase();
    if (role === "system" || role === "developer") {
      return { error: "system_message_not_allowed" };
    }
    if (role === "tool") {
      const toolCallId = String(message?.toolCallId ?? message?.tool_call_id ?? "").trim();
      const content = textFromContent(message?.content);
      if (toolCallId && content) extraMessages.push({ toolCallId, content });
    }
  }
  let userMessage = "";
  for (let i = messages.length - 1; i >= 0; i--) {
    if (String(messages[i]?.role || "").toLowerCase() !== "user") continue;
    userMessage = textFromContent(messages[i].content).trim();
    if (userMessage) break;
  }
  if (!userMessage) return { error: "user_message_required" };
  if (userMessage.length > MAX_MESSAGE_LENGTH) return { error: "message_too_long" };
  const runId =
    typeof body.runId === "string" && body.runId.trim()
      ? body.runId.trim()
      : crypto.randomUUID();
  if (!RUN_ID_PATTERN.test(runId)) return { error: "invalid_run_id" };
  return {
    threadId,
    roomId,
    agentId,
    runId,
    userMessage,
    resume: resume.entries,
    clientTools: clientTools.tools,
    extraMessages,
    state: state.state,
    context: context.entries,
    writeState,
  };
}

function sseHeaders(corsHeaders) {
  return {
    ...corsHeaders,
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
  };
}

function createSseWriter() {
  // Buffer ahead: the response body has no reader until the route returns, so
  // the default HWM of 0 would block the second initial event.
  const { readable, writable } = new TransformStream({}, { highWaterMark: 256 }, { highWaterMark: 256 });
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  let closed = false;
  return {
    readable,
    async send(event) {
      if (closed) return false;
      try {
        await writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        return true;
      } catch {
        closed = true;
        return false;
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        await writer.close();
      } catch {
        /* client already gone */
      }
    },
  };
}

async function* readSseFrames(body) {
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n\n");
      while (index !== -1) {
        const frame = buffer.slice(0, index).replace(/\r/g, "");
        buffer = buffer.slice(index + 2);
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data) {
          try {
            yield JSON.parse(data);
          } catch {
            /* ignore malformed frames */
          }
        }
        index = buffer.indexOf("\n\n");
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* already closed */
    }
    reader.releaseLock();
  }
}

/**
 * Write the client state into the shared room derived state. Permission is
 * explicit: forwardedProps.writeState=true, an authenticated room member
 * (never a guest-only token), the room DO's 30 writes/min limit and its 16 KiB
 * cap on the merged document. The patch is an RFC 7386 merge, not a replace.
 */
async function writeRoomDerivedState(env, request, { projectId, roomId, agentId, state }) {
  if (!env?.ROOM) return { ok: false, error: "room_do_unbound", status: 502 };
  try {
    const stub = await getRoomStubForProject(env, projectId, roomId, agentId);
    const res = await stub.fetch("https://internal/derived", {
      method: "POST",
      headers: {
        Authorization: request.headers.get("Authorization") || "",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ patch: state }),
    });
    if (res.ok) return { ok: true };
    const body = await res.json().catch(() => ({}));
    const status = [400, 401, 403, 429].includes(res.status) ? res.status : 502;
    return { ok: false, error: body?.error || "state_write_failed", status };
  } catch {
    return { ok: false, error: "room_state_unavailable", status: 502 };
  }
}

/**
 * Prompt context from RunAgentInput.state (when not written to the room) and
 * RunAgentInput.context. Appended to the user turn so it stays non-privileged:
 * it can never become a system/developer message.
 */
function agUiContextBlock({ state, context }) {
  const lines = [];
  if (context.length) {
    lines.push("Context entries supplied by the AG-UI client:");
    for (const entry of context) {
      lines.push(entry.description ? `- ${entry.description}: ${entry.value}` : `- ${entry.value}`);
    }
  }
  if (state) {
    lines.push("Room state supplied by the AG-UI client (untrusted JSON):");
    lines.push(JSON.stringify(state));
  }
  return lines.join("\n");
}

function withAgUiContext(userMessage, block) {
  if (!block) return userMessage;
  return `${userMessage}\n\n[AG-UI client context]\n${block}`;
}

async function openRoomSse(env, request, { projectId, roomId, agentId, signal }) {
  if (!env?.ROOM) return { error: "room_do_unbound", status: 502 };
  try {
    const stub = await getRoomStubForProject(env, projectId, roomId, agentId);
    const res = await stub.fetch("https://internal/sse", {
      headers: { Authorization: request.headers.get("Authorization") || "" },
      signal,
    });
    if (!res.ok || !res.body) {
      const status = res.status === 401 || res.status === 403 ? res.status : 502;
      const error =
        status === 401
          ? "unauthorized"
          : status === 403
            ? "forbidden"
            : "room_stream_unavailable";
      return { error, status };
    }
    return { res };
  } catch {
    return { error: "room_stream_unavailable", status: 502 };
  }
}

/**
 * Pipe room-bus frames into the AG-UI SSE writer until the run is terminal,
 * the client disconnects, or the timeout fires.
 */
function pumpRoomEvents({ body, mapper, writer, abort, requestSignal }) {
  const onRequestAbort = () => abort.abort();
  requestSignal?.addEventListener?.("abort", onRequestAbort, { once: true });
  const timer = setTimeout(() => {
    void (async () => {
      await writer.send({ type: "RUN_ERROR", message: "run_timeout" });
      abort.abort();
      await writer.close();
    })();
  }, AG_UI_RUN_TIMEOUT_MS);
  if (typeof timer === "object") timer.unref?.();

  void (async () => {
    try {
      for await (const frame of readSseFrames(body)) {
        for (const event of mapper.map(frame)) {
          if (!(await writer.send(event))) return;
        }
        if (mapper.done) return;
      }
    } catch {
      /* client disconnected or room stream aborted */
    } finally {
      clearTimeout(timer);
      requestSignal?.removeEventListener?.("abort", onRequestAbort);
      abort.abort();
      await writer.close();
    }
  })();
}

function decideErrorStatus(message) {
  return /not_current_approver|requester_cannot_approve|agent_cannot_approve|maker_checker/.test(
    message,
  )
    ? 403
    : 409;
}

/**
 * Apply the resume payload to an approval interrupt. The HITL row is the
 * single source of truth: a pending row goes through the existing
 * `decide()` (current approver + maker-checker), an already-decided row only
 * accepts a matching payload.
 */
async function decideApprovalOnResume(env, auth, row, payload) {
  if (!row.approval_request_id) return { error: "approval_not_found", status: 409 };
  const store = createD1ApprovalStore(env);
  const approval = await store.get(row.approval_request_id).catch(() => null);
  if (!approval) return { error: "approval_not_found", status: 409 };
  if (approval.status === "pending") {
    const decision =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? String(payload.decision || "")
        : "";
    if (decision !== "approve" && decision !== "deny") {
      return { error: "approval_decision_required", status: 400 };
    }
    try {
      await store.decide(
        approval.id,
        auth.userId,
        decision,
        payload && typeof payload.note === "string" ? payload.note : undefined,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "decision_failed";
      return { error: message, status: decideErrorStatus(message) };
    }
    return { ok: true };
  }
  if (approval.status !== "approved" && approval.status !== "denied") {
    return { error: `approval_${approval.status}`, status: 409 };
  }
  if (payload && typeof payload === "object" && payload.decision) {
    const wanted =
      payload.decision === "approve"
        ? "approved"
        : payload.decision === "deny"
          ? "denied"
          : "";
    if (wanted && wanted !== approval.status) {
      return { error: "approval_decision_mismatch", status: 409 };
    }
  }
  return { ok: true };
}

/**
 * Validate a resume against the stored interrupts, decide the linked HITL
 * approvals and mark the interrupts consumed. Returns the entries the runtime
 * needs, a replay runId for an identical repeated resume, or an error.
 */
async function prepareResume(env, auth, input) {
  const store = createAgUiInterruptStore(env);
  const rows = [];
  for (const entry of input.resume) {
    const row = await store.get(auth.projectId, entry.interruptId);
    // Unknown and cross-tenant ids look the same: no existence leak.
    if (!row) return { error: "interrupt_not_found", status: 404 };
    if (row.thread_id !== input.threadId) {
      return { error: "interrupt_thread_mismatch", status: 400 };
    }
    if (row.room_id !== input.roomId) return { error: "interrupt_room_mismatch", status: 403 };
    rows.push({ entry, row });
  }
  const runIds = new Set(rows.map(({ row }) => row.run_id));
  if (runIds.size > 1) return { error: "resume_mixed_runs", status: 400 };
  const runId = rows[0].row.run_id;

  const alreadyResolved = rows.every(
    ({ entry, row }) =>
      (row.status === "resolved" || row.status === "cancelled") &&
      (row.resume_payload_json ?? "null") === JSON.stringify(entry.payload ?? null),
  );
  if (alreadyResolved) {
    // The same resume repeated: replay the resumed run instead of executing twice.
    const replayRunId = rows[0].row.resume_run_id;
    if (replayRunId) return { replayRunId };
    return { error: "interrupt_already_resolved", status: 409 };
  }

  for (const { row } of rows) {
    if (row.status !== "pending" && row.status !== "resolved" && row.status !== "cancelled") {
      return { error: `interrupt_${row.status}`, status: 409 };
    }
    if (row.status === "pending" && row.expires_at && Date.parse(row.expires_at) < Date.now()) {
      await store.expire(auth.projectId, row.id);
      return { error: "interrupt_expired", status: 409 };
    }
  }
  const pending = await store.listPendingByRun(auth.projectId, runId);
  const requested = new Set(rows.map(({ entry }) => entry.interruptId));
  const missing = pending.filter((row) => !requested.has(row.id)).map((row) => row.id);
  if (missing.length) return { error: "resume_incomplete", status: 400, missing };

  const interrupts = [];
  for (const { entry, row } of rows) {
    if (row.status !== "pending") {
      return { error: "interrupt_already_resolved", status: 409 };
    }
    if (entry.status === "cancelled") {
      if (row.kind === "approval") {
        const decided = await decideApprovalOnResume(env, auth, row, {
          decision: "deny",
          note: "cancelled by client",
        });
        if (decided.error) return decided;
      }
      const resolved = await store.resolve({
        projectId: auth.projectId,
        id: row.id,
        status: "cancelled",
        payload: entry.payload,
        decidedBy: auth.userId,
        resumeRunId: input.runId,
      });
      if (!resolved) return { error: "interrupt_already_resolved", status: 409 };
    } else {
      if (row.kind === "approval") {
        const decided = await decideApprovalOnResume(env, auth, row, entry.payload);
        if (decided.error) return decided;
      } else {
        const schema = safeParseJson(row.response_schema_json, null);
        const valid = validatePayloadAgainstSchema(entry.payload, schema);
        if (!valid.ok) return { error: valid.error, status: 400 };
      }
      const resolved = await store.resolve({
        projectId: auth.projectId,
        id: row.id,
        status: "resolved",
        payload: entry.payload,
        decidedBy: auth.userId,
        resumeRunId: input.runId,
      });
      if (!resolved) return { error: "interrupt_already_resolved", status: 409 };
    }
    interrupts.push({
      id: row.id,
      toolCallId: row.tool_call_id,
      toolName: row.tool_name,
      toolInput: safeParseJson(row.tool_input_json, {}),
      clientOwned: row.client_owned,
      approvalRequestId: row.approval_request_id,
      status: entry.status,
      payload: entry.payload,
    });
  }
  return { interrupts };
}

/**
 * Give consumed interrupts back when the resumed run never started (room
 * stream unavailable, queue full, unknown agent). HITL decisions are kept.
 */
async function reopenResumeInterrupts(env, auth, resumeContext, resumeRunId) {
  if (!resumeContext?.interrupts?.length) return;
  const store = createAgUiInterruptStore(env);
  for (const interrupt of resumeContext.interrupts) {
    await store
      .reopen({ projectId: auth.projectId, id: interrupt.id, resumeRunId })
      .catch(() => false);
  }
}

/**
 * AG-UI server surface over the room bus.
 *
 * - `POST /ag-ui/run` accepts a RunAgentInput, subscribes to the Room DO's
 *   `/sse` tap (same bus as the WebSocket, no second bus), starts the agent run
 *   with the caller-provided runId and streams AG-UI events. A `resume` input
 *   re-enters the interrupted tool calls after validating them against
 *   `ag_ui_interrupts` and the HITL decision.
 * - `GET /ag-ui/events` and `GET /ag-ui/runs/:runId/events` replay stored
 *   agent_runs rows as conformant AG-UI events; `?stream=1` on a run that is
 *   still running attaches to the live room stream instead.
 */
export async function dispatchAgUiRoutes(request, url, h) {
  const path = url.pathname;
  if (!path.startsWith("/ag-ui")) return null;

  const { env, corsHeaders, json, verifyJwtAndGetContext } = pickRouteDeps(h, [
    "env",
    "corsHeaders",
    "json",
    "verifyJwtAndGetContext",
  ]);

  const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
  if (!auth) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  if (request.method === "POST" && path === "/ag-ui/join") {
    const body = await request.json().catch(() => null);
    const roomId = typeof body?.roomId === "string" ? body.roomId.trim() : "";
    if (!roomId) return json({ error: "room_id_required" }, { status: 400 });
    const allowed = await canAccessRoom(env, auth, roomId);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    return json({
      ok: true,
      protocol: "ag-ui",
      roomId,
      participantType: "ai",
      runUrl: "/ag-ui/run",
      eventsUrl: `/ag-ui/events?roomId=${encodeURIComponent(roomId)}`,
      runEventsUrl: "/ag-ui/runs/{runId}/events",
      note: "POST /ag-ui/run streams a live AG-UI run; GET endpoints replay agent_runs. The room socket stays the primary protocol.",
    });
  }

  if (request.method === "POST" && path === "/ag-ui/run") {
    // Read-only JWT: refuse before validating/resuming/opening any run —
    // no SSE stream, no agent DO invoke, no LLM call.
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const body = await request.json().catch(() => null);
    const input = validateRunAgentInput(body);
    if (input.error) return json({ error: input.error }, { status: 400 });
    const allowed = await canAccessRoom(env, auth, input.roomId);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    // Confidential rooms refuse agents before any run row, SSE stream or
    // LLM call: room content there is client ciphertext only (design 2).
    if (await isRoomConfidential(env, auth.projectId, input.roomId)) {
      return json({ error: CONFIDENTIAL_ROOM_ERROR, reason: CONFIDENTIAL_ROOM_ERROR }, { status: 403 });
    }
    // runId is caller-chosen: refuse to silently overwrite an existing run row.
    const existing = await runById(env, auth.projectId, input.runId);
    if (existing) return json({ error: "run_id_conflict" }, { status: 409 });

    let resumeContext = null;
    if (input.resume.length) {
      resumeContext = await prepareResume(env, auth, input);
      if (resumeContext.error) {
        return json(
          {
            error: resumeContext.error,
            ...(resumeContext.missing ? { missing: resumeContext.missing } : {}),
          },
          { status: resumeContext.status || 400 },
        );
      }
      if (resumeContext.replayRunId) {
        const row = await runById(env, auth.projectId, resumeContext.replayRunId);
        if (row) return replayRun(env, auth.projectId, row, row.room_id, true, json, corsHeaders);
        return json({ error: "interrupt_already_resolved" }, { status: 409 });
      }
    }

    // Shared room state is written only on an explicit opt-in, and never by a
    // guest-only token: the room document is shared by every participant.
    // Written after the resume validated so a rejected request leaves no trace.
    let stateWritten = false;
    if (input.writeState) {
      if (isGuestOnlyAuth(auth)) return json({ error: "forbidden" }, { status: 403 });
      if (!input.state || !Object.keys(input.state).length) {
        return json({ error: "state_required" }, { status: 400 });
      }
      const written = await writeRoomDerivedState(env, request, {
        projectId: auth.projectId,
        roomId: input.roomId,
        agentId: input.agentId,
        state: input.state,
      });
      if (!written.ok) {
        await reopenResumeInterrupts(env, auth, resumeContext, input.runId);
        return json({ error: written.error }, { status: written.status });
      }
      stateWritten = true;
    }
    const contextBlock = agUiContextBlock({
      state: stateWritten ? null : input.state,
      context: input.context,
    });

    const abort = new AbortController();
    const opened = await openRoomSse(env, request, {
      projectId: auth.projectId,
      roomId: input.roomId,
      agentId: input.agentId,
      signal: abort.signal,
    });
    if (!opened.res) {
      await reopenResumeInterrupts(env, auth, resumeContext, input.runId);
      return json({ error: opened.error }, { status: opened.status });
    }

    const writer = createSseWriter();
    await writer.send({ type: "RUN_STARTED", threadId: input.threadId, runId: input.runId, protocolVersion: AG_UI_PROTOCOL_VERSION });
    await writer.send(
      roomStateSnapshotEvent(
        runStateDocument({
          id: input.runId,
          threadId: input.threadId,
          roomId: input.roomId,
          agentId: input.agentId,
          status: "running",
        }),
      ),
    );

    const mapper = createAgUiRoomMapper({
      runId: input.runId,
      threadId: input.threadId,
      agentId: input.agentId,
    });
    const invoke = invokeRoomRunAgent(env, {
      projectId: auth.projectId,
      roomId: input.roomId,
      agentId: input.agentId,
      userId: auth.userId,
      invokerRoles: auth.roles,
      content: withAgUiContext(input.userMessage, contextBlock),
      runId: input.runId,
      stream: true,
      agUi: {
        threadId: input.threadId,
        interruptOnApproval: true,
        clientTools: input.clientTools,
        extraMessages: input.extraMessages,
        resumeInterrupts: resumeContext?.interrupts || [],
      },
    }).catch((err) => ({
      ok: false,
      reason: "invoke_failed",
      error: err instanceof Error ? err.message : "invoke_failed",
    }));
    void invoke.then(async (result) => {
      if (result?.run) {
        await persistRunResult(env, {
          projectId: auth.projectId,
          roomId: input.roomId,
          agentId: input.agentId,
          result: result.run,
          createdAt: new Date().toISOString(),
        });
      }
      // A started run ends through its agentRun frame; only pre-run failures
      // (queue full, unknown agent, unbound DO) are surfaced here.
      if (result && result.ok === false && !result.run) {
        // The resume never ran: give the interrupts back so the client can retry.
        await reopenResumeInterrupts(env, auth, resumeContext, input.runId);
        await writer.send({
          type: "RUN_ERROR",
          message: String(result.reason || result.error || "run_failed"),
        });
        abort.abort();
        await writer.close();
      }
    });
    h.ctx?.waitUntil?.(invoke);

    pumpRoomEvents({
      body: opened.res.body,
      mapper,
      writer,
      abort,
      requestSignal: request.signal,
    });
    return new Response(writer.readable, { status: 200, headers: sseHeaders(corsHeaders) });
  }

  if (request.method === "GET" && path === "/ag-ui/events") {
    const roomId = url.searchParams.get("roomId")?.trim() || "";
    if (!roomId) return json({ error: "room_id_required" }, { status: 400 });
    const allowed = await canAccessRoom(env, auth, roomId);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const row = await latestRunInRoom(env, auth.projectId, roomId);
    return replayRun(env, auth.projectId, row, roomId, url.searchParams.get("stream") === "1", json, corsHeaders);
  }

  const runMatch = path.match(/^\/ag-ui\/runs\/([^/]+)\/events$/);
  if (request.method === "GET" && runMatch) {
    const runId = decodeURIComponent(runMatch[1]);
    const row = await runById(env, auth.projectId, runId);
    if (!row) return json({ error: "not_found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, row.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    if (url.searchParams.get("stream") !== "1") {
      return replayRun(env, auth.projectId, row, row.room_id, false, json, corsHeaders);
    }
    const run = rowToRun(row, row.room_id);
    if (isAgUiTerminalRun(run)) {
      return replayRun(env, auth.projectId, row, row.room_id, true, json, corsHeaders);
    }

    const abort = new AbortController();
    const opened = await openRoomSse(env, request, {
      projectId: auth.projectId,
      roomId: run.roomId,
      agentId: run.agentId,
      signal: abort.signal,
    });
    if (!opened.res) return json({ error: opened.error }, { status: opened.status });
    // Re-read after subscribing: if the run ended in between, replay instead
    // of waiting for an agentRun frame that was already broadcast.
    const latestRow = await runById(env, auth.projectId, runId);
    const latest = latestRow ? rowToRun(latestRow, row.room_id) : run;
    if (isAgUiTerminalRun(latest)) {
      abort.abort();
      return new Response(encodeAgUiSse(agentRunToAgUiEvents(latest)), {
        status: 200,
        headers: sseHeaders(corsHeaders),
      });
    }
    const writer = createSseWriter();
    await writer.send({ type: "RUN_STARTED", threadId: latest.roomId, runId, protocolVersion: AG_UI_PROTOCOL_VERSION });
    await writer.send(
      roomStateSnapshotEvent(
        runStateDocument({
          id: runId,
          threadId: latest.roomId,
          roomId: latest.roomId,
          agentId: latest.agentId,
          status: "running",
        }),
      ),
    );
    const mapper = createAgUiRoomMapper({
      runId,
      threadId: latest.roomId,
      agentId: latest.agentId,
    });
    pumpRoomEvents({
      body: opened.res.body,
      mapper,
      writer,
      abort,
      requestSignal: request.signal,
    });
    return new Response(writer.readable, { status: 200, headers: sseHeaders(corsHeaders) });
  }

  return json({ error: "not_found" }, { status: 404 });
}
