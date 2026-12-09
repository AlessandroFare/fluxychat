/**
 * Compatibility shim: the offline-sync controller lives in
 * `@fluxy-chat/core/offline-sync`. This wrapper keeps the web defaults —
 * IndexedDB outbox store and event log — when the caller does not supply
 * its own store/log. React Native injects AsyncStorage-backed stores via
 * the core options instead.
 */
import {
  createOfflineSyncController as createCoreOfflineSyncController,
  type CreateOfflineSyncOptions,
} from "@fluxy-chat/core/offline-sync";
import { createIndexedDbOutboxStore } from "./transport/indexed-db-outbox";
import { createOfflineEventLog } from "./offline-event-log";

export {
  createMessageOutbox,
  type CreateOfflineSyncOptions,
  type FluxySyncStatus,
  type MessageOutbox,
  type MessageOutboxOptions,
  type MessageOutboxSendOptions,
  type OfflineSyncController,
  type ReconnectSource,
} from "@fluxy-chat/core/offline-sync";

export async function createOfflineSyncController(options: CreateOfflineSyncOptions) {
  return createCoreOfflineSyncController({
    ...options,
    createStore: options.createStore ?? createIndexedDbOutboxStore,
    createEventLog: options.createEventLog ?? createOfflineEventLog,
  });
}
