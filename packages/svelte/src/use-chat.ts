import { readable, type Readable } from "svelte/store";
import {
  createFluxyRoomStore,
  startFluxyRoomSession,
  acquireFluxyRoomSession,
  sessionTokenFingerprint,
  type UseChatOptions,
  type FluxyRoomStoreState,
} from "@fluxy-chat/sdk";

/**
 * NW-111 — Svelte readable store mirroring React `useChat`.
 *
 * Actions are exposed twice: on the subscribed state (`$chat.sendMessage(…)`)
 * and as top-level delegates (`chat.sendMessage(…)`) using the exact core
 * signatures — including `setTyping` with wire-valid `FluxyPresenceIntent`
 * values (`composing | away | viewing_thread | idle`) and `loadMore()`
 * resolving to `Promise<boolean>`. The derived `pendingMessages` /
 * `failedMessages` filters and `roomReactions` are live getters over the
 * store, matching the React/RN hook results (binding parity, core plan §4).
 */
export type SvelteUseChatResult = Readable<FluxyRoomStoreState> & {
  sendMessage: FluxyRoomStoreState["sendMessage"];
  loadHistory: FluxyRoomStoreState["loadHistory"];
  loadMore: FluxyRoomStoreState["loadMore"];
  setTyping: FluxyRoomStoreState["setTyping"];
  editMessage: FluxyRoomStoreState["editMessage"];
  sendReaction: FluxyRoomStoreState["sendReaction"];
  sendRoomReaction: FluxyRoomStoreState["sendRoomReaction"];
  sendReadReceipt: FluxyRoomStoreState["sendReadReceipt"];
  deleteMessage: FluxyRoomStoreState["deleteMessage"];
  invokeAgent: FluxyRoomStoreState["invokeAgent"];
  stopAgentStream: FluxyRoomStoreState["stopAgentStream"];
  retryMessage: FluxyRoomStoreState["retryMessage"];
  roomReactions: FluxyRoomStoreState["roomReactions"];
  agentStatuses: FluxyRoomStoreState["agentStatuses"];
  pendingMessages: FluxyRoomStoreState["messages"];
  failedMessages: FluxyRoomStoreState["messages"];
};

export function useChat(options: UseChatOptions): SvelteUseChatResult {
  const store = createFluxyRoomStore();
  const effectiveHistoryLimit = options.replayLimit ?? options.historyLimit ?? 50;
  const effectiveReadOn = options.markReadLatest ? "mount" : (options.readOn ?? "manual");

  let releaseSession: (() => void) | null = null;
  const client = options.client;

  if (client) {
    const sessionKey = `${client.userId ?? "none"}:${options.roomId}:${sessionTokenFingerprint(client.token ?? null)}`;
    releaseSession = acquireFluxyRoomSession(sessionKey, () =>
      startFluxyRoomSession(store, {
        roomId: options.roomId,
        client,
        agentId: options.agentId,
        historyLimit: effectiveHistoryLimit,
        replay: options.replay ?? "connect",
        replayHistoryOnReconnect: options.replayHistoryOnReconnect ?? true,
        readOn: effectiveReadOn,
        presenceInfo: options.presenceInfo,
        wsCache: options.wsCache ?? "on",
        e2eKey: options.e2eKey,
        e2eAutoFetch: options.e2eAutoFetch,
        crdtMessageList: options.crdtMessageList ?? true,
        concurrency: options.concurrency ?? { strategy: "debounce", debounceMs: 300 },
        onAnyEvent: options.onAnyEvent,
        onServerEvent: options.onServerEvent,
      }),
    );
  }

  const stateStore = readable(store.getState(), (set) => {
    const unsub = store.subscribe(() => set(store.getState()));
    return () => {
      unsub();
      releaseSession?.();
    };
  });

  // Getter-backed keys are installed via defineProperties below.
  const result = Object.assign(stateStore, {
    sendMessage: (...args: Parameters<FluxyRoomStoreState["sendMessage"]>) =>
      store.getState().sendMessage(...args),
    loadHistory: () => store.getState().loadHistory(),
    loadMore: () => store.getState().loadMore(),
    setTyping: (...args: Parameters<FluxyRoomStoreState["setTyping"]>) =>
      store.getState().setTyping(...args),
    editMessage: (...args: Parameters<FluxyRoomStoreState["editMessage"]>) =>
      store.getState().editMessage(...args),
    sendReaction: (...args: Parameters<FluxyRoomStoreState["sendReaction"]>) =>
      store.getState().sendReaction(...args),
    sendRoomReaction: (...args: Parameters<FluxyRoomStoreState["sendRoomReaction"]>) =>
      store.getState().sendRoomReaction(...args),
    sendReadReceipt: (...args: Parameters<FluxyRoomStoreState["sendReadReceipt"]>) =>
      store.getState().sendReadReceipt(...args),
    deleteMessage: (...args: Parameters<FluxyRoomStoreState["deleteMessage"]>) =>
      store.getState().deleteMessage(...args),
    invokeAgent: (...args: Parameters<FluxyRoomStoreState["invokeAgent"]>) =>
      store.getState().invokeAgent(...args),
    stopAgentStream: (...args: Parameters<FluxyRoomStoreState["stopAgentStream"]>) =>
      store.getState().stopAgentStream(...args),
    retryMessage: (...args: Parameters<FluxyRoomStoreState["retryMessage"]>) =>
      store.getState().retryMessage(...args),
  }) as SvelteUseChatResult;

  // Live views over the current store state (not snapshots taken at creation).
  Object.defineProperties(result, {
    roomReactions: { enumerable: true, get: () => store.getState().roomReactions },
    agentStatuses: { enumerable: true, get: () => store.getState().agentStatuses },
    pendingMessages: {
      enumerable: true,
      get: () => store.getState().messages.filter((m) => m.deliveryStatus === "pending"),
    },
    failedMessages: {
      enumerable: true,
      get: () => store.getState().messages.filter((m) => m.deliveryStatus === "failed"),
    },
  });

  return result;
}

export type { UseChatOptions };
