import { describe, expect, it } from "vitest";
import { createAuthMatrixDeps } from "./auth-matrix-deps.js";
import { dispatchMessagesRoutes } from "./messages-http.js";

function depsWithAuth(auth) {
  let inserts = 0;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.includes("FROM rooms")) return { type: "channel", name: "general" };
              return null;
            },
            async all() {
              return { results: [] };
            },
            async run() {
              if (sql.includes("INSERT INTO messages")) inserts += 1;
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
  return {
    created: () => inserts,
    deps: createAuthMatrixDeps({
      verifyJwt: async () => auth,
      extra: {
        env: {
          DB: db,
          ROOM: {
            idFromName: (name) => name,
            get: () => ({ fetch: async () => new Response("{}") }),
          },
        },
        canAccessRoom: async () => true,
      },
    }),
  };
}

async function postMessage(deps) {
  const req = new Request("http://127.0.0.1:8787/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId: "room-1", content: "hello" }),
  });
  return dispatchMessagesRoutes(req, new URL(req.url), deps);
}

describe("POST /messages with a read-only (demo ro) JWT", () => {
  it("rejects auth.readOnly tokens with 403 readonly_connection before any write", async () => {
    const { deps, created } = depsWithAuth({
      userId: "demo-guest:11111111-2222-3333-4444-555555555555",
      projectId: "p1",
      roles: ["member"],
      readOnly: true,
    });
    const res = await postMessage(deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "readonly_connection" });
    expect(created()).toBe(0);
  });

  it("rejects auth.ro tokens the same way", async () => {
    const { deps } = depsWithAuth({
      userId: "demo-guest:11111111-2222-3333-4444-555555555555",
      projectId: "p1",
      roles: ["member"],
      ro: true,
    });
    const res = await postMessage(deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "readonly_connection" });
  });
});

describe("other message writes with a read-only JWT", () => {
  const readonlyAuth = {
    userId: "demo-guest:11111111-2222-3333-4444-555555555555",
    projectId: "p1",
    roles: ["member"],
    readOnly: true,
  };

  async function call(deps, path, init) {
    const req = new Request(`http://127.0.0.1:8787${path}`, init);
    return dispatchMessagesRoutes(req, new URL(req.url), deps);
  }

  it.each([
    ["PATCH /messages/:id", "/messages/1", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: "edited" }) }],
    ["DELETE /messages/:id", "/messages/1", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }],
    ["POST /messages/:id/reactions", "/messages/1/reactions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ emoji: "👍" }) }],
    ["DELETE /messages/:id/reactions", "/messages/1/reactions", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ emoji: "👍" }) }],
    ["POST /messages/:id/vote", "/messages/1/vote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ optionIndex: 0 }) }],
    ["POST /messages/:id/ack", "/messages/1/ack", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }],
    ["PATCH /messages/:id/poll (close)", "/messages/1/poll", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ closed: true }) }],
    ["POST /messages/:id/translate", "/messages/1/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targetLang: "fr" }) }],
    ["POST /messages/:id/delivered", "/messages/1/delivered", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }],
    ["POST /messages/:id/save", "/messages/1/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }],
    ["DELETE /messages/:id/save", "/messages/1/save", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }],
    ["POST /messages/:id/forward", "/messages/1/forward", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targetRoomId: "room-2" }) }],
    ["POST /rooms/:roomId/branch", "/rooms/room-1/branch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fromMessageId: 1 }) }],
    ["POST /rooms/:roomId/counterfactual", "/rooms/room-1/counterfactual", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ originalRunId: "r", toolCallId: "t" }) }],
  ])("%s → 403 readonly_connection before any write", async (_label, path, init) => {
    const { deps, created } = depsWithAuth(readonlyAuth);
    const res = await call(deps, path, init);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "readonly_connection" });
    expect(created()).toBe(0);
  });

  it("GET endpoints stay open for read-only tokens (poll read is not a write)", async () => {
    const { deps } = depsWithAuth(readonlyAuth);
    const res = await call(deps, "/messages/1/poll", { method: "GET" });
    // Reaches the normal handler (404 poll-not-found with this DB mock),
    // never the readonly 403.
    expect(res.status).not.toBe(403);
    const body = await res.json().catch(() => ({}));
    expect(body.error).not.toBe("readonly_connection");
  });
});
