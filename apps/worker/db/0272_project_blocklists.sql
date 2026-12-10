-- Shareable per-project moderation blocklists (manual, human-decided lists).
--
-- A project admin curates named lists of user ids. While a list is active,
-- a listed user cannot join the project's rooms or send messages there
-- (room-do join gate + checkModeration send path). Inactive or empty lists
-- change nothing, and existing messages are untouched. Lists can be
-- exported and imported as fluxychat-blocklist/v1 JSON; import upserts by
-- (project_id, name) so re-importing the same file is idempotent.
-- Readers fail open while this table is absent (deploy order, same pattern
-- as migration 0271).

CREATE TABLE IF NOT EXISTS project_blocklists (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  entries_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, name)
);

CREATE INDEX IF NOT EXISTS idx_project_blocklists_project
  ON project_blocklists (project_id, created_at DESC);
