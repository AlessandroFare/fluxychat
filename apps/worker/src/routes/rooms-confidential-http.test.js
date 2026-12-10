import { describe, expect, it } from "vitest";
import { dispatchRoomsMutationsRoutes } from "./rooms-mutations-http.js";

// Stateful fake D1: just enough SQL surface for the confidential routes and
// room creation. Rows are plain objects; statements match by substring.
function createFakeDb() {
  const state = {
    rooms: new Map(),
    members: [],
    devices: [],
    epochs: [],
    wraps: [],
  };

  function roomRow(roomId, projectId) {
    const room = state.rooms.get(roomId);
    if (!room || room.project_id !== projectId) return null;
    return { ...room };
  }

  function execRun(sql, args) {
    if (sql.includes("INSERT INTO rooms")) {
      const [id, projectId, type, name, createdAt] = args;
      const room = {
        id,
        project_id: projectId,
        type,
        name,
        created_at: createdAt,
        encryption_mode: "none",
        e2e_enabled: 0,
        e2e_key_ciphertext: null,
        e2e_key_iv: null,
        confidential_min_epoch: 0,
      };
      if (sql.includes("e2e_enabled")) {
        room.encryption_mode = args[5];
        room.e2e_enabled = args[6];
        room.e2e_key_ciphertext = args[7];
        room.e2e_key_iv = args[8];
      } else if (sql.includes("encryption_mode")) {
        room.encryption_mode = args[5];
      }
      state.rooms.set(id, room);
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    if (sql.includes("INSERT INTO room_members")) {
      state.members.push({ room_id: args[0], user_id: args[1], role: args[2], joined_at: args[3] });
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    if (sql.includes("INSERT INTO room_devices")) {
      const [projectId, roomId, userId, deviceId, signSpki, wrapSpki, createdAt] = args;
      const existing = state.devices.find(
        (d) => d.room_id === roomId && d.user_id === userId && d.device_id === deviceId,
      );
      if (existing) {
        existing.sign_spki = signSpki;
        existing.wrap_spki = wrapSpki;
      } else {
        state.devices.push({
          project_id: projectId,
          room_id: roomId,
          user_id: userId,
          device_id: deviceId,
          sign_spki: signSpki,
          wrap_spki: wrapSpki,
          created_at: createdAt,
        });
      }
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    if (sql.includes("INSERT INTO room_confidential_epochs")) {
      state.epochs.push({
        id: args[0],
        project_id: args[1],
        room_id: args[2],
        epoch: args[3],
        created_by_user_id: args[4],
        created_by_device_id: args[5],
        created_at: args[6],
      });
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    if (sql.includes("DELETE FROM room_members")) {
      const [roomId, userId] = args;
      state.members = state.members.filter((m) => !(m.room_id === roomId && m.user_id === userId));
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    if (sql.includes("SET confidential_min_epoch = MAX(")) {
      const [projectId, roomId, updateRoomId, updateProjectId] = args;
      const room = state.rooms.get(updateRoomId);
      if (room && room.project_id === updateProjectId && room.encryption_mode === "confidential") {
        const latest = state.epochs
          .filter((e) => e.project_id === projectId && e.room_id === roomId)
          .reduce((max, e) => Math.max(max, e.epoch), 0);
        room.confidential_min_epoch = Math.max(room.confidential_min_epoch ?? 0, latest + 1);
      }
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    if (sql.includes("SET confidential_min_epoch = 0")) {
      const [roomId, projectId, epoch] = args;
      const room = state.rooms.get(roomId);
      if (room && room.project_id === projectId && (room.confidential_min_epoch ?? 0) <= epoch) {
        room.confidential_min_epoch = 0;
      }
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    if (sql.includes("INSERT INTO room_confidential_wraps")) {
      state.wraps.push({
        id: args[0],
        epoch_id: args[1],
        recipient_user_id: args[2],
        recipient_device_id: args[3],
        recipient_fingerprint: args[4],
        envelope_json: args[5],
        created_at: args[6],
      });
      return { success: true, meta: { changes: 1, last_row_id: 1 } };
    }
    return { success: true, meta: { changes: 1, last_row_id: 1 } };
  }

  function execFirst(sql, args) {
    if (sql.includes("FROM rooms")) {
      // binds are (roomId, projectId) on every rooms read used here
      return roomRow(args[0], args[1]);
    }
    if (sql.includes("FROM room_members") && sql.includes("SELECT 1 AS ok")) {
      const found = state.members.some((m) => m.room_id === args[0] && m.user_id === args[1]);
      return found ? { ok: 1 } : null;
    }
    if (sql.includes("MAX(epoch)")) {
      const current = state.epochs
        .filter((e) => e.project_id === args[0] && e.room_id === args[1])
        .reduce((max, e) => Math.max(max, e.epoch), null);
      return { epoch: current };
    }
    return null;
  }

  function execAll(sql, args) {
    if (sql.includes("FROM room_devices d\n")) {
      const [projectId, roomId] = args;
      const memberIds = new Set(
        state.members.filter((m) => m.room_id === roomId).map((m) => m.user_id),
      );
      return {
        results: state.devices
          .filter(
            (d) =>
              d.project_id === projectId && d.room_id === roomId && memberIds.has(d.user_id),
          )
          .map((d) => ({ ...d })),
      };
    }
    if (sql.includes("FROM room_confidential_wraps")) {
      const [projectId, roomId, epoch, userId] = args;
      const epochIds = new Set(
        state.epochs
          .filter((e) => e.project_id === projectId && e.room_id === roomId && e.epoch === epoch)
          .map((e) => e.id),
      );
      const myDevices = new Set(
        state.devices
          .filter((d) => d.room_id === roomId && d.user_id === userId)
          .map((d) => d.device_id),
      );
      return {
        results: state.wraps
          .filter(
            (w) =>
              epochIds.has(w.epoch_id) &&
              w.recipient_user_id === userId &&
              myDevices.has(w.recipient_device_id),
          )
          .map((w) => ({ ...w })),
      };
    }
    return { results: [] };
  }

  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            sql,
            args,
            first: async () => execFirst(sql, args),
            all: async () => execAll(sql, args),
            run: async () => execRun(sql, args),
          };
        },
      };
    },
    async batch(stmts) {
      const results = [];
      for (const stmt of stmts) results.push(await stmt.run());
      return results;
    },
  };

  return { db, state };
}

function buildDeps({ db, auth, envExtra = {} }) {
  const corsHeaders = { "access-control-allow-origin": "*" };
  return {
    env: { DB: db, ...envExtra },
    ctx: { waitUntil: () => {} },
    traceId: "t",
    projectId: null,
    json: (data, init = {}) =>
      new Response(JSON.stringify(data), {
        status: init.status ?? 200,
        headers: { "content-type": "application/json", ...corsHeaders },
      }),
    corsHeaders,
    requestLogCtx: { traceId: "t" },
    verifyJwtAndGetContext: async () => auth,
    logError: () => {},
    hasAnyRole: (roles, allowed) => (roles || []).some((r) => allowed.includes(r)),
    isValidId: (s) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(s),
    validateRoles: (roles) => ({ roles: Array.isArray(roles) ? roles : ["member"] }),
    validateRoomName: (name) =>
      typeof name === "string" && name.trim()
        ? { valid: true, name: name.trim() }
        : { valid: false, error: "name required" },
    canAccessRoom: async () => false,
    canBypassRoomMembership: () => false,
    invalidateCache: async () => {},
    canCreateTenantProjects: () => false,
    tenantScopeForbidden: () => null,
    writeAuditEvent: async () => {},
  };
}

const owner = { projectId: "p1", userId: "u1", roles: ["owner"] };
const member2 = { projectId: "p1", userId: "u2", roles: ["member"] };
const outsider = { projectId: "p1", userId: "u9", roles: ["member"] };
const otherProject = { projectId: "p2", userId: "u1", roles: ["owner"] };

const SIGN_SPKI = "QFJzaWduS2V5U1BLSUZvclRlc3RpbmcOnly1234";
const WRAP_SPKI = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEouterWrapKeyForTests1234567890";
const FINGERPRINT = "AbC123_-xYz9PQ12";

async function call(db, auth, path, { method = "GET", body, envExtra } = {}) {
  const req = new Request(`http://127.0.0.1:8787${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return dispatchRoomsMutationsRoutes(
    req,
    new URL(req.url),
    buildDeps({ db, auth, envExtra }),
  );
}

async function createConfidentialRoom(db, envExtra) {
  const res = await call(
    db,
    owner,
    "/rooms",
    {
      method: "POST",
      body: {
        name: "Secret",
        type: "group",
        encryptionMode: "confidential",
        members: [{ userId: "u2", role: "member" }],
      },
      envExtra,
    },
  );
  expect(res.status).toBe(200);
  const payload = await res.json();
  return payload.room.id;
}

describe("confidential rooms: create gating", () => {
  it("confidential create with the flag off is 403 feature_disabled", async () => {
    const { db } = createFakeDb();
    const res = await call(db, owner, "/rooms", {
      method: "POST",
      body: { name: "Secret", type: "group", encryptionMode: "confidential" },
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("feature_disabled");
    expect(body.flag).toBe("confidential_rooms");
  });

  it("confidential create with the flag on succeeds and stamps the mode", async () => {
    const { db, state } = createFakeDb();
    const roomId = await createConfidentialRoom(db, { FEATURE_CONFIDENTIAL_ROOMS: "true" });
    const room = state.rooms.get(roomId);
    expect(room.encryption_mode).toBe("confidential");
    expect(room.e2e_enabled).toBe(0);
    expect(state.members.map((m) => m.user_id).sort()).toEqual(["u1", "u2"]);
  });

  it("unknown encryptionMode is 400, confidential public room is 400", async () => {
    const { db } = createFakeDb();
    const bad = await call(db, owner, "/rooms", {
      method: "POST",
      body: { name: "X", type: "group", encryptionMode: "rot13" },
    });
    expect(bad.status).toBe(400);

    const pub = await call(
      db,
      owner,
      "/rooms",
      {
        method: "POST",
        body: { name: "X", type: "public", encryptionMode: "confidential" },
        envExtra: { FEATURE_CONFIDENTIAL_ROOMS: "true" },
      },
    );
    expect(pub.status).toBe(400);
    expect((await pub.json()).error).toBe("confidential_public_room_not_allowed");
  });
});

describe("confidential rooms: devices, epochs, wraps", () => {
  async function setup() {
    const fake = createFakeDb();
    const roomId = await createConfidentialRoom(fake.db, {
      FEATURE_CONFIDENTIAL_ROOMS: "true",
    });
    return { ...fake, roomId };
  }

  it("non-member device publish is 403, cross-project is 404", async () => {
    const { db, roomId } = await setup();
    const body = { deviceId: "dev-9", signSpki: SIGN_SPKI, wrapSpki: WRAP_SPKI };

    const denied = await call(db, outsider, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body,
    });
    expect(denied.status).toBe(403);

    const cross = await call(db, otherProject, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body,
    });
    expect(cross.status).toBe(404);
  });

  it("device upsert keeps one row per user+device and invalid SPKI is 400", async () => {
    const { db, state, roomId } = await setup();
    const first = await call(db, owner, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-1", signSpki: SIGN_SPKI, wrapSpki: WRAP_SPKI },
    });
    expect(first.status).toBe(200);

    const second = await call(db, owner, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-1", signSpki: SIGN_SPKI, wrapSpki: `${WRAP_SPKI}A` },
    });
    expect(second.status).toBe(200);
    expect(state.devices).toHaveLength(1);
    expect(state.devices[0].wrap_spki).toBe(`${WRAP_SPKI}A`);

    const bad = await call(db, owner, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-2", signSpki: "not base64url!!", wrapSpki: WRAP_SPKI },
    });
    expect(bad.status).toBe(400);
  });

  it("members can list member devices; outsiders cannot", async () => {
    const { db, roomId } = await setup();
    await call(db, owner, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-1", signSpki: SIGN_SPKI, wrapSpki: WRAP_SPKI },
    });
    await call(db, member2, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-2", signSpki: SIGN_SPKI, wrapSpki: WRAP_SPKI },
    });

    const listed = await call(db, member2, `/rooms/${roomId}/confidential/devices`);
    expect(listed.status).toBe(200);
    const body = await listed.json();
    expect(body.devices.map((d) => d.deviceId).sort()).toEqual(["dev-1", "dev-2"]);
    expect(body.devices[0].wrapSpki).toBe(WRAP_SPKI);

    const denied = await call(db, outsider, `/rooms/${roomId}/confidential/devices`);
    expect(denied.status).toBe(403);
  });

  it("epoch publish is monotone: rollback and replay are 409, latest tracks it", async () => {
    const { db, roomId } = await setup();
    const wrap = {
      userId: "u1",
      deviceId: "dev-1",
      recipientFingerprint: FINGERPRINT,
      envelope: { v: 1, wrappedKey: "abc" },
    };

    const latest0 = await call(db, owner, `/rooms/${roomId}/confidential/epochs/latest`);
    expect((await latest0.json()).epoch).toBeNull();

    const published = await call(db, owner, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: { epoch: 1, wraps: [wrap] },
    });
    expect(published.status).toBe(201);
    expect(await published.json()).toMatchObject({ ok: true, epoch: 1, wraps: 1 });

    const replay = await call(db, owner, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: { epoch: 1, wraps: [wrap] },
    });
    expect(replay.status).toBe(409);
    expect((await replay.json()).error).toBe("epoch_rollback");

    const rollback = await call(db, member2, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: { epoch: 1, wraps: [] },
    });
    expect(rollback.status).toBe(409);

    const latest = await call(db, member2, `/rooms/${roomId}/confidential/epochs/latest`);
    expect((await latest.json()).epoch).toBe(1);

    const denied = await call(db, outsider, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: { epoch: 2, wraps: [] },
    });
    expect(denied.status).toBe(403);
  });

  it("wraps GET returns only the caller's wraps for registered devices", async () => {
    const { db, roomId } = await setup();
    await call(db, owner, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-1", signSpki: SIGN_SPKI, wrapSpki: WRAP_SPKI },
    });
    await call(db, member2, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-2", signSpki: SIGN_SPKI, wrapSpki: WRAP_SPKI },
    });

    const published = await call(db, owner, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: {
        epoch: 3,
        wraps: [
          {
            userId: "u1",
            deviceId: "dev-1",
            recipientFingerprint: FINGERPRINT,
            envelope: { v: 1, for: "u1" },
          },
          {
            userId: "u2",
            deviceId: "dev-2",
            recipientFingerprint: FINGERPRINT,
            envelope: { v: 1, for: "u2" },
          },
          {
            userId: "u1",
            deviceId: "dev-unregistered",
            recipientFingerprint: FINGERPRINT,
            envelope: { v: 1, for: "stale-device" },
          },
        ],
      },
    });
    expect(published.status).toBe(201);

    const mine = await call(db, owner, `/rooms/${roomId}/confidential/epochs/3/wraps`);
    const mineBody = await mine.json();
    expect(mineBody.wraps).toHaveLength(1);
    expect(mineBody.wraps[0].envelope).toEqual({ v: 1, for: "u1" });
    expect(mineBody.wraps[0].recipientFingerprint).toBe(FINGERPRINT);

    const theirs = await call(db, member2, `/rooms/${roomId}/confidential/epochs/3/wraps`);
    const theirsBody = await theirs.json();
    expect(theirsBody.wraps).toHaveLength(1);
    expect(theirsBody.wraps[0].envelope).toEqual({ v: 1, for: "u2" });

    const unknownEpoch = await call(db, owner, `/rooms/${roomId}/confidential/epochs/99/wraps`);
    expect((await unknownEpoch.json()).wraps).toEqual([]);
  });

  it("invalid fingerprint and duplicate recipients are 400", async () => {
    const { db, roomId } = await setup();
    const badFp = await call(db, owner, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: {
        epoch: 1,
        wraps: [
          {
            userId: "u1",
            deviceId: "dev-1",
            recipientFingerprint: "short",
            envelope: { v: 1 },
          },
        ],
      },
    });
    expect(badFp.status).toBe(400);

    const dup = await call(db, owner, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: {
        epoch: 1,
        wraps: [
          { userId: "u1", deviceId: "dev-1", recipientFingerprint: FINGERPRINT, envelope: { v: 1 } },
          { userId: "u1", deviceId: "dev-1", recipientFingerprint: FINGERPRINT, envelope: { v: 1 } },
        ],
      },
    });
    expect(dup.status).toBe(400);
  });

  it("confidential endpoints on a plain room answer 400 not_confidential_room", async () => {
    const { db } = createFakeDb();
    const created = await call(db, owner, "/rooms", {
      method: "POST",
      body: { name: "Plain", type: "group" },
    });
    const roomId = (await created.json()).room.id;
    const res = await call(db, owner, `/rooms/${roomId}/confidential/devices`, {
      method: "POST",
      body: { deviceId: "dev-1", signSpki: SIGN_SPKI, wrapSpki: WRAP_SPKI },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("not_confidential_room");
  });
});

describe("confidential rooms: mandatory rotation on member removal", () => {
  const wrap = {
    userId: "u1",
    deviceId: "dev-1",
    recipientFingerprint: FINGERPRINT,
    envelope: { v: 1, wrappedKey: "abc" },
  };

  it("member removal raises the min epoch to latest+1 and the next publish clears it", async () => {
    const { db, state } = createFakeDb();
    const roomId = await createConfidentialRoom(db, { FEATURE_CONFIDENTIAL_ROOMS: "true" });

    const published = await call(db, owner, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: { epoch: 2, wraps: [wrap] },
    });
    expect(published.status).toBe(201);
    expect(state.rooms.get(roomId).confidential_min_epoch).toBe(0);

    const announces = [];
    const roomEnv = {
      ROOM: {
        idFromName: (name) => name,
        get: (id) => ({
          fetch: async (url, init) => {
            announces.push({ id, url, body: init?.body });
            return new Response("{}");
          },
        }),
      },
    };
    const removed = await call(db, owner, `/rooms/${roomId}/members/u2`, {
      method: "DELETE",
      envExtra: roomEnv,
    });
    expect(removed.status).toBe(200);
    expect(state.members.some((m) => m.room_id === roomId && m.user_id === "u2")).toBe(false);
    expect(state.rooms.get(roomId).confidential_min_epoch).toBe(3);
    expect(announces).toHaveLength(1);
    expect(announces[0].url).toBe("https://internal/announce");
    expect(JSON.parse(announces[0].body)).toEqual({
      type: "member_removed",
      roomId,
      userId: "u2",
    });

    const rotated = await call(db, owner, `/rooms/${roomId}/confidential/epochs`, {
      method: "POST",
      body: { epoch: 3, wraps: [wrap] },
    });
    expect(rotated.status).toBe(201);
    expect(state.rooms.get(roomId).confidential_min_epoch).toBe(0);
  });

  it("member removal in a plain room leaves the min epoch untouched", async () => {
    const { db, state } = createFakeDb();
    const created = await call(db, owner, "/rooms", {
      method: "POST",
      body: {
        name: "Plain",
        type: "group",
        members: [{ userId: "u2", role: "member" }],
      },
    });
    expect(created.status).toBe(200);
    const roomId = (await created.json()).room.id;

    const announces = [];
    const roomEnv = {
      ROOM: {
        idFromName: (name) => name,
        get: (id) => ({
          fetch: async (url, init) => {
            announces.push({ id, url, body: init?.body });
            return new Response("{}");
          },
        }),
      },
    };
    const removed = await call(db, owner, `/rooms/${roomId}/members/u2`, {
      method: "DELETE",
      envExtra: roomEnv,
    });
    expect(removed.status).toBe(200);
    expect(announces).toHaveLength(0);
    expect(state.members.some((m) => m.room_id === roomId && m.user_id === "u2")).toBe(false);
    expect(state.rooms.get(roomId).confidential_min_epoch ?? 0).toBe(0);
  });
});
