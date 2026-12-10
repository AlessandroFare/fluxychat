-- Trust OS-lite: per-agent kill-switch.
--
-- disabled = 1 blocks mention invokes (invokeMentionedAgents) and
-- POST /agents/:id/invoke before any LLM call; lib/agent-kill-switch.js
-- answers fail-open while this column is absent, so deploy order is safe.
-- AG-UI runs, scheduled/ambient runs and nested run_agent children do not
-- pass through those gates today (same documented limit as the hourly
-- budget in lib/agent-budget.js).

ALTER TABLE bots ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;
