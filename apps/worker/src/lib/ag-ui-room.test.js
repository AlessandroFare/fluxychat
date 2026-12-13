import { describe, expect, it } from "vitest";
import {
  STATE_RESYNC_MS,
  agentRunToAgUiEvents,
  createAgUiRoomMapper,
  diffJsonPatch,
  encodeAgUiSse,
  roomFrameToAgUiEvents,
  toolCallToAgUiEvents,
} from "./ag-ui-room.js";

const RUN = {
  id: "run_1",
  agentId: "bot_1",
  roomId: "room_1",
  status: "completed",
  latencyMs: 12,
  estimatedCost: 0.01,
  partialContent: "Hello",
  toolCalls: [{ id: "c1", name: "search", arguments: { q: "sku" }, result: { hits: 1 } }],
};

describe("ag-ui-room replay", () => {
  it("maps a run to spec-shaped AG-UI events", () => {
    const events = agentRunToAgUiEvents(RUN);
    expect(events[0]).toEqual({ type: "RUN_STARTED", threadId: "room_1", runId: "run_1", protocolVersion: "1.0" });
    expect(events[1]).toEqual({
      type: "STATE_SNAPSHOT",
      snapshot: {
        run: {
          runId: "run_1",
          threadId: "room_1",
          roomId: "room_1",
          agentId: "bot_1",
          status: "completed",
        },
        room: {},
      },
    });
    expect(events[2]).toEqual({
      type: "TEXT_MESSAGE_START",
      messageId: "run_1:text",
      role: "assistant",
    });
    expect(events[3]).toEqual({
      type: "TEXT_MESSAGE_CONTENT",
      messageId: "run_1:text",
      delta: "Hello",
    });
    expect(events[4]).toEqual({ type: "TEXT_MESSAGE_END", messageId: "run_1:text" });
    expect(events.slice(5, 9)).toEqual([
      { type: "TOOL_CALL_START", toolCallId: "c1", toolCallName: "search" },
      { type: "TOOL_CALL_ARGS", toolCallId: "c1", delta: '{"q":"sku"}' },
      { type: "TOOL_CALL_END", toolCallId: "c1" },
      {
        type: "TOOL_CALL_RESULT",
        messageId: "c1:result",
        toolCallId: "c1",
        content: '{"hits":1}',
        role: "tool",
      },
    ]);
    expect(events.at(-2)).toMatchObject({
      type: "STATE_SNAPSHOT",
      snapshot: {
        run: { status: "completed", latencyMs: 12, estimatedCost: 0.01 },
      },
    });
    expect(events.at(-1)).toEqual({ type: "RUN_FINISHED", threadId: "room_1", runId: "run_1" });
  });

  it("uses deterministic tool call ids when the stored call has none", () => {
    const first = toolCallToAgUiEvents({ name: "search" }, { runId: "run_9", index: 2 });
    const second = toolCallToAgUiEvents({ name: "search" }, { runId: "run_9", index: 2 });
    expect(first).toEqual(second);
    expect(first[0].toolCallId).toBe("run_9:tool:2");
  });

  it("does not finish a run that is still running", () => {
    const events = agentRunToAgUiEvents({ id: "run_2", roomId: "room_1", status: "running", partialContent: "" });
    expect(events.some((event) => event.type === "RUN_FINISHED")).toBe(false);
    expect(events.some((event) => event.type === "RUN_ERROR")).toBe(false);
  });

  it("maps a failed run to RUN_ERROR instead of RUN_FINISHED", () => {
    const events = agentRunToAgUiEvents({
      id: "run_3",
      roomId: "room_1",
      status: "failed",
      error: "model_timeout",
    });
    expect(events.some((event) => event.type === "RUN_FINISHED")).toBe(false);
    expect(events.at(-1)).toEqual({ type: "RUN_ERROR", message: "model_timeout" });
  });

  it("finishes an interrupted run with the interrupt outcome", () => {
    const interrupts = [{ id: "i1", reason: "tool_call", toolCallId: "c1" }];
    const events = agentRunToAgUiEvents(
      { id: "run_4", roomId: "room_1", status: "interrupted", interrupts },
      { interrupts },
    );
    expect(events.at(-2)).toMatchObject({
      type: "STATE_SNAPSHOT",
      snapshot: { run: { status: "interrupted", interrupts } },
    });
    expect(events.at(-1)).toEqual({
      type: "RUN_FINISHED",
      threadId: "room_1",
      runId: "run_4",
      outcome: { type: "interrupt", interrupts },
    });
  });

  it("encodes SSE without the OpenAI [DONE] terminator by default", () => {
    const sse = encodeAgUiSse([{ type: "RUN_STARTED", runId: "a" }]);
    expect(sse).toBe('data: {"type":"RUN_STARTED","runId":"a"}\n\n');
    expect(encodeAgUiSse([{ type: "RUN_STARTED" }], { done: true })).toContain("data: [DONE]");
  });
});

describe("ag-ui-room live frame mapping", () => {
  it("streams text, tools and the terminal run, filtered by runId", () => {
    const mapper = createAgUiRoomMapper({
      runId: "run_1",
      threadId: "thread_1",
      agentId: "bot_1",
    });
    const frames = [
      { type: "history", messages: [] },
      { type: "message", id: 7, userId: "bot_1", content: "", streaming: true, runId: "run_1" },
      { type: "edit", id: 7, userId: "bot_1", content: "Hel", streaming: true, runId: "run_1" },
      { type: "edit", id: 7, userId: "bot_1", content: "Hello", streaming: false, runId: "run_1" },
      { type: "tool_call", runId: "run_1", agentId: "bot_1", toolCallId: "c1", name: "search", arguments: { q: "x" } },
      { type: "tool_result", runId: "run_1", agentId: "bot_1", toolCallId: "c1", result: { hits: 1 } },
      { type: "message", id: 8, userId: "bot_1", content: "other run", streaming: true, runId: "run_other" },
      { type: "agentRun", run: { id: "run_1", status: "completed", latency_ms: 5, estimated_cost: 0.02 } },
    ];
    const events = frames.flatMap((frame) => mapper.map(frame));
    expect(events.map((event) => event.type)).toEqual([
      "MESSAGES_SNAPSHOT",
      "TEXT_MESSAGE_START",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_END",
      "TOOL_CALL_START",
      "TOOL_CALL_ARGS",
      "TOOL_CALL_END",
      "TOOL_CALL_RESULT",
      "STATE_DELTA",
      "RUN_FINISHED",
    ]);
    expect(events[2]).toEqual({ type: "TEXT_MESSAGE_CONTENT", messageId: "msg:7", delta: "Hel" });
    expect(events[3]).toEqual({ type: "TEXT_MESSAGE_CONTENT", messageId: "msg:7", delta: "lo" });
    expect(events[9]).toEqual({
      type: "STATE_DELTA",
      delta: [
        { op: "add", path: "/run/status", value: "completed" },
        { op: "add", path: "/run/latencyMs", value: 5 },
        { op: "add", path: "/run/estimatedCost", value: 0.02 },
      ],
    });
    expect(events.at(-1)).toEqual({ type: "RUN_FINISHED", threadId: "thread_1", runId: "run_1" });
    expect(mapper.done).toBe(true);
  });

  it("ignores frames from another agent even on the same runId", () => {
    const events = roomFrameToAgUiEvents(
      { type: "tool_call", runId: "run_1", agentId: "bot_other", toolCallId: "c1", name: "x" },
      { runId: "run_1", threadId: "t1", agentId: "bot_1", state: { text: null, done: false } },
    );
    expect(events).toEqual([]);
  });

  it("maps approval_requested to a CUSTOM event before the interrupt", () => {
    const events = roomFrameToAgUiEvents(
      {
        type: "approval_requested",
        runId: "run_1",
        agentId: "bot_1",
        approvalRequestId: "a1",
        toolCallId: "c1",
        toolName: "refund",
        arguments: "{}",
        currentApproverId: "u2",
      },
      { runId: "run_1", threadId: "t1", agentId: "bot_1", state: { text: null, done: false } },
    );
    expect(events).toEqual([
      {
        type: "CUSTOM",
        name: "approval_requested",
        value: {
          approvalRequestId: "a1",
          toolCallId: "c1",
          toolName: "refund",
          arguments: "{}",
          currentApproverId: "u2",
        },
      },
    ]);
  });
});

describe("ag-ui-room shared state and generative UI", () => {
  const mapper = (now = () => Date.now()) =>
    createAgUiRoomMapper({ runId: "run_1", threadId: "room_1", agentId: "bot_1", now });

  it("starts from a room snapshot, then emits JSON Patch deltas", () => {
    const m = mapper();
    expect(m.map({ type: "derived", roomId: "room_1", state: { turn: "ada", score: 1 } })).toEqual([
      {
        type: "STATE_SNAPSHOT",
        snapshot: {
          run: { runId: "run_1", threadId: "room_1", roomId: "room_1", agentId: "bot_1", status: "running" },
          room: { turn: "ada", score: 1 },
        },
      },
    ]);
    expect(m.map({ type: "derived", state: { turn: "ada", score: 2 } })).toEqual([
      { type: "STATE_DELTA", delta: [{ op: "replace", path: "/room/score", value: 2 }] },
    ]);
    // Unchanged state: no event.
    expect(m.map({ type: "derived", state: { turn: "ada", score: 2 } })).toEqual([]);
    expect(m.map({ type: "derived", state: { turn: "grace", score: 2, extra: { a: 1 } } })).toEqual([
      {
        type: "STATE_DELTA",
        delta: [
          { op: "replace", path: "/room/turn", value: "grace" },
          { op: "add", path: "/room/extra", value: { a: 1 } },
        ],
      },
    ]);
    expect(m.map({ type: "derived", state: { score: 2 } })).toEqual([
      { type: "STATE_DELTA", delta: [{ op: "remove", path: "/room/turn" }, { op: "remove", path: "/room/extra" }] },
    ]);
    expect(m.roomState).toEqual({ score: 2 });
  });

  it("re-snapshots after the resync window even without a gap in deltas", () => {
    let now = 1_000;
    const m = mapper(() => now);
    m.map({ type: "derived", state: { a: 1 } });
    now += STATE_RESYNC_MS - 1;
    expect(m.map({ type: "derived", state: { a: 2 } })[0].type).toBe("STATE_DELTA");
    now += 1;
    const resync = m.map({ type: "derived", state: { a: 3 } });
    expect(resync).toEqual([
      {
        type: "STATE_SNAPSHOT",
        snapshot: {
          run: { runId: "run_1", threadId: "room_1", roomId: "room_1", agentId: "bot_1", status: "running" },
          room: { a: 3 },
        },
      },
    ]);
  });

  it("never forwards an oversized room state", () => {
    const m = mapper();
    m.map({ type: "derived", state: { a: 1 } });
    expect(m.map({ type: "derived", state: { blob: "x".repeat(20_000) } })).toEqual([]);
    expect(m.roomState).toEqual({ a: 1 });
  });

  it("maps the room history to MESSAGES_SNAPSHOT", () => {
    const events = roomFrameToAgUiEvents(
      {
        type: "history",
        messages: [
          { id: 1, user_id: "u1", content: "hi" },
          { id: 2, user_id: "bot_1", content: "hello" },
          { id: 3, user_id: "bot_1", content: "[deleted]", deleted_at: "2026-12-09T00:00:00Z" },
          { id: 4, user_id: "u1", content: "" },
        ],
      },
      { runId: "run_1", agentId: "bot_1" },
    );
    expect(events).toEqual([
      {
        type: "MESSAGES_SNAPSHOT",
        messages: [
          { id: "1", role: "user", content: "hi" },
          { id: "2", role: "assistant", content: "hello" },
        ],
      },
    ]);
  });

  it("maps A2UI surfaces to CUSTOM and extensions to the state document", () => {
    const a2ui = roomFrameToAgUiEvents(
      {
        type: "a2ui_surface",
        catalogVersion: "0.9",
        components: [{ type: "Card", props: {} }],
        actions: [],
      },
      { runId: "run_1" },
    );
    expect(a2ui).toEqual([
      {
        type: "CUSTOM",
        name: "a2ui",
        value: { catalogVersion: "0.9", components: [{ type: "Card", props: {} }], actions: [] },
      },
    ]);
    const extension = roomFrameToAgUiEvents(
      { type: "extension_snapshot", id: "game", ext: { score: 3 } },
      { runId: "run_1" },
    );
    expect(extension).toEqual([
      { type: "STATE_DELTA", delta: [{ op: "add", path: "/extensions/game", value: { score: 3 } }] },
    ]);
  });

  it("maps the agent plan to ACTIVITY_SNAPSHOT, scoped to its run", () => {
    const m = mapper();
    expect(
      m.map({
        type: "agent_plan",
        runId: "run_1",
        agentId: "bot_1",
        plan: { title: "Agent run", tasks: [{ id: "t1", title: "Execute", status: "in_progress" }] },
        progress: { total: 1, complete: 0, inProgress: 1, pending: 0, errors: 0 },
      }),
    ).toEqual([
      {
        type: "ACTIVITY_SNAPSHOT",
        messageId: "plan:run_1",
        activityType: "plan",
        content: {
          title: "Agent run",
          tasks: [{ id: "t1", title: "Execute", status: "in_progress" }],
          progress: { total: 1, complete: 0, inProgress: 1, pending: 0, errors: 0 },
        },
        replace: true,
      },
    ]);
    expect(m.map({ type: "agent_plan", runId: "run_other", plan: { title: "x" } })).toEqual([]);
    // A second announcement of the same plan is an ACTIVITY_DELTA patch.
    expect(
      m.map({
        type: "agent_plan",
        runId: "run_1",
        agentId: "bot_1",
        plan: { title: "Agent run", tasks: [{ id: "t1", title: "Execute", status: "complete" }] },
        progress: { total: 1, complete: 1, inProgress: 0, pending: 0, errors: 0 },
      }),
    ).toEqual([
      {
        type: "ACTIVITY_DELTA",
        messageId: "plan:run_1",
        activityType: "plan",
        patch: [
          {
            op: "replace",
            path: "/tasks",
            value: [{ id: "t1", title: "Execute", status: "complete" }],
          },
          { op: "replace", path: "/progress/complete", value: 1 },
          { op: "replace", path: "/progress/inProgress", value: 0 },
        ],
      },
    ]);
    // Unchanged plan: nothing to emit.
    expect(
      m.map({
        type: "agent_plan",
        runId: "run_1",
        plan: { title: "Agent run", tasks: [{ id: "t1", title: "Execute", status: "complete" }] },
        progress: { total: 1, complete: 1, inProgress: 0, pending: 0, errors: 0 },
      }),
    ).toEqual([]);
  });

  it("diffs nested objects and whole arrays", () => {
    expect(
      diffJsonPatch(
        { a: { b: 1, c: [1, 2] }, d: "x" },
        { a: { b: 2, c: [1, 2, 3] }, e: true },
      ),
    ).toEqual([
      { op: "remove", path: "/d" },
      { op: "replace", path: "/a/b", value: 2 },
      { op: "replace", path: "/a/c", value: [1, 2, 3] },
      { op: "add", path: "/e", value: true },
    ]);
    expect(diffJsonPatch({ "a/b": 1 }, { "a/b": 2 })).toEqual([
      { op: "replace", path: "/a~1b", value: 2 },
    ]);
  });
});
