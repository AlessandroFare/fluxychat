import { describe, expect, it, vi } from "vitest";
import {
  FluxyMessageStream,
  type FluxyMessageStreamConnection,
  type FluxyMessageStreamEvent,
} from "./message-stream";

function mockConnection() {
  const sends: Record<string, unknown>[] = [];
  const listeners: Array<(event: FluxyMessageStreamEvent) => void> = [];

  const connection: FluxyMessageStreamConnection = {
    sendJson(payload: Record<string, unknown>) {
      sends.push(payload);
      if (payload.op === "start") {
        for (const listener of listeners) {
          listener({ type: "stream", op: "started", id: 42 });
        }
      }
    },
    addEventListener(_type: "message", listener: (event: FluxyMessageStreamEvent) => void) {
      listeners.push(listener);
    },
    removeEventListener(_type: "message", listener: (event: FluxyMessageStreamEvent) => void) {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
  };

  return { connection, sends, listenerCount: () => listeners.length };
}

describe("FluxyMessageStream", () => {
  it("emits stream start on first push", () => {
    const { connection, sends } = mockConnection();
    const stream = new FluxyMessageStream(connection, "agent-1");
    stream.push("Hello");
    expect(sends[0]).toMatchObject({
      type: "stream",
      op: "start",
      userId: "agent-1",
      content: "Hello",
    });
    expect(stream.activeMessageId).toBe(42);
  });

  it("ends with stream end frame", async () => {
    vi.useFakeTimers();
    const { connection, sends } = mockConnection();
    const stream = new FluxyMessageStream(connection, "agent-1", { flushIntervalMs: 50 });
    stream.push("Hi");
    vi.advanceTimersByTime(60);
    await Promise.resolve();
    stream.end();
    await vi.waitFor(() =>
      expect(sends.some((p) => p.type === "stream" && p.op === "end")).toBe(true),
    );
    vi.useRealTimers();
  });

  it("removes the capture listener on end (#26)", async () => {
    const { connection, listenerCount } = mockConnection();
    const stream = new FluxyMessageStream(connection, "agent-1");
    stream.push("Hello");
    expect(listenerCount()).toBe(1);
    stream.end();
    await vi.waitFor(() => expect(listenerCount()).toBe(0));
  });

  it("removes the capture listener on abort (#26)", () => {
    const { connection, listenerCount } = mockConnection();
    const stream = new FluxyMessageStream(connection, "agent-1");
    stream.push("Hello");
    stream.abort();
    expect(listenerCount()).toBe(0);
  });
});
