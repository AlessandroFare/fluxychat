import { beforeEach, describe, expect, it, vi } from "vitest";

const DEMO_SUB = "demo-guest:11111111-2222-3333-4444-555555555555";

const authState = vi.hoisted(() => ({
  current: {
    userId: "demo-guest:11111111-2222-3333-4444-555555555555",
    projectId: "p1",
    roles: ["member"],
  },
}));

vi.mock("../lib/jwt-request.js", () => ({
  verifyJwtAndGetContext: vi.fn(async () => authState.current),
}));

vi.mock("../lib/room-access.js", () => ({
  isRoomMember: vi.fn(async () => true),
  canAccessRoom: vi.fn(async () => true),
}));

vi.mock("../lib/webhook-delivery.js", () => ({
  deliverWebhooks: vi.fn(async () => {}),
}));

import { createAuthMatrixDeps } from "./auth-matrix-deps.js";
import { dispatchUsersEventsRoutes } from "./users-events-http.js";
import { dispatchWatchlistRoutes } from "./watchlist-http.js";
import { dispatchEventsRoutes } from "./events-http.js";

function handlerDeps() {
  const stmt = {
    bind: () => stmt,
    first: async () => null,
    all: async () => ({ results: [] }),
    run: async () => ({ meta: { changes: 0 } }),
  };
  const stub = {
    fetch: async () =>
      new Response(JSON.stringify({ delivered: 0, closed: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
  };
  return createAuthMatrixDeps({
    extra: {
      env: {
        DB: { prepare: () => stmt },
        USER: { idFromName: (name) => name, get: () => stub },
        ROOM: { idFromName: (name) => name, get: () => stub },
      },
      writeAuditEvent: async () => {},
    },
  });
}

function call(dispatch, path, init) {
  const req = new Request(`http://127.0.0.1:8787${path}`, init);
  return dispatch(req, new URL(req.url), handlerDeps());
}

beforeEach(() => {
  authState.current = { userId: DEMO_SUB, projectId: "p1", roles: ["member"] };
});

describe("namespaced demo-guest:<deviceId> subjects on user-id routes", () => {
  it("POST /users/:userId/events accepts the colon sub instead of 400 invalid_user_id", async () => {
    const res = await call(
      dispatchUsersEventsRoutes,
      `/users/${encodeURIComponent(DEMO_SUB)}/events`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "ping" }),
      },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, userId: DEMO_SUB });
  });

  it("POST /users/:userId/events still rejects malformed ids with 400", async () => {
    const res = await call(
      dispatchUsersEventsRoutes,
      "/users/bad%20id!!/events",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "ping" }),
      },
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_user_id");
  });

  it("GET /users/:userId/watchlist accepts the colon sub", async () => {
    const res = await call(
      dispatchWatchlistRoutes,
      `/users/${encodeURIComponent(DEMO_SUB)}/watchlist`,
      { method: "GET" },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ userId: DEMO_SUB, targets: [] });
  });

  it("POST /events accepts a colon-segment room id (no invalid_room_id 400)", async () => {
    const res = await call(dispatchEventsRoutes, "/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomIds: ["demo-room:abc123"], name: "ping" }),
    });
    const body = await res.json().catch(() => ({}));
    expect(body.error).not.toBe("invalid_room_id");
    expect(res.status).not.toBe(400);
  });

  it("read-only token: user-events POST, watchlist POST and events trigger are 403 readonly_connection", async () => {
    authState.current = { userId: DEMO_SUB, projectId: "p1", roles: ["member"], readOnly: true };

    const userEvents = await call(
      dispatchUsersEventsRoutes,
      `/users/${encodeURIComponent(DEMO_SUB)}/events`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "ping" }),
      },
    );
    expect(userEvents.status).toBe(403);
    expect((await userEvents.json()).error).toBe("readonly_connection");

    const watchlist = await call(
      dispatchWatchlistRoutes,
      `/users/${encodeURIComponent(DEMO_SUB)}/watchlist`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "room", targetId: "room_1" }),
      },
    );
    expect(watchlist.status).toBe(403);
    expect((await watchlist.json()).error).toBe("readonly_connection");

    const events = await call(dispatchEventsRoutes, "/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomIds: ["room_1"], name: "ping" }),
    });
    expect(events.status).toBe(403);
    expect((await events.json()).error).toBe("readonly_connection");
  });
});
