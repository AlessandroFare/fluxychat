import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FluxyChatClient } from "./client";
import { FluxyAuthError } from "./errors";

const baseUrl = "http://127.0.0.1:8787";

describe("FluxyChatClient REST request policy", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function client(options: { timeoutMs?: number; maxRetries?: number } = {}) {
    return new FluxyChatClient({ baseUrl, userId: "u", token: "jwt", ...options });
  }

  it("aborts a request that exceeds timeoutMs", async () => {
    fetchMock.mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    await expect(client({ timeoutMs: 20, maxRetries: 0 }).fetchMessages("lobby")).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a 429 response", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    await expect(client({ maxRetries: 2 }).fetchMessages("lobby")).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("waits Retry-After before retrying a 429", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "1" } }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const started = Date.now();
    await client({ maxRetries: 1 }).fetchMessages("lobby");
    expect(Date.now() - started).toBeGreaterThanOrEqual(950);
  });

  it("retries a 5xx response", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    await expect(client({ maxRetries: 1 }).fetchMessages("lobby")).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a network error", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messages: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    await expect(client({ maxRetries: 1 }).fetchMessages("lobby")).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 400 response", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 400 }));
    await expect(client({ maxRetries: 2 }).fetchMessages("lobby")).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops after maxRetries", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 503 }));
    await expect(client({ maxRetries: 1 }).fetchMessages("lobby")).rejects.toThrow(/503/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("FluxyChatClient without a token", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("createMessage rejects with FluxyAuthError instead of returning null", async () => {
    const client = new FluxyChatClient({ baseUrl, userId: "u" });
    await expect(client.createMessage("lobby", "hi")).rejects.toBeInstanceOf(FluxyAuthError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("triggerEvents rejects with FluxyAuthError", async () => {
    const client = new FluxyChatClient({ baseUrl, userId: "u" });
    await expect(client.triggerEvents({ roomIds: ["lobby"] })).rejects.toBeInstanceOf(FluxyAuthError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("listCommentThreads rejects with FluxyAuthError instead of returning []", async () => {
    const client = new FluxyChatClient({ baseUrl, userId: "u" });
    await expect(client.listCommentThreads("lobby")).rejects.toBeInstanceOf(FluxyAuthError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
