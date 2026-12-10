import { isGuestOnlyAuth } from "./guest-auth.js";
import { logInfo } from "./worker-log.js";

/**
 * Room a token is confined to, from its `roomId` claim. Null when the token
 * carries no usable claim (unscoped: membership governs, as before).
 */
export function scopedRoomId(auth) {
  const roomId = auth?.roomId;
  return typeof roomId === "string" && roomId.trim() ? roomId.trim() : null;
}

export async function isRoomMember(env, projectId, roomId, userId) {
  // Audit P1: membership must be scoped to the room's project, otherwise a
  // JWT from tenant B with the same `sub` as a member of tenant A's room passes.
  const row = await env.DB.prepare(
    "SELECT 1 as ok FROM room_members rm JOIN rooms r ON r.id = rm.room_id AND r.project_id = ? WHERE rm.room_id = ? AND rm.user_id = ? LIMIT 1"
  )
    .bind(projectId, roomId, userId)
    .first();
  if (row?.ok) return true;

  const roomRow = await env.DB.prepare(
    "SELECT id, type FROM rooms WHERE id = ? AND project_id = ? LIMIT 1"
  )
    .bind(roomId, projectId)
    .first();
  if (!roomRow) return false;
  // Public channels: any authenticated project member may access (P9-19).
  if (roomRow.type === "public") return true;

  return false;
}

// Audit S-2: only `owner` / `admin` roles can bypass room-membership checks.
// `moderator` and `bot` must actually be a member of the room they're accessing.
function canBypassRoomMembership(roles) {
  if (!Array.isArray(roles)) return false;
  return roles.some((r) => r === "owner" || r === "admin");
}

/**
 * Room access including guest-only tokens scoped to public rooms (P10-SB6).
 * @param {*} env
 * @param {{ projectId?: string, userId?: string, roles?: string[], roomId?: string } | null} auth
 * @param {string} roomId
 */
export async function canAccessRoom(env, auth, roomId) {
  if (!auth?.projectId || !auth?.userId || !roomId) return false;

  if (isGuestOnlyAuth(auth)) {
    const room = await env.DB.prepare(
      "SELECT id, type FROM rooms WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(roomId, auth.projectId)
      .first();
    if (room?.type !== "public") return false;
    if (auth.roomId && auth.roomId !== roomId) return false;
    return true;
  }

  if (canBypassRoomMembership(auth.roles)) {
    // Audit S-2: log every owner/admin bypass so abuse is visible.
    try {
      logInfo("room.access_bypass", {
        projectId: auth.projectId,
        userId: auth.userId,
        roomId,
        roles: auth.roles,
      });
    } catch {
      /* logging must not block access */
    }
    const room = await env.DB.prepare(
      "SELECT id FROM rooms WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(roomId, auth.projectId)
      .first();
    return !!room?.id;
  }

  return isRoomMember(env, auth.projectId, roomId, auth.userId);
}
