import { describe, it, expect } from "vitest";
import { createAgUiAdapter, mergeAgUiTextParts } from "./ag-ui-adapter";
import { createTextPart } from "./generative-ui";

describe("ag-ui-adapter", () => {
  it("accumulates text deltas into one text part", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-1");
    state = adapter.applyEvent(state, { type: "text_delta", delta: "Hello " });
    state = adapter.applyEvent(state, { type: "text_delta", delta: "world" });
    expect(state.parts).toHaveLength(1);
    expect(state.parts[0]).toEqual({ type: "text", text: "Hello world" });
  });

  it("maps tool call and result", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-2");
    state = adapter.applyEvent(state, {
      type: "tool_call",
      toolName: "search",
      toolCallId: "c1",
      args: { q: "fluxy" },
    });
    state = adapter.applyEvent(state, {
      type: "tool_result",
      toolName: "search",
      toolCallId: "c1",
      output: { hits: 1 },
    });
    expect(state.parts).toHaveLength(2);
    expect(state.parts[1].type).toBe("tool-search");
  });

  it("preserves unknown events", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-3");
    state = adapter.applyEvent(state, { type: "custom_ping", payload: 1 });
    expect(state.unknownEvents).toHaveLength(1);
  });

  it("tracks state snapshots, tool args and run errors", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-4");
    state = adapter.applyEvent(state, { type: "TOOL_CALL_START", toolCallId: "c1", toolCallName: "search" });
    state = adapter.applyEvent(state, { type: "TOOL_CALL_ARGS", toolCallId: "c1", delta: '{"q":"fluxy"}' });
    state = adapter.applyEvent(state, { type: "STATE_SNAPSHOT", snapshot: { run: { status: "running" } } });
    state = adapter.applyEvent(state, { type: "RUN_ERROR", message: "boom" });
    expect(state.parts[0]).toMatchObject({ toolName: "search", args: { q: "fluxy" } });
    expect(state.state).toEqual({ run: { status: "error", error: "boom" } });
  });

  it("applies STATE_DELTA ops without mutating the previous state", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-7");
    state = adapter.applyEvent(state, {
      type: "STATE_SNAPSHOT",
      snapshot: { run: { status: "running" }, room: { score: 1, tags: ["a"] } },
    });
    const previous = state.state;
    state = adapter.applyEvent(state, {
      type: "STATE_DELTA",
      delta: [
        { op: "replace", path: "/room/score", value: 2 },
        { op: "add", path: "/room/extra", value: { a: 1 } },
        { op: "remove", path: "/room/missing" },
        { op: "add", path: "/room/tags/-", value: "b" },
        { op: "bogus", path: "/room/score", value: 9 },
      ],
    });
    expect(state.state).toEqual({
      run: { status: "running" },
      room: { score: 2, tags: ["a", "b"], extra: { a: 1 } },
    });
    expect(previous).toEqual({ run: { status: "running" }, room: { score: 1, tags: ["a"] } });
  });

  it("tracks MESSAGES_SNAPSHOT, activities and CUSTOM events", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-8");
    state = adapter.applyEvent(state, {
      type: "MESSAGES_SNAPSHOT",
      messages: [{ id: "1", role: "user", content: "hi" }],
    });
    state = adapter.applyEvent(state, {
      type: "ACTIVITY_SNAPSHOT",
      messageId: "plan:run-8",
      activityType: "plan",
      content: { tasks: [] },
    });
    state = adapter.applyEvent(state, {
      type: "ACTIVITY_DELTA",
      messageId: "plan:run-8",
      patch: [{ op: "add", path: "/progress", value: { total: 1 } }],
    });
    // A delta without its snapshot is dropped.
    state = adapter.applyEvent(state, {
      type: "ACTIVITY_DELTA",
      messageId: "plan:unknown",
      patch: [{ op: "add", path: "/x", value: 1 }],
    });
    state = adapter.applyEvent(state, { type: "CUSTOM", name: "a2ui", value: { components: [] } });
    expect(state.messages).toEqual([{ id: "1", role: "user", content: "hi" }]);
    expect(state.activities["plan:run-8"]).toEqual({
      activityType: "plan",
      content: { tasks: [], progress: { total: 1 } },
    });
    expect(state.activities["plan:unknown"]).toBeUndefined();
    expect(state.customEvents).toEqual([
      { type: "CUSTOM", name: "a2ui", value: { components: [] } },
    ]);
  });

  it("captures interrupts carried by RUN_FINISHED", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-5");
    state = adapter.applyEvent(state, {
      type: "RUN_FINISHED",
      result: { interrupts: [{ id: "i1", reason: "tool_call" }] },
    });
    expect(state.interrupts).toEqual([{ id: "i1", reason: "tool_call" }]);
  });

  it("captures the interrupt outcome of a spec-shaped RUN_FINISHED", () => {
    const adapter = createAgUiAdapter();
    let state = adapter.createRun("run-6");
    const interrupts = [{ id: "i2", reason: "tool_call", toolCallId: "c1" }];
    state = adapter.applyEvent(state, {
      type: "RUN_FINISHED",
      threadId: "t1",
      runId: "run-6",
      outcome: { type: "interrupt", interrupts },
    });
    expect(state.interrupts).toEqual(interrupts);
  });

  it("round-trips parts to events", () => {
    const adapter = createAgUiAdapter();
    const parts = mergeAgUiTextParts([createTextPart("Hi"), createTextPart(" there")]);
    const events = adapter.partsToEvents(parts);
    expect(events[0]).toMatchObject({ type: "text_delta", delta: "Hi there" });
  });
});
