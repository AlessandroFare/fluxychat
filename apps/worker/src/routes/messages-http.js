/**
 * Messages: create, edit, delete, reactions
 * @returns {Promise<Response|null>}
 */
import { normalizeClientMessageId } from "../lib/client-message-id.js";
import { attachAttachmentsToMessages } from "../lib/messages-attachments.js";
import {
  normalizeTemplateVars,
  renderMessageTemplate,
} from "../lib/message-template.js";
import { pickRouteDeps } from "./route-http-deps.js";
import { parsePostMessageBody } from "../lib/http-body.js";
import { runInboundMessageMiddleware } from "../lib/message-middleware.js";
import {
  runFluxyRoomAuthz,
  runFluxyPublishPipeline,
} from "../lib/fluxy-config-runtime.js";
import {
  notifyDmRecipient,
  notifyMentionedUsers,
  notifyAnnouncementMembers,
  notifyKeywordWatchers,
} from "../lib/in-app-notifications.js";
import { isBlockedBetween, filterBlockedUserIds } from "../lib/user-blocks.js";
import { assertGuestCanWrite } from "../lib/guest-auth.js";
import { isReadOnlyAuth } from "../lib/jwt-auth.js";
import { assertCanPostToRoom } from "../lib/room-post-policy.js";
import { isValidEmoji, normalizeEmoji } from "../lib/emoji.js";
import {
  applyReactionPlan,
  foldReactionSummary,
  planReactionMutation,
} from "../lib/reaction-summary-fold.js";
import {
  parsePollCreateInput,
  insertMessagePoll,
  getMessagePoll,
  closeMessagePoll,
  castPollVote,
} from "../lib/message-polls.js";
import { tryDispatchSlashCommand } from "../lib/room-command-dispatch.js";
import { expandMentions, mentionHandlesForAgentInvoke } from "../lib/message-mentions.js";
import { forwardMessage } from "../lib/message-forward.js";
import { saveMessage, unsaveMessage } from "../lib/saved-messages.js";
import { matchNotificationKeywordUsers } from "../lib/notification-keywords.js";
import { summarizeMessageAttachments } from "../lib/attachment-file-summary.js";
import { fetchAggregatedRoomLive } from "../lib/room-shard.js";
import { runRoomFirmwareHook } from "../lib/room-firmware.js";
import {
  parseDecisionCreateInput,
  insertMessageDecision,
  getMessageDecision,
  ackMessageDecision,
} from "../lib/message-decisions.js";
import { translateMessageContent } from "../lib/message-translation.js";
import {
  upsertMessageDelivery,
  listMessageDeliveries,
} from "../lib/message-deliveries.js";
import {
  fanoutRoomInternal,
  getRoomStubForProject,
} from "../lib/room-shard.js";
// B-4: hoist dynamic imports to top-level so they run once at module init.
import { resolveMessageExpiryWithRoomPolicy } from "../lib/message-retention-room.js";
import { assertProjectWriteResidency } from "../lib/data-residency-settings.js";
import { resolveMessageVisibility } from "../lib/message-visibility.js";
import { branchRoomFromMessage } from "../lib/message-branch.js";
import {
  assertChatThreadDepth,
  parseReplyParentId,
} from "../lib/message-threads.js";
import {
  getAgentRunRecord,
  listCounterfactualRuns,
  mapAgentRunRow,
  replayCounterfactualToolCall,
} from "../lib/counterfactual-replay.js";
import {
  getRoomMessageVersions,
  recordRoomMessageEvent,
} from "../lib/room-message-seq.js";
import { mergeMessageExtras, parseOperationDetails, parseQuotedMessageId } from "../lib/message-extras.js";
import {
  getConfidentialMinEpoch,
  getLatestConfidentialEpoch,
  isRoomConfidential,
  validateConfidentialMessageContent,
} from "../lib/confidential-rooms.js";

export async function dispatchMessagesRoutes(request, url, h) {
  const {
    env,
    ctx,
    traceId,
    corsHeaders,
    json,
    requestLogCtx,
    verifyJwtAndGetContext,
    hasAnyRole,
    logError,
    checkAndConsumeProjectQuota,
    quotaResetInfo,
    checkAndConsumeRateLimit,
    incrementOperationalMetric,
    validateMessageContent,
    isValidId,
    extractMentions,
    extractFirstUrl,
    fetchOgPreview,
    sanitizeMessageAttachments,
    deliverWebhooks,
    invokeMentionedAgents,
    safeSchedulePostMessageAutomations,
    canAccessRoom,
    writeAuditEvent,
  } = pickRouteDeps(h, [
    "env",
    "ctx",
    "traceId",
    "corsHeaders",
    "json",
    "requestLogCtx",
    "verifyJwtAndGetContext",
    "hasAnyRole",
    "logError",
    "checkAndConsumeProjectQuota",
    "quotaResetInfo",
    "checkAndConsumeRateLimit",
    "incrementOperationalMetric",
    "validateMessageContent",
    "isValidId",
    "extractMentions",
    "extractFirstUrl",
    "fetchOgPreview",
    "sanitizeMessageAttachments",
    "deliverWebhooks",
    "invokeMentionedAgents",
    "safeSchedulePostMessageAutomations",
    "canAccessRoom",
    "writeAuditEvent",
  ]);

  // Authenticated REST message create endpoint
  if (url.pathname === "/messages" && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", {
        status: 401,
        headers: corsHeaders,
      });
    }

    const guestWrite = assertGuestCanWrite(env, auth);
    if (!guestWrite.ok) {
      return json({ error: guestWrite.error }, { status: guestWrite.status });
    }

    // Read-only JWT (demo `ro` claim, surfaced as auth.readOnly): the socket
    // may listen but must not write. Mirrors the room-do WS rejection.
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsedMessage = parsePostMessageBody(rawBody);
    if (!parsedMessage.ok) {
      return json({ error: parsedMessage.error }, { status: 400 });
    }
    const body = parsedMessage.body;
    if (!isValidId(body.roomId)) {
      return json(
        { error: "roomId required: must be 1-128 chars, alphanumeric with _ -" },
        { status: 400 }
      );
    }
    const { userId: authUserId, projectId: authProjectId } = auth;
    const roomId = body.roomId;

    const allowed = await canAccessRoom(env, auth, roomId);
    if (!allowed) {
      return json({ error: "forbidden" }, { status: 403 });
    }

    const clientMessageId = normalizeClientMessageId(body.clientMessageId);
    const loadExistingByClientMessageId = async () => {
      if (!clientMessageId) return null;
      const existing = await env.DB.prepare(
        `SELECT id, room_id, user_id, content, created_at, parent_id, edited_at, deleted_at,
                mentions, og_title, og_description, og_image, og_url, client_message_id, also_to_channel
         FROM messages
         WHERE project_id = ? AND room_id = ? AND client_message_id = ? AND deleted_at IS NULL
         LIMIT 1`
      )
        .bind(authProjectId, roomId, clientMessageId)
        .first();
      if (!existing) return null;
      const [mapped] = await attachAttachmentsToMessages(
        env,
        authProjectId,
        existing.room_id,
        [existing],
      );
      return mapped;
    };

    // Audit fix P6: answer idempotent retries before any side effect. This
    // lookup used to run after slash-command dispatch, so a client retry
    // re-executed the command (a second /poll was created).
    const existingMessage = await loadExistingByClientMessageId();
    if (existingMessage) {
      return json({ message: existingMessage });
    }

    const authz = await runFluxyRoomAuthz(roomId, auth, { env });
    if (authz.action === "block") {
      return json({ error: authz.reason, code: "blocked" }, { status: 403 });
    }

    const residencyCheck = await assertProjectWriteResidency(env, authProjectId, {
      operation: "message_create",
    });
    if (!residencyCheck.ok) {
      return json(
        {
          error: residencyCheck.error,
          code: "data_residency_violation",
          workerRegion: residencyCheck.workerRegion,
          allowedRegions: residencyCheck.allowedRegions,
        },
        { status: 403 },
      );
    }

    const roomAccessRow = await env.DB.prepare(
      "SELECT type, name FROM rooms WHERE project_id = ? AND id = ? LIMIT 1",
    )
      .bind(authProjectId, roomId)
      .first();
    if (!roomAccessRow) {
      return json({ error: "room not found" }, { status: 404 });
    }
    if (roomAccessRow.type === "dm") {
      const dmMembers = await env.DB.prepare(
        "SELECT user_id FROM room_members WHERE room_id = ?",
      )
        .bind(roomId)
        .all();
      for (const row of dmMembers.results || []) {
        if (!row.user_id || row.user_id === authUserId) continue;
        if (await isBlockedBetween(env, authProjectId, authUserId, row.user_id)) {
          return json({ error: "user_blocked" }, { status: 403 });
        }
      }
    }

    const postPolicy = await assertCanPostToRoom(env, {
      projectId: authProjectId,
      roomId,
      userId: authUserId,
      jwtRoles: auth.roles ?? [],
      roomRow: roomAccessRow,
    });
    if (!postPolicy.ok) {
      return json(
        { error: postPolicy.error, code: postPolicy.error, roomType: postPolicy.roomType },
        { status: postPolicy.status || 403 },
      );
    }

    let pollCreate = null;
    let decisionCreate = null;
    let content = "";
    const templateId =
      typeof body.templateId === "string" ? body.templateId.trim() : "";
    if (body.poll) {
      pollCreate = parsePollCreateInput(body.poll);
      if (!pollCreate.ok) {
        return json({ error: pollCreate.error }, { status: 400 });
      }
      content = pollCreate.question;
    } else if (body.decision) {
      decisionCreate = parseDecisionCreateInput(body.decision);
      if (!decisionCreate.ok) {
        return json({ error: decisionCreate.error }, { status: 400 });
      }
      content = decisionCreate.content;
    } else if (templateId) {
      const tpl = await env.DB.prepare(
        `SELECT body FROM message_templates WHERE id = ? AND project_id = ?`
      )
        .bind(templateId, authProjectId)
        .first();
      if (!tpl) {
        return json({ error: "template_not_found" }, { status: 404 });
      }
      const vars = normalizeTemplateVars(body.templateVars ?? body.vars) ?? {};
      content = renderMessageTemplate(tpl.body, vars);
    } else {
      const contentValidation = validateMessageContent(body.content);
      if (!contentValidation.valid) {
        return json({ error: contentValidation.error }, { status: 400 });
      }
      content = contentValidation.content;
    }

    // Confidential rooms: the create content must be a well-formed v2
    // envelope for this room at an epoch >= the latest published one and
    // >= the min epoch raised on member removal (migration 0271, read
    // direct from D1 here). Shape+epoch only; the server holds no keys and
    // never decrypts. Mirrors the room-do WS gate (same error codes;
    // stale epoch is 409).
    if (await isRoomConfidential(env, authProjectId, roomId)) {
      const [latestEpoch, minEpoch] = await Promise.all([
        getLatestConfidentialEpoch(env, authProjectId, roomId).catch(() => null),
        getConfidentialMinEpoch(env, authProjectId, roomId),
      ]);
      const verdict = validateConfidentialMessageContent(content, {
        roomId,
        latestEpoch,
        minEpoch,
        clientMessageId,
      });
      if (!verdict.ok) {
        return json(
          { error: verdict.error, code: verdict.error },
          { status: verdict.error === "confidential_epoch_stale" ? 409 : 400 },
        );
      }
    }

    if (!pollCreate && !decisionCreate && !templateId && !body.attachments?.length) {
      const slashDispatch = await tryDispatchSlashCommand(env, {
        projectId: authProjectId,
        roomId,
        userId: authUserId,
        content,
        jwtRoles: auth.roles ?? [],
        parentId: parseReplyParentId(body),
        clientMessageId,
      });
      if (slashDispatch.handled) {
        if (!slashDispatch.ok) {
          return json({ error: slashDispatch.error, command: true }, { status: slashDispatch.status || 400 });
        }
        if (slashDispatch.suppressMessage) {
          return json({ ok: true, command: true, ...slashDispatch.commandResult });
        }
        return json({
          ok: true,
          command: true,
          ...slashDispatch.commandResult,
          message: slashDispatch.message ?? undefined,
        });
      }
    }

    const middlewareResult = await runInboundMessageMiddleware(env, { content });
    if (!middlewareResult.ok) {
      return json(
        { error: middlewareResult.error, code: middlewareResult.code },
        { status: middlewareResult.code === "content_blocked" ? 403 : 400 },
      );
    }
    content = middlewareResult.content;

    const fluxyPipeline = await runFluxyPublishPipeline(
      roomId,
      auth,
      content,
      {
        capabilities: authz.capabilities ?? {},
        replyTo: parseReplyParentId(body),
        env,
        publishConfigRow: authz.publishConfigRow,
      },
    );
    if (!fluxyPipeline.ok) {
      return json({ error: fluxyPipeline.reason, code: "blocked" }, { status: 403 });
    }
    content = fluxyPipeline.content;

    const firmwareResult = await runRoomFirmwareHook(env, {
      projectId: authProjectId,
      roomId,
      userId: authUserId,
      eventType: "message.create",
      event: {
        content,
        clientMessageId: normalizeClientMessageId(body.clientMessageId),
      },
    });
    if (firmwareResult.action === "veto") {
      return json(
        {
          error: firmwareResult.reason ?? "firmware_veto",
          code: "firmware_veto",
          moduleId: firmwareResult.moduleId,
          retryAfterSeconds: firmwareResult.retryAfterSeconds,
        },
        {
          status: firmwareResult.retryAfterSeconds ? 429 : 403,
          headers: firmwareResult.retryAfterSeconds
            ? { "Retry-After": String(firmwareResult.retryAfterSeconds) }
            : undefined,
        },
      );
    }
    content = firmwareResult.content ?? content;

    const expiryResult = await resolveMessageExpiryWithRoomPolicy(
      env,
      authProjectId,
      roomId,
      body,
    );
    if (!expiryResult.ok) {
      return json({ error: expiryResult.error }, { status: 400 });
    }
    const messageExpiresAt = expiryResult.expiresAt;
    const visibilityResult = resolveMessageVisibility(body);
    if (!visibilityResult.ok) {
      return json({ error: visibilityResult.error }, { status: 400 });
    }
    const { visibility, visibleTo } = visibilityResult;
    const visibleToJson =
      visibility === "whisper" ? JSON.stringify(visibleTo) : null;
    const parentId = parseReplyParentId(body);
    const alsoSendToChannel =
      parentId != null &&
      (body.alsoSendToChannel === true || body.also_send_to_channel === true);
    if (parentId) {
      const depth = await assertChatThreadDepth(env, {
        projectId: authProjectId,
        roomId,
        parentId,
      });
      if (!depth.ok) {
        const status = depth.error === "parent_not_found" ? 404 : 400;
        return json(
          { error: depth.error, reason: depth.error },
          { status },
        );
      }
    }
    const createdAt = new Date().toISOString();

    const messageRate = await checkAndConsumeRateLimit(env, {
      key: `msg:${authProjectId}:${authUserId}:${roomId}`,
      limit: Number(env.RATE_LIMIT_MESSAGES_PER_MINUTE || 60),
      windowSeconds: 60,
    });
    if (!messageRate.allowed) {
      return json(
        { error: "rate_limit_exceeded", retryAfterSeconds: messageRate.retryAfterSeconds },
        {
          status: 429,
          headers: {
            "Retry-After": String(messageRate.retryAfterSeconds),
          },
        }
      );
    }
    // Start the room-DO presence hop now so it overlaps the slow-mode D1
    // checks instead of sitting serially before the insert.
    const liveUsersPromise = fetchAggregatedRoomLive(env, authProjectId, roomId)
      .then((live) => live.users || [])
      .catch(() => []);
    const { assertRoomSlowModeAllowed } = await import("../lib/room-config.js");
    const slowMode = await assertRoomSlowModeAllowed(env, {
      projectId: authProjectId,
      roomId,
      userId: authUserId,
    });
    if (!slowMode.ok) {
      return json(
        { error: "slow_mode", retryAfterSeconds: slowMode.retryAfterSeconds },
        {
          status: 429,
          headers: { "Retry-After": String(slowMode.retryAfterSeconds) },
        },
      );
    }

    // The preview fetch is network-bound: start it now and collect it before
    // the insert so it overlaps the mention expansion below.
    const firstUrl = extractFirstUrl(content);
    const previewPromise =
      firstUrl && env.OG_PREVIEW_ENABLED !== "false"
        ? fetchOgPreview(firstUrl, env, { projectId: authProjectId })
        : null;

    const mentionsRaw = extractMentions(content);
    const onlineUserIds = await liveUsersPromise;
    const expandedMentions = await expandMentions(env, {
      projectId: authProjectId,
      roomId,
      authorUserId: authUserId,
      tokens: mentionsRaw,
      onlineUserIds,
    });
    const mentions = await filterBlockedUserIds(
      env,
      authProjectId,
      authUserId,
      expandedMentions,
    );
    const preview = previewPromise ? await previewPromise : null;

    const quotedMessageId = parseQuotedMessageId(body);
    const extras = mergeMessageExtras(
      null,
      {
        ...(body.metadata && typeof body.metadata === "object" ? body.metadata : {}),
        ...(quotedMessageId != null ? { quotedMessageId } : {}),
      },
      body.headers,
    );
    if (extras.error) {
      return json({ error: extras.error }, { status: 400 });
    }

    // Audit fix M3: consume quota only after the cheap rejects (rate limit,
    // slow mode, extras validation) so rejected sends no longer over-count.
    // Audit F-47: a quota check that errors must not fail open.
    let quotaResult;
    try {
      quotaResult = await checkAndConsumeProjectQuota(env, {
        projectId: authProjectId,
        metricName: "messages_created",
        amount: 1,
      });
    } catch (err) {
      logError("messages.quota_check_failed", err, { projectId: authProjectId });
      return json({ error: "quota_check_failed" }, { status: 503, headers: corsHeaders });
    }
    if (!quotaResult.allowed) {
      const reset = quotaResetInfo();
      return json(
        {
          error: "quota_exceeded",
          metric: quotaResult.metricName,
          limit: quotaResult.limit,
          used: quotaResult.used,
          month: quotaResult.monthKey,
          resetsAt: reset.resetsAt,
          retryAfterSeconds: reset.retryAfterSeconds,
        },
        { status: 402, headers: { "Retry-After": String(reset.retryAfterSeconds) } }
      );
    }

    let insertRes;
    try {
      insertRes = await env.DB.prepare(
        `INSERT INTO messages (
        project_id, room_id, user_id, content, created_at, parent_id,
        mentions, og_title, og_description, og_image, og_url, client_message_id, expires_at,
        visibility, visible_to_json, metadata_json, also_to_channel
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          authProjectId,
          roomId,
          authUserId,
          content,
          createdAt,
          parentId,
          mentions.length ? JSON.stringify(mentions) : null,
          preview?.title || null,
          preview?.description || null,
          preview?.imageUrl || null,
          preview?.url || null,
          clientMessageId,
          messageExpiresAt,
          visibility === "room" ? null : visibility,
          visibleToJson,
          extras.json,
          alsoSendToChannel ? 1 : 0,
        )
        .run();
    } catch (err) {
      // Audit fix P7: a concurrent retry with the same clientMessageId can lose
      // the dedupe race; the unique index rejects the loser here. Answer with
      // the winner's row instead of surfacing a 500.
      const message = String(err?.message || err || "");
      if (clientMessageId && message.includes("UNIQUE")) {
        const racedMessage = await loadExistingByClientMessageId();
        if (racedMessage) {
          return json({ message: racedMessage });
        }
      }
      throw err;
    }
    ctx.waitUntil(
      incrementOperationalMetric(env, {
        metricName: "messages_created",
        projectId: authProjectId,
        value: 1,
      }).catch((err) => logError("metrics.increment_failed", err, requestLogCtx))
    );

    const messageId = insertRes.meta.last_row_id;

    ctx.waitUntil(
      import("../lib/presence-escalation.js")
        .then((m) =>
          m.markPresenceEscalationResponded(env, {
            projectId: authProjectId,
            roomId,
            responderUserId: authUserId,
          }),
        )
        .catch(() => null),
    );

    let pollSnapshot = null;
    if (pollCreate?.ok) {
      pollSnapshot = await insertMessagePoll(env, {
        messageId,
        projectId: authProjectId,
        roomId,
        question: pollCreate.question,
        options: pollCreate.options,
        allowMultiple: pollCreate.allowMultiple,
      });
    }

    let decisionSnapshot = null;
    if (decisionCreate?.ok) {
      decisionSnapshot = await insertMessageDecision(env, {
        messageId,
        projectId: authProjectId,
        roomId,
        content: decisionCreate.content,
        requiredRoles: decisionCreate.requiredRoles,
        ttlSeconds: decisionCreate.ttlSeconds,
        createdBy: authUserId,
      });
    }

    const sanitizedAttachments = sanitizeMessageAttachments(body.attachments);

    if (sanitizedAttachments.length) {
      const { assertAttachmentsMediaClean } = await import("../lib/media-pipeline.js");
      const mediaCheck = await assertAttachmentsMediaClean(env, authProjectId, sanitizedAttachments);
      if (!mediaCheck.ok) {
        return json({ error: mediaCheck.error, fileKey: mediaCheck.fileKey }, { status: 422 });
      }
    }

    if (sanitizedAttachments.length) {
      const attStmts = sanitizedAttachments.map((a) =>
        env.DB.prepare(
          "INSERT INTO attachments (project_id, room_id, message_id, kind, url, name, size_bytes, content_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(
          authProjectId,
          roomId,
          messageId,
          a.kind,
          a.url,
          a.name,
          a.sizeBytes,
          a.contentType,
          createdAt
        )
      );
      await env.DB.batch(attStmts);

      ctx.waitUntil(
        summarizeMessageAttachments(env, { projectId: authProjectId, messageId }).catch(
          (err) => logError("attachments.ai_summary_failed", err, requestLogCtx),
        ),
      );
    }

    if (mentions.length) {
      const mentionStmts = mentions.map((mentionedId) =>
        env.DB.prepare(
          "INSERT INTO message_mentions (project_id, room_id, message_id, mentioned_user_id, created_at) VALUES (?, ?, ?, ?, ?)"
        ).bind(authProjectId, roomId, messageId, mentionedId, createdAt)
      );
      await env.DB.batch(mentionStmts);

      await env.DB.prepare(
        "INSERT OR IGNORE INTO automation_events (project_id, event_type, room_id, payload, created_at, idempotency_key) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(
          authProjectId,
          "mention",
          roomId,
          JSON.stringify({
            fromUserId: authUserId,
            toUserIds: mentions,
            messageId,
          }),
          createdAt,
          // Audit B-7: deterministic key for `(project, event_type, messageId)`.
          // A retry of the same message-create handler will be a no-op.
          `mention:${authProjectId}:${messageId}`
        )
        .run();

      ctx.waitUntil(
        deliverWebhooks(
          env,
          authProjectId,
          "mention",
          {
            roomId,
            fromUserId: authUserId,
            toUserIds: mentions,
            messageId,
            createdAt,
          },
          {
            waitUntil:
              typeof ctx?.waitUntil === "function" ? ctx.waitUntil.bind(ctx) : undefined,
          },
        ).catch((err) =>
          logError("webhook.mention_delivery_failed", err, requestLogCtx)
        )
      );

      ctx.waitUntil(
        notifyMentionedUsers(env, {
          projectId: authProjectId,
          roomId,
          fromUserId: authUserId,
          toUserIds: mentions,
          messageId,
          preview: content,
        }).catch((err) =>
          logError("notifications.mention_failed", err, requestLogCtx),
        ),
      );
    }

    // Wave E — personal keyword alerts (Mattermost-style), on top of mentions.
    ctx.waitUntil(
      (async () => {
        try {
          const memberRows = await env.DB.prepare(
            "SELECT user_id FROM room_members WHERE project_id = ? AND room_id = ?",
          )
            .bind(authProjectId, roomId)
            .all();
          const memberIds = (memberRows.results || [])
            .map((row) => row.user_id)
            .filter(Boolean);
          const keywordUserIds = await matchNotificationKeywordUsers(env, {
            projectId: authProjectId,
            content,
            excludeUserId: authUserId,
            memberIds,
          });
          const mentionSet = new Set(mentions);
          const keywordOnly = (
            await filterBlockedUserIds(env, authProjectId, authUserId, keywordUserIds)
          ).filter((id) => !mentionSet.has(id));
          if (keywordOnly.length) {
            await notifyKeywordWatchers(env, {
              projectId: authProjectId,
              roomId,
              fromUserId: authUserId,
              toUserIds: keywordOnly,
              messageId,
              preview: content,
            });
          }
        } catch (err) {
          logError("notifications.keyword_failed", err, requestLogCtx);
        }
      })(),
    );

    if (roomAccessRow?.type === "dm") {
      ctx.waitUntil(
        notifyDmRecipient(env, {
          projectId: authProjectId,
          roomId,
          fromUserId: authUserId,
          messageId,
          preview: content,
        }).catch((err) =>
          logError("notifications.dm_failed", err, requestLogCtx),
        ),
      );
    }
    if (roomAccessRow?.type === "announcement") {
      ctx.waitUntil(
        notifyAnnouncementMembers(env, {
          projectId: authProjectId,
          roomId,
          fromUserId: authUserId,
          messageId,
          preview: content,
          roomName: roomAccessRow.name,
        }).catch((err) =>
          logError("notifications.announcement_failed", err, requestLogCtx),
        ),
      );
    }

    const roomStub = await getRoomStubForProject(env, authProjectId, roomId, authUserId);
    ctx.waitUntil(
      roomStub
        .fetch("https://internal/schedule-expiry", { method: "POST" })
        .catch((err) => logError("message.expiry_schedule_failed", err, requestLogCtx)),
    );

    const { resolveVisibilityRecipientUserIds } = await import(
      "../lib/message-visibility.js",
    );
    const scopedRecipients = await resolveVisibilityRecipientUserIds(
      env,
      roomId,
      visibility,
      visibleTo,
      authUserId,
    );

    await fanoutRoomInternal(env, authProjectId, roomId, "/announce", {
      method: "POST",
      body: JSON.stringify({
        roomId,
        id: messageId,
        content,
        userId: authUserId,
        senderId: authUserId,
        createdAt,
        parentId,
        ...(messageExpiresAt ? { expiresAt: messageExpiresAt } : {}),
        ...(visibility !== "room"
          ? { visibility, ...(visibleTo.length ? { visibleTo } : {}) }
          : {}),
        ...(scopedRecipients ? { recipientUserIds: [...scopedRecipients] } : {}),
        ...(pollSnapshot ? { poll: pollSnapshot, contentType: "poll" } : {}),
        ...(decisionSnapshot ? { decision: decisionSnapshot, contentType: "decision" } : {}),
        clientMessageId: clientMessageId ?? undefined,
        mentions,
        preview,
        attachments: sanitizedAttachments.map((a) => ({
          kind: a.kind,
          url: a.url,
          name: a.name,
          sizeBytes: a.sizeBytes,
          contentType: a.contentType,
        })),
        ...(extras.extras.metadata ? { metadata: extras.extras.metadata } : {}),
        ...(extras.extras.headers ? { headers: extras.extras.headers } : {}),
        ...(quotedMessageId != null ? { quotedMessageId } : {}),
        ...(alsoSendToChannel ? { alsoToChannel: true } : {}),
      }),
    });

    ctx.waitUntil(
      deliverWebhooks(
        env,
        authProjectId,
        "message.created",
        {
          message: {
            id: messageId,
            roomId,
            senderId: authUserId,
            content,
            createdAt,
            attachments: sanitizedAttachments,
          },
        },
        {
          waitUntil:
            typeof ctx?.waitUntil === "function" ? ctx.waitUntil.bind(ctx) : undefined,
        },
      ).catch((err) =>
        logError("webhook.message_created_delivery_failed", err, requestLogCtx)
      )
    );

    const agentHandles = mentionHandlesForAgentInvoke(mentionsRaw);
    if (agentHandles.length) {
      ctx.waitUntil(
        invokeMentionedAgents(
          env,
          authProjectId,
          roomId,
          authUserId,
          content,
          agentHandles,
          traceId,
          parentId,
          { attachments: sanitizedAttachments },
        ).catch((err) =>
          logError("agent.mention_invoke_failed", err, requestLogCtx)
        )
      );
    }

    ctx.waitUntil(
      safeSchedulePostMessageAutomations(env, {
        projectId: authProjectId,
        roomId,
        authorUserId: authUserId,
        messageId,
        content,
        traceId,
        mentionedUserIds: mentions,
        roomType: roomAccessRow?.type ?? null,
        roomName: roomAccessRow?.name ?? null,
        attachments: sanitizedAttachments,
      }).catch(async (err) => {
        // Audit S-41: surface automation failures to the operator.
        // Without this, exceptions thrown inside `ctx.waitUntil` are
        // silently dropped, which means a broken automation looks
        // identical to "no automation was configured".
        logError("automation.schedule_failed", err, {
          traceId,
          projectId: authProjectId,
          roomId,
          authorUserId: authUserId,
          messageId,
        });
        try {
          await writeAuditEvent(env, {
            projectId: authProjectId,
            actorUserId: authUserId,
            action: "automation.schedule_failed",
            targetType: "message",
            targetId: String(messageId),
            traceId,
            metadata: { error: String(err?.message || err) },
          });
        } catch {
          // audit log failure must not surface to the client
        }
      }),
    );

    return json({
      message: {
        id: messageId,
        roomId,
        userId: authUserId,
        senderId: authUserId,
        content,
        createdAt,
        parentId,
        ...(alsoSendToChannel ? { alsoToChannel: true } : {}),
        clientMessageId: clientMessageId ?? undefined,
        mentions,
        preview,
        attachments: sanitizedAttachments.map((a) => ({
          kind: a.kind,
          url: a.url,
          name: a.name,
          sizeBytes: a.sizeBytes ?? undefined,
          contentType: a.contentType ?? undefined,
        })),
        ...(messageExpiresAt ? { expiresAt: messageExpiresAt } : {}),
        ...(visibility !== "room"
          ? { visibility, ...(visibleTo.length ? { visibleTo } : {}) }
          : {}),
        ...(pollSnapshot ? { poll: pollSnapshot } : {}),
        ...(decisionSnapshot ? { decision: decisionSnapshot } : {}),
        ...(extras.extras.metadata ? { metadata: extras.extras.metadata } : {}),
        ...(extras.extras.headers ? { headers: extras.extras.headers } : {}),
        ...(quotedMessageId != null ? { quotedMessageId } : {}),
      },
    });
  }

  const decisionGetMatch = url.pathname.match(/^\/messages\/([^/]+)\/decision$/);
  if (decisionGetMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(decisionGetMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const decision = await getMessageDecision(env, messageId, auth.projectId);
    if (!decision) return json({ error: "decision not found" }, { status: 404 });
    return json({ decision });
  }

  const decisionAckMatch = url.pathname.match(/^\/messages\/([^/]+)\/ack$/);
  if (decisionAckMatch && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const messageId = Number(decisionAckMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const msgRow = await env.DB.prepare(
      "SELECT room_id FROM messages WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "message not found" }, { status: 404 });

    const result = await ackMessageDecision(env, {
      messageId,
      projectId: auth.projectId,
      roomId: msgRow.room_id,
      userId: auth.userId,
      jwtRoles: auth.roles,
    });
    if (!result.ok) {
      return json({ error: result.error }, { status: result.status || 400 });
    }

    await fanoutRoomInternal(env, auth.projectId, msgRow.room_id, "/announce", {
      method: "POST",
      body: JSON.stringify({
        type: "decision_updated",
        roomId: msgRow.room_id,
        messageId,
        decision: result.decision,
        userId: auth.userId,
      }),
    });

    return json({ ok: true, decision: result.decision });
  }

  const pollGetMatch = url.pathname.match(/^\/messages\/([^/]+)\/poll$/);
  if (pollGetMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(pollGetMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const msgRow = await env.DB.prepare(
      "SELECT room_id FROM messages WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "poll not found" }, { status: 404 });
    // Audit fix P10-b: the poll hangs off a message — same room gate as the
    // rest of the message surface.
    const allowed = await canAccessRoom(env, auth, msgRow.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const poll = await getMessagePoll(env, messageId, auth.projectId, auth.userId);
    if (!poll) return json({ error: "poll not found" }, { status: 404 });
    return json({ poll });
  }

  const pollVoteMatch = url.pathname.match(/^\/messages\/([^/]+)\/vote$/);
  if (pollVoteMatch && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const messageId = Number(pollVoteMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const body = await request.json().catch(() => null);
    const optionIndex = Number(body?.optionIndex ?? body?.option_index);
    const msgRow = await env.DB.prepare(
      "SELECT room_id FROM messages WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "message not found" }, { status: 404 });

    // Audit fix P10: voting used to skip the room gate, so any project member
    // could vote in a room they cannot access (write + fanout).
    const allowed = await canAccessRoom(env, auth, msgRow.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });

    const result = await castPollVote(env, {
      messageId,
      projectId: auth.projectId,
      roomId: msgRow.room_id,
      userId: auth.userId,
      optionIndex,
    });
    if (!result.ok) {
      return json({ error: result.error }, { status: result.status || 400 });
    }

    const roomId = msgRow.room_id;
    await fanoutRoomInternal(env, auth.projectId, roomId, "/announce", {
      method: "POST",
      body: JSON.stringify({
        type: "poll_updated",
        roomId,
        messageId,
        poll: result.poll,
        userId: auth.userId,
      }),
    });

    return json({ ok: true, poll: result.poll });
  }

  const pollCloseMatch = url.pathname.match(/^\/messages\/([^/]+)\/poll$/);
  if (pollCloseMatch && request.method === "PATCH") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const messageId = Number(pollCloseMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const { closed: closeRequest } = await request.json().catch(() => ({}));
    if (closeRequest !== true) {
      return json({ error: 'body must have {"closed":true}' }, { status: 400 });
    }
    const msgRow = await env.DB.prepare(
      "SELECT room_id, user_id FROM messages WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "poll not found" }, { status: 404 });
    // Audit fix P10-b: closing a poll is an author/moderator action on a room
    // the caller can access (the lib checks nothing but existence/closed).
    const allowed = await canAccessRoom(env, auth, msgRow.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const isAuthor = String(msgRow.user_id) === String(auth.userId);
    if (!isAuthor && !hasAnyRole(auth.roles, ["owner", "admin", "moderator"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const result = await closeMessagePoll(env, messageId, auth.projectId);
    if (!result.ok) {
      return json({ error: result.error }, { status: result.status || 400 });
    }
    if (msgRow?.room_id) {
      await fanoutRoomInternal(env, auth.projectId, msgRow.room_id, "/announce", {
        method: "POST",
        body: JSON.stringify({
          type: "poll_updated",
          roomId: msgRow.room_id,
          messageId,
          poll: result.poll,
          userId: auth.userId,
        }),
      });
    }
    return json({ ok: true, poll: result.poll });
  }

  const translateGetMatch = url.pathname.match(/^\/messages\/([^/]+)\/translate$/);
  if (translateGetMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(translateGetMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const targetLang = url.searchParams.get("targetLang") ?? url.searchParams.get("target_lang");
    if (!targetLang) {
      return json({ error: "targetLang query required" }, { status: 400 });
    }
    const msgRow = await env.DB.prepare(
      `SELECT id, room_id FROM messages
       WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`,
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, msgRow.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });

    const { getCachedTranslation, normalizeTargetLang } = await import("../lib/message-translation.js");
    const normalized = normalizeTargetLang(targetLang);
    if (!normalized) return json({ error: "invalid_target_lang" }, { status: 400 });
    const cached = await getCachedTranslation(env, messageId, normalized);
    if (!cached) return json({ messageId, translation: null }, { status: 404 });
    return json({ messageId, cached: true, translation: cached });
  }

  const translateMatch = url.pathname.match(/^\/messages\/([^/]+)\/translate$/);
  if (translateMatch && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const messageId = Number(translateMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const body = await request.json().catch(() => null);
    const targetLang = body?.targetLang ?? body?.target_lang;
    const msgRow = await env.DB.prepare(
      `SELECT id, room_id, content FROM messages
       WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`,
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, msgRow.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });

    const result = await translateMessageContent(env, {
      projectId: auth.projectId,
      messageId,
      content: msgRow.content,
      targetLang,
      sourceLang: body?.sourceLang ?? body?.source_lang,
    });
    if (!result.ok) {
      return json({ error: result.error, detail: result.detail }, { status: result.status || 500 });
    }
    return json({
      messageId,
      cached: result.cached,
      translation: result.translation,
    });
  }

  const deliveredMatch = url.pathname.match(/^\/messages\/([^/]+)\/delivered$/);
  if (deliveredMatch && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const messageId = Number(deliveredMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const msgRow = await env.DB.prepare(
      "SELECT room_id, user_id FROM messages WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, msgRow.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    if (msgRow.user_id === auth.userId) {
      return json({ error: "cannot_mark_own_message_delivered" }, { status: 400 });
    }

    await upsertMessageDelivery(env, {
      messageId,
      userId: auth.userId,
      status: "delivered",
    });

    await fanoutRoomInternal(env, auth.projectId, msgRow.room_id, "/announce", {
      method: "POST",
      body: JSON.stringify({
        type: "delivery_updated",
        roomId: msgRow.room_id,
        messageId,
        userId: auth.userId,
        status: "delivered",
      }),
    });

    return json({ ok: true, messageId, userId: auth.userId, status: "delivered" });
  }

  const deliveriesMatch = url.pathname.match(/^\/messages\/([^/]+)\/deliveries$/);
  if (deliveriesMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(deliveriesMatch[1]);
    if (!Number.isFinite(messageId)) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const msgRow = await env.DB.prepare(
      "SELECT room_id, user_id FROM messages WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!msgRow) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, msgRow.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });

    const deliveries = await listMessageDeliveries(env, messageId);
    return json({ messageId, deliveries });
  }

  const messageVersionsMatch = url.pathname.match(/^\/messages\/(\d+)\/versions$/);
  if (messageVersionsMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(messageVersionsMatch[1]);
    if (!Number.isFinite(messageId) || messageId < 1) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const row = await env.DB.prepare(
      "SELECT id, room_id, user_id, content, created_at, parent_id, edited_at, deleted_at, mentions, og_title, og_description, og_image, og_url, client_message_id, kind, audio_url, duration_ms, transcription, transcription_status FROM messages WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!row) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, row.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const events = await getRoomMessageVersions(env, {
      projectId: auth.projectId,
      roomId: row.room_id,
      messageId,
    });
    const [current] = await attachAttachmentsToMessages(env, auth.projectId, row.room_id, [row]);
    const items =
      events.length > 0
        ? events.map((event) => ({
            id: event.messageId,
            roomId: row.room_id,
            userId: event.payload.userId ?? row.user_id,
            content: event.payload.content ?? row.content,
            createdAt: event.createdAt,
            editedAt: event.payload.editedAt ?? null,
            version: event.version,
            action: event.eventType,
          }))
        : [current];
    return json({ items });
  }

  // Wave E — saved messages: POST/DELETE /messages/:id/save
  const messageSaveMatch = url.pathname.match(/^\/messages\/([^/]+)\/save$/);
  if (messageSaveMatch && (request.method === "POST" || request.method === "DELETE")) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const messageId = Number(messageSaveMatch[1]);
    if (!Number.isFinite(messageId) || messageId < 1) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const row = await env.DB.prepare(
      "SELECT room_id FROM messages WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!row) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, row.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const result =
      request.method === "POST"
        ? await saveMessage(env, {
            projectId: auth.projectId,
            userId: auth.userId,
            messageId,
            roomId: row.room_id,
          })
        : await unsaveMessage(env, {
            projectId: auth.projectId,
            userId: auth.userId,
            messageId,
          });
    if (!result.ok) {
      return json({ error: result.error }, { status: result.status || 400 });
    }
    return json(result);
  }

  // Wave E — forward: POST /messages/:id/forward { targetRoomId }
  const messageForwardMatch = url.pathname.match(/^\/messages\/([^/]+)\/forward$/);
  if (messageForwardMatch && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const messageId = Number(messageForwardMatch[1]);
    if (!Number.isFinite(messageId) || messageId < 1) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const body = await request.json().catch(() => null);
    const targetRoomId =
      typeof body?.targetRoomId === "string" ? body.targetRoomId.trim() : "";
    if (!targetRoomId) {
      return json({ error: "target_room_required" }, { status: 400 });
    }
    const result = await forwardMessage(env, {
      projectId: auth.projectId,
      actorUserId: auth.userId,
      actorRoles: auth.roles ?? [],
      messageId,
      targetRoomId,
    });
    if (!result.ok) {
      return json({ error: result.error }, { status: result.status || 400 });
    }
    return json({ message: result.message }, { status: 201 });
  }

  // Ably-style single fetch: GET /messages/:id (numeric id, not a string serial)
  const singleMessageMatch = url.pathname.match(/^\/messages\/(\d+)$/);
  if (singleMessageMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(singleMessageMatch[1]);
    if (!Number.isFinite(messageId) || messageId < 1) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const row = await env.DB.prepare(
      "SELECT id, room_id, user_id, content, created_at, parent_id, edited_at, deleted_at, mentions, og_title, og_description, og_image, og_url, client_message_id, kind, audio_url, duration_ms, transcription, transcription_status, also_to_channel, metadata_json FROM messages WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!row) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, row.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const [mapped] = await attachAttachmentsToMessages(env, auth.projectId, row.room_id, [row]);
    return json({ message: mapped });
  }

  // Authenticated message edit endpoint: PATCH /messages/:id
  if (
    url.pathname.startsWith("/messages/") &&
    !url.pathname.endsWith("/reactions") &&
    !url.pathname.endsWith("/translate") &&
    !url.pathname.endsWith("/delivered") &&
    !url.pathname.endsWith("/deliveries") &&
    !url.pathname.endsWith("/poll") &&
    !url.pathname.endsWith("/vote") &&
    !url.pathname.endsWith("/decision") &&
    !url.pathname.endsWith("/ack") &&
    request.method === "PATCH"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", {
        status: 401,
        headers: corsHeaders,
      });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }

    const messageId = url.pathname.split("/")[2];
    if (!messageId) {
      return json({ error: "message id required" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const nextContent = typeof body?.content === "string" ? body.content : typeof body?.text === "string" ? body.text : "";
    if (!body || !nextContent) {
      return json({ error: "content required" }, { status: 400 });
    }

    const { userId, projectId: authProjectId } = auth;

    // Ensure message exists and belongs to this user + project
    const existing = await env.DB.prepare(
      "SELECT id, room_id, user_id, deleted_at, version, metadata_json FROM messages WHERE id = ? AND project_id = ?"
    )
      .bind(messageId, authProjectId)
      .first();

    if (!existing) {
      return json({ error: "message not found" }, { status: 404 });
    }
    if (existing.deleted_at) {
      return json({ error: "message deleted" }, { status: 409 });
    }
    if (existing.user_id !== userId) {
      return json({ error: "forbidden" }, { status: 403 });
    }

    const now = new Date().toISOString();
    const nextVersion = (Number(existing.version) || 1) + 1;
    const extras = mergeMessageExtras(existing.metadata_json, body.metadata, body.headers);
    if (extras.error) {
      return json({ error: extras.error }, { status: 400 });
    }
    const operation = parseOperationDetails(body);
    if (operation.error) {
      return json({ error: operation.error }, { status: 400 });
    }
    const updated = await env.DB.prepare(
      // Audit fix P12: optimistic concurrency — the row version advances with
      // each edit; a losing concurrent edit (changes = 0) must not record an
      // event or fan out, otherwise two edits share one version.
      "UPDATE messages SET content = ?, edited_at = ?, metadata_json = ?, version = ? WHERE id = ? AND project_id = ? AND version = ?"
    )
      .bind(
        nextContent,
        now,
        extras.json ?? existing.metadata_json ?? null,
        nextVersion,
        messageId,
        authProjectId,
        existing.version,
      )
      .run();
    if (Number(updated?.meta?.changes) === 0) {
      return json({ error: "edit_conflict" }, { status: 409 });
    }

    try {
      await recordRoomMessageEvent(env, {
        projectId: authProjectId,
        roomId: existing.room_id,
        messageId: Number(messageId),
        eventType: "update",
        version: nextVersion,
        payload: {
          id: Number(messageId),
          content: nextContent,
          userId,
          editedAt: now,
          version: nextVersion,
          ...(extras.extras.metadata ? { metadata: extras.extras.metadata } : {}),
          ...(extras.extras.headers ? { headers: extras.extras.headers } : {}),
          ...(operation.operation ? { operation: operation.operation } : {}),
        },
      });
    } catch (err) {
      logError("messages.patch_seq_failed", err, requestLogCtx);
    }

    // Broadcast edit event to room via DO
    const roomId = existing.room_id;
    await fanoutRoomInternal(env, authProjectId, roomId, "/announce", {
      method: "POST",
      body: JSON.stringify({
        type: "edit",
        id: messageId,
        roomId,
        userId,
        content: nextContent,
        editedAt: now,
        ...(extras.extras.metadata ? { metadata: extras.extras.metadata } : {}),
        ...(extras.extras.headers ? { headers: extras.extras.headers } : {}),
        ...(operation.operation ? { operation: operation.operation } : {}),
      }),
    });

    return json({
      message: {
        id: Number(messageId),
        roomId,
        userId,
        senderId: userId,
        content: nextContent,
        editedAt: now,
        ...(extras.extras.metadata ? { metadata: extras.extras.metadata } : {}),
        ...(extras.extras.headers ? { headers: extras.extras.headers } : {}),
        ...(operation.operation ? { operation: operation.operation } : {}),
      },
    });
  }

  // Branch conversation: POST /rooms/:roomId/branch
  if (
    url.pathname.startsWith("/rooms/") &&
    url.pathname.endsWith("/branch") &&
    request.method === "POST"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", {
        status: 401,
        headers: corsHeaders,
      });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }

    const parts = url.pathname.split("/");
    const roomId = parts[2];
    if (!roomId || !isValidId(roomId)) {
      return json({ error: "roomId required" }, { status: 400 });
    }

    const canAccess = await canAccessRoom(env, auth, roomId);
    if (!canAccess) {
      return json({ error: "forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const fromMessageId = Number(body?.fromMessageId);
    if (!Number.isFinite(fromMessageId) || fromMessageId <= 0) {
      return json({ error: "fromMessageId required" }, { status: 400 });
    }

    const { userId, projectId: authProjectId, roles } = auth;
    const agentIds = Array.isArray(body?.agentIds)
      ? body.agentIds.filter((id) => typeof id === "string" && id.trim())
      : typeof body?.agentId === "string" && body.agentId.trim()
        ? [body.agentId.trim()]
        : [];

    const isAdmin = hasAnyRole(roles, ["owner", "admin"]);
    const result = await branchRoomFromMessage(
      env,
      authProjectId,
      roomId,
      fromMessageId,
      userId,
      agentIds,
      { isAdmin },
    );

    if (!result.ok) {
      const status = result.reason === "not_found" ? 404 : result.reason === "forbidden_anchor" ? 403 : 409;
      return json({ error: result.reason, blockedUserId: result.blockedUserId ?? null }, { status });
    }

    for (const messageId of result.deletedIds) {
      await fanoutRoomInternal(env, authProjectId, roomId, "/announce", {
        method: "POST",
        body: JSON.stringify({
          type: "delete",
          id: messageId,
          roomId,
          userId,
          deletedAt: result.deletedAt,
          branch: true,
        }),
      });
    }

    return json({ ok: true, deletedIds: result.deletedIds, deletedAt: result.deletedAt });
  }

  // Counterfactual replay: GET /rooms/:roomId/counterfactuals?originalRunId=
  if (
    url.pathname.startsWith("/rooms/") &&
    url.pathname.endsWith("/counterfactuals") &&
    request.method === "GET"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const parts = url.pathname.split("/");
    const roomId = parts[2];
    if (!roomId || !isValidId(roomId)) {
      return json({ error: "roomId required" }, { status: 400 });
    }
    const canAccess = await canAccessRoom(env, auth, roomId);
    if (!canAccess) return json({ error: "forbidden" }, { status: 403 });

    const originalRunId = String(url.searchParams.get("originalRunId") || "").trim();
    if (!originalRunId) {
      return json({ error: "originalRunId query param required" }, { status: 400 });
    }

    const original = await getAgentRunRecord(env, auth.projectId, originalRunId);
    if (!original || String(original.room_id || "") !== roomId) {
      return json({ error: "original_run_not_found" }, { status: 404 });
    }

    const alternatives = await listCounterfactualRuns(env, auth.projectId, originalRunId);
    return json({
      original: mapAgentRunRow(original),
      alternatives,
    });
  }

  // Counterfactual replay: POST /rooms/:roomId/counterfactual
  if (
    url.pathname.startsWith("/rooms/") &&
    url.pathname.endsWith("/counterfactual") &&
    request.method === "POST"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const parts = url.pathname.split("/");
    const roomId = parts[2];
    if (!roomId || !isValidId(roomId)) {
      return json({ error: "roomId required" }, { status: 400 });
    }
    const canAccess = await canAccessRoom(env, auth, roomId);
    if (!canAccess) return json({ error: "forbidden" }, { status: 403 });

    const body = await request.json().catch(() => null);
    const originalRunId = String(body?.originalRunId || "").trim();
    const toolCallId = String(body?.toolCallId || "").trim();
    if (!originalRunId || !toolCallId) {
      return json({ error: "originalRunId and toolCallId required" }, { status: 400 });
    }

    const modifiedParams =
      body?.modifiedParams && typeof body.modifiedParams === "object" ? body.modifiedParams : {};
    const fromMessageId =
      body?.fromMessageId != null && Number.isFinite(Number(body.fromMessageId))
        ? Number(body.fromMessageId)
        : null;
    const agentIds = Array.isArray(body?.agentIds)
      ? body.agentIds.filter((id) => typeof id === "string" && id.trim())
      : typeof body?.agentId === "string" && body.agentId.trim()
        ? [body.agentId.trim()]
        : [];

    const isAdmin = hasAnyRole(auth.roles, ["owner", "admin"]);
    const result = await replayCounterfactualToolCall(env, {
      projectId: auth.projectId,
      roomId,
      userId: auth.userId,
      originalRunId,
      toolCallId,
      modifiedParams,
      fromMessageId,
      dryRun: body?.dryRun === true,
      agentIds,
      isAdmin,
      traceId: request.headers.get("X-Fluxy-Trace-Id") || crypto.randomUUID(),
    });

    if (!result.ok) {
      const status =
        result.reason === "original_run_not_found" || result.reason === "tool_call_not_found"
          ? 404
          : result.reason === "nested_counterfactual_not_allowed"
            ? 409
            : result.reason === "branch_failed" || result.reason === "blocked_by_other_users"
              ? 409
              : 400;
      return json({ error: result.reason, sideEffect: result.sideEffect ?? false }, { status });
    }

    for (const messageId of result.branchDeletedIds || []) {
      await fanoutRoomInternal(env, auth.projectId, roomId, "/announce", {
        method: "POST",
        body: JSON.stringify({
          type: "delete",
          id: messageId,
          roomId,
          userId: auth.userId,
          branch: true,
          counterfactual: true,
        }),
      });
    }

    return json({
      ok: true,
      branchId: result.branchId,
      runId: result.runId,
      dryRun: result.dryRun,
      sideEffect: result.sideEffect,
      costWarning: result.costWarning,
      run: result.run,
      original: result.original,
    });
  }

  // Authenticated message delete endpoint: DELETE /messages/:id
  if (
    url.pathname.startsWith("/messages/") &&
    !url.pathname.endsWith("/reactions") &&
    request.method === "DELETE"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", {
        status: 401,
        headers: corsHeaders,
      });
    }

    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }

    const messageId = url.pathname.split("/")[2];
    if (!messageId) {
      return json({ error: "message id required" }, { status: 400 });
    }

    const { userId, projectId: authProjectId, roles } = auth;
    const hardDeleteRequested = url.searchParams.get("hard") === "true";
    const deleteBody = await request.json().catch(() => null);
    const operation = parseOperationDetails(deleteBody);
    if (operation.error) {
      return json({ error: operation.error }, { status: 400 });
    }
    const numericId = Number(messageId);
    const clientMessageId =
      typeof deleteBody?.clientMessageId === "string" && deleteBody.clientMessageId.trim()
        ? deleteBody.clientMessageId.trim()
        : typeof deleteBody?.operationMetadata?.clientMessageId === "string"
          ? String(deleteBody.operationMetadata.clientMessageId).trim()
          : "";
    const roomIdHint =
      typeof deleteBody?.roomId === "string" && deleteBody.roomId.trim()
        ? deleteBody.roomId.trim()
        : "";
    if (roomIdHint) {
      const { flushRoomMessageWalStub } = await import("../lib/message-d1-write-behind.js");
      await flushRoomMessageWalStub(env, roomIdHint, authProjectId).catch((err) =>
        logError("messages.delete_wal_flush_failed", err, requestLogCtx),
      );
    }

    async function loadDeletable() {
      if (Number.isFinite(numericId) && numericId > 0) {
        const byId = await env.DB.prepare(
          "SELECT id, room_id, user_id, content FROM messages WHERE id = ? AND project_id = ?",
        )
          .bind(numericId, authProjectId)
          .first();
        if (byId) return byId;
      }
      if (clientMessageId) {
        return env.DB.prepare(
          "SELECT id, room_id, user_id, content FROM messages WHERE project_id = ? AND client_message_id = ? ORDER BY id DESC LIMIT 1",
        )
          .bind(authProjectId, clientMessageId)
          .first();
      }
      return null;
    }

    let existing = await loadDeletable();
    if (!existing && roomIdHint) {
      existing = await loadDeletable();
    }

    if (!existing) {
      return json({ error: "message not found" }, { status: 404 });
    }
    // Audit fix P8: sibling message handlers require access to the message's
    // room; this path looked up id+project only, so a caller without access to
    // the room could soft-delete its messages.
    const allowed = await canAccessRoom(env, auth, existing.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const isAuthor = String(existing.user_id) === String(userId);
    const isPrivileged = hasAnyRole(roles, ["owner", "admin", "moderator"]);
    if (!isAuthor && !isPrivileged) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const now = new Date().toISOString();
    const persistId = existing.id;
    if (hardDeleteRequested) {
      // Hard-delete is reserved for admin/owner flows (e.g. GDPR requests).
      if (!hasAnyRole(roles, ["owner", "admin"])) {
        return json({ error: "forbidden_hard_delete_requires_admin" }, { status: 403 });
      }
      // B-6: cascade to dependent rows to prevent orphan FK-like state.
      await env.DB.batch([
        env.DB.prepare(
          "DELETE FROM message_reactions WHERE message_id = ? AND project_id = ?"
        ).bind(persistId, authProjectId),
        env.DB.prepare(
          "DELETE FROM message_mentions WHERE message_id = ? AND project_id = ?"
        ).bind(persistId, authProjectId),
        env.DB.prepare(
          "DELETE FROM attachments WHERE message_id = ? AND project_id = ?"
        ).bind(persistId, authProjectId),
        env.DB.prepare(
          "DELETE FROM message_deliveries WHERE message_id = ?"
        ).bind(persistId),
        env.DB.prepare(
          "DELETE FROM messages WHERE id = ? AND project_id = ?"
        ).bind(persistId, authProjectId),
      ]);
    } else {
      try {
        const updated = await env.DB.prepare(
          "UPDATE messages SET deleted_at = ?, content = ? WHERE id = ? AND project_id = ?",
        )
          .bind(now, "[deleted]", persistId, authProjectId)
          .run();
        if (Number(updated?.meta?.changes) === 0) {
          logError("messages.delete_update_zero_rows", new Error("zero_rows"), {
            ...requestLogCtx,
            persistId,
            authProjectId,
          });
        }
      } catch (err) {
        logError("messages.delete_update_failed", err, requestLogCtx);
        try {
          await env.DB.prepare(
            "UPDATE messages SET content = ? WHERE id = ? AND project_id = ?",
          )
            .bind("[deleted]", persistId, authProjectId)
            .run();
        } catch (fallbackErr) {
          logError("messages.delete_content_fallback_failed", fallbackErr, requestLogCtx);
          return json({ error: "delete_failed" }, { status: 500 });
        }
      }
    }

    const roomId = existing.room_id;
    try {
      await fanoutRoomInternal(env, authProjectId, roomId, "/announce", {
        method: "POST",
        body: JSON.stringify({
          type: "delete",
          id: Number(persistId),
          messageId: Number(persistId),
          roomId,
          userId: existing.user_id,
          hard: hardDeleteRequested,
          deletedAt: now,
          ...(operation.operation ? { operation: operation.operation } : {}),
        }),
      });
    } catch (err) {
      logError("messages.delete_fanout_failed", err, requestLogCtx);
    }

    return json({
      ok: true,
      hard: hardDeleteRequested,
      deletedAt: now,
      message: {
        id: Number(persistId),
        roomId,
        userId: existing.user_id,
        senderId: existing.user_id,
        content: hardDeleteRequested ? "" : "[deleted]",
        deletedAt: now,
        ...(operation.operation ? { operation: operation.operation } : {}),
      },
    });
  }

  const reactionSummaryMatch = url.pathname.match(/^\/messages\/(\d+)\/reactions\/summary$/);
  if (reactionSummaryMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(reactionSummaryMatch[1]);
    if (!Number.isFinite(messageId) || messageId < 1) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const existing = await env.DB.prepare(
      "SELECT room_id FROM messages WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!existing) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, existing.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const rows = await env.DB.prepare(
      "SELECT emoji, user_id FROM message_reactions WHERE project_id = ? AND message_id = ?",
    )
      .bind(auth.projectId, messageId)
      .all();
    return json(foldReactionSummary(messageId, rows.results || []));
  }

  const clientReactionsMatch = url.pathname.match(/^\/messages\/(\d+)\/reactions$/);
  if (clientReactionsMatch && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const messageId = Number(clientReactionsMatch[1]);
    if (!Number.isFinite(messageId) || messageId < 1) {
      return json({ error: "invalid message id" }, { status: 400 });
    }
    const existing = await env.DB.prepare(
      "SELECT room_id FROM messages WHERE id = ? AND project_id = ? LIMIT 1",
    )
      .bind(messageId, auth.projectId)
      .first();
    if (!existing) return json({ error: "message not found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, existing.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const forUser = String(url.searchParams.get("userId") || auth.userId || "").trim();
    const rows = await env.DB.prepare(
      "SELECT emoji, user_id FROM message_reactions WHERE project_id = ? AND message_id = ? AND user_id = ?",
    )
      .bind(auth.projectId, messageId, forUser)
      .all();
    const folded = foldReactionSummary(messageId, rows.results || []);
    const names = [...new Set((rows.results || []).map((row) => row.emoji).filter(Boolean))];
    return json({ userId: forUser, names, ...folded });
  }

  // Authenticated reactions endpoints:
  // POST /messages/:id/reactions  (add)
  // DELETE /messages/:id/reactions (remove)
  if (
    url.pathname.startsWith("/messages/") &&
    url.pathname.endsWith("/reactions") &&
    (request.method === "POST" || request.method === "DELETE")
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", {
        status: 401,
        headers: corsHeaders,
      });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }

    const parts = url.pathname.split("/");
    const messageId = parts[2];
    if (!messageId) {
      return json({ error: "message id required" }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const plan = planReactionMutation(request.method === "DELETE" ? "remove" : "add", {
      type: body?.type,
      name: body?.emoji ?? body?.name,
      count: body?.count,
    });
    if (plan.error) {
      return json({ error: plan.error }, { status: 400 });
    }
    let emoji = plan.name ? normalizeEmoji(plan.name) : "";
    if (emoji && !isValidEmoji(emoji)) {
      return json({ error: "invalid emoji" }, { status: 400 });
    }

    const { userId, projectId: authProjectId } = auth;

    // Need room id for reaction row + broadcast
    const existing = await env.DB.prepare(
      "SELECT room_id FROM messages WHERE id = ? AND project_id = ?"
    )
      .bind(messageId, authProjectId)
      .first();
    if (!existing) {
      return json({ error: "message not found" }, { status: 404 });
    }
    // Audit fix P9: reaction mutations must not land in a room the caller
    // cannot access (the two GET siblings above already gate on this).
    const allowed = await canAccessRoom(env, auth, existing.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const roomId = existing.room_id;
    const now = new Date().toISOString();
    await applyReactionPlan(
      env.DB,
      { projectId: authProjectId, messageId, roomId, userId, now, emoji },
      plan,
    );

    const op = request.method === "DELETE" ? "remove" : "add";

    // Broadcast reaction event to room via DO
    await fanoutRoomInternal(env, authProjectId, roomId, "/announce", {
      method: "POST",
      body: JSON.stringify({
        type: "reaction",
        roomId,
        userId,
        messageId,
        emoji,
        op,
      }),
    });

    return json({
      ok: true,
      reaction: {
        messageId,
        roomId,
        userId,
        emoji,
        op,
      },
    });
  }

  return null;
}
