-- URL subscriptions for per-project moderation blocklists (migration 0272).
--
-- source_url is an admin-chosen HTTPS URL the worker fetches on save, on
-- manual refresh, and on the scheduled tick (at most once per hour per
-- list). last_fetched_at is the last fetch attempt time and
-- last_fetch_error holds the truncated outcome of the latest failed
-- attempt (NULL after a success). A failed fetch never touches
-- entries_json: the last good list stays active. All three columns are
-- NULL for manually curated lists, which behave exactly as before.
-- Readers tolerate their absence while this migration is pending.

ALTER TABLE project_blocklists ADD COLUMN source_url TEXT;
ALTER TABLE project_blocklists ADD COLUMN last_fetched_at TEXT;
ALTER TABLE project_blocklists ADD COLUMN last_fetch_error TEXT;

CREATE INDEX IF NOT EXISTS idx_project_blocklists_source_refresh
  ON project_blocklists (last_fetched_at)
  WHERE source_url IS NOT NULL;
