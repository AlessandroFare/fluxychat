import { describe, expect, it } from "vitest";
import { dispatchRoomsConfidentialPairingRoutes } from "./rooms-confidential-pairing-http.js";

// Minimal stateful fake D1 for the SQL surface the pairing route touches.
function createFakeDb() {
  const state = {
    rooms: new Map(),
    members: [],
    devices: [],
    epochs: [],
    wraps: [],
  };

  function execFirst(sql, args) {
    if (sql.includes("FROM rooms")) {
      const room = state.rooms.get(args[0]);
      return room && room.project_id === args[1] ? { ...room } : null;
    }
    if (sql.includes("SELECT 1 AS ok")) {
      const found = state.members.some((m) => m.room_id === args[0] && m.user_id === args[1]);
      return found ? { ok: 1 } : null;
    }
    if (sql.includes("MAX(epoch)")) {
      const current = state.epochs
        .filter((e) => e.project_id === args[0] && e.room_id === args[1])
        .reduce((max, e) => Math.max(max, e.epoch), null);
      return { epoch: current };
    }
    if (sql.includes("SELECT id FROM room_confidential_epochs")) {
      const row = state.epochs.find(
        (e) => e.project_id === args[0] && e.room_id === args[1] && e.epoch === args[2],
      );
      return row ? { id: row.id } : null;
    }
    if (sql.includes("FROM room_devices d")) {
      const [projectId, roomId, deviceId] = args;
      const memberIds = new Set(state.members.filter((m) => m.room_id === roomId).map((m) => m.user_id));
      const row = state.devices.find(
        (d) =>
          d.project_id === projectId &&
          d.room_id === roomId &&
          d.device_id === deviceId &&
          memberIds.has(d.user_id),
      );
      return row ? { ...row } : null;
    }
    return null;
  }

  function execRun(sql, args) {
    if (sql.includes("INSERT INTO room_confidential_wraps")) {
      const [id, epochId, recipientUserId, recipientDeviceId, recipientFingerprint, envelopeJson, createdAt] = args;
      const existingIndex = state.wraps.findIndex(
        (w) =>
          w.epoch_id === epochId &&
          w.recipient_user_id === recipientUserId &&
          w.recipient_device_id === recipientDeviceId,
      );
      const row = {
        id,
        epoch_id: epochId,
        recipient_user_id: recipientUserId,
        recipient_device_id: recipientDeviceId,
        recipient_fingerprint: recipientFingerprint,
        envelope_json: envelopeJson,
        created_at: createdAt,
      };
      if (existingIndex >= 0) state.wraps[existingIndex] = row;
      else state.wraps.push(row);
      return { success: true, meta: { changes: 1 } };
    }
    return { success: true, meta: { changes: 1 } };
  }

  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            sql,
            args,
            first: async () => execFirst(sql, args),
            run: async () => execRun(sql, args),
          };
        },
      };
    },
  };
  return { db, state };
}

const FINGERPRINT = "AbC123_-xYz9PQ12";
const memberAuth = { projectId: "p1", userId: "u1", roles: ["member"] };
const outsiderAuth = { projectId: "p1", userId: "u9", roles: ["member"] };
const otherProjectAuth = { projectId: "p2", userId: "u1", roles: ["owner"] };

function buildDeps({ db, auth, audits }) {
  const corsHeaders = { "access-control-allow-origin": "*" };
  return {
    env: { DB: db },
    ctx: { waitUntil: () => {} },
    traceId: "t",
    corsHeaders,
    json: (data, init = {}) =>
      new Response(JSON.stringify(data), {
        status: init.status ?? 200,
        headers: { "content-type": "application/json", ...corsHeaders },
      }),
    requestLogCtx: { traceId: "t" },
    verifyJwtAndGetContext: async () => auth,
    logError: () => {},
    writeAuditEvent: async (env, event) => {
      audits.push(event);
    },
  };
}

function setup() {
  const fake = createFakeDb();
  fake.state.rooms.set("room1", {
    id: "room1",
    project_id: "p1",
    encryption_mode: "confidential",
    e2e_enabled: 0,
  });
  fake.state.members.push(
    { room_id: "room1", user_id: "u1", role: "owner" },
    { room_id: "room1", user_id: "u2", role: "member" },
  );
  fake.state.devices.push({
    project_id: "p1",
    room_id: "room1",
    user_id: "u2",
    device_id: "dev-new",
    sign_spki: "sign-spki",
    wrap_spki: "wrap-spki",
    created_at: "2026-12-10T00:00:00.000Z",
  });
  fake.state.epochs.push(
    { id: "ep1", project_id: "p1", room_id: "room1", epoch: 1 },
    { id: "ep2", project_id: "p1", room_id: "room1", epoch: 2 },
  );
  const audits = [];
  return { ...fake, audits };
}

const envelopeFor = (epoch, extra = {}) => ({
  v: 1,
  roomId: "room1",
  epoch,
  fromDeviceId: "dev-1",
  recipientFingerprint: FINGERPRINT,
  ephemeralPublicKey: "eph",
  iv: "iv",
  wrappedKey: "wrapped",
  sig: "sig",
  ...extra,
});

async function call(fake, auth, path, { method = "POST", body } = {}) {
  const req = new Request(`http://127.0.0.1:8787${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return dispatchRoomsConfidentialPairingRoutes(
    req,
    new URL(req.url),
    buildDeps({ db: fake.db, auth, audits: fake.audits }),
  );
}

const appendPath = (epoch) => `/rooms/room1/confidential/epochs/${epoch}/wraps`;
const validBody = (epoch) => ({
  deviceId: "dev-new",
  recipientFingerprint: FINGERPRINT,
  envelope: envelopeFor(epoch),
});

describe("POST confidential append-wrap (pairing)", () => {
  it("member appends a wrap for a registered member device and audits it", async () => {
    const fake = setup();
    const res = await call(fake, memberAuth, appendPath(2), { body: validBody(2) });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      roomId: "room1",
      epoch: 2,
      recipientUserId: "u2",
      recipientDeviceId: "dev-new",
    });
    expect(fake.state.wraps).toHaveLength(1);
    expect(fake.state.wraps[0].recipient_user_id).toBe("u2");
    expect(JSON.parse(fake.state.wraps[0].envelope_json).wrappedKey).toBe("wrapped");
    expect(fake.audits).toHaveLength(1);
    expect(fake.audits[0].action).toBe("room.confidential_wrap_appended");
  });

  it("re-appending for the same recipient upserts instead of duplicating", async () => {
    const fake = setup();
    const first = await call(fake, memberAuth, appendPath(2), { body: validBody(2) });
    expect(first.status).toBe(201);
    const secondBody = validBody(2);
    secondBody.envelope = envelopeFor(2, { wrappedKey: "wrapped-again" });
    const second = await call(fake, memberAuth, appendPath(2), { body: secondBody });
    expect(second.status).toBe(201);
    expect(fake.state.wraps).toHaveLength(1);
    expect(JSON.parse(fake.state.wraps[0].envelope_json).wrappedKey).toBe("wrapped-again");
  });

  it("non-member caller is 403", async () => {
    const fake = setup();
    const res = await call(fake, outsiderAuth, appendPath(2), { body: validBody(2) });
    expect(res.status).toBe(403);
    expect(fake.state.wraps).toHaveLength(0);
  });

  it("non-latest epochs (stale or future) are 409 epoch_not_latest", async () => {
    const fake = setup();
    const stale = await call(fake, memberAuth, appendPath(1), { body: validBody(1) });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: "epoch_not_latest", currentEpoch: 2 });

    const future = await call(fake, memberAuth, appendPath(3), { body: validBody(3) });
    expect(future.status).toBe(409);
    expect(fake.state.wraps).toHaveLength(0);
  });

  it("unregistered recipient device is 400 recipient_device_not_registered", async () => {
    const fake = setup();
    const body = validBody(2);
    body.deviceId = "dev-ghost";
    const res = await call(fake, memberAuth, appendPath(2), { body });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("recipient_device_not_registered");
  });

  it("cross-project room is 404, bad inputs are 400, GET falls through", async () => {
    const fake = setup();
    const cross = await call(fake, otherProjectAuth, appendPath(2), { body: validBody(2) });
    expect(cross.status).toBe(404);

    const badFp = validBody(2);
    badFp.recipientFingerprint = "short";
    const badFpRes = await call(fake, memberAuth, appendPath(2), { body: badFp });
    expect(badFpRes.status).toBe(400);

    const huge = validBody(2);
    huge.envelope = envelopeFor(2, { blob: "x".repeat(20000) });
    const hugeRes = await call(fake, memberAuth, appendPath(2), { body: huge });
    expect(hugeRes.status).toBe(400);

    const getRes = await call(fake, memberAuth, appendPath(2), { method: "GET" });
    expect(getRes).toBeNull();
  });
});
