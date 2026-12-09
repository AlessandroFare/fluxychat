/**
 * Compatibility shim: the room session engine lives in
 * `@fluxy-chat/core/room-session`. This wrapper only injects the web
 * platform defaults — IndexedDB-backed offline outbox/event log — so
 * existing web behavior (offline sends survive reload) is unchanged.
 * Callers may still pass their own `offlineOutboxStore`/`offlineEventLog`
 * (or factories) to override.
 */
import {
  createFluxyRoomSession as createCoreFluxyRoomSession,
  startFluxyRoomSession as startCoreFluxyRoomSession,
  type StartFluxyRoomSessionOptions,
} from "@fluxy-chat/core/room-session";
import { createIndexedDbOutboxStore } from "./transport/indexed-db-outbox";
import { createOfflineEventLog } from "./offline-event-log";

export {
  type UseChatHistoryReplay,
  type UseChatReadOn,
} from "@fluxy-chat/core/room-session";
export type { StartFluxyRoomSessionOptions };

function withWebOfflineDefaults(
  options: StartFluxyRoomSessionOptions,
): StartFluxyRoomSessionOptions {
  return {
    ...options,
    createOfflineOutboxStore: options.createOfflineOutboxStore ?? createIndexedDbOutboxStore,
    createOfflineEventLog: options.createOfflineEventLog ?? createOfflineEventLog,
  };
}

export function startFluxyRoomSession(
  store: Parameters<typeof startCoreFluxyRoomSession>[0],
  options: StartFluxyRoomSessionOptions,
): () => void {
  return startCoreFluxyRoomSession(store, withWebOfflineDefaults(options));
}

/** Create store + start session (Vue/Solid/Node — no React). */
export function createFluxyRoomSession(options: StartFluxyRoomSessionOptions) {
  return createCoreFluxyRoomSession(withWebOfflineDefaults(options));
}
