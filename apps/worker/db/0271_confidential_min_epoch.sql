-- Confidential rooms: mandatory epoch rotation gate after a member removal.
--
-- rooms.confidential_min_epoch is the lowest epoch a confidential message
-- envelope may carry. Removing a member from a confidential room raises it
-- to (latest published epoch + 1) in the same operation, so sends sealed
-- under the epoch the removed member holds are rejected as
-- confidential_epoch_stale until a remaining member publishes the next
-- epoch (which clears the floor back to 0). Default 0 means no floor:
-- every valid epoch (>= 1) passes. Readers fail open to 0 while this
-- column is absent, same deploy-order pattern as migration 0269.

ALTER TABLE rooms ADD COLUMN confidential_min_epoch INTEGER NOT NULL DEFAULT 0;
