import { verifyJwtAndGetContext } from "../lib/jwt-request.js";
import { isReadOnlyAuth } from "../lib/jwt-auth.js";
import { internalDoHeaders } from "../lib/room-shard.js";
import { FLUXY_MAX_WS_FRAME_CHARS, FLUXY_PROTOCOL_INTEGER } from "@fluxy-chat/protocol";
import { WsSessionRegistry, installWsAutoResponse } from "../lib/do-ws-sessions.js";
import {
  emptyLedger,
  recordWsFrameIn,
  recordWsFrameOut,
  recordDoRequest,
  recordAlarm as recordAlarmCost,
  merge as mergeLedger,
  costView,
} from "../lib/room-cost-ledger.js";
import {
  isValidClientWsPayload,
  isValidLocationTrackEnded,
  isValidLocationUpdate,
} from "../lib/ws-protocol.js";
import {
  applyLockAcquire,
  applyLockRelease,
  normalizeLockId,
  releaseLocksOwnedBy,
  serializeLiveLocks,
} from "../lib/room-lock.js";
import {
  isReadonlyAllowedClientType,
  isReadonlyWsConnect,
  readonlyConnectionError,
} from "../lib/ws-readonly.js";
import { logInfo, logError } from "../lib/worker-log.js";
import { isUserProjectBlocklisted } from "../lib/project-blocklists.js";
import { isExplicitDevEnv } from "../lib/runtime-env.js";
import { applyReactionPlan, planReactionMutation } from "../lib/reaction-summary-fold.js";
import { withRuntimeConfig } from "../lib/with-runtime-config.js";
import {
  backoffMsForFailure,
  classifyDoFailure,
  runDoAlarmStep,
} from "../lib/do-retry-taxonomy.js";
import {
  noteDoBootStart,
  noteDoBootComplete,
  readDoSeal,
  sealAndPurgeDoObject,
  unsealDoObject,
} from "../lib/do-crash-guard.js";
import {
  scheduleDoAlarmJob,
  cancelDoAlarmJob,
  takeDueDoAlarmJobs,
  alarmBudgetPerHour,
} from "../lib/do-alarm-scheduler.js";
import {
  MESSAGE_D1_WAL_ALARM_JOB,
  MESSAGE_D1_WAL_FLUSH_MS,
  MESSAGE_D1_WAL_MAX_BATCH,
  enqueueMessageWal,
  flushMessageWal,
  isMessageWriteBehindEnabled,
  loadMessageWal,
  walHasClientMessageId,
} from "../lib/message-d1-write-behind.js";
import {
  PITR_META_KEY,
  PITR_SNAPSHOTS_KEY,
  captureRoomPitrSnapshot,
  listRoomPitr,
  restoreRoomPitr,
} from "../lib/room-pitr.js";
import {
  AGENT_SCHEDULE_ALARM_JOB,
  cancelAgentSchedule,
  getAgentSchedule,
  claimDueAgentSchedules,
  completeAgentScheduleFire,
  earliestAgentScheduleDueAt,
  ensureAgentSchedulesSql,
  fireAgentSchedule,
  serializeSchedule,
  upsertAgentSchedule,
  withAgentScheduleRows,
} from "../lib/agent-schedules.js";
import { parseRpcRequest, ROOM_RPC_METHODS } from "../lib/do-rpc.js";
import { callAgentDo } from "../lib/agent-do-session.js";
import { isRoomMember, canAccessRoom } from "../lib/room-access.js";
import {
  getConfidentialMinEpoch,
  getLatestConfidentialEpoch,
  getRoomEncryptionMode,
  validateConfidentialMessageContent,
} from "../lib/confidential-rooms.js";
import { ensurePublicRoomMembership } from "../lib/public-room-access.js";
import { ensureMessageVersioningSchema } from "../lib/room-message-seq.js";
import { guestMemberRoleForJoin } from "../lib/guest-auth.js";
import { attachAttachmentsToMessages } from "../lib/messages-attachments.js";
import { attachPollsToMessages } from "../lib/message-polls.js";
import { expandMentions, mentionHandlesForAgentInvoke } from "../lib/message-mentions.js";
import { checkAndConsumeProjectQuota } from "../lib/project-plan-quota.js";
import { validateMessageContent, validateStreamStartContent } from "../lib/message-validation.js";
import { runInboundMessageMiddleware } from "../lib/message-middleware.js";
import {
  runFluxyRoomAuthz,
  runFluxyPublishPipeline,
  runFluxyDisconnectHooks,
} from "../lib/fluxy-config-runtime.js";
import { serializeMessage } from "../lib/message-serialization.js";
import { isPublicShareVisibleRow, redactPublicShareRow } from "../lib/message-visibility.js";
import {
  notifyDmRecipient,
  notifyMentionedUsers,
} from "../lib/in-app-notifications.js";
import {
  quotaResetInfo,
  extractMentions,
  extractFirstUrl,
  fetchOgPreview,
} from "../lib/message-enrichment.js";
import { getLinkPreview } from "../lib/rich-previews.js";
import { deliverWebhooks } from "../lib/webhook-delivery.js";
import { enqueueRoomBridgeOutbound } from "../lib/bridge-delivery.js";
import { normalizeClientMessageId } from "../lib/client-message-id.js";
import { safeSchedulePostMessageAutomations } from "../lib/post-message-automations-safe.js";
import { invokeMentionedAgents } from "../lib/agent-runtime.js";
import {
  buildPresenceMembers,
  buildRoomPresenceSnapshot,
  listActivePresenceUserIds,
  normalizeClientEventName,
  parsePresenceInfoParam,
  occupancyWatching,
  sanitizePresencePatch,
  shouldSkipClientEventWebhook,
  CLIENT_EVENT_MAX_PER_MINUTE,
  CURSOR_MAX_PER_MINUTE,
} from "../lib/room-presence.js";
import {
  sanitizeDerivedState,
  mergeJsonPatch,
  DERIVED_SET_MAX_PER_MINUTE,
} from "../lib/room-derived.js";
import { applyStageCommand, buildStageSnapshot, pickActiveSpeaker } from "../lib/room-voice-stage.js";
import {
  ROOM_CACHE_STORAGE_KEY,
  isCacheableBroadcast,
  buildCacheEntry,
  parseStoredCacheEntry,
  parseCacheConnectParam,
} from "../lib/room-cache.js";
import {
  fanoutWatchlistForTarget,
  WATCHLIST_ROOM_EVENT_TYPES,
} from "../lib/user-watchlist.js";
import { runStorageMigrations } from "../lib/do-sql-migrations.js";
import { YjsSyncHandler } from "../lib/yjs-sync.js";
import {
  syncMessageDeleteToYjsRoomDoc,
  syncMessageEditToYjsRoomDoc,
  syncMessageToYjsRoomDoc,
  getMessageCrdtSnapshotPayload,
} from "../lib/yjs-message-list.js";
import {
  getGameCheckpointCrdtSnapshotPayload,
  syncCheckpointToYjsRoomDoc,
} from "../lib/yjs-game-checkpoint.js";
import {
  getMcpAppStateCrdtSnapshotPayload,
  syncMcpAppStateToYjsRoomDoc,
} from "../lib/yjs-mcp-app-state.js";
import {
  getAgentSuggestionsCrdtSnapshotPayload,
  syncAgentSuggestionToYjsRoomDoc,
} from "../lib/yjs-agent-suggestions.js";
import { maybeSyncMatrixOutboundForMessage } from "../lib/matrix-outbound-hook.js";
import { streamCheckpoint, streamTail } from "../lib/stream-offset.js";

/**
 * Ordered list of migrations applied to the Room DO's `ctx.storage`.
 *
 * P11-A1 scaffolding: a single no-op v1 registers the baseline. Future
 * shape changes (e.g. moving hot state into `ctx.storage.sql`, adding
 * new presence fields, changing the cache key encoding) append new
 * entries with monotonically increasing versions. The runner is
 * idempotent and re-entrant — see `lib/do-sql-migrations.js`.
 *
 * @type {Array<{ version: number, name: string, up: (ctx: { state: import("@cloudflare/workers-types").DurableObjectState }) => Promise<void> | void }>}
 */
export const EPHEMERAL_WS_RATE_LIMIT_KEY = "_ephemeral_ws_rate_limits";
export const EPHEMERAL_MODERATION_CACHE_KEY = "_ephemeral_moderation_cache";
/**
 * Room-scoped (not socket-scoped) live state that must survive a hibernation
 * wake. Socket-scoped state lives in the socket attachment instead — see
 * `lib/do-ws-sessions.js`.
 */
export const EPHEMERAL_ROOM_STATE_KEY = "_ephemeral_room_state";
/** Last-known per-agent status for late joiners (`subscription_succeeded`). */
export const AGENT_STATUSES_STORAGE_KEY = "_agent_statuses";

/**
 * Consecutive incomplete boots (see `lib/do-crash-guard.js`) before the room
 * seals itself and purges storage.
 */
export const ROOM_BOOT_CRASH_LIMIT = 2;

export const ROOM_DO_MIGRATIONS = [
  {
    version: 1,
    name: "baseline_storage_shape",
    up: async () => {
      // No-op baseline: register the version counter on first hydration.
      // Future migrations can rely on `state.storage` already containing
      // the documented v1 shape.
    },
  },
  {
    version: 2,
    name: "ephemeral_state_storage_keys",
    up: async () => {
      // wsRateLimitStore + moderationCache persist under EPHEMERAL_* keys.
    },
  },
  {
    version: 3,
    name: "hibernatable_websockets",
    up: async () => {
      // Sockets are now accepted through the WebSocket Hibernation API, so
      // per-socket identity moved from in-memory Maps into the socket
      // attachment, and room-scoped live state (voice stage, active streams,
      // location tracks) persists under EPHEMERAL_ROOM_STATE_KEY so a woken
      // object can rebuild it. Nothing to rewrite: the new shape is created
      // lazily on first write, and an absent key means "empty room state".
    },
  },
  {
    version: 4,
    name: "agent_schedules_sql",
    up: async ({ state }) => {
      const sql = state?.storage?.sql;
      if (sql && typeof sql.exec === "function") {
        ensureAgentSchedulesSql(sql);
      }
    },
  },
];

export const DEFAULT_WS_HISTORY_LIMIT = 50;
export const MAX_WS_HISTORY_LIMIT = 500;
export const LOCATION_STALE_TTL_MS = 30_000;

/** Confidential send gate cache: mode + latest epoch reload at most every 5s. */
export const CONFIDENTIAL_GATE_TTL_MS = 5_000;
export const LOCATION_UPDATE_INTERVAL_MS = 1_000;

/**
 * @param {Request} request
 * @returns {{ replay: "default" | "off" | "connect", limit: number, cache: boolean }}
 */
export function parseWsConnectOptions(request) {
  let replay = "default";
  let limit = DEFAULT_WS_HISTORY_LIMIT;
  let cache = false;
  let readonly = false;
  let protocol = null;
  try {
    const url = new URL(request.url);
    const protocolRaw = url.searchParams.get("protocol");
    if (protocolRaw) {
      const n = Number(protocolRaw);
      if (Number.isFinite(n) && n > 0) protocol = Math.floor(n);
    }
    cache = parseCacheConnectParam(url.searchParams.get("cache"));
    readonly = isReadonlyWsConnect({
      queryReadonly: url.searchParams.get("readonly"),
      queryMode: url.searchParams.get("mode"),
    });
    const replayParam = url.searchParams.get("replay")?.toLowerCase();
    if (replayParam === "off" || replayParam === "false" || replayParam === "0") {
      replay = "off";
    } else if (
      replayParam === "connect" ||
      replayParam === "true" ||
      replayParam === "1"
    ) {
      replay = "connect";
    }
    const limitRaw =
      url.searchParams.get("replayLimit") ?? url.searchParams.get("historyLimit");
    if (limitRaw) {
      const n = Number(limitRaw);
      if (Number.isFinite(n) && n > 0) {
        limit = Math.min(Math.floor(n), MAX_WS_HISTORY_LIMIT);
      }
    }
  } catch {
    /* keep defaults */
  }
  return { replay, limit, cache, readonly, protocol };
}

/**
 * Audit #15: internal-only DO endpoints (/stream, /announce, /live-stats)
 * require a service credential when INTERNAL_DO_TOKEN is configured (callers
 * add it via internalDoHeaders).
 *
 * Audit F-48 / P1: without the token these endpoints are closed unless the
 * worker is explicitly in dev/test. An unset NODE_ENV is a deployed worker, so
 * a missing INTERNAL_DO_TOKEN fails closed instead of opening the endpoints.
 * @param {Request} request
 * @param {*} env
 */
export function isInternalDoRequest(request, env) {
  const expected = env?.INTERNAL_DO_TOKEN;
  if (!expected) {
    return isExplicitDevEnv(env);
  }
  const got = request.headers.get("x-internal-do-token") || "";
  return got === expected;
}

export class RoomDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = withRuntimeConfig(env);

    /**
     * Hibernation-safe socket registry.
     *
     * Sockets are accepted through `state.acceptWebSocket()` so the runtime can
     * evict this object from memory between frames. Cloudflare bills Durable
     * Object duration for the entire time a socket accepted with `accept()` is
     * connected; hibernation removes that charge. Consequence: per-socket state
     * cannot live in an in-memory Map any more, because the Map is gone after a
     * wake while the socket is still open. The registry keeps that state in the
     * socket attachment and exposes Map/Set-compatible views so the call sites
     * below are unchanged.
     */
    this.sessions = new WsSessionRegistry(state, {
      onAttachmentOverflow: ({ bytes, field }) =>
        logError("do.ws_attachment_overflow", new Error("attachment budget exceeded"), {
          bytes,
          field,
          roomId: this.roomId || undefined,
        }),
    });

    /** Live sockets. Derived from `state.getWebSockets()`, correct after a wake. */
    this.clients = this.sessions.socketSet();
    /** @type {Map<string, MessageEvent[]>} SSE writers cannot survive hibernation. */
    this.sseClients = new Set();
    this.moderationCache = new Map();
    /** @type {{ roomId: string, confidential: boolean, latestEpoch: number | null, minEpoch: number, fetchedAt: number } | null} */
    this.confidentialGateCache = null;
    /** Per-socket user id (attachment field `u`). */
    this.userIds = this.sessions.field("u");
    this.projectId = null;
    this.roomId = null;
    this.wsRateLimitStore = new Map();
    /** @type {Map<string, { messageId: number, lastFlushMs: number }>} */
    this.activeStreams = new Map();
    /** @type {Map<WebSocket, MessageEvent[]>} */
    this.wsInboundQueues = new Map();
    /** Optional profile payload from `presenceInfo` WS query param. */
    this.userInfoByUserId = new Map();
    /** Users who called presence_leave while the socket stays open. */
    this.presenceLeft = new Set();
    /** Last cursor per user (Spaces getLastCursorUpdate). */
    this.lastCursors = new Map();
    /** Newest-first-capable in-memory trail for CursorHistory REST (cap 200). */
    this.cursorHistory = [];
    /** Per-connection id (exclude-sender / debugging), attachment field `s`. */
    this.socketIds = this.sessions.field("s");
    /** @type {Map<WebSocket, Record<string, boolean | undefined>>} attachment field `c` */
    this.wsCapabilities = this.sessions.field("c");
    /** @type {Map<WebSocket, string[]>} attachment field `r` */
    this.wsRoles = this.sessions.field("r");
    /** Spectator sockets (`ro: 1`) receive events but cannot publish. */
    this.wsReadonly = this.sessions.field("ro");
    /** @type {{ event: Record<string, unknown>; cachedAt: string } | null} */
    this.lastCacheEntry = null;
    /** @type {Map<string, { role: string, displayName?: string, vadScore?: number, lastVadAt?: number, joinedAt: string }>} */
    this.stageByUserId = new Map();
    this.activeSpeakerUserId = null;
    this.maxStageSpeakers = 5;
    /** Ephemeral last-known foreground location per track. */
    this.locationTracks = new Map();
    /** @type {Map<string, { status: string, runId?: string, currentTool?: string, since: number, updatedAt: number }>} */
    this.agentStatuses = new Map();
    /** JSON bag sent on connect so late joiners render without replaying the log. */
    this.derivedState = {};
    this.derivedSeq = 0;
    /** @type {Map<string, { owner: string, expiresAt: number }>} exclusive locks (FX-LOCK-1) */
    this.locks = new Map();
    /** Last accepted update time per user/track, enforcing the 1 Hz ceiling. */
    this.locationUpdateTimes = new Map();
    /** @type {Map<string, number>} */
    this.speculativeWarmupThrottle = new Map();
    /** @type {Map<string, object>} */
    this.speculativeWarmupCache = new Map();
    /** @type {YjsSyncHandler} */
    this.yjsSync = new YjsSyncHandler();

    // Runtime-level ping/pong. Auto-responses are answered without waking the
    // object, so client heartbeats cost neither duration nor a billed request.
    this.autoResponseInstalled = installWsAutoResponse(state);

    // F1 live marginal cost ledger. Snapshot persists in DO storage so counters
    // survive eviction; merged additively on wake.
    this.costLedger = emptyLedger();
    this.costLedgerKey = "_cost_ledger";
    /** Seal record (`lib/do-crash-guard.js`) or null when the room serves normally. */
    this.sealed = null;

    if (typeof this.state.blockConcurrencyWhile === "function" && this.state.storage) {
      this._storageHydrated = this.state.blockConcurrencyWhile(async () => {
        // Seal + purge (S3): a boot that died before `noteDoBootComplete`
        // (typically OOM while hydrating) is a crash. After
        // ROOM_BOOT_CRASH_LIMIT consecutive crashes the room seals itself and
        // storage is purged so the next boot cannot die on the same state.
        this.sealed = await readDoSeal(this.state.storage);
        if (this.sealed) return;
        const boot = await noteDoBootStart(this.state.storage);
        if (boot.consecutiveCrashes >= ROOM_BOOT_CRASH_LIMIT) {
          this.sealed = await sealAndPurgeDoObject(this.state.storage, {
            reason: "boot_crash_loop",
            crashes: boot.consecutiveCrashes,
            keepKeys: ["projectId", "roomId", PITR_SNAPSHOTS_KEY, PITR_META_KEY],
          });
          return;
        }
        // Run pending migrations BEFORE reading state so that any shape
        // changes from `up()` are visible to the hydration below.
        await runStorageMigrations(this.state, ROOM_DO_MIGRATIONS);
        await this.loadEphemeralFromStorage();
        const storedProjectId = await this.state.storage.get("projectId");
        const storedRoomId = await this.state.storage.get("roomId");
        if (typeof storedProjectId === "string" && storedProjectId) {
          this.projectId = storedProjectId;
        }
        if (typeof storedRoomId === "string" && storedRoomId) {
          this.roomId = storedRoomId;
        }
        const storedCache = await this.state.storage.get(ROOM_CACHE_STORAGE_KEY);
        this.lastCacheEntry = parseStoredCacheEntry(storedCache);
        // F1: restore cost counters from before the last eviction.
        const storedCost = await this.state.storage.get(this.costLedgerKey);
        if (storedCost) mergeLedger(this.costLedger, storedCost);
        await noteDoBootComplete(this.state.storage);
      });
    } else {
      this._storageHydrated = Promise.resolve();
    }
  }

  async ensureStorageHydrated() {
    await this._storageHydrated;
  }

  async loadEphemeralFromStorage() {
    if (!this.state.storage) return;
    const wsRaw = await this.state.storage.get(EPHEMERAL_WS_RATE_LIMIT_KEY);
    if (wsRaw && typeof wsRaw === "object" && !Array.isArray(wsRaw)) {
      this.wsRateLimitStore = new Map(Object.entries(wsRaw));
    }
    const modRaw = await this.state.storage.get(EPHEMERAL_MODERATION_CACHE_KEY);
    if (modRaw && typeof modRaw === "object" && !Array.isArray(modRaw)) {
      this.moderationCache = new Map(Object.entries(modRaw));
    }
    // Room-scoped live state. Without this, a hibernation wake would silently
    // drop the voice stage, in-flight agent streams and location tracks while
    // clients still believe they are active.
    const roomRaw = await this.state.storage.get(EPHEMERAL_ROOM_STATE_KEY);
    if (roomRaw && typeof roomRaw === "object" && !Array.isArray(roomRaw)) {
      if (roomRaw.stage && typeof roomRaw.stage === "object") {
        this.stageByUserId = new Map(Object.entries(roomRaw.stage));
      }
      if (typeof roomRaw.activeSpeakerUserId === "string") {
        this.activeSpeakerUserId = roomRaw.activeSpeakerUserId;
      }
      if (roomRaw.activeStreams && typeof roomRaw.activeStreams === "object") {
        this.activeStreams = new Map(Object.entries(roomRaw.activeStreams));
      }
      if (roomRaw.locationTracks && typeof roomRaw.locationTracks === "object") {
        this.locationTracks = new Map(Object.entries(roomRaw.locationTracks));
      }
      if (roomRaw.userInfoByUserId && typeof roomRaw.userInfoByUserId === "object") {
        this.userInfoByUserId = new Map(Object.entries(roomRaw.userInfoByUserId));
      }
      if (roomRaw.derived && typeof roomRaw.derived === "object" && !Array.isArray(roomRaw.derived)) {
        this.derivedState = roomRaw.derived;
      }
      if (typeof roomRaw.derivedSeq === "number" && Number.isFinite(roomRaw.derivedSeq)) {
        this.derivedSeq = roomRaw.derivedSeq;
      }
    }
    const agentRaw = await this.state.storage.get(AGENT_STATUSES_STORAGE_KEY);
    if (agentRaw && typeof agentRaw === "object" && !Array.isArray(agentRaw)) {
      for (const [agentId, entry] of Object.entries(agentRaw)) {
        if (!agentId || !entry || typeof entry !== "object") continue;
        if (!["running", "idle", "waiting_approval", "error"].includes(entry.status)) continue;
        const since = Number(entry.since ?? entry.updatedAt);
        const updatedAt = Number(entry.updatedAt ?? entry.since);
        const clean = {
          status: entry.status,
          since: Number.isFinite(since) ? since : 0,
          updatedAt: Number.isFinite(updatedAt) ? updatedAt : Number.isFinite(since) ? since : 0,
        };
        if (typeof entry.runId === "string" && entry.runId) clean.runId = entry.runId;
        if (typeof entry.currentTool === "string" && entry.currentTool) clean.currentTool = entry.currentTool;
        this.agentStatuses.set(agentId, clean);
      }
    }
  }

  /**
   * Persist room-scoped live state so it survives eviction.
   * Socket-scoped state needs no explicit save: it rides the attachment.
   */
  async persistRoomStateToStorage() {
    if (!this.state.storage) return;
    const hasDerived =
      this.derivedState &&
      typeof this.derivedState === "object" &&
      Object.keys(this.derivedState).length > 0;
    const hasState =
      this.stageByUserId.size ||
      this.activeStreams.size ||
      this.locationTracks.size ||
      this.userInfoByUserId.size ||
      this.activeSpeakerUserId ||
      hasDerived;
    if (!hasState) {
      await this.state.storage.delete(EPHEMERAL_ROOM_STATE_KEY);
      return;
    }
    await this.state.storage.put(EPHEMERAL_ROOM_STATE_KEY, {
      stage: Object.fromEntries(this.stageByUserId),
      activeSpeakerUserId: this.activeSpeakerUserId,
      activeStreams: Object.fromEntries(this.activeStreams),
      locationTracks: Object.fromEntries(this.locationTracks),
      userInfoByUserId: Object.fromEntries(this.userInfoByUserId),
      derived: this.derivedState ?? {},
      derivedSeq: this.derivedSeq ?? 0,
    });
  }

  /**
   * Number of live sockets belonging to a user.
   *
   * Derived from the socket registry rather than a stored counter: a counter in
   * memory would reset on a hibernation wake and report every returning user as
   * a fresh join, emitting duplicate `member_joined` events.
   *
   * @param {string} userId
   */
  countUserConnections(userId) {
    let n = 0;
    for (const ws of this.sessions.sockets()) {
      const att = this.sessions.read(ws);
      if (att?.u === userId && !att?.ro) n++;
    }
    return n;
  }

  /**
   * Backwards-compatible view of the old `userConnectionCounts` Map.
   * Read-only and always derived from live sockets.
   */
  get userConnectionCounts() {
    const counts = new Map();
    for (const ws of this.sessions.sockets()) {
      const att = this.sessions.read(ws);
      const uid = att?.u;
      if (typeof uid !== "string" || att?.ro) continue;
      counts.set(uid, (counts.get(uid) || 0) + 1);
    }
    return counts;
  }


  async persistEphemeralToStorage() {
    if (!this.state.storage) return;
    const now = Date.now();
    const wsObj = Object.fromEntries(
      [...this.wsRateLimitStore.entries()].filter(([, bucket]) => bucket && bucket.expiresAt > now),
    );
    const modObj = Object.fromEntries(
      [...this.moderationCache.entries()].filter(([, entry]) => entry && entry.expires > now),
    );
    if (Object.keys(wsObj).length) {
      await this.state.storage.put(EPHEMERAL_WS_RATE_LIMIT_KEY, wsObj);
    } else {
      await this.state.storage.delete(EPHEMERAL_WS_RATE_LIMIT_KEY);
    }
    if (Object.keys(modObj).length) {
      await this.state.storage.put(EPHEMERAL_MODERATION_CACHE_KEY, modObj);
    } else {
      await this.state.storage.delete(EPHEMERAL_MODERATION_CACHE_KEY);
    }
    await this.persistRoomStateToStorage();
  }

  getActiveUserIds() {
    return listActivePresenceUserIds(this.userIds, this.userConnectionCounts);
  }

  occupancyPresenceUserIds() {
    const hidden = this.presenceLeft || new Set();
    return this.getActiveUserIds().filter((id) => !hidden.has(id));
  }

  /**
   * R6 presence-aware AI cost control.
   *
   * A user is "backgrounded" when they hold at least one live socket and every
   * one of those sockets reported `presence_state: "background"`. Users with no
   * sockets are NOT backgrounded (they are simply offline — different policy).
   *
   * @param {string} userId
   * @returns {boolean}
   */
  isUserBackgrounded(userId) {
    let sockets = 0;
    for (const ws of this.sessions.socketsByTag(`user:${userId}`)) {
      sockets += 1;
      if (this.sessions.read(ws)?.st !== "background") return false;
    }
    return sockets > 0;
  }

  getPresenceSnapshot() {
    const userIds = this.occupancyPresenceUserIds();
    let live = 0;
    for (const ws of this.sessions.sockets()) {
      if (!this.sessions.read(ws)?.ro) live += 1;
    }
    return buildRoomPresenceSnapshot(userIds, this.userInfoByUserId, live);
  }

  getStageSnapshot() {
    return buildStageSnapshot(this.stageByUserId, this.activeSpeakerUserId);
  }

  getAgentStatusesSnapshot() {
    return Object.fromEntries(
      [...this.agentStatuses.entries()].map(([agentId, entry]) => [agentId, { ...entry }]),
    );
  }

  async persistAgentStatusesToStorage() {
    if (!this.state.storage) return;
    if (this.agentStatuses.size === 0) {
      await this.state.storage.delete(AGENT_STATUSES_STORAGE_KEY);
      return;
    }
    await this.state.storage.put(AGENT_STATUSES_STORAGE_KEY, this.getAgentStatusesSnapshot());
  }

  /**
   * Last-known per-agent status for late joiners, updated from the frames
   * broadcast to the room (agentTyping, tool, approval, agentRun) so no new
   * emission is required from agent-runtime. Semantics mirror the core
   * `reduceAgentStatuses` reducer; storage is best-effort and namespaced.
   */
  recordAgentStatusFromBroadcast(message) {
    const type = message?.type;
    if (
      !["agentTyping", "tool_call", "tool_result", "tool_error", "approval_requested", "approval_decision", "agentRun"].includes(type)
    ) {
      return;
    }
    try {
      const now = Date.now();
      const idOf = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
      const runIdOf = (v) => idOf(v) ?? undefined;
      const textOf = (v) => (typeof v === "string" && v ? v : undefined);
      const eventRunId = runIdOf(message.runId) ?? runIdOf(message.run?.id);
      let agentId =
        idOf(message.agentId) ??
        (type === "agentRun" ? idOf(message.run?.agentId) ?? idOf(message.run?.agent_id) : null);
      if (!agentId && eventRunId) {
        for (const [id, st] of this.agentStatuses) {
          if (st.runId === eventRunId) { agentId = id; break; }
        }
      }
      if (!agentId && type === "agentRun") {
        const active = [...this.agentStatuses.entries()].filter(
          ([, st]) => st.status === "running" || st.status === "waiting_approval",
        );
        if (active.length === 1) agentId = active[0][0];
      }
      if (!agentId) return;
      const prev = this.agentStatuses.get(agentId);
      const sameRun = !prev?.runId || !eventRunId || prev.runId === eventRunId;
      // Stale-run guard, mirroring core (agentTyping/run_started is exempt).
      if (prev?.runId && eventRunId && !sameRun && type !== "agentTyping") return;
      const put = (next) => {
        if (
          prev &&
          prev.status === next.status &&
          prev.runId === next.runId &&
          prev.currentTool === next.currentTool &&
          prev.since === next.since
        ) {
          return;
        }
        const entry = { status: next.status, since: next.since, updatedAt: now };
        if (next.runId) entry.runId = next.runId;
        if (next.currentTool) entry.currentTool = next.currentTool;
        this.agentStatuses.set(agentId, entry);
        void this.persistAgentStatusesToStorage().catch((err) =>
          logError("do.agent_status_persist_failed", err, {
            roomId: this.roomId || undefined,
            agentId,
          }),
        );
      };
      switch (type) {
        case "agentTyping": {
          if (message.isTyping) {
            const continuing = prev?.status === "running";
            put({
              status: "running",
              since: continuing ? prev.since : now,
              runId: prev?.runId,
              currentTool: continuing ? prev.currentTool : undefined,
            });
          } else if (prev && prev.status !== "idle" && prev.status !== "error") {
            put({ status: "idle", since: now });
          }
          break;
        }
        case "tool_call": {
          if (!eventRunId) break;
          const toolName = textOf(message.name);
          if (prev?.status === "waiting_approval" && sameRun && prev.currentTool === toolName) break;
          const continuing = prev?.status === "running" && sameRun;
          put({ status: "running", since: continuing ? prev.since : now, runId: eventRunId, currentTool: toolName });
          break;
        }
        case "tool_result":
        case "tool_error": {
          if (!eventRunId) break;
          const toolName = textOf(message.name);
          if (!prev) put({ status: "running", since: now, runId: eventRunId });
          else if (prev.status === "waiting_approval" && prev.currentTool === toolName) {
            put({ status: "running", since: now, runId: eventRunId });
          } else if (prev.currentTool === toolName) {
            put({ status: "running", since: prev.since, runId: eventRunId });
          } else {
            put({
              status: "running",
              since: prev.status === "running" ? prev.since : now,
              runId: eventRunId,
              currentTool: prev.currentTool,
            });
          }
          break;
        }
        case "approval_requested": {
          if (!eventRunId) break;
          const continuing = prev?.status === "waiting_approval" && sameRun;
          put({
            status: "waiting_approval",
            since: continuing ? prev.since : now,
            runId: eventRunId,
            currentTool: textOf(message.toolName) ?? textOf(message.name) ?? prev?.currentTool,
          });
          break;
        }
        case "approval_decision": {
          if (prev?.status === "waiting_approval") {
            put({ status: "running", since: now, runId: eventRunId ?? prev.runId });
          }
          break;
        }
        case "agentRun": {
          const outcome = String(message.run?.status ?? "");
          if (outcome === "failed") {
            put({ status: "error", since: prev?.status === "error" && sameRun ? prev.since : now });
          } else if (outcome === "interrupted") {
            put({
              status: "waiting_approval",
              since: prev?.status === "waiting_approval" && sameRun ? prev.since : now,
              runId: eventRunId ?? prev?.runId,
              currentTool: prev?.currentTool,
            });
          } else if (outcome === "queued") {
            const continuing = (prev?.status === "running" || prev?.status === "waiting_approval") && sameRun;
            put({
              status: "running",
              since: continuing ? prev.since : now,
              runId: eventRunId ?? prev?.runId,
              currentTool: continuing ? prev.currentTool : undefined,
            });
          } else {
            put({ status: "idle", since: prev?.status === "idle" ? prev.since : now });
          }
          break;
        }
      }
    } catch (err) {
      logError("do.agent_status_record_failed", err, { roomId: this.roomId || undefined, type });
    }
  }

  broadcastStageState(options = {}) {
    const roomIdStr = this.roomId || this.state.id.toString();
    this.broadcast(
      {
        type: "stage_updated",
        roomId: roomIdStr,
        stage: this.getStageSnapshot(),
      },
      options,
    );
  }

  refreshActiveSpeaker() {
    const next = pickActiveSpeaker(this.stageByUserId);
    if (next === this.activeSpeakerUserId) return;
    this.activeSpeakerUserId = next;
    const roomIdStr = this.roomId || this.state.id.toString();
    this.broadcast({
      type: "active_speaker",
      roomId: roomIdStr,
      userId: next,
    });
  }

  removeUserFromStage(userId) {
    if (!userId || !this.stageByUserId.has(userId)) return false;
    this.stageByUserId.delete(userId);
    if (this.activeSpeakerUserId === userId) {
      this.activeSpeakerUserId = pickActiveSpeaker(this.stageByUserId);
    }
    this.broadcastStageState();
    if (this.activeSpeakerUserId) {
      const roomIdStr = this.roomId || this.state.id.toString();
      this.broadcast({
        type: "active_speaker",
        roomId: roomIdStr,
        userId: this.activeSpeakerUserId,
      });
    }
    return true;
  }

  broadcastSubscriptionCount() {
    const roomIdStr = this.roomId || this.state.id.toString();
    const connections = this.clients.size;
    const presenceMembers = this.occupancyPresenceUserIds().length;
    const watching = occupancyWatching(connections, presenceMembers);
    this.broadcast({
      type: "subscription_count",
      roomId: roomIdStr,
      subscriptionCount: connections,
    });
    this.broadcast({
      type: "occupancy",
      roomId: roomIdStr,
      connections,
      presenceMembers,
      watching,
    });
    void this.notifyPresenceWebhook("subscription_count", {
      roomId: roomIdStr,
      subscriptionCount: connections,
      at: new Date().toISOString(),
    });
  }

  async notifyPresenceWebhook(eventType, payload) {
    const projectId = this.projectId;
    if (!projectId) return;
    void deliverWebhooks(this.env, projectId, eventType, payload).catch((err) =>
      logError("webhook.presence_failed", err, { eventType, roomId: payload?.roomId }),
    );
  }

  async notifyRoomOccupancyWebhook(eventType) {
    const projectId = this.projectId;
    const roomId = this.roomId || this.state.id.toString();
    if (!projectId || !roomId) return;
    void deliverWebhooks(this.env, projectId, eventType, {
      roomId,
      at: new Date().toISOString(),
    }).catch((err) => logError("webhook.room_lifecycle_failed", err, { roomId, eventType }));
  }

  async notifyCacheMissWebhook() {
    const projectId = this.projectId;
    const roomId = this.roomId || this.state.id.toString();
    if (!projectId || !roomId) return;
    void deliverWebhooks(this.env, projectId, "cache_miss", {
      roomId,
      at: new Date().toISOString(),
    }).catch((err) => logError("webhook.cache_miss_failed", err, { roomId }));
  }

  async persistLastCacheEvent(message) {
    if (!isCacheableBroadcast(message)) return;
    const entry = buildCacheEntry(message);
    this.lastCacheEntry = entry;
    if (this.state.storage) {
      await this.state.storage.put(ROOM_CACHE_STORAGE_KEY, entry);
    }
  }

  syncYjsMessage(message, op = "upsert") {
    const roomId = this.roomId || this.state.id.toString();
    const syncFn =
      op === "delete"
        ? syncMessageDeleteToYjsRoomDoc
        : op === "edit"
          ? syncMessageEditToYjsRoomDoc
          : syncMessageToYjsRoomDoc;
    const broadcastFn = (frame) => this.broadcastBinary(frame);
    const pending = syncFn(this.yjsSync, roomId, this.state.storage, message, broadcastFn).catch((err) =>
      logError("yjs.message_sync_failed", err, { roomId, messageId: message.id }),
    );
    if (op === "delete") return pending;
    void pending;
    return pending;
  }

  /**
   * @param {WebSocket} webSocket
   */
  async sendCacheOnConnect(webSocket) {
    let entry = this.lastCacheEntry;
    if (!entry && this.state.storage) {
      const stored = await this.state.storage.get(ROOM_CACHE_STORAGE_KEY);
      entry = parseStoredCacheEntry(stored);
      if (entry) this.lastCacheEntry = entry;
    }
    const roomIdStr = this.roomId || this.state.id.toString();
    if (entry) {
      webSocket.send(
        JSON.stringify({
          type: "cache_snapshot",
          roomId: roomIdStr,
          event: entry.event,
          cachedAt: entry.cachedAt,
        }),
      );
      return;
    }
    void this.notifyCacheMissWebhook();
  }

  pruneLocationTracks(now = Date.now()) {
    for (const [trackId, track] of this.locationTracks) {
      if (Date.parse(track.staleAt) <= now) {
        this.locationTracks.delete(trackId);
        this.locationUpdateTimes.delete(`${track.userId}:${trackId}`);
      }
    }
  }

  sendCursorSnapshot(webSocket) {
    if (!this.lastCursors || this.lastCursors.size === 0) return;
    const roomId = this.roomId || this.state.id.toString();
    for (const cursor of this.lastCursors.values()) {
      webSocket.send(
        JSON.stringify({
          ...cursor,
          type: "cursor",
          roomId,
          snapshot: true,
        }),
      );
    }
  }

  sendLocationSnapshot(webSocket) {
    this.pruneLocationTracks();
    webSocket.send(
      JSON.stringify({
        type: "location_snapshot",
        roomId: this.roomId || this.state.id.toString(),
        tracks: [...this.locationTracks.values()],
        generatedAt: new Date().toISOString(),
      }),
    );
  }

  sendLocksSnapshot(webSocket) {
    const locks = serializeLiveLocks(this.locks, Date.now());
    if (!locks.length) return;
    webSocket.send(
      JSON.stringify({
        type: "lock",
        roomId: this.roomId || this.state.id.toString(),
        locks,
        snapshot: true,
      }),
    );
  }

  releaseLocksForUser(userId) {
    const released = releaseLocksOwnedBy(this.locks, userId);
    const roomId = this.roomId || this.state.id.toString();
    for (const lockId of released) {
      void this.broadcast({
        type: "lock",
        roomId,
        lockId,
        owner: null,
        expiresAt: 0,
        held: false,
        acquired: false,
      });
    }
  }

  /**
   * Called right after a socket joins (its `u` attachment is already set), so
   * the live socket count is the authoritative connection count for that user.
   * @param {string} userId
   */
  incrementUserConnection(userId) {
    return Math.max(1, this.countUserConnections(userId));
  }

  /**
   * Called from close/error handling after the socket has been forgotten, so the
   * remaining live socket count is the post-disconnect count.
   * @param {string} userId
   */
  decrementUserConnection(userId) {
    return this.countUserConnections(userId);
  }

  async persistRoomContext(projectId, roomId) {
    // Audit F-40: a raw-roomId DO is bound to one project for life; refuse to
    // silently rebind (callers fall through without the stale write).
    if (this.projectId && this.projectId !== projectId) return false;
    this.projectId = projectId;
    this.roomId = roomId;
    if (this.state.storage) {
      await this.state.storage.put("projectId", projectId);
      await this.state.storage.put("roomId", roomId);
    }
    return true;
  }

  getRoomIdFromRequest(request) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/ws/room/")) {
        return url.pathname.split("/").pop() || null;
      }
      // For internal DO endpoints (/sse, /announce) we may not have a room id in the URL.
      return null;
    } catch {
      return null;
    }
  }

  async handleWebSocket(webSocket, request) {
    // Hibernation API: the runtime may evict this object between frames, which
    // is what removes the per-connection duration charge. `accept()` would pin
    // the object in memory for the whole connection lifetime instead.
    // Tags let us fan out to one user's sockets without scanning attachments.
    // Cloudflare allows up to 10 tags, 256 chars each.
    const auth = await verifyJwtAndGetContext(request, this.env).catch((err) => {
      logError("do.ws_jwt_verify_failed", err, {});
      return null;
    });
    if (!auth) {
      webSocket.close(1008, "Unauthorized");
      return;
    }
    const connectOptsEarly = parseWsConnectOptions(request);
    if (
      connectOptsEarly.protocol != null &&
      connectOptsEarly.protocol > FLUXY_PROTOCOL_INTEGER
    ) {
      webSocket.close(1008, "protocol_unsupported");
      return;
    }
    const tags = [
      `user:${auth.userId}`,
      ...(auth.roles ?? []).map((r) => `role:${r}`),
    ];
    this.sessions.accept(webSocket, tags);
    const roomId = this.getRoomIdFromRequest(request) || this.roomId || this.state.id.toString();
    // Authorize before binding the DO to a project: an unauthorized caller
    // must not be able to persist a project context on this object.
    let isMember = false;
    try {
      isMember = await canAccessRoom(this.env, auth, roomId);
    } catch (err) {
      logError("do.ws_can_access_room_failed", err, { roomId });
    }
    if (!isMember) {
      webSocket.close(1008, "Forbidden");
      return;
    }
    const authz = await runFluxyRoomAuthz(roomId, auth, { env: this.env });
    if (authz.action === "block") {
      webSocket.close(1008, String(authz.reason).slice(0, 120));
      return;
    }
    // Shareable project blocklists: a listed user cannot enter the project's
    // rooms at all (send-side enforcement lives in checkModeration).
    if (await isUserProjectBlocklisted(this.env, auth.projectId, auth.userId).catch(() => false)) {
      webSocket.close(1008, "project_blocklisted");
      return;
    }
    try {
      const bound = await this.persistRoomContext(auth.projectId, roomId);
      if (!bound) {
        webSocket.close(1008, "project_mismatch");
        return;
      }
    } catch (err) {
      logError("do.ws_persist_room_context_failed", err, { roomId });
    }

    const userId = auth.userId;
    const socketId = crypto.randomUUID();
    const spectator = isReadonlyWsConnect({
      queryReadonly: connectOptsEarly.readonly ? "1" : "",
      roles: auth.roles,
      capabilities: authz.capabilities,
      // JWT `ro` claim (e.g. read-only demo guest): enforced in onMessage,
      // where every non-ping/resume frame is rejected as readonly_connection.
      tokenReadonly: isReadOnlyAuth(auth),
    });

    // Persist identity/authorisation into the socket attachment in a single
    // write, BEFORE any await that could be followed by an eviction. A woken
    // object reads this back instead of a lost in-memory Map.
    this.sessions.write(webSocket, {
      u: userId,
      s: socketId,
      c: spectator
        ? { ...(authz.capabilities ?? {}), publish: false }
        : (authz.capabilities ?? {}),
      r: auth.roles ?? [],
      p: auth.projectId,
      ...(auth.shareSafe ? { ss: 1 } : {}),
      ...(spectator ? { ro: 1 } : {}),
    });

    try {
      await ensurePublicRoomMembership(
        this.env,
        auth.projectId,
        roomId,
        auth.userId,
        guestMemberRoleForJoin(auth),
      );
    } catch (err) {
      logError("do.ws_ensure_public_room_membership_failed", err, { roomId });
    }

    logInfo("do.client_count", {
      roomId: this.state.id.toString(),
      wsClients: this.clients.size,
      sseClients: this.sseClients.size,
      hibernatable: this.sessions.hibernationEnabled,
    });

    try {
      const connectUrl = new URL(request.url);
      const presenceInfo = parsePresenceInfoParam(
        connectUrl.searchParams.get("presenceInfo"),
      );
      if (Object.keys(presenceInfo).length) {
        this.userInfoByUserId.set(userId, presenceInfo);
      }
    } catch {
      /* ignore */
    }

    const wasVacant = this.clients.size === 1;
    const userConnCount = spectator ? 0 : this.incrementUserConnection(userId);
    const roomIdStr = roomId;

    // Presence recovery: on DO wake after hibernation, reconstruct online user list
    // from D1 read_receipts so the presence broadcast reflects recent activity rather
    // than showing empty state. WebSocket connections themselves cannot be restored.
    let recentUsersRows = { results: [] };
    try {
      recentUsersRows = await this.env.DB.prepare(
        "SELECT DISTINCT user_id FROM read_receipts WHERE room_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT 100"
      )
        .bind(roomId, this.projectId)
        .all();
    } catch {
      /* presence recovery is best effort */
    }
    const recoveredUserIds = (recentUsersRows.results || []).map((r) => r.user_id).filter((uid) => uid !== userId);
    for (const uid of recoveredUserIds) {
      this.userIds.set(`recovered:${uid}`, uid);
    }

    // Frames that arrive while the handshake below is still running are queued
    // by `webSocketMessage` and drained once setup completes, preserving order.
    const inboundQueue = [];
    this.wsInboundQueues.set(webSocket, inboundQueue);

    const projectId = this.projectId;
    const connectOpts = parseWsConnectOptions(request);
    if (connectOpts.cache) {
      try {
        await this.sendCacheOnConnect(webSocket);
      } catch (err) {
        logError("do.cache_on_connect_failed", err, { roomId, projectId });
      }
    }
    if (connectOpts.replay !== "off") {
      try {
        await this.sendConnectSnapshot(webSocket, {
          projectId,
          roomId,
          limit: connectOpts.limit,
          envelopeType: connectOpts.replay === "connect" ? "replay" : "history",
          viewerUserId: userId,
          shareSafe: Boolean(auth.shareSafe),
        });
      } catch (err) {
        logError("do.connect_snapshot_send_failed", err, { roomId, projectId });
      }
    }

    try {
      await this.sendActiveStreamState(webSocket, {
        projectId,
        roomId,
      });
    } catch (err) {
      logError("do.active_stream_state_failed", err, { roomId, projectId });
    }

    try {
      this.sendLocationSnapshot(webSocket);
    } catch (err) {
      logError("do.location_snapshot_failed", err, { roomId, projectId });
    }

    try {
      this.sendCursorSnapshot(webSocket);
    } catch (err) {
      logError("do.cursor_snapshot_failed", err, { roomId, projectId });
    }

    try {
      this.sendLocksSnapshot(webSocket);
    } catch (err) {
      logError("do.locks_snapshot_failed", err, { roomId, projectId });
    }

    this.wsInboundQueues.delete(webSocket);
    for (const queued of inboundQueue) {
      void this.onMessage(webSocket, queued);
    }

    const presence = this.getPresenceSnapshot();
    try {
      webSocket.send(
        JSON.stringify({
          type: "subscription_succeeded",
          roomId: roomIdStr,
          socketId,
          readonly: Boolean(spectator),
          subscriptionCount: presence.subscriptionCount,
          kind: presence.kind,
          count: presence.count,
          members: presence.members,
          derived: this.derivedState ?? {},
          derivedSeq: this.derivedSeq ?? 0,
          agentStatuses: this.getAgentStatusesSnapshot(),
        }),
      );
    } catch (err) {
      logError("do.ws_send_subscription_succeeded_failed", err, { roomId });
    }

    if (this.stageByUserId.size > 0) {
      try {
        webSocket.send(
          JSON.stringify({
            type: "stage_updated",
            roomId: roomIdStr,
            stage: this.getStageSnapshot(),
          }),
        );
      } catch {
        /* ignore */
      }
    }

    if (userConnCount === 1) {
      const joinPayload = {
        type: "member_joined",
        roomId: roomIdStr,
        userId,
        userInfo: this.userInfoByUserId.get(userId) ?? {},
        socketId,
      };
      this.broadcast(joinPayload, { excludeWebSocket: webSocket });
      void this.notifyPresenceWebhook("member_joined", {
        roomId: roomIdStr,
        userId,
        userInfo: joinPayload.userInfo,
        socketId,
        subscriptionCount: presence.subscriptionCount,
        at: new Date().toISOString(),
      });
    }

    this.broadcast({
      type: "presence",
      kind: presence.kind,
      count: presence.count,
      online: presence.online,
      users: presence.users,
      members: presence.members,
    });
    try {
      this.broadcastSubscriptionCount();
    } catch (err) {
      logError("do.ws_broadcast_sub_count_failed", err, { roomId });
    }

    if (wasVacant) {
      void this.notifyRoomOccupancyWebhook("room.occupied");
    }

    // Room-scoped state may have changed during the handshake (presence info,
    // recovered users). Persist so a wake right after connect is consistent.
    void this.persistRoomStateToStorage().catch((err) =>
      logError("do.persist_room_state_failed", err, { roomId }),
    );
  }

  // ── WebSocket Hibernation API handlers ────────────────────────────────────
  //
  // With `state.acceptWebSocket()` the runtime dispatches frames to these
  // methods instead of to `addEventListener` closures. That indirection is the
  // whole point: closures capture the object in memory and defeat eviction,
  // while these methods can be invoked on a freshly reconstructed instance.

  /**
   * @param {WebSocket} webSocket
   * @param {string | ArrayBuffer} message
   */
  async webSocketMessage(webSocket, message) {
    // A frame can arrive on a woken object before any handshake ran in this
    // isolate. Storage hydration must complete first or the handler would see
    // an empty room context.
    await this.ensureStorageHydrated();

    // F1: every inbound WS frame is a billable unit (20:1 ratio) — count it,
    // and attribute handler wall-clock to the room's duration ledger.
    recordWsFrameIn(this.costLedger);
    const __costStart = Date.now();
    try {
      await this.#webSocketMessageInner(webSocket, message);
    } finally {
      const __costDelta = Date.now() - __costStart;
      if (__costDelta > 0) this.costLedger.handlerDurationMs += __costDelta;
      this.costLedger.lastEventMs = Date.now();
    }
  }

  async #webSocketMessageInner(webSocket, message) {

    const queue = this.wsInboundQueues.get(webSocket);
    if (queue) {
      // Handshake still in flight: preserve arrival order.
      queue.push({ data: message });
      return;
    }
    await this.onMessage(webSocket, { data: message });
  }

  /**
   * @param {WebSocket} webSocket
   * @param {number} code
   * @param {string} reason
   * @param {boolean} wasClean
   */
  async webSocketClose(webSocket, code, reason, wasClean) {
    await this.ensureStorageHydrated();
    try {
      this.onClose(webSocket);
    } finally {
      void this.persistRoomStateToStorage().catch(() => {});
    }
  }

  /**
   * @param {WebSocket} webSocket
   * @param {unknown} error
   */
  async webSocketError(webSocket, error) {
    await this.ensureStorageHydrated();
    logError("do.ws_error", error instanceof Error ? error : new Error(String(error)), {
      roomId: this.roomId || undefined,
    });
    try {
      this.onClose(webSocket);
    } finally {
      void this.persistRoomStateToStorage().catch(() => {});
    }
  }

  /**
   * @param {WebSocket} webSocket
   * @param {{ projectId: string, roomId: string, limit: number, envelopeType: "history" | "replay" }} opts
   */
  async loadConnectSnapshotRows(projectId, roomId, limit, viewerUserId, extendedSchema) {
    await this.flushMessageWalAndFanout();
    await ensureMessageVersioningSchema(this.env);
    const { getMessageVisibilityFilter } = await import("../lib/message-visibility.js");
    const vis = await getMessageVisibilityFilter(this.env, roomId, viewerUserId || "");
    const voiceCols = extendedSchema
      ? ", kind, audio_url, duration_ms, transcription, transcription_status"
      : "";
    const visibilityCols = extendedSchema ? ", visibility, visible_to_json" : "";
    const seqCols = extendedSchema
      ? ", seq, version, participant_type, metadata_json, also_to_channel"
      : "";
    try {
      const result = await this.env.DB.prepare(
        `SELECT id, room_id, user_id, content, created_at, parent_id, edited_at, deleted_at,
                mentions, og_title, og_description, og_image, og_url, client_message_id
                ${seqCols}${visibilityCols}${voiceCols}
         FROM messages
         WHERE project_id = ? AND room_id = ?${extendedSchema ? vis.sql : ""}
         ORDER BY created_at DESC LIMIT ?`,
      )
        .bind(
          projectId,
          roomId,
          ...(extendedSchema ? vis.binds : []),
          limit,
        )
        .all();
      return result.results || [];
    } catch (err) {
      if (!extendedSchema) throw err;
      const lean = await this.env.DB.prepare(
        `SELECT id, room_id, user_id, content, created_at, parent_id, edited_at, deleted_at,
                mentions, og_title, og_description, og_image, og_url, client_message_id
         FROM messages
         WHERE project_id = ? AND room_id = ?
         ORDER BY created_at DESC LIMIT ?`,
      )
        .bind(projectId, roomId, limit)
        .all();
      return lean.results || [];
    }
  }

  async sendConnectSnapshot(webSocket, {
    projectId,
    roomId,
    limit,
    envelopeType,
    viewerUserId,
    shareSafe = false,
  }) {
    let rows = [];
    try {
      rows = await this.loadConnectSnapshotRows(
        projectId,
        roomId,
        limit,
        viewerUserId,
        true,
      );
    } catch (err) {
      logError("do.connect_snapshot_extended_failed", err, { roomId, projectId });
      try {
        rows = await this.loadConnectSnapshotRows(
          projectId,
          roomId,
          limit,
          viewerUserId,
          false,
        );
      } catch (fallbackErr) {
        logError("do.connect_snapshot_failed", fallbackErr, { roomId, projectId });
        rows = [];
      }
    }

    let mapped = [];
    try {
      mapped = await attachAttachmentsToMessages(this.env, projectId, roomId, rows);
      mapped = await attachPollsToMessages(this.env, projectId, mapped, viewerUserId);
      if (shareSafe) {
        mapped = mapped.filter(isPublicShareVisibleRow).map(redactPublicShareRow);
      }
    } catch (err) {
      logError("do.connect_snapshot_attach_failed", err, { roomId, projectId });
      mapped = [];
    }

    // Fetch reactions for the loaded messages
    let reactionsMap = {};
    try {
      const messageIds = mapped.map((m) => m.id).filter(Boolean);
      if (messageIds.length > 0) {
        const placeholders = messageIds.map(() => "?").join(",");
        const reactionRows = await this.env.DB.prepare(
          `SELECT message_id, emoji, COUNT(*) as count FROM message_reactions WHERE project_id = ? AND message_id IN (${placeholders}) GROUP BY message_id, emoji`
        )
          .bind(projectId, ...messageIds)
          .all();
        for (const r of reactionRows.results || []) {
          if (!reactionsMap[r.message_id]) reactionsMap[r.message_id] = {};
          reactionsMap[r.message_id][r.emoji] = r.count;
        }
      }
    } catch (err) {
      logError("do.connect_snapshot_reactions_failed", err, { roomId, projectId });
    }

    webSocket.send(
      JSON.stringify({
        type: envelopeType,
        messages: mapped.reverse(),
        reactions: reactionsMap,
      }),
    );
  }

  /**
   * @param {WebSocket} webSocket
   * @param {{ projectId: string, roomId: string, userId: string }} opts
   */
  async sendActiveStreamState(webSocket, { projectId, roomId, streamOffsets = {} }) {
    for (const [ownerId, stream] of this.activeStreams.entries()) {
      if (!stream?.messageId) continue;
      let full = typeof stream.content === "string" ? stream.content : "";
      if (!full) {
        const row = await this.env.DB.prepare(
          "SELECT id, user_id, content, created_at, parent_id FROM messages WHERE id = ? AND project_id = ? AND room_id = ? AND deleted_at IS NULL",
        )
          .bind(stream.messageId, projectId, roomId)
          .first();
        if (!row) continue;
        full = row.content ?? "";
        const clientOffset = streamOffsets[String(stream.messageId)] ?? streamOffsets[stream.messageId];
        const tail = streamTail(full, clientOffset);
        webSocket.send(
          JSON.stringify({
            type: "streamState",
            messageId: row.id,
            roomId,
            userId: row.user_id,
            content: tail.content,
            offset: tail.offset,
            resumeFrom: tail.resumeFrom,
            createdAt: row.created_at,
            parentId: row.parent_id ? Number(row.parent_id) || null : null,
            streaming: true,
            ...(stream.requestId ? { requestId: stream.requestId } : {}),
          }),
        );
        continue;
      }
      const clientOffset = streamOffsets[String(stream.messageId)] ?? streamOffsets[stream.messageId];
      const tail = streamTail(full, clientOffset);
      if (tail.caughtUp) continue;
      webSocket.send(
        JSON.stringify({
          type: "streamState",
          messageId: stream.messageId,
          roomId,
          userId: ownerId,
          content: tail.content,
          offset: tail.offset,
          resumeFrom: tail.resumeFrom,
          createdAt: stream.createdAt || new Date().toISOString(),
          parentId: stream.parentId ?? null,
          streaming: true,
          ...(stream.requestId ? { requestId: stream.requestId } : {}),
        }),
      );
    }
  }

  async processStreamOp({ projectId, roomId, userId, op, content, messageId, parentId, requestId, runId }) {
    const STREAM_FLUSH_MS = 180;
    if (!userId || !projectId) {
      return { ok: false, error: "stream_requires_project_and_user" };
    }

    // Audit F-40: DO ids are raw roomIds (global, not namespaced per project)
    // and /stream takes projectId from the request body. Never let a request
    // rebind an initialized DO to another project: first binding wins.
    if (this.projectId && this.projectId !== projectId) {
      return { ok: false, error: "project_mismatch" };
    }

    this.projectId = projectId;
    this.roomId = roomId;

    if (op === "start") {
      if (this.activeStreams.has(userId)) {
        return { ok: false, error: "stream_already_active" };
      }

      const contentValidation = validateStreamStartContent(content ?? "");
      if (!contentValidation.valid) {
        return { ok: false, error: `invalid_content: ${contentValidation.error}` };
      }

      const moderation = await this.checkModeration(roomId, userId);
      if (moderation.banned || moderation.muted) {
        return {
          ok: false,
          error: moderation.banned
            ? "banned"
            : "muted",
        };
      }

      // Audit F-47: quota checks no longer fail open — a check that cannot run
      // must not grant unlimited usage.
      let quotaResult;
      try {
        quotaResult = await checkAndConsumeProjectQuota(this.env, {
          projectId,
          metricName: "messages_created",
          amount: 1,
        });
      } catch (err) {
        logError("room.quota_check_failed", err, { projectId });
        return { ok: false, error: "quota_check_failed" };
      }
      if (!quotaResult.allowed) {
        return { ok: false, error: "quota_exceeded", details: quotaResult };
      }

      const createdAt = new Date().toISOString();
      const initialContent = contentValidation.content;
      const streamRunId =
        typeof runId === "string" && runId.trim() ? runId.trim().slice(0, 128) : null;
      const insert = await this.env.DB.prepare(
        "INSERT INTO messages (project_id, room_id, user_id, content, created_at, parent_id, mentions, og_title, og_description, og_image, og_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          projectId,
          roomId,
          userId,
          initialContent,
          createdAt,
          parentId ? Number(parentId) || null : null,
          null,
          null,
          null,
          null,
          null
        )
        .run();
      const newMessageId = Number(insert.meta.last_row_id);
      const checkpoint = streamCheckpoint(initialContent);
      const streamRequestId =
        typeof requestId === "string" && requestId.trim() ? requestId.trim().slice(0, 128) : "";
      this.activeStreams.set(userId, {
        messageId: newMessageId,
        lastFlushMs: Date.now(),
        content: checkpoint.content,
        offset: checkpoint.offset,
        createdAt,
        parentId: parentId ? Number(parentId) || null : null,
        ...(streamRunId ? { runId: streamRunId } : {}),
        ...(streamRequestId ? { requestId: streamRequestId } : {}),
      });
      void this.persistRoomStateToStorage().catch(() => {});

      this.broadcast({
        type: "message",
        id: newMessageId,
        roomId,
        userId,
        senderId: userId,
        content: initialContent,
        createdAt,
        parentId: parentId ? Number(parentId) || null : null,
        mentions: [],
        preview: null,
        attachments: [],
        streaming: true,
        ...(streamRunId ? { runId: streamRunId } : {}),
      });

      return { ok: true, id: newMessageId, ...(streamRequestId ? { requestId: streamRequestId } : {}) };
    }

    if (op === "delta" || op === "end" || op === "stop") {
      const state = this.activeStreams.get(userId);
      let mid = Number(messageId);
      if (op === "stop" && state && (!Number.isFinite(mid) || mid <= 0)) {
        mid = Number(state.messageId);
        if (content == null || String(content).trim() === "") {
          content = state.content || "";
        }
      }
      if (!state || state.messageId !== mid) {
        return { ok: false, error: "stream_not_active" };
      }

      const contentValidation =
        op === "stop"
          ? validateStreamStartContent(content ?? state.content ?? "")
          : validateMessageContent(content ?? "");
      if (!contentValidation.valid) {
        return { ok: false, error: `invalid_content: ${contentValidation.error}` };
      }

      const now = new Date().toISOString();
      const nextContent = contentValidation.content;
      const checkpoint = streamCheckpoint(nextContent);
      state.content = checkpoint.content;
      state.offset = checkpoint.offset;
      const isFinal = op === "end" || op === "stop";
      const shouldPersist =
        isFinal || Date.now() - state.lastFlushMs >= STREAM_FLUSH_MS;

      if (shouldPersist) {
        await this.env.DB.prepare(
          "UPDATE messages SET content = ?, edited_at = ? WHERE id = ? AND project_id = ? AND room_id = ? AND user_id = ?"
        )
          .bind(nextContent, now, mid, projectId, roomId, userId)
          .run();
        state.lastFlushMs = Date.now();
      }
      void this.persistRoomStateToStorage().catch(() => {});

      this.broadcast({
        type: "edit",
        id: Number(mid),
        roomId,
        userId,
        content: nextContent,
        editedAt: now,
        streaming: !isFinal,
        ...(state.runId ? { runId: state.runId } : {}),
      });

      if (isFinal) {
        this.activeStreams.delete(userId);
        void this.persistRoomStateToStorage().catch(() => {});
        void safeSchedulePostMessageAutomations(this.env, {
          projectId,
          roomId,
          authorUserId: userId,
          messageId: mid,
          content: nextContent,
          traceId: undefined,
        });
      }

      return { ok: true, id: mid };
    }

    if (op === "abort") {
      const state = this.activeStreams.get(userId);
      if (!state) {
        return { ok: false, error: "stream_not_active" };
      }
      const mid = state.messageId;
      const now = new Date().toISOString();
      await this.env.DB.prepare(
        "UPDATE messages SET deleted_at = ?, content = ? WHERE id = ? AND project_id = ? AND room_id = ? AND user_id = ?"
      )
        .bind(now, "[stream aborted]", mid, projectId, roomId, userId)
        .run();
      this.activeStreams.delete(userId);
      this.broadcast({
        type: "delete",
        id: mid,
        roomId,
        userId,
        deletedAt: now,
        hard: false,
      });
      void this.persistRoomStateToStorage().catch(() => {});
      return { ok: true, id: mid };
    }

    return { ok: false, error: "invalid_stream_op" };
  }

  async onMessage(webSocket, event) {
    if (this.sessions.read(webSocket)?.ro) {
      if (event.data instanceof ArrayBuffer) {
        webSocket.send(JSON.stringify(readonlyConnectionError()));
        return;
      }
    }

    if (event.data instanceof ArrayBuffer) {
      const roomId = this.roomId || this.state.id.toString();
      // Same frame cap as the string branch: a binary yjs update is one frame.
      if (event.data.byteLength > FLUXY_MAX_WS_FRAME_CHARS) {
        webSocket.send(
          JSON.stringify({ type: "error", message: "payload_too_large" }),
        );
        logInfo("do.ws_binary_frame_too_large", {
          roomId,
          byteLength: event.data.byteLength,
        });
        return;
      }
      await this.yjsSync.handleBinary(
        new Uint8Array(event.data),
        webSocket,
        roomId,
        this.state.storage,
        (data, excludeWs) => this.broadcastBinary(data, excludeWs),
        {
          onActivity: ({ roomId: rid, name, byteLength }) => {
            const userId = this.userIds.get(webSocket) || "system";
            this.broadcast({
              type: "server_event",
              roomId: rid,
              name,
              data: { byteLength, channel: "yjs" },
              userId,
            });
          },
        },
      );
      return;
    }

    let msg;
    try {
      if (typeof event.data === "string" && event.data.length > FLUXY_MAX_WS_FRAME_CHARS) {
        webSocket.send(
          JSON.stringify({ type: "error", message: "payload_too_large" }),
        );
        return;
      }
      msg = JSON.parse(event.data);

      if (!isValidClientWsPayload(msg)) {
        webSocket.send(
          JSON.stringify({ type: "error", message: "unknown_event_type" }),
        );
        return;
      }

      if (msg.type === "ping") {
        webSocket.send(JSON.stringify({ type: "pong", ts: Date.now() }));
        return;
      }

      if (this.sessions.read(webSocket)?.ro && !isReadonlyAllowedClientType(msg.type)) {
        webSocket.send(JSON.stringify(readonlyConnectionError()));
        return;
      }

      if (msg.type === "resume") {
        const roomId = this.roomId || this.state.id.toString();
        const projectId = this.projectId;
        const lastSeq = Math.max(0, Number(msg.lastSeq) || 0);
        try {
          const { getRoomMessageEventsSince, getRoomCurrentSeq } = await import(
            "../lib/room-message-seq.js"
          );
          const replay = await getRoomMessageEventsSince(this.env, {
            projectId,
            roomId,
            afterSeq: lastSeq,
          });
          const currentSeq = await getRoomCurrentSeq(this.env, projectId, roomId);
          webSocket.send(
            JSON.stringify({
              type: "replay",
              events: replay.events,
              lastSeq: replay.lastSeq,
              currentSeq,
            }),
          );
        } catch (err) {
          logError("do.resume_replay_failed", err, { roomId, projectId });
          webSocket.send(JSON.stringify({ type: "error", message: "resume_failed" }));
        }
        try {
          await this.sendActiveStreamState(webSocket, {
            projectId,
            roomId,
            streamOffsets: msg.streamOffsets && typeof msg.streamOffsets === "object" ? msg.streamOffsets : {},
          });
        } catch (err) {
          logError("do.stream_offset_resume_failed", err, { roomId, projectId });
        }
        return;
      }

      if (msg.type === "message") {
        const roomId = this.roomId || this.state.id.toString();
        const { content, parentId, attachments } = msg;
        // Author is the authenticated socket (attachment field `u`, written only
        // after JWT verification in handleWebSocket), never the client payload.
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "message_requires_authenticated_socket" }),
          );
          return;
        }
        const clientMessageId = normalizeClientMessageId(msg.clientMessageId);
        // Confidential rooms: every frame must carry a well-formed v2
        // envelope for this room at an epoch >= the latest published one.
        // Shape+epoch only; the DO holds no keys and never decrypts.
        const confidentialGate = await this.confidentialGate(roomId);
        if (confidentialGate.confidential) {
          const verdict = validateConfidentialMessageContent(content, {
            roomId,
            latestEpoch: confidentialGate.latestEpoch,
            minEpoch: confidentialGate.minEpoch,
            clientMessageId,
          });
          if (!verdict.ok) {
            webSocket.send(
              JSON.stringify({ type: "error", message: verdict.error, code: verdict.error }),
            );
            return;
          }
        }
        const { resolveMessageExpiryWithRoomPolicy } = await import(
          "../lib/message-retention-room.js"
        );
        const expiryResult = await resolveMessageExpiryWithRoomPolicy(
          this.env,
          this.projectId,
          roomId,
          msg,
        );
        if (!expiryResult.ok) {
          webSocket.send(
            JSON.stringify({ type: "error", message: expiryResult.error }),
          );
          return;
        }
        const messageExpiresAt = expiryResult.expiresAt;
        const { resolveMessageVisibility, resolveVisibilityRecipientUserIds } =
          await import("../lib/message-visibility.js");
        const visibilityResult = resolveMessageVisibility(msg);
        if (!visibilityResult.ok) {
          webSocket.send(
            JSON.stringify({ type: "error", message: visibilityResult.error }),
          );
          return;
        }

        if (this.projectId) {
          const { assertProjectWriteResidency } = await import(
            "../lib/data-residency-settings.js"
          );
          const residencyCheck = await assertProjectWriteResidency(this.env, this.projectId, {
            operation: "message_create",
          });
          if (!residencyCheck.ok) {
            webSocket.send(
              JSON.stringify({
                type: "error",
                message: "data_residency_violation",
                code: "data_residency_violation",
              }),
            );
            return;
          }
        }

        const { visibility, visibleTo } = visibilityResult;
        const visibleToJson =
          visibility === "whisper" ? JSON.stringify(visibleTo) : null;

        const middlewareResult = await runInboundMessageMiddleware(this.env, {
          content,
        });
        if (!middlewareResult.ok) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: `${middlewareResult.code}: ${middlewareResult.error}`,
            })
          );
          return;
        }
        let validatedContent = middlewareResult.content;

        const fluxyPipeline = await runFluxyPublishPipeline(
          roomId,
          { userId: this.userIds.get(webSocket) ?? userId, projectId: this.projectId },
          validatedContent,
          {
            capabilities: this.wsCapabilities.get(webSocket) ?? {},
            replyTo: parentId ?? null,
            attachments,
            env: this.env,
          },
        );
        if (!fluxyPipeline.ok) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: `blocked: ${fluxyPipeline.reason}`,
            }),
          );
          return;
        }
        validatedContent = fluxyPipeline.content;

        const { runRoomFirmwareHook } = await import("../lib/room-firmware.js");
        const firmwareResult = await runRoomFirmwareHook(this.env, {
          projectId: this.projectId,
          roomId,
          userId: this.userIds.get(webSocket) ?? userId,
          eventType: "message.create",
          event: { content: validatedContent, clientMessageId },
        });
        if (firmwareResult.action === "veto") {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: firmwareResult.reason ?? "firmware_veto",
              code: "firmware_veto",
              moduleId: firmwareResult.moduleId,
              retryAfterSeconds: firmwareResult.retryAfterSeconds,
            }),
          );
          return;
        }
        validatedContent = firmwareResult.content ?? validatedContent;

        const { tryDispatchSlashCommand } = await import("../lib/room-command-dispatch.js");
        const slashDispatch = await tryDispatchSlashCommand(this.env, {
          projectId: this.projectId,
          roomId,
          userId: this.userIds.get(webSocket) ?? userId,
          content: validatedContent,
          jwtRoles: this.wsRoles.get(webSocket) ?? [],
          parentId: parentId ?? null,
          clientMessageId,
        });
        if (slashDispatch.handled) {
          if (!slashDispatch.ok) {
            webSocket.send(
              JSON.stringify({ type: "error", message: slashDispatch.error, command: true }),
            );
            return;
          }
          if (slashDispatch.message) {
            webSocket.send(
              JSON.stringify({
                type: "message",
                ...slashDispatch.message,
                command: true,
              }),
            );
          } else if (slashDispatch.commandResult?.action === "clear") {
            webSocket.send(
              JSON.stringify({ type: "command_ack", action: "clear", ok: true }),
            );
          }
          return;
        }

        const wsMessageRate = this.consumeWsRateLimit(
          `ws-msg:${this.projectId}:${roomId}:${userId}`,
          Number(this.env.RATE_LIMIT_WS_MESSAGES_PER_MINUTE || 60),
          60_000
        );
        if (!wsMessageRate.allowed) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: `rate_limit_exceeded: retry in ${wsMessageRate.retryAfterSeconds}s`,
            })
          );
          return;
        }

        if (this.projectId) {
          const { assertRoomSlowModeAllowed } = await import("../lib/room-config.js");
          const slowMode = await assertRoomSlowModeAllowed(this.env, {
            projectId: this.projectId,
            roomId,
            userId,
          });
          if (!slowMode.ok) {
            webSocket.send(
              JSON.stringify({
                type: "error",
                message: "slow_mode",
                retryAfterSeconds: slowMode.retryAfterSeconds,
              }),
            );
            return;
          }
        }

        const moderation = await this.checkModeration(roomId, userId);
        if (moderation.banned) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: "You have been banned from this room.",
            })
          );
          return;
        }

        if (moderation.muted) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: "You are muted and cannot send messages right now.",
            })
          );
          return;
        }

        const createdAt = new Date().toISOString();
        const projectId = this.projectId;
        const { mergeMessageExtras, parseQuotedMessageId } = await import("../lib/message-extras.js");
        const quotedMessageId = parseQuotedMessageId(msg);
        const extras = mergeMessageExtras(
          null,
          {
            ...(msg.metadata && typeof msg.metadata === "object" ? msg.metadata : {}),
            ...(quotedMessageId != null ? { quotedMessageId } : {}),
          },
          msg.headers,
        );
        const mentionsRaw = extractMentions(validatedContent);
        const presenceForMentions = this.getPresenceSnapshot();
        const mentions = await expandMentions(this.env, {
          projectId,
          roomId,
          authorUserId: userId,
          tokens: mentionsRaw,
          onlineUserIds: presenceForMentions.users,
        });
        const firstUrl = extractFirstUrl(validatedContent);
        let preview = null;
        if (firstUrl && this.env.OG_PREVIEW_ENABLED !== "false") {
          preview = await getLinkPreview(this.env, { projectId, url: firstUrl });
          if (!preview) {
            preview = await fetchOgPreview(firstUrl, this.env);
          }
        }

        // Audit fix P4: message ids are server-assigned. A client-supplied
        // `msg.id` used to skip dedupe, the WAL and the INSERT entirely,
        // broadcasting an id with no row behind it.
        let messageId = null;
        let isDuplicateResend = false;

        if (!messageId && clientMessageId) {
          const existing = await this.env.DB.prepare(
            `SELECT id FROM messages
             WHERE project_id = ? AND room_id = ? AND client_message_id = ? AND deleted_at IS NULL
             LIMIT 1`,
          )
            .bind(projectId, roomId, clientMessageId)
            .first();
          if (existing?.id) {
            messageId = existing.id;
            isDuplicateResend = true;
          } else if (isMessageWriteBehindEnabled(this.env) && this.state?.storage) {
            const pendingWal = await loadMessageWal(this.state.storage);
            if (walHasClientMessageId(pendingWal, clientMessageId)) {
              return;
            }
          }
        }

        // Audit fix M2: consume quota only when this frame actually creates a
        // message — after the cheap rejects and the clientMessageId dedupe, so
        // rejected sends and duplicate resends no longer over-count.
        // Audit F-47: quota checks no longer fail open — a check that cannot run
        // must not grant unlimited usage.
        if (!messageId) {
          let quotaResult;
          try {
            quotaResult = await checkAndConsumeProjectQuota(this.env, {
              projectId: this.projectId,
              metricName: "messages_created",
              amount: 1,
            });
          } catch (err) {
            logError("room.quota_check_failed", err, { projectId: this.projectId });
            webSocket.send(
              JSON.stringify({ type: "error", message: "quota_check_failed" }),
            );
            return;
          }
          if (!quotaResult.allowed) {
            const reset = quotaResetInfo();
            webSocket.send(
              JSON.stringify({
                type: "error",
                message: "quota_exceeded",
                details: {
                  metric: quotaResult.metricName,
                  limit: quotaResult.limit,
                  used: quotaResult.used,
                  month: quotaResult.monthKey,
                  resetsAt: reset.resetsAt,
                  retryAfterSeconds: reset.retryAfterSeconds,
                },
              })
            );
            return;
          }
        }

        const alsoToChannel =
          parentId != null && (msg.alsoSendToChannel === true || msg.also_send_to_channel === true);

        if (
          !messageId &&
          isMessageWriteBehindEnabled(this.env) &&
          this.state?.storage
        ) {
          const wal = await enqueueMessageWal(this.state.storage, {
            projectId,
            roomId,
            userId,
            content: validatedContent,
            createdAt,
            parentId: parentId || null,
            mentions,
            mentionsRaw,
            preview,
            quotedMessageId,
            metadataJson: extras.error ? null : extras.json,
            extrasMetadata: extras.extras?.metadata,
            clientMessageId,
            messageExpiresAt,
            visibility,
            visibleToJson,
            visibleTo,
            attachments: Array.isArray(attachments) ? attachments : [],
            alsoToChannel,
            middlewareMeta: middlewareResult.meta,
          });
          if (wal.length < MESSAGE_D1_WAL_MAX_BATCH) {
            await scheduleDoAlarmJob(
              this.state.storage,
              MESSAGE_D1_WAL_ALARM_JOB,
              Date.now() + MESSAGE_D1_WAL_FLUSH_MS,
              MESSAGE_D1_WAL_ALARM_JOB,
            );
            if (typeof this.state.waitUntil === "function") {
              this.state.waitUntil(
                (async () => {
                  await new Promise((resolve) => setTimeout(resolve, MESSAGE_D1_WAL_FLUSH_MS));
                  await this.flushMessageWalAndFanout();
                })().catch((err) =>
                  logError("do.message_wal_waituntil_failed", err, { projectId, roomId }),
                ),
              );
            }
            return;
          }
          await this.flushMessageWalAndFanout();
          return;
        }

        if (!messageId) {
          const result = await this.env.DB.prepare(
            "INSERT INTO messages (project_id, room_id, user_id, content, created_at, parent_id, mentions, og_title, og_description, og_image, og_url, expires_at, visibility, visible_to_json, client_message_id, metadata_json, also_to_channel) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
          )
            .bind(
              projectId,
              roomId,
              userId,
              validatedContent,
              createdAt,
              parentId || null,
              mentions.length ? JSON.stringify(mentions) : null,
              preview?.title || null,
              preview?.description || null,
              preview?.imageUrl || null,
              preview?.url || null,
              messageExpiresAt,
              visibility === "room" ? null : visibility,
              visibleToJson,
              clientMessageId,
              extras.error ? null : extras.json,
              alsoToChannel ? 1 : 0,
            )
            .run();
          messageId = result.meta.last_row_id;
          if (messageExpiresAt) {
            void this.scheduleMessageExpiryAlarm();
          }
        }

        if (!isDuplicateResend && Array.isArray(attachments) && attachments.length) {
          const stmts = attachments.map((a) =>
            this.env.DB.prepare(
              "INSERT INTO attachments (project_id, room_id, message_id, kind, url, name, size_bytes, content_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
            ).bind(
              projectId,
              roomId,
              messageId,
              a.kind || "file",
              a.url,
              a.name || a.url,
              a.sizeBytes ?? null,
              a.contentType ?? null,
              createdAt
            )
          );
          await this.env.DB.batch(stmts);
        }

        if (!isDuplicateResend && mentions.length) {
          const stmts = mentions.map((u) =>
            this.env.DB.prepare(
              "INSERT INTO message_mentions (project_id, room_id, message_id, mentioned_user_id, created_at) VALUES (?, ?, ?, ?, ?)"
            ).bind(projectId, roomId, messageId, u, createdAt)
          );
          await this.env.DB.batch(stmts);

          await this.env.DB.prepare(
            "INSERT INTO automation_events (project_id, event_type, room_id, payload, created_at) VALUES (?, ?, ?, ?, ?)"
          )
            .bind(
              projectId,
              "mention",
              roomId,
              JSON.stringify({
                fromUserId: userId,
                toUserIds: mentions,
                messageId,
              }),
              createdAt
            )
            .run();

          // Also deliver mention events to project webhooks (for AI agents / integrations)
          await deliverWebhooks(
            this.env,
            projectId,
            "mention",
            {
              roomId,
              fromUserId: userId,
              toUserIds: mentions,
              messageId,
              createdAt,
            },
            {
              waitUntil:
                typeof this.state.waitUntil === "function"
                  ? this.state.waitUntil.bind(this.state)
                  : undefined,
            },
          ).catch((err) => console.error("webhook mention error", err));

          void notifyMentionedUsers(this.env, {
            projectId,
            roomId,
            fromUserId: userId,
            toUserIds: mentions,
            messageId,
            preview: validatedContent,
          }).catch((err) =>
            logError("notifications.mention_failed", err, { projectId, roomId }),
          );
        }

        const agentHandles = mentionHandlesForAgentInvoke(mentionsRaw);
        if (!isDuplicateResend && agentHandles.length) {
          void invokeMentionedAgents(
            this.env,
            projectId,
            roomId,
            userId,
            validatedContent,
            agentHandles,
            undefined,
            parentId || null,
            { attachments: Array.isArray(attachments) ? attachments : [] },
          ).catch((err) =>
            logError("agent.mention_invoke_error", err, { projectId, roomId }),
          );
        }

        if (!isDuplicateResend) {
          const roomRow = await this.env.DB.prepare(
            "SELECT type FROM rooms WHERE project_id = ? AND id = ?"
          )
            .bind(projectId, roomId)
            .first();
          if (roomRow?.type === "dm") {
            await this.env.DB.prepare(
              "INSERT INTO automation_events (project_id, event_type, room_id, payload, created_at) VALUES (?, ?, ?, ?, ?)"
            )
              .bind(
                projectId,
                "dm_message",
                roomId,
                JSON.stringify({
                  fromUserId: userId,
                  messageId,
                }),
                createdAt
              )
              .run();
            void notifyDmRecipient(this.env, {
              projectId,
              roomId,
              fromUserId: userId,
              messageId,
              preview: validatedContent,
            }).catch((err) =>
              logError("notifications.dm_failed", err, { projectId, roomId }),
            );
          }

          void safeSchedulePostMessageAutomations(this.env, {
            projectId,
            roomId,
            authorUserId: userId,
            messageId,
            content: validatedContent,
            traceId: undefined,
            mentionedUserIds: mentions,
            roomType: roomRow?.type ?? null,
            attachments: Array.isArray(attachments) ? attachments : [],
          });

          void enqueueRoomBridgeOutbound(this.env, {
            projectId,
            roomId,
            messageId,
            content: validatedContent,
            clientMessageId,
          }).catch((err) => logError("bridge.outbound_enqueue_failed", err, { projectId, roomId }));
        }

        let messageSeq = null;
        let messageVersion = 1;
        if (!isDuplicateResend) {
          try {
            const { recordRoomMessageEvent } = await import("../lib/room-message-seq.js");
            const recorded = await recordRoomMessageEvent(this.env, {
              projectId,
              roomId,
              messageId,
              eventType: "create",
              version: 1,
              payload: {
                id: messageId,
                content: validatedContent,
                userId,
                createdAt,
                clientMessageId: clientMessageId ?? null,
              },
            });
            messageSeq = recorded?.seq ?? null;
          } catch (err) {
            logError("do.message_seq_create_failed", err, { roomId, messageId });
          }
        } else {
          const existingSeq = await this.env.DB.prepare(
            "SELECT seq, version FROM messages WHERE id = ? AND project_id = ? AND room_id = ?",
          )
            .bind(messageId, projectId, roomId)
            .first();
          messageSeq = existingSeq?.seq ?? null;
          messageVersion = existingSeq?.version ?? 1;
        }

        const payload = {
          type: "message",
          id: messageId,
          roomId,
          userId,
          senderId: userId,
          content: validatedContent,
          createdAt,
          parentId: parentId || null,
          ...(alsoToChannel ? { alsoToChannel: true } : {}),
          ...(quotedMessageId != null ? { quotedMessageId } : {}),
          ...(extras.extras?.metadata ? { metadata: extras.extras.metadata } : {}),
          mentions,
          preview,
          attachments: Array.isArray(attachments) ? attachments : [],
          ...(clientMessageId ? { clientMessageId } : {}),
          ...(messageExpiresAt ? { expiresAt: messageExpiresAt } : {}),
          ...(messageSeq != null ? { seq: messageSeq, version: messageVersion } : {}),
          ...(visibility !== "room"
            ? { visibility, ...(visibleTo.length ? { visibleTo } : {}) }
            : {}),
          ...(middlewareResult.meta ? { middleware: middlewareResult.meta } : {}),
        };

        const scopedRecipients = await resolveVisibilityRecipientUserIds(
          this.env,
          roomId,
          visibility,
          visibleTo,
          userId,
        );
        this.broadcast(
          payload,
          scopedRecipients ? { recipientUserIds: scopedRecipients } : {},
        );

        if (!isDuplicateResend) {
          this.syncYjsMessage({
            id: messageId,
            roomId,
            userId,
            senderId: userId,
            content: validatedContent,
            createdAt,
            parentId: parentId || null,
            clientMessageId,
          });
        }

        if (!isDuplicateResend && validatedContent) {
          void maybeSyncMatrixOutboundForMessage(this.env, {
            projectId,
            roomId,
            messageId,
            content: validatedContent,
          }).catch((err) =>
            logError("matrix.outbound_hook_failed", err, { projectId, roomId }),
          );
        }

        return;
      }

      if (msg.type === "stream") {
        const roomId = this.roomId || this.state.id.toString();
        const socketUserId = this.userIds.get(webSocket) || msg.userId;
        const projectId = this.projectId;
        const op = String(msg.op || "");
        const parentId = msg.parentId ? Number(msg.parentId) || null : null;
        const claimedOwner =
          (typeof msg.targetUserId === "string" && msg.targetUserId.trim()) ||
          (typeof msg.userId === "string" && msg.userId.trim()) ||
          socketUserId;
        let targetUserId = socketUserId;
        if (op === "stop" || op === "abort") {
          if (this.activeStreams.has(claimedOwner)) targetUserId = claimedOwner;
          else if (this.activeStreams.has(socketUserId)) targetUserId = socketUserId;
          else if (this.activeStreams.size === 1) {
            targetUserId = this.activeStreams.keys().next().value;
          }
        }

        if (!socketUserId || !projectId) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "stream_requires_authenticated_socket" })
          );
          return;
        }

        if (
          (op === "stop" || op === "abort") &&
          targetUserId !== socketUserId &&
          !this.activeStreams.has(targetUserId)
        ) {
          webSocket.send(JSON.stringify({ type: "error", message: "stream_not_active" }));
          return;
        }

        const result = await this.processStreamOp({
          projectId,
          roomId,
          userId: targetUserId,
          op,
          content: msg.content,
          messageId: msg.messageId,
          parentId,
          requestId: msg.requestId ?? msg.clientMessageId,
          runId: msg.runId ?? null,
        });

        if (!result.ok) {
          const errorMessage =
            result.error === "banned"
              ? "You have been banned from this room."
              : result.error === "muted"
                ? "You are muted and cannot send messages right now."
                : result.error;
          webSocket.send(JSON.stringify({ type: "error", message: errorMessage, details: result.details }));
          return;
        }

        if (op === "start") {
          webSocket.send(
            JSON.stringify({
              type: "stream",
              op: "started",
              id: result.id,
              roomId,
              ...(result.requestId ? { requestId: result.requestId } : {}),
            })
          );
        }
        return;
      }

      if (msg.type === "edit") {
        const roomId = this.roomId || this.state.id.toString();
        const projectId = this.projectId;
        const { messageId, content } = msg;
        // Audit P1: the author is the authenticated socket, never the frame.
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "edit_requires_authenticated_socket" }),
          );
          return;
        }
        const now = new Date().toISOString();

        const existing = await this.env.DB.prepare(
          "SELECT version, seq FROM messages WHERE id = ? AND project_id = ? AND room_id = ? AND deleted_at IS NULL",
        )
          .bind(messageId, projectId, roomId)
          .first();
        const nextVersion = (existing?.version ?? 1) + 1;

        // Audit fix P12-b (same class as A2-15): the UPDATE must match the
        // version we read, or two concurrent edits silently overwrite each
        // other and both get broadcast.
        const edited = await this.env.DB.prepare(
          "UPDATE messages SET content = ?, edited_at = ?, version = ? WHERE id = ? AND project_id = ? AND room_id = ? AND user_id = ? AND version = ? AND deleted_at IS NULL",
        )
          .bind(content, now, nextVersion, messageId, projectId, roomId, userId, existing?.version ?? 1)
          .run();
        if (!Number(edited?.meta?.changes)) {
          webSocket.send(JSON.stringify({ type: "error", message: "edit_conflict" }));
          return;
        }

        let eventSeq = existing?.seq ?? null;
        try {
          const { recordRoomMessageEvent } = await import("../lib/room-message-seq.js");
          const recorded = await recordRoomMessageEvent(this.env, {
            projectId,
            roomId,
            messageId,
            eventType: "update",
            version: nextVersion,
            payload: {
              id: messageId,
              content,
              userId,
              editedAt: now,
              version: nextVersion,
            },
          });
          eventSeq = recorded?.seq ?? eventSeq;
        } catch (err) {
          logError("do.message_seq_update_failed", err, { roomId, messageId });
        }

        const payload = {
          type: "edit",
          id: messageId,
          roomId,
          userId,
          content,
          editedAt: now,
          streaming: false,
          version: nextVersion,
          ...(eventSeq != null ? { seq: eventSeq } : {}),
        };
        this.broadcast(payload);
        this.broadcast({
          type: "message_updated",
          id: messageId,
          roomId,
          userId,
          content,
          editedAt: now,
          version: nextVersion,
          ...(eventSeq != null ? { seq: eventSeq } : {}),
        });
        this.syncYjsMessage(
          {
            id: messageId,
            roomId,
            userId,
            content,
            createdAt: now,
            editedAt: now,
          },
          "edit",
        );
        return;
      }

      if (msg.type === "reaction") {
        const roomId = this.roomId || this.state.id.toString();
        const { messageId, emoji, op } = msg;
        // Audit P1: attribute the reaction to the authenticated socket.
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "reaction_requires_authenticated_socket" }),
          );
          return;
        }
        const now = new Date().toISOString();

        const projectId = this.projectId;
        const plan = planReactionMutation(op === "remove" ? "remove" : "add", {
          type: msg.reactionType,
          name: emoji,
          count: msg.count,
        });
        if (plan.error) {
          webSocket.send(JSON.stringify({ type: "error", message: plan.error }));
          return;
        }
        await applyReactionPlan(
          this.env.DB,
          { projectId, messageId, roomId, userId, now, emoji: plan.name || emoji },
          plan,
        );

        const payload = {
          type: "reaction",
          roomId,
          userId,
          messageId,
          emoji,
          op: op || "add",
        };
        this.broadcast(payload);
        return;
      }

      if (msg.type === "read") {
        const roomId = this.roomId || this.state.id.toString();
        const { messageId } = msg;
        // Audit P1: a receipt belongs to the authenticated socket's user.
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "read_requires_authenticated_socket" }),
          );
          return;
        }
        const now = new Date().toISOString();

        const projectId = this.projectId;
        await this.env.DB.prepare(
          "INSERT OR IGNORE INTO read_receipts (project_id, room_id, user_id, message_id, created_at) VALUES (?, ?, ?, ?, ?)"
        )
          .bind(projectId, roomId, userId, messageId, now)
          .run();

        const payload = {
          type: "read",
          roomId,
          userId,
          messageId,
          createdAt: now,
        };
        this.broadcast(payload);
        return;
      }

      if (msg.type === "delete") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) return;
        const messageId = Number(msg.messageId);
        if (!Number.isFinite(messageId)) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "messageId required" })
          );
          return;
        }
        const projectId = this.projectId;
        const existing = await this.env.DB.prepare(
          "SELECT id, user_id, created_at, client_message_id, seq, version FROM messages WHERE id = ? AND project_id = ? AND room_id = ? AND deleted_at IS NULL",
        )
          .bind(messageId, projectId, roomId)
          .first();
        if (!existing) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "message not found" })
          );
          return;
        }
        if (existing.user_id !== userId) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "forbidden" })
          );
          return;
        }
        const now = new Date().toISOString();
        await this.env.DB.prepare(
          "UPDATE messages SET deleted_at = ?, content = ?, version = COALESCE(version, 1) + 1 WHERE id = ? AND project_id = ? AND user_id = ?",
        )
          .bind(now, "[deleted]", messageId, projectId, userId)
          .run();

        const deletedVersion = (existing.version ?? 1) + 1;
        let deleteSeq = existing.seq ?? null;
        try {
          const { recordRoomMessageEvent } = await import("../lib/room-message-seq.js");
          const recorded = await recordRoomMessageEvent(this.env, {
            projectId,
            roomId,
            messageId,
            eventType: "delete",
            version: deletedVersion,
            payload: {
              id: messageId,
              userId,
              deletedAt: now,
              version: deletedVersion,
            },
          });
          deleteSeq = recorded?.seq ?? deleteSeq;
        } catch (err) {
          logError("do.message_seq_delete_failed", err, { roomId, messageId });
        }

        this.broadcast({
          type: "delete",
          id: messageId,
          roomId,
          userId,
          deletedAt: now,
          version: deletedVersion,
          ...(deleteSeq != null ? { seq: deleteSeq } : {}),
        });
        this.broadcast({
          type: "message_deleted",
          id: messageId,
          roomId,
          userId,
          deletedAt: now,
          version: deletedVersion,
          ...(deleteSeq != null ? { seq: deleteSeq } : {}),
        });
        this.syncYjsMessage(
          {
            id: messageId,
            roomId,
            userId,
            content: "[deleted]",
            createdAt: existing.created_at ?? now,
            deletedAt: now,
            clientMessageId: existing.client_message_id ?? null,
          },
          "delete",
        );
        return;
      }

      if (msg.type === "location_update") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "location_requires_auth" }));
          return;
        }
        if (!isValidLocationUpdate(msg)) {
          webSocket.send(JSON.stringify({ type: "error", message: "invalid_location_update" }));
          return;
        }
        const now = Date.now();
        const updateKey = `${userId}:${msg.trackId}`;
        const lastUpdate = this.locationUpdateTimes.get(updateKey) || 0;
        if (now - lastUpdate < LOCATION_UPDATE_INTERVAL_MS) {
          webSocket.send(JSON.stringify({ type: "error", message: "location_rate_limited" }));
          return;
        }
        const existing = this.locationTracks.get(msg.trackId);
        if (existing && existing.userId !== userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "location_track_forbidden" }));
          return;
        }
        const updatedAt = new Date(now).toISOString();
        const track = {
          trackId: msg.trackId,
          roomId,
          userId,
          latitude: msg.latitude,
          longitude: msg.longitude,
          ...(msg.accuracy == null ? {} : { accuracy: msg.accuracy }),
          ...(msg.altitude === undefined ? {} : { altitude: msg.altitude }),
          ...(msg.heading === undefined ? {} : { heading: msg.heading }),
          ...(msg.speed === undefined ? {} : { speed: msg.speed }),
          updatedAt,
          staleAt: new Date(now + LOCATION_STALE_TTL_MS).toISOString(),
        };
        this.locationTracks.set(msg.trackId, track);
        this.locationUpdateTimes.set(updateKey, now);
        this.broadcast({ type: "location_update", ...track });
        return;
      }

      if (msg.type === "location_track_ended") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "location_requires_auth" }));
          return;
        }
        if (!isValidLocationTrackEnded(msg)) {
          webSocket.send(JSON.stringify({ type: "error", message: "invalid_location_track_end" }));
          return;
        }
        const existing = this.locationTracks.get(msg.trackId);
        if (existing && existing.userId !== userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "location_track_forbidden" }));
          return;
        }
        this.locationTracks.delete(msg.trackId);
        this.locationUpdateTimes.delete(`${userId}:${msg.trackId}`);
        this.broadcast({
          type: "location_track_ended",
          roomId,
          trackId: msg.trackId,
          userId,
          endedAt: new Date().toISOString(),
        });
        return;
      }

      if (msg.type === "client_event") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(
            JSON.stringify({ type: "error", message: "client_event_requires_auth" }),
          );
          return;
        }
        const normalized = normalizeClientEventName(msg.eventName);
        if (!normalized.ok) {
          webSocket.send(JSON.stringify({ type: "error", message: normalized.error }));
          return;
        }
        const clientEventRate = this.consumeWsRateLimit(
          `client-ev:${this.projectId}:${roomId}:${userId}`,
          CLIENT_EVENT_MAX_PER_MINUTE,
          60_000,
        );
        if (!clientEventRate.allowed) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: `rate_limit_exceeded: retry in ${clientEventRate.retryAfterSeconds}s`,
            }),
          );
          return;
        }
        this.broadcast(
          {
            type: "client_event",
            roomId,
            userId,
            eventName: normalized.eventName,
            data: msg.data ?? null,
          },
          { excludeWebSocket: webSocket },
        );
        if (!shouldSkipClientEventWebhook(normalized.eventName)) {
          void deliverWebhooks(this.env, this.projectId, "client_event", {
            roomId,
            userId,
            eventName: normalized.eventName,
            data: msg.data ?? null,
          }).catch((err) => logError("webhook.client_event_failed", err, { roomId }));
        }
        return;
      }

      if (msg.type === "stage_join" || msg.type === "stage_mute" || msg.type === "stage_request_speak" || msg.type === "stage_role") {
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "stage_requires_auth" }));
          return;
        }
        const op =
          msg.type === "stage_join" ? "join"
            : msg.type === "stage_mute" ? "mute"
              : msg.type === "stage_request_speak" ? "requestSpeak"
                : "role";
        const result = applyStageCommand(this.stageByUserId, this.maxStageSpeakers, {
          op,
          userId,
          role: msg.role,
          displayName: msg.displayName,
          muted: msg.muted,
        });
        if (!result.ok) {
          webSocket.send(JSON.stringify({ type: "error", message: result.error }));
          return;
        }
        if (result.changed) this.broadcastStageState();
        return;
      }

      if (msg.type === "stage_leave") {
        const userId = this.userIds.get(webSocket);
        if (!userId) return;
        this.removeUserFromStage(userId);
        return;
      }

      if (msg.type === "stage_vad") {
        const userId = this.userIds.get(webSocket);
        if (!userId) return;
        const meta = this.stageByUserId.get(userId);
        if (!meta || meta.role !== "speaker") return;
        const vadRate = this.consumeWsRateLimit(
          `stage-vad:${this.projectId}:${this.roomId}:${userId}`,
          30,
          60_000,
        );
        if (!vadRate.allowed) return;
        const score = Math.max(0, Math.min(1, Number(msg.score) || 0));
        meta.vadScore = score;
        meta.lastVadAt = Date.now();
        this.stageByUserId.set(userId, meta);
        this.refreshActiveSpeaker();
        return;
      }

      if (msg.type === "stage_promote") {
        const actorId = this.userIds.get(webSocket);
        const result = applyStageCommand(this.stageByUserId, this.maxStageSpeakers, {
          op: "promote",
          userId: actorId,
          targetUserId: msg.targetUserId,
        });
        if (!result.ok) {
          webSocket.send(JSON.stringify({ type: "error", message: result.error }));
          return;
        }
        if (result.changed) this.broadcastStageState();
        return;
      }

      if (msg.type === "typing") {
        const { normalizePresenceIntent } = await import("../lib/presence-intent.js");
        const isTyping = !!msg.isTyping;
        const typingUserId = this.userIds.get(webSocket) || msg.userId;
        const { parseTypingParentId } = await import("../lib/message-threads.js");
        const typingParentId = parseTypingParentId(msg);
        const payload = {
          type: "typing",
          userId: typingUserId,
          isTyping,
          intent: normalizePresenceIntent(msg.intent, isTyping),
          ...(typingParentId != null ? { parentId: typingParentId } : {}),
        };
        this.broadcast(payload);
        const partialText = typeof msg.partialText === "string" ? msg.partialText : "";
        void this.maybeRunSpeculativeWarmup(typingUserId, partialText, isTyping).catch(() => {});
        return;
      }

      if (msg.type === "room_reaction") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "room_reaction_requires_auth" }));
          return;
        }
        const name = String(msg.name || msg.emoji || "").trim().slice(0, 32);
        if (!name) {
          webSocket.send(JSON.stringify({ type: "error", message: "room_reaction_invalid_name" }));
          return;
        }
        const metadata =
          msg.metadata && typeof msg.metadata === "object" && !Array.isArray(msg.metadata)
            ? msg.metadata
            : undefined;
        const headers =
          msg.headers && typeof msg.headers === "object" && !Array.isArray(msg.headers)
            ? Object.fromEntries(
                Object.entries(msg.headers)
                  .filter(([, value]) => value == null || typeof value === "string" || typeof value === "number")
                  .map(([key, value]) => [key, String(value)]),
              )
            : undefined;
        this.broadcast({
          type: "room_reaction",
          roomId,
          userId,
          name,
          ts: Date.now(),
          ...(metadata ? { metadata } : {}),
          ...(headers && Object.keys(headers).length ? { headers } : {}),
        });
        return;
      }

      if (msg.type === "cursor") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "cursor_requires_auth" }));
          return;
        }
        const x = Number(msg.x);
        const y = Number(msg.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          webSocket.send(JSON.stringify({ type: "error", message: "cursor_invalid_position" }));
          return;
        }
        let peerCount = 0;
        for (const client of this.clients) {
          if (client !== webSocket) peerCount += 1;
        }
        // Liveblocks-style presence layers: `presenceKey` names an extra cursor layer
        // (e.g. "agent") so it never overwrites the default human cursor of the same user.
        const presenceKey =
          typeof msg.presenceKey === "string" ? msg.presenceKey.trim().slice(0, 64) : "";
        const positions = Array.isArray(msg.positions)
          ? msg.positions
              .slice(0, 24)
              .map((row) => {
                if (!row || typeof row !== "object") return null;
                const px = Number(row.x);
                const py = Number(row.y);
                if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
                return {
                  x: Math.max(-1e6, Math.min(1e6, px)),
                  y: Math.max(-1e6, Math.min(1e6, py)),
                  offsetMs: Math.max(0, Math.min(5_000, Number(row.offsetMs) || 0)),
                };
              })
              .filter(Boolean)
          : [];
        const cursorPayload = {
          type: "cursor",
          roomId,
          userId,
          x,
          y,
          pointer: msg.pointer === "touch" ? "touch" : "mouse",
          color: typeof msg.color === "string" ? msg.color.slice(0, 32) : undefined,
          label: typeof msg.label === "string" ? msg.label.slice(0, 64) : undefined,
          ts: Date.now(),
          ...(presenceKey ? { presenceKey } : {}),
          ...(positions.length > 1 ? { positions } : {}),
        };
        this.lastCursors.set(presenceKey ? `${userId}#${presenceKey}` : userId, cursorPayload);
        if (this.lastCursors.size > 250) {
          const oldest = this.lastCursors.keys().next().value;
          if (oldest) this.lastCursors.delete(oldest);
        }
        this.cursorHistory.push(cursorPayload);
        if (this.cursorHistory.length > 200) {
          this.cursorHistory.splice(0, this.cursorHistory.length - 200);
        }
        if (peerCount === 0) return;
        const cursorRate = this.consumeWsRateLimit(
          `cursor:${this.projectId}:${roomId}:${userId}`,
          CURSOR_MAX_PER_MINUTE,
          60_000,
        );
        if (!cursorRate.allowed) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: `rate_limit_exceeded: retry in ${cursorRate.retryAfterSeconds}s`,
            }),
          );
          return;
        }
        this.broadcast(cursorPayload, { excludeWebSocket: webSocket });
        return;
      }

      if (msg.type === "derived_set") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "derived_requires_auth" }));
          return;
        }
        const derivedRate = this.consumeWsRateLimit(
          `derived:${this.projectId}:${roomId}:${userId}`,
          DERIVED_SET_MAX_PER_MINUTE,
          60_000,
        );
        if (!derivedRate.allowed) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: `rate_limit_exceeded: retry in ${derivedRate.retryAfterSeconds}s`,
            }),
          );
          return;
        }
        const sanitized = sanitizeDerivedState(msg.state);
        if (!sanitized.ok) {
          webSocket.send(JSON.stringify({ type: "error", message: sanitized.error }));
          return;
        }
        this.derivedState = sanitized.state;
        this.derivedSeq = (this.derivedSeq || 0) + 1;
        this.broadcast({
          type: "derived",
          roomId,
          userId,
          state: this.derivedState,
          seq: this.derivedSeq,
        });
        void this.persistRoomStateToStorage().catch(() => {});
        return;
      }

      if (msg.type === "presence_patch") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "presence_requires_auth" }));
          return;
        }
        const sanitized = sanitizePresencePatch(msg);
        if (!sanitized.ok) {
          webSocket.send(JSON.stringify({ type: "error", message: sanitized.error }));
          return;
        }
        const wasHidden = this.presenceLeft.has(userId);
        this.presenceLeft.delete(userId);
        const presenceRate = this.consumeWsRateLimit(
          `presence:${this.projectId}:${roomId}:${userId}`,
          CURSOR_MAX_PER_MINUTE,
          60_000,
        );
        if (!presenceRate.allowed) {
          webSocket.send(
            JSON.stringify({
              type: "error",
              message: `rate_limit_exceeded: retry in ${presenceRate.retryAfterSeconds}s`,
            }),
          );
          return;
        }
        this.broadcast(
          {
            type: "presence_patch",
            roomId,
            userId,
            data: sanitized.data,
            ts: Date.now(),
          },
          { excludeWebSocket: webSocket },
        );
        if (wasHidden) this.broadcastSubscriptionCount();
        return;
      }

      if (msg.type === "presence_leave") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "presence_leave_requires_auth" }));
          return;
        }
        this.presenceLeft.add(userId);
        const leaveData =
          msg.data && typeof msg.data === "object" && !Array.isArray(msg.data) ? msg.data : null;
        const encoded = leaveData ? JSON.stringify(leaveData) : "";
        this.broadcast({
          type: "member_left",
          roomId,
          userId,
          ...(encoded && encoded.length <= 2048 ? { data: leaveData } : {}),
        });
        this.broadcastSubscriptionCount();
        return;
      }

      // R6 presence-aware AI cost control: the client reports tab visibility.
      // Stored per-socket in the attachment (survives hibernation). AI-side
      // spend for a fully-backgrounded user (speculative warmup) is skipped —
      // see maybeRunSpeculativeWarmup and isUserBackgrounded.
      if (msg.type === "presence_state") {
        const state = msg.state === "background" ? "background" : "active";
        this.sessions.write(webSocket, { st: state });
        return;
      }

      if (msg.type === "lock_acquire" || msg.type === "lock_release") {
        const roomId = this.roomId || this.state.id.toString();
        const userId = this.userIds.get(webSocket);
        if (!userId) {
          webSocket.send(JSON.stringify({ type: "error", message: "lock_requires_auth" }));
          return;
        }
        const lockId = normalizeLockId(msg.lockId ?? msg.id);
        if (!lockId) {
          webSocket.send(JSON.stringify({ type: "error", message: "lock_invalid_id" }));
          return;
        }
        const now = Date.now();
        if (msg.type === "lock_acquire") {
          const result = applyLockAcquire(this.locks, {
            lockId,
            owner: userId,
            now,
            ttlMs: msg.ttlMs,
            attributes: msg.attributes,
          });
          const payload = {
            type: "lock",
            roomId,
            lockId,
            owner: result.lock.owner,
            expiresAt: result.lock.expiresAt,
            held: true,
            acquired: result.ok && result.lock.owner === userId,
            ...(result.lock.attributes ? { attributes: result.lock.attributes } : {}),
          };
          if (result.ok) this.broadcast(payload);
          else webSocket.send(JSON.stringify(payload));
          return;
        }
        const result = applyLockRelease(this.locks, { lockId, owner: userId, now });
        if (!result.ok) {
          webSocket.send(
            JSON.stringify({
              type: "lock",
              roomId,
              lockId,
              owner: result.lock.owner,
              expiresAt: result.lock.expiresAt,
              held: true,
              acquired: false,
            }),
          );
          return;
        }
        this.broadcast({
          type: "lock",
          roomId,
          lockId,
          owner: null,
          expiresAt: 0,
          held: false,
          acquired: false,
        });
        return;
      }

      if (msg.type === "agentTyping") {
        const payload = {
          type: "agentTyping",
          agentId: msg.agentId,
          isTyping: !!msg.isTyping,
        };
        this.broadcast(payload);
        return;
      }
    } catch (err) {
      logError("do.onMessage_error", err, {
        roomId: this.state.id.toString(),
        messageType: msg?.type ?? "unknown",
      });
      webSocket.send(
        JSON.stringify({
          type: "error",
          message: "Invalid message format or internal error",
        })
      );
    }
  }

  /**
   * Audit #19: a stream whose owner disconnected mid-flight (no `end`/`abort`)
   * used to block every later `start` with `stream_already_active` until a DO
   * restart. Finalize it with the last checkpointed content instead.
   * @param {string} userId
   */
  async finalizeStaleStream(userId) {
    const state = this.activeStreams.get(userId);
    if (!state?.messageId) return;
    const mid = Number(state.messageId);
    const now = new Date().toISOString();
    const content = typeof state.content === "string" ? state.content : "";
    const roomId = this.roomId || this.state.id.toString();
    if (this.projectId && roomId) {
      await this.env.DB.prepare(
        "UPDATE messages SET content = ?, edited_at = ? WHERE id = ? AND project_id = ? AND room_id = ? AND user_id = ?",
      )
        .bind(content, now, mid, this.projectId, roomId, userId)
        .run()
        .catch(() => null);
    }
    this.activeStreams.delete(userId);
    void this.persistRoomStateToStorage().catch(() => {});
    this.broadcast({
      type: "edit",
      id: mid,
      roomId,
      userId,
      content,
      editedAt: now,
      streaming: false,
    });
  }

  onClose(webSocket) {
    // Read the identity BEFORE forgetting the socket: after `forget` the
    // attachment view no longer resolves and presence bookkeeping would be lost.
    const userId = this.userIds.get(webSocket);
    const wasReadonly = Boolean(this.sessions.read(webSocket)?.ro);
    const roomId = this.roomId || this.state.id.toString();
    this.yjsSync.removeClient(webSocket, roomId, (data, excludeWs) =>
      this.broadcastBinary(data, excludeWs),
    );
    this.wsInboundQueues.delete(webSocket);
    // Single call drops every per-socket field at once (identity, socket id,
    // capabilities, roles) and removes the socket from the live set.
    this.sessions.forget(webSocket);

    const roomIdStr = this.roomId || this.state.id.toString();
    let memberLeft = false;
    if (userId && !String(userId).startsWith("recovered:") && !wasReadonly) {
      void runFluxyDisconnectHooks(roomIdStr, userId, "close");
      const remaining = this.decrementUserConnection(userId);
      if (remaining === 0) {
        memberLeft = true;
        // Audit #19: don't leave the user's stream pinned as active forever.
        void this.finalizeStaleStream(userId).catch(() => {});
        this.presenceLeft.delete(userId);
        this.removeUserFromStage(userId);
        this.releaseLocksForUser(userId);
        const leftPayload = {
          type: "member_left",
          roomId: roomIdStr,
          userId,
        };
        this.broadcast(leftPayload);
        void this.notifyPresenceWebhook("member_left", {
          roomId: roomIdStr,
          userId,
          subscriptionCount: this.clients.size,
          at: new Date().toISOString(),
        });
      }
    }

    const presence = this.getPresenceSnapshot();
    this.broadcast({
      type: "presence",
      kind: presence.kind,
      count: presence.count,
      online: presence.online,
      users: presence.users,
      members: presence.members,
    });
    this.broadcastSubscriptionCount();

    if (this.clients.size === 0) {
      void this.notifyRoomOccupancyWebhook("room.vacated");
    }
  }

  broadcastBinary(data, excludeWebSocket) {
    const dead = [];
    for (const client of this.clients) {
      if (excludeWebSocket && client === excludeWebSocket) continue;
      try { client.send(data instanceof ArrayBuffer ? data : data.buffer); } catch { dead.push(client); }
    }
    for (const client of dead) this.clients.delete(client);
  }

  async broadcast(message, options = {}) {
    // Single hook for agent lifecycle frames (announce + WS agentTyping).
    this.recordAgentStatusFromBroadcast(message);
    // Always broadcast presence with only the currently active WS connections
    // (recovered-presence entries are not real clients and are excluded from counts).
    if (message.type === "presence") {
      const activeUserIds = Array.from(this.userIds.values()).filter(
        (uid) => !String(uid).startsWith("recovered:")
      );
      message = { ...message, online: this.clients.size, users: activeUserIds };
    }
    if (isCacheableBroadcast(message)) {
      void this.persistLastCacheEvent(message);
    }

    // P22-E3: Add _type discriminator for cross-system identification
    const typedMessage = message.type ? message : serializeMessage(message);
    let payload;
    try {
      payload = JSON.stringify(typedMessage, (_key, value) =>
        typeof value === "bigint" ? Number(value) : value,
      );
    } catch (err) {
      logError("do.broadcast_serialize_failed", err, {
        roomId: this.roomId,
        type: typedMessage?.type,
      });
      return;
    }
    const recipientUserIds = options.recipientUserIds;
    const excludeWebSocket = options.excludeWebSocket;
    const excludeSocketId = options.excludeSocketId;
    const deadClients = [];

    // OPTIMIZATION: when targeting specific users, use tag-based fanout
    // instead of scanning all clients and filtering by attachment.
    let targets;
    if (recipientUserIds && recipientUserIds.size > 0) {
      targets = [];
      for (const uid of recipientUserIds) {
        targets.push(...this.sessions.socketsByTag(`user:${uid}`));
      }
      // Deduplicate in case a socket has multiple matching tags
      targets = [...new Set(targets)];
    } else {
      targets = this.clients;
    }

    for (const client of targets) {
      if (excludeWebSocket && client === excludeWebSocket) continue;
      if (excludeSocketId) {
        const sid = this.socketIds.get(client);
        if (sid === excludeSocketId) continue;
      }
      if (recipientUserIds) {
        // Double-check: the tag lookup should already filter, but verify
        const uid = this.userIds.get(client);
        if (!uid || !recipientUserIds.has(uid)) continue;
      }
      try {
        client.send(payload);
        recordWsFrameOut(this.costLedger, 1);
      } catch {
        deadClients.push(client);
      }
    }
    for (const client of deadClients) {
      this.clients.delete(client);
    }
    const sseData = `data: ${payload}\n\n`;
    const deadWriters = [];
    for (const writer of [...this.sseClients]) {
      if (recipientUserIds) continue;
      try {
        await writer.write(new TextEncoder().encode(sseData));
      } catch {
        deadWriters.push(writer);
      }
    }
    // Remove dead writers after iteration; attempt to send SSE close sentinel first
    for (const writer of deadWriters) {
      this.sseClients.delete(writer);
      try {
        const sentinel = new TextEncoder().encode("data: {\"type\":\"close\",\"reason\":\"hibernation\"}\n\n");
        await writer.write(sentinel);
        await writer.close();
      } catch {
        // writer already dead — ignore
      }
    }

    const projectId = this.projectId;
    const roomIdStr = this.roomId || this.state.id.toString();
    if (projectId && roomIdStr && WATCHLIST_ROOM_EVENT_TYPES.has(message.type)) {
      void fanoutWatchlistForTarget(this.env, {
        projectId,
        targetType: "room",
        targetId: roomIdStr,
        event: message,
        excludeUserId:
          typeof message.userId === "string" ? message.userId : undefined,
      });
    }
    if (projectId && message.type === "member_joined" && message.userId) {
      void fanoutWatchlistForTarget(this.env, {
        projectId,
        targetType: "user",
        targetId: message.userId,
        event: message,
        excludeUserId: message.userId,
      });
    }
    if (projectId && message.type === "member_left" && message.userId) {
      void fanoutWatchlistForTarget(this.env, {
        projectId,
        targetType: "user",
        targetId: message.userId,
        event: message,
        excludeUserId: message.userId,
      });
    }
  }

  /**
   * @param {string} userId
   * @param {number} [code]
   * @param {string} [reason]
   * @returns {number}
   */
  terminateUserConnections(userId, code = 4001, reason = "terminated") {
    if (!userId) return 0;
    let closed = 0;
    for (const client of [...this.clients]) {
      const uid = this.userIds.get(client);
      if (!uid || uid !== userId || String(uid).startsWith("recovered:")) continue;
      try {
        client.close(code, reason);
        closed += 1;
      } catch {
        /* ignore */
      }
      this.clients.delete(client);
      this.userIds.delete(client);
      this.socketIds.delete(client);
      this.wsInboundQueues.delete(client);
    }
    return closed;
  }

  /**
   * @param {string} socketId
   * @param {number} [code]
   * @param {string} [reason]
   * @returns {number}
   */
  terminateSocketConnection(socketId, code = 4001, reason = "terminated") {
    if (!socketId) return 0;
    let closed = 0;
    for (const client of [...this.clients]) {
      const sid = this.socketIds.get(client);
      if (sid !== socketId) continue;
      try {
        client.close(code, reason);
        closed += 1;
      } catch {
        /* ignore */
      }
      this.clients.delete(client);
      this.userIds.delete(client);
      this.socketIds.delete(client);
      this.wsInboundQueues.delete(client);
    }
    return closed;
  }

  /** Monotonic id for synthetic broadcasts with no DB id (audit fix P13). */
  nextSyntheticMessageId() {
    const now = Date.now();
    this.lastSyntheticMessageId = Math.max(now, (this.lastSyntheticMessageId || 0) + 1);
    return this.lastSyntheticMessageId;
  }

  consumeWsRateLimit(key, limit, windowMs) {
    if (!key || !Number.isFinite(limit) || limit <= 0) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    const now = Date.now();
    const bucket = this.wsRateLimitStore.get(key);
    if (!bucket || bucket.expiresAt <= now) {
      this.wsRateLimitStore.set(key, { count: 1, expiresAt: now + windowMs });
      if (1 > limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((now + windowMs - now) / 1000)),
        };
      }
      void this.scheduleEphemeralCleanup();
      void this.persistEphemeralToStorage();
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (bucket.count + 1 > limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)),
      };
    }
    bucket.count += 1;
    this.wsRateLimitStore.set(key, bucket);
    void this.scheduleEphemeralCleanup();
    void this.persistEphemeralToStorage();
    return { allowed: true, retryAfterSeconds: 0 };
  }

  pruneEphemeralState() {
    const now = Date.now();
    this.pruneLocationTracks(now);
    for (const [key, bucket] of this.wsRateLimitStore) {
      if (!bucket || bucket.expiresAt <= now) {
        this.wsRateLimitStore.delete(key);
      }
    }
    for (const [key, entry] of this.moderationCache) {
      if (!entry || entry.expires <= now) {
        this.moderationCache.delete(key);
      }
    }
    void this.persistEphemeralToStorage();
  }

  async scheduleEphemeralCleanup(delayMs = 60_000) {
    if (typeof this.state.storage?.setAlarm !== "function") return;
    if (this.wsRateLimitStore.size === 0 && this.moderationCache.size === 0) {
      await cancelDoAlarmJob(this.state.storage, "ephemeral-cleanup");
      return;
    }
    await scheduleDoAlarmJob(
      this.state.storage,
      "ephemeral-cleanup",
      Date.now() + delayMs,
      "ephemeral-cleanup",
    );
  }

  async scheduleMessageExpiryAlarm() {
    const projectId = this.projectId;
    const roomId = this.roomId || this.state.id.toString();
    if (!projectId || !roomId) return;
    const { scheduleRoomMessageExpiryAlarm } = await import(
      "../lib/expire-room-messages.js"
    );
    await scheduleRoomMessageExpiryAlarm(this.state.storage, this.env.DB, {
      projectId,
      roomId,
    });
  }

  async expireDueMessagesInRoom() {
    const projectId = this.projectId;
    const roomId = this.roomId || this.state.id.toString();
    if (!projectId || !roomId) return;
    const { findAndExpireDueMessages } = await import("../lib/expire-room-messages.js");
    const expired = await findAndExpireDueMessages(this.env.DB, {
      projectId,
      roomId,
    });
    for (const row of expired) {
      this.broadcast({
        type: "message_expired",
        id: row.id,
        roomId,
        userId: row.userId,
        expiredAt: row.expiredAt,
      });
      this.broadcast({
        type: "delete",
        id: row.id,
        roomId,
        userId: row.userId,
        deletedAt: row.expiredAt,
        hard: false,
      });
    }
    if (expired.length) {
      await this.scheduleMessageExpiryAlarm();
    }
  }

  async flushMessageWalAndFanout() {
    if (!this.state?.storage || !this.env?.DB) return [];
    const flushed = await flushMessageWal(this.state.storage, this.env.DB);
    if (!flushed.length) return flushed;
    // One DO serves one room: read its type once for the whole flush and load
    // the per-message helpers once instead of per row.
    const roomRow = await this.env.DB.prepare(
      "SELECT type FROM rooms WHERE project_id = ? AND id = ?",
    )
      .bind(flushed[0].projectId, flushed[0].roomId)
      .first();
    const [{ recordRoomMessageEvent }, { resolveVisibilityRecipientUserIds }] =
      await Promise.all([
        import("../lib/room-message-seq.js"),
        import("../lib/message-visibility.js"),
      ]);
    for (const row of flushed) {
      await this.emitPersistedChatMessage(row, {
        roomType: roomRow?.type ?? null,
        recordRoomMessageEvent,
        resolveVisibilityRecipientUserIds,
      });
    }
    return flushed;
  }

  async emitPersistedChatMessage(entry, deps = {}) {
    const projectId = entry.projectId;
    const roomId = entry.roomId;
    const userId = entry.userId;
    const messageId = entry.messageId;
    const validatedContent = entry.content;
    const createdAt = entry.createdAt;
    const parentId = entry.parentId || null;
    const mentions = Array.isArray(entry.mentions) ? entry.mentions : [];
    const attachments = Array.isArray(entry.attachments) ? entry.attachments : [];
    const clientMessageId = entry.clientMessageId;
    const quotedMessageId = entry.quotedMessageId;
    const preview = entry.preview;
    const visibility = entry.visibility || "room";
    const visibleTo = Array.isArray(entry.visibleTo) ? entry.visibleTo : [];
    const mentionsRaw = Array.isArray(entry.mentionsRaw) ? entry.mentionsRaw : [];
    const alsoToChannel = entry.alsoToChannel === true;

    if (entry.messageExpiresAt) {
      void this.scheduleMessageExpiryAlarm();
    }

    if (mentions.length) {
      await deliverWebhooks(
        this.env,
        projectId,
        "mention",
        {
          roomId,
          fromUserId: userId,
          toUserIds: mentions,
          messageId,
          createdAt,
        },
        {
          waitUntil:
            typeof this.state.waitUntil === "function"
              ? this.state.waitUntil.bind(this.state)
              : undefined,
        },
      ).catch((err) => console.error("webhook mention error", err));

      void notifyMentionedUsers(this.env, {
        projectId,
        roomId,
        fromUserId: userId,
        toUserIds: mentions,
        messageId,
        preview: validatedContent,
      }).catch((err) =>
        logError("notifications.mention_failed", err, { projectId, roomId }),
      );
    }

    const agentHandles = mentionHandlesForAgentInvoke(mentionsRaw);
    if (agentHandles.length) {
      void invokeMentionedAgents(
        this.env,
        projectId,
        roomId,
        userId,
        validatedContent,
        agentHandles,
        undefined,
        parentId,
        { attachments },
      ).catch((err) =>
        logError("agent.mention_invoke_error", err, { projectId, roomId }),
      );
    }

    const roomType = deps.roomType ?? null;
    if (roomType === "dm") {
      await this.env.DB.prepare(
        "INSERT INTO automation_events (project_id, event_type, room_id, payload, created_at) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(
          projectId,
          "dm_message",
          roomId,
          JSON.stringify({ fromUserId: userId, messageId }),
          createdAt,
        )
        .run();
      void notifyDmRecipient(this.env, {
        projectId,
        roomId,
        fromUserId: userId,
        messageId,
        preview: validatedContent,
      }).catch((err) =>
        logError("notifications.dm_failed", err, { projectId, roomId }),
      );
    }

    void safeSchedulePostMessageAutomations(this.env, {
      projectId,
      roomId,
      authorUserId: userId,
      messageId,
      content: validatedContent,
      traceId: undefined,
      mentionedUserIds: mentions,
      roomType,
      attachments,
    });

    void enqueueRoomBridgeOutbound(this.env, {
      projectId,
      roomId,
      messageId,
      content: validatedContent,
      clientMessageId,
    }).catch((err) => logError("bridge.outbound_enqueue_failed", err, { projectId, roomId }));

    let messageSeq = null;
    let messageVersion = 1;
    try {
      const recordRoomMessageEvent =
        deps.recordRoomMessageEvent ??
        (await import("../lib/room-message-seq.js")).recordRoomMessageEvent;
      const recorded = await recordRoomMessageEvent(this.env, {
        projectId,
        roomId,
        messageId,
        eventType: "create",
        version: 1,
        payload: {
          id: messageId,
          content: validatedContent,
          userId,
          createdAt,
          clientMessageId: clientMessageId ?? null,
        },
      });
      messageSeq = recorded?.seq ?? null;
    } catch (err) {
      logError("do.message_seq_create_failed", err, { roomId, messageId });
    }

    const payload = {
      type: "message",
      id: messageId,
      roomId,
      userId,
      senderId: userId,
      content: validatedContent,
      createdAt,
      parentId,
      ...(alsoToChannel ? { alsoToChannel: true } : {}),
      ...(quotedMessageId != null ? { quotedMessageId } : {}),
      ...(entry.extrasMetadata ? { metadata: entry.extrasMetadata } : {}),
      mentions,
      preview,
      attachments,
      ...(clientMessageId ? { clientMessageId } : {}),
      ...(entry.messageExpiresAt ? { expiresAt: entry.messageExpiresAt } : {}),
      ...(messageSeq != null ? { seq: messageSeq, version: messageVersion } : {}),
      ...(visibility !== "room"
        ? { visibility, ...(visibleTo.length ? { visibleTo } : {}) }
        : {}),
      ...(entry.middlewareMeta ? { middleware: entry.middlewareMeta } : {}),
    };

    const resolveVisibilityRecipientUserIds =
      deps.resolveVisibilityRecipientUserIds ??
      (await import("../lib/message-visibility.js")).resolveVisibilityRecipientUserIds;
    const scopedRecipients = await resolveVisibilityRecipientUserIds(
      this.env,
      roomId,
      visibility,
      visibleTo,
      userId,
    );
    this.broadcast(
      payload,
      scopedRecipients ? { recipientUserIds: scopedRecipients } : {},
    );

    this.syncYjsMessage({
      id: messageId,
      roomId,
      userId,
      senderId: userId,
      content: validatedContent,
      createdAt,
      parentId,
      clientMessageId,
    });

    if (validatedContent) {
      void maybeSyncMatrixOutboundForMessage(this.env, {
        projectId,
        roomId,
        messageId,
        content: validatedContent,
      }).catch((err) =>
        logError("matrix.outbound_hook_failed", err, { projectId, roomId }),
      );
    }
  }

  async alarm() {
    await this.ensureStorageHydrated();
    if (this.sealed) return;
    recordAlarmCost(this.costLedger);
    const step = await runDoAlarmStep(this.state, async () => {
      await takeDueDoAlarmJobs(this.state.storage, Date.now(), alarmBudgetPerHour(this.env));
      await this.flushMessageWalAndFanout();
      await this.expireDueMessagesInRoom();
      const projectId = this.projectId;
      const roomId = this.roomId || this.state.id.toString();
      if (projectId && roomId) {
        const { processDueScheduledMessages } = await import(
          "../lib/scheduled-messages.js"
        );
        await processDueScheduledMessages(this.env, {
          projectId,
          roomId,
          broadcast: (payload) => this.broadcast(payload),
        });
      }
      this.pruneEphemeralState();
      if (this.wsRateLimitStore.size > 0 || this.moderationCache.size > 0) {
        await this.scheduleEphemeralCleanup(60_000);
      }
      await this.scheduleMessageExpiryAlarm();
      await this.processDueAgentSchedules();
      if (projectId && roomId) {
        try {
          const { getOpsStore } = await import("../routes/ops-http.js");
          const { processOpsRunAlarms } = await import("../lib/ops-engine.js");
          await processOpsRunAlarms(this.env, getOpsStore(this.env), { projectId, roomId });
        } catch {
          /* ops optional */
        }
      }
    }, { reason: "alarm" });
    if (!step.ok && step.retry && this.state?.storage?.setAlarm) {
      const delay = backoffMsForFailure(step, 0);
      await scheduleDoAlarmJob(
        this.state.storage,
        "alarm-retry",
        Date.now() + delay,
        "alarm-retry",
      );
    }
    // F1: persist the cost snapshot while we are awake anyway (alarm fires are
    // the natural checkpoint between hibernation windows).
    await this.persistCostLedger();
    if (this.state?.storage) {
      await captureRoomPitrSnapshot(this.state.storage, { label: "alarm-checkpoint" });
    }
  }

  async armAgentScheduleAlarm() {
    if (!this.state?.storage) return;
    const dueAt = await withAgentScheduleRows(this.state.storage, (rows) => ({
      rows,
      dueAt: earliestAgentScheduleDueAt(rows),
    }));
    const when = dueAt?.dueAt;
    if (when == null) {
      await cancelDoAlarmJob(this.state.storage, AGENT_SCHEDULE_ALARM_JOB);
      return;
    }
    await scheduleDoAlarmJob(this.state.storage, AGENT_SCHEDULE_ALARM_JOB, when, AGENT_SCHEDULE_ALARM_JOB);
  }

  async processDueAgentSchedules() {
    if (!this.state?.storage) return;
    const claimed = [];
    await withAgentScheduleRows(this.state.storage, (rows) => {
      claimed.push(...claimDueAgentSchedules(rows, Date.now()));
      return { rows };
    });
    for (const schedule of claimed) {
      let fire;
      try {
        fire = await fireAgentSchedule(this.env, schedule);
      } catch (err) {
        const classified = classifyDoFailure(err);
        fire = {
          ok: false,
          error: classified.message,
          retry: classified.retry,
          delayMs: backoffMsForFailure(classified, schedule.failCount),
        };
      }
      if (fire && fire.ok === false && fire.retry == null && fire.error) {
        const classified = classifyDoFailure(new Error(String(fire.error)));
        fire.retry = classified.retry;
        fire.delayMs = backoffMsForFailure(classified, schedule.failCount);
      }
      await withAgentScheduleRows(this.state.storage, (rows) => {
        const row = rows.find((r) => r.id === schedule.id);
        if (row) {
          completeAgentScheduleFire(row, {
            ok: Boolean(fire?.ok),
            runId: fire?.runId || null,
            error: fire?.error || null,
            retry: fire?.retry !== false,
            delayMs: fire?.delayMs,
          });
        }
        return { rows };
      });
    }
    if (claimed.length) await this.armAgentScheduleAlarm();
  }

  /** Persist the F1 cost ledger so counters survive eviction. */
  async persistCostLedger() {
    if (!this.state?.storage) return;
    try {
      await this.state.storage.put(this.costLedgerKey, { ...this.costLedger });
    } catch (err) {
      logError("do.cost_ledger_persist_failed", err, {});
    }
  }

  /**
   * Confidential send gate for this room: encryption mode plus latest
   * published epoch and the min epoch floor raised on member removal
   * (migration 0271), cached together in DO memory under the same TTL and
   * reloaded from D1 when absent or stale. Shape+epoch only, never decrypt.
   */
  async confidentialGate(roomId) {
    const now = Date.now();
    const cached = this.confidentialGateCache;
    if (cached && cached.roomId === roomId && now - cached.fetchedAt < CONFIDENTIAL_GATE_TTL_MS) {
      return cached;
    }
    const { found, mode } = await getRoomEncryptionMode(this.env, this.projectId, roomId);
    const confidential = found && mode === "confidential";
    let latestEpoch = null;
    let minEpoch = 0;
    if (confidential) {
      [latestEpoch, minEpoch] = await Promise.all([
        getLatestConfidentialEpoch(this.env, this.projectId, roomId).catch(() => null),
        getConfidentialMinEpoch(this.env, this.projectId, roomId),
      ]);
    }
    const gate = { roomId, confidential, latestEpoch, minEpoch, fetchedAt: now };
    this.confidentialGateCache = gate;
    return gate;
  }

  async checkModeration(roomId, userId) {
    const cacheKey = `${roomId}:${userId}`;
    const cached = this.moderationCache.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expires > now) {
      return cached.state;
    }

    const row = await this.env.DB.prepare(
      "SELECT action, expires_at FROM moderation_events WHERE room_id = ? AND user_id = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 1"
    )
      .bind(roomId, userId, new Date().toISOString())
      .first();

    // Project blocklists fold into the same typed ban state: a listed user
    // cannot send (WS message and stream paths both read this state).
    const blocklisted =
      row?.action !== "ban" && this.projectId
        ? await isUserProjectBlocklisted(this.env, this.projectId, userId).catch(() => false)
        : false;
    const state = {
      muted: row?.action === "mute",
      banned: row?.action === "ban" || blocklisted,
    };
    this.moderationCache.set(cacheKey, {
      state,
      expires: Date.now() + 10_000, // cache 10s
    });
    void this.scheduleEphemeralCleanup();
    void this.persistEphemeralToStorage();
    return state;
  }

  async maybeRunSpeculativeWarmup(userId, partialText, isTyping) {
    const {
      isSpeculativeWarmupEnabled,
      countWords,
      normalizeWarmupText,
      runSpeculativeRetrieval,
      buildWarmupCacheEntry,
      recordWarmupTelemetry,
      WARMUP_THROTTLE_MS,
      WARMUP_MIN_WORDS,
    } = await import("../lib/speculative-warmup.js");

    if (!isSpeculativeWarmupEnabled(this.env) || !this.projectId || !userId) return;

    // R6 presence-aware AI cost control: a user whose sockets are all
    // backgrounded cannot see the response, so pre-computing context for them
    // is pure token spend. Skip and discard any stale cache.
    if (this.isUserBackgrounded(userId)) {
      const stale = this.speculativeWarmupCache.get(userId);
      if (stale) stale.discarded = true;
      return;
    }

    const roomId = this.roomId || this.state.id.toString();

    if (!isTyping) {
      const cached = this.speculativeWarmupCache.get(userId);
      if (cached) cached.discarded = true;
      await recordWarmupTelemetry(this.env, {
        projectId: this.projectId,
        roomId,
        userId,
        outcome: "discarded",
      });
      return;
    }

    const text = normalizeWarmupText(partialText);
    if (countWords(text) < WARMUP_MIN_WORDS) return;

    const now = Date.now();
    const lastRun = this.speculativeWarmupThrottle.get(userId) ?? 0;
    if (now - lastRun < WARMUP_THROTTLE_MS) return;
    this.speculativeWarmupThrottle.set(userId, now);

    const result = await runSpeculativeRetrieval(this.env, {
      projectId: this.projectId,
      roomId,
      partialText: text,
    });
    if (!result.ok || !Array.isArray(result.results)) return;

    this.speculativeWarmupCache.set(
      userId,
      buildWarmupCacheEntry(text, result.results, now),
    );

    await recordWarmupTelemetry(this.env, {
      projectId: this.projectId,
      roomId,
      userId,
      outcome: "warmed",
      contextCount: result.results.length,
      partialLen: text.length,
    });
  }

  async consumeSpeculativeWarmup(userId, submittedText) {
    const { consumeWarmupCacheEntry, recordWarmupTelemetry } = await import("../lib/speculative-warmup.js");
    const roomId = this.roomId || this.state.id.toString();
    const cached = this.speculativeWarmupCache.get(userId);
    this.speculativeWarmupCache.delete(userId);

    const consumed = consumeWarmupCacheEntry(cached, submittedText);
    if (this.projectId) {
      await recordWarmupTelemetry(this.env, {
        projectId: this.projectId,
        roomId,
        userId,
        outcome: consumed.outcome,
        contextCount: consumed.results?.length ?? 0,
        partialLen: consumed.partialText?.length ?? 0,
      });
    }
    return consumed;
  }

  async fetch(request) {
    await this.ensureStorageHydrated();
    recordDoRequest(this.costLedger);

    // F1: live marginal cost for this room. Auth is enforced by the caller
    // (admin route); the DO itself sits on the private binding.
    const requestUrl = new URL(request.url);
    if (requestUrl.pathname === "/sealed") {
      if (request.method === "POST") {
        if (this.sealed) {
          await unsealDoObject(this.state.storage);
          this.sealed = null;
        }
        return Response.json({ ok: true, sealed: null });
      }
      return Response.json({ ok: true, sealed: this.sealed || null });
    }
    if (requestUrl.pathname === "/flush-message-wal" && request.method === "POST") {
      const flushed = await this.flushMessageWalAndFanout();
      return Response.json({ ok: true, flushed: flushed.length });
    }
    if (requestUrl.pathname === "/extensions" || requestUrl.pathname.startsWith("/extensions/")) {
      const { snapshotRoomExtensions, putRoomExtension } = await import("../lib/room-extensions.js");
      const storage = this.state?.storage;
      if (!storage) {
        return Response.json({ ok: false, error: "storage_unavailable" }, { status: 503 });
      }
      if (requestUrl.pathname === "/extensions" && request.method === "GET") {
        const ext = await snapshotRoomExtensions(storage);
        return Response.json({ ok: true, ext });
      }
      const extId = decodeURIComponent(requestUrl.pathname.split("/").pop() || "");
      if (request.method === "GET") {
        const ext = await snapshotRoomExtensions(storage);
        return Response.json({ ok: true, id: extId, record: ext[extId] ?? null, ext });
      }
      if (request.method === "PUT" || request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const declared = Array.isArray(body.declared) ? body.declared : undefined;
        const result = await putRoomExtension(storage, extId, body, declared);
        if (!result.ok) {
          return Response.json({ ok: false, error: result.error }, { status: result.status || 400 });
        }
        this.broadcast({ type: "extension_snapshot", ext: result.ext, id: extId });
        return Response.json(result);
      }
      return Response.json({ error: "method_not_allowed" }, { status: 405 });
    }

    if (new URL(request.url).pathname === "/cost") {
      await this.persistCostLedger();
      return Response.json({
        ok: true,
        roomId: this.roomId || this.state.id.toString(),
        projectId: this.projectId,
        ...costView(this.costLedger),
      });
    }

    // F5: read-only SQL over this room's own SQLite. The REST route enforces
    // JWT + room membership; here we only trust validateReadOnlySql as the
    // last line of defence before touching live state.
    if (new URL(request.url).pathname === "/sql" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const { validateReadOnlySql, executeReadOnlySql } = await import("../lib/room-sql.js");
      const verdict = validateReadOnlySql(body.sql);
      if (!verdict.ok) {
        return Response.json({ ok: false, reason: verdict.reason }, { status: 400 });
      }
      const sqlite = this.state?.storage?.sql ?? null;
      const maxRows = Math.min(Math.max(Number(body.maxRows) || 200, 1), 1000);
      const result = executeReadOnlySql(sqlite, verdict.sql, maxRows);
      return Response.json(result, { status: result.ok ? 200 : 400 });
    }

    if (new URL(request.url).pathname === "/pitr") {
      const storage = this.state?.storage;
      if (!storage) {
        return Response.json({ ok: false, reason: "storage_unavailable" }, { status: 503 });
      }
      if (request.method === "GET") {
        return Response.json(await listRoomPitr(storage));
      }
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const action = String(body.action || "").trim();
        if (action === "snapshot") {
          const captured = await captureRoomPitrSnapshot(storage, {
            label: body.label || "manual",
            actorUserId: body.actorUserId || null,
            force: true,
          });
          return Response.json(captured, { status: captured.ok ? 200 : 400 });
        }
        if (action === "restore") {
          const bookmark =
            typeof body.bookmark === "string"
              ? body.bookmark
              : typeof body.snapshotId === "string"
                ? ((await listRoomPitr(storage)).snapshots.find((s) => s.id === body.snapshotId) || {})
                    .bookmark
                : "";
          const restored = await restoreRoomPitr(storage, bookmark);
          return Response.json(restored, { status: restored.ok ? 200 : 400 });
        }
        return Response.json({ ok: false, reason: "action_required" }, { status: 400 });
      }
    }

    if (request.headers.get("Upgrade") === "websocket") {
      const [client, server] = Object.values(new WebSocketPair());
      if (this.sealed) {
        try {
          server.close(1011, "room_sealed");
        } catch {
          /* ignore */
        }
        return new Response(null, { status: 101, webSocket: client });
      }
      try {
        await this.handleWebSocket(server, request);
      } catch (err) {
        logError("do.ws_handle_failed", err, {
          roomId: this.getRoomIdFromRequest(request) || this.roomId,
        });
        try {
          server.close(1011, "websocket_setup_failed");
        } catch {
          /* ignore */
        }
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (new URL(request.url).pathname === "/sse" && request.method === "GET") {
      const auth = await verifyJwtAndGetContext(request, this.env).catch(() => null);
      if (!auth) {
        return new Response("Unauthorized", { status: 401 });
      }
      const roomId = this.roomId || this.state.id.toString();
      const isMember = await canAccessRoom(this.env, auth, roomId);
      if (!isMember) {
        return new Response("Forbidden", { status: 403 });
      }
      // Bind only after the caller is authorized; a failed rebind is refused.
      const bound = await this.persistRoomContext(auth.projectId, roomId);
      if (!bound) {
        return new Response("Forbidden", { status: 403 });
      }

      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const encoder = new TextEncoder();
      this.sseClients.add(writer);

      const heartbeat = setInterval(() => {
        try {
          writer.write(encoder.encode(": heartbeat\n\n"));
        } catch {
          clearInterval(heartbeat);
          this.sseClients.delete(writer);
        }
      }, 30_000);

      const cleanup = () => {
        clearInterval(heartbeat);
        this.sseClients.delete(writer);
        try { writer.close(); } catch {}
      };

      const projectId = this.projectId;
      this.env.DB.prepare(
        "SELECT id, room_id, user_id, content, created_at, parent_id, edited_at, deleted_at, mentions, og_title, og_description, og_image, og_url, client_message_id, also_to_channel, kind, audio_url, duration_ms, transcription, transcription_status FROM messages WHERE project_id = ? AND room_id = ? ORDER BY created_at DESC LIMIT 50"
      ).bind(projectId, roomId).all().then(async (result) => {
        const rows = result.results || [];
        const mappedRaw = await attachAttachmentsToMessages(this.env, projectId, roomId, rows);
        const mapped = await attachPollsToMessages(this.env, projectId, mappedRaw, auth.userId);
        const historyPayload = JSON.stringify({ type: "history", messages: mapped.reverse() });
        await writer.write(encoder.encode(`data: ${historyPayload}\n\n`));
        // Late-joiner room state (same document as the WS subscription snapshot)
        // so an AG-UI client starts from the current shared state, not a blank.
        if (this.derivedState && Object.keys(this.derivedState).length > 0) {
          const derivedPayload = JSON.stringify({
            type: "derived",
            roomId,
            state: this.derivedState,
            seq: this.derivedSeq ?? 0,
          });
          await writer.write(encoder.encode(`data: ${derivedPayload}\n\n`));
        }
      }).catch(() => {});

      request.signal.addEventListener("abort", cleanup, { once: true });

      return new Response(readable, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive",
          "X-Accel-Buffering": "no",
        },
      });
    }

    // Authorized write of the shared derived state (AG-UI state writes).
    // A JSON Merge Patch (RFC 7386) is merged into the current document, so a
    // client can update its own keys without clobbering other participants.
    // Same 16 KiB cap and 30/min per-user limit as the WebSocket derived_set.
    if (new URL(request.url).pathname === "/derived" && request.method === "POST") {
      const auth = await verifyJwtAndGetContext(request, this.env).catch(() => null);
      if (!auth) {
        return new Response("Unauthorized", { status: 401 });
      }
      const roomId = this.roomId || this.state.id.toString();
      const isMember = await canAccessRoom(this.env, auth, roomId);
      if (!isMember) {
        return new Response("Forbidden", { status: 403 });
      }
      const bound = await this.persistRoomContext(auth.projectId, roomId);
      if (!bound) {
        return new Response("Forbidden", { status: 403 });
      }
      const body = await request.json().catch(() => ({}));
      const patch = body?.patch;
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        return Response.json({ ok: false, error: "invalid_state" }, { status: 400 });
      }
      const derivedRate = this.consumeWsRateLimit(
        `derived:${this.projectId}:${roomId}:${auth.userId}`,
        DERIVED_SET_MAX_PER_MINUTE,
        60_000,
      );
      if (!derivedRate.allowed) {
        return Response.json(
          {
            ok: false,
            error: "rate_limit_exceeded",
            retryAfterSeconds: derivedRate.retryAfterSeconds,
          },
          { status: 429 },
        );
      }
      const sanitized = sanitizeDerivedState(mergeJsonPatch(this.derivedState ?? {}, patch));
      if (!sanitized.ok) {
        return Response.json({ ok: false, error: sanitized.error }, { status: 400 });
      }
      this.derivedState = sanitized.state;
      this.derivedSeq = (this.derivedSeq || 0) + 1;
      this.broadcast({
        type: "derived",
        roomId,
        userId: auth.userId,
        state: this.derivedState,
        seq: this.derivedSeq,
      });
      void this.persistRoomStateToStorage().catch(() => {});
      return Response.json({ ok: true, state: this.derivedState, seq: this.derivedSeq });
    }

    if (new URL(request.url).pathname === "/stream" && request.method === "POST") {
      if (!isInternalDoRequest(request, this.env)) {
        return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      }
      if (this.sealed) {
        return Response.json({ ok: false, error: "room_sealed" }, { status: 503 });
      }
      const body = await request.json();
      const roomId = this.roomId || this.state.id.toString();
      const result = await this.processStreamOp({
        projectId: body.projectId,
        roomId,
        userId: body.userId,
        op: body.op,
        content: body.content,
        messageId: body.messageId,
        parentId: body.parentId ?? null,
        requestId: body.requestId ?? body.clientMessageId,
        runId: body.runId ?? null,
      });
      return new Response(JSON.stringify(result), {
        status: result.ok ? 200 : 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/messages/crdt-snapshot" &&
      request.method === "GET"
    ) {
      const roomId = this.roomId || this.state.id.toString();
      const payload = await getMessageCrdtSnapshotPayload(
        this.yjsSync,
        roomId,
        this.state.storage,
        { db: this.env.DB, projectId: this.projectId },
      );
      return new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/game-checkpoints/sync" &&
      request.method === "POST"
    ) {
      const roomId = this.roomId || this.state.id.toString();
      const body = await request.json().catch(() => ({}));
      if (body.checkpoint) {
        await syncCheckpointToYjsRoomDoc(
          this.yjsSync,
          roomId,
          this.state.storage,
          body.checkpoint,
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/game-checkpoints/crdt-snapshot" &&
      request.method === "GET"
    ) {
      const roomId = this.roomId || this.state.id.toString();
      const payload = await getGameCheckpointCrdtSnapshotPayload(
        this.yjsSync,
        roomId,
        this.state.storage,
      );
      return new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/mcp-apps/sync" &&
      request.method === "POST"
    ) {
      const roomId = this.roomId || this.state.id.toString();
      const body = await request.json().catch(() => ({}));
      if (body.record) {
        await syncMcpAppStateToYjsRoomDoc(
          this.yjsSync,
          roomId,
          this.state.storage,
          body.record,
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/yjs/agent-suggestions/sync" &&
      request.method === "POST"
    ) {
      const roomId = this.roomId || this.state.id.toString();
      const body = await request.json().catch(() => ({}));
      if (body.record) {
        await syncAgentSuggestionToYjsRoomDoc(
          this.yjsSync,
          roomId,
          this.state.storage,
          body.record,
          (frame) => this.broadcastBinary(frame),
          { applyStorage: body.applyStorage === true },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/yjs/agent-suggestions/crdt-snapshot" &&
      request.method === "GET"
    ) {
      const roomId = this.roomId || this.state.id.toString();
      const suggestionId = new URL(request.url).searchParams.get("suggestionId");
      const payload = await getAgentSuggestionsCrdtSnapshotPayload(
        this.yjsSync,
        roomId,
        this.state.storage,
        suggestionId,
      );
      return new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/mcp-apps/crdt-snapshot" &&
      request.method === "GET"
    ) {
      const roomId = this.roomId || this.state.id.toString();
      const appId = new URL(request.url).searchParams.get("appId");
      const payload = await getMcpAppStateCrdtSnapshotPayload(
        this.yjsSync,
        roomId,
        this.state.storage,
        appId,
      );
      return new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (new URL(request.url).pathname === "/stage-snapshot" && request.method === "GET") {
      return new Response(JSON.stringify({ ok: true, stage: this.getStageSnapshot() }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (new URL(request.url).pathname === "/stage-command" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (body.op === "leave") {
        this.removeUserFromStage(body.userId);
        return new Response(JSON.stringify({ ok: true, stage: this.getStageSnapshot() }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      const result = applyStageCommand(this.stageByUserId, this.maxStageSpeakers, body);
      if (!result.ok) {
        return new Response(JSON.stringify(result), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (result.changed) this.broadcastStageState();
      return new Response(JSON.stringify({ ok: true, stage: this.getStageSnapshot() }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/stage-sync" &&
      request.method === "POST"
    ) {
      const body = await request.json().catch(() => ({}));
      if (typeof body.maxSpeakers === "number" && body.maxSpeakers > 0) {
        this.maxStageSpeakers = Math.min(20, Math.floor(body.maxSpeakers));
      }
      if (body.enabled === false) {
        this.stageByUserId.clear();
        this.activeSpeakerUserId = null;
        this.broadcastStageState();
      }
      return new Response(JSON.stringify({ ok: true, stage: this.getStageSnapshot() }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/live-stats" &&
      request.method === "GET"
    ) {
      // Audit F-48: presence/user snapshots are internal-only — same service
      // credential as /announce and /stream.
      if (!isInternalDoRequest(request, this.env)) {
        return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      }
      const snapshot = this.getPresenceSnapshot();
      const presenceMembers = this.occupancyPresenceUserIds().length;
      return new Response(
        JSON.stringify({
          occupied: this.clients.size > 0,
          online: snapshot.online,
          subscriptionCount: snapshot.subscriptionCount,
          userCount: presenceMembers,
          watching: occupancyWatching(snapshot.subscriptionCount, presenceMembers),
          users: snapshot.users,
          members: snapshot.members,
          socketIds: [...this.socketIds.values()],
          cursors: [...(this.lastCursors?.values() ?? [])],
          cursorHistory: [...(this.cursorHistory ?? [])],
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    }

    if (
      new URL(request.url).pathname === "/schedule-expiry" &&
      request.method === "POST"
    ) {
      await this.scheduleMessageExpiryAlarm();
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (new URL(request.url).pathname === "/agent-schedules") {
      const storage = this.state?.storage;
      if (!storage) {
        return Response.json({ ok: false, reason: "storage_unavailable" }, { status: 503 });
      }
      if (request.method === "GET") {
        const scheduleId = new URL(request.url).searchParams.get("scheduleId");
        if (scheduleId) {
          const found = await withAgentScheduleRows(storage, (rows) => getAgentSchedule(rows, scheduleId));
          if (!found.ok) {
            return Response.json({ ok: false, reason: found.reason }, { status: 404 });
          }
          return Response.json({ ok: true, schedule: serializeSchedule(found.schedule) });
        }
        const listed = await withAgentScheduleRows(storage, (rows) => ({
          rows,
          schedules: rows
            .filter((r) => r.status !== "cancelled")
            .map(serializeSchedule),
        }));
        return Response.json({ ok: true, schedules: listed.schedules || [] });
      }
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const projectId = this.projectId || body.projectId;
        const roomId = this.roomId || this.state.id.toString();
        if (projectId && roomId) {
          const bound = await this.persistRoomContext(projectId, roomId);
          if (!bound) {
            return Response.json(
              { ok: false, error: "project_mismatch" },
              { status: 409 },
            );
          }
        }
        const result = await withAgentScheduleRows(storage, (rows) =>
          upsertAgentSchedule(rows, {
            ...body,
            projectId,
            roomId,
          }),
        );
        if (!result.ok) {
          return Response.json({ ok: false, reason: result.reason }, { status: 400 });
        }
        await this.armAgentScheduleAlarm();
        return Response.json({
          ok: true,
          created: result.created,
          schedule: serializeSchedule(result.schedule),
        });
      }
      if (request.method === "DELETE") {
        const body = await request.json().catch(() => ({}));
        const scheduleId = String(body.scheduleId || body.id || "").trim();
        if (!scheduleId) {
          return Response.json({ ok: false, reason: "schedule_id_required" }, { status: 400 });
        }
        const result = await withAgentScheduleRows(storage, (rows) => cancelAgentSchedule(rows, scheduleId));
        if (!result.ok) {
          return Response.json({ ok: false, reason: result.reason }, { status: 404 });
        }
        await this.armAgentScheduleAlarm();
        return Response.json({ ok: true, schedule: serializeSchedule(result.schedule) });
      }
    }

    if (new URL(request.url).pathname === "/terminate-socket" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const socketId =
        typeof body.socketId === "string"
          ? body.socketId
          : typeof body.socket_id === "string"
            ? body.socket_id
            : "";
      if (!socketId) {
        return new Response(JSON.stringify({ error: "socketId_required" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      const code = Number(body.code) || 4001;
      const reason =
        typeof body.reason === "string" && body.reason
          ? body.reason.slice(0, 120)
          : "terminated";
      const closed = this.terminateSocketConnection(socketId, code, reason);
      return new Response(JSON.stringify({ ok: true, closed, socketId }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (new URL(request.url).pathname === "/terminate-user" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const userId = typeof body.userId === "string" ? body.userId : "";
      if (!userId) {
        return new Response(JSON.stringify({ error: "userId_required" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      const code = Number(body.code) || 4001;
      const reason =
        typeof body.reason === "string" && body.reason
          ? body.reason.slice(0, 120)
          : "terminated";
      const closed = this.terminateUserConnections(userId, code, reason);
      return new Response(JSON.stringify({ ok: true, closed }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (
      new URL(request.url).pathname === "/speculative-warmup/consume" &&
      request.method === "POST"
    ) {
      const body = await request.json().catch(() => ({}));
      if (!body.userId || !body.submittedText) {
        return new Response(JSON.stringify({ error: "userId and submittedText required" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
      const result = await this.consumeSpeculativeWarmup(body.userId, body.submittedText);
      return new Response(JSON.stringify(result), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (new URL(request.url).pathname === "/rpc" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const parsed = parseRpcRequest(body, ROOM_RPC_METHODS);
      if (!parsed.ok) {
        return Response.json(parsed, { status: 400 });
      }
      if (parsed.method === "ping") {
        return Response.json({
          ok: true,
          method: "ping",
          roomId: this.roomId || this.state.id.toString(),
          projectId: this.projectId,
        });
      }
      if (parsed.method === "presence") {
        return Response.json({ ok: true, ...this.getPresenceSnapshot() });
      }
      if (parsed.method === "announce") {
        return this.fetch(
          new Request("https://internal/announce", {
            method: "POST",
            headers: internalDoHeaders(this.env, { "content-type": "application/json" }),
            body: JSON.stringify(parsed.params),
          }),
        );
      }
      if (parsed.method === "copilot_nudge") {
        const agentId = String(parsed.params.agentId || "").trim();
        const userId = String(parsed.params.userId || "").trim();
        const content = String(parsed.params.content || "").trim();
        if (!agentId || !userId || !content) {
          return Response.json({ ok: false, reason: "nudge_fields_required" }, { status: 400 });
        }
        const payload = await callAgentDo(
          this.env,
          {
            projectId: this.projectId || parsed.params.projectId,
            agentId,
            userId,
          },
          "turn",
          {
            content,
            projectId: this.projectId || parsed.params.projectId,
            agentId,
            userId,
            roomId: this.roomId || this.state.id.toString(),
            traceId: parsed.params.traceId,
          },
        );
        return Response.json(payload);
      }
      return Response.json({ ok: false, reason: "unknown_method" }, { status: 400 });
    }

    if (new URL(request.url).pathname === "/announce" && request.method === "POST") {
      if (!isInternalDoRequest(request, this.env)) {
        return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      }
      if (this.sealed) {
        return Response.json({ ok: true, skipped: "room_sealed" });
      }
      const body = await request.json();
      const roomIdStr = this.state.id.toString();
      const broadcastOpts = {};
      if (typeof body.excludeSocketId === "string" && body.excludeSocketId) {
        broadcastOpts.excludeSocketId = body.excludeSocketId;
      } else if (typeof body.socket_id === "string" && body.socket_id) {
        broadcastOpts.excludeSocketId = body.socket_id;
      }
      if (Array.isArray(body.recipientUserIds) && body.recipientUserIds.length) {
        broadcastOpts.recipientUserIds = new Set(
          body.recipientUserIds.filter((id) => typeof id === "string" && id),
        );
      }
      if (body.type === "user_event") {
        this.broadcast(
          {
            type: "user_event",
            roomId: body.roomId || roomIdStr,
            userId: body.userId,
            name: body.name,
            data: body.data ?? {},
            at: body.at || new Date().toISOString(),
          },
          broadcastOpts,
        );
      } else if (body.type === "copilot_turn") {
        this.broadcast(
          {
            type: "copilot_turn",
            roomId: body.roomId || roomIdStr,
            agentId: body.agentId,
            userId: body.userId,
            runId: body.runId || null,
            content: body.content || null,
            status: body.status || null,
            at: body.at || new Date().toISOString(),
          },
          broadcastOpts,
        );
      } else if (body.type === "agentTyping") {
        this.broadcast(
          {
            type: "agentTyping",
            agentId: body.agentId || body.userId,
            isTyping: !!body.isTyping,
          },
          broadcastOpts,
        );
      } else if (body.type === "cursor") {
        // Server-originated cursor (agent runtime / integrator backend). Defaults to the
        // "agent" layer; ephemeral by design — never stored in lastCursors.
        const cursorX = Number(body.x);
        const cursorY = Number(body.y);
        if (!Number.isFinite(cursorX) || !Number.isFinite(cursorY)) {
          return Response.json({ ok: false, error: "cursor_invalid_position" }, { status: 400 });
        }
        const presenceKey =
          typeof body.presenceKey === "string" && body.presenceKey.trim()
            ? body.presenceKey.trim().slice(0, 64)
            : "agent";
        this.broadcast(
          {
            type: "cursor",
            roomId: body.roomId || roomIdStr,
            userId: body.agentId || body.userId || "agent",
            presenceKey,
            x: cursorX,
            y: cursorY,
            pointer: body.pointer === "touch" ? "touch" : "mouse",
            ...(typeof body.color === "string" ? { color: body.color.slice(0, 32) } : {}),
            ...(typeof body.label === "string" ? { label: body.label.slice(0, 64) } : {}),
            ts: Date.now(),
          },
          broadcastOpts,
        );
      } else if (body.type === "extension_snapshot") {
        this.broadcast(
          {
            type: "extension_snapshot",
            roomId: body.roomId || roomIdStr,
            ext: body.ext ?? {},
            id: body.id ?? null,
          },
          broadcastOpts,
        );
      } else if (body.type === "server_event") {
        this.broadcast(
          {
            type: "server_event",
            roomId: body.roomId || roomIdStr,
            name: body.name,
            data: body.data ?? {},
            userId: body.userId || "system",
          },
          broadcastOpts,
        );
      } else if (body.type === "capability_event") {
        this.broadcast(
          {
            type: "capability_event",
            roomId: body.roomId || roomIdStr,
            event: body.event ?? {},
          },
          broadcastOpts,
        );
      } else if (body.type === "edit") {
        this.broadcast({
          type: "edit",
          id: body.id,
          roomId: body.roomId || roomIdStr,
          userId: body.userId,
          content: body.content,
          editedAt: body.editedAt,
        }, broadcastOpts);
        this.syncYjsMessage(
          {
            id: body.id,
            roomId: body.roomId || roomIdStr,
            userId: body.userId,
            content: body.content,
            createdAt: body.editedAt || new Date().toISOString(),
            editedAt: body.editedAt,
          },
          "edit",
        );
      } else if (body.type === "delete") {
        this.broadcast(
          {
            type: "delete",
            id: body.id,
            roomId: body.roomId || roomIdStr,
            userId: body.userId,
            deletedAt: body.deletedAt,
            ...(body.hard !== undefined ? { hard: !!body.hard } : {}),
          },
          broadcastOpts,
        );
        await this.syncYjsMessage(
          {
            id: body.id,
            roomId: body.roomId || roomIdStr,
            userId: body.userId,
            content: "[deleted]",
            createdAt: body.deletedAt || new Date().toISOString(),
            deletedAt: body.deletedAt,
          },
          "delete",
        );
      } else if (body.type === "reaction") {
        this.broadcast(
          {
            type: "reaction",
            roomId: body.roomId || roomIdStr,
            userId: body.userId,
            messageId: body.messageId,
            emoji: body.emoji,
            op: body.op,
          },
          broadcastOpts,
        );
      } else if (
        body.type === "tool_call" ||
        body.type === "tool_result" ||
        body.type === "tool_error"
      ) {
        this.broadcast(
          {
            type: body.type,
            roomId: body.roomId || roomIdStr,
            runId: body.runId,
            agentId: body.agentId,
            toolCallId: body.toolCallId,
            name: body.name,
            arguments: body.arguments,
            result: body.result,
            error: body.error,
            parentRunId: body.parentRunId ?? null,
            parentToolCallId: body.parentToolCallId ?? null,
            nestDepth: Number(body.nestDepth) || 0,
          },
          broadcastOpts,
        );
      } else if (body.type === "delivery_updated") {
        this.broadcast(
          {
            type: "delivery_updated",
            roomId: body.roomId || roomIdStr,
            messageId: body.messageId,
            userId: body.userId,
            status: body.status,
          },
          broadcastOpts,
        );
      } else if (body.type === "poll_updated") {
        this.broadcast(
          {
            type: "poll_updated",
            roomId: body.roomId || roomIdStr,
            messageId: body.messageId,
            poll: body.poll,
            userId: body.userId,
          },
          broadcastOpts,
        );
      } else if (body.type === "decision_updated") {
        this.broadcast(
          {
            type: "decision_updated",
            roomId: body.roomId || roomIdStr,
            messageId: body.messageId,
            decision: body.decision,
            userId: body.userId,
          },
          broadcastOpts,
        );
      } else if (body.type === "message_pinned") {
        this.broadcast(
          {
            type: "message_pinned",
            roomId: body.roomId || roomIdStr,
            messageId: body.messageId ?? null,
            pinnedBy: body.pinnedBy,
            pinnedAt: body.pinnedAt ?? null,
          },
          broadcastOpts,
        );
      } else if (body.type === "message_updated") {
        this.broadcast(
          {
            type: "message_updated",
            roomId: body.roomId || roomIdStr,
            id: body.id,
            kind: body.kind,
            transcription: body.transcription ?? null,
            transcriptionStatus: body.transcriptionStatus ?? null,
            transcriptionModel: body.transcriptionModel,
          },
          broadcastOpts,
        );
      } else if (body.type === "approval_requested") {
        // Additive typed frame: existing WS clients ignore unknown types; the
        // AG-UI mapper turns it into a CUSTOM event before the interrupt.
        this.broadcast(
          {
            type: "approval_requested",
            roomId: body.roomId || roomIdStr,
            runId: body.runId,
            agentId: body.agentId,
            approvalRequestId: body.approvalRequestId,
            toolCallId: body.toolCallId,
            toolName: body.toolName,
            arguments: body.arguments,
            currentApproverId: body.currentApproverId ?? null,
            approvalChainSnapshot: body.approvalChainSnapshot ?? null,
          },
          broadcastOpts,
        );
      } else if (body.type === "a2ui_surface") {
        // Additive typed frame: the AG-UI mapper projects it as CUSTOM a2ui.
        this.broadcast(
          {
            type: "a2ui_surface",
            roomId: body.roomId || roomIdStr,
            userId: body.userId ?? null,
            catalogVersion: body.catalogVersion ?? null,
            components: Array.isArray(body.components) ? body.components : [],
            actions: Array.isArray(body.actions) ? body.actions : [],
          },
          broadcastOpts,
        );
      } else if (body.type === "agent_plan") {
        // Additive typed frame: AG-UI clients see the agent plan as ACTIVITY.
        this.broadcast(
          {
            type: "agent_plan",
            roomId: body.roomId || roomIdStr,
            runId: body.runId ?? null,
            agentId: body.agentId ?? null,
            plan: body.plan ?? {},
            progress: body.progress ?? null,
          },
          broadcastOpts,
        );
      } else if (body.type === "agentRun" && body.run) {
        // Stamp explicit agent identity from the frame/run when a poster
        // supplied it there, so clients never need runId correlation.
        const framedRun = { ...body.run };
        const framedAgentId = framedRun.agentId || framedRun.agent_id || body.agentId;
        if (framedAgentId && !framedRun.agentId) framedRun.agentId = framedAgentId;
        if (!framedRun.agentHandle && body.agentHandle) {
          framedRun.agentHandle = body.agentHandle;
        }
        this.broadcast(
          {
            type: "agentRun",
            roomId: body.roomId || roomIdStr,
            ...(framedAgentId ? { agentId: framedAgentId } : {}),
            run: framedRun,
          },
          broadcastOpts,
        );
      } else if (body.type === "mcp_app_state") {
        this.broadcast(
          {
            type: "mcp_app_state",
            roomId: body.roomId || roomIdStr,
            appId: body.appId,
            state: body.state ?? {},
            version: body.version ?? 0,
            updatedAt: body.updatedAt || new Date().toISOString(),
            updatedBy: body.updatedBy || null,
          },
          broadcastOpts,
        );
      } else if (body.type === "agent_step" && body.step) {
        this.broadcast(
          {
            type: "agent_step",
            roomId: body.roomId || roomIdStr,
            sessionId: body.sessionId,
            step: body.step,
          },
          broadcastOpts,
        );
      } else if (body.type === "member_removed") {
        // Additive typed frame: a DB member removal in a confidential room
        // (route-driven, internal only). Confidential clients rotate the
        // epoch on this; the presence member_left frame never rotates.
        this.broadcast(
          {
            type: "member_removed",
            roomId: body.roomId || roomIdStr,
            userId: body.userId,
          },
          broadcastOpts,
        );
      } else {
        const messageId = Number(body.id);
        const rid = typeof body.roomId === "string" ? body.roomId : roomIdStr;
        const payload = {
          type: "message",
          id: Number.isFinite(messageId) && messageId > 0 ? messageId : this.nextSyntheticMessageId(),
          roomId: rid,
          userId: body.senderId || body.userId || "system",
          senderId: body.senderId || body.userId || "system",
          content: body.content,
          createdAt: body.createdAt || new Date().toISOString(),
          parentId: (() => {
            const p = body.parentId;
            if (p === undefined || p === null || p === "") return null;
            const n = Number(p);
            return Number.isFinite(n) ? n : null;
          })(),
          mentions: Array.isArray(body.mentions) ? body.mentions : [],
          preview: body.preview ?? null,
          attachments: Array.isArray(body.attachments) ? body.attachments : [],
          ...(body.alsoToChannel ? { alsoToChannel: true } : {}),
          ...(body.forwardedFrom ? { forwardedFrom: body.forwardedFrom } : {}),
          ...(body.clientMessageId ? { clientMessageId: body.clientMessageId } : {}),
          ...(body.participantType ? { participantType: body.participantType } : {}),
          ...(body.metadata ? { metadata: body.metadata } : {}),
          ...(body.kind ? { kind: body.kind } : {}),
          ...(body.audioUrl ? { audioUrl: body.audioUrl } : {}),
          ...(body.audioMimeType ? { audioMimeType: body.audioMimeType } : {}),
          ...(body.audioSizeBytes != null ? { audioSizeBytes: body.audioSizeBytes } : {}),
          ...(body.durationMs != null ? { durationMs: body.durationMs } : {}),
          ...(body.transcription !== undefined ? { transcription: body.transcription } : {}),
          ...(body.transcriptionStatus !== undefined ? { transcriptionStatus: body.transcriptionStatus } : {}),
        };
        this.broadcast(payload, broadcastOpts);
        this.syncYjsMessage({
          id: messageId,
          roomId: rid,
          userId: payload.senderId,
          senderId: payload.senderId,
          content: payload.content,
          createdAt: payload.createdAt,
          parentId: payload.parentId,
          clientMessageId: body.clientMessageId ?? null,
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response("Unsupported DO request", { status: 400 });
  }
}
