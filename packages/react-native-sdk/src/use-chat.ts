"use client";

import React from "react";
import { getSharedFluxyRoomStore } from "@fluxy-chat/core/room-store-registry";
import { startFluxyRoomSession } from "@fluxy-chat/core/room-session";
import { acquireFluxyRoomSession } from "@fluxy-chat/core/room-session-handle";
import { sessionTokenFingerprint } from "@fluxy-chat/core/session-token-refresh";
import { resolveRoomSessionScope } from "@fluxy-chat/core/session-scope";
import type { FluxyPlatform } from "@fluxy-chat/core/platform";
import type { OutboxStore } from "@fluxy-chat/core/outbox";
import type { FluxyChatClient, FluxyChatEvent } from "@fluxy-chat/core/client";
import type { ConcurrencyConfig } from "@fluxy-chat/core/concurrency";
import type { ServerEventHandler } from "@fluxy-chat/core/server-realtime";
import { describeConnectionError } from "./errors";
import { isDegradedConnectionStatus } from "./connection-state";
import { useFluxyRoomStoreState } from "./use-fluxy-room-store";
import { useFluxyChatOptional } from "./use-fluxy-chat";
import { createAsyncStorageOutboxStore, type RnOutboxStore } from "./offline-queue";

export type { UseChatHistoryReplay, UseChatReadOn } from "@fluxy-chat/core/room-session";
import type { UseChatHistoryReplay, UseChatReadOn } from "@fluxy-chat/core/room-session";

export interface UseChatOptions {
  roomId: string;
  /** Omit when wrapped in `FluxyRealtimeProvider`. */
  client?: FluxyChatClient;
  agentId?: string;
  /** Initial REST page size (default 50). */
  historyLimit?: number;
  /**
   * When to load message history (Portal-style replay).
   * - `connect` (default): REST fetch on mount + apply WS `history` events.
   * - `request`: skip auto-load; call `loadHistory()` when needed (heavy rooms).
   */
  replay?: UseChatHistoryReplay;
  /** Refetch REST history after WebSocket reconnect (default true). */
  replayHistoryOnReconnect?: boolean;
  /** Cap for WS replay snapshot (passed to room connection as historyLimit). */
  replayLimit?: number;
  /**
   * When to mark the latest message read automatically.
   * - `mount`: on connect and when new messages arrive.
   * - `visible`: only while the app is in the foreground (platform visibility).
   * - `manual` (default): call `sendReadReceipt` yourself.
   */
  readOn?: UseChatReadOn;
  /** @deprecated Use `readOn: "mount"` instead. */
  markReadLatest?: boolean;
  /** Presence profile on WS connect (`user_info`). */
  presenceInfo?: Record<string, unknown>;
  wsCache?: "on" | "off";
  e2eKey?: string;
  e2eAutoFetch?: boolean;
  /** Overlapping agent invoke strategy. Default debounce 300ms. */
  concurrency?: ConcurrencyConfig;
  /** Yjs message-list merge on history load (default on). */
  crdtMessageList?: boolean;
  /**
   * NW-114 — AsyncStorage-backed outbox for offline sends.
   * Session-level (message) outbox: queued sends flush on reconnect and
   * drive `syncStatus`/`pendingOutboxCount`.
   */
  persistentOutbox?: RnOutboxStore;
  /**
   * Session-level offline outbox store from the platform (e.g. an
   * AsyncStorage store from `createAsyncStorageOutboxStore`). Wins over
   * `persistentOutbox` and over a `platform.storage`-derived store.
   */
  offlineOutboxStore?: OutboxStore;
  /** Platform adapter (AppState visibility, KV storage). Defaults to browser globals when omitted. */
  platform?: FluxyPlatform;
  onAnyEvent?: (event: FluxyChatEvent) => void;
  /** Worker vertical/labs fan-out (`server_event` frames on room WS). */
  onServerEvent?: ServerEventHandler;
  /**
   * Isolate this hook from other `useChat` instances on the same room/user/token.
   * Under `FluxyRealtimeProvider`, the default is the provider `sessionScope` (`app`),
   * so two hooks on the same room share one session/socket.
   */
  sessionScope?: string;
  /** When false, skip the WebSocket until `client.room(roomId).attach()`. Default true. */
  autoConnect?: boolean;
}

export function useChat({
  roomId,
  client: clientProp,
  agentId,
  historyLimit = 50,
  replay = "connect",
  replayHistoryOnReconnect = true,
  replayLimit,
  readOn,
  markReadLatest = false,
  presenceInfo,
  wsCache = "on",
  e2eKey,
  e2eAutoFetch,
  concurrency = { strategy: "debounce", debounceMs: 300 },
  crdtMessageList = true,
  persistentOutbox,
  offlineOutboxStore,
  platform,
  onAnyEvent,
  onServerEvent,
  sessionScope,
  autoConnect = true,
}: UseChatOptions) {
  const effectiveHistoryLimit = replayLimit ?? historyLimit;
  const effectiveReadOn: UseChatReadOn = markReadLatest ? "mount" : (readOn ?? "manual");
  const realtime = useFluxyChatOptional();
  /** `undefined` falls back to the provider client; an explicit prop wins over the provider. */
  const client =
    clientProp === undefined ? (realtime?.client ?? null) : clientProp;
  const instanceId = React.useId();
  const scope = resolveRoomSessionScope(sessionScope, realtime?.sessionScope, instanceId);

  const sessionKey = React.useMemo(
    () =>
      `${scope}:${client?.userId ?? "none"}:${roomId}:${sessionTokenFingerprint(realtime?.token ?? client?.token ?? null)}`,
    [scope, client?.userId, client?.token, roomId, realtime?.token],
  );

  const store = React.useMemo(
    () => getSharedFluxyRoomStore(sessionKey),
    [sessionKey],
  );

  const onAnyEventRef = React.useRef(onAnyEvent);
  onAnyEventRef.current = onAnyEvent;
  const onServerEventRef = React.useRef(onServerEvent);
  onServerEventRef.current = onServerEvent;
  const refreshSessionRef = React.useRef(realtime?.refreshSession);
  refreshSessionRef.current = realtime?.refreshSession;
  const presenceInfoRef = React.useRef(presenceInfo);
  presenceInfoRef.current = presenceInfo;
  const concurrencyRef = React.useRef(concurrency);
  concurrencyRef.current = concurrency;
  const platformRef = React.useRef(platform);
  platformRef.current = platform;

  React.useEffect(() => {
    let released = false;
    // Offline store resolution: explicit > RN persistentOutbox > platform KV (AsyncStorage).
    const sessionOfflineStore =
      offlineOutboxStore ??
      persistentOutbox ??
      (platformRef.current?.storage
        ? createAsyncStorageOutboxStore(platformRef.current.storage)
        : undefined);
    const release = acquireFluxyRoomSession(sessionKey, () =>
      startFluxyRoomSession(store, {
        roomId,
        client,
        agentId,
        historyLimit: effectiveHistoryLimit,
        replay,
        replayHistoryOnReconnect,
        readOn: effectiveReadOn,
        presenceInfo: presenceInfoRef.current,
        wsCache,
        e2eKey,
        e2eAutoFetch,
        crdtMessageList,
        concurrency: concurrencyRef.current,
        platform: platformRef.current,
        offlineOutboxStore: sessionOfflineStore,
        onAnyEvent: (event) => onAnyEventRef.current?.(event),
        onServerEvent: (ev) => onServerEventRef.current?.(ev),
        onRefreshSession: (...args) => refreshSessionRef.current?.(...args),
        autoConnect,
      }),
    );
    return () => {
      if (released) return;
      released = true;
      release();
    };
  }, [
    sessionKey,
    store,
    roomId,
    client,
    agentId,
    effectiveHistoryLimit,
    replay,
    replayHistoryOnReconnect,
    effectiveReadOn,
    wsCache,
    e2eKey,
    e2eAutoFetch,
    crdtMessageList,
    autoConnect,
    offlineOutboxStore,
    persistentOutbox,
  ]);

  const state = useFluxyRoomStoreState(store);
  const connectionErrorInfo = React.useMemo(
    () => describeConnectionError(state.connectionError),
    [state.connectionError],
  );

  const pendingMessages = React.useMemo(
    () => state.messages.filter((m) => m.deliveryStatus === "pending"),
    [state.messages],
  );
  const failedMessages = React.useMemo(
    () => state.messages.filter((m) => m.deliveryStatus === "failed"),
    [state.messages],
  );

  return {
    messages: state.messages,
    hasMore: state.hasMore,
    isLoadingMore: state.isLoadingMore,
    historyLoaded: state.historyLoaded,
    loadHistory: state.loadHistory,
    loadMore: state.loadMore,
    loadLive: state.loadLive,
    live: state.liveSnapshot,
    online: state.online,
    typingUsers: state.typingUsers,
    typingByThread: state.typingByThread,
    typingIntents: state.typingIntents,
    seenBy: state.seenBy,
    onlineUsers: state.onlineUsers,
    connected: state.connected,
    connectionStatus: state.connectionStatus,
    connectionState: state.connectionState,
    reconnectAttempt: state.reconnectAttempt,
    connectionError: state.connectionError,
    connectionErrorInfo,
    connectionBlocked: connectionErrorInfo?.isTerminal ?? false,
    connectionDegraded: isDegradedConnectionStatus(state.connectionState.status),
    pendingMessages,
    failedMessages,
    retryMessage: state.retryMessage,
    agentTyping: state.agentTyping,
    agentStatuses: state.agentStatuses,
    typingAgentId: state.wsTypingAgentId ?? state.invokeTypingAgentId,
    reactions: state.reactions,
    roomReactions: state.roomReactions,
    lastDiscontinuity: state.lastDiscontinuity,
    sendMessage: state.sendMessage,
    setTyping: state.setTyping,
    editMessage: state.editMessage,
    sendReaction: state.sendReaction,
    sendRoomReaction: state.sendRoomReaction,
    sendReadReceipt: state.sendReadReceipt,
    deleteMessage: state.deleteMessage,
    branchRoomFromMessage: state.branchRoomFromMessage,
    invokeAgent: state.invokeAgent,
    stopAgentStream: state.stopAgentStream,
    toolThreadEvents: state.toolThreadEvents,
    clearToolThread: state.clearToolThread,
    debateSteps: state.debateSteps,
    debateSessionId: state.debateSessionId,
    clearDebateThread: state.clearDebateThread,
    voiceStage: state.voiceStage,
    joinVoiceStage: state.joinVoiceStage,
    leaveVoiceStage: state.leaveVoiceStage,
    setVoiceStageMuted: state.setVoiceStageMuted,
    requestVoiceStageSpeak: state.requestVoiceStageSpeak,
    promoteVoiceStageListener: state.promoteVoiceStageListener,
    sendVoiceStageVad: state.sendVoiceStageVad,
    sendClientEvent: state.sendClientEvent,
    sendCursor: state.sendCursor,
    sendPresencePatch: state.sendPresencePatch,
    setDerivedState: state.setDerivedState,
    upsertMessage: state.upsertMessage,
    derivedState: state.derivedState,
    derivedSeq: state.derivedSeq,
    presenceKind: state.presenceKind,
    presenceCount: state.presenceCount,
    liveCursors: state.liveCursors,
    livePresence: state.livePresence,
    lastClientEvent: state.lastClientEvent,
    presenceMembers: state.presenceMembers,
    subscriptionCount: state.subscriptionCount,
    socketId: state.socketId,
    lastAgentRun: state.lastAgentRun,
    syncStatus: state.syncStatus,
    pendingOutboxCount: state.pendingOutboxCount,
    /** Vanilla store for non-React consumers. */
    store,
  };
}

export type UseChatResult = ReturnType<typeof useChat>;
