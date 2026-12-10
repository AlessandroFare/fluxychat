-- Confidential rooms: keep ciphertext out of the FTS index (design section 2).
-- Same single-line trigger constraint as 0052 (D1 remote splitter).
-- The guard lives in the trigger body (SELECT ... WHERE NOT EXISTS) so no
-- WHEN-subquery support is assumed. Rooms lookup is scoped by project too.

DROP TRIGGER IF EXISTS messages_fts_ai;
CREATE TRIGGER messages_fts_ai AFTER INSERT ON messages BEGIN INSERT INTO messages_fts(rowid, content) SELECT new.id, coalesce(new.content, '') WHERE NOT EXISTS (SELECT 1 FROM rooms WHERE rooms.id = new.room_id AND rooms.project_id = new.project_id AND rooms.encryption_mode = 'confidential'); END;

DROP TRIGGER IF EXISTS messages_fts_au;
CREATE TRIGGER messages_fts_au AFTER UPDATE OF content, deleted_at ON messages BEGIN INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, coalesce(old.content, '')); INSERT INTO messages_fts(rowid, content) SELECT new.id, coalesce(new.content, '') WHERE new.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM rooms WHERE rooms.id = new.room_id AND rooms.project_id = new.project_id AND rooms.encryption_mode = 'confidential'); END;

INSERT INTO messages_fts(messages_fts, rowid, content) SELECT 'delete', m.id, coalesce(m.content, '') FROM messages m JOIN rooms r ON r.id = m.room_id AND r.project_id = m.project_id WHERE r.encryption_mode = 'confidential';
