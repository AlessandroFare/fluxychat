/**
 * Fixed retention for high-volume internal tables that have no per-project
 * data_retention_policies row (message event log, metrics, terminal webhook
 * deliveries).
 * Deletes run in batches so one nightly purge never holds a long D1 write.
 */
import { logInfo, logError } from "./worker-log.js";

/** @type {Record<string, { column: string, days: number, where?: string }>} */
export const TABLE_RETENTION_DEFAULTS = Object.freeze({
  room_message_events: { column: "created_at", days: 30 },
  operational_metrics: { column: "updated_at", days: 30 },
  // Terminal deliveries only: pending/processing rows are never purged, so a
  // queued retry cannot vanish. 30 days matches the data_retention default.
  webhook_deliveries: {
    column: "created_at",
    days: 30,
    where: "status IN ('delivered', 'failed', 'cancelled')",
  },
  // Public status history: keep exactly the window GET /status aggregates.
  health_snapshots: { column: "created_at", days: 90 },
});

export const TABLE_RETENTION_BATCH = 500;
export const TABLE_RETENTION_MAX_BATCHES = 20;

/**
 * Days for one table: env `RETENTION_DAYS_<TABLE>` overrides the default.
 * @param {*} env
 * @param {string} table
 * @param {number} fallback
 */
export function tableRetentionDays(env, table, fallback) {
  const parsed = Number(env?.[`RETENTION_DAYS_${table.toUpperCase()}`]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * @param {*} env
 * @param {{ now?: Date, batch?: number, maxBatches?: number }} [options]
 */
export async function purgeTableRetention(env, options = {}) {
  if (!env?.DB) return {};
  const now = options.now instanceof Date ? options.now : new Date();
  const batch = Math.max(1, Number(options.batch) || TABLE_RETENTION_BATCH);
  const maxBatches = Math.max(1, Number(options.maxBatches) || TABLE_RETENTION_MAX_BATCHES);

  const results = {};
  for (const [table, policy] of Object.entries(TABLE_RETENTION_DEFAULTS)) {
    const days = tableRetentionDays(env, table, policy.days);
    const cutoff = new Date(now.getTime() - days * 86400000).toISOString();
    const where = `${policy.where ? `${policy.where} AND ` : ""}${policy.column} < ?`;
    let deleted = 0;
    try {
      for (let i = 0; i < maxBatches; i++) {
        const result = await env.DB.prepare(
          `DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE ${where} LIMIT ?)`,
        )
          .bind(cutoff, batch)
          .run();
        const changes = Number(result?.meta?.changes) || 0;
        deleted += changes;
        if (changes < batch) break;
      }
    } catch (err) {
      // A missing table or D1 hiccup must not abort the other tables.
      logError("retention.purge.table_failed", err, { table });
    }
    results[table] = { cutoff, deleted };
    logInfo("retention.purge.table", { table, cutoff, deleted });
  }
  return results;
}
