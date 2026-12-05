-- Agent run durability: preserve streamed partial output on D1 so an
-- interrupted run (client disconnect, DO hibernation mid-stream, worker
-- restart) never loses the text generated so far. The generation itself does
-- not auto-resume; the partial is queryable via GET /agents/:id/runs.
-- Code writing these columns is best-effort and degrades gracefully on
-- databases still at the consolidated baseline.

ALTER TABLE agent_runs ADD COLUMN partial_content TEXT;
ALTER TABLE agent_runs ADD COLUMN updated_at TEXT;
