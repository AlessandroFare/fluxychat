/** Outbox store + processor shared by the web and React Native SDKs. */

export interface OutboxEntry {
  id: string;
  roomId: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  retryCount: number;
  maxRetries: number;
  lastError?: string;
}

export interface OutboxStore {
  push(entry: OutboxEntry): Promise<void>;
  peek(limit?: number): Promise<OutboxEntry[]>;
  remove(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
  pendingCount(): Promise<number>;
  clear(): Promise<void>;
}

export interface OutboxOptions {
  store: OutboxStore;
  sender: (entry: OutboxEntry) => Promise<boolean>;
  batchSize?: number;
  retryDelayMs?: number;
  maxRetries?: number;
}

export function createMemoryOutboxStore(): OutboxStore {
  const entries: OutboxEntry[] = [];
  return {
    async push(entry) { entries.push(entry); },
    async peek(limit = 10) { return entries.filter((e) => e.retryCount < e.maxRetries).slice(0, limit); },
    async remove(id) { const idx = entries.findIndex((e) => e.id === id); if (idx >= 0) entries.splice(idx, 1); },
    async markFailed(id, error) { const e = entries.find((e) => e.id === id); if (e) { e.retryCount++; e.lastError = error; } },
    async pendingCount() { return entries.filter((e) => e.retryCount < e.maxRetries).length; },
    async clear() { entries.length = 0; },
  };
}

export function createOutboxProcessor(options: OutboxOptions) {
  const { store, sender, batchSize = 10, retryDelayMs = 2000, maxRetries = 5 } = options;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let processing = false;

  async function flush() {
    if (processing) return;
    processing = true;
    try {
      const batch = await store.peek(batchSize);
      for (const entry of batch) {
        try {
          const ok = await sender(entry);
          if (ok) {
            await store.remove(entry.id);
          } else {
            await store.markFailed(entry.id, "Send returned false");
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (entry.retryCount >= maxRetries) {
            await store.remove(entry.id);
          } else {
            await store.markFailed(entry.id, msg);
          }
        }
      }
    } finally {
      processing = false;
    }
    if (active) {
      const count = await store.pendingCount();
      if (count > 0) {
        timer = setTimeout(flush, retryDelayMs);
      }
    }
  }

  return {
    start() {
      if (active) return;
      active = true;
      flush();
    },
    stop() {
      active = false;
      if (timer) { clearTimeout(timer); timer = null; }
    },
    async flushNow() { await flush(); },
    isProcessing: () => processing,
  };
}

/** Sync status reported by the persistent outbox queue. */
export type FluxySyncStatus = "synced" | "syncing" | "offline" | "pending";

export interface FluxyOfflineQueue {
  enqueue(input: {
    roomId: string;
    payload: Record<string, unknown>;
    type?: string;
    id?: string;
  }): Promise<void>;
  flush(): Promise<void>;
  start(): void;
  stop(): void;
  pendingCount(): Promise<number>;
  getStatus(): FluxySyncStatus;
  setConnected(connected: boolean): void;
  onStatusChange(cb: (status: FluxySyncStatus, pending: number) => void): () => void;
}

function createEntryId(): string {
  return `rn_outbox_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * High-level persistent outbox: store + reconnect flush + status.
 * Web backs it with IndexedDB, React Native with AsyncStorage.
 */
export function createOfflineQueue(options: {
  store?: OutboxStore;
  send: (entry: OutboxEntry) => Promise<boolean>;
  maxRetries?: number;
  retryDelayMs?: number;
}): FluxyOfflineQueue {
  const store = options.store ?? createMemoryOutboxStore();
  const maxRetries = options.maxRetries ?? 5;
  const listeners = new Set<(status: FluxySyncStatus, pending: number) => void>();
  let connected = true;
  let status: FluxySyncStatus = "synced";
  let pending = 0;

  function emit() {
    for (const cb of listeners) cb(status, pending);
  }

  async function refresh() {
    pending = await store.pendingCount();
    if (!connected) status = pending > 0 ? "pending" : "offline";
    else if (pending > 0) status = "syncing";
    else status = "synced";
    emit();
  }

  const processor = createOutboxProcessor({
    store,
    sender: async (entry) => {
      const ok = await options.send(entry);
      await refresh();
      return ok;
    },
    maxRetries,
    retryDelayMs: options.retryDelayMs,
  });

  return {
    async enqueue(input) {
      await store.push({
        id: input.id ?? createEntryId(),
        roomId: input.roomId,
        type: input.type ?? "message",
        payload: input.payload,
        createdAt: new Date().toISOString(),
        retryCount: 0,
        maxRetries,
      });
      await refresh();
      if (connected) await processor.flushNow();
    },
    flush: () => processor.flushNow().then(() => refresh()),
    start: () => processor.start(),
    stop: () => processor.stop(),
    pendingCount: () => store.pendingCount(),
    getStatus: () => status,
    setConnected(isConnected) {
      connected = isConnected;
      if (isConnected) {
        processor.start();
        void processor.flushNow().then(() => refresh());
      } else {
        void refresh();
      }
    },
    onStatusChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
