import { describe, expect, it, vi } from "vitest";
import { createLaneProcessor, createChaosHarness } from "./outbox-lanes";

describe("transient/durable lanes", () => {
  it("processes messages in priority order", async () => {
    const processor = createLaneProcessor<string>();
    const processed: string[] = [];
    processor.registerHandler("transient", async (msg) => { processed.push(msg.payload); });
    processor.start();
    processor.enqueue({ id: "2", lane: "transient", roomId: "r1", payload: "low", priority: 1, createdAt: new Date().toISOString() });
    processor.enqueue({ id: "1", lane: "transient", roomId: "r1", payload: "high", priority: 10, createdAt: new Date().toISOString() });
    await vi.waitFor(() => expect(processed.length).toBe(2), { timeout: 2000 });
    processor.stop();
    expect(processed[0]).toBe("high");
    expect(processed[1]).toBe("low");
  });

  it("moves durable failures to outbox", async () => {
    const outbox = {
      entries: [] as unknown[],
      async push(entry: unknown) { this.entries.push(entry); },
      async peek() { return []; },
      async remove() {},
      async markFailed() {},
      async pendingCount() { return this.entries.length; },
      async clear() { this.entries = []; },
    };
    const processor = createLaneProcessor<string>(outbox);
    processor.registerHandler("durable", async () => { throw new Error("fail"); });
    processor.start();
    processor.enqueue({ id: "d1", lane: "durable", roomId: "r1", payload: "test", priority: 0, createdAt: new Date().toISOString() });
    await vi.waitFor(() => expect(outbox.pendingCount()).resolves.toBe(1), { timeout: 2000 });
    processor.stop();
  });

  it("reports queue depth", () => {
    const processor = createLaneProcessor();
    expect(processor.getQueueDepth()).toBe(0);
    processor.enqueue({ id: "1", lane: "transient", roomId: "r1", payload: "a", priority: 0, createdAt: "" });
    processor.enqueue({ id: "2", lane: "durable", roomId: "r1", payload: "b", priority: 0, createdAt: "" });
    expect(processor.getQueueDepth("transient")).toBe(1);
    expect(processor.getQueueDepth("durable")).toBe(1);
    expect(processor.getQueueDepth()).toBe(2);
  });
});

describe("chaos harness", () => {
  it("passes through successful sends", async () => {
    const inner = vi.fn(async () => true);
    const chaos = createChaosHarness(inner);
    const ok = await chaos.send("test");
    expect(ok).toBe(true);
    expect(chaos.getSentCount()).toBe(1);
  });

  it("simulates random failures", async () => {
    const inner = vi.fn(async () => true);
    const chaos = createChaosHarness(inner, { failureRate: 1 });
    const ok = await chaos.send("test");
    expect(ok).toBe(false);
    expect(chaos.getEvents().some((e) => e.type === "send_failure")).toBe(true);
  });

  it("simulates disconnect after N sends", async () => {
    const inner = vi.fn(async () => true);
    const chaos = createChaosHarness(inner, { disconnectAfter: 2, maxReconnectDelay: 50 });
    expect(await chaos.send("a")).toBe(true);
    expect(await chaos.send("b")).toBe(true);
    expect(await chaos.send("c")).toBe(false);
    expect(chaos.isDisconnected()).toBe(true);
    await vi.waitFor(() => expect(chaos.isDisconnected()).toBe(false), { timeout: 500 });
  });

  it("records events", async () => {
    const inner = vi.fn(async () => true);
    const chaos = createChaosHarness(inner, { failureRate: 1, disconnectAfter: 1, maxReconnectDelay: 50 });
    await chaos.send("x");
    await chaos.send("y");
    expect(chaos.getEvents().length).toBeGreaterThanOrEqual(2);
  });
});
