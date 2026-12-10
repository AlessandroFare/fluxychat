import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HEALTH_SNAPSHOT_INTERVAL_MS,
  aggregateHealthSnapshots,
  getHealthStatusSummary,
  recordHealthSnapshot,
} from "./health-snapshot.js";

const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const MIN = 60000;

function fakeDb({ rows = [], failRun = false, failAll = false } = {}) {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      const entry = { sql, params: [] };
      statements.push(entry);
      return {
        bind(...params) {
          entry.params = params;
          return this;
        },
        async run() {
          if (failRun) throw new Error("d1 unavailable");
          return { meta: { changes: 1 } };
        },
        async all() {
          if (failAll) throw new Error("no such table: health_snapshots");
          return { results: rows };
        },
        async first() {
          return null;
        },
      };
    },
  };
}

const fullEnv = () => ({
  DB: fakeDb(),
  ROOM: {},
  RATE_LIMIT_KV: {},
  ATTACHMENTS: {},
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("recordHealthSnapshot", () => {
  it("inserts an up snapshot with fixed ts, the /health version and a numeric latency", async () => {
    const env = fullEnv();
    const result = await recordHealthSnapshot(env, { now: NOW });
    expect(result).toMatchObject({ recorded: true, status: "up", ts: NOW });
    expect(Number.isInteger(result.latencyMs)).toBe(true);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    const insert = env.DB.statements.find((s) => s.sql.startsWith("INSERT INTO health_snapshots"));
    expect(insert).toBeTruthy();
    expect(insert.params).toEqual([
      NOW,
      new Date(NOW).toISOString(),
      "up",
      result.latencyMs,
      "0.2.0",
    ]);
  });

  it("mirrors /health: optional binding missing is degraded, critical missing is down", async () => {
    const degradedEnv = { DB: fakeDb(), ROOM: {}, ATTACHMENTS: {} };
    const degraded = await recordHealthSnapshot(degradedEnv, { now: NOW });
    expect(degraded.status).toBe("degraded");
    expect(Number.isInteger(degraded.latencyMs)).toBe(true);
    expect(degraded.latencyMs).toBeGreaterThanOrEqual(0);

    const downEnv = { DB: fakeDb(), RATE_LIMIT_KV: {}, ATTACHMENTS: {} };
    const down = await recordHealthSnapshot(downEnv, { now: NOW });
    expect(down.status).toBe("down");
    expect(Number.isInteger(down.latencyMs)).toBe(true);
    expect(down.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("fails open without a database or when the insert throws", async () => {
    expect(await recordHealthSnapshot({}, { now: NOW })).toMatchObject({
      recorded: false,
      latencyMs: null,
      reason: "no_database",
    });

    vi.spyOn(console, "error").mockImplementation(() => {});
    const env = { DB: fakeDb({ failRun: true }), ROOM: {} };
    expect(await recordHealthSnapshot(env, { now: NOW })).toMatchObject({
      recorded: false,
      latencyMs: null,
      reason: "insert_failed",
    });
  });
});

describe("aggregateHealthSnapshots", () => {
  it("declares gaps: missing samples are neither up nor down", () => {
    const start = NOW - 20 * MIN;
    const rows = [
      { ts_ms: start, status: "up" },
      { ts_ms: start + 5 * MIN, status: "down" },
      { ts_ms: start + 10 * MIN, status: "down" },
      // start + 15m missing: a declared gap, not an outage and not uptime.
      { ts_ms: start + 20 * MIN, status: "up" },
    ];
    const summary = aggregateHealthSnapshots(rows, { now: NOW, windowDays: 2 });
    expect(summary.counts).toEqual({ up: 2, degraded: 0, down: 2, total: 4 });
    expect(summary.uptimePercent).toBe(50);
    expect(summary.coverage.presentSamples).toBe(4);
    expect(summary.coverage.expectedSamples).toBe(5);
    expect(summary.coverage.missingSamples).toBe(1);
    expect(summary.coverage.coveragePercent).toBe(80);
    expect(summary.coverage.partialWindow).toBe(true);
    expect(summary.status).toBe("up");
    expect(summary.days).toHaveLength(2);
    expect(summary.days[1].status).toBe("down");
    expect(summary.days[0].status).toBe("no-data");
    expect(summary.incidents).toEqual([
      {
        status: "down",
        startedAt: new Date(start + 5 * MIN).toISOString(),
        endedAt: new Date(start + 10 * MIN).toISOString(),
        samples: 2,
        ongoing: false,
      },
    ]);
  });

  it("splits incidents across unknown gaps and marks a trailing run ongoing", () => {
    const start = NOW - 30 * MIN;
    const rows = [
      { ts_ms: start, status: "degraded" },
      { ts_ms: start + 25 * MIN, status: "degraded" },
      { ts_ms: start + 30 * MIN, status: "degraded" },
    ];
    const summary = aggregateHealthSnapshots(rows, { now: NOW, windowDays: 2 });
    expect(summary.uptimePercent).toBe(0);
    expect(summary.status).toBe("degraded");
    expect(summary.incidents).toHaveLength(2);
    expect(summary.incidents[0].ongoing).toBe(true);
    expect(summary.incidents[0].samples).toBe(2);
    expect(summary.incidents[1].samples).toBe(1);
    // degraded counts as not-up, and it is visible in counts, not hidden.
    expect(summary.counts.degraded).toBe(3);
  });

  it("returns an honest empty summary when there are no samples", () => {
    const summary = aggregateHealthSnapshots([], { now: NOW });
    expect(summary.uptimePercent).toBeNull();
    expect(summary.status).toBe("unknown");
    expect(summary.current.ts).toBeNull();
    expect(summary.coverage.dataFrom).toBeNull();
    expect(summary.coverage.partialWindow).toBe(true);
    expect(summary.days).toHaveLength(90);
    expect(summary.days.every((d) => d.status === "no-data")).toBe(true);
    expect(summary.incidents).toEqual([]);
  });

  it("ignores rows outside the window and averages only present latency values", () => {
    const rows = [
      { ts_ms: NOW - 100 * 86400000, status: "down", latency_ms: 999 },
      { ts_ms: NOW - 5 * MIN, status: "up", latency_ms: 10 },
      { ts_ms: NOW, status: "up", latency_ms: 20 },
    ];
    const summary = aggregateHealthSnapshots(rows, { now: NOW });
    expect(summary.counts.total).toBe(2);
    expect(summary.latency).toEqual({ avgMs: 15, samplesWithLatency: 2 });
    expect(summary.coverage.expectedSamples).toBe(2);
  });
});

describe("getHealthStatusSummary", () => {
  it("aggregates rows read from D1", async () => {
    const env = {
      DB: fakeDb({
        rows: [
          { ts_ms: NOW - 5 * MIN, status: "up", latency_ms: null, version: "0.2.0" },
          { ts_ms: NOW, status: "up", latency_ms: null, version: "0.2.0" },
        ],
      }),
    };
    const summary = await getHealthStatusSummary(env, { now: NOW });
    expect(summary.dataAvailable).toBe(true);
    expect(summary.uptimePercent).toBe(100);
    expect(summary.latestVersion).toBe("0.2.0");
  });

  it("returns an empty summary (not a throw) before the migration lands", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const summary = await getHealthStatusSummary({ DB: fakeDb({ failAll: true }) }, { now: NOW });
    expect(summary.dataAvailable).toBe(false);
    expect(summary.uptimePercent).toBeNull();
    expect(summary.status).toBe("unknown");
  });

  it("uses the declared 5-minute interval", () => {
    expect(HEALTH_SNAPSHOT_INTERVAL_MS).toBe(5 * MIN);
  });
});
