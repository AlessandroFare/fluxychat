import { describe, expect, it } from "vitest";
import { agentRunToAgUiEvents, encodeAgUiSse } from "./ag-ui-room.js";

describe("ag-ui-room", () => {
  it("maps a run with tools to AG-UI events", () => {
    const events = agentRunToAgUiEvents({
      id: "run_1",
      agentId: "bot_1",
      roomId: "r1",
      status: "completed",
      latencyMs: 12,
      estimatedCost: 0.01,
      toolCalls: [{ id: "c1", name: "search", arguments: { q: "sku" }, result: { hits: 1 } }],
    });
    expect(events[0].type).toBe("RUN_STARTED");
    expect(events.some((e) => e.type === "TOOL_CALL_START")).toBe(true);
    expect(events.at(-1).type).toBe("RUN_FINISHED");
  });

  it("replays the durable partial as an assistant text message", () => {
    const events = agentRunToAgUiEvents({
      id: "run_2",
      status: "running",
      partialContent: "Hello wor",
      updatedAt: "2026-12-06T10:00:00.000Z",
    });
    expect(events[1]).toEqual({
      type: "TEXT_MESSAGE_START",
      messageId: "run_2:text",
      role: "assistant",
    });
    expect(events[2]).toEqual({
      type: "TEXT_MESSAGE_CONTENT",
      messageId: "run_2:text",
      delta: "Hello wor",
    });
    expect(events[3].type).toBe("TEXT_MESSAGE_END");
    expect(events.at(-1)).toMatchObject({
      type: "RUN_FINISHED",
      updatedAt: "2026-12-06T10:00:00.000Z",
    });
  });

  it("skips text events when there is no partial yet", () => {
    const events = agentRunToAgUiEvents({ id: "run_3", status: "running", partialContent: "" });
    expect(events.some((e) => e.type === "TEXT_MESSAGE_START")).toBe(false);
  });

  it("encodes SSE frames", () => {
    const sse = encodeAgUiSse([{ type: "RUN_STARTED", runId: "a" }]);
    expect(sse).toContain("data: {");
    expect(sse).toContain("[DONE]");
  });
});
