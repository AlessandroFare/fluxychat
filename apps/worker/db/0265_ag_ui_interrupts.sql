-- AG-UI interrupt/resume: one row per tool call that paused a run. The row is
-- a durable pointer, not a second approval state: when the pause came from the
-- HITL gate, approval_request_id references hitl_approval_requests and that
-- table stays the single source of truth for the decision (maker-checker and
-- policy are re-run on resume, never bypassed). Client-owned tools have no HITL
-- row because nothing runs server-side.
-- Code reading this table degrades gracefully when the migration is not applied.

CREATE TABLE IF NOT EXISTS ag_ui_interrupts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  agent_id TEXT,
  tool_call_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  tool_input_json TEXT NOT NULL DEFAULT '{}',
  kind TEXT NOT NULL DEFAULT 'client_tool'
    CHECK (kind IN ('client_tool', 'approval')),
  client_owned INTEGER NOT NULL DEFAULT 0,
  approval_request_id TEXT,
  response_schema_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'resolved', 'cancelled', 'expired')),
  resume_payload_json TEXT,
  resume_run_id TEXT,
  decided_by TEXT,
  decided_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ag_ui_interrupts_run
  ON ag_ui_interrupts (project_id, run_id, status);
CREATE INDEX IF NOT EXISTS idx_ag_ui_interrupts_thread
  ON ag_ui_interrupts (project_id, thread_id, status, created_at);
