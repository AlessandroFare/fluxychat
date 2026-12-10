import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWorkerStatus } from "./worker-status";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchWorkerStatus", () => {
  it("fetches GET /status on the worker and parses the payload", async () => {
    const payload = { ok: true, status: "up", uptimePercent: 100 };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => payload,
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchWorkerStatus();
    expect(result.data).toEqual(payload);
    expect(result.httpStatus).toBe(200);
    expect(result.error).toBeNull();
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/status$/);
  });

  it("returns an honest error (no fake data) on HTTP 429", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) })),
    );
    const result = await fetchWorkerStatus();
    expect(result.data).toBeNull();
    expect(result.httpStatus).toBe(429);
    expect(result.error).toContain("429");
  });

  it("returns an honest error when the worker is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection refused");
      }),
    );
    const result = await fetchWorkerStatus();
    expect(result.data).toBeNull();
    expect(result.error).toContain("connection refused");
  });
});
