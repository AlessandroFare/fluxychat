/**
 * AG-UI conformance: every event the mapper produces is fed into the official
 * `@ag-ui/core` zod schemas (the reference parser), plus the ordering rules of
 * the spec that the schema alone cannot express. `@ag-ui/core` is a
 * devDependency: it is the standard we implement, not runtime code.
 */
import { describe, expect, it } from "vitest";
import { EventSchema, InterruptSchema, RunAgentInputSchema } from "@ag-ui/core/schemas";
import {
  agentRunToAgUiEvents,
  createAgUiRoomMapper,
  encodeAgUiSse,
} from "./ag-ui-room.js";

const TERMINAL = new Set(["RUN_FINISHED", "RUN_ERROR"]);

function schemaErrors(events) {
  const errors = [];
  for (const event of events) {
    const parsed = EventSchema.safeParse(event);
    if (!parsed.success) {
      errors.push(
        `${event.type}: ${parsed.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}`,
      );
    }
  }
  return errors;
}

/**
 * Ordering rules from the AG-UI events spec:
 * RUN_STARTED first and once, a terminal event last and at most one,
 * text/tool sub-events only against an open message / started call.
 */
function sequenceErrors(events) {
  const errors = [];
  if (!events.length) return ["empty stream"];
  if (events[0].type !== "RUN_STARTED") errors.push("first event is not RUN_STARTED");
  const openText = new Set();
  const startedTools = new Set();
  events.forEach((event, index) => {
    if (TERMINAL.has(event.type) && index !== events.length - 1) {
      errors.push(`${event.type} is not the last event`);
    }
    if (event.type === "RUN_STARTED" && index !== 0) errors.push("RUN_STARTED repeated");
    if (event.type === "TEXT_MESSAGE_START") {
      if (openText.has(event.messageId)) errors.push(`TEXT_MESSAGE_START repeated: ${event.messageId}`);
      openText.add(event.messageId);
    }
    if (event.type === "TEXT_MESSAGE_CONTENT" || event.type === "TEXT_MESSAGE_END") {
      if (!openText.has(event.messageId)) errors.push(`${event.type} for closed message ${event.messageId}`);
      if (event.type === "TEXT_MESSAGE_END") openText.delete(event.messageId);
    }
    if (event.type === "TOOL_CALL_START") {
      if (startedTools.has(event.toolCallId)) errors.push(`TOOL_CALL_START repeated: ${event.toolCallId}`);
      startedTools.add(event.toolCallId);
    }
    if (
      (event.type === "TOOL_CALL_ARGS" || event.type === "TOOL_CALL_END") &&
      !startedTools.has(event.toolCallId)
    ) {
      errors.push(`${event.type} for unstarted call ${event.toolCallId}`);
    }
    // TOOL_CALL_RESULT may legitimately arrive without a local START: a resume
    // answers a call the client already knows from the interrupted run.
  });
  if (!TERMINAL.has(events.at(-1).type)) errors.push("stream does not end with RUN_FINISHED/RUN_ERROR");
  return errors;
}

function expectConformant(events) {
  expect(schemaErrors(events)).toEqual([]);
  expect(sequenceErrors(events)).toEqual([]);
  return events;
}

describe("AG-UI conformance (@ag-ui/core)", () => {
  it("replays a completed run as schema-valid, ordered events", () => {
    expectConformant(
      agentRunToAgUiEvents({
        id: "run_1",
        agentId: "bot_1",
        roomId: "room_1",
        status: "completed",
        latencyMs: 12,
        estimatedCost: 0.01,
        partialContent: "Hello",
        toolCalls: [{ id: "c1", name: "search", arguments: { q: "sku" }, result: { hits: 1 } }],
      }),
    );
  });

  it("ends a failed run with RUN_ERROR", () => {
    const events = expectConformant(
      agentRunToAgUiEvents({ id: "run_2", roomId: "room_1", status: "failed", error: "model_timeout" }),
    );
    expect(events.at(-1)).toMatchObject({ type: "RUN_ERROR", message: "model_timeout" });
  });

  it("finishes an interrupted run with schema-valid interrupts", () => {
    const interrupts = [
      {
        id: "int_1",
        reason: "tool_call",
        message: 'Tool "refund" requires human approval',
        toolCallId: "c1",
        responseSchema: { type: "object", properties: { decision: { type: "string" } } },
        metadata: { kind: "approval", runId: "run_3" },
      },
    ];
    for (const interrupt of interrupts) expect(InterruptSchema.safeParse(interrupt).success).toBe(true);
    const events = expectConformant(
      agentRunToAgUiEvents({ id: "run_3", roomId: "room_1", status: "interrupted" }, { interrupts }),
    );
    expect(events.at(-1)).toMatchObject({
      type: "RUN_FINISHED",
      outcome: { type: "interrupt", interrupts },
    });
  });

  it("maps a live room sequence to schema-valid, ordered events", () => {
    const mapper = createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1" });
    const frames = [
      { type: "history", messages: [{ id: 1, user_id: "u1", content: "hi" }, { id: 2, user_id: "bot_1", content: "hello" }] },
      { type: "derived", state: { turn: "ada", score: 1 } },
      { type: "derived", state: { turn: "ada", score: 2 } },
      { type: "extension_snapshot", id: "game", ext: { score: 3 } },
      { type: "a2ui_surface", catalogVersion: "0.9", components: [{ type: "Card" }], actions: [] },
      { type: "agent_plan", runId: "run_1", agentId: "bot_1", plan: { title: "Agent run", tasks: [{ id: "t1", title: "Execute", status: "in_progress" }] }, progress: { total: 1, complete: 0, inProgress: 1, pending: 0, errors: 0 } },
      { type: "message", id: 7, userId: "bot_1", content: "", streaming: true, runId: "run_1" },
      { type: "edit", id: 7, userId: "bot_1", content: "Hel", streaming: true, runId: "run_1" },
      { type: "edit", id: 7, userId: "bot_1", content: "Hello", streaming: false, runId: "run_1" },
      { type: "tool_call", runId: "run_1", agentId: "bot_1", toolCallId: "c9", name: "search", arguments: { q: "x" } },
      { type: "tool_result", runId: "run_1", agentId: "bot_1", toolCallId: "c9", result: { hits: 1 } },
      { type: "approval_requested", runId: "run_1", agentId: "bot_1", approvalRequestId: "a1", toolCallId: "c9", toolName: "refund", arguments: "{}", currentApproverId: "u2" },
      { type: "agentRun", run: { id: "run_1", status: "completed", latency_ms: 5, estimated_cost: 0.02 } },
    ];
    const events = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_1" },
      ...frames.flatMap((frame) => mapper.map(frame)),
    ];
    expectConformant(events);
  });

  it("keeps message ids unique when a room message is edited after its stream ended", () => {
    const mapper = createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1" });
    const events = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_1" },
      { type: "message", id: 7, userId: "bot_1", content: "", streaming: true, runId: "run_1" },
      { type: "edit", id: 7, userId: "bot_1", content: "Hello", streaming: false, runId: "run_1" },
      { type: "edit", id: 7, userId: "bot_1", content: "Hello world", streaming: false, runId: "run_1" },
      { type: "agentRun", run: { id: "run_1", status: "completed" } },
    ].flatMap((frame, index) =>
      index === 0 ? [frame] : mapper.map(frame),
    );
    expectConformant(events);
    const contents = events.filter((event) => event.type === "TEXT_MESSAGE_CONTENT");
    expect(contents.map((event) => event.delta).join("")).toBe("Hello world");
  });

  it("encodes SSE frames the reference parser can read, without [DONE]", () => {
    const events = agentRunToAgUiEvents({ id: "run_1", roomId: "room_1", status: "completed" });
    const sse = encodeAgUiSse(events);
    expect(sse).not.toContain("[DONE]");
    const frames = sse.split("\n\n").filter(Boolean);
    expect(frames.length).toBe(events.length);
    for (const frame of frames) {
      expect(frame.startsWith("data: ")).toBe(true);
      expect(() => JSON.parse(frame.slice("data: ".length))).not.toThrow();
    }
  });

  it("emits a re-delivered tool_call and tool_result exactly once per run", () => {
    const mapper = createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1" });
    const call = { type: "tool_call", runId: "run_1", agentId: "bot_1", toolCallId: "c9", name: "search", arguments: { q: "x" } };
    const result = { type: "tool_result", runId: "run_1", agentId: "bot_1", toolCallId: "c9", result: { hits: 1 } };
    const events = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_1" },
      ...mapper.map(call),
      ...mapper.map(call),
      ...mapper.map(result),
      ...mapper.map(result),
      ...mapper.map({ type: "agentRun", run: { id: "run_1", status: "completed" } }),
    ];
    expectConformant(events);
    expect(events.filter((e) => e.type === "TOOL_CALL_START")).toHaveLength(1);
    expect(events.filter((e) => e.type === "TOOL_CALL_RESULT")).toHaveLength(1);
  });

  it("reused tool-call id on a resumed run still starts before its args", () => {
    const first = createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1" });
    const firstEvents = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_1" },
      ...first.map({ type: "tool_call", runId: "run_1", agentId: "bot_1", toolCallId: "c9", name: "refund", arguments: {} }),
      ...first.map({ type: "agentRun", run: { id: "run_1", status: "interrupted" } }),
    ];
    expectConformant(firstEvents);

    const resumed = createAgUiRoomMapper({ runId: "run_2", threadId: "room_1", agentId: "bot_1" });
    const resumedEvents = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_2" },
      ...resumed.map({ type: "tool_call", runId: "run_2", agentId: "bot_1", toolCallId: "c9", name: "refund", arguments: { decision: "approve" } }),
      ...resumed.map({ type: "tool_result", runId: "run_2", agentId: "bot_1", toolCallId: "c9", result: { ok: true } }),
      ...resumed.map({ type: "agentRun", run: { id: "run_2", status: "completed" } }),
    ];
    expectConformant(resumedEvents);
    const types = resumedEvents.map((e) => e.type);
    expect(types.indexOf("TOOL_CALL_START")).toBeLessThan(types.indexOf("TOOL_CALL_ARGS"));
  });

  it("ends a live failed run with RUN_ERROR, never a success finish", () => {
    const mapper = createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1" });
    const events = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_1" },
      ...mapper.map({ type: "message", id: 7, userId: "bot_1", content: "Working", streaming: true, runId: "run_1" }),
      ...mapper.map({ type: "agentRun", run: { id: "run_1", status: "failed", error: "model_timeout" } }),
    ];
    expectConformant(events);
    expect(events.at(-1)).toMatchObject({ type: "RUN_ERROR", message: "model_timeout" });
    expect(events.some((e) => e.type === "RUN_FINISHED")).toBe(false);
  });

  it("ignores run frames delivered after the terminal event", () => {
    const mapper = createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1" });
    const events = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_1" },
      ...mapper.map({ type: "agentRun", run: { id: "run_1", status: "completed" } }),
      ...mapper.map({ type: "tool_call", runId: "run_1", agentId: "bot_1", toolCallId: "late", name: "search", arguments: {} }),
    ];
    expectConformant(events);
    expect(events.some((e) => e.toolCallId === "late")).toBe(false);
  });

  it("declares protocolVersion 1.0 on RUN_STARTED (AG-UI 1.0 producer rule)", () => {
    const events = agentRunToAgUiEvents({ id: "run_1", roomId: "room_1", status: "completed" });
    expect(events[0]).toMatchObject({ type: "RUN_STARTED", protocolVersion: "1.0" });
    expectConformant(events);
  });

  it("omits null protocol fields instead of emitting them (AG-UI 1.0)", () => {
    const events = agentRunToAgUiEvents({ id: "run_2", roomId: "room_1", status: "failed" });
    const snapshot = events.find((e) => e.type === "STATE_SNAPSHOT");
    expect(snapshot.snapshot.run).not.toHaveProperty("latencyMs");
    expect(snapshot.snapshot.run).not.toHaveProperty("estimatedCost");
    expect(snapshot.snapshot.run).not.toHaveProperty("error");
    expect(events.at(-1)?.type).toBe("RUN_ERROR");

    const mapper = createAgUiRoomMapper({ runId: "run_3", threadId: "room_1", agentId: "bot_1" });
    const live = mapper.map({ type: "agentRun", run: { id: "run_3", status: "failed" } });
    const delta = live.find((e) => e.type === "STATE_DELTA");
    expect(delta.delta.map((op) => op.path)).toEqual(["/run/status"]);
  });

  it("ends cancelled runs with an explicit cancelled outcome", () => {
    const events = expectConformant(
      agentRunToAgUiEvents({ id: "run_4", roomId: "room_1", status: "cancelled" }),
    );
    expect(events.at(-1)).toMatchObject({ type: "RUN_FINISHED", outcome: { type: "cancelled" } });

    const mapper = createAgUiRoomMapper({ runId: "run_5", threadId: "room_1", agentId: "bot_1" });
    const live = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_5", protocolVersion: "1.0" },
      ...mapper.map({ type: "agentRun", run: { id: "run_5", status: "stopped" } }),
    ];
    expectConformant(live);
    expect(live.at(-1)).toMatchObject({ type: "RUN_FINISHED", outcome: { type: "cancelled" } });
  });

  it("finishes as success with pendingToolCallIds when a frontend tool is unanswered", () => {
    const events = expectConformant(
      agentRunToAgUiEvents({
        id: "run_6",
        roomId: "room_1",
        status: "completed",
        toolCalls: [
          { id: "c1", name: "search", arguments: { q: "x" }, result: { hits: 1 } },
          { id: "c2", name: "ask_user", arguments: { prompt: "Pick one" } },
        ],
      }),
    );
    expect(events.at(-1)).toMatchObject({
      type: "RUN_FINISHED",
      outcome: { type: "success", pendingToolCallIds: ["c2"] },
    });
    expect(events.some((e) => e.type === "TOOL_CALL_RESULT" && e.toolCallId === "c2")).toBe(false);
  });

  it("closes an open text message before a tool call starts", () => {
    const mapper = createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1" });
    const events = [
      { type: "RUN_STARTED", threadId: "room_1", runId: "run_1", protocolVersion: "1.0" },
      ...mapper.map({ type: "message", id: 7, userId: "bot_1", content: "", streaming: true, runId: "run_1" }),
      ...mapper.map({ type: "message", id: 7, userId: "bot_1", content: "Checking", streaming: true, runId: "run_1" }),
      ...mapper.map({ type: "tool_call", runId: "run_1", agentId: "bot_1", toolCallId: "c9", name: "search", arguments: { q: "x" } }),
      ...mapper.map({ type: "tool_result", runId: "run_1", agentId: "bot_1", toolCallId: "c9", result: { hits: 1 } }),
      ...mapper.map({ type: "agentRun", run: { id: "run_1", status: "completed" } }),
    ];
    expectConformant(events);
    const types = events.map((e) => e.type);
    expect(types.lastIndexOf("TEXT_MESSAGE_END")).toBeLessThan(types.indexOf("TOOL_CALL_START"));
  });

  it("keeps a denied tool result on approval-resume replay (not dropped)", () => {
    const events = expectConformant(
      agentRunToAgUiEvents({
        id: "run_7",
        roomId: "room_1",
        status: "completed",
        toolCalls: [{ id: "c1", name: "refund", arguments: {}, error: "tool-output-denied" }],
      }),
    );
    const result = events.find((e) => e.type === "TOOL_CALL_RESULT");
    expect(result).toMatchObject({ toolCallId: "c1", content: "tool-output-denied" });
  });

  it("lists every unanswered sibling in pendingToolCallIds, answered ones excluded", () => {
    const events = agentRunToAgUiEvents({
      id: "run_8",
      roomId: "room_1",
      status: "completed",
      toolCalls: [
        { id: "c1", name: "search", arguments: {}, result: { ok: true } },
        { id: "c2", name: "ask_user", arguments: {} },
        { id: "c3", name: "ask_user", arguments: {} },
      ],
    });
    expect(events.at(-1)).toMatchObject({
      type: "RUN_FINISHED",
      outcome: { type: "success", pendingToolCallIds: ["c2", "c3"] },
    });
  });

  it("preserves interrupt metadata verbatim in the outcome (ResumeEntry round-trip)", () => {
    const interrupts = [
      {
        id: "int_9",
        reason: "tool_call",
        message: "Tool requires approval",
        toolCallId: "c1",
        responseSchema: { type: "object", properties: { decision: { type: "string" } } },
        metadata: { kind: "approval", runId: "run_9", custom: "keep-me" },
      },
    ];
    const events = agentRunToAgUiEvents({ id: "run_9", roomId: "room_1", status: "interrupted" }, { interrupts });
    expect(events.at(-1)).toMatchObject({
      type: "RUN_FINISHED",
      outcome: { type: "interrupt", interrupts },
    });
  });

  it("accepts the canonical RunAgentInput shape (as sent by @ag-ui/client)", () => {
    const input = {
      threadId: "room_1",
      runId: "run_1",
      messages: [{ id: "m1", role: "user", content: "hi" }],
      tools: [],
      context: [],
      state: {},
      forwardedProps: { agentId: "bot_1" },
    };
    expect(RunAgentInputSchema.safeParse(input).success).toBe(true);
  });
});
