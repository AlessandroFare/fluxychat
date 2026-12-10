/**
 * Split from worker fetch handler (original lines 2347-2973).
 * @returns {Promise<Response|null>}
 */
import { isAiConfigured } from "../lib/ai-chat-completion.js";
import { pickRouteDeps } from "./route-http-deps.js";
import { safeOutboundFetch } from "../lib/url-ssrf.js";
import { internalDoHeaders } from "../lib/room-shard.js";
import { resolveAdminContext } from "../lib/admin-route-context.js";
import { safeJsonParse, truncateForStorage } from "../lib/storage-utils.js";

export async function dispatchAdminSearchAutomationRoutes(request, url, h) {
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
    requireAdminAuth,
    projectId,
    canAccessRoom,
    processPendingWebhookDeliveries,
    escapeLike,
    canBypassRoomMembership,
    generateRoomSummaryAndAnnounce,
    canCreateTenantProjects,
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
    "requireAdminAuth",
    "projectId",
    "canAccessRoom",
    "processPendingWebhookDeliveries",
    "escapeLike",
    "canBypassRoomMembership",
    "generateRoomSummaryAndAnnounce",
    "canCreateTenantProjects",
    "writeAuditEvent",
  ]);


  // Admin: list recent reports
  if (url.pathname === "/admin/reports" && request.method === "GET") {
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (!hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const limit = Number(url.searchParams.get("limit") || "50");
    const rows = await env.DB.prepare(
      "SELECT id, project_id, room_id, user_id, action, reason, target_message_id, created_at FROM moderation_events WHERE project_id = ? AND action IN ('report', 'auto_flag') ORDER BY created_at DESC LIMIT ?"
    )
      .bind(adminAuth.projectId, limit)
      .all();
    return json({ reports: rows.results || [] });
  }

  if (url.pathname === "/admin/dsa-notices" && request.method === "GET") {
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const { isPlatformOperatorProject } = await import("../lib/hosted-saas-policy.js");
    if (!isPlatformOperatorProject(adminAuth.projectId, env)) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const limit = Math.min(100, Number(url.searchParams.get("limit") || "50"));
    const rows = env.DB
      ? await env.DB.prepare(
          `SELECT id, explanation, content_url, contact, share_token, status, created_at
           FROM dsa_notices ORDER BY created_at DESC LIMIT ?`,
        )
          .bind(limit)
          .all()
          .catch(() => ({ results: [] }))
      : { results: [] };
    return json({ notices: rows.results || [] }, { headers: corsHeaders });
  }

  const dsaCloseMatch = url.pathname.match(/^\/admin\/dsa-notices\/([^/]+)$/);
  if (dsaCloseMatch && request.method === "PATCH") {
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const { isPlatformOperatorProject } = await import("../lib/hosted-saas-policy.js");
    if (!isPlatformOperatorProject(adminAuth.projectId, env)) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const { parseDsaClose, dsaRestrictionEmail } = await import("../lib/dsa-notice.js");
    const body = await request.json().catch(() => ({}));
    const parsed = parseDsaClose(body);
    if (!parsed.ok) return json({ error: parsed.error }, { status: 400, headers: corsHeaders });
    const id = decodeURIComponent(dsaCloseMatch[1]);
    let row = null;
    if (env.DB) {
      row = await env.DB.prepare(`SELECT * FROM dsa_notices WHERE id = ?`).bind(id).first().catch(() => null);
      if (row) {
        await env.DB.prepare(
          `UPDATE dsa_notices SET status = ?, restriction_reason = ?, decided_at = datetime('now') WHERE id = ?`,
        )
          .bind(parsed.status, parsed.reason, id)
          .run()
          .catch(() => {});
      }
    }
    if (!row) return json({ error: "not_found" }, { status: 404, headers: corsHeaders });
    const mail = dsaRestrictionEmail({
      url: row.content_url,
      reason: parsed.reason,
      contact: row.contact,
    });
    return json({ ok: true, id, status: parsed.status, email: mail }, { headers: corsHeaders });
  }

  if (url.pathname === "/admin/audit/events" && request.method === "GET") {
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const limit = Math.min(200, Number(url.searchParams.get("limit") || "100"));
    const action = url.searchParams.get("action");
    let sql =
      "SELECT id, project_id, actor_user_id, actor_roles, action, target_type, target_id, trace_id, metadata_json, created_at FROM operational_audit_events WHERE project_id = ?";
    const params = [adminAuth.projectId];
    if (action) {
      sql += " AND action = ?";
      params.push(action);
    }
    sql += " ORDER BY created_at DESC LIMIT ?";
    params.push(limit);
    const rows = await env.DB.prepare(sql).bind(...params).all();
    return json({ events: rows.results || [] });
  }

  // Admin: list webhooks
  if (url.pathname === "/admin/webhooks" && request.method === "GET") {
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (!hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const rows = await env.DB.prepare(
      "SELECT id, project_id, url, event_types, created_at FROM webhooks WHERE project_id = ? ORDER BY created_at DESC"
    )
      .bind(adminAuth.projectId)
      .all();
    return json({ webhooks: rows.results || [] });
  }

  if (url.pathname === "/admin/alerts/rules" && request.method === "GET") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        logError("auth.jwt_verify_failed", err, requestLogCtx);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const rows = await env.DB.prepare(
        "SELECT id, project_id, metric_name, window_minutes, threshold_value, comparator, severity, cooldown_minutes, enabled, created_at, updated_at FROM operational_alert_rules WHERE project_id = ? ORDER BY created_at DESC LIMIT 1000" // perf: unbounded
      )
        .bind(adminAuth.projectId)
        .all();
      return json({ rules: rows.results || [] });
    }
  }

  if (url.pathname === "/admin/alerts/rules" && request.method === "POST") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        logError("auth.jwt_verify_failed", err, requestLogCtx);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const body = await request.json().catch(() => null);
      if (!body?.metricName || !body?.thresholdValue) {
        return json({ error: "metricName and thresholdValue required" }, { status: 400 });
      }
      const now = new Date().toISOString();
      const ruleId = body.id || crypto.randomUUID();
      // Audit fix A2-11: a client-supplied id must already belong to this
      // project — INSERT OR REPLACE on a foreign id would hijack the row.
      if (body.id) {
        const owner = await env.DB.prepare(
          "SELECT project_id FROM operational_alert_rules WHERE id = ?"
        )
          .bind(body.id)
          .first();
        if (owner && owner.project_id !== adminAuth.projectId) {
          return json({ error: "forbidden" }, { status: 403 });
        }
      }
      await env.DB.prepare(
        "INSERT OR REPLACE INTO operational_alert_rules (id, project_id, metric_name, window_minutes, threshold_value, comparator, severity, cooldown_minutes, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM operational_alert_rules WHERE id = ?), ?), ?)"
      )
        .bind(
          ruleId,
          adminAuth.projectId,
          body.metricName,
          Number(body.windowMinutes || 5),
          Number(body.thresholdValue),
          body.comparator || "gte",
          body.severity || "warning",
          Number(body.cooldownMinutes || 15),
          body.enabled === false ? 0 : 1,
          ruleId,
          now,
          now
        )
        .run();
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.alert_rule.upsert",
          targetType: "alert_rule",
          targetId: ruleId,
          traceId,
          metadata: {
            metricName: body.metricName,
            windowMinutes: Number(body.windowMinutes || 5),
            thresholdValue: Number(body.thresholdValue),
            comparator: body.comparator || "gte",
            severity: body.severity || "warning",
            cooldownMinutes: Number(body.cooldownMinutes || 15),
            enabled: body.enabled === false ? false : true,
          },
        }).catch(() => {})
      );
      return json({
        rule: {
          id: ruleId,
          projectId: adminAuth.projectId,
          metricName: body.metricName,
          windowMinutes: Number(body.windowMinutes || 5),
          thresholdValue: Number(body.thresholdValue),
          comparator: body.comparator || "gte",
          severity: body.severity || "warning",
          cooldownMinutes: Number(body.cooldownMinutes || 15),
          enabled: body.enabled === false ? 0 : 1,
          updatedAt: now,
        },
      });
    }
  }

  if (url.pathname === "/admin/webhooks/deliveries" && request.method === "GET") {
    // Owner/admin only (resolveAdminContext default roles): the list includes
    // the stored payload, so moderators and members never see it.
    const adminCtx = await resolveAdminContext(request, h);
    if (adminCtx.response) return adminCtx.response;
    const allowedStatuses = ["pending", "processing", "delivered", "failed", "cancelled"];
    const status = url.searchParams.get("status");
    if (status && !allowedStatuses.includes(status)) {
      return json({ error: "invalid_status", allowed: allowedStatuses }, { status: 400 });
    }
    const webhookId = url.searchParams.get("webhookId");
    const rawLimit = Number(url.searchParams.get("limit") || "100");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(200, Math.max(1, Math.trunc(rawLimit)))
      : 100;
    let sql =
      "SELECT id, webhook_id, webhook_url, event_type, status, attempt_count, next_attempt_at, last_http_status, last_error, delivered_at, created_at, updated_at, payload FROM webhook_deliveries WHERE project_id = ?";
    const params = [adminCtx.projectId];
    if (status) {
      sql += " AND status = ?";
      params.push(status);
    }
    if (webhookId) {
      sql += " AND webhook_id = ?";
      params.push(webhookId);
    }
    sql += " ORDER BY created_at DESC LIMIT ?";
    params.push(limit);
    const rows = await adminCtx.env.DB.prepare(sql).bind(...params).all();
    const deliveries = (rows.results || []).map((row) => ({
      id: row.id,
      webhookId: row.webhook_id,
      webhookUrl: row.webhook_url,
      eventType: row.event_type,
      status: row.status,
      attemptCount: row.attempt_count,
      nextAttemptAt: row.next_attempt_at,
      lastHttpStatus: row.last_http_status,
      lastError: truncateForStorage(row.last_error),
      deliveredAt: row.delivered_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      // Payload is stored in clear in webhook_deliveries.payload. Honest null
      // when a row has none; unparsable stored text is returned as-is.
      payload: row.payload ? (safeJsonParse(row.payload) ?? row.payload) : null,
    }));
    return json({ deliveries });
  }

  // Webhooks dashboard summary (Area 5.4): one row per webhook with
  // last delivery status and a consecutive-failure count for the badge.
  if (url.pathname === "/admin/webhooks/summary" && request.method === "GET") {
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (requireAdminAuth && !hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    // Per-webhook aggregate. SQLite has no window functions in older
    // versions; we read the last 50 deliveries per webhook and
    // compute the consecutive failure count in JS. The cardinality is
    // small (typically < 100 webhooks per project) so this is fine.
    const rows = await env.DB.prepare(
      `SELECT w.id AS webhook_id, w.url, w.event_types, w.created_at AS webhook_created_at,
              d.id AS delivery_id, d.status, d.last_http_status, d.last_error, d.delivered_at, d.created_at AS delivery_created_at
       FROM webhooks w
       LEFT JOIN webhook_deliveries d ON d.id = (
         SELECT id FROM webhook_deliveries
         WHERE webhook_id = w.id
         ORDER BY created_at DESC LIMIT 1
       )
       WHERE w.project_id = ?
       ORDER BY w.created_at DESC`
    )
      .bind(adminAuth.projectId)
      .all();
    const ids = (rows.results || []).map((r) => r.webhook_id);
    let failureCounts = new Map();
    if (ids.length) {
      const placeholders = ids.map(() => "?").join(",");
      const recent = await env.DB.prepare(
        `SELECT webhook_id, status FROM webhook_deliveries
         WHERE project_id = ? AND webhook_id IN (${placeholders})
         ORDER BY created_at DESC LIMIT ?`
      )
        .bind(adminAuth.projectId, ...ids, ids.length * 50)
        .all();
      // Audit fix A2-25: keep counting consecutive failures per webhook and
      // stop only at the first delivered row (the old `has()` guard capped the
      // streak at 1 and counted failures that preceded a delivery).
      const streakClosed = new Set();
      for (const r of recent.results || []) {
        if (streakClosed.has(r.webhook_id)) continue;
        if (r.status === "failed" || r.status === "cancelled") {
          failureCounts.set(r.webhook_id, (failureCounts.get(r.webhook_id) || 0) + 1);
        } else if (r.status === "delivered") {
          streakClosed.add(r.webhook_id);
        }
      }
    }
    const summary = (rows.results || []).map((r) => ({
      webhookId: r.webhook_id,
      url: r.url,
      eventTypes: r.event_types,
      webhookCreatedAt: r.webhook_created_at,
      lastDelivery: r.delivery_id
        ? {
            id: r.delivery_id,
            status: r.status,
            lastHttpStatus: r.last_http_status,
            lastError: r.last_error,
            deliveredAt: r.delivered_at,
            createdAt: r.delivery_created_at,
          }
        : null,
      consecutiveFailures: failureCounts.get(r.webhook_id) || 0,
    }));
    return json({ webhooks: summary });
  }

  if (
    url.pathname.startsWith("/admin/webhooks/deliveries/") &&
    url.pathname.endsWith("/replay") &&
    request.method === "POST"
  ) {
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (requireAdminAuth && !hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const parts = url.pathname.split("/");
    const deliveryId = parts[4];
    if (!deliveryId) {
      return json({ error: "delivery id required" }, { status: 400 });
    }
    const now = new Date().toISOString();
    if (requireAdminAuth) {
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.webhook_delivery.replay",
          targetType: "webhook_delivery",
          targetId: deliveryId,
          traceId,
          metadata: {},
        }).catch(() => {})
      );
    }
    const res = await env.DB.prepare(
      "UPDATE webhook_deliveries SET status = 'pending', attempt_count = 0, next_attempt_at = ?, last_http_status = NULL, last_error = NULL, delivered_at = NULL, updated_at = ? WHERE id = ? AND project_id = ?"
    )
      .bind(now, now, deliveryId, adminAuth.projectId)
      .run();
    if (!res.meta?.changes) {
      return json({ error: "delivery not found" }, { status: 404 });
    }
    ctx.waitUntil(
      processPendingWebhookDeliveries(env).catch((err) =>
        console.error("webhook replay processing error", err)
      )
    );
    return json({ ok: true, deliveryId, replayScheduledAt: now });
  }

  // Resend: queue the stored payload again under the same delivery id. Unlike
  // the legacy replay above, resend refuses in-flight and GDPR-cancelled rows
  // (their payload was redacted) and records the previous attempt count.
  const resendMatch = url.pathname.match(
    /^\/admin\/webhooks\/deliveries\/([^/]+)\/resend$/,
  );
  if (resendMatch && request.method === "POST") {
    const adminCtx = await resolveAdminContext(request, h);
    if (adminCtx.response) return adminCtx.response;
    const deliveryId = decodeURIComponent(resendMatch[1]);
    const adminEnv = adminCtx.env;
    const existing = await adminEnv.DB.prepare(
      "SELECT id, webhook_id, event_type, status, attempt_count, payload FROM webhook_deliveries WHERE id = ? AND project_id = ?"
    )
      .bind(deliveryId, adminCtx.projectId)
      .first();
    if (!existing) {
      return json({ error: "delivery not found" }, { status: 404 });
    }
    if (existing.status === "processing") {
      return json({ error: "delivery_inflight" }, { status: 409 });
    }
    if (existing.status === "cancelled") {
      return json({ error: "delivery_cancelled" }, { status: 409 });
    }
    if (!existing.payload) {
      return json({ error: "payload_unavailable" }, { status: 409 });
    }
    const previousStatus = existing.status;
    const previousAttemptCount = Number(existing.attempt_count || 0);
    const now = new Date().toISOString();
    const res = await adminEnv.DB.prepare(
      "UPDATE webhook_deliveries SET status = 'pending', attempt_count = 0, next_attempt_at = ?, last_http_status = NULL, last_error = NULL, delivered_at = NULL, updated_at = ? WHERE id = ? AND project_id = ? AND status IN ('pending', 'failed', 'delivered')"
    )
      .bind(now, now, deliveryId, adminCtx.projectId)
      .run();
    if (!res.meta?.changes) {
      return json({ error: "delivery_not_resendable" }, { status: 409 });
    }
    if (typeof writeAuditEvent === "function") {
      const auditPromise = writeAuditEvent(adminEnv, {
        projectId: adminCtx.projectId,
        actorUserId: adminCtx.userId,
        actorRoles: adminCtx.roles,
        action: "admin.webhook_delivery.resend",
        targetType: "webhook_delivery",
        targetId: deliveryId,
        traceId,
        metadata: {
          webhookId: existing.webhook_id,
          eventType: existing.event_type,
          previousStatus,
          previousAttemptCount,
        },
      }).catch(() => {});
      if (typeof ctx?.waitUntil === "function") ctx.waitUntil(auditPromise);
    }
    if (typeof ctx?.waitUntil === "function") {
      ctx.waitUntil(
        processPendingWebhookDeliveries(adminEnv).catch((err) =>
          logError("webhooks.resend_processing_error", err, requestLogCtx)
        )
      );
    }
    return json({
      ok: true,
      deliveryId,
      status: "pending",
      scheduledAt: now,
      previousStatus,
      previousAttemptCount,
    });
  }

  // Message search
  if (url.pathname === "/search/messages" && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) return null;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return json({ error: "Unauthorized" }, { status: 401 });
    }
    const roomId = url.searchParams.get("roomId");
    const query = url.searchParams.get("q");
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || "50"), 1), 200);

    if (!query) return json({ error: "q required" }, { status: 400 });

    if (roomId) {
      const canAccess = await canAccessRoom(env, auth, roomId);
      if (!canAccess) {
        return json({ error: "forbidden" }, { status: 403 });
      }
    }

    const { messageVisibilitySql } = await import("../lib/message-visibility.js");
    const vis = messageVisibilitySql(auth.userId);
    let sql;
    const params = [`%${escapeLike(query)}%`];
    if (roomId) {
      sql =
        `SELECT id, room_id, user_id, content, created_at FROM messages WHERE deleted_at IS NULL AND content LIKE ? ESCAPE '\\' AND room_id = ? AND project_id = ?${vis.sql} ORDER BY created_at DESC LIMIT ?`;
      params.push(roomId, auth.projectId, ...vis.binds, limit);
    } else if (canBypassRoomMembership(auth.roles)) {
      sql =
        `SELECT id, room_id, user_id, content, created_at FROM messages WHERE deleted_at IS NULL AND content LIKE ? ESCAPE '\\' AND project_id = ?${vis.sql} ORDER BY created_at DESC LIMIT ?`;
      params.push(auth.projectId, ...vis.binds, limit);
    } else {
      sql =
        `SELECT id, room_id, user_id, content, created_at FROM messages WHERE deleted_at IS NULL AND content LIKE ? ESCAPE '\\' AND project_id = ? AND room_id IN (SELECT room_id FROM room_members WHERE user_id = ?)${vis.sql} ORDER BY created_at DESC LIMIT ?`;
      params.push(auth.projectId, auth.userId, ...vis.binds, limit);
    }

    try {
      const result = await env.DB.prepare(sql).bind(...params).all();
      return json({ messages: result.results || [] });
    } catch (err) {
      logError("search.messages_failed", err, requestLogCtx);
      return json({ error: "Search query failed" }, { status: 500 });
    }
  }

  // Conversation search by keyword
  if (
    url.pathname === "/search/conversations" &&
    request.method === "GET"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const query = url.searchParams.get("q");
    const limit = Number(url.searchParams.get("limit") || "20");
    if (!query) return json({ error: "q required" }, { status: 400 });

    const sql = canBypassRoomMembership(auth.roles)
      ? `
      SELECT room_id, COUNT(*) as matches, MAX(created_at) as lastMessage
      FROM messages
      WHERE project_id = ? AND content LIKE ? ESCAPE '\\'
        AND deleted_at IS NULL
      GROUP BY room_id
      ORDER BY lastMessage DESC
      LIMIT ?
    `
      : `
      SELECT room_id, COUNT(*) as matches, MAX(created_at) as lastMessage
      FROM messages
      WHERE project_id = ? AND content LIKE ? ESCAPE '\\'
        AND deleted_at IS NULL
        AND room_id IN (SELECT room_id FROM room_members WHERE user_id = ?)
      GROUP BY room_id
      ORDER BY lastMessage DESC
      LIMIT ?
    `;

    const result = canBypassRoomMembership(auth.roles)
      ? await env.DB.prepare(sql)
          .bind(auth.projectId, `%${escapeLike(query)}%`, limit)
          .all()
      : await env.DB.prepare(sql)
          .bind(auth.projectId, `%${escapeLike(query)}%`, auth.userId, limit)
          .all();

    return json({ rooms: result.results || [] });
  }

  // Admin mute/ban endpoints
  if (url.pathname === "/admin/mute" && request.method === "POST") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const body = await request.json().catch(() => null);
      if (!body || !body.roomId || !body.userId) {
        return json({ error: "roomId and userId required" }, { status: 400 });
      }
      const durationSeconds = Number(body.durationSeconds);
      // Audit fix A2-24: a non-numeric duration used to make toISOString()
      // throw (500) and the mute was never recorded — treat it as permanent.
      const expiresAt =
        Number.isFinite(durationSeconds) && durationSeconds > 0
          ? new Date(Date.now() + durationSeconds * 1000).toISOString()
          : null;
      await env.DB.prepare(
        "INSERT INTO moderation_events (project_id, room_id, user_id, action, reason, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          adminAuth.projectId,
          body.roomId,
          body.userId,
          "mute",
          body.reason || "manual_mute",
          expiresAt,
          new Date().toISOString()
        )
        .run();
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.mute",
          targetType: "user",
          targetId: body.userId,
          traceId,
          metadata: { roomId: body.roomId, expiresAt, reason: body.reason || null },
        }).catch(() => {})
      );
      return json({ ok: true, expiresAt });
    }
  }

  if (url.pathname === "/admin/ban" && request.method === "POST") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const body = await request.json().catch(() => null);
      if (!body || !body.roomId || !body.userId) {
        return json({ error: "roomId and userId required" }, { status: 400 });
      }
      await env.DB.prepare(
        "INSERT INTO moderation_events (project_id, room_id, user_id, action, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(
          adminAuth.projectId,
          body.roomId,
          body.userId,
          "ban",
          body.reason || "manual_ban",
          new Date().toISOString()
        )
        .run();
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.ban",
          targetType: "user",
          targetId: body.userId,
          traceId,
          metadata: { roomId: body.roomId, reason: body.reason || null },
        }).catch(() => {})
      );
      return json({ ok: true });
    }
  }

  if (url.pathname === "/admin/unmute" && request.method === "POST") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const body = await request.json().catch(() => null);
      if (!body || !body.roomId || !body.userId) {
        return json({ error: "roomId and userId required" }, { status: 400 });
      }
      await env.DB.prepare(
        "INSERT INTO moderation_events (project_id, room_id, user_id, action, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(
          adminAuth.projectId,
          body.roomId,
          body.userId,
          "unmute",
          body.reason || "manual_unmute",
          new Date().toISOString()
        )
        .run();
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.unmute",
          targetType: "user",
          targetId: body.userId,
          traceId,
          metadata: { roomId: body.roomId, reason: body.reason || null },
        }).catch(() => {})
      );
      return json({ ok: true });
    }
  }

  if (url.pathname === "/admin/unban" && request.method === "POST") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const body = await request.json().catch(() => null);
      if (!body || !body.roomId || !body.userId) {
        return json({ error: "roomId and userId required" }, { status: 400 });
      }
      await env.DB.prepare(
        "INSERT INTO moderation_events (project_id, room_id, user_id, action, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(
          adminAuth.projectId,
          body.roomId,
          body.userId,
          "unban",
          body.reason || "manual_unban",
          new Date().toISOString()
        )
        .run();
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.unban",
          targetType: "user",
          targetId: body.userId,
          traceId,
          metadata: { roomId: body.roomId, reason: body.reason || null },
        }).catch(() => {})
      );
      return json({ ok: true });
    }
  }

  if (url.pathname === "/admin/announcement" && request.method === "POST") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin", "moderator"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const body = await request.json().catch(() => null);
      if (!body || !body.roomId || !body.content) {
        return json({ error: "roomId and content required" }, { status: 400 });
      }
      // Audit fix A2-3: announcements fan out into body.roomId — the caller
      // must access that room (canAccessRoom is project-scoped).
      const canAccess = await canAccessRoom(env, adminAuth, body.roomId);
      if (!canAccess) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const id = env.ROOM.idFromName(body.roomId);
      const stub = env.ROOM.get(id);
      await stub.fetch("https://internal/announce", {
        method: "POST",
        headers: internalDoHeaders(env),
        body: JSON.stringify({
          content: body.content,
          userId: body.userId || "system",
        }),
      });
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.announcement",
          targetType: "room",
          targetId: body.roomId,
          traceId,
          metadata: { contentLength: String(body.content).length },
        }).catch(() => {})
      );
      return json({ ok: true });
    }
  }

  if (url.pathname === "/automation/trigger" && request.method === "POST") {
    // Require authentication — this endpoint writes to the DB and can trigger AI summaries.
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const body = await request.json().catch(() => null);
    if (!body || !body.eventType) {
      return json({ error: "eventType required" }, { status: 400 });
    }
    const createdAt = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO automation_events (project_id, event_type, room_id, payload, created_at) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(
        auth.projectId,
        body.eventType,
        body.roomId || null,
        JSON.stringify(body.payload || {}),
        createdAt
      )
      .run();

    if (env.AUTOMATION_WEBHOOK_URL) {
      ctx.waitUntil(
        safeOutboundFetch(env.AUTOMATION_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventType: body.eventType,
            roomId: body.roomId,
            payload: body.payload || {},
            createdAt,
          }),
        }).catch(() => {})
      );
    }

    if (body.eventType === "room_summary" && body.roomId && isAiConfigured(env)) {
      ctx.waitUntil(
        generateRoomSummaryAndAnnounce(env, auth.projectId, body.roomId).catch(
          (err) => console.error("AI summary error", err)
        )
      );
    }

    return json({ ok: true });
  }

  return null;
}

