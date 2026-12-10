-- Historical health snapshots for the public status page (GET /status).
--
-- One row per scheduled-recorder tick (the */5 webhook-flush cron), written
-- by lib/health-snapshot.js. status mirrors the existing GET /health check:
-- a critical binding (database, durableObjects) missing is "down", an
-- optional binding (kv, r2) missing is "degraded", otherwise "up".
-- latency_ms stays NULL: /health only checks binding presence and exposes
-- no timed probe to reuse, so no new probe is invented here. version mirrors
-- the "0.2.0" string /health already returns.
-- created_at (ISO) is the column table-retention purges on (90 days).

CREATE TABLE IF NOT EXISTS health_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('up', 'degraded', 'down')),
  latency_ms INTEGER,
  version TEXT
);

CREATE INDEX IF NOT EXISTS idx_health_snapshots_ts
  ON health_snapshots (ts_ms DESC);
