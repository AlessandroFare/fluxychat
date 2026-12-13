/**
 * AG-UI event mapping (https://docs.ag-ui.com). AG-UI is a second,
 * interoperable view of the room bus: the room WebSocket protocol stays
 * primary. Helpers are pure so replay and live mapping agree.
 */

/** AG-UI 1.0: producers MUST declare their own protocolVersion on RUN_STARTED (never echo the client's). */
export const AG_UI_PROTOCOL_VERSION = "1.0";

const CANCELLED_RUN_STATUSES = new Set(["cancelled", "canceled", "stopped"]);

const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "failed",
  "interrupted",
  "resumed",
  "cancelled",
  "canceled",
  "stopped",
]);

/** Same cap as the room derived state (room-derived.js). */
export const MAX_AG_UI_STATE_BYTES = 16_384;
/** Periodic STATE_SNAPSHOT so a lost delta cannot leave the client stale. */
export const STATE_RESYNC_MS = 30 * 60_000;
export const STATE_RESYNC_DELTAS = 50;
const MAX_SNAPSHOT_MESSAGE_CHARS = 4_000;

export function isAgUiTerminalRun(run) {
  return TERMINAL_RUN_STATUSES.has(String(run?.status || "").toLowerCase());
}

function threadIdFor(run) {
  return String(run?.threadId || run?.roomId || run?.room_id || "");
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function contentString(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function argsObject(toolCall) {
  const raw = toolCall?.arguments ?? toolCall?.args ?? {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return { raw };
    }
  }
  return raw && typeof raw === "object" ? raw : {};
}

function stateBytes(value) {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return Infinity;
  }
}

function pointerToken(key) {
  return String(key).replace(/~/g, "~0").replace(/\//g, "~1");
}

/**
 * Minimal RFC 6902 diff: objects are compared key by key (recursively),
 * anything else is replaced whole. Only add / replace / remove are produced,
 * the subset the SDK applier and the state mapper understand.
 */
export function diffJsonPatch(prev, next, path = "") {
  if (prev === next) return [];
  if (!isPlainObject(prev) || !isPlainObject(next)) {
    return [{ op: prev === undefined ? "add" : "replace", path: path || "/", value: next ?? null }];
  }
  const ops = [];
  for (const key of Object.keys(prev)) {
    if (!(key in next)) ops.push({ op: "remove", path: `${path}/${pointerToken(key)}` });
  }
  for (const [key, value] of Object.entries(next)) {
    const childPath = `${path}/${pointerToken(key)}`;
    if (!(key in prev)) ops.push({ op: "add", path: childPath, value });
    else ops.push(...diffJsonPatch(prev[key], value, childPath));
  }
  return ops;
}

/** The run half of the AG-UI state document. */
export function runStateDocument(run) {
  return {
    runId: String(run?.id || run?.runId || ""),
    threadId: threadIdFor(run),
    roomId: run?.roomId || run?.room_id || threadIdFor(run) || null,
    agentId: run?.agentId || run?.agent_id || null,
    status: String(run?.status || "unknown").toLowerCase(),
  };
}

/** Full state snapshot: run metadata plus, when known, the room state. */
export function roomStateSnapshotEvent(runState, roomState = {}) {
  return {
    type: "STATE_SNAPSHOT",
    snapshot: { run: runState ?? {}, room: roomState ?? {} },
  };
}

/**
 * Room derived state -> STATE_SNAPSHOT (first frame, or periodic resync) then
 * STATE_DELTA. The mapper state keeps the last document so deltas are a pure
 * diff; an oversized room state is never forwarded.
 */
export function derivedToAgUiEvents(frame, ctx = {}) {
  const state = ctx.state;
  if (!state) return [];
  const next = isPlainObject(frame?.state) ? frame.state : {};
  if (stateBytes(next) > MAX_AG_UI_STATE_BYTES) return [];
  const now = typeof ctx.now === "function" ? ctx.now() : Date.now();
  const stale = now - (state.stateSnapshotAt ?? 0) >= STATE_RESYNC_MS;
  if (!state.roomState || stale || (state.deltasSinceSnapshot ?? 0) >= STATE_RESYNC_DELTAS) {
    state.roomState = next;
    state.stateSnapshotAt = now;
    state.deltasSinceSnapshot = 0;
    return [roomStateSnapshotEvent(state.run, next)];
  }
  const ops = diffJsonPatch(state.roomState, next).map((op) => ({
    ...op,
    path: `/room${op.path}`,
  }));
  state.roomState = next;
  if (!ops.length) return [];
  state.deltasSinceSnapshot = (state.deltasSinceSnapshot ?? 0) + 1;
  return [{ type: "STATE_DELTA", delta: ops }];
}

/** Room history frame -> MESSAGES_SNAPSHOT (AG-UI message list). */
export function historyToMessagesSnapshot(frame, ctx = {}) {
  const rows = Array.isArray(frame?.messages) ? frame.messages : [];
  const messages = [];
  for (const row of rows.slice(-50)) {
    if (!row || row.deleted_at) continue;
    const content = typeof row.content === "string" ? row.content : "";
    if (!content) continue;
    const authorId = String(row.user_id ?? row.userId ?? "");
    const role = ctx.agentId && authorId === String(ctx.agentId) ? "assistant" : "user";
    messages.push({
      id: String(row.id ?? messages.length),
      role,
      content: content.slice(0, MAX_SNAPSHOT_MESSAGE_CHARS),
    });
  }
  return [{ type: "MESSAGES_SNAPSHOT", messages }];
}

/** Extension state is part of the shared document, not run state. */
export function extensionToAgUiEvents(frame) {
  const ext = isPlainObject(frame?.ext) ? frame.ext : {};
  const id = frame?.id != null ? String(frame.id) : "default";
  return [
    {
      type: "STATE_DELTA",
      delta: [{ op: "add", path: `/extensions/${pointerToken(id)}`, value: ext }],
    },
  ];
}

/** A2UI surfaces travel as a CUSTOM event (generative UI). */
export function a2uiToAgUiEvents(frame) {
  return [
    {
      type: "CUSTOM",
      name: "a2ui",
      value: {
        catalogVersion: frame?.catalogVersion ?? null,
        components: Array.isArray(frame?.components) ? frame.components : [],
        actions: Array.isArray(frame?.actions) ? frame.actions : [],
      },
    },
  ];
}

/** The agent plan is ACTIVITY, not state: it is progress, not shared data. */
export function agentPlanToAgUiEvents(frame, ctx = {}) {
  const plan = isPlainObject(frame?.plan) ? frame.plan : null;
  if (!plan) return [];
  const runId = String(frame?.runId || ctx.runId || "");
  const messageId = `plan:${runId}`;
  const content = {
    title: plan.title ?? null,
    tasks: Array.isArray(plan.tasks) ? plan.tasks : [],
    progress: isPlainObject(frame?.progress) ? frame.progress : null,
  };
  const state = ctx.state;
  const previous = state?.plans?.[messageId];
  if (state) {
    state.plans = state.plans || {};
    state.plans[messageId] = content;
  }
  if (previous) {
    let unchanged = false;
    try {
      unchanged = JSON.stringify(previous) === JSON.stringify(content);
    } catch {
      unchanged = false;
    }
    if (unchanged) return [];
    const patch = diffJsonPatch(previous, content);
    if (!patch.length) return [];
    return [{ type: "ACTIVITY_DELTA", messageId, activityType: "plan", patch }];
  }
  return [{ type: "ACTIVITY_SNAPSHOT", messageId, activityType: "plan", content, replace: true }];
}

export function toolCallToAgUiEvents(toolCall, { runId = "", index = 0 } = {}) {
  const rawId = toolCall?.id ?? toolCall?.toolCallId;
  // Deterministic fallback: replaying the same row must give the same ids.
  const toolCallId =
    rawId != null && String(rawId).trim() ? String(rawId) : `${runId}:tool:${index}`;
  const toolCallName = String(toolCall?.name ?? toolCall?.toolName ?? "tool");
  const events = [
    { type: "TOOL_CALL_START", toolCallId, toolCallName },
    { type: "TOOL_CALL_ARGS", toolCallId, delta: JSON.stringify(argsObject(toolCall)) },
    { type: "TOOL_CALL_END", toolCallId },
  ];
  if (toolCall && (toolCall.result !== undefined || toolCall.output !== undefined || toolCall.error != null)) {
    const failed = toolCall.error != null;
    events.push({
      type: "TOOL_CALL_RESULT",
      messageId: `${toolCallId}:result`,
      toolCallId,
      content: failed ? String(toolCall.error) : contentString(toolCall.result ?? toolCall.output ?? null),
      role: "tool",
    });
  }
  return events;
}

function terminalRunState(run) {
  const base = runStateDocument(run);
  if (!TERMINAL_RUN_STATUSES.has(base.status)) return null;
  // AG-UI 1.0: optional protocol fields are absent, never null. Nulls inside
  // application state documents stay untouched; only these protocol fields
  // are omitted when the run row carries no value.
  const out = { ...base };
  const latencyMs = run?.latencyMs ?? run?.latency_ms;
  if (latencyMs != null) out.latencyMs = latencyMs;
  const estimatedCost = run?.estimatedCost ?? run?.estimated_cost;
  if (estimatedCost != null) out.estimatedCost = estimatedCost;
  return out;
}

function cancelledOutcome(run) {
  return CANCELLED_RUN_STATUSES.has(String(run?.status || "").toLowerCase())
    ? { type: "cancelled" }
    : null;
}

function interruptsFromRun(run) {
  return Array.isArray(run?.interrupts)
    ? run.interrupts.filter((interrupt) => interrupt && typeof interrupt === "object")
    : [];
}

/** Final STATE_SNAPSHOT plus the terminal RUN_FINISHED / RUN_ERROR, if any. */
export function terminalRunEvents(run) {
  const base = terminalRunState(run);
  if (!base) return [];
  const snapshot = { run: base };
  if (base.status === "failed") {
    const failedRun = run?.error != null ? { ...base, error: run.error } : base;
    return [
      { type: "STATE_SNAPSHOT", snapshot: { run: failedRun } },
      { type: "RUN_ERROR", message: String(run?.error || "run_failed") },
    ];
  }
  const cancelled = cancelledOutcome(run);
  if (cancelled) {
    return [
      { type: "STATE_SNAPSHOT", snapshot },
      { type: "RUN_FINISHED", threadId: base.threadId, runId: base.runId, outcome: cancelled },
    ];
  }
  const interrupts = interruptsFromRun(run);
  if (base.status === "interrupted" && interrupts.length > 0) {
    return [
      { type: "STATE_SNAPSHOT", snapshot: { run: { ...base, interrupts } } },
      {
        type: "RUN_FINISHED",
        threadId: base.threadId,
        runId: base.runId,
        outcome: { type: "interrupt", interrupts },
      },
    ];
  }
  return [
    { type: "STATE_SNAPSHOT", snapshot },
    { type: "RUN_FINISHED", threadId: base.threadId, runId: base.runId },
  ];
}

/**
 * Live terminal events as STATE_DELTA: a STATE_SNAPSHOT here would replace the
 * whole document and drop the room state accumulated on the same stream.
 */
export function terminalRunDeltaEvents(run) {
  const base = terminalRunState(run);
  if (!base) return [];
  const delta = [{ op: "add", path: "/run/status", value: base.status }];
  if (base.latencyMs != null) delta.push({ op: "add", path: "/run/latencyMs", value: base.latencyMs });
  if (base.estimatedCost != null) delta.push({ op: "add", path: "/run/estimatedCost", value: base.estimatedCost });
  if (base.status === "failed") {
    if (run?.error != null) delta.push({ op: "add", path: "/run/error", value: run.error });
    return [
      { type: "STATE_DELTA", delta },
      { type: "RUN_ERROR", message: String(run?.error || "run_failed") },
    ];
  }
  const cancelled = cancelledOutcome(run);
  if (cancelled) {
    return [
      { type: "STATE_DELTA", delta },
      { type: "RUN_FINISHED", threadId: base.threadId, runId: base.runId, outcome: cancelled },
    ];
  }
  const interrupts = interruptsFromRun(run);
  if (base.status === "interrupted" && interrupts.length > 0) {
    delta.push({ op: "add", path: "/run/interrupts", value: interrupts });
    return [
      { type: "STATE_DELTA", delta },
      {
        type: "RUN_FINISHED",
        threadId: base.threadId,
        runId: base.runId,
        outcome: { type: "interrupt", interrupts },
      },
    ];
  }
  return [
    { type: "STATE_DELTA", delta },
    { type: "RUN_FINISHED", threadId: base.threadId, runId: base.runId },
  ];
}

export function agentRunToAgUiEvents(run, { interrupts = [] } = {}) {
  const runId = String(run?.id || run?.runId || "");
  const threadId = threadIdFor(run);
  const events = [
    { type: "RUN_STARTED", threadId, runId, protocolVersion: AG_UI_PROTOCOL_VERSION },
    roomStateSnapshotEvent(runStateDocument(run)),
  ];
  // Durable partial (0263): replay the text generated so far as one assistant
  // message, so a refreshed tab or a second device rejoins the run's output.
  const partial = typeof run?.partialContent === "string" ? run.partialContent : "";
  if (partial) {
    const messageId = `${runId}:text`;
    events.push(
      { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
      { type: "TEXT_MESSAGE_CONTENT", messageId, delta: partial },
      { type: "TEXT_MESSAGE_END", messageId },
    );
  }
  const calls = Array.isArray(run?.toolCalls) ? run.toolCalls : [];
  calls.forEach((toolCall, index) =>
    events.push(...toolCallToAgUiEvents(toolCall, { runId, index })),
  );
  const terminal = terminalRunEvents({ ...run, interrupts });
  // AG-UI 1.0: a run paused on a frontend tool finishes as success with
  // pendingToolCallIds, never as an interrupt. In replay that is a recorded
  // call with no result, output, or error yet.
  const pendingToolCallIds = calls.flatMap((call, index) => {
    if (call && call.result === undefined && call.output === undefined && call.error == null) {
      const rawId = call?.id ?? call?.toolCallId;
      return [rawId != null && String(rawId).trim() ? String(rawId) : `${runId}:tool:${index}`];
    }
    return [];
  });
  const last = terminal.at(-1);
  if (
    last?.type === "RUN_FINISHED" &&
    !last.outcome &&
    pendingToolCallIds.length > 0 &&
    (run?.status === "completed" || run?.status === "interrupted")
  ) {
    terminal[terminal.length - 1] = { ...last, outcome: { type: "success", pendingToolCallIds } };
  }
  events.push(...terminal);
  return events;
}

/**
 * Map one room-bus frame to AG-UI events. `ctx.state` carries the open text
 * message, the last room state and the delta counter across frames so the
 * function itself stays pure: same frame + same state -> same events.
 * Room-level frames (history, derived state, extensions, A2UI) are not
 * run-scoped and are mapped before the runId filter.
 */
export function roomFrameToAgUiEvents(frame, ctx = {}) {
  const state = ctx.state || { text: null, done: false };
  if (!frame || typeof frame !== "object") return [];
  const type = String(frame.type || "");

  if (type === "history") return historyToMessagesSnapshot(frame, ctx);
  if (type === "derived") return derivedToAgUiEvents(frame, { ...ctx, state });
  if (type === "extension_snapshot") return extensionToAgUiEvents(frame);
  if (type === "a2ui_surface") return a2uiToAgUiEvents(frame);

  const runId = String(ctx.runId || "");
  if (!runId) return [];
  const frameRunId = String(frame.runId || frame.run?.id || "");
  if (frameRunId !== runId) return [];
  if (ctx.agentId && frame.agentId && String(frame.agentId) !== String(ctx.agentId)) {
    return [];
  }
  // Terminal means terminal: a replayed or late frame after RUN_FINISHED /
  // RUN_ERROR must not append events behind the terminal event.
  if (state.done) return [];

  if (type === "agent_plan") return agentPlanToAgUiEvents(frame, ctx);

  const events = [];
  if (type === "message" || type === "edit") {
    if (ctx.agentId && frame.userId && String(frame.userId) !== String(ctx.agentId)) {
      return events;
    }
    const baseId = `msg:${frame.id ?? runId}`;
    if (state.text && state.text.baseId !== baseId) {
      events.push({ type: "TEXT_MESSAGE_END", messageId: state.text.messageId });
      state.text = null;
    }
    const content = typeof frame.content === "string" ? frame.content : "";
    if (!state.text) {
      // A message edited after its stream ended becomes a new AG-UI message:
      // ids stay unique and text already sent is not replayed to the client.
      state.textSeen = state.textSeen || {};
      state.textLast = state.textLast || {};
      const seen = state.textSeen[baseId] ?? 0;
      state.textSeen[baseId] = seen + 1;
      state.text = {
        baseId,
        messageId: seen ? `${baseId}:${seen + 1}` : baseId,
        content: state.textLast[baseId] ?? "",
      };
      events.push({ type: "TEXT_MESSAGE_START", messageId: state.text.messageId, role: "assistant" });
    }
    const previous = state.text.content;
    const delta = content.startsWith(previous) ? content.slice(previous.length) : content;
    state.text.content = content;
    state.textLast[baseId] = content;
    if (delta) {
      events.push({ type: "TEXT_MESSAGE_CONTENT", messageId: state.text.messageId, delta });
    }
    if (type === "edit" && frame.streaming === false) {
      events.push({ type: "TEXT_MESSAGE_END", messageId: state.text.messageId });
      state.text = null;
    }
    return events;
  }

  if (type === "tool_call") {
    const toolCallId = String(frame.toolCallId || "");
    if (!toolCallId) return events;
    // A tool call must not nest inside an open text message: clients that
    // key rendering off the open assistant message mis-attribute the call
    // (upstream ag-ui#3635 pattern). Close the text block first.
    if (state.text) {
      events.push({ type: "TEXT_MESSAGE_END", messageId: state.text.messageId });
      state.text = null;
    }
    // Reconnect replay can re-deliver the same room frame inside one run.
    // A second TOOL_CALL_START for the same id breaks the AG-UI sequence
    // (and resets client tallies), so emit the call exactly once per mapper.
    state.toolStarted = state.toolStarted || new Set();
    if (state.toolStarted.has(toolCallId)) return events;
    state.toolStarted.add(toolCallId);
    events.push(
      { type: "TOOL_CALL_START", toolCallId, toolCallName: String(frame.name || "tool") },
      { type: "TOOL_CALL_ARGS", toolCallId, delta: JSON.stringify(frame.arguments ?? {}) },
      { type: "TOOL_CALL_END", toolCallId },
    );
    return events;
  }

  if (type === "tool_result" || type === "tool_error") {
    const toolCallId = String(frame.toolCallId || "");
    if (!toolCallId) return events;
    state.toolResults = state.toolResults || new Set();
    if (state.toolResults.has(toolCallId)) return events;
    state.toolResults.add(toolCallId);
    const failed = type === "tool_error" || frame.error != null;
    events.push({
      type: "TOOL_CALL_RESULT",
      messageId: `${toolCallId}:result`,
      toolCallId,
      content: failed ? String(frame.error ?? "tool_failed") : contentString(frame.result ?? null),
      role: "tool",
    });
    return events;
  }

  if (type === "approval_requested") {
    events.push({
      type: "CUSTOM",
      name: "approval_requested",
      value: {
        approvalRequestId: frame.approvalRequestId ?? null,
        toolCallId: frame.toolCallId ?? null,
        toolName: frame.toolName ?? null,
        arguments: frame.arguments ?? null,
        currentApproverId: frame.currentApproverId ?? null,
      },
    });
    return events;
  }

  if (type === "agentRun") {
    if (state.text) {
      events.push({ type: "TEXT_MESSAGE_END", messageId: state.text.messageId });
      state.text = null;
    }
    const run = frame.run || {};
    const terminalEvents = terminalRunDeltaEvents({ ...run, threadId: ctx.threadId });
    const lastEvent = terminalEvents.at(-1);
    if (lastEvent?.type === "RUN_FINISHED" && !lastEvent.outcome && state.toolStarted && state.toolResults) {
      const pendingToolCallIds = [...state.toolStarted].filter((id) => !state.toolResults.has(id));
      if (pendingToolCallIds.length > 0 && (run.status === "completed" || run.status === "interrupted")) {
        terminalEvents[terminalEvents.length - 1] = { ...lastEvent, outcome: { type: "success", pendingToolCallIds } };
      }
    }
    events.push(...terminalEvents);
    if (isAgUiTerminalRun(run)) {
      state.done = true;
      // Keep the mapper's run document current so a later room-state snapshot
      // never restores a stale "running" status.
      state.run = { ...(state.run || {}), status: String(run.status || "").toLowerCase() };
    }
  }
  return events;
}

export function createAgUiRoomMapper({
  runId,
  threadId,
  agentId = null,
  run = null,
  now = () => Date.now(),
}) {
  const state = {
    text: null,
    done: false,
    toolStarted: new Set(),
    toolResults: new Set(),
    roomState: null,
    stateSnapshotAt: 0,
    deltasSinceSnapshot: 0,
    run:
      run && typeof run === "object"
        ? run
        : { runId, threadId, roomId: threadId, agentId, status: "running" },
  };
  return {
    get done() {
      return state.done;
    },
    get roomState() {
      return state.roomState;
    },
    map(frame) {
      return roomFrameToAgUiEvents(frame, { runId, threadId, agentId, state, now });
    },
  };
}

export function encodeAgUiSse(events, { done = false } = {}) {
  const frames = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
  // [DONE] is an OpenAI convention, not AG-UI: only opt in for legacy callers.
  return done ? `${frames}data: [DONE]\n\n` : frames;
}
