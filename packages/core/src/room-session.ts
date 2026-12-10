import { FluxyAuthError, FluxySendError } from "./errors";
import { isFluxyChatError } from "./structured-errors";
import { warnIfPointerOnClientEvent } from "./client-event-guard";
import { mergeDebateSteps, type AgentDebateStep } from "./agent-debate";
import {
  createFluxyRoomStore,
  mergeAgentStatusesSnapshot,
  reduceAgentStatuses,
  syncRoomConnectionState,
  type FluxyAgentStatusEvent,
  type FluxyRoomStore,
  type FluxyToolThreadEvent,
} from "./room-store";
import {
  applyCrdtSnapshotUpdate,
  getRoomMessageCrdtDoc,
  mergeRestHistoryWithYjsDoc,
  subscribeMessageCrdtMultiTabSync,
  trackInboundMessageInCrdtDoc,
  tombstoneMessageInDoc,
  upsertMessageInDoc,
} from "./message-crdt-yjs";
import type { FluxyDeliverableMessage } from "./message-delivery";
import {
  applyServerMessageAck,
  createClientMessageId,
  createOptimisticMessage,
  markMessageDeliveryFailed,
  mergeHistoryWithPendingDelivery,
  tryMatchPendingByInbound,
} from "./message-delivery";
import {
  mergeMessagesChronological,
  sortMessagesChronological,
} from "./message-history";
import { forgetLeaver, pruneLeavers, rememberLeaver } from "./presence-avatars";
import { applyStreamTailToLocal } from "./stream-offset";
import {
  createStreamingEditBatcher,
  mergeStreamingEditIntoMessages,
} from "./streaming-edit-batcher";
import type {
  FluxyChatAgentRun,
  FluxyChatAttachment,
  FluxyChatClient,
  FluxyChatEvent,
  FluxyChatMessage,
  FluxyChatRoomConnection,
} from "./client";
import type { FluxySendMessageOptions, FluxyPresenceIntent } from "./message-template";
import type { ConcurrencyConfig } from "./concurrency";
import { createConcurrencyStrategy } from "./concurrency";
import { resolvePlatform, type FluxyPlatform } from "./platform";
import type { OutboxStore } from "./outbox";
import type { OfflineEventLog } from "./offline-event-log";
import type { ServerEventHandler } from "./server-realtime";
import {
  decryptRoomContent,
  encryptRoomContent,
  isRoomContentEnvelope,
} from "./room-e2e";
import {
  buildConfidentialMessagePayload,
  parseConfidentialMessagePayload,
  type ConfidentialAttachmentRef,
  type ConfidentialRoomClient,
} from "./confidential-room";

/** Shown instead of plaintext when a confidential message cannot be verified. */
const CONFIDENTIAL_UNREADABLE_CONTENT = "[Encrypted message could not be verified]";

/** Display attachment for one ref inside a sealed confidential payload. */
function confidentialAttachmentFromRef(ref: ConfidentialAttachmentRef): FluxyChatAttachment {
  const mime = ref.mime.toLowerCase();
  return {
    kind: mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : "file",
    url: ref.fileId,
    name: ref.name,
    sizeBytes: ref.size,
    contentType: ref.mime,
    confidential: { keyWrap: ref.keyWrap },
  };
}
import { scheduleSessionTokenRefresh } from "./session-token-refresh";
import { createOfflineSyncController, type OfflineSyncController } from "./offline-sync";
import {
  createCursorBatcher,
  createCursorDispenser,
  cursorLayerKey,
  shouldSendCursor,
  type LiveCursorPublishInput,
} from "./live-cursors";
import { buildPresencePatchOutbound, parsePresencePatchEvent } from "./presence-patch";

/** When to load message history (hooks map this to their `replay` option). */
export type UseChatHistoryReplay = "connect" | "request";

/** When to auto-send read receipts for the latest visible message. */
export type UseChatReadOn = "mount" | "visible" | "manual";

export interface StartFluxyRoomSessionOptions {
  roomId: string;
  client: FluxyChatClient | null;
  agentId?: string;
  historyLimit?: number;
  replay?: UseChatHistoryReplay;
  replayHistoryOnReconnect?: boolean;
  /** Auto read-receipt policy (Portal-style). Default `manual`. */
  readOn?: UseChatReadOn;
  /** @deprecated use readOn */
  markReadLatest?: boolean;
  presenceInfo?: Record<string, unknown>;
  /** Pusher-style cache channel: `cache=1` on WS connect. Default `on`. */
  wsCache?: "on" | "off";
  /** Overlapping bot/agent invoke strategy (Portal B-4). */
  concurrency?: ConcurrencyConfig;
  /** Optional E2E encryption for message bodies (requires room `e2eEnabled`). */
  e2eKey?: string;
  /** When true, fetch GET /rooms/:id/e2e-key on session start if e2eKey is unset. */
  e2eAutoFetch?: boolean;
  /**
   * Confidential E2EE client bound to this room. When passed, sends are
   * sealed and arrivals opened fail-closed (non-envelope or unverifiable
   * content renders as an error placeholder, never plaintext). A room-info
   * response that positively reports a non-confidential mode disables it.
   */
  confidential?: ConfidentialRoomClient;
  /** When true, fetch GET /rooms/:id/messages/crdt-snapshot and merge Yjs message-list on history load. */
  crdtMessageList?: boolean;
  /** NW-100: queue sends in IndexedDB outbox when offline; flush on reconnect. Default true. */
  offlineFirst?: boolean;
  /** When false, open the socket only after `client.room(id).attach()`. Default true. */
  autoConnect?: boolean;
  /** Platform port (visibility, storage, codecs); defaults to browser globals. RN passes its AppState adapter. */
  platform?: FluxyPlatform;
  /** Session-level offline outbox store from the platform (IndexedDB web / AsyncStorage RN). */
  offlineOutboxStore?: OutboxStore;
  /** Factory for the session outbox when `offlineOutboxStore` is omitted (web injects IndexedDB). */
  createOfflineOutboxStore?: () => Promise<OutboxStore>;
  /** Session-level offline event log from the platform. */
  offlineEventLog?: OfflineEventLog;
  /** Factory for the session event log when `offlineEventLog` is omitted (web injects IndexedDB). */
  createOfflineEventLog?: () => Promise<OfflineEventLog>;
  /**
   * Frame-level persistent outbox forwarded to the room connection (RN NW-114).
   * Do not point this and `offlineOutboxStore` at the same store instance.
   */
  persistentOutbox?: OutboxStore;
  onAnyEvent?: (event: FluxyChatEvent) => void;
  /** Worker vertical/labs fan-out (`server_event` frames). */
  onServerEvent?: ServerEventHandler;
  onRefreshSession?: () => void;
}

export function startFluxyRoomSession(
  store: FluxyRoomStore,
  options: StartFluxyRoomSessionOptions,
): () => void {
  const {
    roomId,
    client,
    agentId,
    historyLimit = 50,
    replay = "connect",
    replayHistoryOnReconnect = true,
    readOn: readOnOption,
    markReadLatest = false,
    presenceInfo,
    wsCache: wsCacheOption,
    e2eKey: e2eKeyOption,
    e2eAutoFetch = false,
    confidential: confidentialOption,
    concurrency,
    crdtMessageList = true,
    offlineFirst = true,
    autoConnect = true,
    onAnyEvent,
    onServerEvent,
    onRefreshSession,
    platform,
    offlineOutboxStore,
    createOfflineOutboxStore,
    offlineEventLog,
    createOfflineEventLog,
    persistentOutbox,
  } = options;

  const resolvedPlatform = resolvePlatform(platform);

  const wsCache = wsCacheOption ?? "on";

  const readOn = readOnOption ?? (markReadLatest ? "mount" : "manual");

  const { setState, getState } = store;
  const historyOnConnect = replay === "connect";

  let active = true;
  const trimmedRoomId = roomId.trim();
  let e2eKeyRef = e2eKeyOption?.trim() || null;

  // Track pending optimistic reactions to avoid double-counting WS echoes
  const pendingReactions = new Set<string>();
  const MAX_WS_RECONNECT_ATTEMPTS = 6;
  const POLL_INTERVAL_MS = 4000;

  let connectionRef: FluxyChatRoomConnection | null = null;
  let offlineSyncRef: OfflineSyncController | null = null;
  let offlineSyncCleanup: (() => void) | null = null;
  let sseRef: EventSource | null = null;
  let pollTimerRef: ReturnType<typeof setInterval> | null = null;

  const mergeHistoryWithYjs = async (
    history: FluxyDeliverableMessage[],
  ): Promise<FluxyDeliverableMessage[]> => {
    if (!crdtMessageList || !client) return history;
    try {
      const snapshot = await client.fetchMessageCrdtSnapshot(trimmedRoomId);
      if (!snapshot?.update) return history;
      const doc = getRoomMessageCrdtDoc(trimmedRoomId);
      applyCrdtSnapshotUpdate(doc, snapshot.update);
      return mergeRestHistoryWithYjsDoc(history, doc);
    } catch {
      return history;
    }
  };

  const patchConnection = (
    patch: Parameters<typeof syncRoomConnectionState>[0],
  ) => {
    const current = getState();
    setState(syncRoomConnectionState(patch, current));
  };

  function httpPublishAvailable(): boolean {
    return Boolean(client?.isAuthenticated());
  }

  const confidentialRef = confidentialOption ?? null;
  let confidentialDisabled = false;
  let confidentialInitError: unknown = null;
  let confidentialReady: Promise<void> | null = null;

  const confidentialActive = (): boolean => Boolean(confidentialRef && !confidentialDisabled);

  if (confidentialRef) {
    confidentialReady = (async () => {
      try {
        await confidentialRef.registerDevice();
        await confidentialRef.joinExisting();
      } catch (error) {
        confidentialInitError = error;
        patchConnection({
          connectionError: error instanceof Error ? error : new Error(String(error)),
        });
      }
    })();
    // A positive non-confidential room mode turns the branch off; unknown
    // (endpoint absent or no mode field) keeps the explicitly passed client.
    if (client?.getRoomInfo && client.isAuthenticated()) {
      void client
        .getRoomInfo(trimmedRoomId)
        .then((info) => {
          if (info?.encryptionMode && info.encryptionMode !== "confidential") {
            confidentialDisabled = true;
          }
        })
        .catch(() => {});
    }
  }

  async function decryptConfidentialForDisplay(content: string): Promise<string> {
    if (!confidentialRef) return content;
    try {
      return await confidentialRef.open(content);
    } catch {
      return CONFIDENTIAL_UNREADABLE_CONTENT;
    }
  }

  async function maybeDecryptContent(content: string): Promise<string> {
    if (confidentialActive()) return decryptConfidentialForDisplay(content);
    if (!e2eKeyRef || !isRoomContentEnvelope(content)) return content;
    try {
      return await decryptRoomContent(content, e2eKeyRef);
    } catch {
      return content;
    }
  }

  async function decryptMessagesForDisplay<
    T extends { content?: string; attachments?: FluxyChatAttachment[] },
  >(list: T[]): Promise<T[]> {
    if (!confidentialActive() && !e2eKeyRef) return list;
    return Promise.all(
      list.map(async (m) => {
        const plaintext = await maybeDecryptContent(m.content ?? "");
        if (!confidentialActive()) return { ...m, content: plaintext };
        const payload = parseConfidentialMessagePayload(plaintext);
        if (!payload) return { ...m, content: plaintext };
        return {
          ...m,
          content: payload.text,
          attachments: payload.attachments.map(confidentialAttachmentFromRef),
        };
      }),
    );
  }

  async function maybeEncryptContent(content: string, clientMessageId?: string): Promise<string> {
    if (confidentialActive() && confidentialRef) {
      if (confidentialReady) await confidentialReady;
      if (confidentialInitError) {
        // One fresh join attempt per send: a member may have rotated since.
        try {
          await confidentialRef.joinExisting();
          confidentialInitError = null;
        } catch {
          throw confidentialInitError;
        }
      }
      return confidentialRef.sealContent(content, clientMessageId ?? createClientMessageId());
    }
    if (!e2eKeyRef) return content;
    return encryptRoomContent(content, e2eKeyRef);
  }

  // Mandatory rotation on member removal: when another member is removed
  // from a confidential room (DB removal, announced as member_removed) and
  // this device holds the current epoch secret, rotate once. The presence
  // member_left frame (disconnect / presence_leave) never rotates. A
  // rotation already in flight (or one already attempted from the epoch we
  // still hold) is not relaunched; a 409 epoch_rollback means another
  // member published the next epoch first and is benign.
  let confidentialRotationInFlight: Promise<void> | null = null;
  let confidentialRotationFromEpoch: number | null = null;

  const maybeRotateConfidentialEpochOnMemberRemoved = (removedUserId: string): void => {
    if (!confidentialActive() || !confidentialRef) return;
    if (client && removedUserId === client.userId) return;
    if (!confidentialRef.roomSecret()) return;
    if (confidentialRotationInFlight) return;
    const epochAtTrigger = confidentialRef.knownEpoch();
    if (epochAtTrigger !== null && epochAtTrigger === confidentialRotationFromEpoch) return;
    confidentialRotationInFlight = (async () => {
      try {
        await confidentialRef.rotateEpoch();
        confidentialRotationFromEpoch = epochAtTrigger;
      } catch (error) {
        const status = (error as { status?: unknown } | null)?.status;
        const code = (error as { code?: unknown } | null)?.code;
        if (status === 409 || code === "rollback_detected") {
          confidentialRotationFromEpoch = epochAtTrigger;
        }
        // Other failures stay silent here: this is a background hook on an
        // inbound frame, and the next leave (or a manual rotate) retries.
      } finally {
        confidentialRotationInFlight = null;
      }
    })();
  };

  const appendToolThreadEvent = (entry: FluxyToolThreadEvent) => {
    setState((s) => {
      if (s.toolThreadEvents.some((e) => e.key === entry.key)) return s;
      return { toolThreadEvents: [...s.toolThreadEvents, entry] };
    });
  };

  // runId -> agentId correlation from run-scoped frames (tool/approval carry
  // both). `agentRun` frames now carry explicit agentId, which wins; this
  // map, then the single active agent, then the typing/invoked agent are
  // the fallback for legacy frames without identity (per-room turns are
  // serialized, so the single-active step is exact in the common case).
  const runAgentById = new Map<string, string>();

  const applyAgentStatus = (event: FluxyAgentStatusEvent) => {
    setState((s) => {
      const agentStatuses = reduceAgentStatuses(s.agentStatuses, event, Date.now());
      return agentStatuses === s.agentStatuses ? s : { agentStatuses };
    });
  };

  const agentIdForRunId = (runId: string): string | undefined => {
    const byStatus = Object.entries(getState().agentStatuses).find(
      ([, st]) => st.runId === runId,
    )?.[0];
    return byStatus ?? runAgentById.get(runId);
  };

  const resolveAgentIdForRun = (
    run: FluxyChatAgentRun,
    frameAgentId?: string,
  ): string | undefined => {
    // Explicit identity on the frame/run wins; the correlation below is
    // only a fallback for legacy frames that carry neither.
    const direct = frameAgentId || run.agentId || run.agent_id || undefined;
    if (direct) return direct;
    const byRun = run.id ? agentIdForRunId(run.id) : undefined;
    if (byRun) return byRun;
    const s = getState();
    const active = Object.entries(s.agentStatuses)
      .filter(([, st]) => st.status === "running" || st.status === "waiting_approval")
      .map(([id]) => id);
    if (active.length === 1) return active[0];
    return s.wsTypingAgentId ?? s.invokeTypingAgentId ?? undefined;
  };

  let scheduleMarkLatest: () => void = () => {};

  const cursorDispenser = createCursorDispenser((cursor) => {
    setState((s) => ({
      liveCursors: { ...s.liveCursors, [cursorLayerKey(cursor)]: cursor },
    }));
  });

  const streamEditBatcher = createStreamingEditBatcher((updates) => {
    setState((s) => {
      let messages = s.messages;
      for (const data of updates) {
        messages = mergeStreamingEditIntoMessages(
          messages,
          data,
          sortMessagesChronological,
        );
      }
      return { messages };
    });
  });

  const handleEvent = (data: FluxyChatEvent) => {
    if (offlineSyncRef) {
      void offlineSyncRef.recordEvent(trimmedRoomId, data);
    }
    if (data.type === "history" || data.type === "replay") {
      if (!historyOnConnect && data.type === "history") return;
      setState((s) => ({
        messages: mergeMessagesChronological(
          s.messages,
          sortMessagesChronological(data.messages),
        ),
        historyLoaded: true,
        ...(data.reactions ? { reactions: { ...s.reactions, ...data.reactions } } : {}),
      }));
      scheduleMarkLatest();
    } else if (data.type === "streamState") {
      const resumeFrom = Number((data as { resumeFrom?: number }).resumeFrom) || 0;
      const offset = Number((data as { offset?: number }).offset);
      setState((s) => {
        const idx = s.messages.findIndex((m) => m.id === data.messageId);
        const local = idx >= 0 ? s.messages[idx]?.content : "";
        const merged = applyStreamTailToLocal(local, {
          content: data.content,
          resumeFrom,
        });
        const normalized = {
          id: data.messageId,
          roomId: data.roomId,
          userId: data.userId,
          content: merged,
          createdAt: data.createdAt,
          parentId: data.parentId ?? null,
          streaming: data.streaming,
        };
        if (Number.isFinite(offset)) {
          connectionRef?.noteStreamOffset(data.messageId, offset);
        } else {
          connectionRef?.noteStreamOffset(data.messageId, merged.length);
        }
        if (!data.streaming) connectionRef?.clearStreamOffset(data.messageId);
        if (idx >= 0) {
          const next = [...s.messages];
          next[idx] = { ...next[idx], ...normalized };
          return { messages: sortMessagesChronological(next) };
        }
        return {
          messages: sortMessagesChronological([...s.messages, normalized]),
        };
      });
    } else if (data.type === "message") {
      const ingestInboundMessage = (content: string, attachments?: FluxyChatAttachment[]) => {
        const payload = { ...data, content, ...(attachments ? { attachments } : {}) };
        setState((s) => {
          const normalized = {
            ...payload,
            userId:
              payload.userId ??
              ("senderId" in payload && typeof payload.senderId === "string"
                ? payload.senderId
                : undefined) ??
              s.messages.find((m) => m.id === payload.id)?.userId,
          };
          const withPending =
            client && normalized.userId === client.userId
              ? tryMatchPendingByInbound(s.messages, normalized, client.userId)
              : s.messages;
          const idx = withPending.findIndex((m) => m.id === payload.id);
          if (idx >= 0) {
            const next = [...withPending];
            const existing = next[idx];
            const incomingEmpty = !String(normalized.content ?? "").trim();
            const existingHasContent = Boolean(String(existing.content ?? "").trim());
            const staleStreamStart =
              Boolean(normalized.streaming) &&
              incomingEmpty &&
              (existingHasContent || existing.streaming === false);
            next[idx] = {
              ...existing,
              ...normalized,
              ...(staleStreamStart
                ? {
                    content: existing.content,
                    streaming: existing.streaming,
                    editedAt: existing.editedAt,
                  }
                : {}),
              deliveryStatus: "sent",
              deliveryError: undefined,
            };
            return { messages: sortMessagesChronological(next) };
          }
          return {
            messages: sortMessagesChronological([
              ...withPending,
              { ...normalized, deliveryStatus: "sent" },
            ]),
          };
        });
        if (crdtMessageList && typeof payload.id === "number") {
          trackInboundMessageInCrdtDoc(trimmedRoomId, {
            id: payload.id,
            roomId: String(payload.roomId ?? trimmedRoomId),
            userId: String(
              payload.userId ??
                ("senderId" in payload && typeof payload.senderId === "string"
                  ? payload.senderId
                  : ""),
            ),
            content,
            createdAt: String(payload.createdAt ?? new Date().toISOString()),
            parentId: payload.parentId ?? null,
            clientMessageId:
              "clientMessageId" in payload && typeof payload.clientMessageId === "string"
                ? payload.clientMessageId
                : undefined,
          });
        }
        scheduleMarkLatest();
      };
      const rawContent = data.content ?? "";
      if (confidentialActive()) {
        void maybeDecryptContent(rawContent).then((plaintext) => {
          const parsed = parseConfidentialMessagePayload(plaintext);
          if (parsed) {
            ingestInboundMessage(parsed.text, parsed.attachments.map(confidentialAttachmentFromRef));
          } else {
            ingestInboundMessage(plaintext);
          }
        });
      } else if (!e2eKeyRef || !isRoomContentEnvelope(rawContent)) {
        ingestInboundMessage(rawContent);
      } else {
        void maybeDecryptContent(rawContent).then(ingestInboundMessage);
      }
    } else if (data.type === "presence") {
      setState({
        online: data.online,
        presenceKind: data.kind === "aggregate" ? "aggregate" : "detailed",
        presenceCount:
          typeof data.count === "number"
            ? data.count
            : Array.isArray(data.members)
              ? data.members.length
              : Array.isArray(data.users)
                ? data.users.length
                : 0,
        ...(data.users ? { onlineUsers: data.users } : {}),
        ...(data.members ? { presenceMembers: data.members } : {}),
      });
    } else if (data.type === "derived") {
      setState({
        derivedState: data.state && typeof data.state === "object" ? data.state : {},
        derivedSeq: typeof data.seq === "number" ? data.seq : 0,
      });
    } else if (data.type === "subscription_succeeded") {
      setState((s) => ({
        subscriptionCount: data.subscriptionCount,
        presenceKind: data.kind === "aggregate" ? "aggregate" : "detailed",
        presenceCount:
          typeof data.count === "number"
            ? data.count
            : Array.isArray(data.members)
              ? data.members.length
              : 0,
        presenceMembers: data.members ?? [],
        socketId: data.socketId ?? null,
        derivedState:
          data.derived && typeof data.derived === "object" ? data.derived : {},
        derivedSeq: typeof data.derivedSeq === "number" ? data.derivedSeq : 0,
        // Late-joiner snapshot: seeds statuses, newer live entries win.
        ...(data.agentStatuses
          ? { agentStatuses: mergeAgentStatusesSnapshot(s.agentStatuses, data.agentStatuses) }
          : {}),
      }));
    } else if (data.type === "subscription_count") {
      setState({ subscriptionCount: data.subscriptionCount });
    } else if (data.type === "occupancy") {
      setState({
        subscriptionCount: data.connections,
        online: data.connections,
        presenceCount: data.presenceMembers,
      });
    } else if (data.type === "member_joined") {
      setState((s) => {
        const existing = s.presenceMembers.filter((m) => m.userId !== data.userId);
        const wasNew = existing.length === s.presenceMembers.length;
        return {
          presenceMembers: [
            ...existing,
            { userId: data.userId, userInfo: data.userInfo },
          ],
          presenceLeavers: forgetLeaver(s.presenceLeavers, data.userId),
          presenceCount: wasNew ? (s.presenceCount || s.presenceMembers.length) + 1 : s.presenceCount,
        };
      });
    } else if (data.type === "member_left") {
      setState((s) => {
        const leaving = s.presenceMembers.find((m) => m.userId === data.userId);
        const now = Date.now();
        return {
          presenceMembers: s.presenceMembers.filter((m) => m.userId !== data.userId),
          presenceCount: Math.max(0, (s.presenceCount || s.presenceMembers.length) - 1),
          presenceLeavers: pruneLeavers(
            rememberLeaver(s.presenceLeavers, leaving ?? { userId: data.userId }, now),
            now,
          ),
        };
      });
    } else if (data.type === "member_removed") {
      // DB removal in a confidential room: rotate once here, never on the
      // presence member_left above. No store mutation: roster/presence
      // still follow member_left when the removed socket actually goes.
      maybeRotateConfidentialEpochOnMemberRemoved(data.userId);
    } else if (data.type === "cache_snapshot") {
      const inner = data.event;
      if (inner && typeof inner === "object" && inner.type === "message") {
        handleEvent(inner as FluxyChatEvent);
      }
    } else if (data.type === "server_event") {
      /* app-level handlers can listen on connection; no default store mutation */
    } else if (data.type === "typing") {
      const threadId = Number(data.parentId);
      const hasThread = Number.isFinite(threadId) && threadId >= 1;
      setState((s) => {
        if (hasThread) {
          const prev = s.typingByThread[threadId] ?? {};
          return {
            typingByThread: {
              ...s.typingByThread,
              [threadId]: { ...prev, [data.userId]: data.isTyping },
            },
          };
        }
        return {
          typingUsers: { ...s.typingUsers, [data.userId]: data.isTyping },
          typingIntents: {
            ...s.typingIntents,
            [data.userId]: data.intent ?? (data.isTyping ? "composing" : "idle"),
          },
        };
      });
    } else if (data.type === "cursor") {
      cursorDispenser.ingest(data);
    } else if (data.type === "presence_patch") {
      const userId = typeof data.userId === "string" ? data.userId : "";
      const patch = parsePresencePatchEvent(data);
      if (userId && patch) {
        setState((s) => {
          const prev = s.livePresence[userId] ?? {};
          const nextPresence = { ...prev, ...patch };
          const livePresence = { ...s.livePresence, [userId]: nextPresence };
          let liveCursors = s.liveCursors;
          if (patch.cursor && typeof patch.cursor.x === "number") {
            liveCursors = {
              ...liveCursors,
              [userId]: {
                userId,
                x: patch.cursor.x,
                y: patch.cursor.y,
                pointer: "mouse",
                ts: Number(data.ts) || Date.now(),
              },
            };
          } else if (patch.cursor === null) {
            const { [userId]: _removed, ...rest } = liveCursors;
            liveCursors = rest;
          }
          return { livePresence, liveCursors };
        });
      }
    } else if (data.type === "client_event") {
      setState({
        lastClientEvent: {
          eventName: String(data.eventName ?? ""),
          data: data.data,
          userId: String(data.userId ?? ""),
          roomId: typeof data.roomId === "string" ? data.roomId : undefined,
        },
      });
    } else if (data.type === "agentTyping") {
      setState({
        agentTyping: data.isTyping,
        wsTypingAgentId: data.isTyping ? data.agentId : null,
      });
      if (data.agentId) {
        applyAgentStatus(
          data.isTyping
            ? { kind: "run_started", agentId: data.agentId }
            : { kind: "typing_stopped", agentId: data.agentId },
        );
      }
    } else if (data.type === "tool_call") {
      if (data.runId && data.agentId) runAgentById.set(data.runId, data.agentId);
      if (data.agentId && data.runId) {
        applyAgentStatus({
          kind: "tool_call",
          agentId: data.agentId,
          runId: data.runId,
          toolName: data.name,
        });
      }
      appendToolThreadEvent({
        key: `${data.runId}:${data.toolCallId}:call`,
        kind: "tool_call",
        runId: data.runId,
        toolCallId: data.toolCallId,
        name: data.name,
        arguments: data.arguments,
        parentRunId: data.parentRunId ?? null,
        parentToolCallId: data.parentToolCallId ?? null,
        nestDepth: Number(data.nestDepth) || 0,
      });
    } else if (data.type === "tool_result") {
      if (data.runId && data.agentId) runAgentById.set(data.runId, data.agentId);
      if (data.agentId && data.runId) {
        applyAgentStatus({
          kind: "tool_finished",
          agentId: data.agentId,
          runId: data.runId,
          toolName: data.name,
          failed: false,
        });
      }
      let preview: string | null = null;
      try {
        preview =
          data.result != null ? JSON.stringify(data.result).slice(0, 160) : null;
      } catch {
        preview = String(data.result);
      }
      appendToolThreadEvent({
        key: `${data.runId}:${data.toolCallId}:result`,
        kind: "tool_result",
        runId: data.runId,
        toolCallId: data.toolCallId,
        name: data.name,
        resultPreview: preview,
        parentRunId: data.parentRunId ?? null,
        parentToolCallId: data.parentToolCallId ?? null,
        nestDepth: Number(data.nestDepth) || 0,
      });
    } else if (data.type === "tool_error") {
      if (data.runId && data.agentId) runAgentById.set(data.runId, data.agentId);
      if (data.agentId && data.runId) {
        applyAgentStatus({
          kind: "tool_finished",
          agentId: data.agentId,
          runId: data.runId,
          toolName: data.name,
          failed: true,
        });
      }
      appendToolThreadEvent({
        key: `${data.runId}:${data.toolCallId}:error`,
        kind: "tool_error",
        runId: data.runId,
        toolCallId: data.toolCallId,
        name: data.name,
        error: data.error ?? "tool_failed",
        parentRunId: data.parentRunId ?? null,
        parentToolCallId: data.parentToolCallId ?? null,
        nestDepth: Number(data.nestDepth) || 0,
      });
    } else if (data.type === "approval_requested" || data.type === "approval_request") {
      const toolName = data.type === "approval_requested" ? (data.toolName ?? data.name) : data.name;
      if (data.runId && data.agentId) {
        runAgentById.set(data.runId, data.agentId);
        applyAgentStatus({
          kind: "approval_requested",
          agentId: data.agentId,
          runId: data.runId,
          toolName,
        });
      }
    } else if (data.type === "approval_decision") {
      const resolvedAgentId = data.agentId || agentIdForRunId(data.runId);
      if (resolvedAgentId && data.runId) {
        applyAgentStatus({
          kind: "approval_decided",
          agentId: resolvedAgentId,
          runId: data.runId,
        });
      }
    } else if (data.type === "agentRun") {
      setState({ lastAgentRun: data.run });
      const resolvedAgentId = resolveAgentIdForRun(data.run, data.agentId);
      if (resolvedAgentId) {
        const status = String(data.run.status ?? "");
        const outcome =
          status === "failed"
            ? "failed"
            : status === "interrupted"
              ? "interrupted"
              : status === "queued"
                ? "queued"
                : "completed";
        applyAgentStatus({
          kind: "run_finished",
          agentId: resolvedAgentId,
          runId: data.run.id || undefined,
          outcome,
        });
      }
      if (data.run.id) runAgentById.delete(data.run.id);
    } else if (data.type === "agent_step") {
      const step = data.step as AgentDebateStep;
      setState((s) => ({
        debateSessionId: data.sessionId ?? s.debateSessionId,
        debateSteps: mergeDebateSteps(s.debateSteps, step),
      }));
    } else if (data.type === "stage_updated") {
      setState({ voiceStage: data.stage ?? null });
    } else if (data.type === "active_speaker") {
      setState((s) => {
        if (!s.voiceStage) return s;
        const activeSpeakerUserId =
          typeof data.userId === "string" ? data.userId : s.voiceStage.activeSpeakerUserId;
        return {
          voiceStage: {
            ...s.voiceStage,
            activeSpeakerUserId,
            participants: s.voiceStage.participants.map((p) => ({
              ...p,
              isActiveSpeaker: p.userId === activeSpeakerUserId,
            })),
          },
        };
      });
    } else if (data.type === "edit" || (data as { type: string }).type === "message_edit") {
      const edit = data as Extract<FluxyChatEvent, { type: "edit" }>;
      if (edit.streaming) {
        streamEditBatcher.push({
          id: edit.id,
          content: edit.content,
          editedAt: edit.editedAt,
          streaming: true,
          roomId: edit.roomId,
          userId: edit.userId,
        });
        connectionRef?.noteStreamOffset(edit.id, String(edit.content ?? "").length);
        return;
      }
      streamEditBatcher.flush();
      connectionRef?.clearStreamOffset(edit.id);
      setState((s) => ({
        messages: mergeStreamingEditIntoMessages(
          s.messages,
          {
            id: edit.id,
            content: edit.content,
            editedAt: edit.editedAt,
            streaming: false,
            roomId: edit.roomId,
            userId: edit.userId,
          },
          sortMessagesChronological,
        ),
      }));
      if (crdtMessageList && typeof edit.id === "number") {
        upsertMessageInDoc(getRoomMessageCrdtDoc(trimmedRoomId), {
          id: edit.id,
          roomId: String(edit.roomId ?? trimmedRoomId),
          userId: String(edit.userId ?? ""),
          content: String(edit.content ?? ""),
          createdAt: String(edit.editedAt ?? new Date().toISOString()),
          editedAt: edit.editedAt ?? null,
        });
      }
    } else if (data.type === "reaction") {
      // Skip WS echo for reactions we already applied optimistically
      const reactionKey = `${data.messageId}:${data.emoji}:${data.op}`;
      if (pendingReactions.has(reactionKey)) {
        pendingReactions.delete(reactionKey);
        return;
      }
      setState((s) => {
        const byMessage = { ...s.reactions };
        const current = { ...(byMessage[data.messageId] || {}) };
        const existingCount = current[data.emoji] || 0;
        if (data.op === "remove") {
          const nextCount = Math.max(existingCount - 1, 0);
          if (nextCount === 0) delete current[data.emoji];
          else current[data.emoji] = nextCount;
        } else {
          current[data.emoji] = existingCount + 1;
        }
        if (Object.keys(current).length === 0) delete byMessage[data.messageId];
        else byMessage[data.messageId] = current;
        return { reactions: byMessage };
      });
    } else if (data.type === "room_reaction") {
      const name = String(data.name || "").trim();
      const userId = String(data.userId || "").trim();
      if (name && userId) {
        setState((s) => ({
          roomReactions: [...s.roomReactions, { name, userId }].slice(-8),
        }));
      }
    } else if (data.type === "discontinuity") {
      setState({
        lastDiscontinuity: new Error(
          `history hole expected ${data.expectedSeq} received ${data.receivedSeq}`,
        ),
      });
    } else if (data.type === "read") {
      setState((s) => {
        const existing = s.seenBy[data.messageId] || [];
        if (existing.includes(data.userId)) return s;
        return {
          seenBy: {
            ...s.seenBy,
            [data.messageId]: [...existing, data.userId],
          },
        };
      });
    } else if (data.type === "message_expired") {
      setState((s) => ({
        messages: s.messages.map((m) =>
          m.id === data.id
            ? {
                ...m,
                content: "[expired]",
                deletedAt: data.expiredAt ?? data.deletedAt,
                expiresAt: data.expiredAt ?? m.expiresAt,
              }
            : m,
        ),
      }));
    } else if (data.type === "delete") {
      const deletedId = Number(data.id ?? data.messageId);
      if (crdtMessageList && Number.isFinite(deletedId)) {
        tombstoneMessageInDoc(
          getRoomMessageCrdtDoc(trimmedRoomId),
          deletedId,
          String(data.deletedAt ?? new Date().toISOString()),
          {
            roomId: String(data.roomId ?? trimmedRoomId),
            userId: String(data.userId ?? ""),
          },
        );
      }
      if (data.hard) {
        setState((s) => ({
          messages: s.messages.filter((m) => Number(m.id) !== deletedId),
        }));
      } else {
        setState((s) => ({
          messages: s.messages.map((m) =>
            Number(m.id) === deletedId
              ? { ...m, content: "[deleted]", deletedAt: data.deletedAt }
              : m,
          ),
        }));
      }
    } else if (data.type === "message_updated") {
      setState((s) => {
        let found = false;
        const next = s.messages.map((m) => {
          if (m.id !== data.id || (data.roomId && m.roomId && m.roomId !== data.roomId)) {
            return m;
          }
          found = true;
          const patch: Partial<FluxyChatMessage> = {};
          if (data.kind !== undefined) patch.kind = data.kind;
          if (data.transcription !== undefined) patch.transcription = data.transcription;
          if (data.transcriptionStatus !== undefined) {
            patch.transcriptionStatus = data.transcriptionStatus;
          }
          return { ...m, ...patch };
        });
        if (!found) return s;
        return { messages: sortMessagesChronological(next) };
      });
    } else if (data.type === "poll_updated" && data.messageId != null && data.poll) {
      const pollPayload = data.poll as FluxyChatMessage["poll"];
      setState((s) => ({
        messages: s.messages.map((m) =>
          m.id === data.messageId ? { ...m, poll: pollPayload } : m,
        ),
      }));
    } else if (data.type === "decision_updated" && data.messageId != null && data.decision) {
      const decisionPayload = data.decision as FluxyChatMessage["decision"];
      setState((s) => ({
        messages: s.messages.map((m) =>
          m.id === data.messageId ? { ...m, decision: decisionPayload } : m,
        ),
      }));
    }
  };

  const stopPollingFallback = () => {
    if (pollTimerRef) {
      clearInterval(pollTimerRef);
      pollTimerRef = null;
    }
  };

  const stopSSEFallback = () => {
    if (sseRef) {
      sseRef.close();
      sseRef = null;
    }
  };

  const startPollingFallback = () => {
    if (!client) return;
    stopPollingFallback();
    stopSSEFallback();
    patchConnection({
      connectionStatus: "degraded-http",
      connected: false,
      fallbackTransport: "polling",
      canPublishViaHttp: httpPublishAvailable(),
    });
    const tick = async () => {
      if (!active || !client) return;
      try {
        const nextRaw = await client.fetchMessages(trimmedRoomId, { limit: historyLimit });
        if (active) {
          const next = await decryptMessagesForDisplay(nextRaw);
          const withYjs = crdtMessageList
            ? mergeRestHistoryWithYjsDoc(next, getRoomMessageCrdtDoc(trimmedRoomId))
            : next;
          setState((s) => ({
            messages: mergeHistoryWithPendingDelivery(s.messages, withYjs),
            hasMore: next.length >= historyLimit,
          }));
        }
      } catch {
        /* ignore */
      }
    };
    void tick();
    pollTimerRef = setInterval(tick, POLL_INTERVAL_MS);
  };

  const startSSEFallback = () => {
    if (!client) return;
    stopPollingFallback();
    stopSSEFallback();
    if (typeof EventSource === "undefined") {
      startPollingFallback();
      return;
    }
    let es: EventSource | null = null;
    try {
      es = client.connectSSE(trimmedRoomId);
    } catch {
      startPollingFallback();
      return;
    }
    if (!es) {
      startPollingFallback();
      return;
    }
    sseRef = es;
    patchConnection({
      connectionStatus: "degraded-http",
      connected: false,
      fallbackTransport: "sse",
      canPublishViaHttp: httpPublishAvailable(),
    });

    es.addEventListener("message", (event: MessageEvent) => {
      if (!active) return;
      try {
        handleEvent(JSON.parse(event.data) as FluxyChatEvent);
      } catch {
        /* ignore */
      }
    });

    es.addEventListener("error", () => {
      if (!active) return;
      stopSSEFallback();
      startPollingFallback();
    });
  };

  const sendMessage = (
    content: string,
    replyTo?: number | null,
    attachments?: FluxyChatAttachment[],
    options?: FluxySendMessageOptions,
    existingClientMessageId?: string,
  ) => {
    if (!client || !trimmedRoomId) return;

    void (async () => {
      const clientMessageId = existingClientMessageId?.trim() || createClientMessageId();
      const displayContent = options?.templateId
        ? content || `[template:${options.templateId}]`
        : content;
      // Confidential attachments travel inside the sealed plaintext only:
      // the wire frame carries no server-side attachment metadata at all.
      const confidentialRefs =
        confidentialActive() && attachments?.some((a) => a.confidential?.keyWrap)
          ? attachments
              .filter((a) => a.confidential?.keyWrap)
              .map(
                (a): ConfidentialAttachmentRef => ({
                  fileId: a.url,
                  name: a.name,
                  size: a.sizeBytes ?? 0,
                  mime: a.contentType ?? "application/octet-stream",
                  keyWrap: a.confidential!.keyWrap,
                }),
              )
          : null;
      const wireAttachments = confidentialRefs ? undefined : attachments;
      let outboundContent: string;
      try {
        outboundContent = await maybeEncryptContent(
          confidentialRefs ? buildConfidentialMessagePayload(content, confidentialRefs) : content,
          clientMessageId,
        );
      } catch (err) {
        // Fail-closed: sealing failed (e.g. no confidential key), send nothing.
        const failedOptimistic = createOptimisticMessage({
          roomId: trimmedRoomId,
          userId: client.userId,
          content: displayContent,
          clientMessageId,
          parentId: replyTo ?? null,
          quotedMessageId: options?.quotedMessageId ?? null,
          attachments,
        });
        setState((s) => ({
          messages: markMessageDeliveryFailed(
            sortMessagesChronological([...s.messages, failedOptimistic]),
            clientMessageId,
            err instanceof Error ? err.message : "encrypt_failed",
          ),
        }));
        return;
      }
      const optimistic = createOptimisticMessage({
        roomId: trimmedRoomId,
        userId: client.userId,
        content: displayContent,
        clientMessageId,
        parentId: replyTo ?? null,
        quotedMessageId: options?.quotedMessageId ?? null,
        attachments,
      });
      setState((s) => ({
        messages: sortMessagesChronological([...s.messages, optimistic]),
      }));

      const failOptimistic = (errorMessage: string) => {
        setState((s) => ({
          messages: markMessageDeliveryFailed(s.messages, clientMessageId, errorMessage),
        }));
      };

      const enqueueOffline = async () => {
        if (!offlineSyncRef) {
          failOptimistic("not_connected");
          return;
        }
        await offlineSyncRef.outbox.enqueue({
          roomId: trimmedRoomId,
          id: clientMessageId,
          payload: {
            content: outboundContent,
            replyTo: replyTo ?? null,
            clientMessageId,
            attachments: wireAttachments ?? [],
            options: options ?? {},
          },
        });
        setState((s) => ({
          syncStatus: offlineSyncRef!.status,
          pendingOutboxCount: offlineSyncRef!.pendingCount,
        }));
      };

      if (client.isAuthenticated()) {
        try {
          const serverMessage = await client.createMessage(
            trimmedRoomId,
            outboundContent,
            replyTo,
            wireAttachments,
            clientMessageId,
            options,
          );
          if (!serverMessage) {
            failOptimistic("empty_response");
            return;
          }
          const ackId = serverMessage.clientMessageId ?? clientMessageId;
          setState((s) => ({
            messages: applyServerMessageAck(s.messages, serverMessage, ackId),
          }));
        } catch (err) {
          if (isFluxyChatError(err) && (err.code === "blocked" || err.code === "PARENT_NOT_FOUND")) {
            failOptimistic(err.code === "blocked" ? "thread_depth_exceeded" : err.code);
            return;
          }
          const message = err instanceof Error ? err.message : "send_failed";
          try {
            connectionRef?.sendJson({
              type: "message",
              userId: client.userId,
              content: outboundContent,
              clientMessageId,
              parentId: replyTo ?? null,
              attachments: wireAttachments ?? [],
              ...(options?.quotedMessageId != null ? { quotedMessageId: options.quotedMessageId } : {}),
              ...(options?.alsoSendToChannel ? { alsoSendToChannel: true } : {}),
              ...(options?.metadata ? { metadata: options.metadata } : {}),
              ...(options?.expiresInSeconds != null
                ? { expiresInSeconds: options.expiresInSeconds }
                : {}),
              ...(options?.expiresAt ? { expiresAt: options.expiresAt } : {}),
              ...(options?.visibility ? { visibility: options.visibility } : {}),
              ...(options?.visibleTo?.length ? { visibleTo: options.visibleTo } : {}),
            });
          } catch (wsErr) {
            if (offlineFirst) {
              await enqueueOffline();
            } else {
              failOptimistic(message);
            }
            if (!(wsErr instanceof FluxySendError)) throw wsErr;
          }
        }
        return;
      }

      try {
        connectionRef?.sendJson({
          type: "message",
          userId: client.userId,
          content: outboundContent,
          clientMessageId,
          parentId: replyTo ?? null,
          attachments: wireAttachments ?? [],
          ...(options?.alsoSendToChannel ? { alsoSendToChannel: true } : {}),
          ...(options?.expiresInSeconds != null
            ? { expiresInSeconds: options.expiresInSeconds }
            : {}),
          ...(options?.expiresAt ? { expiresAt: options.expiresAt } : {}),
          ...(options?.visibility ? { visibility: options.visibility } : {}),
          ...(options?.visibleTo?.length ? { visibleTo: options.visibleTo } : {}),
        });
      } catch (err) {
        if (err instanceof FluxySendError) {
          if (offlineFirst) {
            await enqueueOffline();
          } else {
            failOptimistic("not_connected");
          }
          return;
        }
        throw err;
      }
    })();
  };

  const retryMessage = (clientMessageId: string) => {
    const failed = getState().messages.find(
      (m) =>
        m.clientMessageId === clientMessageId && m.deliveryStatus === "failed",
    );
    if (!failed) return;
    setState((s) => ({
      messages: s.messages.filter((m) => m.clientMessageId !== clientMessageId),
    }));
    sendMessage(
      failed.content,
      failed.parentId ?? null,
      failed.attachments,
      undefined,
      clientMessageId,
    );
  };

  const loadHistory = async () => {
    if (!client || !trimmedRoomId) return;
    try {
      const initial = await client.fetchMessages(trimmedRoomId, { limit: historyLimit });
      const decrypted = await decryptMessagesForDisplay(initial);
      const merged = await mergeHistoryWithYjs(decrypted);
      setState((s) => ({
        messages: mergeHistoryWithPendingDelivery(s.messages, merged),
        hasMore: initial.length >= historyLimit,
        historyLoaded: true,
      }));
      scheduleMarkLatest();
    } catch {
      /* best-effort */
    }
  };

  const loadMore = async () => {
    const s = getState();
    if (!client || s.isLoadingMore || !s.hasMore || !trimmedRoomId) return false;
    const chronological = sortMessagesChronological(s.messages);
    const oldest = chronological[0];
    if (!oldest?.createdAt) return false;

    setState({ isLoadingMore: true });
    try {
      const olderRaw = await client.fetchMessages(trimmedRoomId, {
        limit: historyLimit,
        before: oldest.createdAt,
      });
      const older = await decryptMessagesForDisplay(olderRaw);
      setState((prev) => ({
        messages: mergeMessagesChronological(prev.messages, older),
        hasMore: older.length >= historyLimit,
        isLoadingMore: false,
      }));
      return true;
    } catch {
      setState({ isLoadingMore: false });
      return false;
    }
  };

  const loadLive = async () => {
    if (!client || !trimmedRoomId) return;
    try {
      const snapshot = await client.getRoomLive(trimmedRoomId);
      setState({ liveSnapshot: snapshot });
    } catch {
      /* live snapshot is best-effort; DO may be cold */
    }
  };

  const invokeConcurrency = concurrency
    ? createConcurrencyStrategy(concurrency)
    : null;

  const setTyping = (
    isTyping: boolean,
    intent?: FluxyPresenceIntent,
    partialText?: string,
    parentId?: number | null,
  ) => {
    if (!client) return;
    try {
      const payload: Record<string, unknown> = {
        type: "typing",
        userId: client.userId,
        isTyping,
        intent: intent ?? (isTyping ? "composing" : "idle"),
      };
      const trimmedPartial = partialText?.trim();
      if (trimmedPartial) payload.partialText = trimmedPartial.slice(0, 2000);
      if (parentId != null && Number.isFinite(parentId) && parentId >= 1) payload.parentId = Math.floor(parentId);
      connectionRef?.sendJson(payload);
    } catch {
      /* ignore */
    }
  };

  const editMessage = (messageId: number, content: string) => {
    if (!client) return;
    const tryWsEdit = () => {
      try {
        connectionRef?.sendJson({
          type: "edit",
          userId: client.userId,
          messageId,
          content,
        });
      } catch {
        /* ignore */
      }
    };
    if (client.isAuthenticated()) {
      void client.editMessageRest(messageId, content).catch(() => tryWsEdit());
      return;
    }
    tryWsEdit();
  };

  const sendReaction = (
    messageId: number,
    emoji: string,
    op: "add" | "remove" = "add",
  ) => {
    if (!client) return;

    const reactionKey = `${messageId}:${emoji}:${op}`;
    pendingReactions.add(reactionKey);

    // Optimistic local update — apply immediately, WS broadcast will confirm
    setState((s) => {
      const byMessage = { ...s.reactions };
      const current = { ...(byMessage[messageId] || {}) };
      const existingCount = current[emoji] || 0;
      if (op === "remove") {
        const nextCount = Math.max(existingCount - 1, 0);
        if (nextCount === 0) delete current[emoji];
        else current[emoji] = nextCount;
      } else {
        current[emoji] = existingCount + 1;
      }
      if (Object.keys(current).length === 0) delete byMessage[messageId];
      else byMessage[messageId] = current;
      return { reactions: byMessage };
    });

    if (client.isAuthenticated()) {
      void client.sendReactionRest(messageId, emoji, op).catch(() => {
        try {
          connectionRef?.sendJson({
            type: "reaction",
            userId: client.userId,
            messageId,
            emoji,
            op,
            reactionType: "distinct",
          });
        } catch {
          /* ignore */
        }
      });
      return;
    }
    try {
      connectionRef?.sendJson({
        type: "reaction",
        userId: client.userId,
        messageId,
        emoji,
        op,
        reactionType: "distinct",
      });
    } catch {
      /* ignore */
    }
  };

  const sendRoomReaction = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || !client) return;
    try {
      connectionRef?.sendJson({ type: "room_reaction", name: trimmed });
    } catch {
      /* ignore */
    }
  };

  let lastMarkedReadId = 0;

  const sendReadReceipt = (messageId: number) => {
    if (!client) return;
    if (client.isAuthenticated()) {
      void client.markReadRest(trimmedRoomId, messageId).catch(() => {
        try {
          connectionRef?.sendJson({
            type: "read",
            userId: client.userId,
            messageId,
          });
        } catch {
          /* ignore */
        }
      });
      return;
    }
    try {
      connectionRef?.sendJson({
        type: "read",
        userId: client.userId,
        messageId,
      });
    } catch {
      /* ignore */
    }
  };

  const deleteMessage = async (messageId: number) => {
    if (!client) throw new Error("not connected");
    const deletedAt = new Date().toISOString();
    const targetId = Number(messageId);
    const snapshot = getState();
    const target =
      snapshot.messages.find((m) => Number(m.id) === targetId) ??
      snapshot.messages.find((m) => m.clientMessageId && m.id === messageId);
    if (crdtMessageList && target && Number.isFinite(Number(target.id))) {
      tombstoneMessageInDoc(getRoomMessageCrdtDoc(trimmedRoomId), Number(target.id), deletedAt, {
        roomId: String(target.roomId ?? trimmedRoomId),
        userId: String(target.userId ?? ""),
        senderId: target.senderId ?? target.userId,
        createdAt: String(target.createdAt ?? deletedAt),
        parentId: target.parentId ?? null,
        clientMessageId: target.clientMessageId ?? null,
        editedAt: target.editedAt ?? null,
      });
    }
    setState((s) => ({
      messages: s.messages.map((m) =>
        Number(m.id) === targetId ||
        (target?.clientMessageId && m.clientMessageId === target.clientMessageId)
          ? { ...m, content: "[deleted]", deletedAt }
          : m,
      ),
    }));
    const tryWsDelete = () => {
      try {
        connectionRef?.sendJson({
          type: "delete",
          messageId: Number.isFinite(targetId) && targetId > 0 ? targetId : target?.id,
          clientMessageId: target?.clientMessageId,
        });
      } catch {
        /* ignore */
      }
    };
    if (client.isAuthenticated()) {
      try {
        const deleted = await client.deleteMessageRest(
          Number.isFinite(targetId) && targetId > 0 ? targetId : 0,
          {
            roomId: trimmedRoomId,
            clientMessageId: target?.clientMessageId,
          },
        );
        const confirmedAt = deleted?.deletedAt ?? deletedAt;
        if (crdtMessageList) {
          tombstoneMessageInDoc(getRoomMessageCrdtDoc(trimmedRoomId), targetId, confirmedAt, {
            roomId: trimmedRoomId,
            clientMessageId: target?.clientMessageId ?? deleted?.clientMessageId ?? null,
          });
        }
        setState((s) => ({
          messages: s.messages.map((m) =>
            Number(m.id) === Number(deleted?.id ?? targetId) ||
            (target?.clientMessageId && m.clientMessageId === target.clientMessageId)
              ? { ...m, ...deleted, content: "[deleted]", deletedAt: confirmedAt }
              : m,
          ),
        }));
        return;
      } catch (err) {
        tryWsDelete();
        throw err;
      }
    }
    tryWsDelete();
  };

  const branchRoomFromMessage = async (fromMessageId: number) => {
    if (!client) return;
    const result = await client.branchRoomFromMessageRest(trimmedRoomId, fromMessageId, {
      agentId: agentId || undefined,
    });
    const deleted = new Set(result.deletedIds);
    if (deleted.size === 0) return;
    setState((s) => ({
      messages: s.messages.filter((m) => m.id == null || !deleted.has(m.id)),
    }));
  };

  const invokeAgent = async (
    content: string,
    invokeOptions?: { agentId?: string; replyTo?: number | null },
  ) => {
    if (!client) {
      throw new Error("Fluxy room session requires a FluxyChatClient");
    }
    const targetAgentId = invokeOptions?.agentId || agentId;
    if (!targetAgentId) {
      throw new Error("invokeAgent requires an agentId");
    }

    const run = async () => {
      setState((s) => ({
        agentTyping: true,
        invokeTypingAgentId: targetAgentId,
        agentStatuses: reduceAgentStatuses(
          s.agentStatuses,
          { kind: "run_started", agentId: targetAgentId },
          Date.now(),
        ),
      }));
      try {
        const result = await client.invokeAgentRest(targetAgentId, trimmedRoomId, content, {
          replyTo: invokeOptions?.replyTo,
          clientMessageId: createClientMessageId(),
        });
        const invoked = result?.message;
        const invokedId = Number(invoked?.id);
        const invokedContent = typeof invoked?.content === "string" ? invoked.content : "";
        if (Number.isFinite(invokedId) && invokedId > 0 && invokedContent) {
          const userId = String(invoked.userId || invoked.senderId || targetAgentId);
          setState((s) => ({
            messages: mergeMessagesChronological(s.messages, [
              {
                id: invokedId,
                roomId: String(invoked.roomId || trimmedRoomId),
                userId,
                content: invokedContent,
                createdAt: String(invoked.createdAt || new Date().toISOString()),
                parentId: invoked.parentId ?? invokeOptions?.replyTo ?? null,
                streaming: false,
                deliveryStatus: "sent" as const,
              },
            ]),
          }));
        } else {
          await loadHistory();
        }
        return result;
      } catch (err) {
        applyAgentStatus({ kind: "run_finished", agentId: targetAgentId, outcome: "failed" });
        throw err;
      } finally {
        setState((s) => ({
          agentTyping: false,
          invokeTypingAgentId: null,
          agentStatuses: reduceAgentStatuses(
            s.agentStatuses,
            { kind: "typing_stopped", agentId: targetAgentId },
            Date.now(),
          ),
        }));
      }
    };

    if (invokeConcurrency) {
      const result = await invokeConcurrency.enqueue(content, run);
      if (result === null) return null;
      return result;
    }
    return run();
  };

  const stopAgentStream = (targetUserId?: string) => {
    const streaming = getState().messages.find((m) => m.streaming && m.userId);
    const uid = targetUserId || streaming?.userId || agentId;
    if (!uid) return;
    try {
      connectionRef?.sendJson({
        type: "stream",
        op: "stop",
        targetUserId: uid,
        messageId: streaming?.id,
      });
    } catch {
      /* socket closed */
    }
  };

  const clearToolThread = () => {
    setState({ toolThreadEvents: [], lastAgentRun: null });
  };

  const clearDebateThread = () => {
    setState({ debateSteps: [], debateSessionId: null });
  };

  const lastStageJoin = { current: null as { role: import("./voice-stage").VoiceStageRole; displayName?: string } | null };

  const joinVoiceStage = (role: import("./voice-stage").VoiceStageRole, displayName?: string) => {
    lastStageJoin.current = { role, ...(displayName ? { displayName } : {}) };
    try {
      connectionRef?.sendJson({
        type: "stage_join",
        role,
        ...(displayName ? { displayName } : {}),
      });
    } catch {
      /* ignore */
    }
  };

  const leaveVoiceStage = () => {
    lastStageJoin.current = null;
    try {
      connectionRef?.sendJson({ type: "stage_leave" });
    } catch {
      /* ignore */
    }
  };

  const setVoiceStageMuted = (muted: boolean) => {
    try {
      connectionRef?.sendJson({ type: "stage_mute", muted: muted === true });
    } catch {
      /* ignore */
    }
  };

  const requestVoiceStageSpeak = () => {
    try {
      connectionRef?.sendJson({ type: "stage_request_speak" });
    } catch {
      /* ignore */
    }
  };

  const promoteVoiceStageListener = (targetUserId: string) => {
    try {
      connectionRef?.sendJson({ type: "stage_promote", targetUserId });
    } catch {
      /* ignore */
    }
  };

  const sendVoiceStageVad = (score: number) => {
    try {
      connectionRef?.sendJson({ type: "stage_vad", score: Math.max(0, Math.min(1, score)) });
    } catch {
      /* ignore */
    }
  };

  const sendClientEvent = (eventName: string, data: unknown) => {
    if (!client) return;
    const name = eventName.startsWith("client-") ? eventName : `client-${eventName}`;
    warnIfPointerOnClientEvent(name);
    try {
      connectionRef?.sendJson({
        type: "client_event",
        eventName: name,
        data,
      });
    } catch {
      /* ignore */
    }
  };

  const cursorBatcher = createCursorBatcher(100);
  const sendCursor = (input: LiveCursorPublishInput) => {
    const occupancy = getState();
    cursorBatcher.publish(
      input,
      (frame) => {
        try {
          connectionRef?.sendJson(frame);
        } catch {
          /* ignore */
        }
      },
      {
        shouldSend: shouldSendCursor({
          online: occupancy.online,
          presenceCount: occupancy.presenceCount,
          onlineUsers: occupancy.onlineUsers,
        }),
      },
    );
  };

  const sendPresencePatch = (patch: import("./presence-patch").FluxyPresence) => {
    const frame = buildPresencePatchOutbound(patch);
    if (!frame) return;
    try {
      connectionRef?.sendJson(frame);
    } catch {
      /* ignore */
    }
  };

  const setDerivedState = (state: Record<string, unknown>) => {
    try {
      connectionRef?.sendJson({ type: "derived_set", state });
    } catch {
      /* ignore */
    }
  };

  let visibilityCleanup: (() => void) | undefined;

  const shouldAutoMarkRead = (): boolean => {
    if (readOn === "manual") return false;
    if (readOn === "visible" && resolvedPlatform.isHidden?.()) {
      return false;
    }
    return true;
  };

  const maybeMarkLatestRead = (messages: FluxyChatMessage[]) => {
    if (!shouldAutoMarkRead() || !client) return;
    const sorted = [...messages]
      .filter((m) => typeof m.id === "number" && !m.deletedAt)
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    const latest = sorted.length > 0 ? sorted[sorted.length - 1] : undefined;
    if (!latest?.id || latest.id <= lastMarkedReadId) return;
    lastMarkedReadId = latest.id;
    sendReadReceipt(latest.id);
  };

  scheduleMarkLatest = () => {
    if (readOn === "manual") return;
    queueMicrotask(() => maybeMarkLatestRead(getState().messages));
  };

  if (readOn === "visible") {
    visibilityCleanup = resolvedPlatform.onVisibilityChange?.((hidden) => {
      if (!hidden) scheduleMarkLatest();
    });
  }

  if (readOn === "mount" || readOn === "visible") {
    queueMicrotask(() => scheduleMarkLatest());
  }

  const upsertMessage = (message: FluxyChatMessage) => {
    if (!message || !Number.isFinite(message.id)) return;
    setState((s) => ({
      messages: mergeMessagesChronological(s.messages, [message]),
    }));
  };

  setState({
    sendMessage,
    retryMessage,
    loadHistory,
    loadMore,
    loadLive,
    setTyping,
    editMessage,
    sendReaction,
    sendRoomReaction,
    sendReadReceipt,
    deleteMessage,
    branchRoomFromMessage,
    invokeAgent,
    stopAgentStream,
    clearToolThread,
    clearDebateThread,
    joinVoiceStage,
    leaveVoiceStage,
    setVoiceStageMuted,
    requestVoiceStageSpeak,
    promoteVoiceStageListener,
    sendVoiceStageVad,
    sendClientEvent,
    sendCursor,
    sendPresencePatch,
    setDerivedState,
    upsertMessage,
  });

  if (!client || !trimmedRoomId || !client.isAuthenticated()) {
    setState({
      messages: [],
      hasMore: false,
      ...syncRoomConnectionState(
        { connectionStatus: "disconnected", connected: false },
        getState(),
      ),
    });
    return () => {
      active = false;
      cursorBatcher.dispose();
      cursorDispenser.dispose();
    };
  }

  if (historyOnConnect) {
    void client
      .fetchMessages(trimmedRoomId, { limit: historyLimit })
      .then(async (initial) => {
        if (!active) return;
        const decrypted = await decryptMessagesForDisplay(initial);
        const merged = await mergeHistoryWithYjs(decrypted);
        // Merge reactions from REST response into state
        const restReactions = client?.lastFetchReactions ?? {};
        setState((s) => ({
          messages: mergeHistoryWithPendingDelivery(s.messages, merged),
          hasMore: initial.length >= historyLimit,
          historyLoaded: true,
          reactions: Object.keys(restReactions).length > 0
            ? { ...s.reactions, ...restReactions }
            : s.reactions,
        }));
      })
      .catch(() => {});
  } else {
    setState({ messages: [], hasMore: false, historyLoaded: false });
  }

  if (e2eAutoFetch && client?.isAuthenticated() && !e2eKeyRef) {
    void client.getRoomE2eKey(trimmedRoomId).then((res) => {
      if (res?.e2eKey) e2eKeyRef = res.e2eKey;
    });
  }

  let connection: FluxyChatRoomConnection | null = null;
  let stopTokenRefresh: (() => void) | undefined;
  let stopCrdtMultiTab: (() => void) | undefined;

  if (crdtMessageList) {
    stopCrdtMultiTab = subscribeMessageCrdtMultiTabSync(trimmedRoomId, () => {
      if (!active) return;
      const doc = getRoomMessageCrdtDoc(trimmedRoomId);
      setState((s) => ({
        messages: mergeRestHistoryWithYjsDoc(s.messages, doc),
      }));
    });
  }

  if (offlineFirst && client) {
    void createOfflineSyncController({
      store: offlineOutboxStore,
      createStore: createOfflineOutboxStore,
      eventLog: offlineEventLog,
      createEventLog: createOfflineEventLog,
      send: async (entry) => {
        if (!client) return false;
        try {
          const payload = entry.payload;
          if (client.isAuthenticated()) {
            const serverMessage = await client.createMessage(
              entry.roomId,
              String(payload.content ?? ""),
              (payload.replyTo as number | null | undefined) ?? null,
              (payload.attachments as FluxyChatAttachment[] | undefined) ?? undefined,
              String(payload.clientMessageId ?? entry.id),
              (payload.options as FluxySendMessageOptions | undefined) ?? undefined,
            );
            if (!serverMessage) return false;
            const ackId = String(payload.clientMessageId ?? entry.id);
            setState((s) => ({
              messages: applyServerMessageAck(s.messages, serverMessage, ackId),
            }));
            return true;
          }
          connectionRef?.sendJson({
            type: "message",
            userId: client.userId,
            content: String(payload.content ?? ""),
            clientMessageId: String(payload.clientMessageId ?? entry.id),
            parentId: (payload.replyTo as number | null | undefined) ?? null,
            attachments: (payload.attachments as FluxyChatAttachment[] | undefined) ?? [],
            ...((payload.options as { alsoSendToChannel?: boolean } | undefined)?.alsoSendToChannel
              ? { alsoSendToChannel: true }
              : {}),
          });
          return true;
        } catch {
          return false;
        }
      },
    }).then((sync) => {
      if (!active) return;
      offlineSyncRef = sync;
      offlineSyncCleanup = sync.onStatusChange((syncStatus, pending) => {
        if (!active) return;
        setState({ syncStatus, pendingOutboxCount: pending });
      });
      sync.setConnected(getState().connected);
    });
  }

  void (async () => {
    try {
      if (client.resolveToken) await client.resolveToken();
    } catch {
      /* static JWT clients continue; provider may refresh on auth error */
    }
    void client.getFeatureFlags().catch(() => {});

    if (!active) return;

    connection = client.connectRoom(trimmedRoomId, {
      maxReconnectAttempts: MAX_WS_RECONNECT_ATTEMPTS,
      historyLimit,
      presenceInfo,
      wsCache,
      platform: resolvedPlatform,
      persistentOutbox,
      onSyncStatusChange: persistentOutbox
        ? (status, pending) => {
            if (active) setState({ syncStatus: status, pendingOutboxCount: pending });
          }
        : undefined,
      wsReplay: historyOnConnect ? "connect" : "off",
      replayHistoryOnReconnect: historyOnConnect && replayHistoryOnReconnect,
      onStatusChange: (status) => {
        if (!active || !connection) return;
        if (status === "connected") {
          stopPollingFallback();
          stopSSEFallback();
          offlineSyncRef?.setConnected(true);
          patchConnection({
            connectionStatus: "connected",
            connected: true,
            reconnectAttempt: 0,
            connectionError: null,
            reconnectDelayMs: 0,
          });
          const resume = lastStageJoin.current;
          if (resume) {
            try {
              connection.sendJson({
                type: "stage_join",
                role: resume.role,
                ...(resume.displayName ? { displayName: resume.displayName } : {}),
              });
            } catch {
              /* ignore */
            }
          }
        } else if (status === "connecting") {
          patchConnection({
            connectionStatus: "connecting",
            connected: false,
          });
        } else if (status === "reconnecting") {
          patchConnection({
            connectionStatus: connection.reconnectAttempts > 0 ? "degraded" : "reconnecting",
            connected: false,
            reconnectAttempt: connection.reconnectAttempts,
            reconnectDelayMs: connection.getScheduledReconnectDelayMs(),
          });
        } else if (status === "suspended") {
          patchConnection({
            connectionStatus: "suspended",
            connected: false,
            reconnectAttempt: connection.reconnectAttempts,
            reconnectDelayMs: connection.getScheduledReconnectDelayMs(),
          });
        } else if (status === "failed") {
          offlineSyncRef?.setConnected(false);
          patchConnection({
            connectionStatus: "failed",
            connected: false,
            reconnectAttempt: connection.reconnectAttempts,
          });
        } else if (status === "disconnected") {
          offlineSyncRef?.setConnected(false);
          patchConnection({
            connectionStatus: "disconnected",
            connected: false,
          });
        }
      },
      onAuthError: (err) => {
        if (!active) return;
        patchConnection({
          connectionStatus: "blocked",
          connected: false,
          connectionError: err,
        });
        void (async () => {
          try {
            if (client.resolveToken) await client.resolveToken();
            connection?.reconnectWithFreshCredentials();
          } catch {
            /* provider refresh handles next attempt */
          }
          onRefreshSession?.();
        })();
      },
      onConnectionError: (err) => {
        if (!active || err instanceof FluxyAuthError) return;
        patchConnection({ connectionError: err });
      },
      onReconnectFailed: () => {
        if (!active || !connection) return;
        patchConnection({
          reconnectAttempt: connection.reconnectAttempts,
        });
        if (client.isAuthenticated()) startSSEFallback();
        else startPollingFallback();
      },
    });

    connection.addEventListener("message", (data) => {
      if (active) handleEvent(data);
    });
    if (onAnyEvent) {
      connection.onAnyEvent((data) => {
        if (active) onAnyEvent(data);
      });
    }
    if (onServerEvent) {
      connection.onServerEvent((ev) => {
        if (active) onServerEvent(ev);
      });
    }
    connectionRef = connection;
    if (autoConnect) connection.connect();

    stopTokenRefresh = scheduleSessionTokenRefresh(client, {
      onRefresh: async () => {
        if (!active || !connectionRef) return;
        try {
          if (client.resolveToken) await client.resolveToken();
          connectionRef.reconnectWithFreshCredentials();
          onRefreshSession?.();
        } catch {
          /* provider/onRefreshSession handles recovery */
        }
      },
    });
  })();

  return () => {
    active = false;
    stopCrdtMultiTab?.();
    stopTokenRefresh?.();
    visibilityCleanup?.();
    streamEditBatcher.flush();
    stopPollingFallback();
    stopSSEFallback();
    connection?.close();
    connectionRef = null;
    offlineSyncCleanup?.();
    offlineSyncRef = null;
    cursorBatcher.dispose();
    cursorDispenser.dispose();
    patchConnection({ connectionStatus: "disconnected", connected: false });
  };
}

/** Create store + start session (Vue/Solid/Node — no React). */
export function createFluxyRoomSession(
  options: StartFluxyRoomSessionOptions,
): { store: FluxyRoomStore; stop: () => void } {
  const store = createFluxyRoomStore();
  const stop = startFluxyRoomSession(store, options);
  return { store, stop };
}

