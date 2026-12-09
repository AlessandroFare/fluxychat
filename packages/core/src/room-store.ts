import { createStore, type StoreApi } from "zustand/vanilla";
import { buildFluxyConnectionState, type FluxyConnectionState, type FluxyConnectionStateStatus } from "./connection-state";
import type { FluxyChatTransport } from "./connection-state";
import type { FluxyRoomConnectionStatus as FluxyWsConnectionStatus } from "./room-connection";
import type { FluxySendMessageOptions } from "./message-template";
import type { FluxySyncStatus } from "./offline-sync";
import type {
  FluxyChatMessage,
  FluxyChatAttachment,
  FluxyChatAgentRun,
  FluxyRoomLive,
} from "./client";

/** WebSocket status plus Portal-style degraded / blocked and legacy SSE/polling aliases. */
export type FluxyUseChatConnectionStatus = FluxyConnectionStateStatus;

export interface FluxyToolThreadEvent {
  key: string;
  kind: "tool_call" | "tool_result" | "tool_error";
  runId: string;
  toolCallId: string;
  name: string;
  arguments?: string;
  resultPreview?: string | null;
  error?: string | null;
  parentRunId?: string | null;
  parentToolCallId?: string | null;
  nestDepth?: number;
}

export interface FluxyRoomStoreState {
  messages: FluxyChatMessage[];
  hasMore: boolean;
  isLoadingMore: boolean;
  historyLoaded: boolean;
  online: number;
  typingUsers: Record<string, boolean>;
  /** Stream thread-scoped typing, keyed by `parentId`. */
  typingByThread: Record<number, Record<string, boolean>>;
  typingIntents: Record<string, import("./message-template").FluxyPresenceIntent>;
  seenBy: Record<number, string[]>;
  onlineUsers: string[];
  presenceMembers: Array<{ userId: string; userInfo?: Record<string, unknown> }>;
  /** Recently departed members (spaces Leavers). Pruned by last-seen TTL. */
  presenceLeavers: Record<string, import("./presence-avatars").FluxyLeaver>;
  /** `detailed` roster vs `aggregate` count for large rooms. */
  presenceKind: "detailed" | "aggregate";
  presenceCount: number;
  /** Late-joiner JSON bag from connect (`derived` / `derived_set`). */
  derivedState: Record<string, unknown>;
  derivedSeq: number;
  /** Live peer cursors (ephemeral WS `cursor` frames). */
  liveCursors: Record<string, import("./live-cursors").LiveCursor>;
  /** Merged ephemeral presence per user (selections, cursor). */
  livePresence: Record<string, import("./presence-patch").FluxyPresence>;
  lastClientEvent: {
    eventName: string;
    data: unknown;
    userId: string;
    roomId?: string;
  } | null;
  /** REST snapshot from `GET /rooms/:id/live` (Portal-style getParticipants). */
  liveSnapshot: FluxyRoomLive | null;
  subscriptionCount: number;
  socketId: string | null;
  connected: boolean;
  connectionStatus: FluxyUseChatConnectionStatus;
  connectionState: FluxyConnectionState;
  reconnectAttempt: number;
  reconnectDelayMs: number;
  connectionError: Error | null;
  agentTyping: boolean;
  wsTypingAgentId: string | null;
  invokeTypingAgentId: string | null;
  reactions: Record<number, Record<string, number>>;
  /** Last room-level bursts (Ably ChatWindow footer). */
  roomReactions: Array<{ name: string; userId: string }>;
  lastDiscontinuity: Error | null;
  toolThreadEvents: FluxyToolThreadEvent[];
  lastAgentRun: FluxyChatAgentRun | null;
  debateSteps: import("./agent-debate").AgentDebateStep[];
  debateSessionId: string | null;
  voiceStage: import("./voice-stage").VoiceStageSnapshot | null;
  /** NW-100: offline-first sync status. */
  syncStatus: FluxySyncStatus;
  pendingOutboxCount: number;
  sendMessage: (
    content: string,
    replyTo?: number | null,
    attachments?: FluxyChatAttachment[],
    options?: FluxySendMessageOptions,
    existingClientMessageId?: string,
  ) => void;
  retryMessage: (clientMessageId: string) => void;
  loadHistory: () => Promise<void>;
  loadMore: () => Promise<boolean>;
  /** Refresh `liveSnapshot` from `GET /rooms/:id/live` (Portal-style). */
  loadLive: () => Promise<void>;
  setTyping: (
    isTyping: boolean,
    intent?: import("./message-template").FluxyPresenceIntent,
    partialText?: string,
    parentId?: number | null,
  ) => void;
  editMessage: (messageId: number, content: string) => void;
  sendReaction: (messageId: number, emoji: string, op?: "add" | "remove") => void;
  sendRoomReaction: (name: string) => void;
  sendReadReceipt: (messageId: number) => void;
  deleteMessage: (messageId: number) => void | Promise<void>;
  branchRoomFromMessage: (fromMessageId: number) => Promise<void>;
  invokeAgent: (
    content: string,
    options?: { agentId?: string; replyTo?: number | null },
  ) => Promise<unknown>;
  /** Stop the in-flight agent stream (keeps tokens already shown). */
  stopAgentStream: (targetUserId?: string) => void;
  clearToolThread: () => void;
  clearDebateThread: () => void;
  joinVoiceStage: (role: import("./voice-stage").VoiceStageRole, displayName?: string) => void;
  leaveVoiceStage: () => void;
  setVoiceStageMuted: (muted: boolean) => void;
  requestVoiceStageSpeak: () => void;
  promoteVoiceStageListener: (targetUserId: string) => void;
  sendVoiceStageVad: (score: number) => void;
  sendClientEvent: (eventName: string, data: unknown) => void;
  sendCursor: (input: import("./live-cursors").LiveCursorPublishInput) => void;
  sendPresencePatch: (patch: import("./presence-patch").FluxyPresence) => void;
  setDerivedState: (state: Record<string, unknown>) => void;
  upsertMessage: (message: FluxyChatMessage) => void;
}

/**
 * Parity surface every `useChat` binding (React, Vue, Svelte, React Native)
 * must expose at the top level — rows 1-8 of the shared-core plan §4.
 * Binding tests iterate this list, so dropping an action fails CI everywhere.
 * The advanced tier (voice stage, cursors, derived state, …) is excluded on
 * purpose: bindings may add it, parity only requires rows 1-8.
 */
export const FLUXY_USE_CHAT_PARITY_ACTIONS = [
  "sendMessage",
  "loadHistory",
  "loadMore",
  "setTyping",
  "editMessage",
  "sendReaction",
  "sendRoomReaction",
  "sendReadReceipt",
  "deleteMessage",
  "invokeAgent",
  "stopAgentStream",
  "retryMessage",
] as const;

export type FluxyUseChatParityAction = (typeof FLUXY_USE_CHAT_PARITY_ACTIONS)[number];

/**
 * State keys every binding's `useChat` result must also carry alongside the
 * actions. `pendingMessages`/`failedMessages` are derived by the hooks from
 * `messages[].deliveryStatus` (not stored); `roomReactions` is stored state.
 */
export const FLUXY_USE_CHAT_PARITY_STATE_KEYS = [
  "pendingMessages",
  "failedMessages",
  "roomReactions",
] as const;

export type FluxyRoomStore = StoreApi<FluxyRoomStoreState>;

function noop(): void {
  /* bound when session starts */
}

function notReady(): never {
  throw new Error("Fluxy room session is not started");
}

const inertRoomActions: Pick<
  FluxyRoomStoreState,
  | "sendMessage"
  | "retryMessage"
  | "loadHistory"
  | "loadMore"
  | "loadLive"
  | "setTyping"
  | "editMessage"
  | "sendReaction"
  | "sendRoomReaction"
  | "sendReadReceipt"
  | "deleteMessage"
  | "branchRoomFromMessage"
  | "invokeAgent"
  | "stopAgentStream"
  | "clearToolThread"
  | "clearDebateThread"
  | "joinVoiceStage"
  | "leaveVoiceStage"
  | "setVoiceStageMuted"
  | "requestVoiceStageSpeak"
  | "promoteVoiceStageListener"
  | "sendVoiceStageVad"
  | "sendClientEvent"
  | "sendCursor"
  | "sendPresencePatch"
  | "setDerivedState"
  | "upsertMessage"
> = Object.freeze({
  sendMessage: noop,
  retryMessage: noop,
  loadHistory: async () => {},
  loadMore: async () => false,
  loadLive: async () => {},
  setTyping: noop,
  editMessage: noop,
  sendReaction: noop,
  sendRoomReaction: noop,
  sendReadReceipt: noop,
  deleteMessage: noop,
  branchRoomFromMessage: async () => notReady(),
  invokeAgent: async () => notReady(),
  stopAgentStream: noop,
  clearToolThread: noop,
  clearDebateThread: noop,
  joinVoiceStage: noop,
  leaveVoiceStage: noop,
  setVoiceStageMuted: noop,
  requestVoiceStageSpeak: noop,
  promoteVoiceStageListener: noop,
  sendVoiceStageVad: noop,
  sendClientEvent: noop,
  sendCursor: noop,
  sendPresencePatch: noop,
  setDerivedState: noop,
  upsertMessage: noop,
});

/**
 * Frozen snapshot for SSR and pre-session render (Portal-style inert identity).
 * Referentially stable — safe as `useSyncExternalStore` server snapshot.
 */
export const INERT_FLUXY_ROOM_SNAPSHOT: FluxyRoomStoreState = Object.freeze({
  messages: [] as FluxyChatMessage[],
  hasMore: false,
  isLoadingMore: false,
  historyLoaded: false,
  online: 0,
  typingUsers: {} as Record<string, boolean>,
  typingByThread: {} as Record<number, Record<string, boolean>>,
  typingIntents: {} as Record<string, import("./message-template").FluxyPresenceIntent>,
  seenBy: {} as Record<number, string[]>,
  onlineUsers: [] as string[],
  presenceMembers: [] as Array<{ userId: string; userInfo?: Record<string, unknown> }>,
  presenceLeavers: {} as Record<string, import("./presence-avatars").FluxyLeaver>,
  presenceKind: "detailed" as const,
  presenceCount: 0,
  derivedState: {} as Record<string, unknown>,
  derivedSeq: 0,
  liveCursors: {} as Record<string, import("./live-cursors").LiveCursor>,
  livePresence: {} as Record<string, import("./presence-patch").FluxyPresence>,
  lastClientEvent: null,
  liveSnapshot: null,
  subscriptionCount: 0,
  socketId: null,
  connected: false,
  connectionStatus: "idle" as FluxyUseChatConnectionStatus,
  connectionState: buildFluxyConnectionState({ status: "idle", transport: "none" }),
  reconnectAttempt: 0,
  reconnectDelayMs: 0,
  connectionError: null,
  agentTyping: false,
  wsTypingAgentId: null,
  invokeTypingAgentId: null,
  reactions: {} as Record<number, Record<string, number>>,
  roomReactions: [] as Array<{ name: string; userId: string }>,
  lastDiscontinuity: null,
  toolThreadEvents: [] as FluxyToolThreadEvent[],
  lastAgentRun: null,
  debateSteps: [],
  debateSessionId: null,
  voiceStage: null,
  syncStatus: "synced" as FluxySyncStatus,
  pendingOutboxCount: 0,
  ...inertRoomActions,
});

export function createFluxyRoomStore(): FluxyRoomStore {
  return createStore<FluxyRoomStoreState>()(() => ({
    messages: [],
    hasMore: false,
    isLoadingMore: false,
    historyLoaded: false,
    online: 0,
    typingUsers: {},
    typingByThread: {},
    typingIntents: {},
    seenBy: {},
    onlineUsers: [],
    presenceMembers: [],
    presenceLeavers: {},
    presenceKind: "detailed",
    presenceCount: 0,
    derivedState: {},
    derivedSeq: 0,
    liveCursors: {},
    livePresence: {},
    lastClientEvent: null,
    liveSnapshot: null,
    subscriptionCount: 0,
    socketId: null,
    connected: false,
    connectionStatus: "connecting",
    connectionState: buildFluxyConnectionState({ status: "connecting" }),
    reconnectAttempt: 0,
    reconnectDelayMs: 0,
    connectionError: null,
    agentTyping: false,
    wsTypingAgentId: null,
    invokeTypingAgentId: null,
    reactions: {},
    roomReactions: [],
    lastDiscontinuity: null,
    toolThreadEvents: [],
    lastAgentRun: null,
    debateSteps: [],
    debateSessionId: null,
    voiceStage: null,
    syncStatus: "synced",
    pendingOutboxCount: 0,
    ...inertRoomActions,
  }));
}

export function syncRoomConnectionState(
  patch: Partial<
    Pick<
      FluxyRoomStoreState,
      | "connectionStatus"
      | "connectionError"
      | "reconnectAttempt"
      | "reconnectDelayMs"
      | "connected"
    >
  > & { fallbackTransport?: FluxyChatTransport; canPublishViaHttp?: boolean },
  current: Pick<
    FluxyRoomStoreState,
    | "connectionStatus"
    | "connectionError"
    | "reconnectAttempt"
    | "reconnectDelayMs"
    | "connected"
  >,
): Pick<
  FluxyRoomStoreState,
  | "connectionStatus"
  | "connectionError"
  | "reconnectAttempt"
  | "reconnectDelayMs"
  | "connected"
  | "connectionState"
> {
  const connectionStatus = patch.connectionStatus ?? current.connectionStatus;
  const connectionError =
    patch.connectionError !== undefined ? patch.connectionError : current.connectionError;
  const reconnectAttempt = patch.reconnectAttempt ?? current.reconnectAttempt;
  const reconnectDelayMs = patch.reconnectDelayMs ?? current.reconnectDelayMs;
  const connected = patch.connected ?? current.connected;
  const { fallbackTransport, canPublishViaHttp } = patch;

  return {
    connectionStatus,
    connectionError,
    reconnectAttempt,
    reconnectDelayMs,
    connected,
    connectionState: buildFluxyConnectionState({
      status: connectionStatus,
      lastError: connectionError,
      retryAttempt: reconnectAttempt,
      reconnectDelayMs:
        connectionStatus === "reconnecting" ? reconnectDelayMs : null,
      transport: fallbackTransport,
      canPublishViaHttp: canPublishViaHttp ?? false,
    }),
  };
}
