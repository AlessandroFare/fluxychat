/**
 * Historical health snapshots behind the public status page (GET /status).
 *
 * The recorder runs on the existing every-5-minutes webhook-flush cron
 * (SCHEDULED_CRON_WEBHOOK_FLUSH in scheduled-runners.js), so the real
 * granularity is one sample every 5 minutes, not one per minute.
 * Status mirrors GET /health exactly (routes/public-http.js): critical
 * bindings (database, durableObjects) missing -> "down", optional
 * bindings (kv, r2) missing -> "degraded", otherwise "up".
 *
 * latencyMs semantics: the duration of this health evaluation itself
 * (the binding presence checks plus the status derivation), measured
 * with performance.now() around that synchronous work and stored as an
 * integer >= 0. It is not an end-to-end probe: no DB round trip is timed
 * and the snapshot INSERT is excluded. Snapshots that are not persisted
 * (no database, failed insert) store no latency and report null.
 *
 * Uptime semantics (honest gaps): uptimePercent counts only samples that
 * are present (up / present). Missing expected samples inside the
 * coverage period are reported separately (missingSamples /
 * coveragePercent) and are neither up nor down. History starts at the
 * first snapshot after this ships; nothing before it is reconstructed.
 */
import { logError } from "./worker-log.js";

export const HEALTH_SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000;
export const HEALTH_SNAPSHOT_WINDOW_DAYS = 90;
export const HEALTH_SNAPSHOT_RETENTION_DAYS = 90;
// Mirrors the version string GET /health already returns in public-http.js.
export const HEALTH_SNAPSHOT_VERSION = "0.2.0";

const DAY_MS = 86400000;
const STATUSES = new Set(["up", "degraded", "down"]);

/**
 * Binding checks identical to the critical/optional split in GET /health.
 * @param {*} env
 */
export function buildHealthChecks(env) {
  return {
    database: env?.DB ? "connected" : "missing",
    durableObjects: env?.ROOM ? "connected" : "missing",
    kv: env?.RATE_LIMIT_KV ? "connected" : "missing",
    r2: env?.ATTACHMENTS ? "connected" : "missing",
  };
}

/**
 * @param {Record<string, string>} checks values from buildHealthChecks()
 * @returns {"up"|"degraded"|"down"}
 */
export function healthStatusFromChecks(checks) {
  if (checks.database !== "connected" || checks.durableObjects !== "connected") return "down";
  if (checks.kv !== "connected" || checks.r2 !== "connected") return "degraded";
  return "up";
}

function toMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber)) return asNumber;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
}

/**
 * Record one snapshot. Fail-open like other scheduled jobs: a missing
 * table (pre-migration) or a D1 error logs and returns recorded:false
 * instead of failing the cron that hosts it.
 * @param {*} env
 * @param {{ now?: Date|number }} [options]
 */
export async function recordHealthSnapshot(env, options = {}) {
  const ts = toMs(options.now ?? Date.now());
  const evaluationStartedAt = performance.now();
  const status = healthStatusFromChecks(buildHealthChecks(env));
  const elapsed = performance.now() - evaluationStartedAt;
  const latencyMs = Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed)) : 0;
  if (!env?.DB) return { recorded: false, status, ts, latencyMs: null, reason: "no_database" };
  try {
    await env.DB.prepare(
      "INSERT INTO health_snapshots (ts_ms, created_at, status, latency_ms, version) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(ts, new Date(ts).toISOString(), status, latencyMs, HEALTH_SNAPSHOT_VERSION)
      .run();
  } catch (err) {
    logError("health_snapshot.record_failed", err, {});
    return { recorded: false, status, ts, latencyMs: null, reason: "insert_failed" };
  }
  return { recorded: true, status, ts, latencyMs };
}

function pct(numerator, denominator) {
  if (!denominator) return null;
  return Math.round((numerator / denominator) * 10000) / 100;
}

function startOfUtcDay(ms) {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/**
 * Expected recorder slots (coverageStart + k*interval) inside a range.
 * @param {number} rangeStart ms inclusive
 * @param {number} rangeEnd ms inclusive
 * @param {number} coverageStart ms of the first present sample
 */
function countExpectedSlots(rangeStart, rangeEnd, coverageStart, intervalMs) {
  if (rangeEnd < rangeStart || rangeEnd < coverageStart) return 0;
  const first =
    rangeStart <= coverageStart
      ? coverageStart
      : coverageStart + Math.ceil((rangeStart - coverageStart) / intervalMs) * intervalMs;
  if (first > rangeEnd) return 0;
  return Math.floor((rangeEnd - first) / intervalMs) + 1;
}

function normalizeRow(row) {
  const ts = toMs(row?.ts_ms ?? row?.tsMs ?? row?.ts ?? row?.created_at);
  const status = row?.status;
  if (!Number.isFinite(ts) || !STATUSES.has(status)) return null;
  const latency = Number(row?.latency_ms ?? row?.latencyMs);
  return {
    ts,
    status,
    latencyMs: Number.isFinite(latency) ? latency : null,
    version: typeof row?.version === "string" && row.version ? row.version : null,
  };
}

/**
 * Pure aggregation over snapshot rows (any order, extra rows ignored).
 * @param {Array<object>} rows
 * @param {{ now?: Date|number, windowDays?: number, intervalMs?: number, incidentLimit?: number }} [options]
 */
export function aggregateHealthSnapshots(rows, options = {}) {
  const now = toMs(options.now ?? Date.now());
  const windowDays = Math.max(1, Number(options.windowDays) || HEALTH_SNAPSHOT_WINDOW_DAYS);
  const intervalMs = Math.max(1, Number(options.intervalMs) || HEALTH_SNAPSHOT_INTERVAL_MS);
  const incidentLimit = Math.max(1, Number(options.incidentLimit) || 20);
  const windowStart = startOfUtcDay(now) - (windowDays - 1) * DAY_MS;

  const samples = (Array.isArray(rows) ? rows : [])
    .map(normalizeRow)
    .filter((s) => s && s.ts >= windowStart && s.ts <= now)
    .sort((a, b) => a.ts - b.ts);

  const counts = { up: 0, degraded: 0, down: 0 };
  for (const s of samples) counts[s.status] += 1;

  const coverageStart = samples.length ? samples[0].ts : null;
  const expectedInCoverage =
    coverageStart == null ? 0 : countExpectedSlots(coverageStart, now, coverageStart, intervalMs);
  const expectedWindowSamples =
    countExpectedSlots(windowStart, now, windowStart, intervalMs);
  const missingSamples = Math.max(0, expectedInCoverage - samples.length);

  const latencyValues = samples.map((s) => s.latencyMs).filter((v) => v != null);
  const avgLatencyMs = latencyValues.length
    ? Math.round((latencyValues.reduce((a, b) => a + b, 0) / latencyValues.length) * 100) / 100
    : null;

  const byDay = new Map();
  for (const s of samples) {
    const date = new Date(s.ts).toISOString().slice(0, 10);
    const bucket = byDay.get(date) || { up: 0, degraded: 0, down: 0 };
    bucket[s.status] += 1;
    byDay.set(date, bucket);
  }
  const days = [];
  for (let i = 0; i < windowDays; i += 1) {
    const dayStart = windowStart + i * DAY_MS;
    const date = new Date(dayStart).toISOString().slice(0, 10);
    const bucket = byDay.get(date) || { up: 0, degraded: 0, down: 0 };
    const present = bucket.up + bucket.degraded + bucket.down;
    const expectedSamples =
      coverageStart == null
        ? 0
        : countExpectedSlots(dayStart, Math.min(dayStart + DAY_MS - 1, now), coverageStart, intervalMs);
    days.push({
      date,
      status: bucket.down > 0 ? "down" : bucket.degraded > 0 ? "degraded" : bucket.up > 0 ? "up" : "no-data",
      uptimePercent: pct(bucket.up, present),
      samples: present,
      expectedSamples,
      up: bucket.up,
      degraded: bucket.degraded,
      down: bucket.down,
    });
  }

  // Incidents: maximal runs of consecutive non-up samples. A gap larger
  // than two intervals breaks a run: the period in between is unknown,
  // not claimed as part of the incident.
  const incidents = [];
  let current = null;
  const flush = () => {
    if (!current) return;
    incidents.push({
      status: current.status,
      startedAt: new Date(current.startedAt).toISOString(),
      endedAt: new Date(current.lastTs).toISOString(),
      samples: current.samples,
      ongoing: false,
    });
    current = null;
  };
  for (const s of samples) {
    if (s.status === "up") {
      flush();
      continue;
    }
    if (current && s.ts - current.lastTs > 2 * intervalMs) flush();
    if (!current) {
      current = { status: s.status, startedAt: s.ts, lastTs: s.ts, samples: 1 };
    } else {
      if (s.status === "down") current.status = "down";
      current.lastTs = s.ts;
      current.samples += 1;
    }
  }
  flush();
  if (incidents.length && currentOngoing(samples)) {
    incidents[incidents.length - 1].ongoing = true;
  }
  incidents.reverse();

  const last = samples.length ? samples[samples.length - 1] : null;
  return {
    ok: true,
    status: last ? last.status : "unknown",
    current: {
      status: last ? last.status : "unknown",
      ts: last ? new Date(last.ts).toISOString() : null,
      ageMs: last ? Math.max(0, now - last.ts) : null,
    },
    uptimePercent: pct(counts.up, samples.length),
    windowDays,
    windowStart: new Date(windowStart).toISOString(),
    generatedAt: new Date(now).toISOString(),
    intervalMinutes: intervalMs / 60000,
    counts: { ...counts, total: samples.length },
    coverage: {
      presentSamples: samples.length,
      expectedSamples: expectedInCoverage,
      expectedWindowSamples,
      missingSamples,
      coveragePercent: pct(Math.min(samples.length, expectedInCoverage), expectedInCoverage),
      dataFrom: coverageStart == null ? null : new Date(coverageStart).toISOString(),
      partialWindow: coverageStart == null || coverageStart > windowStart + intervalMs,
    },
    latency: { avgMs: avgLatencyMs, samplesWithLatency: latencyValues.length },
    latestVersion: last?.version ?? null,
    days,
    incidents: incidents.slice(0, incidentLimit),
  };
}

function currentOngoing(samples) {
  const last = samples[samples.length - 1];
  return Boolean(last && last.status !== "up");
}

/**
 * Read the window from D1 and aggregate. A missing table/DB returns an
 * honest empty summary with dataAvailable:false instead of throwing, so
 * the public page can render the empty state before the migration lands.
 * @param {*} env
 * @param {{ now?: Date|number, windowDays?: number, intervalMs?: number }} [options]
 */
export async function getHealthStatusSummary(env, options = {}) {
  const now = toMs(options.now ?? Date.now());
  const windowDays = Math.max(1, Number(options.windowDays) || HEALTH_SNAPSHOT_WINDOW_DAYS);
  const windowStart = startOfUtcDay(now) - (windowDays - 1) * DAY_MS;
  if (!env?.DB) {
    return { ...aggregateHealthSnapshots([], { ...options, now }), dataAvailable: false };
  }
  try {
    const result = await env.DB.prepare(
      "SELECT ts_ms, status, latency_ms, version FROM health_snapshots WHERE ts_ms >= ? AND ts_ms <= ? ORDER BY ts_ms ASC",
    )
      .bind(windowStart, now)
      .all();
    return {
      ...aggregateHealthSnapshots(result?.results || [], { ...options, now }),
      dataAvailable: true,
    };
  } catch (err) {
    logError("health_snapshot.query_failed", err, {});
    return { ...aggregateHealthSnapshots([], { ...options, now }), dataAvailable: false };
  }
}
