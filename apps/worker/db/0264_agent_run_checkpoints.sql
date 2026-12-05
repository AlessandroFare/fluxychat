-- Automatic generation resume: persist the LLM message checkpoint per
-- iteration alongside the streamed partial (0263), so the next invoke in
-- the same room can continue an interrupted run from its durable partial
-- (assistant-prefix continuation) instead of starting over. The previous
-- run is finalized as "resumed" for audit. Best-effort in code: databases
-- without this column simply skip checkpoint writes.

ALTER TABLE agent_runs ADD COLUMN checkpoint_json TEXT;
