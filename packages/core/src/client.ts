import {
  FluxyRoomConnection,
  fingerprintRoomOptions,
  type FluxyRoomConnectionOptions,
} from "./room-connection";
import { bindFluxyRoom, type FluxyBoundRoom } from "./fluxy-room";
import {
  aggregateClientConnectionStatus,
  createClientConnection,
  type FluxyClientConnection,
  type FluxyClientConnectionListener,
  type FluxyClientConnectionStatus,
} from "./client-connection";
import { FluxyAuthError, FluxyErrorInfo, FluxyNotMemberError, FluxySendError, unableTo } from "./errors";
import { createLogger, type Logger } from "./logger";
import { ChatError, FluxyRateLimitError, ThreadDepthExceededError } from "./structured-errors";
import type { FluxyThreadListQuery, FluxyThreadPage } from "./chat-threads";
import { clampHistoryLimit, sortMessagesChronological } from "./message-history";
import { historyBoundParam } from "./history-bound";
import { normalizeRoomMembers } from "./room-rest";
import { trimTrailingSlashes } from "./url-utils";
import { FluxyClientCredentials, type FluxyTokenSource } from "./client-credentials";
import { applyInboxQuery, type FluxyInboxQuery } from "./inbox-filter";
import { FLUXY_PROTOCOL_INTEGER } from "@fluxy-chat/protocol";
import {
  resolvePlatform,
  type FluxyPlatform,
  type ResolvedFluxyPlatform,
} from "./platform";
import { decodeFluxyJwtPayload } from "./jwt-utils";
import type {
  FluxyComment,
  FluxyCommentThread,
  FluxyCommentThreadMetadata,
} from "./comment-threads";
import type { FluxyFeed, FluxyFeedMessage, FluxyFeedMessageMetadata } from "./room-feeds";
import { FLUXY_SDK_VERSION } from "./version";
import { stampMessageText } from "./message-with";
import { parseReactionSummary } from "./reaction-summary";
import {
  normalizeConfidentialDevices,
  normalizeConfidentialWraps,
  type ConfidentialWrapRecord,
} from "./confidential-room";

export interface FluxyMessageVersion {
  serial: string;
  timestamp: string;
  clientId?: string;
  description?: string;
}

export interface FluxyChatMessage {
  id: number;
  /** Ably `message.serial` — string form of numeric `id` on this kernel. */
  serial?: string;
  /** Ably `Message.text` alias of `content`. */
  text?: string;
  /** Ably `Message.clientId` alias of `userId`. */
  clientId?: string;
  /** Ably `Message.version` — later edits have a greater `serial`. */
  version?: FluxyMessageVersion;
  roomId: string;
  userId: string;
  senderId?: string;
  content: string;
  createdAt: string;
  parentId?: number | null;
  editedAt?: string | null;
  deletedAt?: string | null;
  mentions?: string[];
  preview?: {
    url: string;
    title?: string | null;
    description?: string | null;
    imageUrl?: string | null;
    aiSummary?: string | null;
  };
  attachments?: FluxyChatAttachment[];
  /** True while an agent (or user) is still streaming tokens into this message. */
  streaming?: boolean;
  /** Client-only id for optimistic send dedupe (not stored server-side yet). */
  clientMessageId?: string;
  /** Client-only delivery state for optimistic UI. */
  deliveryStatus?: "pending" | "sent" | "failed";
  deliveryError?: string;
  /** Server ack content differed from optimistic draft (CRDT/offline conflict). */
  deliveryConflict?: boolean;
  /** ISO timestamp when the message self-deletes (ephemeral / TTL). */
  expiresAt?: string | null;
  visibility?: import("./message-template").FluxyMessageVisibility;
  visibleTo?: string[];
  /**
   * Reaction tallies keyed by emoji (e.g. `{ "ðŸ‘": 2 }`). Client-side for now;
   * the Worker does not persist these yet, so the map is assembled by the UI
   * from local interactions. Optional â€” absent means "no reactions".
   */
  reactions?: Record<string, number>;
  poll?: {
    messageId: number;
    question: string;
    allowMultiple: boolean;
    options: Array<{ index: number; text: string; votes: number }>;
    totalVoters: number;
    closed: boolean;
    userVote?: number | null;
  };
  decision?: {
    messageId: number;
    content: string;
    state: "pending" | "decided" | "expired_no_quorum";
    progress: Array<{
      role: string;
      required: number;
      current: number;
      ackedBy: Array<{ userId: string; ackedAt: string }>;
    }>;
    totalRequired: number;
    totalCurrent: number;
    quorumMet: boolean;
    expiresAt: string;
    acks: Array<{ userId: string; role: string; ackedAt: string }>;
  };
  /** Message kind. `text` is the default and is implicit; `voice` is set
   *  by `POST /messages/voice` and carries audio metadata + a possibly
   *  pending transcription. */
  kind?: "text" | "voice";
  /** Public URL (or R2 key path) of the recorded audio. Present when
   *  `kind === "voice"`. */
  audioUrl?: string | null;
  /** MIME type of the recorded audio (e.g. `audio/webm`). */
  audioMimeType?: string | null;
  /** Size in bytes of the recorded audio. */
  audioSizeBytes?: number | null;
  /** Client-measured recording duration in milliseconds. */
  durationMs?: number | null;
  /** Transcript of the audio. Populated asynchronously by the Worker
   *  after the upload; `null` while `transcriptionStatus === "pending"`. */
  transcription?: string | null;
  /** Status of the async transcription job.
   *  - `pending`  : the Worker has the audio, transcription is in flight
   *  - `done`     : `transcription` is populated
   *  - `failed`   : transcription could not be produced (UI may show a
   *                 "transcript unavailable" placeholder) */
  transcriptionStatus?: "pending" | "done" | "failed" | null;
  /** Rich interactive card payload (inline or parsed from content). */
  card?: import("./cards").CardElement;
  /** Stream `quoted_message_id` — citation, not a `parentId` thread. */
  quotedMessageId?: number | null;
  /** Reply posted to the parent's channel as well as the thread. */
  alsoToChannel?: boolean;
  /** Forward provenance (Wave E) copied into `metadata.forwardedFrom`. */
  forwardedFrom?: {
    messageId: number;
    roomId: string;
    roomName: string;
    authorId: string;
  } | null;
  /** Art. 50: who produced this message. Agent inserts set `ai`. */
  participantType?: "human" | "ai";
  /** Signed Art. 50 / EU AI Act machine-readable mark when present. */
  metadata?: {
    participantType?: "human" | "ai";
    aiGenerated?: boolean;
    aiDisclosure?: string;
    firstContactInRoom?: boolean;
    firstContactNotice?: string | null;
    euAiActRiskCategory?: string | null;
    sig?: string | null;
    sigAlg?: string | null;
    [key: string]: unknown;
  };
  /** Ably-style string headers (requestId, source, …). */
  headers?: Record<string, string>;
}

export interface FluxyChatAttachment {
  id?: number;
  /** Attachment category. The known kinds drive rendering (`image`, `file`,
   *  `audio`, `location`); the `string & {}` tail keeps the type open so
   *  callers can pass custom kinds without a cast. */
  kind: "image" | "file" | "audio" | "location" | (string & {});
  url: string;
  name: string;
  sizeBytes?: number;
  contentType?: string;
  /** AI summary of a text-like file attachment (Wave E, best-effort). */
  aiSummary?: string;
  /**
   * Present only on attachments inside a confidential room: `keyWrap`
   * unwraps the per-file key that decrypts the (ciphertext) blob at `url`.
   * Name/size/mime then live inside the sealed message plaintext, never in
   * server-side attachment metadata.
   */
  confidential?: { keyWrap: string };
}

const AUDIO_FILE_SUFFIXES = [".webm", ".m4a", ".mp3", ".wav", ".ogg"];

function fileNameLooksLikeAudio(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  for (const ext of AUDIO_FILE_SUFFIXES) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

function inferAttachmentKind(contentType: string, fileName: string): string {
  const ct = (contentType || "").toLowerCase();
  if (ct.startsWith("image/")) return "image";
  if (ct.startsWith("audio/")) return "audio";
  if (fileNameLooksLikeAudio(fileName)) return "audio";
  return "file";
}

function httpUrlToWebSocketBase(url: string): string {
  if (url.startsWith("https://")) return `wss://${url.slice("https://".length)}`;
  if (url.startsWith("http://")) return `ws://${url.slice("http://".length)}`;
  return url;
}

/** `fc_` is a secret. WS/EventSource cannot send headers, so only `pk_` may go on the query string. */
function putPublishableApiKeyOnUrl(url: URL, apiKey: string | undefined) {
  if (apiKey?.startsWith("pk_")) url.searchParams.set("apiKey", apiKey);
}

export interface FluxyChatRoom {
  id: string;
  type: "dm" | "group" | "public";
  name: string;
  created_at: string;
  unreadCount?: number;
  /** Room encryption mode when the server exposes it: `none` | `server-envelope` | `confidential`. */
  encryptionMode?: string;
}

/** Catch-up metadata from `GET /rooms/:id/unread` (jump-to-first-unread UX). */
export interface FluxyRoomCatchUp {
  unreadCount: number;
  lastReadMessageId: number;
  firstUnreadMessageId: number | null;
  digest?: string | null;
  highlights?: Array<{ index?: number; text?: string; messageId?: number; userId?: string; preview?: string }>;
  messageSampleCount?: number;
}

/** Reaction mood timeline from `GET /rooms/:id/sentiment`. */
export interface FluxyRoomSentiment {
  roomId: string;
  days: number;
  aggregate: {
    mood: "positive" | "negative" | "neutral";
    score: number;
    positive: number;
    negative: number;
    neutral: number;
    total: number;
  };
  timeline: Array<{
    day: string;
    mood: "positive" | "negative" | "neutral";
    score: number;
    positive: number;
    negative: number;
    neutral: number;
    total: number;
    reactions: Record<string, number>;
  }>;
}

/** Room-scoped compose draft synced via member preferences. */
export interface FluxyRoomMessageDraft {
  content: string;
  replyToId: number | null;
  updatedAt: string;
}

export interface FluxyInAppNotification {
  id: number;
  kind: string;
  title: string;
  body?: string | null;
  room_id?: string | null;
  message_id?: number | null;
  read_at?: string | null;
  created_at: string;
}

export interface FluxyInboxMention {
  messageId: number;
  roomId: string;
  roomName: string;
  roomType?: string;
  authorId: string;
  preview: string;
  createdAt: string;
  isUnread: boolean;
}

export interface FluxyInboxRoomEntry {
  roomId: string;
  roomName: string;
  roomType?: string;
  unreadCount: number;
  lastReadMessageId: number;
  firstUnreadMessageId: number | null;
  snoozedUntil?: string | null;
  lastMessage?: {
    messageId: number;
    userId: string;
    preview: string;
    createdAt: string;
  } | null;
}

export interface FluxyInboxFollowUp {
  id: string;
  roomId: string;
  roomName: string;
  messageId?: number | null;
  note?: string | null;
  dueAt?: string | null;
  status: string;
  createdAt: string;
}

export interface FluxyInboxThread {
  threadId: number;
  parentThreadId?: number | null;
  rootThreadId: number;
  roomId: string;
  unreadCount?: number;
  preview?: string;
  lastReplyAt?: string;
}

export interface FluxyOpsInboxTask {
  id: string;
  runId: string;
  stepId: string;
  assignee?: string | null;
  role?: string | null;
  dueAt?: string | null;
}

export interface FluxyInboxSummary {
  mentions: FluxyInboxMention[];
  unreadRooms: FluxyInboxRoomEntry[];
  snoozedRooms: FluxyInboxRoomEntry[];
  followUps: FluxyInboxFollowUp[];
  threads?: FluxyInboxThread[];
  opsTasks?: FluxyOpsInboxTask[];
  counts: {
    mentions: number;
    unreadRooms: number;
    snoozedRooms: number;
    followUps: number;
    threads?: number;
    opsTasks?: number;
  };
}

export interface FluxyAgentTask {
  id: string;
  roomId: string;
  roomName: string;
  roomType?: string | null;
  status: "open" | "claimed" | "resolved" | "cancelled" | string;
  priority: number;
  assigneeUserId?: string | null;
  claimedAt?: string | null;
  slaDueAt: string;
  slaBreached: boolean;
  secondsToSla?: number | null;
  resolvedAt?: string | null;
  disposition?: string | null;
  note?: string | null;
  triggerSource: string;
  createdByUserId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FluxyAgentQueueSummary {
  tasks: FluxyAgentTask[];
  counts: {
    total: number;
    open: number;
    claimed: number;
    slaBreached: number;
  };
  slaMinutes: number;
}

export interface FluxyAgentDisposition {
  code: string;
  label: string;
}

export interface FluxyCustomDomain {
  id: string;
  projectId: string;
  hostname: string;
  defaultRoomId?: string | null;
  brandName?: string | null;
  brandLogoUrl?: string | null;
  allowedOrigins?: string[];
  status: "pending" | "active" | "disabled" | string;
  verifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FluxyPublicHostConfig {
  configured: boolean;
  projectId?: string;
  hostname?: string;
  defaultRoomId?: string | null;
  brand?: { name?: string | null; logoUrl?: string | null };
}

export interface FluxyClientFeatureFlags {
  flags: {
    voice_messages: boolean;
    reply_suggestions: boolean;
    embed_widget: boolean;
    reconnect_backoff_fluxy: boolean;
  };
  flagship: boolean;
  reconnectBackoff: { baseBackoffMs: number; maxBackoffMs: number };
}

export interface FluxyEmbedTheme {
  primaryColor: string;
  position: "bottom-right" | "bottom-left" | string;
}

export interface FluxyEmbedProactiveTrigger {
  id?: string;
  enabled?: boolean;
  urlPattern?: string;
  dwellSeconds?: number;
  message?: string;
  autoOpen?: boolean;
}

export interface FluxyEmbedConfig {
  projectId: string;
  enabled: boolean;
  defaultRoomId?: string | null;
  allowedOrigins: string[];
  zIndex: number;
  launcherTitle: string;
  theme: FluxyEmbedTheme;
  proactiveTriggers?: FluxyEmbedProactiveTrigger[];
  createdAt: string;
  updatedAt: string;
}

export interface FluxyQuietHoursPreferences {
  enabled: boolean;
  timezone: string;
  quietStart: string;
  quietEnd: string;
  batchPush: boolean;
  batchInApp: boolean;
  updatedAt: string | null;
}

export interface FluxyPublicEmbedConfig {
  enabled: boolean;
  reason?: string;
  projectId?: string;
  defaultRoomId?: string | null;
  zIndex?: number;
  launcherTitle?: string;
  theme?: FluxyEmbedTheme;
  proactiveTriggers?: FluxyEmbedProactiveTrigger[];
  readOnly?: boolean;
  scriptUrl?: string;
  framePath?: string;
}

export interface FluxyRoomHandoffState {
  status: string;
  active: boolean;
  handoffId?: string | null;
  agentId?: string | null;
  agentTaskId?: string | null;
  handedOffByUserId?: string | null;
  handedOffAt?: string | null;
  contextSummary?: string | null;
  disposition?: string | null;
  resolvedAt?: string | null;
}

export interface FluxyRoomMember {
  userId: string;
  role: string;
  joined_at?: string;
  joinedAt?: string;
  notifyEnabled?: boolean;
  preferences?: Record<string, unknown>;
}

export interface FetchMessagesOptions {
  limit?: number;
  /** ISO `createdAt` cursor  returns messages older than this timestamp. */
  before?: string;
  /** Inclusive lower bound (ISO or epoch ms). Ably history `start`. */
  after?: string;
  start?: string | number;
  /** Exclusive upper bound (ISO or epoch ms). Ably history `end`. */
  end?: string | number;
  /** Rewind-lite: messages with `id` greater than this serial (numeric id). */
  fromSerial?: string | number;
  /** Page older: messages with `id` less than this serial. */
  beforeSerial?: string | number;
  /** Direct replies to this message id (chat thread lens). */
  parentId?: number;
}

export interface FluxyChatToolDefinition {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export interface FluxyChatAgent {
  id: string;
  projectId: string;
  name: string;
  handle?: string | null;
  provider?: string | null;
  model?: string | null;
  capabilities?: string[];
  config?: Record<string, unknown> | null;
  systemPrompt?: string | null;
  contextFetchUrl?: string | null;
  toolExecuteUrl?: string | null;
  toolsSchema?: FluxyChatToolDefinition[] | null;
  rateLimitRpm?: number | null;
  createdAt?: string;
}

export interface FluxyChatToolCall {
  id: string;
  name: string;
  arguments: string;
  success?: boolean;
  result?: unknown;
  error?: string;
}

export interface FluxyChatAgentRun {
  id: string;
  status: "queued" | "completed" | "failed" | "interrupted";
  latency_ms?: number;
  input_tokens?: number;
  output_tokens?: number;
  estimated_cost?: number;
  error?: string | null;
  room_id?: string | null;
  /** Present on REST run rows and stamped on live `agentRun` frames by the Worker. */
  agent_id?: string | null;
  agentId?: string | null;
  agentHandle?: string | null;
  tool_calls?: FluxyChatToolCall[];
  context_fetched?: boolean;
  iterations?: number;
  interrupts?: Array<Record<string, unknown>>;
  created_at: string;
}
/** Query params for `FluxyChatClient.connect()`. */
export interface FluxyWebSocketConnectOptions {
  /** Skip server history snapshot on connect (default: send snapshot). */
  replay?: "connect" | "off";
  /** Cap for WS history/replay snapshot (default server: 50, max 500). */
  replayLimit?: number;
  /** Optional presence profile sent on WS connect (`presenceInfo` query param). */
  presenceInfo?: Record<string, unknown>;
  /** Request Pusher-style cache snapshot on connect (`cache=1` query param). */
  cache?: "on" | "off";
  /**
   * Spectator socket: receive room events, cannot publish.
   * Query `readonly=1`. JWT roles `spectator` / `viewer` / `readonly` also force this.
   */
  readonly?: boolean;
}

/** Single member in a `FluxyRoomLive.members` snapshot. */
export interface FluxyRoomLiveMember {
  userId: string;
  userInfo?: Record<string, unknown>;
}

/** REST snapshot of a room's live presence (Pusher-style channel stats + members). */
export interface FluxyRoomLive {
  roomId: string;
  shardCount: number;
  occupied: boolean;
  subscriptionCount: number;
  userCount: number;
  online: number;
  users: string[];
  members: FluxyRoomLiveMember[];
  socketIds: string[];
  /** Last live cursor per user from the Room DO. */
  cursors: Array<Record<string, unknown>>;
  /** In-memory cursor trail from the Room DO (cap 200). */
  cursorHistory: Array<Record<string, unknown>>;
}

export type FluxyChatEvent =
  | { type: "history"; messages: FluxyChatMessage[]; reactions?: Record<number, Record<string, number>> }
  | { type: "replay"; messages: FluxyChatMessage[]; reactions?: Record<number, Record<string, number>> }
  | {
      type: "streamState";
      messageId: number;
      roomId: string;
      userId: string;
      content: string;
      createdAt: string;
      parentId?: number | null;
      streaming: boolean;
      requestId?: string;
    }
  | ({ type: "message" } & FluxyChatMessage)
  | {
      /** Patch event for a previously broadcast message. Used for
       *  asynchronous enrichments (e.g. voice message transcription
       *  arriving after the upload has already been announced). The
       *  client should merge the fields into the existing message in
       *  its store, keyed by `id` + `roomId`. */
      type: "message_updated";
      id: number;
      roomId: string;
      kind?: "text" | "voice";
      transcription?: string | null;
      transcriptionStatus?: "pending" | "done" | "failed" | null;
      transcriptionModel?: string;
    }
  | {
      type: "poll_updated";
      roomId: string;
      messageId: number;
      poll: NonNullable<FluxyChatMessage["poll"]>;
    }
  | {
      type: "decision_updated";
      roomId: string;
      messageId: number;
      userId?: string;
      decision: {
        messageId: number;
        content: string;
        state: "pending" | "decided" | "expired_no_quorum";
        progress: Array<{
          role: string;
          required: number;
          current: number;
          ackedBy: Array<{ userId: string; ackedAt: string }>;
        }>;
        totalRequired: number;
        totalCurrent: number;
        quorumMet: boolean;
        expiresAt: string;
        acks: Array<{ userId: string; role: string; ackedAt: string }>;
      };
    }
  | {
      type: "edit";
      id: number;
      roomId: string;
      userId: string;
      content: string;
      editedAt: string;
      streaming?: boolean;
    }
  | {
      type: "stream";
      op: "started";
      id: number;
      roomId: string;
      requestId?: string;
    }
  | {
      type: "reaction";
      roomId: string;
      userId: string;
      messageId: number;
      emoji: string;
      op: "add" | "remove";
    }
  | {
      type: "read";
      roomId: string;
      userId: string;
      messageId: number;
      createdAt: string;
    }
  | {
      type: "delete";
      id: number;
      /** Some clients/tests send `messageId` instead of `id`. */
      messageId?: number;
      roomId: string;
      userId: string;
      deletedAt: string;
      hard?: boolean;
    }
  | {
      type: "message_expired";
      id: number;
      roomId: string;
      userId: string;
      expiredAt: string;
      deletedAt?: string;
    }
  | {
      type: "typing";
      userId: string;
      isTyping: boolean;
      intent?: import("./message-template").FluxyPresenceIntent;
      /** Stream `keystroke(parent_id)` — null/absent is the room transcript. */
      parentId?: number | null;
    }
  | {
      type: "cursor";
      userId: string;
      roomId?: string;
      x: number;
      y: number;
      pointer?: "mouse" | "touch";
      color?: string;
      label?: string;
      ts?: number;
    }
  | {
      type: "presence_patch";
      userId: string;
      roomId?: string;
      data: import("./presence-patch").FluxyPresence;
      ts?: number;
    }
  | {
      type: "subscription_succeeded";
      roomId: string;
      socketId?: string;
      subscriptionCount: number;
      kind?: "detailed" | "aggregate";
      count?: number;
      members: Array<{ userId: string; userInfo?: Record<string, unknown> }>;
      derived?: Record<string, unknown>;
      derivedSeq?: number;
      /** Last-known per-agent statuses from the Room DO (late-joiner snapshot). */
      agentStatuses?: import("./room-store").FluxyAgentStatusSnapshot;
    }
  | {
      type: "derived";
      roomId?: string;
      userId?: string;
      state: Record<string, unknown>;
      seq?: number;
    }
  | {
      type: "subscription_count";
      roomId: string;
      subscriptionCount: number;
    }
  | {
      type: "occupancy";
      roomId: string;
      connections: number;
      presenceMembers: number;
    }
  | {
      type: "lock";
      roomId?: string;
      lockId?: string;
      owner?: string | null;
      expiresAt?: number;
      held?: boolean;
      acquired?: boolean;
      snapshot?: boolean;
      attributes?: Record<string, string | number | boolean>;
      locks?: Array<{
        lockId: string;
        owner: string;
        expiresAt: number;
        held?: boolean;
        attributes?: Record<string, string | number | boolean>;
      }>;
    }
  | {
      type: "room_reaction";
      roomId?: string;
      userId: string;
      name: string;
      ts?: number;
      metadata?: Record<string, unknown>;
      headers?: Record<string, string>;
    }
  | {
      type: "member_joined";
      roomId: string;
      userId: string;
      userInfo?: Record<string, unknown>;
    }
  | { type: "member_left"; roomId: string; userId: string; data?: import("./presence-patch").FluxyPresence }
  | { type: "member_removed"; roomId: string; userId: string }
  | {
      type: "client_event";
      roomId: string;
      userId: string;
      eventName: string;
      data: unknown;
    }
  | import("@fluxy-chat/protocol").LocationUpdateInbound
  | import("@fluxy-chat/protocol").LocationSnapshotInbound
  | import("@fluxy-chat/protocol").LocationTrackEndedInbound
  | { type: "agentTyping"; agentId: string; isTyping: boolean }
  | {
      type: "tool_call";
      runId: string;
      agentId: string;
      toolCallId: string;
      name: string;
      arguments?: string;
      parentRunId?: string | null;
      parentToolCallId?: string | null;
      nestDepth?: number;
    }
  | {
      type: "tool_result";
      runId: string;
      agentId: string;
      toolCallId: string;
      name: string;
      result?: unknown;
      parentRunId?: string | null;
      parentToolCallId?: string | null;
      nestDepth?: number;
    }
  | {
      type: "tool_error";
      runId: string;
      agentId: string;
      toolCallId: string;
      name: string;
      error?: string;
      parentRunId?: string | null;
      parentToolCallId?: string | null;
      nestDepth?: number;
    }
  | {
      type: "approval_request";
      approvalId: string;
      runId: string;
      agentId: string;
      toolCallId: string;
      name: string;
      input: Record<string, unknown>;
      reason?: string;
      expiresAt?: string;
    }
  | {
      /** Room timeline frame broadcast when a tool call needs human approval (HITL / askHuman). */
      type: "approval_requested";
      roomId?: string;
      runId: string;
      agentId: string;
      approvalRequestId?: string;
      toolCallId?: string;
      toolName?: string;
      name?: string;
      arguments?: string;
      currentApproverId?: string | null;
      approvalChainSnapshot?: unknown;
    }
  | {
      type: "approval_decision";
      approvalId: string;
      runId: string;
      agentId?: string;
      toolCallId: string;
      status: "approved" | "denied" | "expired" | "cancelled";
      decidedBy?: string;
      note?: string;
    }
  | { type: "agentRun"; run: FluxyChatAgentRun; agentId?: string; agentHandle?: string | null }
  | {
      type: "agent_step";
      roomId: string;
      sessionId?: string;
      step: import("./agent-debate").AgentDebateStep;
    }
  | {
      type: "stage_updated";
      roomId: string;
      stage: import("./voice-stage").VoiceStageSnapshot;
    }
  | { type: "active_speaker"; roomId: string; userId: string | null }
  | {
      type: "presence";
      online: number;
      kind?: "detailed" | "aggregate";
      count?: number;
      users?: string[];
      members?: Array<{ userId: string; userInfo?: Record<string, unknown> }>;
    }
  | {
      type: "cache_snapshot";
      roomId: string;
      event: Record<string, unknown>;
      cachedAt: string;
    }
  | {
      type: "server_event";
      roomId: string;
      name: string;
      data: unknown;
      userId?: string;
    }
  | {
      type: "user_event";
      userId: string;
      name: string;
      data: unknown;
      at?: string;
      roomId?: string;
    }
  | {
      type: "user_subscription_succeeded";
      userId: string;
      socketId?: string;
      connectionCount: number;
    }
  | {
      type: "state_change";
      roomId: string;
      previous: import("./room-connection").FluxyRoomConnectionStatus;
      current: import("./room-connection").FluxyRoomConnectionStatus;
      error?: string;
      retryIn?: number;
    }
  | {
      type: "discontinuity";
      roomId: string;
      code: number;
      expectedSeq: number;
      receivedSeq: number;
    }
  | { type: "error"; message: string };

/**
 * The room connection specialized for this client's event union.
 * (The SDK's `FluxyChatRoomConnection` is an alias of this specialization.)
 */
export type FluxyChatRoomConnection = FluxyRoomConnection<
  FluxyChatEvent,
  FluxyChatClient
>;

export interface FluxySignInResponse {
  token: string;
  expiresIn: number;
  claims: { sub: string; tid: string; roles: string[] };
  signin: true;
  userId: string;
  projectId: string;
  userChannel: {
    websocketPath: string;
    inboxWebsocketPath?: string;
    eventsPath: string;
  };
}

export interface FluxyChatClientOptions {
  baseUrl: string;
  userId: string;
  apiKey?: string;
  /**
   * Browser-safe project key (`pk_…`). Same header as apiKey. Cannot mint member JWTs
   * (`POST /auth/token` / `signIn`). Use for guest-session and anonymous tokens.
   */
  publishableKey?: string;
  /**
   * Optional JWT for authenticated REST calls (POST /messages, reactions, read, reports, etc).
   * When provided, the SDK will prefer REST for writes and use WebSocket mainly for realtime updates.
   * Omit with `apiKey` to enable anonymous auto-mint via POST /tokens/anonymous (Portal-style).
   */
  token?: FluxyTokenSource;
  /**
   * Use partysocket auto-reconnect for room/user WebSockets (default false).
   * The core has no partysocket dependency: pass a partysocket-backed
   * `socketFactory` (from `@fluxy-chat/sdk`) to get it.
   */
  usePartySocket?: boolean;
  /**
   * Creates room/user WebSockets. Defaults to `platform.createWebSocket`
   * (browser global, or the React Native global WebSocket).
   */
  socketFactory?: (url: string) => WebSocket;
  /** Platform adapter (storage, WebSocket, crypto). Defaults to browser globals. */
  platform?: FluxyPlatform;
  /** Ably `ChatClient` logger. Default level `error`. */
  logger?: import("./logger").Logger;
  logLevel?: import("./logger").FluxyLogLevel;
  /** Per-request timeout in milliseconds for REST calls (default 30000). */
  timeoutMs?: number;
  /** Retries for REST calls failing with 429, 5xx or a network error (default 2). */
  maxRetries?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_REQUEST_MAX_RETRIES = 2;
const MAX_RETRY_BACKOFF_MS = 8_000;

function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function retryBackoffMs(attempt: number): number {
  const cap = Math.min(MAX_RETRY_BACKOFF_MS, 250 * 2 ** attempt);
  return cap / 2 + Math.random() * (cap / 2);
}

function waitForRetry(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("aborted"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * `AbortSignal.timeout`/`AbortSignal.any` are not available on Hermes.
 * One controller aborted by whichever comes first, with cleanup of both.
 */
function linkedTimeoutSignal(
  timeoutMs: number,
  callerSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`request timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  const onAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason);
    else callerSignal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onAbort);
    },
  };
}

/**
 * fetch with a per-attempt timeout and bounded retries.
 * Retries only 429/5xx responses and network errors, honoring Retry-After.
 */
async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  options?: { timeoutMs?: number; maxRetries?: number },
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const maxRetries = Math.max(0, options?.maxRetries ?? DEFAULT_REQUEST_MAX_RETRIES);
  const callerSignal = init?.signal ?? undefined;
  for (let attempt = 0; ; attempt++) {
    const { signal, cleanup } = linkedTimeoutSignal(timeoutMs, callerSignal);
    try {
      const res = await fetch(url, { ...init, signal });
      if ((res.status !== 429 && res.status < 500) || attempt >= maxRetries) return res;
      const delay = retryAfterMs(res.headers.get("Retry-After")) ?? retryBackoffMs(attempt);
      await res.body?.cancel().catch(() => undefined);
      await waitForRetry(delay, callerSignal);
    } catch (error) {
      if (callerSignal?.aborted || signal.aborted || attempt >= maxRetries) throw error;
      await waitForRetry(retryBackoffMs(attempt), callerSignal);
    } finally {
      cleanup();
    }
  }
}

async function rememberPublicGuestKey(
  baseUrl: string,
  roomId: string,
  explicit?: string,
  platform: ResolvedFluxyPlatform = resolvePlatform(),
): Promise<string | undefined> {
  if (explicit && /^[A-Za-z0-9_-]{16,128}$/.test(explicit)) return explicit;
  const generate = (): string => {
    const randomUUID = platform.crypto?.randomUUID;
    if (randomUUID) {
      return (
        randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "").slice(0, 8)
      );
    }
    return `${Date.now()}${Math.random().toString(36).slice(2, 18)}`;
  };
  const storage = platform.storage;
  if (!storage) return generate();
  const storageKey = `fluxy.guestKey.${baseUrl}.${roomId}`;
  let existing = await storage.getItem(storageKey);
  if (!existing || !/^[A-Za-z0-9_-]{16,128}$/.test(existing)) {
    existing = generate();
    await storage.setItem(storageKey, existing);
  }
  return existing;
}

// Wave E — chat core additions.
export interface FluxySavedMessage {
  messageId: number;
  roomId: string;
  roomName: string;
  authorId: string;
  preview: string;
  createdAt: string;
  savedAt: string;
}

export interface FluxyUserGroup {
  id: string;
  name: string;
  createdAt?: string;
  memberIds: string[];
}

export interface FluxyRoomFolder {
  id: string;
  name: string;
  position: number;
  roomIds: string[];
}

export interface FluxyNotificationKeyword {
  word: string;
  createdAt: string;
}

export interface FluxyCustomEmoji {
  id: string;
  name: string;
  imageUrl: string;
  createdBy?: string | null;
  createdAt?: string;
}

export interface FluxyRoomBookmark {
  id: string;
  roomId?: string;
  label: string;
  url: string;
  position: number;
  createdBy?: string | null;
  createdAt?: string;
}

export class FluxyChatClient {
  private baseUrl: string;
  private _userId: string;
  readonly apiKey?: string;
  private readonly credentials: FluxyClientCredentials | null;
  private readonly usePartySocket: boolean;
  private readonly socketFactory?: (url: string) => WebSocket;
  private readonly platform: ResolvedFluxyPlatform;
  private readonly roomConnections = new Map<string, FluxyChatRoomConnection>();
  private readonly roomOptionFingerprints = new Map<string, string>();
  private readonly roomReleases = new Map<string, Promise<void>>();
  private readonly roomConnectionUnsubs = new Map<string, () => void>();
  private readonly clientConnectionListeners = new Set<FluxyClientConnectionListener>();
  private lastClientConnectionStatus: FluxyClientConnectionStatus = "initialized";
  private roomsDisposed = false;
  private readonly _logger: Logger;
  private readonly _logLevel: import("./logger").FluxyLogLevel;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(options: FluxyChatClientOptions) {
    this.baseUrl = trimTrailingSlashes(options.baseUrl);
    this._userId = options.userId;
    this.apiKey = options.publishableKey ?? options.apiKey;
    this.usePartySocket = options.usePartySocket ?? false;
    this.socketFactory = options.socketFactory;
    this.platform = resolvePlatform(options.platform);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_REQUEST_MAX_RETRIES);
    this._logLevel = options.logLevel ?? "error";
    this._logger =
      options.logger ?? createLogger({ prefix: "fluxy", logLevel: this._logLevel });
    if (this.apiKey) {
      this.credentials = new FluxyClientCredentials({
        baseUrl: this.baseUrl,
        apiKey: this.apiKey,
        token: options.token,
      });
    } else {
      this.credentials = null;
      if (typeof options.token === "string") {
        this._cachedToken = options.token;
      }
    }
  }

  private _cachedToken: string | undefined;

  /** Current bearer token (may be undefined until {@link resolveToken}). */
  get token(): string | undefined {
    return this.credentials?.getCachedToken() ?? this._cachedToken;
  }

  /** Effective user id (JWT `sub` after anonymous mint when applicable). */
  get userId(): string {
    return this.credentials?.getResolvedUserId(this._userId) ?? this._userId;
  }

  /** Ably `chatClient.clientId`. */
  get clientId(): string {
    return this.userId;
  }

  /** Ably `chatClient.logger`. */
  get logger(): Logger {
    return this._logger;
  }

  /** Ably `chatClient.clientOptions` — no secrets. */
  get clientOptions(): { logLevel: import("./logger").FluxyLogLevel } {
    return { logLevel: this._logLevel };
  }

  /** Ably chat-js `VERSION`. */
  get version(): string {
    return FLUXY_SDK_VERSION;
  }

  /** Ably `chatClient.realtime` aliases the connection facade. */
  get realtime(): FluxyClientConnection {
    return this.connection;
  }

  /** Ably `chatClient.connection` — aggregate of tracked room sockets. */
  get connection(): FluxyClientConnection {
    const client = this;
    return createClientConnection({
      status: () => client.clientConnectionStatus(),
      error: () => client.clientConnectionError(),
      subscribe: (listener) => {
        client.clientConnectionListeners.add(listener);
        return () => {
          client.clientConnectionListeners.delete(listener);
        };
      },
      ping: () => client.pingConnectedRoom(),
    });
  }

  private clientConnectionStatus(): FluxyClientConnectionStatus {
    return aggregateClientConnectionStatus(this.roomConnections.values(), this.roomsDisposed);
  }

  private clientConnectionError(): Error | undefined {
    for (const room of this.roomConnections.values()) {
      const err = room.getLastError();
      if (err) return err;
    }
    return undefined;
  }

  private emitClientConnectionChange(error?: Error): void {
    const current = this.clientConnectionStatus();
    if (current === this.lastClientConnectionStatus && !error) return;
    const change = {
      current,
      previous: this.lastClientConnectionStatus,
      ...(error ? { error } : {}),
    };
    this.lastClientConnectionStatus = current;
    for (const listener of this.clientConnectionListeners) {
      try {
        listener(change);
      } catch {
        /* ignore */
      }
    }
  }

  private async pingConnectedRoom(): Promise<number> {
    for (const room of this.roomConnections.values()) {
      if (room.connectionStatus === "connected") return room.ping();
    }
    throw new FluxySendError("unable to ping; no connected room");
  }

  private watchRoomConnection(id: string, connection: FluxyChatRoomConnection): void {
    const previous = this.roomConnectionUnsubs.get(id);
    if (typeof previous === "function") previous();
    const off = connection.onConnectionStatus(() => {
      this.emitClientConnectionChange(connection.getLastError() ?? undefined);
    });
    this.roomConnectionUnsubs.set(id, off);
    this.emitClientConnectionChange();
  }

  isAuthenticated(): boolean {
    if (this.token) return true;
    return Boolean(this.apiKey && this.credentials?.managed);
  }

  /** True when the SDK auto-mints anonymous credentials (apiKey, no user token). */
  isAnonymous(): boolean {
    return Boolean(this.credentials?.managed && this.token);
  }

  /** Resolve bearer token (mints anonymous JWT when configured). */
  async resolveToken(): Promise<string | undefined> {
    if (this.credentials) {
      const token = await this.credentials.resolve();
      const sub = decodeFluxyJwtPayload(token).sub;
      if (sub) this._userId = sub;
      return token;
    }
    return this._cachedToken;
  }

  /**
   * Replace session token (login/logout). Returns true when identity changed —
   * active connections should reconnect.
   */
  setToken(next: FluxyTokenSource | undefined): boolean {
    if (this.credentials) {
      const changed = this.credentials.setToken(next);
      const sub = this.token ? decodeFluxyJwtPayload(this.token).sub : undefined;
      if (sub) this._userId = sub;
      return changed;
    }
    const prev = this._cachedToken;
    if (typeof next === "string") this._cachedToken = next;
    else if (next === undefined) this._cachedToken = undefined;
    else this._cachedToken = undefined;
    const nextSub = typeof next === "string" ? decodeFluxyJwtPayload(next).sub : undefined;
    return decodeFluxyJwtPayload(prev ?? "").sub !== nextSub;
  }

  /** Alias of `setToken` — login, logout, or JWT refresh without recreating the client. */
  updateToken(next: FluxyTokenSource | undefined): boolean {
    return this.setToken(next);
  }

  /** Expire cached anonymous token so the next resolve re-mints (stable anonId). */
  invalidateCredential(): void {
    this.credentials?.invalidate();
  }

  /** Fetch public guest anti-spam config (Turnstile site key, rate limits). */
  static async fetchPublicGuestHardening(baseUrl: string): Promise<{
    ok: boolean;
    publicGuestEnabled: boolean;
    readOnlyGuest: boolean;
    rateLimitPerMinute: number;
    turnstile: {
      configured: boolean;
      required: boolean;
      siteKey: string | null;
    };
  }> {
    const url = new URL("/public/guest-hardening", trimTrailingSlashes(baseUrl));
    const res = await fetchWithRetry(url.toString());
    if (!res.ok) throw new Error(`Failed to fetch guest hardening config: ${res.status}`);
    return res.json();
  }

  /** Join a public room without an account (P10-SB6). No API key required. */
  static async joinPublicRoomAsGuest(
    baseUrl: string,
    roomId: string,
    opts?: {
      displayName?: string;
      turnstileToken?: string;
      guestKey?: string;
      publishableKey?: string;
      shareToken?: string;
      /** Where the stable guest key is persisted. Defaults to browser localStorage. */
      platform?: FluxyPlatform;
    },
  ): Promise<{
    token: string;
    userId: string;
    roomId: string;
    projectId: string;
    expiresIn: number;
    readOnly: boolean;
  }> {
    const guestKey = await rememberPublicGuestKey(
      baseUrl,
      roomId,
      opts?.guestKey,
      resolvePlatform(opts?.platform),
    );
    const url = new URL(
      `/public/rooms/${encodeURIComponent(roomId)}/guest-session`,
      trimTrailingSlashes(baseUrl),
    );
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (opts?.publishableKey) headers["X-Fluxy-Api-Key"] = opts.publishableKey;
    const res = await fetchWithRetry(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        displayName: opts?.displayName,
        turnstileToken: opts?.turnstileToken,
        guestKey,
        shareToken: opts?.shareToken,
      }),
    });
    if (!res.ok) throw new Error(`Failed to join public room as guest: ${res.status}`);
    return res.json();
  }

  /**
   * Claim a guest identity into this account (nakama-style linking).
   *
   * The guest token proves ownership; the target account comes from this
   * client's credentials. Room memberships move over — the guest role upgrades
   * to `member`. Message authorship and read markers stay under the guest user
   * id.
   */
  async linkGuestAccount(guestToken: string): Promise<{
    ok: true;
    guestUserId: string;
    targetUserId: string;
    roomsTransferred: number;
    roomsAlreadyMember: number;
  }> {
    const res = await this.request(new URL("/tokens/link-guest", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ guestToken }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof body.error === "string"
          ? body.error
          : `linkGuestAccount failed: ${res.status}`,
      );
    }
    return body as {
      ok: true;
      guestUserId: string;
      targetUserId: string;
      roomsTransferred: number;
      roomsAlreadyMember: number;
    };
  }

  private authHeaders(): HeadersInit | undefined {
    if (this.token) {
      return {
        Authorization: `Bearer ${this.token}`,
      };
    }
    if (this.apiKey) {
      return {
        "X-Fluxy-Api-Key": this.apiKey,
      };
    }
    return undefined;
  }

  /** fetch a REST URL with this client's timeout and retry policy. */
  private request(url: string, init?: RequestInit): Promise<Response> {
    return fetchWithRetry(url, init, { timeoutMs: this.timeoutMs, maxRetries: this.maxRetries });
  }

  /**
   * Bearer token for authenticated endpoints, or a FluxyAuthError.
   * Methods that need auth call this instead of silently returning null/[]/false.
   */
  private requireToken(
    message = "Authentication required: this method needs a JWT token.",
  ): string {
    const token = this.token;
    if (!token) throw new FluxyAuthError(message);
    return token;
  }

  /** Room/user socket from the injected factory, else the platform WebSocket. */
  private openSocket(url: string): WebSocket {
    if (this.socketFactory) return this.socketFactory(url);
    if (this.platform.createWebSocket) return this.platform.createWebSocket(url);
    throw new Error(
      "No WebSocket implementation: pass FluxyChatClientOptions.socketFactory or FluxyPlatform.createWebSocket",
    );
  }

  /**
   * Open a room WebSocket.
   *
   * SECURITY (SDK-1): the browser `WebSocket` API cannot send custom
   * headers, so the JWT is passed as the `token` query parameter. URLs
   * (including query strings) can be captured in reverse-proxy / CDN /
   * Cloudflare access logs and browser history. Mitigations:
   *   - Mint short-lived tokens (the Worker enforces `exp`).
   *   - Prefer dedicated, single-use connection tickets for the WS
   *     handshake instead of a long-lived session JWT where possible.
   * The same limitation applies to `connectSSE()` (EventSource).
   */
  connect(roomId: string, options?: FluxyWebSocketConnectOptions): WebSocket {
    const wsBase = httpUrlToWebSocketBase(this.baseUrl);
    const url = new URL(
      `/ws/room/${encodeURIComponent(roomId)}`,
      wsBase.endsWith("/") ? wsBase : `${wsBase}/`
    );
    putPublishableApiKeyOnUrl(url, this.apiKey);
    if (this.token) {
      url.searchParams.set("token", this.token);
    }
    url.searchParams.set("userId", this.userId);
    url.searchParams.set("protocol", String(FLUXY_PROTOCOL_INTEGER));
    if (options?.replay === "off") {
      url.searchParams.set("replay", "off");
    } else {
      if (options?.replay === "connect") {
        url.searchParams.set("replay", "connect");
      }
      if (options?.replayLimit != null && Number.isFinite(options.replayLimit)) {
        url.searchParams.set(
          "replayLimit",
          String(Math.max(1, Math.floor(options.replayLimit))),
        );
      }
    }
    if (options?.presenceInfo && Object.keys(options.presenceInfo).length) {
      url.searchParams.set("presenceInfo", JSON.stringify(options.presenceInfo));
    }
    if (options?.cache === "on") {
      url.searchParams.set("cache", "1");
    }
    if (options?.readonly) {
      url.searchParams.set("readonly", "1");
    }
    return this.openSocket(url.toString());
  }

  /**
   * Resilient room WebSocket with typed errors, exponential backoff reconnect,
   * and optional REST history replay after reconnect.
   */
  private assertRoomsAvailable(operation = "get room"): void {
    if (this.roomsDisposed) {
      throw new FluxyErrorInfo({
        identifier: "resource_disposed",
        operation,
        reason: "rooms instance has been disposed",
      });
    }
  }

  connectRoom(roomId: string, options?: FluxyRoomConnectionOptions): FluxyChatRoomConnection {
    this.assertRoomsAvailable();
    const id = roomId.trim();
    const fingerprint = fingerprintRoomOptions(options);
    const existing = this.roomConnections.get(id);
    if (existing) {
      const previous = this.roomOptionFingerprints.get(id);
      if (fingerprint && previous && fingerprint !== previous) {
        throw new Error(unableTo("get room", "options differ"));
      }
      return existing;
    }
    const connection = new FluxyRoomConnection<FluxyChatEvent, FluxyChatClient>(this, id, {
      usePartySocket: this.usePartySocket,
      ...options,
    });
    this.roomConnections.set(id, connection);
    if (fingerprint) this.roomOptionFingerprints.set(id, fingerprint);
    this.watchRoomConnection(id, connection);
    return connection;
  }

  /** CHA-GP3-style room bag: attach/detach, occupancy, shared connection. */
  room(roomId: string, options?: FluxyRoomConnectionOptions): FluxyBoundRoom {
    return bindFluxyRoom(roomId, this.connectRoom(roomId, options));
  }

  /** Ably `chatClient.rooms.get` / `release` (Promise, same bag as `room()`). */
  get rooms() {
    const client = this;
    return {
      get: async (name: string, options?: FluxyRoomConnectionOptions) => {
        client.assertRoomsAvailable();
        const id = name.trim();
        const releasing = client.roomReleases.get(id);
        if (releasing) await releasing;
        client.assertRoomsAvailable();
        return client.room(name, options);
      },
      release: (name: string) => client.releaseRoom(name),
      dispose: async () => {
        client.close();
      },
      get count() {
        return client.roomConnections.size;
      },
      exists: async (name: string) => {
        client.assertRoomsAvailable();
        const id = name.trim();
        if (!id) return false;
        if (client.roomConnections.has(id)) return true;
        try {
          await client.getRoomLive(id);
          return true;
        } catch {
          return false;
        }
      },
    };
  }

  releaseRoom(roomId: string): Promise<void> {
    const id = roomId.trim();
    const ongoing = this.roomReleases.get(id);
    const connection = this.roomConnections.get(id);
    if (!connection) return ongoing ?? Promise.resolve();
    this.roomConnections.delete(id);
    this.roomOptionFingerprints.delete(id);
    this.roomConnectionUnsubs.get(id)?.();
    this.roomConnectionUnsubs.delete(id);
    const done = Promise.resolve().then(() => {
      connection.close();
      this.emitClientConnectionChange();
    });
    this.roomReleases.set(id, done);
    return done.finally(() => {
      if (this.roomReleases.get(id) === done) this.roomReleases.delete(id);
    });
  }

  /** Close every tracked room socket (ChatClient.dispose). */
  close(): void {
    this.roomsDisposed = true;
    for (const off of this.roomConnectionUnsubs.values()) off();
    this.roomConnectionUnsubs.clear();
    for (const connection of this.roomConnections.values()) {
      connection.close();
    }
    this.roomConnections.clear();
    this.roomOptionFingerprints.clear();
    this.roomReleases.clear();
    this.emitClientConnectionChange();
  }

  /** Ably `ChatClient.dispose` — same as `close()`, returns a Promise. */
  dispose(): Promise<void> {
    this.close();
    return Promise.resolve();
  }

  /**
   * REST snapshot of who's connected in a room right now (Portal-style
   * `getParticipants()`). Aggregated across shards for supergroup rooms
   * (P10-SB8). Returns `members: [{ userId, userInfo }]` plus occupancy stats.
   */
  async getRoomLive(roomId: string): Promise<FluxyRoomLive> {
    const trimmedRoomId = roomId.trim();
    if (!trimmedRoomId) {
      return {
        roomId: "",
        shardCount: 1,
        occupied: false,
        subscriptionCount: 0,
        userCount: 0,
        online: 0,
        users: [],
        members: [],
        socketIds: [],
        cursors: [],
        cursorHistory: [],
      };
    }
    const url = new URL(`/rooms/${encodeURIComponent(trimmedRoomId)}/live`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to fetch room live snapshot: ${res.status}`);
    const body = (await res.json()) as Partial<FluxyRoomLive>;
    return {
      roomId: body.roomId ?? trimmedRoomId,
      shardCount: Number(body.shardCount ?? 1),
      occupied: Boolean(body.occupied),
      subscriptionCount: Number(body.subscriptionCount ?? body.online ?? 0),
      userCount: Number(body.userCount ?? (Array.isArray(body.users) ? body.users.length : 0)),
      online: Number(body.online ?? 0),
      users: Array.isArray(body.users) ? body.users : [],
      members: Array.isArray(body.members)
        ? body.members
            .filter((m): m is FluxyRoomLiveMember => !!m && typeof m.userId === "string")
            .map((m) => ({
              userId: m.userId,
              ...(m.userInfo && typeof m.userInfo === "object" ? { userInfo: m.userInfo } : {}),
            }))
        : [],
      socketIds: Array.isArray(body.socketIds) ? body.socketIds : [],
      cursors: Array.isArray(body.cursors)
        ? body.cursors.filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
        : [],
      cursorHistory: Array.isArray(body.cursorHistory)
        ? body.cursorHistory.filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
        : [],
    };
  }

  /**
   * Portal-style `getParticipants()` alias: returns the `members` slice
   * (userId + userInfo) for the room right now. Use `getRoomLive()` if you
   * also need `online` / `subscriptionCount` / `socketIds`.
   */
  async getRoomParticipants(roomId: string): Promise<FluxyRoomLiveMember[]> {
    const live = await this.getRoomLive(roomId);
    return live.members;
  }

  connectSSE(roomId: string): EventSource | null {
    const token = this.requireToken();
    if (typeof EventSource === "undefined") {
      throw new Error(
        "connectSSE requires the browser EventSource API; it is not available on React Native (use connect()/the WebSocket connection instead)",
      );
    }
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/stream`, this.baseUrl);
    url.searchParams.set("token", token);
    url.searchParams.set("userId", this.userId);
    return new EventSource(url.toString());
  }

  async fetchMessages(
    roomId: string,
    limitOrOptions: number | FetchMessagesOptions = 50,
  ): Promise<FluxyChatMessage[]> {
    const trimmedRoomId = roomId.trim();
    if (!trimmedRoomId) return [];

    const options: FetchMessagesOptions =
      typeof limitOrOptions === "number" ? { limit: limitOrOptions } : limitOrOptions;
    const limit = clampHistoryLimit(options.limit);

    const url = new URL("/api/messages", this.baseUrl);
    url.searchParams.set("roomId", trimmedRoomId);
    url.searchParams.set("limit", String(limit));
    if (options.before?.trim()) {
      url.searchParams.set("before", options.before.trim());
    }
    const after = historyBoundParam(options.after ?? options.start);
    if (after) url.searchParams.set("after", after);
    const until = historyBoundParam(options.end);
    if (until) url.searchParams.set("end", until);
    if (options.fromSerial != null && String(options.fromSerial).trim()) {
      url.searchParams.set("fromSerial", String(options.fromSerial).trim());
    }
    if (options.beforeSerial != null && String(options.beforeSerial).trim()) {
      url.searchParams.set("beforeSerial", String(options.beforeSerial).trim());
    }
    if (options.parentId != null && Number.isFinite(options.parentId)) {
      url.searchParams.set("parentId", String(Math.floor(options.parentId)));
    }
    const res = await this.request(url.toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to fetch messages: ${res.status}`);
    const body = await res.json();
    // Store reactions from response for later access via getLastFetchReactions()
    if (body.reactions && typeof body.reactions === "object") {
      this._lastFetchReactions = body.reactions;
    }
    return sortMessagesChronological(
      ((body.messages ?? []) as FluxyChatMessage[]).map((row) => stampMessageText(row)),
    );
  }

  /** Yjs-encoded message-list snapshot from Room DO (offline merge). */
  async fetchMessageCrdtSnapshot(
    roomId: string,
  ): Promise<{ update: string; messageCount: number; roomId: string } | null> {
    const trimmedRoomId = roomId.trim();
    if (!trimmedRoomId) return null;
    this.requireToken();
    const url = new URL(
      `/api/rooms/${encodeURIComponent(trimmedRoomId)}/messages/crdt-snapshot`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Failed to fetch message CRDT snapshot: ${res.status}`);
    return res.json();
  }

  /** Reactions map from the most recent fetchMessages call. */
  private _lastFetchReactions: Record<number, Record<string, number>> = {};
  get lastFetchReactions(): Record<number, Record<string, number>> {
    return this._lastFetchReactions;
  }

  /**
   * Pusher-style HTTP trigger: broadcast an event to multiple rooms.
   * Requires JWT; caller must be a member of each room (or project admin/owner).
   */
  async triggerEvents(options: {
    roomIds: string[];
    name?: string;
    data?: unknown;
    event?: Record<string, unknown>;
    excludeSocketId?: string;
  }): Promise<{ ok: boolean; triggered: string[]; failed?: string[] }> {
    this.requireToken("triggerEvents requires a JWT token");
    const res = await this.request(new URL("/events", this.baseUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        roomIds: options.roomIds,
        name: options.name,
        data: options.data,
        event: options.event,
        excludeSocketId: options.excludeSocketId,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof body.error === "string"
          ? body.error
          : `triggerEvents failed: ${res.status}`,
      );
    }
    return body as { ok: boolean; triggered: string[]; failed?: string[] };
  }

  /**
   * Mint a member JWT via API key (Pusher-style user sign-in).
   * Returns token plus user-channel paths for WS + HTTP events.
   */
  async signIn(options?: {
    userId?: string;
    roles?: string[];
    ttlSeconds?: number;
  }): Promise<FluxySignInResponse> {
    if (!this.apiKey) {
      throw new Error("signIn requires apiKey on FluxyChatClient");
    }
    if (this.apiKey.startsWith("pk_")) {
      throw new Error("signIn requires a secret fc_ key. pk_ is publishable (guest / anonymous only).");
    }
    const res = await this.request(new URL("/auth/signin", this.baseUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Fluxy-Api-Key": this.apiKey,
      },
      body: JSON.stringify({
        userId: options?.userId ?? this.userId,
        roles: options?.roles,
        ttlSeconds: options?.ttlSeconds,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof body.error === "string" ? body.error : `signIn failed: ${res.status}`,
      );
    }
    return body as FluxySignInResponse;
  }

  /** WebSocket to the per-user channel (`/ws/user/:userId`). JWT `sub` must match userId. */
  connectUser(userId?: string): WebSocket {
    const uid = (userId ?? this.userId).trim();
    const wsBase = httpUrlToWebSocketBase(this.baseUrl);
    const url = new URL(
      `/ws/user/${encodeURIComponent(uid)}`,
      wsBase.endsWith("/") ? wsBase : `${wsBase}/`,
    );
    putPublishableApiKeyOnUrl(url, this.apiKey);
    if (this.token) url.searchParams.set("token", this.token);
    url.searchParams.set("userId", uid);
    return this.openSocket(url.toString());
  }

  /** Dedicated inbox socket (`GET /ws/inbox?token=`). Same User DO as `/ws/user/:id`; inbox-only frames. */
  connectInbox(): WebSocket {
    const wsBase = httpUrlToWebSocketBase(this.baseUrl);
    const url = new URL("/ws/inbox", wsBase.endsWith("/") ? wsBase : `${wsBase}/`);
    putPublishableApiKeyOnUrl(url, this.apiKey);
    if (this.token) url.searchParams.set("token", this.token);
    if (this.userId) url.searchParams.set("userId", this.userId);
    return this.openSocket(url.toString());
  }

  /**
   * Room extension snapshot (`GET /rooms/:id/extensions`). Max 5 declared kv/counter slots.
   */
  async getRoomExtensions(roomId: string): Promise<{
    roomId: string;
    ext: Record<string, { kind?: string; data?: unknown; updatedAt?: string }>;
    declared: Array<{ id: string; kind: string }>;
  }> {
    const trimmed = roomId.trim();
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(trimmed)}/extensions`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    const body = (await res.json().catch(() => ({}))) as {
      roomId?: string;
      ext?: Record<string, { kind?: string; data?: unknown; updatedAt?: string }>;
      declared?: Array<{ id: string; kind: string }>;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(typeof body.error === "string" ? body.error : `getRoomExtensions failed: ${res.status}`);
    }
    return {
      roomId: body.roomId ?? trimmed,
      ext: body.ext && typeof body.ext === "object" ? body.ext : {},
      declared: Array.isArray(body.declared) ? body.declared : [],
    };
  }

  /** PUT `/rooms/:id/extensions/:extId`. Hosted: id must be declared on fluxy deploy rooms overlay. */
  async setRoomExtension(
    roomId: string,
    extId: string,
    body: { kind?: "kv" | "counter"; data?: unknown; delta?: number },
  ): Promise<{
    ok: boolean;
    id: string;
    record: { kind?: string; data?: unknown; updatedAt?: string };
    ext: Record<string, unknown>;
  }> {
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId.trim())}/extensions/${encodeURIComponent(extId.trim())}`,
        this.baseUrl,
      ).toString(),
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify(body ?? {}),
      },
    );
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      id?: string;
      record?: { kind?: string; data?: unknown; updatedAt?: string };
      ext?: Record<string, unknown>;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(typeof payload.error === "string" ? payload.error : `setRoomExtension failed: ${res.status}`);
    }
    return {
      ok: payload.ok !== false,
      id: payload.id ?? extId,
      record: payload.record ?? { data: null },
      ext: payload.ext && typeof payload.ext === "object" ? payload.ext : {},
    };
  }

  /**
   * Deliver an event to a user (user channel WS + optional room fanout).
   * Caller must be the same user or project admin/owner.
   */
  async triggerUserEvent(
    targetUserId: string,
    options: {
      name: string;
      data?: unknown;
      excludeSocketId?: string;
      /** When true (default), also deliver on room sockets the user is subscribed to. */
      fanoutRooms?: boolean;
    },
  ): Promise<{
    ok: boolean;
    userId: string;
    delivered: { userChannel: number; rooms: number };
  }> {
    this.requireToken("triggerUserEvent requires a JWT token");
    const res = await this.request(
      new URL(`/users/${encodeURIComponent(targetUserId)}/events`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...this.authHeaders(),
        },
        body: JSON.stringify({
          name: options.name,
          data: options.data,
          excludeSocketId: options.excludeSocketId,
          fanoutRooms: options.fanoutRooms,
        }),
      },
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof body.error === "string"
          ? body.error
          : `triggerUserEvent failed: ${res.status}`,
      );
    }
    return body as {
      ok: boolean;
      userId: string;
      delivered: { userChannel: number; rooms: number };
    };
  }

  /** Terminate all WebSocket connections for a user (admin/owner or self). */
  async terminateUserConnections(targetUserId: string): Promise<{
    ok: boolean;
    userId: string;
    closed: { userChannel: number; roomSockets: number };
  }> {
    this.requireToken("terminateUserConnections requires a JWT token");
    const res = await this.request(
      new URL(`/users/${encodeURIComponent(targetUserId)}/connections`, this.baseUrl).toString(),
      {
        method: "DELETE",
        headers: this.authHeaders(),
      },
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        typeof body.error === "string"
          ? body.error
          : `terminateUserConnections failed: ${res.status}`,
      );
    }
    return body as {
      ok: boolean;
      userId: string;
      closed: { userChannel: number; roomSockets: number };
    };
  }

  async getWatchlist(userId?: string): Promise<{
    userId: string;
    targets: Array<{ type: string; targetId: string; createdAt: string }>;
  }> {
    this.requireToken("getWatchlist requires a JWT token");
    const uid = encodeURIComponent(userId ?? this.userId);
    const res = await this.request(new URL(`/users/${uid}/watchlist`, this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`getWatchlist failed: ${res.status}`);
    return res.json();
  }

  async addWatchlistTarget(
    target: { type: "room" | "user"; targetId: string },
    userId?: string,
  ): Promise<{ ok: boolean }> {
    this.requireToken("addWatchlistTarget requires a JWT token");
    const uid = encodeURIComponent(userId ?? this.userId);
    const res = await this.request(new URL(`/users/${uid}/watchlist`, this.baseUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify(target),
    });
    if (!res.ok) throw new Error(`addWatchlistTarget failed: ${res.status}`);
    return res.json();
  }

  async removeWatchlistTarget(
    target: { type: "room" | "user"; targetId: string },
    userId?: string,
  ): Promise<{ ok: boolean }> {
    this.requireToken("removeWatchlistTarget requires a JWT token");
    const uid = encodeURIComponent(userId ?? this.userId);
    const url = new URL(`/users/${uid}/watchlist`, this.baseUrl);
    url.searchParams.set("type", target.type);
    url.searchParams.set("targetId", target.targetId);
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`removeWatchlistTarget failed: ${res.status}`);
    return res.json();
  }

  async listMessageTemplates(): Promise<import("./message-template").FluxyMessageTemplate[]> {
    this.requireToken();
    const res = await this.request(new URL("/templates", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to list templates: ${res.status}`);
    const body = await res.json();
    return body.templates ?? [];
  }

  async createMessageTemplate(
    name: string,
    body: string,
  ): Promise<import("./message-template").FluxyMessageTemplate | null> {
    this.requireToken();
    const res = await this.request(new URL("/templates", this.baseUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({ name, body }),
    });
    if (!res.ok) throw new Error(`Failed to create template: ${res.status}`);
    const json = await res.json();
    return json.template ?? null;
  }

  async updateMessageTemplate(
    templateId: string,
    patch: { name?: string; body?: string },
  ): Promise<import("./message-template").FluxyMessageTemplate | null> {
    this.requireToken();
    const url = new URL(`/templates/${encodeURIComponent(templateId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`Failed to update template: ${res.status}`);
    const json = await res.json();
    return json.template ?? null;
  }

  async deleteMessageTemplate(templateId: string): Promise<boolean> {
    this.requireToken();
    const url = new URL(`/templates/${encodeURIComponent(templateId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    return res.ok;
  }

  async renderMessageTemplate(options: {
    templateId?: string;
    body?: string;
    vars?: Record<string, string | number | boolean | null | undefined>;
  }): Promise<string> {
    this.requireToken("JWT is required to render templates");
    const res = await this.request(new URL("/templates/render", this.baseUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        templateId: options.templateId,
        body: options.body,
        vars: options.vars,
        templateVars: options.vars,
      }),
    });
    if (!res.ok) throw new Error(`Failed to render template: ${res.status}`);
    const json = await res.json();
    return String(json.content ?? "");
  }

  async listActivities(options?: {
    limit?: number;
    roomId?: string;
  }): Promise<import("./message-template").FluxyProjectActivity[]> {
    this.requireToken();
    const url = new URL("/activities", this.baseUrl);
    if (options?.limit) url.searchParams.set("limit", String(options.limit));
    if (options?.roomId?.trim()) url.searchParams.set("roomId", options.roomId.trim());
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list activities: ${res.status}`);
    const body = await res.json();
    return body.activities ?? [];
  }

  async updateMemberPreferences(
    roomId: string,
    patch: { notifyEnabled?: boolean; preferences?: Record<string, unknown> },
  ): Promise<FluxyRoomMember | null> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/members/me/preferences`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`Failed to update member preferences: ${res.status}`);
    const body = await res.json();
    const member = body.member;
    if (!member) return null;
    return normalizeRoomMembers([member])[0] ?? null;
  }

  async fetchRoomMembers(roomId: string): Promise<FluxyRoomMember[]> {
    const trimmedRoomId = roomId.trim();
    if (!trimmedRoomId) return [];
    const url = new URL(`/rooms/${encodeURIComponent(trimmedRoomId)}/members`, this.baseUrl);
    const res = await this.request(url.toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to fetch room members: ${res.status}`);
    const body = await res.json();
    return normalizeRoomMembers(body.members ?? []);
  }

  /** Fetch optional room E2E key (members only, when room has `e2eEnabled`). */
  async getRoomE2eKey(
    roomId: string,
  ): Promise<{ e2eEnabled: boolean; e2eKey?: string } | null> {
    this.requireToken();
    const trimmedRoomId = roomId.trim();
    if (!trimmedRoomId) return null;
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(trimmedRoomId)}/e2e-key`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) return null;
    return res.json() as Promise<{ e2eEnabled: boolean; e2eKey?: string }>;
  }

  /** Room info panel (`GET /rooms/:id/info`); `encryptionMode` is set only when the server exposes it. */
  async getRoomInfo(
    roomId: string,
  ): Promise<{ id: string; name: string; type: string; encryptionMode?: string; e2eEnabled: boolean } | null> {
    this.requireToken();
    const trimmedRoomId = roomId.trim();
    if (!trimmedRoomId) return null;
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(trimmedRoomId)}/info`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as {
      room?: {
        id?: string;
        name?: string | null;
        type?: string;
        encryptionMode?: string;
        encryption_mode?: string;
        e2eEnabled?: boolean;
      };
    };
    const room = body.room;
    if (!room?.id) return null;
    const explicitMode = room.encryptionMode ?? room.encryption_mode;
    return {
      id: room.id,
      name: room.name ?? room.id,
      type: room.type ?? "group",
      e2eEnabled: room.e2eEnabled === true,
      encryptionMode: explicitMode ?? (room.e2eEnabled === true ? "server-envelope" : undefined),
    };
  }

  private confidentialHttpError(message: string, status: number): Error {
    const error = new Error(`${message}: ${status}`) as Error & { status: number };
    error.status = status;
    return error;
  }

  /** Upsert the caller's confidential device keys for a room (`POST .../confidential/devices`). */
  async registerConfidentialDevice(
    roomId: string,
    body: { deviceId: string; signPublicKeySpki: string; wrapPublicKeySpki: string },
  ): Promise<unknown> {
    this.requireToken("registerConfidentialDevice requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId.trim())}/confidential/devices`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw this.confidentialHttpError("registerConfidentialDevice", res.status);
    return res.json().catch(() => ({}));
  }

  /** Member confidential devices (`GET .../confidential/devices`). */
  async listConfidentialDevices(roomId: string): Promise<
    Array<{ userId: string; deviceId: string; signPublicKeySpki: string; wrapPublicKeySpki: string }>
  > {
    this.requireToken("listConfidentialDevices requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId.trim())}/confidential/devices`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw this.confidentialHttpError("listConfidentialDevices", res.status);
    const body = await res.json().catch(() => ({}));
    return normalizeConfidentialDevices(body);
  }

  /** Publish a confidential epoch and its wraps (`POST .../confidential/epochs`; 409 on rollback). */
  async publishConfidentialEpoch(
    roomId: string,
    body: {
      epoch: number;
      wraps: Array<{ userId: string; deviceId: string; recipientFingerprint: string; envelope: unknown }>;
    },
  ): Promise<unknown> {
    this.requireToken("publishConfidentialEpoch requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId.trim())}/confidential/epochs`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw this.confidentialHttpError("publishConfidentialEpoch", res.status);
    return res.json().catch(() => ({}));
  }

  /** Latest published confidential epoch (`GET .../confidential/epochs/latest`). */
  async getLatestConfidentialEpoch(roomId: string): Promise<number | null> {
    this.requireToken("getLatestConfidentialEpoch requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId.trim())}/confidential/epochs/latest`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw this.confidentialHttpError("getLatestConfidentialEpoch", res.status);
    const body = (await res.json().catch(() => ({}))) as { epoch?: number | null };
    return typeof body.epoch === "number" ? body.epoch : null;
  }

  /** Epoch wraps addressed to the caller only (`GET .../confidential/epochs/:epoch/wraps`). */
  async getConfidentialWraps(roomId: string, epoch: number): Promise<ConfidentialWrapRecord[]> {
    this.requireToken("getConfidentialWraps requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId.trim())}/confidential/epochs/${encodeURIComponent(String(epoch))}/wraps`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw this.confidentialHttpError("getConfidentialWraps", res.status);
    const body = await res.json().catch(() => ({}));
    return normalizeConfidentialWraps(body);
  }

  /** Alias for {@link fetchMessages} â€” chronological room history via REST. */
  /**
   * Append one wrap for the current epoch to a registered member device
   * (`POST .../confidential/epochs/:epoch/wraps`, device pairing). The server
   * stores the envelope opaquely and refuses non-latest epochs with 409.
   */
  async appendConfidentialWrap(
    roomId: string,
    epoch: number,
    body: { deviceId: string; recipientFingerprint: string; envelope: unknown },
  ): Promise<unknown> {
    this.requireToken("appendConfidentialWrap requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId.trim())}/confidential/epochs/${encodeURIComponent(String(epoch))}/wraps`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw this.confidentialHttpError("appendConfidentialWrap", res.status);
    return res.json().catch(() => ({}));
  }

  fetchRoomHistory(
    roomId: string,
    options?: FetchMessagesOptions,
  ): Promise<FluxyChatMessage[]> {
    return this.fetchMessages(roomId, options ?? {});
  }

  async listRooms(type?: string): Promise<FluxyChatRoom[]> {
    const url = new URL("/rooms", this.baseUrl);
    if (type) url.searchParams.set("type", type);
    const res = await this.request(url.toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to load rooms: ${res.status}`);
    const body = await res.json();
    const rooms = (body.rooms ?? []) as Array<FluxyChatRoom & { encryption_mode?: string }>;
    // Only surface encryptionMode when the server sent it (either casing).
    return rooms.map((room) => {
      const mode = room.encryptionMode ?? room.encryption_mode;
      return mode ? { ...room, encryptionMode: mode } : room;
    });
  }

  /** CP-063: Open or resolve a DM thread (web → D1 room; external → adapter). */
  async openDM(userId: string): Promise<{
    ok: boolean;
    thread: { id: string; adapterSlug: string; channelId: string; roomId?: string; created?: boolean };
    room?: { id: string; type: string };
  }> {
    this.requireToken("openDM requires JWT token");
    const res = await this.request(new URL("/chat/open-dm", this.baseUrl).toString(), {
      method: "POST",
      headers: {
        ...(this.authHeaders() as Record<string, string>),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ userId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(`openDM failed: ${res.status} ${(err as { error?: string }).error || ""}`);
    }
    return res.json();
  }

  async getMcpAppSharedState(roomId: string, appId: string): Promise<{
    state: Record<string, unknown>;
    version: number;
    updatedAt: string | null;
    updatedBy: string | null;
  }> {
    this.requireToken("getMcpAppSharedState requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/mcp-apps/state`, this.baseUrl);
    url.searchParams.set("appId", appId);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`mcp app state failed: ${res.status}`);
    return res.json();
  }

  async putMcpAppSharedState(
    roomId: string,
    appId: string,
    state: Record<string, unknown>,
    options?: { replace?: boolean },
  ): Promise<{ state: Record<string, unknown>; version: number }> {
    this.requireToken("putMcpAppSharedState requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/mcp-apps/state`, this.baseUrl).toString(),
      {
        method: "PUT",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ appId, state, replace: options?.replace === true }),
      },
    );
    if (!res.ok) throw new Error(`mcp app state save failed: ${res.status}`);
    return res.json();
  }

  // --- Authenticated REST helpers (used opportunistically by hooks) ---

  async createMessage(
    roomId: string,
    content: string,
    replyTo?: number | null,
    attachments?: FluxyChatAttachment[],
    clientMessageId?: string,
    options?: import("./message-template").FluxySendMessageOptions,
  ): Promise<FluxyChatMessage | null> {
    this.requireToken();
    const res = await this.request(new URL("/messages", this.baseUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        roomId,
        content: options?.templateId ? content || "" : content,
        replyTo: replyTo ?? null,
        ...(replyTo != null ? { threadParentId: replyTo, parentId: replyTo } : {}),
        ...(attachments?.length ? { attachments } : {}),
        ...(clientMessageId?.trim() ? { clientMessageId: clientMessageId.trim() } : {}),
        ...(options?.templateId ? { templateId: options.templateId } : {}),
        ...(options?.templateVars ? { templateVars: options.templateVars } : {}),
        ...(options?.expiresInSeconds != null
          ? { expiresInSeconds: options.expiresInSeconds }
          : {}),
        ...(options?.expiresAt ? { expiresAt: options.expiresAt } : {}),
        ...(options?.visibility ? { visibility: options.visibility } : {}),
        ...(options?.visibleTo?.length ? { visibleTo: options.visibleTo } : {}),
        ...(options?.metadata ? { metadata: options.metadata } : {}),
        ...(options?.headers ? { headers: options.headers } : {}),
        ...(options?.quotedMessageId != null ? { quotedMessageId: options.quotedMessageId } : {}),
        ...(options?.alsoSendToChannel ? { alsoSendToChannel: true } : {}),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = (body as { error?: string; reason?: string }).reason
        ?? (body as { error?: string }).error;
      if (err === "thread_depth_exceeded") throw new ThreadDepthExceededError();
      if (err === "parent_not_found") {
        throw new ChatError("PARENT_NOT_FOUND", "Reply parent was not found in this room.");
      }
      if (res.status === 403) {
        throw new FluxyNotMemberError(
          err && err !== "forbidden" ? String(err) : undefined,
        );
      }
      if (res.status === 429) {
        const retrySec = Number(res.headers.get("Retry-After") || 1);
        const ms = Number.isFinite(retrySec) ? Math.max(1, retrySec) * 1000 : 1000;
        throw new FluxyRateLimitError(ms, err ? String(err) : undefined);
      }
      if (res.status === 402) {
        throw new ChatError("QUOTA_EXCEEDED", err ? String(err) : "quota_exceeded");
      }
      throw new Error(`Failed to create message: ${res.status}`);
    }
    return (body as { message?: FluxyChatMessage }).message ?? null;
  }

  async listCommentThreads(roomId: string): Promise<FluxyCommentThread[]> {
    this.requireToken();
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/comment-threads`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`listCommentThreads failed: ${res.status}`);
    const json = (await res.json()) as { threads?: FluxyCommentThread[] };
    return json.threads ?? [];
  }

  /**
   * Nested chat-thread registry for a room (`GET /rooms/:id/threads`).
   * Thread id = parent message id. Page with the returned `nextCursor` only.
   */
  async listRoomThreads(
    roomId: string,
    query: FluxyThreadListQuery = {},
  ): Promise<FluxyThreadPage & { next: () => Promise<FluxyThreadPage & { next: () => Promise<FluxyThreadPage> }> }> {
    this.requireToken();
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/threads`, this.baseUrl);
    if (query.parent !== undefined) {
      url.searchParams.set("parent", query.parent == null ? "" : String(query.parent));
    }
    if (query.root != null && query.root !== "") {
      url.searchParams.set("root", String(query.root));
    }
    if (query.cursor) url.searchParams.set("cursor", query.cursor);
    if (query.limit != null) url.searchParams.set("limit", String(query.limit));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`listRoomThreads failed: ${res.status}`);
    const json = (await res.json()) as FluxyThreadPage;
    const hasMore = Boolean(json.hasMore);
    const nextCursor = json.nextCursor ?? null;
    const page: FluxyThreadPage = {
      threads: json.threads ?? [],
      hasMore,
      nextCursor: hasMore ? nextCursor : null,
    };
    const next = async () => {
      if (!page.hasMore || !page.nextCursor) {
        const empty: FluxyThreadPage = { threads: [], hasMore: false, nextCursor: null };
        return { ...empty, next: async () => ({ ...empty, next }) };
      }
      return this.listRoomThreads(roomId, { ...query, cursor: page.nextCursor });
    };
    return { ...page, next };
  }

  /** Participating reply trees across rooms (`GET /threads`). */
  async listMyReplyThreads(options?: { limit?: number; unreadOnly?: boolean }): Promise<{
    threads: unknown[];
    total: number;
  }> {
    this.requireToken();
    const url = new URL("/threads", this.baseUrl);
    if (options?.limit != null) url.searchParams.set("limit", String(options.limit));
    if (options?.unreadOnly) url.searchParams.set("unread", "1");
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`listMyReplyThreads failed: ${res.status}`);
    return (await res.json()) as { threads: unknown[]; total: number };
  }

  async createCommentThread(
    roomId: string,
    input: { body: string; metadata?: FluxyCommentThreadMetadata },
  ): Promise<FluxyCommentThread | null> {
    this.requireToken();
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/comment-threads`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify(input),
      },
    );
    if (!res.ok) throw new Error(`createCommentThread failed: ${res.status}`);
    const json = (await res.json()) as { thread?: FluxyCommentThread };
    return json.thread ?? null;
  }

  async createComment(
    roomId: string,
    threadId: string,
    body: string,
  ): Promise<FluxyComment | null> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}/comments`,
        this.baseUrl,
      ).toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify({ body }),
      },
    );
    if (!res.ok) throw new Error(`createComment failed: ${res.status}`);
    const json = (await res.json()) as { comment?: FluxyComment };
    return json.comment ?? null;
  }

  async markThreadAsResolved(roomId: string, threadId: string, resolved = true): Promise<void> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}`,
        this.baseUrl,
      ).toString(),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify({ resolved }),
      },
    );
    if (!res.ok) throw new Error(`markThreadAsResolved failed: ${res.status}`);
  }

  async markThreadAsUnresolved(roomId: string, threadId: string): Promise<void> {
    return this.markThreadAsResolved(roomId, threadId, false);
  }

  async deleteCommentThread(roomId: string, threadId: string): Promise<void> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}`,
        this.baseUrl,
      ).toString(),
      {
        method: "DELETE",
        headers: this.authHeaders(),
      },
    );
    if (!res.ok) throw new Error(`deleteCommentThread failed: ${res.status}`);
  }

  async editComment(
    roomId: string,
    threadId: string,
    commentId: string,
    body: string,
  ): Promise<FluxyComment | null> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}/comments/${encodeURIComponent(commentId)}`,
        this.baseUrl,
      ).toString(),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify({ body }),
      },
    );
    if (!res.ok) throw new Error(`editComment failed: ${res.status}`);
    const json = (await res.json()) as { comment?: FluxyComment };
    return json.comment ?? null;
  }

  async deleteComment(roomId: string, threadId: string, commentId: string): Promise<void> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}/comments/${encodeURIComponent(commentId)}`,
        this.baseUrl,
      ).toString(),
      {
        method: "DELETE",
        headers: this.authHeaders(),
      },
    );
    if (!res.ok) throw new Error(`deleteComment failed: ${res.status}`);
  }

  async addCommentReaction(
    roomId: string,
    threadId: string,
    commentId: string,
    emoji: string,
  ): Promise<FluxyComment | null> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}/comments/${encodeURIComponent(commentId)}/reactions`,
        this.baseUrl,
      ).toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify({ emoji }),
      },
    );
    if (!res.ok) throw new Error(`addCommentReaction failed: ${res.status}`);
    const json = (await res.json()) as { comment?: FluxyComment };
    return json.comment ?? null;
  }

  async removeCommentReaction(
    roomId: string,
    threadId: string,
    commentId: string,
    emoji: string,
  ): Promise<FluxyComment | null> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}/comments/${encodeURIComponent(commentId)}/reactions`,
        this.baseUrl,
      ).toString(),
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify({ emoji }),
      },
    );
    if (!res.ok) throw new Error(`removeCommentReaction failed: ${res.status}`);
    const json = (await res.json()) as { comment?: FluxyComment };
    return json.comment ?? null;
  }

  async editThreadMetadata(
    roomId: string,
    threadId: string,
    metadata: FluxyCommentThreadMetadata,
  ): Promise<void> {
    this.requireToken();
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/comment-threads/${encodeURIComponent(threadId)}`,
        this.baseUrl,
      ).toString(),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify({ metadata }),
      },
    );
    if (!res.ok) throw new Error(`editThreadMetadata failed: ${res.status}`);
  }

  async listFeeds(roomId: string): Promise<FluxyFeed[]> {
    if (!this.token && !this.apiKey) return [];
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/feeds`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`listFeeds failed: ${res.status}`);
    const json = (await res.json()) as { feeds?: FluxyFeed[] };
    return json.feeds ?? [];
  }

  async createFeed(
    roomId: string,
    input: { name: string; kind?: string },
  ): Promise<FluxyFeed | null> {
    if (!this.token && !this.apiKey) return null;
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/feeds`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify(input),
      },
    );
    if (!res.ok) throw new Error(`createFeed failed: ${res.status}`);
    const json = (await res.json()) as { feed?: FluxyFeed };
    return json.feed ?? null;
  }

  async listFeedMessages(roomId: string, feedId: string): Promise<FluxyFeedMessage[]> {
    if (!this.token && !this.apiKey) return [];
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/feeds/${encodeURIComponent(feedId)}/messages`,
        this.baseUrl,
      ).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`listFeedMessages failed: ${res.status}`);
    const json = (await res.json()) as { messages?: FluxyFeedMessage[] };
    return json.messages ?? [];
  }

  async createFeedMessage(
    roomId: string,
    feedId: string,
    input: { body: string; metadata?: FluxyFeedMessageMetadata },
  ): Promise<FluxyFeedMessage | null> {
    if (!this.token && !this.apiKey) return null;
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/feeds/${encodeURIComponent(feedId)}/messages`,
        this.baseUrl,
      ).toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify(input),
      },
    );
    if (!res.ok) throw new Error(`createFeedMessage failed: ${res.status}`);
    const json = (await res.json()) as { message?: FluxyFeedMessage };
    return json.message ?? null;
  }

  /** Ephemeral whisper — visible only to `visibleToUserId` (Portal B-10). */
  async postEphemeral(
    roomId: string,
    content: string,
    visibleToUserId: string,
    options?: { expiresInSeconds?: number },
  ): Promise<FluxyChatMessage | null> {
    return this.createMessage(roomId, content, null, undefined, undefined, {
      visibility: "whisper",
      visibleTo: [visibleToUserId],
      expiresInSeconds: options?.expiresInSeconds ?? 3600,
    });
  }

  /** Send rich interactive card (Portal B-1). */
  async sendCard(
    roomId: string,
    card: import("./cards").CardElement,
    options?: { parentId?: number | null },
  ): Promise<FluxyChatMessage | null> {
    this.requireToken();
    const res = await this.request(new URL("/api/cards/send", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ roomId, card, parentId: options?.parentId ?? null }),
    });
    if (!res.ok) throw new Error(`sendCard failed: ${res.status}`);
    const body = (await res.json()) as { message?: FluxyChatMessage };
    return body.message ?? null;
  }

  /** Chat history → AI SDK messages (Portal B-2). */
  async toAiMessagesFromRoom(
    roomId: string,
    options?: import("./messages-to-ai").ToAiMessagesOptions,
  ) {
    const { toAiMessages } = await import("./messages-to-ai");
    const messages = await this.fetchMessages(roomId, { limit: 50 });
    return toAiMessages(messages, options);
  }

  /** Per-thread typed KV state (Portal B-5). */
  async getThreadState<T = Record<string, unknown>>(threadId: string): Promise<T | null> {
    this.requireToken();
    const res = await this.request(
      new URL(`/api/threads/${encodeURIComponent(threadId)}/state`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as { state?: T | null };
    return body.state ?? null;
  }

  async setThreadState(
    threadId: string,
    state: Record<string, unknown>,
    ttlMs?: number,
  ): Promise<boolean> {
    this.requireToken();
    const res = await this.request(
      new URL(`/api/threads/${encodeURIComponent(threadId)}/state`, this.baseUrl).toString(),
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify({ state, ttlMs }),
      },
    );
    return res.ok;
  }

  async deleteThreadState(threadId: string): Promise<boolean> {
    this.requireToken();
    const res = await this.request(
      new URL(`/api/threads/${encodeURIComponent(threadId)}/state`, this.baseUrl).toString(),
      { method: "DELETE", headers: this.authHeaders() },
    );
    return res.ok;
  }

  /**
   * Upload a recorded voice message to `POST /messages/voice` (P12-B).
   *
   * The Worker stores the audio in R2, broadcasts a `message` event with
   * `kind: "voice"` and `transcriptionStatus: "pending"`, then runs the
   * async transcription and broadcasts a `message_updated` event with the
   * transcript a few seconds later. Subscribe to the room session events
   * to surface the transcript inline.
   *
   * @param roomId  Target room.
   * @param audio   A `Blob` / `File` recorded with `MediaRecorder`
   *                (webm/ogg/mp3/m4a/wav; max 10 MB; max 10 min).
   * @param options Optional `parentId` (reply target), `durationMs`
   *                (client-measured length), and `clientMessageId`
   *                (optimistic-UI id).
   * @returns The created message envelope with `kind: "voice"` and
   *          `transcriptionStatus: "pending"`, or `null` if no JWT is set.
   */
  async sendVoiceMessage(
    roomId: string,
    audio: Blob,
    options?: { parentId?: number | null; durationMs?: number | null; clientMessageId?: string | null },
  ): Promise<FluxyChatMessage | null> {
    this.requireToken();
    const trimmedRoomId = roomId?.trim();
    if (!trimmedRoomId) return null;
    const form = new FormData();
    const baseMime = audio.type?.split(";")[0]?.trim() || "audio/webm";
    if (typeof File === "undefined") {
      throw new Error(
        "sendVoiceMessage requires the File constructor; on React Native provide a File polyfill or upload the audio through your own endpoint",
      );
    }
    const uploadBlob =
      audio instanceof File && audio.type === baseMime
        ? audio
        : new File([audio], "voice.webm", { type: baseMime });
    form.append("audio", uploadBlob);
    form.append("roomId", trimmedRoomId);
    if (options?.parentId != null) form.append("parentId", String(options.parentId));
    if (options?.durationMs != null) form.append("durationMs", String(options.durationMs));
    if (options?.clientMessageId?.trim()) {
      form.append("clientMessageId", options.clientMessageId.trim());
    }
    const url = new URL("/messages/voice", this.baseUrl).toString();
    const res = await this.request(url, {
      method: "POST",
      headers: { ...this.authHeaders() },
      body: form,
    });
    if (!res.ok) {
      throw new Error(`sendVoiceMessage failed: ${res.status}`);
    }
    const body = (await res.json()) as {
      messageId: number;
      kind: "voice";
      audioUrl: string;
      durationMs?: number | null;
      transcriptionStatus: "pending" | "done" | "failed";
      createdAt: string;
    };
    return {
      id: body.messageId,
      roomId: trimmedRoomId,
      userId: this.userId,
      content: "",
      createdAt: body.createdAt,
      parentId: options?.parentId ?? null,
      kind: "voice",
      audioUrl: body.audioUrl,
      audioMimeType: audio.type || null,
      audioSizeBytes: audio.size,
      durationMs: body.durationMs ?? null,
      transcription: null,
      transcriptionStatus: body.transcriptionStatus,
      clientMessageId: options?.clientMessageId ?? undefined,
    };
  }

  /**
   * Request AI reply suggestions for a room.
   *
   * @param roomId   The room to generate suggestions for.
   * @param parentId Optional reply-target message id for context.
   * @returns Up to 3 short suggestion strings, or `null` if no JWT.
   */
  /**
   * Summarize a reply thread anchored at a message (P12-M).
   */
  async summarizeThread(
    messageId: number,
    roomId: string,
  ): Promise<{
    summary: string;
    rootMessageId: number;
    messageCount: number;
    truncated?: boolean;
  } | null> {
    this.requireToken();
    const trimmedRoomId = roomId?.trim();
    if (!trimmedRoomId || !Number.isFinite(messageId) || messageId <= 0) return null;
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/summary`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, {
      method: "POST",
      headers: {
        ...this.authHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ roomId: trimmedRoomId }),
    });
    if (!res.ok) {
      throw new Error(`summarizeThread failed: ${res.status}`);
    }
    return (await res.json()) as {
      summary: string;
      rootMessageId: number;
      messageCount: number;
      truncated?: boolean;
    };
  }

  async suggestReplies(
    roomId: string,
    parentId?: number | null,
  ): Promise<string[] | null> {
    this.requireToken();
    const trimmedRoomId = roomId?.trim();
    if (!trimmedRoomId) return null;
    const url = new URL("/messages/suggest-replies", this.baseUrl).toString();
    const res = await this.request(url, {
      method: "POST",
      headers: {
        ...this.authHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        roomId: trimmedRoomId,
        ...(parentId != null ? { parentId } : {}),
      }),
    });
    if (!res.ok) {
      throw new Error(`suggestReplies failed: ${res.status}`);
    }
    const body = (await res.json()) as { suggestions?: string[] };
    return Array.isArray(body.suggestions) ? body.suggestions : [];
  }

  /** Daily digest preferences (P12-F). */
  async getDigestPreferences(): Promise<{
    enabled: boolean;
    email: string | null;
    emailEnabled: boolean;
    webPushEnabled: boolean;
    inAppEnabled: boolean;
    updatedAt: string | null;
  } | null> {
    this.requireToken();
    const url = new URL("/digest/preferences", this.baseUrl).toString();
    const res = await this.request(url, { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getDigestPreferences failed: ${res.status}`);
    const body = (await res.json()) as { preferences?: Record<string, unknown> };
    const p = body.preferences || {};
    return {
      enabled: Boolean(p.enabled),
      email: typeof p.email === "string" ? p.email : null,
      emailEnabled: p.emailEnabled !== false,
      webPushEnabled: p.webPushEnabled !== false,
      inAppEnabled: p.inAppEnabled !== false,
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : null,
    };
  }

  /** Quiet hours + batched notifications (P12-N). */
  async getQuietHoursPreferences(): Promise<{
    preferences: FluxyQuietHoursPreferences;
    pendingBatch: number;
    inQuietHours: boolean;
  } | null> {
    this.requireToken();
    const url = new URL("/notifications/quiet-hours", this.baseUrl).toString();
    const res = await this.request(url, { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getQuietHoursPreferences failed: ${res.status}`);
    return (await res.json()) as {
      preferences: FluxyQuietHoursPreferences;
      pendingBatch: number;
      inQuietHours: boolean;
    };
  }

  async updateQuietHoursPreferences(patch: {
    enabled?: boolean;
    timezone?: string;
    quietStart?: string;
    quietEnd?: string;
    batchPush?: boolean;
    batchInApp?: boolean;
  }): Promise<{
    preferences: FluxyQuietHoursPreferences;
    pendingBatch: number;
    inQuietHours: boolean;
  } | null> {
    this.requireToken();
    const url = new URL("/notifications/quiet-hours", this.baseUrl).toString();
    const res = await this.request(url, {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`updateQuietHoursPreferences failed: ${res.status}`);
    return (await res.json()) as {
      preferences: FluxyQuietHoursPreferences;
      pendingBatch: number;
      inQuietHours: boolean;
    };
  }

  async flushNotificationBatch(): Promise<{
    ok: boolean;
    flushed: number;
    push?: number;
    inApp?: number;
  } | null> {
    this.requireToken();
    const url = new URL("/notifications/flush-batch", this.baseUrl).toString();
    const res = await this.request(url, {
      method: "POST",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`flushNotificationBatch failed: ${res.status}`);
    return (await res.json()) as {
      ok: boolean;
      flushed: number;
      push?: number;
      inApp?: number;
    };
  }

  async updateDigestPreferences(patch: {
    enabled?: boolean;
    email?: string | null;
    emailEnabled?: boolean;
    webPushEnabled?: boolean;
    inAppEnabled?: boolean;
  }): Promise<{
    enabled: boolean;
    email: string | null;
    emailEnabled: boolean;
    webPushEnabled: boolean;
    inAppEnabled: boolean;
    updatedAt: string | null;
  } | null> {
    this.requireToken();
    const url = new URL("/digest/preferences", this.baseUrl).toString();
    const res = await this.request(url, {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`updateDigestPreferences failed: ${res.status}`);
    const body = (await res.json()) as { preferences?: Record<string, unknown> };
    const p = body.preferences || {};
    return {
      enabled: Boolean(p.enabled),
      email: typeof p.email === "string" ? p.email : null,
      emailEnabled: p.emailEnabled !== false,
      webPushEnabled: p.webPushEnabled !== false,
      inAppEnabled: p.inAppEnabled !== false,
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : null,
    };
  }

  /** Full-text message search (P12-E). Use `mode: "hybrid"` for semantic+keyword when enabled. */
  async searchMessages(
    query: string,
    options?: {
      roomId?: string;
      from?: string;
      to?: string;
      limit?: number;
      mode?: "keyword" | "hybrid" | "semantic";
    },
  ): Promise<{ query: string; mode?: string; results: Array<{
    id: number;
    roomId: string;
    userId: string;
    content: string;
    createdAt: string;
    snippet: string;
    score?: number;
  }> } | null> {
    this.requireToken();
    const trimmed = query?.trim();
    if (!trimmed) return { query: "", results: [] };

    const mode = options?.mode ?? "keyword";
    if (mode === "hybrid" || mode === "semantic") {
      return this.searchMessagesSemantic(trimmed, {
        roomId: options?.roomId,
        from: options?.from,
        to: options?.to,
        limit: options?.limit,
        mode,
      });
    }

    const url = new URL("/search/messages", this.baseUrl);
    url.searchParams.set("q", trimmed);
    if (options?.roomId) url.searchParams.set("roomId", options.roomId);
    if (options?.from) url.searchParams.set("from", options.from);
    if (options?.to) url.searchParams.set("to", options.to);
    if (options?.limit) url.searchParams.set("limit", String(options.limit));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`searchMessages failed: ${res.status}`);
    return (await res.json()) as {
      query: string;
      mode?: string;
      results: Array<{
        id: number;
        roomId: string;
        userId: string;
        content: string;
        createdAt: string;
        snippet: string;
        score?: number;
      }>;
    };
  }

  /** Semantic / hybrid message search (P15-F). Requires SEMANTIC_SEARCH_ENABLED + project toggle. */
  async searchMessagesSemantic(
    query: string,
    options?: {
      roomId?: string;
      from?: string;
      to?: string;
      limit?: number;
      mode?: "hybrid" | "semantic";
    },
  ): Promise<{ query: string; mode: string; results: Array<{
    id: number;
    roomId: string;
    userId: string;
    content: string;
    createdAt: string;
    snippet: string;
    score?: number;
  }> } | null> {
    this.requireToken();
    const trimmed = query?.trim();
    if (!trimmed) return { query: "", mode: options?.mode ?? "hybrid", results: [] };

    const res = await this.request(`${this.baseUrl}/search/messages/semantic`, {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        query: trimmed,
        roomId: options?.roomId,
        from: options?.from,
        to: options?.to,
        limit: options?.limit,
        mode: options?.mode ?? "hybrid",
      }),
    });

    if (res.status === 404) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (body.error === "semantic_search_disabled") {
        const fallback = await this.searchMessages(trimmed, {
          roomId: options?.roomId,
          from: options?.from,
          to: options?.to,
          limit: options?.limit,
          mode: "keyword",
        });
        if (!fallback) return null;
        return { ...fallback, mode: fallback.mode ?? "keyword" };
      }
    }

    if (!res.ok) throw new Error(`searchMessagesSemantic failed: ${res.status}`);
    return (await res.json()) as {
      query: string;
      mode: string;
      results: Array<{
        id: number;
        roomId: string;
        userId: string;
        content: string;
        createdAt: string;
        snippet: string;
        score?: number;
      }>;
    };
  }

  /** Project semantic search settings and embedding stats. */
  async getSemanticSearchSettings(): Promise<{
    settings: {
      globalEnabled: boolean;
      enabled: boolean;
      autoEmbed: boolean;
      defaultMode: "keyword" | "hybrid" | "semantic";
      embeddingCount: number;
      updatedAt: string | null;
      available: boolean;
    };
  } | null> {
    this.requireToken();
    const res = await this.request(`${this.baseUrl}/search/settings`, { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getSemanticSearchSettings failed: ${res.status}`);
    return (await res.json()) as {
      settings: {
        globalEnabled: boolean;
        enabled: boolean;
        autoEmbed: boolean;
        defaultMode: "keyword" | "hybrid" | "semantic";
        embeddingCount: number;
        updatedAt: string | null;
        available: boolean;
      };
    };
  }

  /** Admin: update semantic search settings for the project. */
  async updateSemanticSearchSettings(input: {
    enabled?: boolean;
    autoEmbed?: boolean;
    defaultMode?: "keyword" | "hybrid" | "semantic";
  }): Promise<{
    settings: {
      globalEnabled: boolean;
      enabled: boolean;
      autoEmbed: boolean;
      defaultMode: "keyword" | "hybrid" | "semantic";
      embeddingCount: number;
      updatedAt: string | null;
      available: boolean;
    };
  } | null> {
    this.requireToken();
    const res = await this.request(`${this.baseUrl}/admin/search/settings`, {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`updateSemanticSearchSettings failed: ${res.status}`);
    return (await res.json()) as {
      settings: {
        globalEnabled: boolean;
        enabled: boolean;
        autoEmbed: boolean;
        defaultMode: "keyword" | "hybrid" | "semantic";
        embeddingCount: number;
        updatedAt: string | null;
        available: boolean;
      };
    };
  }

  /** Admin: backfill embeddings for messages missing vectors. */
  async backfillMessageEmbeddings(options?: {
    roomId?: string;
    limit?: number;
  }): Promise<{ ok: boolean; processed: number; stored: number; skipped: number; embeddingCount: number } | null> {
    this.requireToken();
    const res = await this.request(`${this.baseUrl}/search/messages/backfill`, {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(options ?? {}),
    });
    if (!res.ok) throw new Error(`backfillMessageEmbeddings failed: ${res.status}`);
    return (await res.json()) as {
      ok: boolean;
      processed: number;
      stored: number;
      skipped: number;
      embeddingCount: number;
    };
  }

  /** Unified inbox summary (P12-C). Optional `where` filter (Portal §6) — server-side when passed as query params. */
  async getInbox(query?: FluxyInboxQuery): Promise<FluxyInboxSummary | null> {
    await this.resolveToken();
    this.requireToken();
    const url = new URL("/inbox", this.baseUrl);
    if (query?.roomId) url.searchParams.set("roomId", query.roomId);
    if (query?.where) url.searchParams.set("where", JSON.stringify(query.where));
    const res = await this.request(url.toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`getInbox failed: ${res.status}`);
    return (await res.json()) as FluxyInboxSummary;
  }

  async listCannedResponses(category?: string): Promise<
    Array<{ id: string; shortcut: string; title: string; body: string; category?: string | null }>
  > {
    this.requireToken("listCannedResponses requires JWT token");
    const url = new URL("/support/canned-responses", this.baseUrl);
    if (category) url.searchParams.set("category", category);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`listCannedResponses failed: ${res.status}`);
    const body = (await res.json()) as {
      responses?: Array<{ id: string; shortcut: string; title: string; body: string; category?: string | null }>;
    };
    return body.responses ?? [];
  }

  async useCannedResponse(id: string): Promise<void> {
    this.requireToken("useCannedResponse requires JWT token");
    const url = new URL(
      `/support/canned-responses/${encodeURIComponent(id)}/use`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { method: "POST", headers: this.authHeaders() });
    if (!res.ok) throw new Error(`useCannedResponse failed: ${res.status}`);
  }

  /** Chatwoot `canned_responses#create`. */
  async createCannedResponse(input: {
    shortcut: string;
    title: string;
    body: string;
    category?: string | null;
  }): Promise<{ id: string }> {
    this.requireToken("createCannedResponse requires JWT token");
    const url = new URL("/support/canned-responses", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = (await res.json()) as { ok?: boolean; id?: string; error?: string };
    if (!res.ok || !body.id) throw new Error(body.error || `createCannedResponse failed: ${res.status}`);
    return { id: body.id };
  }

  async updateCannedResponse(
    id: string,
    input: { title?: string; body?: string; category?: string | null },
  ): Promise<void> {
    this.requireToken("updateCannedResponse requires JWT token");
    const url = new URL(`/support/canned-responses/${encodeURIComponent(id)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`updateCannedResponse failed: ${res.status}`);
  }

  async deleteCannedResponse(id: string): Promise<void> {
    this.requireToken("deleteCannedResponse requires JWT token");
    const url = new URL(`/support/canned-responses/${encodeURIComponent(id)}`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    if (!res.ok) throw new Error(`deleteCannedResponse failed: ${res.status}`);
  }

  async getPendingCsat(roomId: string): Promise<{ id: string; ticketId: string; surveyType: string } | null> {
    this.requireToken("getPendingCsat requires JWT token");
    const url = new URL("/support/csat/pending", this.baseUrl);
    url.searchParams.set("roomId", roomId);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getPendingCsat failed: ${res.status}`);
    const body = (await res.json()) as { survey?: { id: string; ticketId: string; surveyType: string } | null };
    return body.survey ?? null;
  }

  async triggerCsat(roomId: string): Promise<{ ok?: boolean; surveyId?: string }> {
    this.requireToken("triggerCsat requires JWT token");
    const url = new URL("/support/csat/trigger", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ roomId }),
    });
    if (!res.ok) throw new Error(`triggerCsat failed: ${res.status}`);
    return (await res.json()) as { ok?: boolean; surveyId?: string };
  }

  async respondCsat(surveyId: string, rating: number, feedback?: string): Promise<void> {
    this.requireToken("respondCsat requires JWT token");
    const url = new URL(`/support/csat/${encodeURIComponent(surveyId)}/respond`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ rating, feedback }),
    });
    if (!res.ok) throw new Error(`respondCsat failed: ${res.status}`);
  }

  async snoozeRoom(
    roomId: string,
    options: { until?: string; minutes?: number; hours?: number },
  ): Promise<{ ok: boolean; snoozeUntil?: string } | null> {
    this.requireToken();
    const url = new URL(
      `/inbox/rooms/${encodeURIComponent(roomId)}/snooze`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, {
      method: "PUT",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(options),
    });
    if (!res.ok) throw new Error(`snoozeRoom failed: ${res.status}`);
    return (await res.json()) as { ok: boolean; snoozeUntil?: string };
  }

  async unsnoozeRoom(roomId: string): Promise<{ ok: boolean } | null> {
    this.requireToken();
    const url = new URL(
      `/inbox/rooms/${encodeURIComponent(roomId)}/snooze`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, { method: "DELETE", headers: this.authHeaders() });
    if (!res.ok) throw new Error(`unsnoozeRoom failed: ${res.status}`);
    return (await res.json()) as { ok: boolean };
  }

  /** Stream `channel.mute()` — skip inbox_updated for this room. */
  async muteChannel(roomId: string, expiration?: string | null): Promise<{ muted: boolean; mutedUntil?: string | null }> {
    this.requireToken("muteChannel requires JWT token");
    const url = new URL(`/inbox/rooms/${encodeURIComponent(roomId)}/mute`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PUT",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ expiration: expiration ?? null }),
    });
    if (!res.ok) throw new Error(`muteChannel failed: ${res.status}`);
    return (await res.json()) as { muted: boolean; mutedUntil?: string | null };
  }

  async unmuteChannel(roomId: string): Promise<{ muted: boolean }> {
    this.requireToken("unmuteChannel requires JWT token");
    const url = new URL(`/inbox/rooms/${encodeURIComponent(roomId)}/mute`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    if (!res.ok) throw new Error(`unmuteChannel failed: ${res.status}`);
    return (await res.json()) as { muted: boolean };
  }

  async getChannelMute(roomId: string): Promise<{ muted: boolean; mutedUntil?: string | null }> {
    this.requireToken("getChannelMute requires JWT token");
    const url = new URL(`/inbox/rooms/${encodeURIComponent(roomId)}/mute`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getChannelMute failed: ${res.status}`);
    return (await res.json()) as { muted: boolean; mutedUntil?: string | null };
  }

  async createInboxFollowUp(input: {
    roomId: string;
    messageId?: number | null;
    note?: string | null;
    dueAt?: string | null;
  }): Promise<{ ok: boolean; id: string } | null> {
    this.requireToken();
    const res = await this.request(new URL("/inbox/follow-ups", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`createInboxFollowUp failed: ${res.status}`);
    return (await res.json()) as { ok: boolean; id: string };
  }

  async completeInboxFollowUp(id: string): Promise<{ ok: boolean } | null> {
    this.requireToken();
    const url = new URL(`/inbox/follow-ups/${encodeURIComponent(id)}`, this.baseUrl).toString();
    const res = await this.request(url, {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "done" }),
    });
    if (!res.ok) throw new Error(`completeInboxFollowUp failed: ${res.status}`);
    return (await res.json()) as { ok: boolean };
  }

  /** Agent task queue (P13-T4) â€” requires moderator/admin/owner JWT. */
  async getAgentQueue(options?: {
    status?: "resolved" | "cancelled";
    assignee?: "me" | "all";
    limit?: number;
  }): Promise<FluxyAgentQueueSummary | null> {
    this.requireToken();
    const url = new URL("/agent-queue", this.baseUrl);
    if (options?.status) url.searchParams.set("status", options.status);
    if (options?.assignee) url.searchParams.set("assignee", options.assignee);
    if (options?.limit) url.searchParams.set("limit", String(options.limit));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getAgentQueue failed: ${res.status}`);
    return (await res.json()) as FluxyAgentQueueSummary;
  }

  async createAgentTask(input: {
    roomId: string;
    note?: string | null;
    priority?: number;
    slaMinutes?: number;
  }): Promise<FluxyAgentTask | null> {
    this.requireToken();
    const res = await this.request(new URL("/agent-queue", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`createAgentTask failed: ${res.status}`);
    return (await res.json()) as FluxyAgentTask;
  }

  async claimAgentTask(taskId: string): Promise<{ ok: boolean } | null> {
    this.requireToken();
    const url = new URL(
      `/agent-queue/${encodeURIComponent(taskId)}/claim`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, { method: "POST", headers: this.authHeaders() });
    if (!res.ok) throw new Error(`claimAgentTask failed: ${res.status}`);
    return (await res.json()) as { ok: boolean };
  }

  async releaseAgentTask(taskId: string): Promise<{ ok: boolean } | null> {
    this.requireToken();
    const url = new URL(
      `/agent-queue/${encodeURIComponent(taskId)}/release`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, { method: "POST", headers: this.authHeaders() });
    if (!res.ok) throw new Error(`releaseAgentTask failed: ${res.status}`);
    return (await res.json()) as { ok: boolean };
  }

  async resolveAgentTask(
    taskId: string,
    input: { status: "resolved" | "cancelled"; disposition?: string | null },
  ): Promise<{ ok: boolean } | null> {
    this.requireToken();
    const url = new URL(`/agent-queue/${encodeURIComponent(taskId)}`, this.baseUrl).toString();
    const res = await this.request(url, {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`resolveAgentTask failed: ${res.status}`);
    return (await res.json()) as { ok: boolean };
  }

  async getAgentDispositions(): Promise<{ dispositions: FluxyAgentDisposition[] } | null> {
    this.requireToken();
    const res = await this.request(new URL("/agent-queue/dispositions", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`getAgentDispositions failed: ${res.status}`);
    return (await res.json()) as { dispositions: FluxyAgentDisposition[] };
  }

  async getAgentQueueStats(): Promise<{
    total: number;
    breakdown: Array<FluxyAgentDisposition & { count: number }>;
    unknown: Array<{ code: string; count: number }>;
  } | null> {
    this.requireToken();
    const res = await this.request(new URL("/admin/agent-queue/stats", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`getAgentQueueStats failed: ${res.status}`);
    return (await res.json()) as {
      total: number;
      breakdown: Array<FluxyAgentDisposition & { count: number }>;
      unknown: Array<{ code: string; count: number }>;
    };
  }

  async getRoomHandoff(roomId: string): Promise<{
    handoff: FluxyRoomHandoffState;
    dispositions?: FluxyAgentDisposition[];
  } | null> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/handoff`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getRoomHandoff failed: ${res.status}`);
    return (await res.json()) as {
      handoff: FluxyRoomHandoffState;
      dispositions?: FluxyAgentDisposition[];
    };
  }

  async requestRoomHandoff(
    roomId: string,
    input?: { agentId?: string; note?: string | null },
  ): Promise<{ ok: boolean; handoff?: FluxyRoomHandoffState } | null> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/handoff`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input ?? {}),
    });
    if (!res.ok) throw new Error(`requestRoomHandoff failed: ${res.status}`);
    return (await res.json()) as { ok: boolean; handoff?: FluxyRoomHandoffState };
  }

  async listCustomDomains(): Promise<{ domains: FluxyCustomDomain[] } | null> {
    this.requireToken();
    const res = await this.request(new URL("/admin/custom-domains", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`listCustomDomains failed: ${res.status}`);
    return (await res.json()) as { domains: FluxyCustomDomain[] };
  }

  async createCustomDomain(input: {
    hostname: string;
    defaultRoomId?: string | null;
    brandName?: string | null;
    brandLogoUrl?: string | null;
    allowedOrigins?: string[];
  }): Promise<FluxyCustomDomain | null> {
    this.requireToken();
    const res = await this.request(new URL("/admin/custom-domains", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`createCustomDomain failed: ${res.status}`);
    return (await res.json()) as FluxyCustomDomain;
  }

  async updateCustomDomain(
    id: string,
    input: {
      status?: "pending" | "active" | "disabled";
      defaultRoomId?: string | null;
      brandName?: string | null;
      brandLogoUrl?: string | null;
      allowedOrigins?: string[];
    },
  ): Promise<FluxyCustomDomain | null> {
    this.requireToken();
    const url = new URL(`/admin/custom-domains/${encodeURIComponent(id)}`, this.baseUrl).toString();
    const res = await this.request(url, {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`updateCustomDomain failed: ${res.status}`);
    return (await res.json()) as FluxyCustomDomain;
  }

  async deleteCustomDomain(id: string): Promise<{ ok: boolean } | null> {
    this.requireToken();
    const url = new URL(`/admin/custom-domains/${encodeURIComponent(id)}`, this.baseUrl).toString();
    const res = await this.request(url, { method: "DELETE", headers: this.authHeaders() });
    if (!res.ok) throw new Error(`deleteCustomDomain failed: ${res.status}`);
    return (await res.json()) as { ok: boolean };
  }

  async getPublicHostConfig(): Promise<FluxyPublicHostConfig | null> {
    const res = await this.request(new URL("/public/host-config", this.baseUrl).toString());
    if (!res.ok) throw new Error(`getPublicHostConfig failed: ${res.status}`);
    return (await res.json()) as FluxyPublicHostConfig;
  }

  /** P12-J â€” Flagship flags with env fallback; optional JWT for user targeting. */
  async getFeatureFlags(): Promise<FluxyClientFeatureFlags> {
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await this.request(new URL("/client/feature-flags", this.baseUrl).toString(), {
      headers,
    });
    if (!res.ok) throw new Error(`getFeatureFlags failed: ${res.status}`);
    return (await res.json()) as FluxyClientFeatureFlags;
  }

  /** Server-authored SDK defaults from `fluxy.config` (`GET /config/client`). */
  async getClientConfig(): Promise<{
    client: import("@fluxy-chat/config").FluxyClientDefaults;
    source: string;
  } | null> {
    const res = await this.request(new URL("/config/client", this.baseUrl).toString());
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`getClientConfig failed: ${res.status}`);
    return (await res.json()) as {
      client: import("@fluxy-chat/config").FluxyClientDefaults;
      source: string;
    };
  }

  async getEmbedConfig(): Promise<{ config: FluxyEmbedConfig; snippet: string } | null> {
    this.requireToken();
    const res = await this.request(new URL("/admin/embed-config", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`getEmbedConfig failed: ${res.status}`);
    return (await res.json()) as { config: FluxyEmbedConfig; snippet: string };
  }

  async updateEmbedConfig(input: {
    enabled?: boolean;
    defaultRoomId?: string | null;
    allowedOrigins?: string[];
    zIndex?: number;
    launcherTitle?: string | null;
    theme?: Partial<FluxyEmbedTheme>;
    proactiveTriggers?: FluxyEmbedProactiveTrigger[];
  }): Promise<{ config: FluxyEmbedConfig; snippet: string } | null> {
    this.requireToken();
    const res = await this.request(new URL("/admin/embed-config", this.baseUrl).toString(), {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`updateEmbedConfig failed: ${res.status}`);
    return (await res.json()) as { config: FluxyEmbedConfig; snippet: string };
  }

  async getPublicEmbedConfig(): Promise<FluxyPublicEmbedConfig | null> {
    const res = await this.request(new URL("/public/embed-config", this.baseUrl).toString());
    if (!res.ok) throw new Error(`getPublicEmbedConfig failed: ${res.status}`);
    return (await res.json()) as FluxyPublicEmbedConfig;
  }

  async resolveRoomHandoff(
    roomId: string,
    disposition: string,
  ): Promise<{ ok: boolean } | null> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/handoff`,
      this.baseUrl,
    ).toString();
    const res = await this.request(url, {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ disposition }),
    });
    if (!res.ok) throw new Error(`resolveRoomHandoff failed: ${res.status}`);
    return (await res.json()) as { ok: boolean };
  }

  /**
   * Upload to Worker `POST /upload` (requires JWT). Returns attachment fields for composing a message.
   */
  async uploadFile(roomId: string, file: File): Promise<FluxyChatAttachment> {
    this.requireToken("JWT is required for uploads");
    const contentType = file.type || "application/octet-stream";
    const url = new URL("/upload", this.baseUrl).toString();
    const res = await this.request(url, {
      method: "POST",
      headers: {
        "Content-Type": contentType,
        Authorization: `Bearer ${this.token}`,
        "X-File-Name": file.name.slice(0, 255),
        "X-Room-Id": roomId,
      },
      body: file,
    });
    if (!res.ok) {
      throw new Error(`Upload failed: ${res.status}`);
    }
    const json = (await res.json()) as {
      file?: { url?: string; name?: string; size?: number; contentType?: string };
    };
    const f = json.file;
    if (!f?.url) throw new Error("Invalid upload response");
    return {
      kind: inferAttachmentKind(contentType, file.name || f.name || ""),
      url: f.url,
      name: (f.name || file.name || "upload").slice(0, 255),
      sizeBytes: typeof f.size === "number" ? f.size : file.size,
      contentType,
    };
  }

  /**
   * Download the raw bytes of an uploaded attachment (`GET /attachments/...`,
   * JWT required). For confidential-room attachments these bytes are the
   * ciphertext blob; decryption is the caller's job (see
   * `ConfidentialRoomClient.decryptAttachmentBytes`).
   */
  async downloadFileBytes(url: string): Promise<Uint8Array> {
    this.requireToken("JWT is required to download attachments");
    const target = url.startsWith("http") ? url : new URL(url, this.baseUrl).toString();
    const res = await this.request(target, { headers: this.authHeaders() });
    if (!res.ok) {
      throw new Error(`Download failed: ${res.status}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  /**
   * Generate an image via Worker `POST /ai-images/generate` (requires JWT).
   * Returns attachment fields suitable for composing a chat message when successful.
   */
  async generateAiImage(
    roomId: string,
    prompt: string,
    options?: {
      size?: string;
      quality?: string;
      style?: string;
      model?: string;
      messageId?: number;
    },
  ): Promise<{
    ok: boolean;
    attachment?: FluxyChatAttachment;
    id?: string;
    revisedPrompt?: string;
    error?: string;
    details?: string;
  }> {
    this.requireToken("JWT is required for image generation");
    const url = new URL("/ai-images/generate", this.baseUrl).toString();
    const res = await this.request(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        roomId,
        prompt,
        size: options?.size,
        quality: options?.quality,
        style: options?.style,
        model: options?.model,
        messageId: options?.messageId,
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      details?: string;
      id?: string;
      imageUrl?: string;
      revisedPrompt?: string;
    };
    if (!res.ok || !json.ok || !json.imageUrl) {
      return {
        ok: false,
        error: json.error || `Image generation failed (${res.status})`,
        details: json.details,
      };
    }
    const imageUrl = json.imageUrl.startsWith("http")
      ? json.imageUrl
      : new URL(json.imageUrl, this.baseUrl).toString();
    return {
      ok: true,
      id: json.id,
      revisedPrompt: json.revisedPrompt,
      attachment: {
        kind: "image",
        url: imageUrl,
        name: `generated-${json.id?.slice(0, 8) || "image"}.png`,
        contentType: "image/png",
      },
    };
  }

  async getMessageRest(messageId: number): Promise<FluxyChatMessage> {
    const url = new URL(`/messages/${messageId}`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      message?: FluxyChatMessage;
      error?: string;
    };
    if (res.status === 404) {
      throw new FluxyErrorInfo({
        identifier: "message_not_found",
        operation: "get message",
        reason: body.error ?? "message not found",
      });
    }
    if (!res.ok || !body.message) {
      throw new Error(unableTo("get message", body.error ?? `HTTP ${res.status}`));
    }
    return body.message;
  }

  async getMessageVersionsRest(roomId: string, messageId: number): Promise<FluxyChatMessage[]> {
    const url = new URL(`/messages/${messageId}/versions`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      items?: FluxyChatMessage[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("get message versions", body.error ?? `HTTP ${res.status}`));
    }
    const items = Array.isArray(body.items) ? body.items : [];
    return items.filter((row) => !row.roomId || row.roomId === roomId);
  }

  // ── Wave E: chat core ──────────────────────────────────────────────

  async saveMessageRest(messageId: number): Promise<{ ok: boolean; saved: boolean }> {
    const url = new URL(`/messages/${messageId}/save`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "POST", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("save message", body.error ?? `HTTP ${res.status}`));
    }
    return { ok: true, saved: true };
  }

  async unsaveMessageRest(messageId: number): Promise<{ ok: boolean; saved: boolean }> {
    const url = new URL(`/messages/${messageId}/save`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("unsave message", body.error ?? `HTTP ${res.status}`));
    }
    return { ok: true, saved: false };
  }

  async listSavedMessagesRest(limit = 50): Promise<FluxySavedMessage[]> {
    const url = new URL("/saved-messages", this.baseUrl);
    url.searchParams.set("limit", String(limit));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      items?: FluxySavedMessage[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("list saved messages", body.error ?? `HTTP ${res.status}`));
    }
    return Array.isArray(body.items) ? body.items : [];
  }

  async forwardMessageRest(
    messageId: number,
    targetRoomId: string,
  ): Promise<FluxyChatMessage | null> {
    const url = new URL(`/messages/${messageId}/forward`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ targetRoomId }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      message?: FluxyChatMessage;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("forward message", body.error ?? `HTTP ${res.status}`));
    }
    return body.message ?? null;
  }

  async listUserGroupsRest(): Promise<FluxyUserGroup[]> {
    const url = new URL("/user-groups", this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      groups?: FluxyUserGroup[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("list user groups", body.error ?? `HTTP ${res.status}`));
    }
    return Array.isArray(body.groups) ? body.groups : [];
  }

  async createUserGroupRest(name: string, memberIds: string[] = []): Promise<FluxyUserGroup | null> {
    const url = new URL("/user-groups", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ name, memberIds }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      group?: FluxyUserGroup;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("create user group", body.error ?? `HTTP ${res.status}`));
    }
    return body.group ?? null;
  }

  async deleteUserGroupRest(groupId: string): Promise<void> {
    const url = new URL(`/user-groups/${encodeURIComponent(groupId)}`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("delete user group", body.error ?? `HTTP ${res.status}`));
    }
  }

  async addUserGroupMembersRest(groupId: string, userIds: string[]): Promise<void> {
    const url = new URL(`/user-groups/${encodeURIComponent(groupId)}/members`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ userIds }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("add user group members", body.error ?? `HTTP ${res.status}`));
    }
  }

  async removeUserGroupMemberRest(groupId: string, userId: string): Promise<void> {
    const url = new URL(
      `/user-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("remove user group member", body.error ?? `HTTP ${res.status}`));
    }
  }

  async listRoomFoldersRest(): Promise<FluxyRoomFolder[]> {
    const url = new URL("/room-folders", this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      folders?: FluxyRoomFolder[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("list room folders", body.error ?? `HTTP ${res.status}`));
    }
    return Array.isArray(body.folders) ? body.folders : [];
  }

  async createRoomFolderRest(name: string): Promise<FluxyRoomFolder | null> {
    const url = new URL("/room-folders", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ name }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      folder?: FluxyRoomFolder;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("create room folder", body.error ?? `HTTP ${res.status}`));
    }
    return body.folder ?? null;
  }

  async renameRoomFolderRest(folderId: string, name: string): Promise<void> {
    const url = new URL(`/room-folders/${encodeURIComponent(folderId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ name }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("rename room folder", body.error ?? `HTTP ${res.status}`));
    }
  }

  async deleteRoomFolderRest(folderId: string): Promise<void> {
    const url = new URL(`/room-folders/${encodeURIComponent(folderId)}`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("delete room folder", body.error ?? `HTTP ${res.status}`));
    }
  }

  async setRoomFolderItemRest(folderId: string, roomId: string): Promise<void> {
    const url = new URL(`/room-folders/${encodeURIComponent(folderId)}/rooms`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ roomId }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("move room to folder", body.error ?? `HTTP ${res.status}`));
    }
  }

  async removeRoomFolderItemRest(folderId: string, roomId: string): Promise<void> {
    const url = new URL(
      `/room-folders/${encodeURIComponent(folderId)}/rooms/${encodeURIComponent(roomId)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("remove room from folder", body.error ?? `HTTP ${res.status}`));
    }
  }

  async listNotificationKeywordsRest(): Promise<FluxyNotificationKeyword[]> {
    const url = new URL("/notification-keywords", this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      keywords?: FluxyNotificationKeyword[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("list notification keywords", body.error ?? `HTTP ${res.status}`));
    }
    return Array.isArray(body.keywords) ? body.keywords : [];
  }

  async addNotificationKeywordRest(word: string): Promise<void> {
    const url = new URL("/notification-keywords", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ word }),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("add notification keyword", body.error ?? `HTTP ${res.status}`));
    }
  }

  async removeNotificationKeywordRest(word: string): Promise<void> {
    const url = new URL(`/notification-keywords/${encodeURIComponent(word)}`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("remove notification keyword", body.error ?? `HTTP ${res.status}`));
    }
  }

  async listCustomEmojisRest(): Promise<FluxyCustomEmoji[]> {
    const url = new URL("/custom-emojis", this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      emojis?: FluxyCustomEmoji[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("list custom emojis", body.error ?? `HTTP ${res.status}`));
    }
    return Array.isArray(body.emojis) ? body.emojis : [];
  }

  async createCustomEmojiRest(name: string, imageUrl: string): Promise<FluxyCustomEmoji | null> {
    const url = new URL("/custom-emojis", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ name, imageUrl }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      emoji?: FluxyCustomEmoji;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("create custom emoji", body.error ?? `HTTP ${res.status}`));
    }
    return body.emoji ?? null;
  }

  async deleteCustomEmojiRest(id: string): Promise<void> {
    const url = new URL(`/custom-emojis/${encodeURIComponent(id)}`, this.baseUrl);
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("delete custom emoji", body.error ?? `HTTP ${res.status}`));
    }
  }

  async listRoomBookmarksRest(roomId: string): Promise<FluxyRoomBookmark[]> {
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/bookmarks`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      bookmarks?: FluxyRoomBookmark[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("list room bookmarks", body.error ?? `HTTP ${res.status}`));
    }
    return Array.isArray(body.bookmarks) ? body.bookmarks : [];
  }

  async createRoomBookmarkRest(
    roomId: string,
    label: string,
    url: string,
  ): Promise<FluxyRoomBookmark | null> {
    const target = new URL(`/rooms/${encodeURIComponent(roomId)}/bookmarks`, this.baseUrl);
    const res = await this.request(target.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ label, url }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      bookmark?: FluxyRoomBookmark;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(unableTo("create room bookmark", body.error ?? `HTTP ${res.status}`));
    }
    return body.bookmark ?? null;
  }

  async deleteRoomBookmarkRest(roomId: string, id: string): Promise<void> {
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/bookmarks/${encodeURIComponent(id)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { method: "DELETE", headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !body.ok) {
      throw new Error(unableTo("delete room bookmark", body.error ?? `HTTP ${res.status}`));
    }
  }

  async editMessageRest(
    messageId: number,
    content: string,
    extras?: {
      metadata?: Record<string, unknown>;
      headers?: Record<string, string>;
      description?: string;
      operationMetadata?: Record<string, unknown>;
    },
  ): Promise<FluxyChatMessage | null> {
    this.requireToken();
    const url = new URL(`/messages/${messageId}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        content,
        ...(extras?.metadata ? { metadata: extras.metadata } : {}),
        ...(extras?.headers ? { headers: extras.headers } : {}),
        ...(extras?.description ? { description: extras.description } : {}),
        ...(extras?.operationMetadata ? { operationMetadata: extras.operationMetadata } : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { message?: FluxyChatMessage };
    if (!res.ok) {
      throw new Error(`Failed to edit message: ${res.status}`);
    }
    return body.message ?? null;
  }

  async deleteMessageRest(
    messageId: number,
    details?: {
      description?: string;
      metadata?: Record<string, unknown>;
      roomId?: string;
      clientMessageId?: string;
    },
  ): Promise<FluxyChatMessage | null> {
    this.requireToken("Failed to delete message: unauthenticated");
    const pathId =
      Number.isFinite(Number(messageId)) && Number(messageId) > 0 ? Number(messageId) : 0;
    const url = new URL(`/messages/${pathId || "0"}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        ...(details?.description ? { description: details.description } : {}),
        ...(details?.metadata ? { operationMetadata: details.metadata } : {}),
        ...(details?.roomId ? { roomId: details.roomId } : {}),
        ...(details?.clientMessageId ? { clientMessageId: details.clientMessageId } : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      message?: FluxyChatMessage;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(body.error ? `Failed to delete message: ${body.error}` : `Failed to delete message: ${res.status}`);
    }
    return body.message ?? null;
  }

  async branchRoomFromMessageRest(
    roomId: string,
    fromMessageId: number,
    options?: { agentId?: string; agentIds?: string[] },
  ): Promise<{ deletedIds: number[] }> {
    this.requireToken("branchRoomFromMessage requires authentication");
    const url = new URL(`/rooms/${roomId}/branch`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        fromMessageId,
        agentId: options?.agentId,
        agentIds: options?.agentIds,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const reason = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
      throw new Error(`Failed to branch room: ${reason}`);
    }
    const body = await res.json();
    return { deletedIds: Array.isArray(body.deletedIds) ? body.deletedIds : [] };
  }

  async replayCounterfactual(
    roomId: string,
    payload: {
      originalRunId: string;
      toolCallId: string;
      modifiedParams?: Record<string, unknown>;
      fromMessageId?: number | null;
      dryRun?: boolean;
      agentId?: string;
    },
  ): Promise<{
    ok: boolean;
    runId: string;
    branchId: string;
    dryRun: boolean;
    sideEffect?: boolean;
    costWarning?: string | null;
    run: Record<string, unknown>;
    original: Record<string, unknown>;
  }> {
    this.requireToken("replayCounterfactual requires authentication");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/counterfactual`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const reason = typeof body?.error === "string" ? body.error : `HTTP ${res.status}`;
      throw new Error(`Counterfactual replay failed: ${reason}`);
    }
    return res.json();
  }

  async listCounterfactualRuns(
    roomId: string,
    originalRunId: string,
  ): Promise<{ original: Record<string, unknown>; alternatives: Record<string, unknown>[] }> {
    this.requireToken("listCounterfactualRuns requires authentication");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/counterfactuals`, this.baseUrl);
    url.searchParams.set("originalRunId", originalRunId);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list counterfactual runs: ${res.status}`);
    return res.json();
  }

  async getClientReactionsRest(
    messageId: number,
    userId?: string,
  ): Promise<import("./room-messages").FluxyClientReactions> {
    const url = new URL(`/messages/${messageId}/reactions`, this.baseUrl);
    if (userId?.trim()) url.searchParams.set("userId", userId.trim());
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      userId?: string;
      names?: string[];
      unique?: import("./reaction-summary").FluxyMessageReactionSummary["unique"];
      distinct?: import("./reaction-summary").FluxyMessageReactionSummary["distinct"];
      multiple?: unknown;
      error?: string;
    };
    if (res.status === 404) {
      throw new FluxyErrorInfo({
        identifier: "message_not_found",
        operation: "get client reactions",
        reason: body.error ?? "message not found",
      });
    }
    if (!res.ok) {
      throw new Error(unableTo("get client reactions", body.error ?? `HTTP ${res.status}`));
    }
    const folded = parseReactionSummary(messageId, body);
    return {
      userId: body.userId ?? userId ?? this.userId,
      names: Array.isArray(body.names) ? body.names : [],
      unique: folded.unique,
      distinct: folded.distinct,
      multiple: folded.multiple,
    };
  }

  async getReactionSummaryRest(messageId: number): Promise<import("./reaction-summary").FluxyMessageReactionSummary> {
    const url = new URL(`/messages/${messageId}/reactions/summary`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    const body = (await res.json().catch(() => ({}))) as {
      messageId?: number;
      unique?: import("./reaction-summary").FluxyMessageReactionSummary["unique"];
      error?: string;
    };
    if (res.status === 404) {
      throw new FluxyErrorInfo({
        identifier: "message_not_found",
        operation: "get reaction summary",
        reason: body.error ?? "message not found",
      });
    }
    if (!res.ok) {
      throw new Error(unableTo("get reaction summary", body.error ?? `HTTP ${res.status}`));
    }
    return parseReactionSummary(messageId, body);
  }

  async sendReactionRest(
    messageId: number,
    emoji: string,
    op: "add" | "remove" = "add",
    extras?: { type?: "unique" | "distinct" | "multiple"; count?: number },
  ): Promise<void> {
    this.requireToken();
    const url = new URL(`/messages/${messageId}/reactions`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: op === "remove" ? "DELETE" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        ...(emoji ? { emoji } : {}),
        ...(extras?.type ? { type: extras.type } : {}),
        ...(extras?.count != null ? { count: extras.count } : {}),
      }),
    });
    if (!res.ok) {
      throw new Error(`Failed to update reaction: ${res.status}`);
    }
  }

  async listNotifications(options?: {
    limit?: number;
    unreadOnly?: boolean;
  }): Promise<FluxyInAppNotification[]> {
    this.requireToken();
    const url = new URL("/notifications", this.baseUrl);
    if (options?.limit) url.searchParams.set("limit", String(options.limit));
    if (options?.unreadOnly) url.searchParams.set("unreadOnly", "1");
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list notifications: ${res.status}`);
    const body = await res.json();
    return body.notifications ?? [];
  }

  async markNotificationRead(notificationId: number): Promise<void> {
    this.requireToken();
    const url = new URL(
      `/notifications/${notificationId}/read`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to mark notification read: ${res.status}`);
  }

  async markAllNotificationsRead(): Promise<void> {
    this.requireToken();
    const url = new URL("/notifications/read-all", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to mark notifications read: ${res.status}`);
  }

  async markReadRest(roomId: string, messageId: number): Promise<void> {
    this.requireToken();
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/read`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({ messageId }),
    });
    if (!res.ok) {
      throw new Error(`Failed to mark read: ${res.status}`);
    }
  }

  async patchRoomConfig(roomId: string, patch: Record<string, unknown>): Promise<unknown> {
    this.requireToken("patchRoomConfig requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/config`, this.baseUrl).toString(),
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify(patch),
      },
    );
    if (!res.ok) throw new Error(`patchRoomConfig failed: ${res.status}`);
    return res.json();
  }

  /** Stream `channel.enableSlowMode(coolDownInterval)`. */
  async enableSlowMode(roomId: string, coolDownInterval: number): Promise<unknown> {
    return this.patchRoomConfig(roomId, { slowModeSeconds: coolDownInterval });
  }

  async disableSlowMode(roomId: string): Promise<unknown> {
    return this.patchRoomConfig(roomId, { slowModeSeconds: 0 });
  }

  /** Stream `channel.markUnread({ message_id })` — rewind the room watermark. */
  async markUnreadRest(roomId: string, messageId: number): Promise<FluxyRoomCatchUp> {
    this.requireToken();
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/unread`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({ messageId }),
    });
    if (!res.ok) {
      throw new Error(`Failed to mark unread: ${res.status}`);
    }
    const body = await res.json();
    return {
      unreadCount: Number(body.unreadCount) || 0,
      lastReadMessageId: Number(body.lastReadMessageId) || 0,
      firstUnreadMessageId:
        body.firstUnreadMessageId != null ? Number(body.firstUnreadMessageId) : null,
    };
  }

  async getRoomCatchUp(roomId: string): Promise<FluxyRoomCatchUp> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/unread`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) {
      throw new Error(`Failed to get room catch-up: ${res.status}`);
    }
    const body = await res.json();
    return {
      unreadCount: Number(body.unreadCount) || 0,
      lastReadMessageId: Number(body.lastReadMessageId) || 0,
      firstUnreadMessageId:
        body.firstUnreadMessageId != null ? Number(body.firstUnreadMessageId) : null,
    };
  }

  async getRoomCatchUpDigest(roomId: string): Promise<FluxyRoomCatchUp> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/catch-up/digest`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) {
      throw new Error(`Failed to get catch-up digest: ${res.status}`);
    }
    const body = await res.json();
    return {
      unreadCount: Number(body.unreadCount) || 0,
      lastReadMessageId: Number(body.lastReadMessageId) || 0,
      firstUnreadMessageId:
        body.firstUnreadMessageId != null ? Number(body.firstUnreadMessageId) : null,
      digest: typeof body.digest === "string" ? body.digest : null,
      highlights: Array.isArray(body.highlights) ? body.highlights : [],
      messageSampleCount: Number(body.messageSampleCount) || 0,
    };
  }

  async getRoomSentiment(roomId: string, days = 7): Promise<FluxyRoomSentiment | null> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/sentiment`,
      this.baseUrl,
    );
    url.searchParams.set("days", String(days));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) {
      throw new Error(`Failed to get room sentiment: ${res.status}`);
    }
    const body = await res.json();
    if (!body?.ok) return null;
    return {
      roomId: String(body.roomId ?? roomId),
      days: Number(body.days) || days,
      aggregate: body.aggregate ?? {
        mood: "neutral",
        score: 0,
        positive: 0,
        negative: 0,
        neutral: 0,
        total: 0,
      },
      timeline: Array.isArray(body.timeline) ? body.timeline : [],
    };
  }

  async getRoomDraft(roomId: string): Promise<FluxyRoomMessageDraft | null> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/draft`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) {
      throw new Error(`Failed to get room draft: ${res.status}`);
    }
    const body = await res.json();
    const draft = body.draft;
    if (!draft || typeof draft.content !== "string" || !draft.content.trim()) {
      return null;
    }
    return {
      content: draft.content,
      replyToId:
        draft.replyToId != null && draft.replyToId !== ""
          ? Number(draft.replyToId)
          : null,
      updatedAt: String(draft.updatedAt ?? ""),
    };
  }

  async getRoomHealth(roomId: string): Promise<Record<string, unknown>> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/health`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to get room health: ${res.status}`);
    return res.json();
  }

  async pinMessage(
    roomId: string,
    messageId: number | null,
  ): Promise<{ ok: boolean; roomId: string; pinnedMessageId: number | null }> {
    this.requireToken("pinMessage requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/pin`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ messageId }),
    });
    if (!res.ok) throw new Error(`Failed to pin message: ${res.status}`);
    return res.json();
  }

  async terminateRoomConnection(
    roomId: string,
    socketId: string,
    reason?: string,
  ): Promise<{ ok: boolean; closed?: number; socketId?: string }> {
    this.requireToken("terminateRoomConnection requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/terminate-connection`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ socketId, reason }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Failed to terminate connection: ${res.status}`);
    return body;
  }

  async createPoll(
    roomId: string,
    poll: { question: string; options: string[]; allowMultiple?: boolean },
    opts?: { replyTo?: number | null; clientMessageId?: string },
  ): Promise<{ message: Record<string, unknown> }> {
    this.requireToken("createPoll requires JWT token");
    const res = await this.request(new URL("/messages", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId,
        poll,
        replyTo: opts?.replyTo ?? undefined,
        clientMessageId: opts?.clientMessageId,
      }),
    });
    if (!res.ok) throw new Error(`Failed to create poll: ${res.status}`);
    return res.json();
  }

  async votePoll(
    messageId: number,
    optionIndex: number,
  ): Promise<{ ok: boolean; poll: Record<string, unknown> }> {
    this.requireToken("votePoll requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/vote`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ optionIndex }),
    });
    if (!res.ok) throw new Error(`Failed to vote: ${res.status}`);
    return res.json();
  }

  async getPoll(messageId: number): Promise<Record<string, unknown>> {
    this.requireToken("getPoll requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/poll`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to get poll: ${res.status}`);
    const body = await res.json();
    return body.poll ?? body;
  }

  async closePoll(
    messageId: number,
  ): Promise<{ ok: boolean; poll: Record<string, unknown> }> {
    this.requireToken("closePoll requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/poll`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ closed: true }),
    });
    if (!res.ok) throw new Error(`Failed to close poll: ${res.status}`);
    return res.json();
  }

  async createDecision(
    roomId: string,
    decision: {
      content: string;
      requiredRoles?: Array<{ role: string; count: number }>;
      requiredAcks?: number;
      allowedRoles?: string[];
      ttlSeconds?: number;
    },
    opts?: { replyTo?: number | null; clientMessageId?: string },
  ): Promise<{ message: Record<string, unknown> }> {
    this.requireToken("createDecision requires JWT token");
    const res = await this.request(new URL("/messages", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId,
        decision,
        replyTo: opts?.replyTo ?? undefined,
        clientMessageId: opts?.clientMessageId,
      }),
    });
    if (!res.ok) throw new Error(`Failed to create decision: ${res.status}`);
    return res.json();
  }

  async ackDecision(
    messageId: number,
  ): Promise<{ ok: boolean; decision: Record<string, unknown> }> {
    this.requireToken("ackDecision requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/ack`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error(`Failed to ack decision: ${res.status}`);
    return res.json();
  }

  async getDecision(messageId: number): Promise<Record<string, unknown>> {
    this.requireToken("getDecision requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/decision`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to get decision: ${res.status}`);
    const body = await res.json();
    return body.decision ?? body;
  }

  /** Stream `channel.getPinnedMessages()`. */
  async getPinnedMessages(
    roomId: string,
    opts?: { category?: string; limit?: number },
  ): Promise<{ ok: boolean; pins: Array<Record<string, unknown>>; count: number }> {
    return this.listRoomPins(roomId, opts);
  }

  async listRoomPins(
    roomId: string,
    opts?: { category?: string; limit?: number },
  ): Promise<{ ok: boolean; pins: Array<Record<string, unknown>>; count: number }> {
    this.requireToken("listRoomPins requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/pins`,
      this.baseUrl,
    );
    if (opts?.category) url.searchParams.set("category", opts.category);
    if (opts?.limit) url.searchParams.set("limit", String(opts.limit));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list pins: ${res.status}`);
    return res.json();
  }

  async pinRoomMessage(
    roomId: string,
    messageId: number,
    category?: string,
  ): Promise<{ ok: boolean; pin: Record<string, unknown> }> {
    this.requireToken("pinRoomMessage requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/pins`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, category }),
    });
    if (!res.ok) throw new Error(`Failed to pin message: ${res.status}`);
    return res.json();
  }

  async unpinRoomMessage(
    roomId: string,
    messageId: number,
  ): Promise<{ ok: boolean }> {
    this.requireToken("unpinRoomMessage requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/pins/${messageId}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to unpin message: ${res.status}`);
    return res.json();
  }

  async listBreakouts(
    roomId: string,
  ): Promise<{ ok: boolean; breakouts: Array<Record<string, unknown>> }> {
    this.requireToken("listBreakouts requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/breakouts`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list breakouts: ${res.status}`);
    return res.json();
  }

  async createBreakout(
    roomId: string,
    name: string,
  ): Promise<{ ok: boolean; breakout: Record<string, unknown> }> {
    this.requireToken("createBreakout requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/breakouts`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) throw new Error(`Failed to create breakout: ${res.status}`);
    return res.json();
  }

  async closeBreakout(
    roomId: string,
    breakoutId: string,
  ): Promise<{ ok: boolean; closedAt?: string }> {
    this.requireToken("closeBreakout requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/breakouts/${encodeURIComponent(breakoutId)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to close breakout: ${res.status}`);
    return res.json();
  }

  async joinBreakout(roomId: string, breakoutId: string): Promise<{ ok: boolean; memberCount?: number }> {
    this.requireToken("joinBreakout requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/breakouts/${encodeURIComponent(breakoutId)}/join`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to join breakout: ${res.status}`);
    return res.json();
  }

  async moveBreakoutUser(
    roomId: string,
    breakoutId: string,
    userId: string,
  ): Promise<{ ok: boolean }> {
    this.requireToken("moveBreakoutUser requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/breakouts/${encodeURIComponent(breakoutId)}/move`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    if (!res.ok) throw new Error(`Failed to move breakout user: ${res.status}`);
    return res.json();
  }

  async endAllBreakouts(roomId: string): Promise<{ ok: boolean; closed?: string[] }> {
    this.requireToken("endAllBreakouts requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/breakouts/end-all`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to end breakouts: ${res.status}`);
    return res.json();
  }

  async setBreakoutTime(
    roomId: string,
    breakoutId: string,
    minutes: number,
  ): Promise<{ ok: boolean; autoCloseAt?: string }> {
    this.requireToken("setBreakoutTime requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/breakouts/${encodeURIComponent(breakoutId)}/time`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ minutes }),
      },
    );
    if (!res.ok) throw new Error(`Failed to set breakout time: ${res.status}`);
    return res.json();
  }

  async broadcastToBreakouts(roomId: string, content: string): Promise<{ ok: boolean }> {
    this.requireToken("broadcastToBreakouts requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/breakouts/broadcast`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      },
    );
    if (!res.ok) throw new Error(`Failed to broadcast to breakouts: ${res.status}`);
    return res.json();
  }

  /** BBB userSendActivitySign / userSetConnectionAlive — capability `attendance.heartbeat`. */
  async sendAttendanceHeartbeat(roomId: string): Promise<{ ok: boolean }> {
    this.requireToken("sendAttendanceHeartbeat requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/capabilities/events`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          vertical: "edu",
          type: "attendance.heartbeat",
          actor: { id: this.userId, type: "user" },
          idempotencyKey: `attendance-${this.userId}-${Math.floor(Date.now() / 60000)}`,
          payload: { userId: this.userId },
        }),
      },
    );
    if (!res.ok) throw new Error(`Failed to send attendance heartbeat: ${res.status}`);
    return res.json();
  }

  /** BBB `userSetRaiseHand`. */
  async setRaiseHand(roomId: string, raised: boolean): Promise<{ ok: boolean }> {
    this.requireToken("setRaiseHand requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/capabilities/events`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          vertical: "edu",
          type: "edu.hand.raised",
          actor: { id: this.userId, type: "user" },
          idempotencyKey: `hand-${this.userId}-${raised}-${Math.floor(Date.now() / 1000)}`,
          payload: { userId: this.userId, raised },
        }),
      },
    );
    if (!res.ok) throw new Error(`Failed to set raise hand: ${res.status}`);
    return res.json();
  }

  /** BBB `pollSubmitUserTypedVote` against `POST /polls/:id/vote`. */
  async voteTypedPoll(pollId: string, answer: string): Promise<{ ok: boolean }> {
    this.requireToken("voteTypedPoll requires JWT token");
    const res = await this.request(
      new URL(`/polls/${encodeURIComponent(pollId)}/vote`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ answer }),
      },
    );
    if (!res.ok) throw new Error(`Failed to submit typed poll vote: ${res.status}`);
    return res.json();
  }

  /** BBB `timerActivate` / start / stop / setTime / switchMode. */
  async getRoomTimer(roomId: string): Promise<{ ok: boolean; timer: Record<string, unknown> }> {
    this.requireToken("getRoomTimer requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/timer`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to get room timer: ${res.status}`);
    return res.json();
  }

  async activateRoomTimer(
    roomId: string,
    opts?: { mode?: "timer" | "stopwatch"; stopwatch?: boolean; timeMs?: number; running?: boolean },
  ): Promise<{ ok: boolean; timer: Record<string, unknown> }> {
    this.requireToken("activateRoomTimer requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/timer/activate`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(opts ?? {}),
      },
    );
    if (!res.ok) throw new Error(`Failed to activate room timer: ${res.status}`);
    return res.json();
  }

  async startRoomTimer(roomId: string): Promise<{ ok: boolean; timer: Record<string, unknown> }> {
    this.requireToken("startRoomTimer requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/timer/start`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to start room timer: ${res.status}`);
    return res.json();
  }

  async stopRoomTimer(roomId: string): Promise<{ ok: boolean; timer: Record<string, unknown> }> {
    this.requireToken("stopRoomTimer requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/timer/stop`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to stop room timer: ${res.status}`);
    return res.json();
  }

  async resetRoomTimer(roomId: string): Promise<{ ok: boolean; timer: Record<string, unknown> }> {
    this.requireToken("resetRoomTimer requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/timer/reset`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to reset room timer: ${res.status}`);
    return res.json();
  }

  async setRoomTimerTime(roomId: string, timeMs: number): Promise<{ ok: boolean; timer: Record<string, unknown> }> {
    this.requireToken("setRoomTimerTime requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/timer/time`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ timeMs }),
      },
    );
    if (!res.ok) throw new Error(`Failed to set room timer: ${res.status}`);
    return res.json();
  }

  async setRoomTimerMode(
    roomId: string,
    mode: "timer" | "stopwatch",
  ): Promise<{ ok: boolean; timer: Record<string, unknown> }> {
    this.requireToken("setRoomTimerMode requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/timer/mode`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      },
    );
    if (!res.ok) throw new Error(`Failed to switch room timer mode: ${res.status}`);
    return res.json();
  }

  /** LiveKit TokenSource HOW — member JWT, identity is the caller (not admin spoof). */
  async getVoiceToken(
    roomId: string,
    opts?: { displayName?: string; canPublish?: boolean; canSubscribe?: boolean; provider?: string },
  ): Promise<{ ok: boolean; token: Record<string, unknown> }> {
    this.requireToken("getVoiceToken requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/voice/token`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(opts ?? {}),
      },
    );
    if (!res.ok) throw new Error(`Failed to mint voice token: ${res.status}`);
    return res.json();
  }

  async getVoiceStage(roomId: string): Promise<{ ok: boolean; stage: Record<string, unknown> | null }> {
    this.requireToken("getVoiceStage requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/voice-stage`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to get voice stage: ${res.status}`);
    return res.json();
  }

  async setVoiceStageMutedHttp(roomId: string, muted: boolean): Promise<{ ok: boolean }> {
    this.requireToken("setVoiceStageMutedHttp requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/voice-stage/mute`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ muted }),
      },
    );
    if (!res.ok) throw new Error(`Failed to mute voice stage: ${res.status}`);
    return res.json();
  }

  async listWorkflows(opts?: { status?: string; triggerType?: string }): Promise<unknown> {
    this.requireToken("listWorkflows requires JWT token");
    const url = new URL("/api/workflows", this.baseUrl);
    if (opts?.status) url.searchParams.set("status", opts.status);
    if (opts?.triggerType) url.searchParams.set("triggerType", opts.triggerType);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list workflows: ${res.status}`);
    return res.json();
  }

  async createWorkflow(body: {
    name: string;
    triggerType: string;
    actions: Array<Record<string, unknown>>;
    conditions?: unknown;
    description?: string;
  }): Promise<{ id: string }> {
    this.requireToken("createWorkflow requires JWT token");
    const res = await this.request(new URL("/api/workflows", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Failed to create workflow: ${res.status}`);
    return res.json();
  }

  async runWorkflow(workflowId: string, triggerData?: Record<string, unknown>): Promise<{ id: string }> {
    this.requireToken("runWorkflow requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/${encodeURIComponent(workflowId)}/run`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ triggerData: triggerData ?? {} }),
      },
    );
    if (!res.ok) throw new Error(`Failed to run workflow: ${res.status}`);
    return res.json();
  }

  async activateWorkflow(workflowId: string): Promise<{ ok: boolean; status?: string }> {
    this.requireToken("activateWorkflow requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/${encodeURIComponent(workflowId)}/activate`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to activate workflow: ${res.status}`);
    return res.json();
  }

  async deactivateWorkflow(workflowId: string): Promise<{ ok: boolean; status?: string }> {
    this.requireToken("deactivateWorkflow requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/${encodeURIComponent(workflowId)}/deactivate`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to deactivate workflow: ${res.status}`);
    return res.json();
  }

  async getWorkflowExecution(executionId: string): Promise<unknown> {
    this.requireToken("getWorkflowExecution requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/executions/${encodeURIComponent(executionId)}`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to get workflow execution: ${res.status}`);
    return res.json();
  }

  async retryWorkflowExecution(executionId: string): Promise<{ id: string }> {
    this.requireToken("retryWorkflowExecution requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/executions/${encodeURIComponent(executionId)}/retry`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to retry workflow execution: ${res.status}`);
    return res.json();
  }

  async stopWorkflowExecution(executionId: string): Promise<{ ok: boolean; status?: string }> {
    this.requireToken("stopWorkflowExecution requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/executions/${encodeURIComponent(executionId)}/stop`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to stop workflow execution: ${res.status}`);
    return res.json();
  }

  async deleteWorkflowExecution(executionId: string): Promise<{ ok: boolean }> {
    this.requireToken("deleteWorkflowExecution requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/executions/${encodeURIComponent(executionId)}`, this.baseUrl).toString(),
      { method: "DELETE", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to delete workflow execution: ${res.status}`);
    return res.json();
  }

  async deleteWorkflow(workflowId: string): Promise<{ ok: boolean }> {
    this.requireToken("deleteWorkflow requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/${encodeURIComponent(workflowId)}`, this.baseUrl).toString(),
      { method: "DELETE", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to delete workflow: ${res.status}`);
    return res.json();
  }

  async archiveWorkflow(workflowId: string): Promise<{ ok: boolean; status?: string }> {
    this.requireToken("archiveWorkflow requires JWT token");
    const res = await this.request(
      new URL(`/api/workflows/${encodeURIComponent(workflowId)}/archive`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to archive workflow: ${res.status}`);
    return res.json();
  }

  /** n8n production webhook HOW — no JWT; path is the secret. */
  async ingestWorkflowWebhook(
    hookPath: string,
    opts?: { method?: string; body?: unknown; query?: Record<string, string> },
  ): Promise<{ ok: boolean; runs?: unknown[] }> {
    const url = new URL(`/hooks/workflows/${encodeURIComponent(hookPath)}`, this.baseUrl);
    for (const [k, v] of Object.entries(opts?.query || {})) url.searchParams.set(k, v);
    const method = (opts?.method || "POST").toUpperCase();
    const res = await this.request(url.toString(), {
      method,
      headers: opts?.body != null ? { "Content-Type": "application/json" } : undefined,
      body: opts?.body != null ? JSON.stringify(opts.body) : undefined,
    });
    if (!res.ok) throw new Error(`Failed to ingest workflow webhook: ${res.status}`);
    return res.json();
  }

  /** Botpress `event_received` HOW — match active rules, no tenant JS. */
  async dispatchWorkflowEvent(
    triggerType: string,
    triggerData?: Record<string, unknown>,
  ): Promise<{ ok: boolean; runs?: unknown[] }> {
    this.requireToken("dispatchWorkflowEvent requires JWT token");
    const res = await this.request(new URL("/api/workflows/events", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ triggerType, triggerData }),
    });
    if (!res.ok) throw new Error(`Failed to dispatch workflow event: ${res.status}`);
    return res.json();
  }

  /** Botpress conversation/user/bot/workflow state (KV, not tables SKU). */
  async getWorkflowState(
    scope: "conversation" | "user" | "bot" | "workflow",
    scopeId: string,
    key: string,
  ): Promise<{ ok: boolean; value: unknown }> {
    this.requireToken("getWorkflowState requires JWT token");
    const url = new URL("/api/workflows/state", this.baseUrl);
    url.searchParams.set("scope", scope);
    url.searchParams.set("scopeId", scopeId);
    url.searchParams.set("key", key);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to get workflow state: ${res.status}`);
    return res.json();
  }

  async setWorkflowState(
    scope: "conversation" | "user" | "bot" | "workflow",
    scopeId: string,
    key: string,
    value: unknown,
    opts?: { ttlSeconds?: number },
  ): Promise<{ ok: boolean }> {
    this.requireToken("setWorkflowState requires JWT token");
    const res = await this.request(new URL("/api/workflows/state", this.baseUrl).toString(), {
      method: "PUT",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ scope, scopeId, key, value, ttlSeconds: opts?.ttlSeconds }),
    });
    if (!res.ok) throw new Error(`Failed to set workflow state: ${res.status}`);
    return res.json();
  }

  async requestVoiceStageSpeakHttp(roomId: string): Promise<{ ok: boolean }> {
    this.requireToken("requestVoiceStageSpeakHttp requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/voice-stage/request-speak`, this.baseUrl).toString(),
      { method: "POST", headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`Failed to request speak: ${res.status}`);
    return res.json();
  }

  async reportMessage(
    roomId: string,
    messageId: number,
    reason?: string,
  ): Promise<{ ok: boolean }> {
    this.requireToken("reportMessage requires JWT token");
    const res = await this.request(new URL("/reports", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ roomId, messageId, reason }),
    });
    if (!res.ok) throw new Error(`Failed to report message: ${res.status}`);
    return res.json();
  }

  async listBlocks(): Promise<{ userId: string; blockedAt: string }[]> {
    this.requireToken("listBlocks requires JWT token");
    const res = await this.request(new URL("/blocks", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to list blocks: ${res.status}`);
    const body = await res.json();
    return body.blocks ?? [];
  }

  async blockUser(userId: string): Promise<{ ok: boolean }> {
    this.requireToken("blockUser requires JWT token");
    const res = await this.request(new URL("/blocks", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    if (!res.ok) throw new Error(`Failed to block user: ${res.status}`);
    return res.json();
  }

  async unblockUser(userId: string): Promise<{ ok: boolean }> {
    this.requireToken("unblockUser requires JWT token");
    const url = new URL(
      `/blocks/${encodeURIComponent(userId)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to unblock user: ${res.status}`);
    return res.json();
  }

  async authorizeChannel(
    socketId: string,
    roomIdOrChannel: string,
    presenceInfo?: Record<string, unknown>,
  ): Promise<{ auth: string; channel_data?: string; roomId: string }> {
    this.requireToken("authorizeChannel requires JWT token");
    const isChannelName = roomIdOrChannel.includes("-room-");
    const res = await this.request(new URL("/auth/channel", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        socket_id: socketId,
        ...(isChannelName
          ? { channel_name: roomIdOrChannel }
          : { roomId: roomIdOrChannel }),
        presenceInfo,
      }),
    });
    if (!res.ok) throw new Error(`Channel auth failed: ${res.status}`);
    return res.json();
  }

  async translateMessage(
    messageId: number,
    targetLang: string,
    sourceLang?: string,
  ): Promise<{
    messageId: number;
    cached: boolean;
    translation: { targetLang: string; translatedText: string; sourceLang?: string };
  }> {
    this.requireToken("translateMessage requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/translate`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ targetLang, sourceLang }),
    });
    if (!res.ok) throw new Error(`Failed to translate message: ${res.status}`);
    return res.json();
  }

  async markMessageDelivered(messageId: number): Promise<{ ok: boolean }> {
    this.requireToken("markMessageDelivered requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/delivered`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to mark delivered: ${res.status}`);
    return res.json();
  }

  async getMessageDeliveries(messageId: number): Promise<{
    messageId: number;
    deliveries: { userId: string; status: string; updatedAt: string }[];
  }> {
    this.requireToken("getMessageDeliveries requires JWT token");
    const url = new URL(
      `/messages/${encodeURIComponent(String(messageId))}/deliveries`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to get deliveries: ${res.status}`);
    return res.json();
  }

  async registerPushDevice(
    platform: "fcm" | "web",
    token: string,
  ): Promise<{ ok: boolean; id: string }> {
    this.requireToken("registerPushDevice requires JWT token");
    const res = await this.request(new URL("/push/devices", this.baseUrl).toString(), {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ platform, token }),
    });
    if (!res.ok) throw new Error(`Failed to register push device: ${res.status}`);
    return res.json();
  }

  async unregisterPushDevice(deviceId: string): Promise<{ ok: boolean }> {
    this.requireToken("unregisterPushDevice requires JWT token");
    const url = new URL(
      `/push/devices/${encodeURIComponent(deviceId)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to unregister push device: ${res.status}`);
    return res.json();
  }

  // ---------- Web Push / VAPID (P10-ext, Pusher Beams gap) ----------

  /**
   * Fetch the VAPID public key (and subject) for the project. Required before
   * `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`.
   * The public key is not secret.
   */
  async getVapidPublicKey(
    projectId?: string,
  ): Promise<{ publicKey: string; subject: string }> {
    const url = new URL("/push/web/vapid-public-key", this.baseUrl);
    if (projectId) url.searchParams.set("projectId", projectId);
    const res = await this.request(url.toString(), {
      headers: { "X-Fluxy-Project-Id": projectId || "" },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(
        `Failed to fetch VAPID public key: ${res.status} ${(body as { error?: string }).error || ""}`,
      );
    }
    return res.json();
  }

  /**
   * Register a browser `PushSubscription` against the current JWT user.
   * Pass the result of `await registration.pushManager.subscribe(...)`.
   */
  async registerWebPush(
    subscription: PushSubscription,
    options?: { userAgent?: string; projectId?: string },
  ): Promise<{ ok: boolean }> {
    this.requireToken("registerWebPush requires JWT token");
    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      throw new Error("registerWebPush: invalid PushSubscription (missing endpoint/keys)");
    }
    const headers: Record<string, string> = {
      ...(this.authHeaders() as Record<string, string>),
      "Content-Type": "application/json",
    };
    if (options?.projectId) headers["X-Fluxy-Project-Id"] = options.projectId;
    const res = await this.request(new URL("/push/web/subscribe", this.baseUrl).toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        userAgent: options?.userAgent,
      }),
    });
    if (!res.ok) throw new Error(`Failed to register web push: ${res.status}`);
    return res.json();
  }

  async unregisterWebPush(
    identifier: string,
  ): Promise<{ ok: boolean; removed: number }> {
    this.requireToken("unregisterWebPush requires JWT token");
    const url = new URL(
      `/push/web/subscribe/${encodeURIComponent(identifier)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to unregister web push: ${res.status}`);
    return res.json();
  }

  async listWebPushSubscriptions(): Promise<{
    subscriptions: Array<{
      id: string;
      endpointHost: string;
      endpointPreview: string;
      userAgent: string | null;
      createdAt: string;
      updatedAt: string;
      lastSentAt: string | null;
      failureCount: number;
    }>;
  }> {
    this.requireToken("listWebPushSubscriptions requires JWT token");
    const res = await this.request(new URL("/push/web/subscriptions", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to list web push subscriptions: ${res.status}`);
    return res.json();
  }

  async listPushDevices(): Promise<{
    enabled: boolean;
    devices: { id: string; platform: string; tokenPreview: string }[];
  }> {
    this.requireToken("listPushDevices requires JWT token");
    const res = await this.request(new URL("/push/devices", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to list push devices: ${res.status}`);
    return res.json();
  }

  /** CP-003: Report that a push notification was received on the client. */
  async acknowledgePushDelivery(input: {
    roomId?: string;
    messageId?: number;
    platform?: string;
    deliveryLogId?: string;
    clientMeta?: Record<string, unknown>;
  }): Promise<{ ok: boolean; id?: string }> {
    this.requireToken("acknowledgePushDelivery requires JWT token");
    const res = await this.request(new URL("/push/delivery-ack", this.baseUrl).toString(), {
      method: "POST",
      headers: {
        ...(this.authHeaders() as Record<string, string>),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`Failed to acknowledge push delivery: ${res.status}`);
    return res.json();
  }

  /** Sync Sent.dm contact + opt-out mirror (admin JWT). Requires project Sent API keys on worker. */
  async syncSentContact(
    e164: string,
    userId?: string,
  ): Promise<{ ok: boolean; contact?: { optOut?: boolean } }> {
    this.requireToken("syncSentContact requires JWT token");
    const res = await this.request(
      new URL("/integrations/sent/contacts/sync", this.baseUrl).toString(),
      {
        method: "POST",
        headers: { ...this.authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ e164, userId }),
      },
    );
    if (!res.ok) throw new Error(`Failed to sync Sent contact: ${res.status}`);
    return res.json();
  }

  /** Request SMS OTP via Sent.dm (API key on request, not JWT). */
  static async requestSmsOtp(
    baseUrl: string,
    apiKey: string,
    userId: string,
    e164: string,
  ): Promise<{ ok: boolean; expiresAt?: string; ttlSeconds?: number }> {
    const res = await fetchWithRetry(new URL("/auth/sms-otp/send", baseUrl).toString(), {
      method: "POST",
      headers: {
        "X-Fluxy-Api-Key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ userId, e164 }),
    });
    if (!res.ok) throw new Error(`SMS OTP request failed: ${res.status}`);
    return res.json();
  }

  /** Verify SMS OTP and receive JWT (API key on request). */
  static async verifySmsOtp(
    baseUrl: string,
    apiKey: string,
    userId: string,
    e164: string,
    code: string,
    roles?: string[],
  ): Promise<{ token: string; expiresIn: number; e164: string }> {
    const res = await fetchWithRetry(new URL("/auth/sms-otp/verify", baseUrl).toString(), {
      method: "POST",
      headers: {
        "X-Fluxy-Api-Key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ userId, e164, code, roles }),
    });
    if (!res.ok) throw new Error(`SMS OTP verify failed: ${res.status}`);
    return res.json();
  }

  async getRoomComplianceExport(roomId: string): Promise<Record<string, unknown>> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/compliance-export`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to export compliance pack: ${res.status}`);
    return res.json();
  }

  /** Download room history as Markdown (P12-O). */
  async exportRoomMarkdown(
    roomId: string,
    options?: { from?: string; to?: string },
  ): Promise<Blob | null> {
    this.requireToken();
    const url = new URL(
      `/export/rooms/${encodeURIComponent(roomId)}.markdown`,
      this.baseUrl,
    );
    if (options?.from) url.searchParams.set("from", options.from);
    if (options?.to) url.searchParams.set("to", options.to);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`exportRoomMarkdown failed: ${res.status}`);
    return res.blob();
  }

  /** Download room history as PDF (P12-O). */
  async exportRoomPdf(
    roomId: string,
    options?: { from?: string; to?: string },
  ): Promise<Blob | null> {
    this.requireToken();
    const url = new URL(`/export/rooms/${encodeURIComponent(roomId)}.pdf`, this.baseUrl);
    if (options?.from) url.searchParams.set("from", options.from);
    if (options?.to) url.searchParams.set("to", options.to);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`exportRoomPdf failed: ${res.status}`);
    return res.blob();
  }

  async listScheduledMessages(roomId: string): Promise<Record<string, unknown>[]> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/scheduled-messages`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list scheduled messages: ${res.status}`);
    const body = await res.json();
    return body.scheduled ?? [];
  }

  async scheduleMessage(
    roomId: string,
    payload: { content: string; sendAt: string; replyTo?: number | null },
  ): Promise<Record<string, unknown>> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/scheduled-messages`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Failed to schedule message: ${res.status}`);
    return res.json();
  }

  async cancelScheduledMessage(roomId: string, scheduleId: number): Promise<void> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/scheduled-messages/${scheduleId}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to cancel scheduled message: ${res.status}`);
  }

  // --- Live Streaming ---

  async listStreams(status?: string): Promise<Record<string, unknown>[]> {
    const url = new URL("/api/live/events", this.baseUrl);
    if (status) url.searchParams.set("status", status);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`listStreams failed: ${res.status}`);
    return res.json();
  }

  async getStream(eventId: string): Promise<Record<string, unknown> | null> {
    const res = await this.request(new URL(`/api/live/events/${encodeURIComponent(eventId)}`, this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`getStream failed: ${res.status}`);
    return res.json();
  }

  async createStream(body: { title: string; description?: string; category?: string; roomId?: string }): Promise<{ id: string }> {
    this.requireToken("createStream requires JWT token");
    const res = await this.request(new URL("/api/live/events", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`createStream failed: ${res.status}`);
    return res.json();
  }

  async updateStream(eventId: string, body: Record<string, unknown>): Promise<void> {
    this.requireToken("updateStream requires JWT token");
    const res = await this.request(new URL(`/api/live/events/${encodeURIComponent(eventId)}`, this.baseUrl).toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`updateStream failed: ${res.status}`);
  }

  async getViewerCount(eventId: string): Promise<number> {
    const res = await this.request(new URL(`/api/live/events/${encodeURIComponent(eventId)}/viewer-count`, this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) return 0;
    const data = await res.json();
    return data.count ?? data.viewerCount ?? 0;
  }

  async joinStream(eventId: string): Promise<void> {
    this.requireToken();
    await this.request(new URL(`/api/live/events/${encodeURIComponent(eventId)}/join`, this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({}),
    });
  }

  async leaveStream(eventId: string): Promise<void> {
    this.requireToken();
    await this.request(new URL(`/api/live/events/${encodeURIComponent(eventId)}/leave`, this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({}),
    });
  }

  async putRoomDraft(
    roomId: string,
    payload: { content: string; replyToId?: number | null },
  ): Promise<FluxyRoomMessageDraft | null> {
    this.requireToken();
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/draft`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Failed to save room draft: ${res.status}`);
    }
    const body = await res.json();
    const draft = body.draft;
    if (!draft || typeof draft.content !== "string" || !draft.content.trim()) {
      return null;
    }
    return {
      content: draft.content,
      replyToId:
        draft.replyToId != null && draft.replyToId !== ""
          ? Number(draft.replyToId)
          : null,
      updatedAt: String(draft.updatedAt ?? ""),
    };
  }

  async listAgents(): Promise<FluxyChatAgent[]> {
    this.requireToken();
    const res = await this.request(new URL("/agents", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to list agents: ${res.status}`);
    const body = await res.json();
    return body.agents ?? [];
  }

  async listAgentSchedules(roomId: string): Promise<
    Array<{
      id: string;
      agentId: string;
      kind: string;
      status: string;
      prompt: string;
      cron?: string | null;
      delayMs?: number | null;
      nextRunAt: number;
    }>
  > {
    this.requireToken("listAgentSchedules requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/agent-schedules`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`listAgentSchedules failed: ${res.status}`);
    const body = (await res.json()) as { schedules?: Array<{
      id: string;
      agentId: string;
      kind: string;
      status: string;
      prompt: string;
      cron?: string | null;
      delayMs?: number | null;
      nextRunAt: number;
    }> };
    return body.schedules ?? [];
  }

  async scheduleAgent(
    roomId: string,
    input: {
      agentId: string;
      kind: "delay" | "cron" | "at" | "interval";
      prompt?: string;
      delayMs?: number;
      cron?: string;
      runAt?: number | string;
      intervalMs?: number;
      intervalSeconds?: number;
      idempotencyKey?: string;
    },
  ): Promise<{
    created?: boolean;
    schedule: {
      id: string;
      agentId: string;
      kind: string;
      status: string;
      nextRunAt: number;
    };
  }> {
    this.requireToken("scheduleAgent requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/agent-schedules`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`scheduleAgent failed: ${res.status}`);
    return (await res.json()) as {
      created?: boolean;
      schedule: { id: string; agentId: string; kind: string; status: string; nextRunAt: number };
    };
  }

  async getAgentSchedule(
    roomId: string,
    scheduleId: string,
  ): Promise<{
    id: string;
    agentId: string;
    kind: string;
    status: string;
    nextRunAt: number;
  }> {
    this.requireToken("getAgentSchedule requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/agent-schedules/${encodeURIComponent(scheduleId)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`getAgentSchedule failed: ${res.status}`);
    const body = (await res.json()) as {
      schedule: { id: string; agentId: string; kind: string; status: string; nextRunAt: number };
    };
    return body.schedule;
  }

  async cancelAgentSchedule(roomId: string, scheduleId: string): Promise<void> {
    this.requireToken("cancelAgentSchedule requires JWT token");
    const url = new URL(
      `/rooms/${encodeURIComponent(roomId)}/agent-schedules/${encodeURIComponent(scheduleId)}`,
      this.baseUrl,
    );
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`cancelAgentSchedule failed: ${res.status}`);
  }

  async invokeAgentRest(
    agentId: string,
    roomId: string,
    content: string,
    options?: {
      replyTo?: number | null;
      stream?: boolean;
      abortSignal?: AbortSignal;
      clientMessageId?: string;
    }
  ): Promise<{
    run: {
      id: string;
      status: string;
      latencyMs?: number;
      inputTokens?: number;
      outputTokens?: number;
      estimatedCost?: number;
      iterations?: number;
      toolCalls?: FluxyChatToolCall[];
      createdAt: string;
    };
    message: FluxyChatMessage;
  }> {
    this.requireToken("invokeAgent requires JWT token");
    const url = new URL(`/agents/${encodeURIComponent(agentId)}/invoke`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...this.authHeaders(),
      },
      body: JSON.stringify({
        roomId,
        content,
        replyTo: options?.replyTo ?? null,
        stream: options?.stream !== false,
        ...(options?.clientMessageId ? { clientMessageId: options.clientMessageId } : {}),
      }),
      signal: options?.abortSignal,
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      const err = (payload as { error?: string }).error;
      if (res.status === 429) {
        const retrySec = Number(res.headers.get("Retry-After") || 1);
        const ms = Number.isFinite(retrySec) ? Math.max(1, retrySec) * 1000 : 1000;
        throw new FluxyRateLimitError(ms, err ? String(err) : undefined);
      }
      if (res.status === 402) {
        throw new ChatError("QUOTA_EXCEEDED", err ? String(err) : "quota_exceeded");
      }
      if (res.status === 404) {
        throw new ChatError("AGENT_NOT_FOUND", err ? String(err) : "agent not found");
      }
      if (res.status === 409) {
        throw new ChatError("HUMAN_HANDOFF", err ? String(err) : "human_handoff_active");
      }
      if (res.status === 422) {
        throw new ChatError("MAX_RECURSION", err ? String(err) : "max_recursion_depth_exceeded");
      }
      throw new Error(`Failed to invoke agent: ${res.status}`);
    }
    return res.json();
  }

  async listActiveAiStreams(roomId?: string): Promise<
    Array<{
      streamId: string;
      roomId?: string | null;
      agentId?: string | null;
      content?: string;
      active?: boolean;
    }>
  > {
    this.requireToken();
    const url = new URL("/ai/streams/active", this.baseUrl);
    if (roomId) url.searchParams.set("roomId", roomId);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) return [];
    const body = await res.json().catch(() => ({}));
    return Array.isArray(body.streams) ? body.streams : [];
  }

  async resumeAiStream(
    streamId: string,
    options?: { fromOffset?: number },
  ): Promise<{
    streamId: string;
    content: string;
    active: boolean;
    roomId?: string | null;
    fromOffset: number;
    offset: number;
    caughtUp: boolean;
  } | null> {
    this.requireToken();
    const url = new URL(`/ai/streams/${encodeURIComponent(streamId)}/resume`, this.baseUrl);
    const fromOffset = Number(options?.fromOffset);
    if (Number.isFinite(fromOffset) && fromOffset > 0) {
      url.searchParams.set("fromOffset", String(Math.floor(fromOffset)));
    }
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    if (!body || typeof body.content !== "string") return null;
    return {
      streamId: String(body.streamId || streamId),
      content: body.content,
      active: body.active === true,
      roomId: body.roomId ?? null,
      fromOffset: Number(body.fromOffset) || 0,
      offset: Number(body.offset) || body.content.length,
      caughtUp: body.caughtUp === true,
    };
  }

  /** Alias of `listActiveAiStreams`. */
  async getActiveStreams(roomId?: string) {
    return this.listActiveAiStreams(roomId);
  }

  /** Alias of `resumeAiStream`. KV snapshot after refresh, not Think-style fiber resume. */
  async resumeStream(streamId: string, options?: { fromOffset?: number }) {
    return this.resumeAiStream(streamId, options);
  }

  /** Stop an in-flight room agent stream (any member). */
  async abortRoomStream(
    roomId: string,
    options?: { userId?: string; messageId?: number },
  ): Promise<{ ok: boolean; error?: string }> {
    this.requireToken();
    const url = new URL("/ai/streams/abort", this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({
        roomId,
        userId: options?.userId,
        messageId: options?.messageId,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: String(body.error || res.status) };
    return { ok: body.ok !== false, error: body.error };
  }

  async getAgentRuns(agentId: string, limit = 50): Promise<FluxyChatAgentRun[]> {
    this.requireToken();
    const url = new URL(`/agents/${encodeURIComponent(agentId)}/runs`, this.baseUrl);
    url.searchParams.set("limit", String(limit));
    const res = await this.request(url.toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to fetch agent runs: ${res.status}`);
    const body = await res.json();
    return body.runs ?? [];
  }

  async getAgent(agentId: string): Promise<FluxyChatAgent | null> {
    this.requireToken();
    const url = new URL(`/agents/${encodeURIComponent(agentId)}`, this.baseUrl);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Failed to get agent: ${res.status}`);
    const body = await res.json();
    return body.agent ?? null;
  }

  async createAgent(body: {
    name: string;
    handle?: string;
    provider?: string;
    model?: string;
    systemPrompt?: string;
    contextFetchUrl?: string;
    toolExecuteUrl?: string;
    toolsSchema?: unknown[];
    rateLimitRpm?: number;
  }): Promise<FluxyChatAgent> {
    this.requireToken("createAgent requires JWT token");
    const res = await this.request(new URL("/agents", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Failed to create agent: ${res.status}`);
    const data = await res.json();
    return data.agent;
  }

  async updateAgent(agentId: string, body: Record<string, unknown>): Promise<FluxyChatAgent> {
    this.requireToken("updateAgent requires JWT token");
    const url = new URL(`/agents/${encodeURIComponent(agentId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Failed to update agent: ${res.status}`);
    const data = await res.json();
    return data.agent;
  }

  async deleteAgent(agentId: string): Promise<void> {
    this.requireToken("deleteAgent requires JWT token");
    const url = new URL(`/agents/${encodeURIComponent(agentId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to delete agent: ${res.status}`);
  }

  async createRoom(body: {
    name: string;
    type: string;
    id?: string;
    members?: { userId: string; role: string }[];
    /** `confidential` creates an E2EE room (feature-flagged server-side, 403 when off). */
    encryptionMode?: string;
  }): Promise<FluxyChatRoom> {
    this.requireToken("createRoom requires JWT token");
    const res = await this.request(new URL("/rooms", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw this.confidentialHttpError("Failed to create room", res.status);
    const data = await res.json();
    return data.room;
  }

  async updateRoom(roomId: string, body: { name?: string; type?: string }): Promise<void> {
    this.requireToken("updateRoom requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Failed to update room: ${res.status}`);
  }

  async deleteRoom(roomId: string): Promise<void> {
    this.requireToken("deleteRoom requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to delete room: ${res.status}`);
  }

  async addRoomMember(roomId: string, userId: string, role = "member"): Promise<void> {
    this.requireToken("addRoomMember requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/members`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ userId, role }),
    });
    if (!res.ok) throw new Error(`Failed to add room member: ${res.status}`);
  }

  async removeRoomMember(roomId: string, userId: string): Promise<void> {
    this.requireToken("removeRoomMember requires JWT token");
    const url = new URL(`/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to remove room member: ${res.status}`);
  }

  async registerWebhook(body: {
    url: string;
    eventTypes: string[];
    secret?: string;
  }): Promise<{ id: string; projectId: string; url: string; secret?: string }> {
    this.requireToken("registerWebhook requires JWT token");
    const res = await this.request(new URL("/webhooks/register", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Failed to register webhook: ${res.status}`);
    const data = await res.json();
    return data.webhook;
  }

  async updateWebhook(webhookId: string, body: { url?: string; eventTypes?: string[]; secret?: string }): Promise<void> {
    this.requireToken("updateWebhook requires JWT token");
    const url = new URL(`/webhooks/${encodeURIComponent(webhookId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Failed to update webhook: ${res.status}`);
  }

  async deleteWebhook(webhookId: string): Promise<void> {
    this.requireToken("deleteWebhook requires JWT token");
    const url = new URL(`/webhooks/${encodeURIComponent(webhookId)}`, this.baseUrl);
    const res = await this.request(url.toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to delete webhook: ${res.status}`);
  }

  async listStreamOverlays(roomId?: string): Promise<
    Array<{ id: string; name: string; overlayType: string; roomId: string }>
  > {
    this.requireToken("listStreamOverlays requires JWT token");
    const url = new URL("/overlays", this.baseUrl);
    if (roomId) url.searchParams.set("roomId", roomId);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`listStreamOverlays failed: ${res.status}`);
    const body = (await res.json()) as {
      overlays?: Array<{ id: string; name: string; overlayType: string; roomId: string }>;
    };
    return body.overlays ?? [];
  }

  async createStreamOverlay(input: {
    roomId: string;
    name: string;
    overlayType?: string;
    config?: Record<string, unknown>;
    style?: Record<string, unknown>;
    refreshSeconds?: number;
  }): Promise<{ id: string; name: string; overlayType: string }> {
    this.requireToken("createStreamOverlay requires JWT token");
    const res = await this.request(new URL("/overlays", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`createStreamOverlay failed: ${res.status}`);
    return (await res.json()) as { id: string; name: string; overlayType: string };
  }

  async getStreamOverlay(overlayId: string): Promise<{
    id: string; name: string; overlayType: string; roomId: string; enabled?: boolean;
  }> {
    this.requireToken("getStreamOverlay requires JWT token");
    const res = await this.request(new URL(`/overlays/${encodeURIComponent(overlayId)}`, this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`getStreamOverlay failed: ${res.status}`);
    return (await res.json()) as {
      id: string; name: string; overlayType: string; roomId: string; enabled?: boolean;
    };
  }

  async updateStreamOverlay(
    overlayId: string,
    input: {
      name?: string;
      config?: Record<string, unknown>;
      style?: Record<string, unknown>;
      refreshSeconds?: number;
      enabled?: boolean;
    },
  ): Promise<{ id: string; name: string; overlayType: string; enabled?: boolean }> {
    this.requireToken("updateStreamOverlay requires JWT token");
    const res = await this.request(new URL(`/overlays/${encodeURIComponent(overlayId)}`, this.baseUrl).toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`updateStreamOverlay failed: ${res.status}`);
    return (await res.json()) as { id: string; name: string; overlayType: string; enabled?: boolean };
  }

  async deleteStreamOverlay(overlayId: string): Promise<void> {
    this.requireToken("deleteStreamOverlay requires JWT token");
    const res = await this.request(new URL(`/overlays/${encodeURIComponent(overlayId)}`, this.baseUrl).toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`deleteStreamOverlay failed: ${res.status}`);
  }

  streamOverlayWidgetUrl(overlayId: string): string {
    return new URL(`/overlays/${encodeURIComponent(overlayId)}/widget`, this.baseUrl).toString();
  }

  // ── FluxyTrack: Fleet & GPS Tracking ──

  async ingestGps(data: {
    vehicleId?: string;
    lat: number;
    lng?: number;
    lon?: number;
    _type?: "location";
    tid?: string;
    tst?: number;
    acc?: number;
    vel?: number;
    cog?: number;
    speed?: number;
    heading?: number;
    accuracy?: number;
    /** Fan-out `fleet.gps_update` on this room (defaults to `fleet:{projectId}`). */
    roomId?: string;
  }): Promise<{ ok: boolean; ts: number; geofenceEvents: Array<{ id: string; geofenceId: string; vehicleId: string; eventType: string }> }> {
    this.requireToken("ingestGps requires JWT token");
    const res = await this.request(new URL("/fleet/gps", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to ingest GPS: ${res.status}`);
    return res.json();
  }

  async getFleetPositions(): Promise<{ ok: boolean; vehicles: Array<{ id: string; name: string; plate: string | null; status: string; lat: number | null; lng: number | null; heading: number | null; speed: number | null; lastSeenAt: string | null }> }> {
    this.requireToken("getFleetPositions requires JWT token");
    const res = await this.request(new URL("/fleet/gps/current", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to get fleet positions: ${res.status}`);
    return res.json();
  }

  async getGpsHistory(vehicleId: string, from?: number, to?: number): Promise<{ ok: boolean; points: Array<{ ts: number; lat: number; lng: number; speed: number | null; heading: number | null }> }> {
    this.requireToken("getGpsHistory requires JWT token");
    const url = new URL("/fleet/gps/history", this.baseUrl);
    url.searchParams.set("vehicleId", vehicleId);
    if (from) url.searchParams.set("from", String(from));
    if (to) url.searchParams.set("to", String(to));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to get GPS history: ${res.status}`);
    return res.json();
  }

  async listFleetVehicles(): Promise<{ ok: boolean; vehicles: Array<{ id: string; name: string; plate: string | null; driverId: string | null; status: string; lat: number | null; lng: number | null; speed: number | null; lastSeenAt: string | null; createdAt: string }> }> {
    this.requireToken("listFleetVehicles requires JWT token");
    const res = await this.request(new URL("/fleet/vehicles", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to list fleet vehicles: ${res.status}`);
    return res.json();
  }

  async createFleetVehicle(data: { name: string; plate?: string; driverId?: string }): Promise<{ ok: boolean; vehicle: { id: string; name: string; plate: string | null; driverId: string | null; status: string }; apiKey?: string }> {
    this.requireToken("createFleetVehicle requires JWT token");
    const res = await this.request(new URL("/fleet/vehicles", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to create fleet vehicle: ${res.status}`);
    return res.json();
  }

  async updateFleetVehicle(vehicleId: string, data: { name?: string; plate?: string; driverId?: string; status?: string }): Promise<{ ok: boolean }> {
    this.requireToken("updateFleetVehicle requires JWT token");
    const res = await this.request(new URL(`/fleet/vehicles/${encodeURIComponent(vehicleId)}`, this.baseUrl).toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to update fleet vehicle: ${res.status}`);
    return res.json();
  }

  async listFleetTrips(status?: string): Promise<{ ok: boolean; trips: Array<{ id: string; vehicleId: string; status: string; startedAt: string | null; completedAt: string | null; driverId: string | null; pickup: { lat: number; lng: number; address: string | null }; dropoff: { lat: number; lng: number; address: string | null }; distanceMeters: number | null; createdAt: string }> }> {
    this.requireToken("listFleetTrips requires JWT token");
    const url = new URL("/fleet/trips", this.baseUrl);
    if (status) url.searchParams.set("status", status);
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list fleet trips: ${res.status}`);
    return res.json();
  }

  async createFleetTrip(data: { vehicleId: string; pickupLat: number; pickupLng: number; pickupAddress?: string; dropoffLat: number; dropoffLng: number; dropoffAddress?: string }): Promise<{ ok: boolean; trip: { id: string; vehicleId: string; status: string; distanceMeters: number } }> {
    this.requireToken("createFleetTrip requires JWT token");
    const res = await this.request(new URL("/fleet/trips", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to create fleet trip: ${res.status}`);
    return res.json();
  }

  async updateFleetTripStatus(tripId: string, status: "active" | "completed" | "cancelled"): Promise<{ ok: boolean; status: string }> {
    this.requireToken("updateFleetTripStatus requires JWT token");
    const res = await this.request(new URL(`/fleet/trips/${encodeURIComponent(tripId)}`, this.baseUrl).toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) throw new Error(`Failed to update fleet trip: ${res.status}`);
    return res.json();
  }

  async listFleetGeofences(): Promise<{ ok: boolean; geofences: Array<{ id: string; name: string; lat: number; lng: number; radiusMeters: number; createdAt: string }> }> {
    this.requireToken("listFleetGeofences requires JWT token");
    const res = await this.request(new URL("/fleet/geofences", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to list fleet geofences: ${res.status}`);
    return res.json();
  }

  async createFleetGeofence(data: { name: string; lat: number; lng: number; radiusMeters?: number }): Promise<{ ok: boolean; geofence: { id: string; name: string; lat: number; lng: number; radiusMeters: number } }> {
    this.requireToken("createFleetGeofence requires JWT token");
    const res = await this.request(new URL("/fleet/geofences", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to create fleet geofence: ${res.status}`);
    return res.json();
  }

  async updateFleetGeofence(
    geofenceId: string,
    data: { name?: string; lat?: number; lng?: number; radiusMeters?: number },
  ): Promise<{ ok: boolean }> {
    this.requireToken("updateFleetGeofence requires JWT token");
    const res = await this.request(new URL(`/fleet/geofences/${encodeURIComponent(geofenceId)}`, this.baseUrl).toString(), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to update fleet geofence: ${res.status}`);
    return res.json();
  }

  async deleteFleetGeofence(geofenceId: string): Promise<{ ok: boolean }> {
    this.requireToken("deleteFleetGeofence requires JWT token");
    const res = await this.request(new URL(`/fleet/geofences/${encodeURIComponent(geofenceId)}`, this.baseUrl).toString(), {
      method: "DELETE",
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to delete fleet geofence: ${res.status}`);
    return res.json();
  }

  async listFleetGeofenceEvents(filters?: {
    vehicleId?: string;
    geofenceId?: string;
    limit?: number;
  }): Promise<{
    ok: boolean;
    events: Array<{ id: string; geofenceId: string; vehicleId: string; eventType: string; occurredAt: string }>;
  }> {
    this.requireToken("listFleetGeofenceEvents requires JWT token");
    const url = new URL("/fleet/geofence-events", this.baseUrl);
    if (filters?.vehicleId) url.searchParams.set("vehicleId", filters.vehicleId);
    if (filters?.geofenceId) url.searchParams.set("geofenceId", filters.geofenceId);
    if (filters?.limit) url.searchParams.set("limit", String(filters.limit));
    const res = await this.request(url.toString(), { headers: this.authHeaders() });
    if (!res.ok) throw new Error(`Failed to list fleet geofence events: ${res.status}`);
    return res.json();
  }

  // ── FluxyTrack: Delivery Dispatch ──

  async findNearestDrivers(lat: number, lng: number, limit?: number): Promise<{ ok: boolean; drivers: Array<{ id: string; name: string; plate: string | null; lat: number; lng: number; speed: number | null; lastSeenAt: string | null; distanceMeters: number }> }> {
    this.requireToken("findNearestDrivers requires JWT token");
    const res = await this.request(new URL("/fleet/delivery/nearest", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({ lat, lng, limit }),
    });
    if (!res.ok) throw new Error(`Failed to find nearest drivers: ${res.status}`);
    return res.json();
  }

  async matchDelivery(data: {
    pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number;
    pickupAddress?: string; dropoffAddress?: string;
  }): Promise<{ ok: boolean; trip: { id: string; vehicleId: string; status: string; distanceMeters: number }; driver: { id: string; name: string; plate: string | null; etaMinutes: number; distanceMeters: number } }> {
    this.requireToken("matchDelivery requires JWT token");
    const res = await this.request(new URL("/fleet/delivery/match", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to match delivery: ${res.status}`);
    return res.json();
  }

  async routeCopilot(data: { pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number }): Promise<{
    ok: boolean; copilot: { distanceMeters: number; baseDurationMin: number; trafficFactor: number; weather: string; weatherFactor: number; estimatedDurationMin: number; alternatives: Array<{ label: string; durationMin: number; traffic: string; note: string | null }>; advice: string; timestamp: string }
  }> {
    this.requireToken("routeCopilot requires JWT token");
    const res = await this.request(new URL("/fleet/route/copilot", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to get route copilot: ${res.status}`);
    return res.json();
  }

  async predictDeliveryWindow(data: { pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number }): Promise<{
    ok: boolean; window: { distanceKm: number; estimatedMinutes: number; windowLowMinutes: number; windowHighMinutes: number; windowLow: string; windowHigh: string; confidencePercent: number; sampleSize: number; factors: { peakHour: boolean; averageSpeedKmph: number } }
  }> {
    this.requireToken("predictDeliveryWindow requires JWT token");
    const res = await this.request(new URL("/fleet/delivery/predict", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error(`Failed to predict delivery window: ${res.status}`);
    return res.json();
  }

  async getDynamicPricing(): Promise<{
    ok: boolean; pricing: { basePrice: number; surgeMultiplier: number; surgePrice: number; surgeLabel: string; activeTrips: number; availableDrivers: number; demandRatio: number; currency: string }
  }> {
    this.requireToken("getDynamicPricing requires JWT token");
    const res = await this.request(new URL("/fleet/pricing", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
    });
    if (!res.ok) throw new Error(`Failed to get dynamic pricing: ${res.status}`);
    return res.json();
  }

  async listHitlApprovals(
    roomId: string,
    options?: { abortSignal?: AbortSignal },
  ): Promise<
    Array<{
      id: string;
      toolCallId?: string;
      toolName?: string;
      toolInput?: unknown;
      status?: string;
      signature?: string;
    }>
  > {
    this.requireToken("listHitlApprovals requires JWT token");
    const url = new URL("/api/hitl/approvals", this.baseUrl);
    url.searchParams.set("roomId", roomId);
    const res = await this.request(url.toString(), {
      headers: this.authHeaders(),
      signal: options?.abortSignal,
    });
    if (!res.ok) throw new Error(`Failed to list HITL approvals: ${res.status}`);
    const body = (await res.json()) as { approvals?: Array<Record<string, unknown>> };
    return (body.approvals || []).map((row) => ({
      id: String(row.id || ""),
      toolCallId: row.toolCallId ? String(row.toolCallId) : undefined,
      toolName: row.toolName ? String(row.toolName) : undefined,
      toolInput: row.toolInput,
      status: row.status ? String(row.status) : undefined,
    }));
  }

  async decideHitl(
    approvalId: string,
    decision: "approve" | "deny",
    options?: { note?: string; vercelSignature?: string; abortSignal?: AbortSignal },
  ): Promise<{ ok: boolean }> {
    this.requireToken("decideHitl requires JWT token");
    const path = `/api/hitl/approvals/${encodeURIComponent(approvalId)}/${decision}`;
    const res = await this.request(new URL(path, this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify({
        note: options?.note,
        vercelSignature: options?.vercelSignature,
      }),
      signal: options?.abortSignal,
    });
    if (!res.ok) throw new Error(`HITL decision failed: ${res.status}`);
    return { ok: true };
  }

  /**
   * Open an ephemeral room for a tool decision. You do not have to adopt chat UI.
   */
  async requireApproval(input: {
    toolName: string;
    toolInput?: Record<string, unknown>;
    reason?: string;
    approverIds?: string[];
  }): Promise<{ roomId: string; approvalId: string; riskTier?: string; ok?: boolean }> {
    this.requireToken("requireApproval requires JWT token");
    const res = await this.request(new URL("/approvals/require", this.baseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`requireApproval failed: ${res.status}`);
    return res.json() as Promise<{ roomId: string; approvalId: string; riskTier?: string; ok?: boolean }>;
  }

  async listHitlMetrics(): Promise<{
    pending: number;
    decidedLast24h: number;
    uniqueCurrentApprovers: number;
  }> {
    this.requireToken("listHitlMetrics requires JWT token");
    const res = await this.request(new URL("/api/hitl/metrics", this.baseUrl).toString(), {
      headers: this.authHeaders(),
    });
    if (!res.ok) throw new Error(`listHitlMetrics failed: ${res.status}`);
    const body = (await res.json()) as {
      metrics?: { pending?: number; decidedLast24h?: number; uniqueCurrentApprovers?: number };
    };
    return {
      pending: Number(body.metrics?.pending || 0),
      decidedLast24h: Number(body.metrics?.decidedLast24h || 0),
      uniqueCurrentApprovers: Number(body.metrics?.uniqueCurrentApprovers || 0),
    };
  }

  /**
   * Propose a Yjs storage edit. Shows up on `fluxy_agent_suggestions`. Quorum via HITL.
   */
  async proposeYjsAgentSuggestion(
    roomId: string,
    input: {
      agentId?: string;
      storageKey: string;
      value: unknown;
      comment?: string;
      approverIds?: string[];
    },
  ): Promise<{ ok: boolean; suggestion: { id: string; approvalId?: string | null } }> {
    this.requireToken("proposeYjsAgentSuggestion requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/yjs/agent-suggestions`, this.baseUrl).toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...this.authHeaders() },
        body: JSON.stringify(input),
      },
    );
    if (!res.ok) throw new Error(`proposeYjsAgentSuggestion failed: ${res.status}`);
    return res.json() as Promise<{ ok: boolean; suggestion: { id: string; approvalId?: string | null } }>;
  }

  async acceptYjsAgentSuggestion(
    roomId: string,
    suggestionId: string,
  ): Promise<{ ok: boolean }> {
    this.requireToken("acceptYjsAgentSuggestion requires JWT token");
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/yjs/agent-suggestions/${encodeURIComponent(suggestionId)}/accept`,
        this.baseUrl,
      ).toString(),
      {
        method: "POST",
        headers: this.authHeaders(),
      },
    );
    if (!res.ok) throw new Error(`acceptYjsAgentSuggestion failed: ${res.status}`);
    return { ok: true };
  }

  async rejectYjsAgentSuggestion(roomId: string, suggestionId: string): Promise<{ ok: boolean }> {
    this.requireToken("rejectYjsAgentSuggestion requires JWT token");
    const res = await this.request(
      new URL(
        `/rooms/${encodeURIComponent(roomId)}/yjs/agent-suggestions/${encodeURIComponent(suggestionId)}/reject`,
        this.baseUrl,
      ).toString(),
      {
        method: "POST",
        headers: this.authHeaders(),
      },
    );
    if (!res.ok) throw new Error(`rejectYjsAgentSuggestion failed: ${res.status}`);
    return { ok: true };
  }

  async listYjsAgentSuggestions(roomId: string): Promise<Array<Record<string, unknown>>> {
    this.requireToken("listYjsAgentSuggestions requires JWT token");
    const res = await this.request(
      new URL(`/rooms/${encodeURIComponent(roomId)}/yjs/agent-suggestions`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`listYjsAgentSuggestions failed: ${res.status}`);
    const body = (await res.json()) as { suggestions?: Array<Record<string, unknown>> };
    return body.suggestions || [];
  }

  async getHitlEvidence(approvalId: string): Promise<Record<string, unknown>> {
    this.requireToken("getHitlEvidence requires JWT token");
    const res = await this.request(
      new URL(`/api/hitl/approvals/${encodeURIComponent(approvalId)}/evidence`, this.baseUrl).toString(),
      { headers: this.authHeaders() },
    );
    if (!res.ok) throw new Error(`getHitlEvidence failed: ${res.status}`);
    const body = (await res.json()) as { evidence?: Record<string, unknown> };
    return body.evidence || {};
  }
}
