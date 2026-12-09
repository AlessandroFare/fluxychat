/**
 * NW-114 — Persistent offline outbox for React Native (AsyncStorage-compatible).
 *
 * The queue and processor live in `@fluxy-chat/core/outbox`; this file keeps
 * the RN platform adapter (AsyncStorage store) and the historical RN names.
 */
import {
  createMemoryOutboxStore,
  createOfflineQueue,
  createOutboxProcessor,
  type FluxyOfflineQueue,
  type FluxySyncStatus,
  type OutboxEntry,
  type OutboxStore,
} from "@fluxy-chat/core/outbox";

export type RnOutboxEntry = OutboxEntry;
export type RnOutboxStore = OutboxStore;
export type RnSyncStatus = FluxySyncStatus;
export type RnOfflineQueue = FluxyOfflineQueue;

export interface RnKeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

const DEFAULT_STORAGE_KEY = "fluxy-chat:rn-outbox:v1";

export const createMemoryRnOutboxStore: () => RnOutboxStore = createMemoryOutboxStore;

export const createRnOutboxProcessor: typeof createOutboxProcessor = createOutboxProcessor;

/** The persistent outbox queue is shared with the web SDK. */
export const createRnOfflineQueue: typeof createOfflineQueue = createOfflineQueue;

/**
 * Persist outbox entries via AsyncStorage (or any getItem/setItem KV).
 */
export function createAsyncStorageOutboxStore(
  storage: RnKeyValueStorage,
  storageKey = DEFAULT_STORAGE_KEY,
): RnOutboxStore {
  async function readAll(): Promise<RnOutboxEntry[]> {
    const raw = await storage.getItem(storageKey);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as RnOutboxEntry[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async function writeAll(entries: RnOutboxEntry[]): Promise<void> {
    await storage.setItem(storageKey, JSON.stringify(entries));
  }

  return {
    async push(entry) {
      const all = await readAll();
      all.push(entry);
      await writeAll(all);
    },
    async peek(limit = 10) {
      const all = await readAll();
      return all.filter((e) => e.retryCount < e.maxRetries).slice(0, limit);
    },
    async remove(id) {
      const all = await readAll();
      await writeAll(all.filter((e) => e.id !== id));
    },
    async markFailed(id, error) {
      const all = await readAll();
      const e = all.find((row) => row.id === id);
      if (e) {
        e.retryCount += 1;
        e.lastError = error;
        await writeAll(all);
      }
    },
    async pendingCount() {
      const all = await readAll();
      return all.filter((e) => e.retryCount < e.maxRetries).length;
    },
    async clear() {
      if (storage.removeItem) await storage.removeItem(storageKey);
      else await storage.setItem(storageKey, "[]");
    },
  };
}
