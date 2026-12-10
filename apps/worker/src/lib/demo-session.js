/**
 * Mint a short-lived guest JWT for the public demo room.
 */
import { resolveDemoAgent } from "./resolve-demo-agent.js";
import { ensureDemoRoomSeeded } from "./demo-room-seed.js";
import { ensureDemoSceneExtras } from "./demo-scene-extras.js";

const DEMO_DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DEMO_USER_SEGMENT_RE = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * A deviceId is an opaque client-generated token (uuid from the dashboard).
 * Anything outside the allowed charset/length is ignored, never reflected
 * into the JWT subject.
 * @param {*} value
 * @returns {string|null}
 */
export function sanitizeDemoDeviceId(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return DEMO_DEVICE_ID_RE.test(trimmed) ? trimmed : null;
}

/**
 * Per-device guest identity. The demo room stays shared by every visitor,
 * but identities do not: each device mints `demo-guest:<deviceId>` so two
 * devices in the same room are distinct presences (and cannot edit each
 * other's messages) instead of one shared `demo-guest` user. A missing or
 * invalid deviceId falls back to a fresh server-random device id.
 * @param {*} env
 * @param {*} deviceId
 * @returns {string|null} null only when the configured base user id is invalid
 */
export function resolveDemoUserId(env, deviceId) {
  const base = String(env.DEMO_USER_ID || "demo-guest").trim();
  if (!DEMO_USER_SEGMENT_RE.test(base)) return null;
  const sanitized = sanitizeDemoDeviceId(deviceId);
  if (sanitized && base.length + 1 + sanitized.length <= 128) {
    return `${base}:${sanitized}`;
  }
  const fallback = `${base}:${crypto.randomUUID()}`;
  return fallback.length <= 128 ? fallback : base;
}

/**
 * @param {*} env
 * @param {*} deps
 * @param {{ deviceId?: * }} [options]
 */
export async function issueDemoSession(env, deps, options = {}) {
  const {
    resolveProjectId,
    isValidId,
    signJwtHs256,
    defaultProjectId = env.DEFAULT_PROJECT_ID || "default",
  } = deps;

  const roomId = (env.DEMO_ROOM_ID || "").trim();
  const apiKey = (env.DEMO_API_KEY || "").trim();
  if (!roomId || !apiKey) {
    return { ok: false, status: 404, body: { enabled: false, error: "demo_not_configured" } };
  }

  const demoUserId = resolveDemoUserId(env, options?.deviceId);
  if (!demoUserId || !isValidId(roomId)) {
    return { ok: false, status: 500, body: { error: "demo_misconfigured" } };
  }
  const readOnly = env.DEMO_READ_ONLY === "true";

  const keyRequest = new Request("https://internal/demo", {
    headers: { "X-Fluxy-Api-Key": apiKey },
  });
  const demoProjectId = await resolveProjectId(keyRequest, env);
  if (!demoProjectId || demoProjectId === defaultProjectId) {
    return { ok: false, status: 401, body: { error: "demo_api_key_invalid" } };
  }

  const room = await env.DB.prepare(
    "SELECT id FROM rooms WHERE id = ? AND project_id = ?",
  )
    .bind(roomId, demoProjectId)
    .first();
  if (!room) {
    return { ok: false, status: 404, body: { error: "demo_room_not_found" } };
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO room_members (room_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)",
  )
    .bind(roomId, demoUserId, "guest", now)
    .run();

  const row = await env.DB.prepare(
    "SELECT jwt_secret FROM project_secrets WHERE project_id = ?",
  )
    .bind(demoProjectId)
    .first();
  if (!row?.jwt_secret) {
    return { ok: false, status: 500, body: { error: "demo_project_secret_missing" } };
  }

  const demoAgent = await resolveDemoAgent(env, demoProjectId);

  await ensureDemoRoomSeeded(
    env,
    demoProjectId,
    roomId,
    demoAgent?.id ?? "fluxybot",
  ).catch(() => {});

  await ensureDemoSceneExtras(env, {
    projectId: demoProjectId,
    roomId,
    agentId: demoAgent?.id ?? "fluxybot",
    guestUserId: demoUserId,
  }).catch(() => {});

  const ttlSeconds = Math.min(
    3600,
    Math.max(300, Number(env.DEMO_TOKEN_TTL_SECONDS || 1800)),
  );
  const token = await signJwtHs256(row.jwt_secret, {
    sub: demoUserId,
    tid: demoProjectId,
    roles: ["member"],
    // Server-enforced read-only: verified into auth.readOnly (jwt-auth.js,
    // isReadOnlyAuth) and gated on WS frames, message REST writes, agent
    // invoke/AG-UI and HITL decisions. Absent on writable tokens.
    ...(readOnly ? { ro: true } : {}),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  });

  const agentDisplayName = (env.DEMO_AGENT_NAME || "FluxyBot").trim() || "FluxyBot";

  return {
    ok: true,
    status: 200,
    body: {
      enabled: true,
      roomId,
      userId: demoUserId,
      token,
      expiresIn: ttlSeconds,
      readOnly,
      agentId: demoAgent?.id ?? null,
      agentName: agentDisplayName,
      agentHandle: demoAgent?.handle ?? null,
    },
  };
}
