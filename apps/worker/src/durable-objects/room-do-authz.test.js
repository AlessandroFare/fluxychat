import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/jwt-request.js", () => ({
  verifyJwtAndGetContext: vi.fn(async () => ({
    userId: "u1",
    projectId: "proj_b",
    roles: ["member"],
  })),
}));

vi.mock("../lib/room-access.js", () => ({
  canAccessRoom: vi.fn(async () => true),
  isRoomMember: vi.fn(async () => true),
}));

import { RoomDurableObject } from "./room-do.js";
import { canAccessRoom } from "../lib/room-access.js";
import { verifyJwtAndGetContext } from "../lib/jwt-request.js";

function createEnv() {
  return {
    NODE_ENV: "test",
    DB: {
      prepare() {
        return {
          bind() {
            return {
              first: async () => null,
              all: async () => ({ results: [] }),
              run: async () => ({ meta: { changes: 0 } }),
            };
          },
        };
      },
    },
  };
}

function createWs() {
  return { accept() {}, send() {}, close: vi.fn() };
}

function wsRequest(roomId = "room_1") {
  return new Request(`https://do/ws/room/${roomId}`, {
    headers: { Authorization: "Bearer token" },
  });
}

describe("RoomDurableObject project binding is authorized first", () => {
  beforeEach(() => {
    vi.mocked(canAccessRoom).mockReset();
    vi.mocked(canAccessRoom).mockResolvedValue(true);
  });

  it("does not bind the DO to a project the caller cannot access", async () => {
    vi.mocked(canAccessRoom).mockResolvedValueOnce(false);
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());
    const ws = createWs();

    await roomDo.handleWebSocket(ws, wsRequest());

    expect(ws.close).toHaveBeenCalledWith(1008, "Forbidden");
    expect(roomDo.projectId).toBeNull();
    expect(roomDo.roomId).toBeNull();
  });

  it("refuses a socket that would rebind the DO to another project", async () => {
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());
    roomDo.projectId = "proj_a";
    roomDo.roomId = "room_1";
    const ws = createWs();

    await roomDo.handleWebSocket(ws, wsRequest());

    expect(ws.close).toHaveBeenCalledWith(1008, "project_mismatch");
    expect(roomDo.projectId).toBe("proj_a");
  });

  it("does not bind the DO on an unauthorized SSE connect", async () => {
    vi.mocked(canAccessRoom).mockResolvedValueOnce(false);
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());

    const res = await roomDo.fetch(new Request("https://do/sse"));

    expect(res.status).toBe(403);
    expect(roomDo.projectId).toBeNull();
  });
});

describe("RoomDurableObject shared derived state writes", () => {
  beforeEach(() => {
    vi.mocked(canAccessRoom).mockReset();
    vi.mocked(canAccessRoom).mockResolvedValue(true);
  });

  function derivedRequest(patch) {
    return new Request("https://do/derived", {
      method: "POST",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ patch }),
    });
  }

  it("refuses an unauthorized caller before writing", async () => {
    vi.mocked(canAccessRoom).mockResolvedValueOnce(false);
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());
    const broadcast = vi.spyOn(roomDo, "broadcast");

    const res = await roomDo.fetch(derivedRequest({ score: 1 }));

    expect(res.status).toBe(403);
    expect(broadcast).not.toHaveBeenCalled();
    expect(roomDo.derivedState).toEqual({});
  });

  it("merges the patch, broadcasts the new state to SSE clients and returns it", async () => {
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());
    roomDo.projectId = "proj_b";
    roomDo.roomId = "room_1";
    roomDo.derivedState = { turn: "ada", nested: { x: 1, y: 2 } };
    const frames = [];
    roomDo.sseClients.add({ write: async (bytes) => frames.push(new TextDecoder().decode(bytes)) });

    const res = await roomDo.fetch(derivedRequest({ turn: "grace", nested: { y: null, z: 3 } }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.state).toEqual({ turn: "grace", nested: { x: 1, z: 3 } });
    expect(roomDo.derivedState).toEqual({ turn: "grace", nested: { x: 1, z: 3 } });
    expect(roomDo.derivedSeq).toBe(1);
    const frame = JSON.parse(frames.join("").replace(/^data: /, ""));
    expect(frame).toMatchObject({ type: "derived", state: { turn: "grace" }, seq: 1 });
  });

  it("rejects a non-object patch and an oversized merged state", async () => {
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());
    roomDo.projectId = "proj_b";
    roomDo.roomId = "room_1";

    expect((await roomDo.fetch(derivedRequest([1, 2]))).status).toBe(400);
    expect((await roomDo.fetch(derivedRequest(null))).status).toBe(400);
    const oversized = await roomDo.fetch(derivedRequest({ blob: "x".repeat(20_000) }));
    expect(oversized.status).toBe(400);
    expect((await oversized.json()).error).toBe("derived_too_large");
    expect(roomDo.derivedState).toEqual({});
  });

  it("enforces the per-user write rate limit", async () => {
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());
    roomDo.projectId = "proj_b";
    roomDo.roomId = "room_1";
    vi.spyOn(roomDo, "consumeWsRateLimit").mockReturnValue({
      allowed: false,
      retryAfterSeconds: 7,
    });

    const res = await roomDo.fetch(derivedRequest({ score: 1 }));

    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "rate_limit_exceeded", retryAfterSeconds: 7 });
    expect(roomDo.derivedState).toEqual({});
  });
});

describe("RoomDurableObject read-only JWT (demo ro claim)", () => {
  beforeEach(() => {
    vi.mocked(canAccessRoom).mockReset();
    vi.mocked(canAccessRoom).mockResolvedValue(true);
  });

  async function connectWithAuth(auth) {
    vi.mocked(verifyJwtAndGetContext).mockResolvedValue(auth);
    const roomDo = new RoomDurableObject({ id: { toString: () => "room_1" } }, createEnv());
    const sent = [];
    const ws = {
      accept() {},
      close: vi.fn(),
      send: (data) => sent.push(data),
    };
    await roomDo.handleWebSocket(ws, wsRequest());
    return { roomDo, ws, sent };
  }

  const readonlyError = JSON.stringify({ type: "error", message: "readonly_connection" });

  it("readOnly token connects as spectator and message/edit/reaction/read frames are rejected", async () => {
    const { roomDo, ws, sent } = await connectWithAuth({
      userId: "demo-guest:11111111-2222-3333-4444-555555555555",
      projectId: "proj_b",
      roles: ["member"],
      readOnly: true,
    });

    const subscribed = sent
      .map((data) => {
        try {
          return JSON.parse(data);
        } catch {
          return null;
        }
      })
      .find((frame) => frame?.type === "subscription_succeeded");
    expect(subscribed).toMatchObject({ readonly: true });

    const frames = [
      { type: "message", content: "hello" },
      { type: "edit", messageId: 1, content: "edited" },
      { type: "reaction", messageId: 1, emoji: "👍" },
      { type: "read", messageId: 1 },
    ];
    for (const frame of frames) {
      const before = sent.length;
      await roomDo.onMessage(ws, { data: JSON.stringify(frame) });
      expect(sent.slice(before)).toContain(readonlyError);
    }
  });

  it("ro:true alias token is also a spectator socket", async () => {
    const { roomDo, ws, sent } = await connectWithAuth({
      userId: "demo-guest:11111111-2222-3333-4444-555555555555",
      projectId: "proj_b",
      roles: ["member"],
      ro: true,
    });
    const before = sent.length;
    await roomDo.onMessage(ws, { data: JSON.stringify({ type: "message", content: "hello" }) });
    expect(sent.slice(before)).toContain(readonlyError);
  });

  it("a plain member token is not marked spectator (no readonly rejection)", async () => {
    const { roomDo, ws, sent } = await connectWithAuth({
      userId: "u1",
      projectId: "proj_b",
      roles: ["member"],
    });
    const subscribed = sent
      .map((data) => {
        try {
          return JSON.parse(data);
        } catch {
          return null;
        }
      })
      .find((frame) => frame?.type === "subscription_succeeded");
    expect(subscribed).toMatchObject({ readonly: false });

    const before = sent.length;
    await roomDo.onMessage(ws, { data: JSON.stringify({ type: "ping" }) });
    expect(sent.slice(before)).not.toContain(readonlyError);
  });
});
