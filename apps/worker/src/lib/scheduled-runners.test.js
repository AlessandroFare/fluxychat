import { describe, expect, it, vi } from "vitest";
import {
  SCHEDULED_CRON_DIGEST,
  SCHEDULED_CRON_RETENTION,
  SCHEDULED_CRON_WEBHOOK_FLUSH,
  runScheduledCronJob,
} from "./scheduled-runners.js";

vi.mock("./daily-digest.js", () => ({
  runDailyDigest: vi.fn(async () => ({ ok: true })),
}));

vi.mock("./project-blocklists.js", () => ({
  refreshDueProjectBlocklists: vi.fn(async () => ({ attempted: 0, updated: 0, failed: 0, errors: [] })),
}));

describe("scheduled-runners", () => {
  it("routes digest cron to runDailyDigest", async () => {
    const { runDailyDigest } = await import("./daily-digest.js");
    const result = await runScheduledCronJob({}, SCHEDULED_CRON_DIGEST);
    expect(result.job).toBe("daily_digest");
    expect(runDailyDigest).toHaveBeenCalled();
  });

  it("runs the per-table retention deletes from the retention cron", async () => {
    const statements = [];
    const env = {
      DB: {
        prepare(sql) {
          const entry = { sql, params: [] };
          statements.push(entry);
          return {
            bind(...params) {
              entry.params = params;
              return this;
            },
            async run() {
              return { meta: { changes: 0 } };
            },
            async all() {
              return { results: [] };
            },
            async first() {
              return null;
            },
          };
        },
      },
    };

    const result = await runScheduledCronJob(env, SCHEDULED_CRON_RETENTION);
    expect(result.job).toBe("retention_purge");

    const deletes = statements.filter((s) => s.sql.startsWith("DELETE FROM"));
    expect(deletes.map((d) => /DELETE FROM (\w+)/.exec(d.sql)[1])).toEqual(
      expect.arrayContaining([
        "room_message_events",
        "operational_metrics",
        "webhook_deliveries",
        "health_snapshots",
      ]),
    );
    const events = deletes.find((d) => d.sql.includes("room_message_events"));
    const ageMs = Date.now() - Date.parse(events.params[0]);
    expect(ageMs).toBeGreaterThanOrEqual(30 * 86400000 - 1000);
    expect(ageMs).toBeLessThan(30 * 86400000 + 60000);

    // Status history is purged beyond the 90 days GET /status aggregates.
    const snapshots = deletes.find((d) => d.sql.includes("health_snapshots"));
    const snapshotAgeMs = Date.now() - Date.parse(snapshots.params[0]);
    expect(snapshotAgeMs).toBeGreaterThanOrEqual(90 * 86400000 - 1000);
    expect(snapshotAgeMs).toBeLessThan(90 * 86400000 + 60000);
  });

  it("runs the due blocklist subscription refresh from the */5 cron", async () => {
    const { refreshDueProjectBlocklists } = await import("./project-blocklists.js");
    refreshDueProjectBlocklists.mockClear();
    const env = {
      DB: {
        prepare() {
          return {
            bind() {
              return this;
            },
            async run() {
              return { meta: { changes: 0 } };
            },
            async all() {
              return { results: [] };
            },
            async first() {
              return null;
            },
          };
        },
      },
    };

    const result = await runScheduledCronJob(env, SCHEDULED_CRON_WEBHOOK_FLUSH);
    expect(result.job).toBe("webhook_flush");
    expect(refreshDueProjectBlocklists).toHaveBeenCalledTimes(1);
    expect(refreshDueProjectBlocklists).toHaveBeenCalledWith(env);
  });
});
