import { describe, expect, it } from "vitest";
import {
  TABLE_RETENTION_BATCH,
  TABLE_RETENTION_DEFAULTS,
  purgeTableRetention,
  tableRetentionDays,
} from "./table-retention.js";

function fakeDb(plan = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const table = /DELETE FROM (\w+)/.exec(sql)?.[1] || "unknown";
      const entry = { sql, table, params: [] };
      calls.push(entry);
      return {
        bind(...params) {
          entry.params = params;
          return {
            async run() {
              const step = plan[table];
              let changes = 0;
              if (typeof step === "function") changes = step(entry, calls);
              else if (Number.isFinite(step)) changes = step;
              else if (Array.isArray(step)) changes = step.shift() ?? 0;
              return { meta: { changes } };
            },
          };
        },
      };
    },
  };
}

describe("table retention", () => {
  const now = new Date("2026-05-01T03:00:00.000Z");

  it("deletes each table with its default cutoff", async () => {
    const db = fakeDb();
    const result = await purgeTableRetention({ DB: db }, { now });

    expect(result.room_message_events.cutoff).toBe("2026-04-01T03:00:00.000Z");
    expect(result.operational_metrics.cutoff).toBe("2026-04-01T03:00:00.000Z");
    expect(result.webhook_deliveries.cutoff).toBe("2026-04-01T03:00:00.000Z");

    const byTable = Object.fromEntries(db.calls.map((c) => [c.table, c]));
    expect(byTable.room_message_events.sql).toContain("created_at < ?");
    expect(byTable.operational_metrics.sql).toContain("updated_at < ?");
    expect(byTable.webhook_deliveries.sql).toContain(
      "status IN ('delivered', 'failed', 'cancelled') AND created_at < ?",
    );
    expect(byTable.room_message_events.params).toEqual([
      "2026-04-01T03:00:00.000Z",
      TABLE_RETENTION_BATCH,
    ]);
  });

  it("keeps deleting in batches until a short batch, capped per run", async () => {
    const batches = fakeDb({ room_message_events: [2, 2, 1] });
    await purgeTableRetention({ DB: batches }, { now, batch: 2, maxBatches: 10 });
    expect(batches.calls.filter((c) => c.table === "room_message_events")).toHaveLength(3);

    const capped = fakeDb({ room_message_events: 2 });
    await purgeTableRetention({ DB: capped }, { now, batch: 2, maxBatches: 4 });
    expect(capped.calls.filter((c) => c.table === "room_message_events")).toHaveLength(4);
  });

  it("reads per-table day overrides from env", () => {
    expect(tableRetentionDays({}, "room_message_events", 30)).toBe(30);
    expect(
      tableRetentionDays({ RETENTION_DAYS_ROOM_MESSAGE_EVENTS: "3" }, "room_message_events", 30),
    ).toBe(3);
    expect(
      tableRetentionDays({ RETENTION_DAYS_ROOM_MESSAGE_EVENTS: "nope" }, "room_message_events", 30),
    ).toBe(30);
  });

  it("applies overrides to the cutoff", async () => {
    const db = fakeDb();
    const result = await purgeTableRetention(
      { DB: db, RETENTION_DAYS_WEBHOOK_DELIVERIES: "1" },
      { now },
    );
    expect(result.webhook_deliveries.cutoff).toBe("2026-04-30T03:00:00.000Z");
  });

  it("one failing table does not stop the others", async () => {
    const db = fakeDb();
    const originalPrepare = db.prepare.bind(db);
    db.prepare = (sql) => {
      if (sql.includes("operational_metrics")) throw new Error("no such table");
      return originalPrepare(sql);
    };
    const result = await purgeTableRetention({ DB: db }, { now });
    expect(result.room_message_events.deleted).toBe(0);
    expect(result.operational_metrics.deleted).toBe(0);
    expect(db.calls.some((c) => c.table === "webhook_deliveries")).toBe(true);
    expect(Object.keys(TABLE_RETENTION_DEFAULTS)).toEqual([
      "room_message_events",
      "operational_metrics",
      "webhook_deliveries",
      "health_snapshots",
    ]);
  });
});
