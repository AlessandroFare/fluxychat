-- Confidential rooms (client-side E2EE): encryption mode + opaque key material.
--
-- rooms.encryption_mode is the single mode enum (design section 5.1):
-- 'none' | 'server-envelope' | 'confidential'. The legacy e2e_enabled column
-- stays the reflection of 'server-envelope' for existing readers; existing
-- e2e rooms are backfilled to 'server-envelope' below. No secrets ever land
-- here: room_devices holds only public SPKI keys, epochs hold only the
-- monotone counter plus publisher identity, and wraps hold opaque envelope
-- JSON addressed to one recipient device.

ALTER TABLE rooms ADD COLUMN encryption_mode TEXT NOT NULL DEFAULT 'none'
  CHECK (encryption_mode IN ('none', 'server-envelope', 'confidential'));

UPDATE rooms SET encryption_mode = 'server-envelope' WHERE e2e_enabled = 1;

CREATE TABLE IF NOT EXISTS room_devices (
  project_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  sign_spki TEXT NOT NULL,
  wrap_spki TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_room_devices_room_user_device
  ON room_devices (room_id, user_id, device_id);

CREATE INDEX IF NOT EXISTS idx_room_devices_room
  ON room_devices (project_id, room_id);

CREATE TABLE IF NOT EXISTS room_confidential_epochs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  epoch INTEGER NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_by_device_id TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_room_confidential_epochs_room_epoch
  ON room_confidential_epochs (project_id, room_id, epoch);

CREATE TABLE IF NOT EXISTS room_confidential_wraps (
  id TEXT PRIMARY KEY,
  epoch_id TEXT NOT NULL REFERENCES room_confidential_epochs (id),
  recipient_user_id TEXT NOT NULL,
  recipient_device_id TEXT NOT NULL,
  recipient_fingerprint TEXT NOT NULL,
  envelope_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_room_confidential_wraps_epoch_recipient
  ON room_confidential_wraps (epoch_id, recipient_user_id, recipient_device_id);

CREATE INDEX IF NOT EXISTS idx_room_confidential_wraps_recipient
  ON room_confidential_wraps (recipient_user_id, recipient_device_id);
