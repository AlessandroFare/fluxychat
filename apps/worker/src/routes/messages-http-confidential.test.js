import { describe, expect, it, vi } from "vitest";
import { createAuthMatrixDeps } from "./auth-matrix-deps.js";
import { dispatchMessagesRoutes } from "./messages-http.js";

// Non-slash content is never handled here; keeps the test off the room DO.
vi.mock("../lib/room-command-dispatch.js", () => ({
  tryDispatchSlashCommand: vi.fn(async () => ({ handled: false })),
}));

function envelope(overrides = {}) {
  return JSON.stringify({
    e2e: 2,
    v: 1,
    suite: "AES-256-GCM/HKDF-SHA256",
    roomId: "room-1",
    epoch: 2,
    deviceId: "device-1",
    clientMessageId: "msg-conf-1",
    iv: "AAAAAAAAAAAAAAAA",
    c: "Y2lwaGVydGV4dA",
    sig: "c2lnbmF0dXJl",
    ...overrides,
  });
}

function fakeDb({ mode = "confidential", latestEpoch = 2, minEpoch = 0 } = {}) {
  const inserts = [];
  return {
    inserts,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              if (sql.includes("encryption_mode")) {
                return { encryption_mode: mode, e2e_enabled: 0 };
              }
              if (sql.includes("MAX(epoch)")) return { epoch: latestEpoch };
              if (sql.includes("confidential_min_epoch")) return { confidential_min_epoch: minEpoch };
              if (sql.includes("FROM rooms")) {
                return { type: "group", name: "general", encryption_mode: mode };
              }
              return null;
            },
            async all() {
              return { results: [] };
            },
            async run() {
              if (sql.includes("INSERT INTO messages")) {
                inserts.push(params);
                return { meta: { changes: 1, last_row_id: 99 } };
              }
              return { meta: { changes: 1, last_row_id: 1 } };
            },
          };
        },
      };
    },
    async batch() {
      return [];
    },
  };
}

function deps(db) {
  return createAuthMatrixDeps({
    verifyJwt: async () => ({ userId: "user_bob", projectId: "p1", roles: ["member"] }),
    extra: {
      env: {
        DB: db,
        ROOM: {
          idFromName: (name) => name,
          get: () => ({ fetch: async () => new Response("{}") }),
        },
      },
      canAccessRoom: async () => true,
      incrementOperationalMetric: async () => ({}),
      safeSchedulePostMessageAutomations: async () => ({}),
    },
  });
}

function post(body, h) {
  const req = new Request("http://127.0.0.1:8787/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return dispatchMessagesRoutes(req, new URL(req.url), h);
}

describe("POST /messages confidential send gate", () => {
  it("rejects plaintext in a confidential room (400, no insert)", async () => {
    const db = fakeDb();
    const res = await post(
      { roomId: "room-1", content: "hello plaintext", clientMessageId: "cm-plain" },
      deps(db),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "confidential_envelope_invalid" });
    expect(db.inserts).toHaveLength(0);
  });

  it("rejects a stale-epoch envelope (409, no insert)", async () => {
    const db = fakeDb({ latestEpoch: 2 });
    const res = await post(
      {
        roomId: "room-1",
        content: envelope({ epoch: 1, clientMessageId: "cm-stale" }),
        clientMessageId: "cm-stale",
      },
      deps(db),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "confidential_epoch_stale" });
    expect(db.inserts).toHaveLength(0);
  });

  it("rejects an envelope at the latest epoch but below the min epoch after a removal (409, no insert)", async () => {
    const db = fakeDb({ latestEpoch: 2, minEpoch: 3 });
    const res = await post(
      {
        roomId: "room-1",
        content: envelope({ epoch: 2, clientMessageId: "cm-min" }),
        clientMessageId: "cm-min",
      },
      deps(db),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "confidential_epoch_stale" });
    expect(db.inserts).toHaveLength(0);
  });

  it("accepts an envelope at the min epoch once the floor is published (insert happens)", async () => {
    const db = fakeDb({ latestEpoch: 3, minEpoch: 3 });
    const res = await post(
      {
        roomId: "room-1",
        content: envelope({ epoch: 3, clientMessageId: "cm-min-ok" }),
        clientMessageId: "cm-min-ok",
      },
      deps(db),
    );
    expect(res.status).toBe(200);
    expect(db.inserts).toHaveLength(1);
  });

  it("accepts a current-epoch envelope (insert happens)", async () => {
    const db = fakeDb({ latestEpoch: 2 });
    const res = await post(
      { roomId: "room-1", content: envelope(), clientMessageId: "msg-conf-1" },
      deps(db),
    );
    expect(res.status).toBe(200);
    expect(db.inserts).toHaveLength(1);
  });

  it("leaves normal rooms unchanged (plaintext still accepted)", async () => {
    const db = fakeDb({ mode: "none" });
    const res = await post(
      { roomId: "room-1", content: "hello plain", clientMessageId: "cm-normal" },
      deps(db),
    );
    expect(res.status).toBe(200);
    expect(db.inserts).toHaveLength(1);
  });
});
