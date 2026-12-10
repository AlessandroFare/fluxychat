-- One pending HITL approval per (project, room, current approver, tool).
--
-- Closes the demo-seed race: two concurrent session mints for the same
-- guest device could both pass the "no pending refund for this approver"
-- check in lib/demo-scene-extras.js and insert duplicates. The partial
-- unique index makes the second INSERT fail with a UNIQUE violation,
-- which the seed already swallows (mint still succeeds, one pending
-- remains). tool_name is part of the key so unrelated pending tools for
-- the same approver in the same room stay independent.
--
-- The DELETE first collapses any pre-existing pending duplicates (keeping
-- the earliest per key) so index creation cannot fail on live data.

DELETE FROM hitl_approval_requests
WHERE status = 'pending'
  AND EXISTS (
    SELECT 1
    FROM hitl_approval_requests AS other
    WHERE other.status = 'pending'
      AND other.project_id = hitl_approval_requests.project_id
      AND other.room_id = hitl_approval_requests.room_id
      AND other.current_approver_id = hitl_approval_requests.current_approver_id
      AND other.tool_name = hitl_approval_requests.tool_name
      AND (
        other.started_at < hitl_approval_requests.started_at
        OR (
          other.started_at = hitl_approval_requests.started_at
          AND other.id < hitl_approval_requests.id
        )
      )
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_hitl_approval_pending_approver_tool
  ON hitl_approval_requests (project_id, room_id, current_approver_id, tool_name)
  WHERE status = 'pending';
