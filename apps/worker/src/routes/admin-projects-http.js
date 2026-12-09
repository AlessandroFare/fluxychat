/**
 * Split from worker fetch handler (original lines 3629-3738).
 * @returns {Promise<Response|null>}
 */
import { pickRouteDeps } from "./route-http-deps.js";
import { hostedTenantPlanMutationForbidden, isPlatformOperatorProject } from "../lib/hosted-saas-policy.js";

// Upsert by primary key: a plan change must never drop stripe_customer_id /
// stripe_subscription_id (billing portal and Stripe webhook routing depend on them)
// and keeps billing_status unless the request body explicitly overrides it.
// Binds: project_id, plan_name, billing override|null, msg/agent/webhook limits,
// pricing_version, updated_at, project_id (created_at lookup), created_at fallback,
// billing override|null.
export const PROJECT_PLAN_UPSERT_SQL =
  "INSERT INTO project_plans (project_id, plan_name, billing_status, message_limit_monthly, agent_invoke_limit_monthly, webhook_delivery_limit_monthly, pricing_version, manually_overridden, updated_at, created_at) VALUES (?, ?, COALESCE(?, 'manual'), ?, ?, ?, ?, 0, ?, COALESCE((SELECT created_at FROM project_plans WHERE project_id = ?), ?)) ON CONFLICT(project_id) DO UPDATE SET plan_name = excluded.plan_name, billing_status = COALESCE(?, project_plans.billing_status), message_limit_monthly = excluded.message_limit_monthly, agent_invoke_limit_monthly = excluded.agent_invoke_limit_monthly, webhook_delivery_limit_monthly = excluded.webhook_delivery_limit_monthly, pricing_version = excluded.pricing_version, manually_overridden = 0, updated_at = excluded.updated_at";
import { normalizePlanName, planLimitsForTier } from "../lib/plan-tier-limits.js";
import { parseHostedOverlayBody } from "@fluxy-chat/config";

export async function dispatchAdminProjectsRoutes(request, url, h) {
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
    getProjectPlan,
    getDefaultQuotaLimit,
    listProjectsForAdmin,
    insertNewProject,
    canCreateTenantProjects,
    tenantScopeForbidden,
    writeAuditEvent,
    hashApiKey,
    signJwtHs256,
    validateRoles,
    isValidId,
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
    "getProjectPlan",
    "getDefaultQuotaLimit",
    "listProjectsForAdmin",
    "insertNewProject",
    "canCreateTenantProjects",
    "tenantScopeForbidden",
    "writeAuditEvent",
    "hashApiKey",
    "signJwtHs256",
    "validateRoles",
    "isValidId",
  ]);


  if (url.pathname === "/admin/member-token" && request.method === "POST") {
    if (!requireAdminAuth) {
      return json({ error: "not_available" }, { status: 404 });
    }
    const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!adminAuth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body?.userId || !isValidId(body.userId)) {
      return json(
        { error: "userId required: must be 1-128 chars, alphanumeric with _ -" },
        { status: 400 },
      );
    }

    const rolesValidation = validateRoles(body.roles ?? ["member"]);
    if (!rolesValidation.valid) {
      return json({ error: rolesValidation.error || "invalid roles" }, { status: 400 });
    }
    const roles = rolesValidation.roles;
    const elevated = ["owner", "admin", "moderator", "mod"];
    if (roles.some((role) => elevated.includes(role))) {
      // Audit multi-tenant: allow the platform operator to mint elevated
      // tokens for a target tenant project (used by the connect flow).
      if (!body.projectId || !isPlatformOperatorProject(adminAuth.projectId, env)) {
        return json({ error: "cannot mint elevated roles via this endpoint" }, { status: 403 });
      }
    }

    const ttlSeconds = Math.max(60, Math.min(Number(body.ttlSeconds || 3600), 86_400));
    const targetProjectId = body.projectId || adminAuth.projectId;
    // Audit P0: same tenant scope as the sibling admin routes. Without it a
    // tenant admin could mint a JWT signed with another project's secret.
    const scopeErr = tenantScopeForbidden(adminAuth, targetProjectId, env);
    if (scopeErr) return scopeErr;
    const row = await env.DB.prepare(
      "SELECT jwt_secret FROM project_secrets WHERE project_id = ?",
    )
      .bind(targetProjectId)
      .first();
    if (!row?.jwt_secret) {
      return json({ error: "project secret not configured" }, { status: 400 });
    }

    const token = await signJwtHs256(row.jwt_secret, {
      sub: body.userId,
      tid: targetProjectId,
      roles,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    });

    return json({
      token,
      expiresIn: ttlSeconds,
      claims: { sub: body.userId, tid: targetProjectId, roles },
    });
  }

  if (url.pathname === "/admin/projects" && request.method === "GET") {
    let adminAuth = null;
    if (requireAdminAuth) {
      adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
    }
    const rows = await listProjectsForAdmin(env, adminAuth);
    const projects = await Promise.all(
      rows.map(async (project) => ({
        ...project,
        plan: await getProjectPlan(env, project.id),
      })),
    );
    return json({ projects });
  }

  if (url.pathname === "/admin/projects" && request.method === "POST") {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      if (!canCreateTenantProjects(adminAuth, env)) {
        return json(
          {
            error: "forbidden",
            reason: "tenant_cannot_create_projects",
            message: "Use the hosted console to provision your tenant.",
          },
          { status: 403 },
        );
      }
      const body = await request.json().catch(() => null);
      if (!body || !body.name) {
        return json({ error: "name required" }, { status: 400 });
      }
      const project = await insertNewProject(env, ctx, body.name, {
        audit: { adminAuth, traceId },
        requestLogCtx,
      });
      return json({ project });
    }
  }

  if (
    url.pathname.startsWith("/admin/projects/") &&
    url.pathname.endsWith("/plan") &&
    request.method === "POST"
  ) {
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
      const planDeny = hostedTenantPlanMutationForbidden(adminAuth, env);
      if (planDeny) {
        return json(
          {
            error: planDeny.error,
            reason: planDeny.reason,
            message: planDeny.message,
          },
          { status: planDeny.status },
        );
      }
      const targetProjectId = url.pathname.split("/")[3];
      const scopeErr = tenantScopeForbidden(adminAuth, targetProjectId, env);
      if (scopeErr) return scopeErr;
      const body = await request.json().catch(() => null);
      if (!targetProjectId || !body?.planName) {
        return json({ error: "project id and planName required" }, { status: 400 });
      }
      const planName = normalizePlanName(body.planName);
      const limits = planLimitsForTier(env, planName);
      const now = new Date().toISOString();
      await env.DB.prepare(PROJECT_PLAN_UPSERT_SQL)
        .bind(
          targetProjectId,
          planName,
          body.billingStatus || null,
          limits.messageLimitMonthly,
          limits.agentInvokeLimitMonthly,
          limits.webhookDeliveryLimitMonthly,
          body.pricingVersion || env.DEFAULT_PRICING_VERSION || "v1",
          now,
          targetProjectId,
          now,
          body.billingStatus || null
        )
        .run();
      const plan = await getProjectPlan(env, targetProjectId);
      return json({ plan });
    }
  }

  const projectPathMatch = url.pathname.match(/^\/admin\/projects\/([^/]+)$/);
  if (projectPathMatch && request.method === "PATCH") {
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
      const targetProjectId = projectPathMatch[1];
      const scopeErr = tenantScopeForbidden(adminAuth, targetProjectId, env);
      if (scopeErr) {
        return json(
          { error: scopeErr.error, reason: scopeErr.reason },
          { status: scopeErr.status },
        );
      }
      const body = await request.json().catch(() => null);
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      if (!name) {
        return json({ error: "name required" }, { status: 400 });
      }
      const existing = await env.DB.prepare(
        "SELECT id, name, created_at FROM projects WHERE id = ? LIMIT 1",
      )
        .bind(targetProjectId)
        .first();
      if (!existing) {
        return json({ error: "project not found" }, { status: 404 });
      }
      const now = new Date().toISOString();
      await env.DB.prepare("UPDATE projects SET name = ? WHERE id = ?")
        .bind(name, targetProjectId)
        .run();
      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.project.rename",
          targetType: "project",
          targetId: targetProjectId,
          traceId,
          metadata: { previousName: existing.name, name },
        }).catch(() => {}),
      );
      const plan = await getProjectPlan(env, targetProjectId);
      return json({
        project: {
          id: targetProjectId,
          name,
          created_at: existing.created_at,
          plan,
        },
      });
    }
  }

  if (
    url.pathname.startsWith("/admin/projects/") &&
    url.pathname.endsWith("/keys/rotate") &&
    request.method === "POST"
  ) {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch((err) => {
        if (err instanceof Response) throw err;
        console.error("JWT verify error", err);
        return null;
      });
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }

      const parts = url.pathname.split("/");
      const targetProjectId = parts[3];
      if (!targetProjectId) {
        return json({ error: "project id required" }, { status: 400 });
      }
      const scopeErr = tenantScopeForbidden(adminAuth, targetProjectId, env);
      if (scopeErr) return scopeErr;

      const project = await env.DB.prepare(
        "SELECT id FROM projects WHERE id = ? LIMIT 1"
      )
        .bind(targetProjectId)
        .first();
      if (!project) {
        return json({ error: "project not found" }, { status: 404 });
      }

      const now = new Date().toISOString();
      const apiKey = `fc_${crypto.randomUUID().replace(/-/g, "")}`;
      const keyPrefix = apiKey.slice(0, 8);
      const keyHash = await hashApiKey(apiKey, env);

      await env.DB.batch([
        // Audit #28: new secret-key rows are stored with an opaque UUID id, so
        // revoke-before-rotate matches fc_ rows by key_prefix (and legacy
        // plaintext-id rows via id) instead of assuming id == plaintext key.
        env.DB.prepare(
          "UPDATE api_keys SET revoked_at = ? WHERE project_id = ? AND revoked_at IS NULL AND (key_prefix LIKE 'fc_%' OR id LIKE 'fc_%')"
        ).bind(now, targetProjectId),
        env.DB.prepare(
          "INSERT INTO api_keys (id, project_id, key_prefix, key_hash, key_hmac, created_at) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), targetProjectId, keyPrefix, keyHash, keyHash, now),
      ]);

      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: adminAuth.projectId,
          actorUserId: adminAuth.userId,
          actorRoles: adminAuth.roles,
          action: "admin.api_key.rotate",
          targetType: "project",
          targetId: targetProjectId,
          traceId,
          metadata: { keyPrefix },
        }).catch(() => {})
      );

      return json({
        key: {
          projectId: targetProjectId,
          apiKey,
          keyPrefix,
          rotatedAt: now,
        },
      });
    }
  }

  if (
    url.pathname.startsWith("/admin/projects/") &&
    url.pathname.endsWith("/publishable-key") &&
    (request.method === "GET" || request.method === "POST")
  ) {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch(() => null);
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const parts = url.pathname.split("/");
      const targetProjectId = parts[3];
      if (!targetProjectId) return json({ error: "project id required" }, { status: 400 });
      const scopeErr = tenantScopeForbidden(adminAuth, targetProjectId, env);
      if (scopeErr) return scopeErr;

      const now = new Date().toISOString();
      if (request.method === "GET") {
        const existing = await env.DB.prepare(
          "SELECT id, key_prefix FROM api_keys WHERE project_id = ? AND revoked_at IS NULL AND id LIKE 'pk_%' ORDER BY created_at DESC LIMIT 1",
        )
          .bind(targetProjectId)
          .first();
        if (!existing?.id) return json({ error: "not_found" }, { status: 404 });
        return json({
          key: {
            projectId: targetProjectId,
            publishableKey: existing.id,
            keyPrefix: existing.key_prefix,
          },
        });
      }

      const publishableKey = `pk_${crypto.randomUUID().replace(/-/g, "")}`;
      const pkPrefix = publishableKey.slice(0, 8);
      const pkHash = await hashApiKey(publishableKey, env);
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE api_keys SET revoked_at = ? WHERE project_id = ? AND revoked_at IS NULL AND id LIKE 'pk_%'",
        ).bind(now, targetProjectId),
        // pk_ ids stay recoverable by design (public browser-side identifier;
        // audit #28 covers only the secret fc_ key — see worker.js insertNewProject).
        env.DB.prepare(
          "INSERT INTO api_keys (id, project_id, key_prefix, key_hash, key_hmac, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        ).bind(publishableKey, targetProjectId, pkPrefix, pkHash, pkHash, now),
      ]);
      return json({
        key: { projectId: targetProjectId, publishableKey, keyPrefix: pkPrefix, rotatedAt: now },
      });
    }
  }

  if (
    url.pathname.startsWith("/admin/projects/") &&
    url.pathname.endsWith("/publish-config") &&
    (request.method === "GET" || request.method === "PUT")
  ) {
    if (requireAdminAuth) {
      const adminAuth = await verifyJwtAndGetContext(request, env).catch(() => null);
      if (!adminAuth) {
        return new Response("Unauthorized", { status: 401, headers: corsHeaders });
      }
      if (!hasAnyRole(adminAuth.roles, ["owner", "admin"])) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      const parts = url.pathname.split("/");
      const targetProjectId = parts[3];
      if (!targetProjectId) return json({ error: "project id required" }, { status: 400 });
      const scopeErr = tenantScopeForbidden(adminAuth, targetProjectId, env);
      if (scopeErr) return scopeErr;

      if (request.method === "GET") {
        const row = await env.DB.prepare(
          "SELECT deny_substrings, guest_can_publish, iot_auto_agent_id, rooms_json, updated_at FROM project_publish_config WHERE project_id = ? LIMIT 1",
        )
          .bind(targetProjectId)
          .first()
          .catch(async () =>
            env.DB.prepare(
              "SELECT deny_substrings, guest_can_publish, iot_auto_agent_id, updated_at FROM project_publish_config WHERE project_id = ? LIMIT 1",
            )
              .bind(targetProjectId)
              .first(),
          );
        let deny = [];
        try {
          deny = JSON.parse(row?.deny_substrings || "[]");
        } catch {
          deny = [];
        }
        let rooms = {};
        try {
          rooms = JSON.parse(row?.rooms_json || "{}");
        } catch {
          rooms = {};
        }
        return json({
          projectId: targetProjectId,
          denySubstrings: Array.isArray(deny) ? deny : [],
          guestCanPublish: row ? row.guest_can_publish !== 0 : true,
          iotAutoAgentId: row?.iot_auto_agent_id ?? null,
          rooms: rooms && typeof rooms === "object" && !Array.isArray(rooms) ? rooms : {},
          updatedAt: row?.updated_at ?? null,
        });
      }

      const body = await request.json().catch(() => ({}));
      const overlay = parseHostedOverlayBody(body);
      const denySubstrings = overlay.denySubstrings ?? [];
      const guestCanPublish = overlay.guestCanPublish === false ? 0 : 1;
      const iotAutoAgentId = overlay.iotAutoAgentId ?? null;
      let roomsJson = JSON.stringify(overlay.rooms ?? {});
      if (body.rooms === undefined) {
        const existing = await env.DB.prepare(
          "SELECT rooms_json FROM project_publish_config WHERE project_id = ? LIMIT 1",
        )
          .bind(targetProjectId)
          .first()
          .catch(() => null);
        if (existing?.rooms_json) roomsJson = existing.rooms_json;
      }
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO project_publish_config (project_id, deny_substrings, guest_can_publish, iot_auto_agent_id, rooms_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           deny_substrings = excluded.deny_substrings,
           guest_can_publish = excluded.guest_can_publish,
           iot_auto_agent_id = excluded.iot_auto_agent_id,
           rooms_json = excluded.rooms_json,
           updated_at = excluded.updated_at`,
      )
        .bind(targetProjectId, JSON.stringify(denySubstrings), guestCanPublish, iotAutoAgentId, roomsJson, now)
        .run();
      let rooms = {};
      try {
        rooms = JSON.parse(roomsJson || "{}");
      } catch {
        rooms = {};
      }
      return json({
        projectId: targetProjectId,
        denySubstrings,
        guestCanPublish: guestCanPublish === 1,
        iotAutoAgentId,
        rooms,
        updatedAt: now,
      });
    }
  }

  return null;
}
