import * as Y from "yjs";
import { logError } from "./worker-log.js";

const STORAGE_KEY = "yjs_doc_state";
const UPDATES_KEY = "yjs_doc_updates";

/** Compact the append log into one snapshot after this many updates... */
export const YJS_COMPACT_AFTER_UPDATES = 50;
/** ...or when the un-compacted log grows past this size. */
export const YJS_COMPACT_AFTER_BYTES = 512 * 1024;

export class YjsSyncHandler {
  constructor() {
    /** @type {Map<string, Y.Doc>} */
    this.docs = new Map();
    /** @type {Map<string, Map<WebSocket, { userId: string, ts: number }>>} */
    this.awarenessByRoom = new Map();
    /** @type {Map<string, number>} */
    this.lastServerEventAt = new Map();
    /**
     * Un-compacted update log per room, with a serialized write chain so
     * concurrent storage.put calls cannot land out of order.
     * @type {Map<string, { updates: Uint8Array[], bytes: number, writeChain: Promise<void> }>}
     */
    this.pendingByRoom = new Map();
  }

  /** @param {string} roomId */
  _pending(roomId) {
    let pending = this.pendingByRoom.get(roomId);
    if (!pending) {
      pending = { updates: [], bytes: 0, writeChain: Promise.resolve() };
      this.pendingByRoom.set(roomId, pending);
    }
    return pending;
  }

  /** @param {string} roomId @param {import("@cloudflare/workers-types").DurableObjectStorage} storage */
  async getDoc(roomId, storage) {
    if (this.docs.has(roomId)) return this.docs.get(roomId);
    const doc = new Y.Doc();
    try {
      const persisted = await storage.get(`${STORAGE_KEY}:${roomId}`);
      if (persisted instanceof ArrayBuffer || persisted instanceof Uint8Array) {
        Y.applyUpdate(doc, new Uint8Array(persisted), "load");
      }
      const pendingUpdates = await storage.get(`${UPDATES_KEY}:${roomId}`);
      if (Array.isArray(pendingUpdates)) {
        for (const update of pendingUpdates) {
          if (update instanceof ArrayBuffer || update instanceof Uint8Array) {
            Y.applyUpdate(doc, new Uint8Array(update), "load");
          }
        }
      }
    } catch { /* first time */ }
    doc.on("update", (update, origin) => {
      if (origin === "load") return;
      this._persistUpdate(roomId, storage, doc, update);
    });
    this.docs.set(roomId, doc);
    return doc;
  }

  /**
   * Append one update to the log; fold the log into a full snapshot once it
   * crosses the count/size threshold.
   * @param {string} roomId
   * @param {import("@cloudflare/workers-types").DurableObjectStorage} storage
   * @param {Y.Doc} doc
   * @param {Uint8Array} update
   */
  _persistUpdate(roomId, storage, doc, update) {
    const pending = this._pending(roomId);
    const bytes = update instanceof Uint8Array ? update : new Uint8Array(update);
    pending.updates.push(bytes);
    pending.bytes += bytes.byteLength;

    if (
      pending.updates.length >= YJS_COMPACT_AFTER_UPDATES ||
      pending.bytes >= YJS_COMPACT_AFTER_BYTES
    ) {
      const snapshot = Y.encodeStateAsUpdate(doc);
      pending.updates = [];
      pending.bytes = 0;
      pending.writeChain = pending.writeChain
        .then(async () => {
          await storage.put(`${STORAGE_KEY}:${roomId}`, snapshot);
          if (typeof storage.delete === "function") {
            await storage.delete(`${UPDATES_KEY}:${roomId}`);
          } else {
            await storage.put(`${UPDATES_KEY}:${roomId}`, []);
          }
        })
        .catch((err) => logError("yjs.persist_compact_failed", err, { roomId }));
    } else {
      const updates = pending.updates.slice();
      pending.writeChain = pending.writeChain
        .then(() => storage.put(`${UPDATES_KEY}:${roomId}`, updates))
        .catch((err) => logError("yjs.persist_update_failed", err, { roomId }));
    }
    return pending.writeChain;
  }

  /**
   * Protocol:
   *   byte 0: type (0=fullSync, 1=update, 2=awareness)
   *   bytes 1+: payload
   */
  async handleBinary(data, senderWs, roomId, storage, broadcastFn, options = {}) {
    if (data.byteLength < 1) return;
    const type = data[0];
    const payload = data.slice(1);
    const onActivity = typeof options.onActivity === "function" ? options.onActivity : null;

    if (type === 0) {
      await this._handleFullSync(payload, senderWs, roomId, storage);
    } else if (type === 1) {
      await this._handleUpdate(payload, senderWs, roomId, storage, broadcastFn, data, onActivity);
    } else if (type === 2) {
      this._handleAwareness(payload, senderWs, roomId, broadcastFn, onActivity);
    }
  }

  async _handleFullSync(payload, senderWs, roomId, storage) {
    const doc = await this.getDoc(roomId, storage);
    if (payload.byteLength > 0) {
      Y.applyUpdate(doc, payload, "load");
    }
    const fullState = Y.encodeStateAsUpdate(doc);
    const response = new Uint8Array(1 + fullState.byteLength);
    response[0] = 0;
    response.set(fullState, 1);
    try { senderWs.send(response.buffer); } catch { /* ignore */ }
  }

  _maybeAnnounceActivity(onActivity, roomId, name, byteLength, senderWs) {
    if (!onActivity) return;
    const key = `${roomId}:${name}`;
    const now = Date.now();
    const last = this.lastServerEventAt.get(key) || 0;
    if (now - last < 400) return;
    this.lastServerEventAt.set(key, now);
    onActivity({ roomId, name, byteLength, senderWs });
  }

  async _handleUpdate(payload, senderWs, roomId, storage, broadcastFn, rawData, onActivity) {
    if (payload.byteLength === 0) return;
    const doc = await this.getDoc(roomId, storage);
    Y.applyUpdate(doc, payload);
    const pending = this.pendingByRoom.get(roomId);
    if (pending) await pending.writeChain;
    broadcastFn(new Uint8Array(rawData), senderWs);
    this._maybeAnnounceActivity(onActivity, roomId, "collab.crdt_update", payload.byteLength, senderWs);
  }

  _handleAwareness(payload, senderWs, roomId, broadcastFn, onActivity) {
    if (!this.awarenessByRoom.has(roomId)) {
      this.awarenessByRoom.set(roomId, new Map());
    }
    const roomAw = this.awarenessByRoom.get(roomId);
    let userId = null;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(payload));
      if (parsed && typeof parsed.userId === "string" && parsed.userId.trim()) {
        userId = parsed.userId.trim();
      }
    } catch {
      /* non-JSON awareness still fans out */
    }
    roomAw.set(senderWs, { userId, ts: Date.now() });
    broadcastFn(new Uint8Array([2, ...payload]), senderWs);
    this._maybeAnnounceActivity(onActivity, roomId, "collab.awareness", payload.byteLength, senderWs);
  }

  removeClient(ws, roomId, broadcastFn) {
    const roomAw = this.awarenessByRoom.get(roomId);
    const entry = roomAw?.get(ws);
    if (roomAw) roomAw.delete(ws);
    if (entry?.userId && typeof broadcastFn === "function") {
      const leave = new TextEncoder().encode(JSON.stringify({ userId: entry.userId, left: true }));
      const frame = new Uint8Array(1 + leave.byteLength);
      frame[0] = 2;
      frame.set(leave, 1);
      broadcastFn(frame, ws);
    }
  }
}
