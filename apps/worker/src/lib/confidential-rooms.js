/**
 * Confidential rooms (client-side E2EE) server surface: room encryption
 * mode, device directory, monotone epochs and opaque per-device wraps.
 * Design: docs/audits/e2ee-confidential-rooms-design.md sections 1, 4, 5.
 *
 * The server only ever stores public keys and opaque envelope JSON. Mode
 * reads fail open to "none" while migration 0269 is unapplied (same deploy
 * order pattern as lib/agent-kill-switch.js): a room cannot be confidential
 * before the column exists, so old envs keep working unchanged.
 */

export const ENCRYPTION_MODES = ["none", "server-envelope", "confidential"];
export const CONFIDENTIAL_ROOM_ERROR = "confidential_room";

const MAX_ID_LENGTH = 256;
const MAX_DEVICE_ID_LENGTH = 128;
const MAX_SPKI_LENGTH = 1024;
const MAX_ENVELOPE_JSON_LENGTH = 16384;
const MAX_WRAPS_PER_EPOCH = 512;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const FINGERPRINT_RE = /^[A-Za-z0-9_-]{16}$/;

/**
 * Pure mode derivation from a rooms row. A valid encryption_mode wins;
 * otherwise fall back to the legacy e2e_enabled reflection.
 * @param {{ encryption_mode?: unknown, e2e_enabled?: unknown } | null | undefined} row
 * @returns {"none" | "server-envelope" | "confidential"}
 */
export function evaluateEncryptionMode(row) {
  if (row?.encryption_mode === "confidential") return "confidential";
  if (row?.encryption_mode === "server-envelope") return "server-envelope";
  if (row?.encryption_mode === "none") return "none";
  return row?.e2e_enabled === 1 || row?.e2e_enabled === true ? "server-envelope" : "none";
}

/**
 * Mode of one room in one project. `{ found: false }` when the room does
 * not exist in the project (cross-project probes land here). DB errors
 * (pre-0269 schema) answer `found: true, mode: "none"` so gates stay open
 * until the migration lands, matching the kill-switch pattern.
 * @param {*} env
 * @param {string} projectId
 * @param {string} roomId
 * @returns {Promise<{ found: boolean, mode: string }>}
 */
export async function getRoomEncryptionMode(env, projectId, roomId) {
  if (!env?.DB || !projectId || !roomId) return { found: false, mode: "none" };
  try {
    const row = await env.DB.prepare(
      `SELECT encryption_mode, e2e_enabled FROM rooms WHERE id = ? AND project_id = ? LIMIT 1`,
    )
      .bind(roomId, projectId)
      .first();
    if (!row) return { found: false, mode: "none" };
    return { found: true, mode: evaluateEncryptionMode(row) };
  } catch {
    return { found: true, mode: "none" };
  }
}

/**
 * True only when the room exists in the project and is confidential.
 * @param {*} env
 * @returns {Promise<boolean>}
 */
export async function isRoomConfidential(env, projectId, roomId) {
  const { found, mode } = await getRoomEncryptionMode(env, projectId, roomId);
  return found && mode === "confidential";
}

/**
 * Explicit membership only: owner/admin bypass and public-room lazy access
 * never count here (confidential distributions have no bypass channel).
 * @param {*} env
 * @returns {Promise<boolean>}
 */
export async function isExplicitRoomMember(env, projectId, roomId, userId) {
  if (!env?.DB || !projectId || !roomId || !userId) return false;
  try {
    const row = await env.DB.prepare(
      `SELECT 1 AS ok FROM room_members WHERE room_id = ? AND user_id = ? LIMIT 1`,
    )
      .bind(roomId, userId)
      .first();
    return row?.ok === 1 || row?.ok === true;
  } catch {
    return false;
  }
}

function cleanId(value, maxLength) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  return trimmed;
}

function cleanSpki(value) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_SPKI_LENGTH ||
    value.length % 4 === 1 ||
    !BASE64URL_RE.test(value)
  ) {
    return null;
  }
  return value;
}

function fail(error) {
  return { ok: false, error };
}

/**
 * Validate a device registration body. Canonical field names are
 * `deviceId`, `signSpki`, `wrapSpki`; the long SPKI aliases the client
 * spike uses are accepted too.
 * @param {*} body
 * @returns {{ ok: boolean, error?: string, deviceId?: string, signSpki?: string, wrapSpki?: string }}
 */
export function parseDeviceRegistration(body) {
  if (!body || typeof body !== "object") return fail("invalid_body");
  const deviceId = cleanId(body.deviceId, MAX_DEVICE_ID_LENGTH);
  if (!deviceId) return fail("deviceId required");
  const signSpki = cleanSpki(body.signSpki ?? body.signPublicKeySpki ?? body.signPublicKey);
  if (!signSpki) return fail("signSpki invalid");
  const wrapSpki = cleanSpki(body.wrapSpki ?? body.wrapPublicKeySpki ?? body.wrapPublicKey);
  if (!wrapSpki) return fail("wrapSpki invalid");
  return { ok: true, deviceId, signSpki, wrapSpki };
}

/** Upsert one device row for (room, user, device). */
export async function registerRoomDevice(env, { projectId, roomId, userId, deviceId, signSpki, wrapSpki, now }) {
  await env.DB.prepare(
    `INSERT INTO room_devices (project_id, room_id, user_id, device_id, sign_spki, wrap_spki, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(room_id, user_id, device_id)
     DO UPDATE SET sign_spki = excluded.sign_spki, wrap_spki = excluded.wrap_spki`,
  )
    .bind(projectId, roomId, userId, deviceId, signSpki, wrapSpki, now)
    .run();
  return { ok: true, roomId, userId, deviceId, signSpki, wrapSpki, createdAt: now };
}

/** Devices of current room members only (stale rows of removed members stay hidden). */
export async function listMemberDevices(env, projectId, roomId) {
  const rows = await env.DB.prepare(
    `SELECT d.user_id, d.device_id, d.sign_spki, d.wrap_spki, d.created_at
     FROM room_devices d
     JOIN room_members rm ON rm.room_id = d.room_id AND rm.user_id = d.user_id
     WHERE d.project_id = ? AND d.room_id = ?
     ORDER BY d.created_at ASC, d.user_id ASC, d.device_id ASC`,
  )
    .bind(projectId, roomId)
    .all();
  return (rows.results || []).map((row) => ({
    userId: row.user_id,
    deviceId: row.device_id,
    signSpki: row.sign_spki,
    wrapSpki: row.wrap_spki,
    createdAt: row.created_at,
  }));
}

/**
 * Validate an epoch publish body: `{ epoch, wraps: [{ userId, deviceId,
 * recipientFingerprint, envelope }] }`. Envelopes stay opaque: shape and
 * size limits only, no recipient membership check (fixed API contract).
 * `deviceId` / `createdByDeviceId` at the top level is the optional
 * publisher device recorded on the epoch row.
 * @param {*} body
 */
export function parseEpochPublish(body) {
  if (!body || typeof body !== "object") return fail("invalid_body");
  const epoch = body.epoch;
  if (typeof epoch !== "number" || !Number.isInteger(epoch) || epoch < 1) {
    return fail("epoch must be an integer >= 1");
  }
  if (!Array.isArray(body.wraps)) return fail("wraps must be an array");
  if (body.wraps.length > MAX_WRAPS_PER_EPOCH) return fail("too many wraps");

  const wraps = [];
  const seen = new Set();
  for (const raw of body.wraps) {
    if (!raw || typeof raw !== "object") return fail("wrap must be an object");
    const userId = cleanId(raw.userId, MAX_ID_LENGTH);
    const deviceId = cleanId(raw.deviceId, MAX_DEVICE_ID_LENGTH);
    if (!userId) return fail("wrap userId required");
    if (!deviceId) return fail("wrap deviceId required");
    if (typeof raw.recipientFingerprint !== "string" || !FINGERPRINT_RE.test(raw.recipientFingerprint)) {
      return fail("wrap recipientFingerprint invalid");
    }
    const envelope = raw.envelope;
    if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
      return fail("wrap envelope must be an object");
    }
    let envelopeJson;
    try {
      envelopeJson = JSON.stringify(envelope);
    } catch {
      return fail("wrap envelope is not serializable");
    }
    if (envelopeJson.length > MAX_ENVELOPE_JSON_LENGTH) return fail("wrap envelope too large");
    const key = `${userId}\n${deviceId}`;
    if (seen.has(key)) return fail("duplicate wrap recipient");
    seen.add(key);
    wraps.push({
      userId,
      deviceId,
      recipientFingerprint: raw.recipientFingerprint,
      envelope,
      envelopeJson,
    });
  }

  const createdByDeviceId =
    cleanId(body.createdByDeviceId ?? body.deviceId, MAX_DEVICE_ID_LENGTH) ?? null;
  return { ok: true, epoch, wraps, createdByDeviceId };
}

export const CONFIDENTIAL_ENVELOPE_SUITE = "AES-256-GCM/HKDF-SHA256";
export const CONFIDENTIAL_ENVELOPE_INVALID = "confidential_envelope_invalid";
export const CONFIDENTIAL_EPOCH_STALE = "confidential_epoch_stale";

const MAX_MESSAGE_ENVELOPE_LENGTH = 1_000_000;
const IV_BASE64URL_LENGTH = 16; // 12 random bytes, unpadded base64url (sealMessage)

/**
 * Shape-only validation of a confidential v2 message envelope (the JSON
 * produced by `sealMessage` in core): header fields, suite, and base64url
 * payloads. The server holds no keys and never decrypts; this only proves
 * the frame carries a well-formed envelope addressed to this room.
 * @param {*} content
 * @returns {{ ok: boolean, error?: string, envelope?: object }}
 */
export function parseConfidentialMessageEnvelope(content) {
  if (typeof content !== "string" || content.length === 0 || content.length > MAX_MESSAGE_ENVELOPE_LENGTH) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  let envelope;
  try {
    envelope = JSON.parse(content);
  } catch {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  if (envelope.e2e !== 2 || envelope.v !== 1 || envelope.suite !== CONFIDENTIAL_ENVELOPE_SUITE) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  if (!cleanId(envelope.roomId, MAX_ID_LENGTH)) return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  if (!Number.isInteger(envelope.epoch) || envelope.epoch < 1) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  if (!cleanId(envelope.deviceId, MAX_DEVICE_ID_LENGTH)) return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  if (!cleanId(envelope.clientMessageId, MAX_ID_LENGTH)) return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  if (
    typeof envelope.iv !== "string" ||
    envelope.iv.length !== IV_BASE64URL_LENGTH ||
    !BASE64URL_RE.test(envelope.iv)
  ) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  if (typeof envelope.c !== "string" || envelope.c.length === 0 || !BASE64URL_RE.test(envelope.c)) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  if (typeof envelope.sig !== "string" || envelope.sig.length === 0 || envelope.sig.length > 512 || !BASE64URL_RE.test(envelope.sig)) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  if (
    envelope.signerPublicKey !== undefined &&
    (typeof envelope.signerPublicKey !== "string" ||
      envelope.signerPublicKey.length > MAX_SPKI_LENGTH ||
      !BASE64URL_RE.test(envelope.signerPublicKey))
  ) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  return { ok: true, envelope };
}

/**
 * Full send gate for one confidential room frame: well-formed envelope,
 * room binding, optional clientMessageId binding, and epoch not behind the
 * latest published epoch nor below the room min epoch (the mandatory
 * rotation floor raised on member removal, migration 0271). No decryption
 * is attempted (no keys server-side).
 * @param {*} content
 * @param {{ roomId: string, latestEpoch?: number | null, minEpoch?: number | null, clientMessageId?: string | null }} expected
 */
export function validateConfidentialMessageContent(content, expected) {
  const parsed = parseConfidentialMessageEnvelope(content);
  if (!parsed.ok) return parsed;
  const { envelope } = parsed;
  if (envelope.roomId !== expected.roomId) return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  if (expected.clientMessageId && envelope.clientMessageId !== expected.clientMessageId) {
    return fail(CONFIDENTIAL_ENVELOPE_INVALID);
  }
  const latestEpoch = expected.latestEpoch ?? null;
  const minEpoch =
    Number.isInteger(expected.minEpoch) && expected.minEpoch > 0 ? expected.minEpoch : 0;
  const floor = Math.max(latestEpoch ?? 0, minEpoch);
  if (floor > 0 && envelope.epoch < floor) {
    return fail(CONFIDENTIAL_EPOCH_STALE);
  }
  return { ok: true, envelope };
}

/**
 * Minimum epoch a send may carry for a room (migration 0271). Fails open to
 * 0 (no floor) pre-migration or on any read error, same deploy-order pattern
 * as getRoomEncryptionMode: the floor only ever tightens rotation, never
 * blocks a room whose column has not landed yet.
 * @returns {Promise<number>}
 */
export async function getConfidentialMinEpoch(env, projectId, roomId) {
  if (!env?.DB || !projectId || !roomId) return 0;
  try {
    const row = await env.DB.prepare(
      `SELECT confidential_min_epoch FROM rooms WHERE id = ? AND project_id = ? LIMIT 1`,
    )
      .bind(roomId, projectId)
      .first();
    const value = Number(row?.confidential_min_epoch);
    return Number.isInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

/**
 * Raise the min epoch after a member removal from a confidential room:
 * floor becomes (latest published epoch + 1), computed in the UPDATE itself
 * so a publish racing the removal is seen at its latest value. Monotone:
 * never lowers an existing floor. Fails open (returns false, never throws)
 * pre-0271 so the removal itself still succeeds. The removed member gets no
 * wrap for the next epoch, so they cannot read what follows either way;
 * the floor only stops honest senders sealing under the old epoch.
 * @returns {Promise<boolean>}
 */
export async function raiseConfidentialMinEpochOnMemberLeave(env, projectId, roomId) {
  if (!env?.DB || !projectId || !roomId) return false;
  try {
    await env.DB.prepare(
      `UPDATE rooms
       SET confidential_min_epoch = MAX(
         confidential_min_epoch,
         COALESCE((SELECT MAX(epoch) FROM room_confidential_epochs WHERE project_id = ? AND room_id = ?), 0) + 1
       )
       WHERE id = ? AND project_id = ? AND encryption_mode = 'confidential'`,
    )
      .bind(projectId, roomId, roomId, projectId)
      .run();
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate an append-wrap (pairing) body: `{ deviceId, recipientFingerprint,
 * envelope }` where `deviceId` is the recipient device. The recipient user is
 * never taken from the body; the route derives it from the registered device
 * row. The envelope stays opaque: object shape and the same size limit as
 * epoch publish only, no cryptographic verification server-side.
 * @param {*} body
 */
export function parseAppendWrapBody(body) {
  if (!body || typeof body !== "object") return fail("invalid_body");
  const deviceId = cleanId(body.deviceId, MAX_DEVICE_ID_LENGTH);
  if (!deviceId) return fail("deviceId required");
  if (typeof body.recipientFingerprint !== "string" || !FINGERPRINT_RE.test(body.recipientFingerprint)) {
    return fail("recipientFingerprint invalid");
  }
  const envelope = body.envelope;
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    return fail("wrap envelope must be an object");
  }
  if (
    envelope.recipientFingerprint !== undefined &&
    envelope.recipientFingerprint !== body.recipientFingerprint
  ) {
    return fail("wrap envelope recipientFingerprint mismatch");
  }
  let envelopeJson;
  try {
    envelopeJson = JSON.stringify(envelope);
  } catch {
    return fail("wrap envelope is not serializable");
  }
  if (envelopeJson.length > MAX_ENVELOPE_JSON_LENGTH) return fail("wrap envelope too large");
  return { ok: true, deviceId, recipientFingerprint: body.recipientFingerprint, envelope, envelopeJson };
}

/** One registered device of a current room member, or null. */
export async function getMemberDeviceById(env, projectId, roomId, deviceId) {
  const row = await env.DB.prepare(
    `SELECT d.user_id, d.device_id, d.wrap_spki
     FROM room_devices d
     JOIN room_members rm ON rm.room_id = d.room_id AND rm.user_id = d.user_id
     WHERE d.project_id = ? AND d.room_id = ? AND d.device_id = ?
     LIMIT 1`,
  )
    .bind(projectId, roomId, deviceId)
    .first();
  if (!row) return null;
  return { userId: row.user_id, deviceId: row.device_id, wrapSpki: row.wrap_spki };
}

/**
 * Append (upsert) one wrap for an existing epoch. Unique per
 * (epoch, recipient user+device): re-appending replaces the stored envelope,
 * which makes pairing retries idempotent. Callers must have already checked
 * that `epoch` is the room's latest published epoch.
 */
export async function appendConfidentialWrap(
  env,
  { projectId, roomId, epoch, recipientUserId, recipientDeviceId, recipientFingerprint, envelopeJson, now },
) {
  const epochRow = await env.DB.prepare(
    `SELECT id FROM room_confidential_epochs WHERE project_id = ? AND room_id = ? AND epoch = ? LIMIT 1`,
  )
    .bind(projectId, roomId, epoch)
    .first();
  if (!epochRow) return { ok: false, error: "epoch_not_found", status: 409 };
  await env.DB.prepare(
    `INSERT INTO room_confidential_wraps (id, epoch_id, recipient_user_id, recipient_device_id, recipient_fingerprint, envelope_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(epoch_id, recipient_user_id, recipient_device_id)
     DO UPDATE SET recipient_fingerprint = excluded.recipient_fingerprint,
                   envelope_json = excluded.envelope_json,
                   created_at = excluded.created_at`,
  )
    .bind(crypto.randomUUID(), epochRow.id, recipientUserId, recipientDeviceId, recipientFingerprint, envelopeJson, now)
    .run();
  return { ok: true, epoch };
}

/** Current epoch for a room, or null when nothing was published yet. */
export async function getLatestConfidentialEpoch(env, projectId, roomId) {
  const row = await env.DB.prepare(
    `SELECT MAX(epoch) AS epoch FROM room_confidential_epochs WHERE project_id = ? AND room_id = ?`,
  )
    .bind(projectId, roomId)
    .first();
  const epoch = Number(row?.epoch);
  return Number.isInteger(epoch) && epoch >= 1 ? epoch : null;
}

/**
 * Publish a new epoch plus its wraps in one D1 batch. Anti-rollback is
 * checked here (409 scope) and backed by the unique (project, room, epoch)
 * index: a lost race surfaces as a UNIQUE violation and re-reads as 409.
 * @returns {Promise<{ ok: boolean, error?: string, status?: number, epoch?: number, currentEpoch?: number | null, wrapCount?: number }>}
 */
export async function publishConfidentialEpoch(env, { projectId, roomId, userId, epoch, wraps, createdByDeviceId, now }) {
  const currentEpoch = await getLatestConfidentialEpoch(env, projectId, roomId);
  if (epoch <= (currentEpoch ?? 0)) {
    return { ok: false, error: "epoch_rollback", status: 409, currentEpoch };
  }

  // Publishing an epoch at or past the min epoch clears the rotation floor
  // in the same batch (migration 0271). Probe first so pre-0271 schemas keep
  // publishing exactly as before instead of failing the whole batch.
  let hasMinEpochColumn = false;
  try {
    await env.DB.prepare(
      `SELECT confidential_min_epoch FROM rooms WHERE id = ? AND project_id = ? LIMIT 1`,
    )
      .bind(roomId, projectId)
      .first();
    hasMinEpochColumn = true;
  } catch {
    hasMinEpochColumn = false;
  }

  const epochId = crypto.randomUUID();
  const stmts = [
    env.DB.prepare(
      `INSERT INTO room_confidential_epochs (id, project_id, room_id, epoch, created_by_user_id, created_by_device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(epochId, projectId, roomId, epoch, userId, createdByDeviceId, now),
    ...wraps.map((wrap) =>
      env.DB.prepare(
        `INSERT INTO room_confidential_wraps (id, epoch_id, recipient_user_id, recipient_device_id, recipient_fingerprint, envelope_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        epochId,
        wrap.userId,
        wrap.deviceId,
        wrap.recipientFingerprint,
        wrap.envelopeJson ?? JSON.stringify(wrap.envelope),
        now,
      ),
    ),
  ];
  if (hasMinEpochColumn) {
    stmts.push(
      env.DB.prepare(
        `UPDATE rooms SET confidential_min_epoch = 0
         WHERE id = ? AND project_id = ? AND confidential_min_epoch <= ?`,
      ).bind(roomId, projectId, epoch),
    );
  }

  try {
    await env.DB.batch(stmts);
  } catch (err) {
    const msg = String(err?.message || err || "");
    if (msg.includes("UNIQUE") || msg.toLowerCase().includes("constraint")) {
      const raced = await getLatestConfidentialEpoch(env, projectId, roomId).catch(() => currentEpoch);
      return { ok: false, error: "epoch_rollback", status: 409, currentEpoch: raced };
    }
    throw err;
  }
  return { ok: true, epoch, currentEpoch: epoch, wrapCount: wraps.length };
}

/**
 * Wraps addressed to the caller only: recipient user matches and the
 * device must be registered for that user in this room. Callers with no
 * registered device get an empty list, never other recipients' wraps.
 */
export async function listMyConfidentialWraps(env, { projectId, roomId, userId, epoch }) {
  const rows = await env.DB.prepare(
    `SELECT w.recipient_user_id, w.recipient_device_id, w.recipient_fingerprint, w.envelope_json, w.created_at
     FROM room_confidential_wraps w
     JOIN room_confidential_epochs e ON e.id = w.epoch_id
     WHERE e.project_id = ? AND e.room_id = ? AND e.epoch = ?
       AND w.recipient_user_id = ?
       AND w.recipient_device_id IN (
         SELECT device_id FROM room_devices WHERE room_id = ? AND user_id = ?
       )
     ORDER BY w.created_at ASC`,
  )
    .bind(projectId, roomId, epoch, userId, roomId, userId)
    .all();
  return (rows.results || []).map((row) => {
    let envelope = row.envelope_json;
    try {
      envelope = JSON.parse(row.envelope_json);
    } catch {
      /* stored rows are JSON written by publish; keep raw on surprises */
    }
    return {
      userId: row.recipient_user_id,
      deviceId: row.recipient_device_id,
      recipientFingerprint: row.recipient_fingerprint,
      envelope,
      epoch,
      createdAt: row.created_at,
    };
  });
}
