import { shallowRef, computed, onMounted, onUnmounted } from "vue";
import {
  createFluxyRoomStore,
  startFluxyRoomSession,
  acquireFluxyRoomSession,
  sessionTokenFingerprint,
  describeConnectionError,
  type UseChatOptions,
  type FluxyRoomStoreState,
} from "@fluxy-chat/sdk";

/**
 * NW-111 — Vue 3 composable mirroring React `useChat`.
 *
 * Exposes the same top-level parity surface as React/Svelte/RN (core plan §4
 * rows 1-8): full core action signatures (`setTyping` intents are the
 * wire-valid `composing | away | viewing_thread | idle`, `loadMore()` resolves
 * to `Promise<boolean>`), plus derived `pendingMessages` / `failedMessages`
 * and stored `roomReactions`.
 */
export function useChat(options: UseChatOptions) {
  const store = createFluxyRoomStore();
  const snapshot = shallowRef(store.getState());

  let unsubscribe: (() => void) | null = null;
  let releaseSession: (() => void) | null = null;

  const effectiveHistoryLimit = options.replayLimit ?? options.historyLimit ?? 50;
  const effectiveReadOn = options.markReadLatest ? "mount" : (options.readOn ?? "manual");

  onMounted(() => {
    const client = options.client;
    if (!client) return;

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

    unsubscribe = store.subscribe(() => {
      snapshot.value = store.getState();
    });
  });

  onUnmounted(() => {
    unsubscribe?.();
    releaseSession?.();
    unsubscribe = null;
    releaseSession = null;
  });

  const connectionErrorInfo = computed(() =>
    describeConnectionError(snapshot.value.connectionError),
  );

  return {
    messages: computed(() => snapshot.value.messages),
    hasMore: computed(() => snapshot.value.hasMore),
    isLoadingMore: computed(() => snapshot.value.isLoadingMore),
    historyLoaded: computed(() => snapshot.value.historyLoaded),
    loadHistory: () => snapshot.value.loadHistory(),
    loadMore: () => snapshot.value.loadMore(),
    connected: computed(() => snapshot.value.connected),
    connectionStatus: computed(() => snapshot.value.connectionStatus),
    connectionError: computed(() => snapshot.value.connectionError),
    connectionErrorInfo,
    online: computed(() => snapshot.value.online),
    typingUsers: computed(() => snapshot.value.typingUsers),
    pendingMessages: computed(() =>
      snapshot.value.messages.filter((m) => m.deliveryStatus === "pending"),
    ),
    failedMessages: computed(() =>
      snapshot.value.messages.filter((m) => m.deliveryStatus === "failed"),
    ),
    roomReactions: computed(() => snapshot.value.roomReactions),
    agentStatuses: computed(() => snapshot.value.agentStatuses),
    sendMessage: (...args: Parameters<FluxyRoomStoreState["sendMessage"]>) =>
      snapshot.value.sendMessage(...args),
    setTyping: (...args: Parameters<FluxyRoomStoreState["setTyping"]>) =>
      snapshot.value.setTyping(...args),
    editMessage: (...args: Parameters<FluxyRoomStoreState["editMessage"]>) =>
      snapshot.value.editMessage(...args),
    sendReaction: (...args: Parameters<FluxyRoomStoreState["sendReaction"]>) =>
      snapshot.value.sendReaction(...args),
    sendRoomReaction: (...args: Parameters<FluxyRoomStoreState["sendRoomReaction"]>) =>
      snapshot.value.sendRoomReaction(...args),
    sendReadReceipt: (...args: Parameters<FluxyRoomStoreState["sendReadReceipt"]>) =>
      snapshot.value.sendReadReceipt(...args),
    deleteMessage: (...args: Parameters<FluxyRoomStoreState["deleteMessage"]>) =>
      snapshot.value.deleteMessage(...args),
    retryMessage: (...args: Parameters<FluxyRoomStoreState["retryMessage"]>) =>
      snapshot.value.retryMessage(...args),
    invokeAgent: (...args: Parameters<FluxyRoomStoreState["invokeAgent"]>) =>
      snapshot.value.invokeAgent(...args),
    stopAgentStream: (...args: Parameters<FluxyRoomStoreState["stopAgentStream"]>) =>
      snapshot.value.stopAgentStream(...args),
    store,
  };
}

export type { UseChatOptions };
