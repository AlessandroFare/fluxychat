/**
 * NW-100 — client sync status for the offline-first room session.
 *
 * The outbox store and event log are injected by the platform binding
 * (IndexedDB on web via `@fluxy-chat/sdk`, AsyncStorage on React Native via
 * `persistentOutbox`/`platform.storage`). Without one, in-memory stores are
 * used — nothing here touches DOM/IndexedDB globals.
 */
import {
  createMemoryOutboxStore,
  createOutboxProcessor,
  type OutboxEntry,
  type OutboxStore,
} from "./outbox";
import { createMemoryEventLog, type OfflineEventLog } from "./offline-event-log";
import type { FluxyChatEvent } from "./client";

export type { FluxySyncStatus } from "./outbox";
import type { FluxySyncStatus } from "./outbox";

export interface ReconnectSource {
  on(event: "open", handler: () => void): void;
  off?(event: "open", handler: () => void): void;
}

export interface MessageOutboxSendOptions {
  roomId: string;
  type?: string;
  payload: Record<string, unknown>;
  id?: string;
}

export interface MessageOutboxOptions {
  store?: OutboxStore;
  send: (entry: OutboxEntry) => Promise<boolean>;
  batchSize?: number;
  retryDelayMs?: number;
  maxRetries?: number;
  autoStart?: boolean;
}

export interface MessageOutbox {
  enqueue(options: MessageOutboxSendOptions): Promise<void>;
  flush(): Promise<void>;
  start(): void;
  stop(): void;
  pendingCount(): Promise<number>;
  bindReconnect(connection: ReconnectSource): () => void;
}

function createEntryId(): string {
  return `outbox_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createMessageOutbox(options: MessageOutboxOptions): MessageOutbox {
  const store = options.store ?? createMemoryOutboxStore();
  const maxRetries = options.maxRetries ?? 5;
  const processor = createOutboxProcessor({
    store,
    sender: options.send,
    batchSize: options.batchSize,
    retryDelayMs: options.retryDelayMs,
    maxRetries,
  });

  if (options.autoStart !== false) {
    processor.start();
  }

  return {
    async enqueue(msg) {
      await store.push({
        id: msg.id ?? createEntryId(),
        roomId: msg.roomId,
        type: msg.type ?? "message",
        payload: msg.payload,
        createdAt: new Date().toISOString(),
        retryCount: 0,
        maxRetries,
      });
      if (options.autoStart !== false) {
        await processor.flushNow();
      }
    },
    flush: () => processor.flushNow(),
    start: () => processor.start(),
    stop: () => processor.stop(),
    pendingCount: () => store.pendingCount(),
    bindReconnect(connection) {
      const onOpen = () => {
        processor.start();
        void processor.flushNow();
      };
      connection.on("open", onOpen);
      return () => connection.off?.("open", onOpen);
    },
  };
}

export interface OfflineSyncController {
  status: FluxySyncStatus;
  pendingCount: number;
  outbox: MessageOutbox;
  eventLog: OfflineEventLog;
  onStatusChange: (cb: (status: FluxySyncStatus, pending: number) => void) => () => void;
  recordEvent: (roomId: string, event: FluxyChatEvent) => Promise<void>;
  setConnected: (connected: boolean) => void;
  flush: () => Promise<void>;
}

export interface CreateOfflineSyncOptions {
  /** Platform outbox store (IndexedDB web / AsyncStorage RN). Memory when omitted. */
  store?: OutboxStore;
  /** Factory used when `store` is omitted (web wrapper injects IndexedDB here). */
  createStore?: () => Promise<OutboxStore>;
  /** Platform event log. Memory when omitted. */
  eventLog?: OfflineEventLog;
  /** Factory used when `eventLog` is omitted (web wrapper injects IndexedDB here). */
  createEventLog?: () => Promise<OfflineEventLog>;
  send: (entry: {
    roomId: string;
    type: string;
    payload: Record<string, unknown>;
    id: string;
  }) => Promise<boolean>;
}

export async function createOfflineSyncController(
  options: CreateOfflineSyncOptions,
): Promise<OfflineSyncController> {
  const store =
    options.store ??
    (options.createStore ? await options.createStore() : createMemoryOutboxStore());
  const eventLog =
    options.eventLog ??
    (options.createEventLog ? await options.createEventLog() : createMemoryEventLog());
  const listeners = new Set<(status: FluxySyncStatus, pending: number) => void>();
  let connected = true;
  let status: FluxySyncStatus = "synced";
  let pendingCount = 0;

  function emit() {
    for (const cb of listeners) cb(status, pendingCount);
  }

  async function refreshPending() {
    pendingCount = await store.pendingCount();
    if (!connected) {
      status = pendingCount > 0 ? "pending" : "offline";
    } else if (pendingCount > 0) {
      status = "syncing";
    } else {
      status = "synced";
    }
    emit();
  }

  const baseOutbox = createMessageOutbox({
    store,
    send: async (entry) => {
      const ok = await options.send({
        roomId: entry.roomId,
        type: entry.type,
        payload: entry.payload,
        id: entry.id,
      });
      await refreshPending();
      return ok;
    },
    autoStart: false,
  });

  const outbox: MessageOutbox = {
    ...baseOutbox,
    async enqueue(msg) {
      await baseOutbox.enqueue(msg);
      await refreshPending();
    },
  };

  return {
    get status() {
      return status;
    },
    get pendingCount() {
      return pendingCount;
    },
    outbox,
    eventLog,
    onStatusChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async recordEvent(roomId, event) {
      await eventLog.append(roomId, event);
    },
    setConnected(isConnected) {
      connected = isConnected;
      if (isConnected) {
        outbox.start();
        void outbox.flush().then(() => refreshPending());
      } else {
        void refreshPending();
      }
    },
    async flush() {
      status = "syncing";
      emit();
      await outbox.flush();
      await refreshPending();
    },
  };
}
