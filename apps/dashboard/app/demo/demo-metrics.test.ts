import { describe, expect, it, vi } from "vitest";
import {
  buildDemoMetricPayload,
  recordLocalDemoMetric,
  sendDemoMetric,
  DEMO_METRICS_STORAGE_KEY,
} from "./demo-metrics";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    dump: () => Object.fromEntries(map),
  };
}

describe("buildDemoMetricPayload", () => {
  it("keeps exactly the allowlisted fields per event", () => {
    expect(buildDemoMetricPayload({ event: "mission_complete", missionId: "approve" })).toEqual({
      event: "mission_complete",
      missionId: "approve",
    });
    expect(buildDemoMetricPayload({ event: "replay_done", restored: 3, durationSec: 1.2 })).toEqual({
      event: "replay_done",
      restored: 3,
      durationSec: 1.2,
    });
    expect(buildDemoMetricPayload({ event: "snippet_copied" })).toEqual({
      event: "snippet_copied",
    });
    expect(
      buildDemoMetricPayload({ event: "scenario_selected", scenarioId: "fleet" }),
    ).toEqual({ event: "scenario_selected", scenarioId: "fleet" });
  });
});

describe("recordLocalDemoMetric", () => {
  it("increments composite counters in storage", () => {
    const storage = memoryStorage();
    recordLocalDemoMetric({ event: "mission_complete", missionId: "enter" }, storage);
    recordLocalDemoMetric({ event: "mission_complete", missionId: "enter" }, storage);
    const counts = recordLocalDemoMetric(
      { event: "cta_click", cta: "npx" },
      storage,
    );
    expect(counts["mission_complete:missionId:enter"]).toBe(2);
    expect(counts["cta_click:cta:npx"]).toBe(1);
    expect(storage.dump()[DEMO_METRICS_STORAGE_KEY]).toContain("mission_complete");
  });

  it("tolerates corrupt stored counters and throwing storage", () => {
    const corrupt = memoryStorage({ [DEMO_METRICS_STORAGE_KEY]: "{not json" });
    expect(recordLocalDemoMetric({ event: "snippet_copied" }, corrupt)["snippet_copied"]).toBe(1);
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(() => recordLocalDemoMetric({ event: "snippet_copied" }, broken)).not.toThrow();
  });
});

describe("sendDemoMetric", () => {
  it("posts fire-and-forget to /demo/events and records locally", async () => {
    const storage = memoryStorage();
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    sendDemoMetric(
      "https://worker.example/",
      { event: "mission_complete", missionId: "agent" },
      { fetchFn: fetchFn as never, storage },
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchFn.mock.calls as unknown as [string, RequestInit][])[0];
    expect(url).toBe("https://worker.example/demo/events");
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(String(init.body))).toEqual({
      event: "mission_complete",
      missionId: "agent",
    });
    await Promise.resolve();
    expect(storage.dump()[DEMO_METRICS_STORAGE_KEY]).toContain("mission_complete:missionId:agent");
  });

  it("never throws when fetch rejects and still records the local counter", async () => {
    const storage = memoryStorage();
    const fetchFn = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(() =>
      sendDemoMetric("https://worker.example", { event: "snippet_copied" }, {
        fetchFn: fetchFn as never,
        storage,
      }),
    ).not.toThrow();
    // Flush the swallowed rejection handler.
    await Promise.resolve();
    await Promise.resolve();
    expect(storage.dump()[DEMO_METRICS_STORAGE_KEY]).toContain("snippet_copied");
  });

  it("skips the network entirely without a worker URL", () => {
    const storage = memoryStorage();
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    sendDemoMetric(undefined, { event: "snippet_copied" }, { fetchFn: fetchFn as never, storage });
    sendDemoMetric("", { event: "snippet_copied" }, { fetchFn: fetchFn as never, storage });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(storage.dump()[DEMO_METRICS_STORAGE_KEY]).toContain("snippet_copied");
  });
});
