/**
 * Confidential-room device pairing: append one wrap for the current epoch.
 *
 * POST /rooms/:roomId/confidential/epochs/:epoch/wraps
 * Body: { deviceId, recipientFingerprint, envelope } (deviceId is the
 * recipient device; its user is derived from the registered device row).
 *
 * Security semantics: only explicit room members may append, only for the
 * latest published epoch, and only to a device already registered for a
 * member. The server performs no cryptographic verification of the envelope
 * (it holds no keys and cannot): it stores an opaque blob addressed to that
 * device. This is acceptable in the same way epoch publish is: a member who
 * can append could already publish epochs, and recipients verify the
 * distributor signature client-side before trusting an unwrapped secret. A
 * non-member can never self-wrap, because membership, latest-epoch, and
 * registered-recipient are all server-enforced preconditions here.
 */
import { pickRouteDeps } from "./route-http-deps.js";
import {
  appendConfidentialWrap,
  getLatestConfidentialEpoch,
  getMemberDeviceById,
  getRoomEncryptionMode,
  isExplicitRoomMember,
  parseAppendWrapBody,
} from "../lib/confidential-rooms.js";

export async function dispatchRoomsConfidentialPairingRoutes(request, url, h) {
  const appendMatch = url.pathname.match(/^\/rooms\/([^/]+)\/confidential\/epochs\/([^/]+)\/wraps$/);
  if (!appendMatch || request.method !== "POST") return null;

  const { env, ctx, traceId, corsHeaders, json, requestLogCtx, verifyJwtAndGetContext, logError, writeAuditEvent } =
    pickRouteDeps(h, [
      "env",
      "ctx",
      "traceId",
      "corsHeaders",
      "json",
      "requestLogCtx",
      "verifyJwtAndGetContext",
      "logError",
      "writeAuditEvent",
    ]);

  const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
    if (err instanceof Response) throw err;
    logError("auth.jwt_verify_failed", err, requestLogCtx);
    return null;
  });
  if (!auth) return new Response("Unauthorized", { status: 401, headers: corsHeaders });

  const roomId = decodeURIComponent(appendMatch[1]);
  const modeInfo = await getRoomEncryptionMode(env, auth.projectId, roomId);
  if (!modeInfo.found) return json({ error: "room_not_found" }, { status: 404 });
  const member = await isExplicitRoomMember(env, auth.projectId, roomId, auth.userId);
  if (!member) return json({ error: "forbidden" }, { status: 403 });
  if (modeInfo.mode !== "confidential") {
    return json({ error: "not_confidential_room", roomId }, { status: 400 });
  }

  const epoch = Number(decodeURIComponent(appendMatch[2]));
  if (!Number.isInteger(epoch) || epoch < 1) {
    return json({ error: "epoch must be an integer >= 1" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = parseAppendWrapBody(body);
  if (!parsed.ok) return json({ error: parsed.error }, { status: 400 });

  const latestEpoch = await getLatestConfidentialEpoch(env, auth.projectId, roomId);
  if (epoch !== latestEpoch) {
    return json({ error: "epoch_not_latest", roomId, epoch, currentEpoch: latestEpoch }, { status: 409 });
  }

  const recipient = await getMemberDeviceById(env, auth.projectId, roomId, parsed.deviceId);
  if (!recipient) {
    return json({ error: "recipient_device_not_registered", roomId, deviceId: parsed.deviceId }, { status: 400 });
  }

  const now = new Date().toISOString();
  const appended = await appendConfidentialWrap(env, {
    projectId: auth.projectId,
    roomId,
    epoch,
    recipientUserId: recipient.userId,
    recipientDeviceId: recipient.deviceId,
    recipientFingerprint: parsed.recipientFingerprint,
    envelopeJson: parsed.envelopeJson,
    now,
  });
  if (!appended.ok) {
    return json({ error: appended.error, roomId, epoch, currentEpoch: latestEpoch }, { status: appended.status || 400 });
  }

  ctx.waitUntil(
    writeAuditEvent(env, {
      projectId: auth.projectId,
      action: "room.confidential_wrap_appended",
      actorUserId: auth.userId,
      targetType: "room",
      targetId: roomId,
      traceId,
      metadata: {
        roomId,
        epoch,
        recipientUserId: recipient.userId,
        recipientDeviceId: recipient.deviceId,
      },
    }).catch(() => {}),
  );

  return json(
    {
      ok: true,
      roomId,
      epoch,
      recipientUserId: recipient.userId,
      recipientDeviceId: recipient.deviceId,
      recipientFingerprint: parsed.recipientFingerprint,
    },
    { status: 201 },
  );
}
