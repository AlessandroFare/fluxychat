import { describe, expect, it, vi } from "vitest";
import { createMemoryOutboxStore, createOutboxProcessor } from "./outbox";

describe("offline outbox", () => {
  it("stores and processes entries", async () => {
    const store = createMemoryOutboxStore();
    const sender = vi.fn(async () => true);
    const processor = createOutboxProcessor({ store, sender, retryDelayMs: 50 });
    await store.push({
      id: "msg-1", roomId: "room-1", type: "message",
      payload: { text: "hello" }, createdAt: new Date().toISOString(),
      retryCount: 0, maxRetries: 5,
    });
    expect(await store.pendingCount()).toBe(1);
    processor.start();
    await vi.waitFor(() => expect(sender).toHaveBeenCalled(), { timeout: 2000 });
    processor.stop();
    expect(await store.pendingCount()).toBe(0);
  });

  it("retries on failure up to maxRetries", async () => {
    const store = createMemoryOutboxStore();
    let attempt = 0;
    const sender = vi.fn(async () => { attempt++; return false; });
    const processor = createOutboxProcessor({ store, sender, retryDelayMs: 50, maxRetries: 2 });
    await store.push({
      id: "fail-1", roomId: "room-1", type: "message",
      payload: {}, createdAt: new Date().toISOString(),
      retryCount: 0, maxRetries: 2,
    });
    processor.start();
    await vi.waitFor(() => expect(sender).toHaveBeenCalledTimes(2), { timeout: 5000, interval: 100 });
    processor.stop();
  });
});
