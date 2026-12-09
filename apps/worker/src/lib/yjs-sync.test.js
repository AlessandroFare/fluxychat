import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { YJS_COMPACT_AFTER_UPDATES, YjsSyncHandler } from "./yjs-sync.js";

function mockWs() {
  const sent = [];
  return {
    sent,
    send(data) {
      sent.push(data);
    },
  };
}

function makeStorage() {
  const map = new Map();
  return {
    map,
    get: async (key) => map.get(key) ?? null,
    put: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}

function frameFrom(source) {
  const update = Y.encodeStateAsUpdate(source);
  const frame = new Uint8Array(1 + update.byteLength);
  frame[0] = 1;
  frame.set(update, 1);
  return frame;
}

function updateFrame(apply) {
  const source = new Y.Doc();
  apply(source);
  return frameFrom(source);
}

async function restoreDoc(storage, roomId = "room-1") {
  const handler = new YjsSyncHandler();
  return handler.getDoc(roomId, storage);
}

describe("YjsSyncHandler on the same room as chat", () => {
  it("relays a binary update to the other socket, not the sender", async () => {
    const handler = new YjsSyncHandler();
    const alice = mockWs();
    const bob = mockWs();
    const storage = { get: async () => null, put: async () => {} };
    const seen = [];
    const broadcastFn = (data, exclude) => {
      seen.push({ data, exclude });
      if (exclude !== bob) bob.send(data);
      if (exclude !== alice) alice.send(data);
    };

    const payload = new Uint8Array([2, 9, 8, 7]);
    await handler.handleBinary(payload, alice, "room-1", storage, broadcastFn);

    expect(seen).toHaveLength(1);
    expect(seen[0].exclude).toBe(alice);
    expect(bob.sent).toHaveLength(1);
    expect(alice.sent).toHaveLength(0);
  });

  it("broadcasts awareness leave when the socket drops", async () => {
    const handler = new YjsSyncHandler();
    const alice = mockWs();
    const bob = mockWs();
    const storage = { get: async () => null, put: async () => {} };
    const seen = [];
    const broadcastFn = (data, exclude) => {
      seen.push({ data, exclude });
      if (exclude !== bob) bob.send(data);
    };
    const body = new TextEncoder().encode(JSON.stringify({ userId: "ada", cursor: { x: 1, y: 2 } }));
    const frame = new Uint8Array(1 + body.byteLength);
    frame[0] = 2;
    frame.set(body, 1);
    await handler.handleBinary(frame, alice, "room-1", storage, broadcastFn);
    handler.removeClient(alice, "room-1", broadcastFn);
    const leave = seen[seen.length - 1].data;
    const json = JSON.parse(new TextDecoder().decode(leave.slice(1)));
    expect(json).toEqual({ userId: "ada", left: true });
  });
});

describe("YjsSyncHandler persistence", () => {
  it("appends a small update instead of rewriting the whole document", async () => {
    const handler = new YjsSyncHandler();
    const storage = makeStorage();
    await handler.handleBinary(
      updateFrame((doc) => doc.getText("t").insert(0, "a")),
      mockWs(),
      "room-1",
      storage,
      () => {},
    );

    expect(storage.map.has("yjs_doc_state:room-1")).toBe(false);
    const pending = storage.map.get("yjs_doc_updates:room-1");
    expect(Array.isArray(pending)).toBe(true);
    expect(pending).toHaveLength(1);
  });

  it("replays the append log on load", async () => {
    const handler = new YjsSyncHandler();
    const storage = makeStorage();
    const ws = mockWs();
    const source = new Y.Doc();
    source.getText("t").insert(0, "hello");
    await handler.handleBinary(frameFrom(source), ws, "room-1", storage, () => {});
    source.getText("t").insert(5, " world");
    await handler.handleBinary(frameFrom(source), ws, "room-1", storage, () => {});

    const restored = await restoreDoc(storage);
    expect(restored.getText("t").toString()).toBe("hello world");
  });

  it("compacts the log into a snapshot and rebuilds the same state", async () => {
    const handler = new YjsSyncHandler();
    const storage = makeStorage();
    const ws = mockWs();
    const source = new Y.Doc();
    for (let i = 0; i < YJS_COMPACT_AFTER_UPDATES; i += 1) {
      source.getText("t").insert(i, String(i % 10));
      const update = Y.encodeStateAsUpdate(source);
      const frame = new Uint8Array(1 + update.byteLength);
      frame[0] = 1;
      frame.set(update, 1);
      await handler.handleBinary(frame, ws, "room-1", storage, () => {});
    }

    expect(storage.map.has("yjs_doc_state:room-1")).toBe(true);
    expect(storage.map.has("yjs_doc_updates:room-1")).toBe(false);

    const restored = await restoreDoc(storage);
    expect(restored.getText("t").toString()).toBe(source.getText("t").toString());
  });
});
