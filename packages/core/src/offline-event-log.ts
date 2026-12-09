/**
 * NW-100 — offline WS event log for reconnect delta replay.
 *
 * Platform-agnostic core: the in-memory implementation lives here; the web
 * SDK (`@fluxy-chat/sdk/offline-event-log`) layers IndexedDB on top and the
 * factory is injected into `createOfflineSyncController` by the binding.
 */
import type { FluxyChatEvent } from "./client";

const MAX_EVENTS_PER_ROOM = 500;

export interface OfflineEventRecord {
  id: string;
  roomId: string;
  event: FluxyChatEvent;
  receivedAt: string;
}

export interface OfflineEventLog {
  append(roomId: string, event: FluxyChatEvent): Promise<void>;
  getSince(roomId: string, sinceIso: string): Promise<OfflineEventRecord[]>;
  clearRoom(roomId: string): Promise<void>;
}

/** In-memory event log (Node/tests/RN default when no platform store is wired). */
export function createMemoryEventLog(): OfflineEventLog {
  const records: OfflineEventRecord[] = [];
  return {
    async append(roomId, event) {
      records.push({
        id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        roomId,
        event,
        receivedAt: new Date().toISOString(),
      });
      const roomRecords = records.filter((r) => r.roomId === roomId);
      if (roomRecords.length > MAX_EVENTS_PER_ROOM) {
        const excess = roomRecords.length - MAX_EVENTS_PER_ROOM;
        for (let i = 0; i < excess; i++) {
          const idx = records.findIndex((r) => r.roomId === roomId);
          if (idx >= 0) records.splice(idx, 1);
        }
      }
    },
    async getSince(roomId, sinceIso) {
      return records
        .filter((r) => r.roomId === roomId && r.receivedAt > sinceIso)
        .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    },
    async clearRoom(roomId) {
      for (let i = records.length - 1; i >= 0; i--) {
        if (records[i].roomId === roomId) records.splice(i, 1);
      }
    },
  };
}

/** Default factory: memory-backed (bindings inject IndexedDB/AsyncStorage). */
export async function createOfflineEventLog(): Promise<OfflineEventLog> {
  return createMemoryEventLog();
}
