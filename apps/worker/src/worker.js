// fluxychat Cloudflare Worker
// - WebSocket endpoint for rooms using Durable Objects
// - D1 for message persistence
// Domain libs: ./lib/*; HTTP: ./routes/*-http.js (incl. billing-stripe-http.js ? lib/stripe-billing.js).

import { timingSafeEqual } from "./lib/crypto-timing.js";
import {
  monthKeyUtc,
  getDefaultQuotaLimit,
  getProjectPlan,
  checkAndConsumeProjectQuota,
} from "./lib/project-plan-quota.js";
import { planLimitsForTier } from "./lib/plan-tier-limits.js";
import { sanitizeMessageAttachments } from "./lib/message-attachments-sanitize.js";
import {
  isHostedMultiTenantMode,
  isPlatformOperatorProject,
  canCreateTenantProjects as canCreateTenantProjectsPolicy,
  tenantScopeForbidden as tenantScopeDenied,
} from "./lib/hosted-saas-policy.js";
import {
  encryptWebhookSecret,
  getWebhookEncryptionKey,
  resolveWebhookSigningSecret,
  signWebhookPayload,
  webhookRequiresSigningSecret,
} from "./lib/webhook-signing.js";
import { dispatchPublicRoutes } from "./routes/public-http.js";
import { dispatchWorkerHttpRoutes } from "./lib/worker-route-dispatch.js";
import { appendRoomAuditChainEvent } from "./lib/audit-chain.js";
import { maybeHandleDevProvision } from "./routes/dev-provision-http.js";
import { resolveProjectId } from "./lib/resolve-project-id.js";
import { provisionBuiltinAgents } from "./lib/provision-builtin-agents.js";
import { hashApiKey } from "./lib/api-key-hash.js";
import { base64urlEncode, isReadOnlyAuth } from "./lib/jwt-auth.js";
import { listLlmProvidersForApi } from "./lib/llm-providers.js";
import { createAgentStreamHooks } from "./lib/room-stream.js";
import {
  mapBotRowToAgent,
  upsertAgentFromBody,
  invokeMentionedAgents,
  executeAgentRun,
} from "./lib/agent-runtime.js";
import { logInfo, logError } from "./lib/worker-log.js";
import { runScheduledCronJob } from "./lib/scheduled-runners.js";
import { verifyJwtAndGetContext } from "./lib/jwt-request.js";
import { isAdminAuthRequired } from "./lib/admin-auth-flag.js";
import {
  buildAllowedOriginsList,
  lookupActiveCustomDomainCached,
  normalizeHostname,
} from "./lib/custom-domains.js";
import {
  MAX_MESSAGE_LENGTH,
  validateMessageContent,
} from "./lib/message-validation.js";
import {
  quotaResetInfo,
  extractMentions,
  extractFirstUrl,
  fetchOgPreview,
} from "./lib/message-enrichment.js";
import { attachAttachmentsToMessages } from "./lib/messages-attachments.js";
import { isRoomMember, canAccessRoom } from "./lib/room-access.js";
import {
  deliverWebhooks,
  processPendingWebhookDeliveries,
} from "./lib/webhook-delivery.js";
import {
  schedulePostMessageAutomations,
  generateRoomSummaryAndAnnounce,
} from "./lib/post-message-automations.js";
import { safeSchedulePostMessageAutomations } from "./lib/post-message-automations-safe.js";
import { truncateForStorage } from "./lib/storage-utils.js";
import { sanitizeString } from "./lib/sanitize-string.js";
import {
  incrementOperationalMetric,
  toMinuteBucketIso,
} from "./lib/operational-metrics.js";
import { evaluateOperationalAlerts } from "./lib/operational-alerts.js";
import { seedDefaultAlertRules } from "./lib/seed-default-alert-rules.js";
import { createJsonResponder } from "./lib/http-json.js";
import { createHttpGateApp } from "./lib/hono-gate.js";
import { withRuntimeConfig } from "./lib/with-runtime-config.js";
import { isExplicitDevEnv } from "./lib/runtime-env.js";
import { handleFetchThrownError } from "./lib/http-cors.js";
import { checkAndConsumeRateLimit } from "./lib/rate-limit.js";
import "./lib/adapter-web.js"; // P22-A2: Register web adapter on startup
import { registerMockAdapter } from "./lib/mock-adapter.js"; // P22-F11: mock adapter for tests
// Audit F-19: the mock adapter fakes successful sends — registering it in
// production let a project select slug "mock" and have deliveries no-op.
// An unset NODE_ENV is a deployed worker, so only an explicit dev/test
// environment registers the mock.
let mockAdapterRegistered = false;
function registerMockAdapterForEnv(env) {
  if (mockAdapterRegistered) return;
  if (!isExplicitDevEnv(env)) return;
  registerMockAdapter();
  mockAdapterRegistered = true;
}

export { RoomDurableObject } from "./durable-objects/room-do.js";
export { UserDurableObject } from "./durable-objects/user-do.js";
export { IpRateLimiterDurableObject } from "./durable-objects/ip-rate-limiter-do.js";
export { SupergroupRouterDurableObject } from "./durable-objects/supergroup-router-do.js";
export { AgentDurableObject } from "./durable-objects/agent-do.js";
export { StreamDurableObject } from "./durable-objects/stream-do.js";
export { FluxyScheduledWorkflow } from "./workflows/fluxy-scheduled-workflow.js";
export { retryDelayMsForAttempt } from "./lib/webhook-delivery.js";
export { truncateForStorage } from "./lib/storage-utils.js";

// ========== INPUT VALIDATION HELPERS ==========

// Mirrors lib/valid-ids.js: plain ids plus one optional `prefix:suffix`
// namespace segment (demo guest `demo-guest:<deviceId>`), total ≤128.
const VALID_ID_REGEX = /^(?=.{1,128}$)[a-zA-Z0-9_-]+(:[a-zA-Z0-9_-]+)?$/;
const VALID_HANDLE_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_ROOM_NAME_LENGTH = 256;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_FILE_TYPES = [
  "image/jpeg", "image/png", "image/gif", "image/webp",
  "application/pdf", "text/plain", "text/markdown",
  "application/json", "application/zip",
  "audio/webm",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
];
function isValidId(id) {
  return typeof id === "string" && VALID_ID_REGEX.test(id);
}

function isValidHandle(handle) {
  return typeof handle === "string" && VALID_HANDLE_REGEX.test(handle);
}

function validateRoomName(name) {
  if (typeof name !== "string") {
    return { valid: false, error: "name must be a string" };
  }
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: "name cannot be empty" };
  }
  if (trimmed.length > MAX_ROOM_NAME_LENGTH) {
    return {
      valid: false,
      error: `name exceeds maximum length of ${MAX_ROOM_NAME_LENGTH} characters`,
    };
  }
  return { valid: true, name: trimmed };
}

export function validateRoles(roles, options = {}) {
  if (!Array.isArray(roles)) return { valid: false, error: "roles must be an array" };
  // Audit fix M-5: when minting tokens via the public /auth/token path
  // (API-key-authenticated), prevent callers from self-assigning elevated
  // roles. `owner`/`admin` grant project-wide mutation rights; a leaked API
  // key must not also yield an admin token. Trusted server-side minting
  // paths that legitimately need admin tokens use internal helpers directly.
  const elevateCap = options.capElevated === true;
  const validRoles = elevateCap
    ? ["member", "guest", "mod", "moderator"]
    : ["owner", "admin", "member", "guest", "mod", "moderator"];
  // Audit fix A2c: "mod" is the legacy alias of "moderator" (see
  // `ROLE_ALIASES` in message-decisions.js). Issue tokens with the canonical
  // spelling so every gate matches one vocabulary; before this, callers
  // asking for "moderator" were silently downgraded to "member".
  const sanitized = [
    ...new Set(
      roles
        .filter((r) => typeof r === "string")
        .map((r) => r.trim().toLowerCase())
        .filter((r) => validRoles.includes(r))
        .map((r) => (r === "mod" ? "moderator" : r)),
    ),
  ];
  if (sanitized.length === 0) {
    return { valid: true, roles: ["member"] };
  }
  return { valid: true, roles: sanitized };
}

// ========== CACHING LAYER ==========

/** Rooms list keys are per-user but invalidation is per-project (see invalidateCache on room mutations). */
export function resolveCacheVersionKey(cacheKey) {
  const roomsMatch = /^rooms:([^:]+)(?::|$)/.exec(cacheKey);
  if (roomsMatch) return `ver:rooms:${roomsMatch[1]}`;
  return `ver:${cacheKey}`;
}

async function getCachedOrFetch(env, cacheKey, fetchFn, ttlSeconds = 60) {
  if (!env.RATE_LIMIT_KV) return fetchFn();
  try {
    const versionKey = resolveCacheVersionKey(cacheKey);
    const version = await env.RATE_LIMIT_KV.get(versionKey);
    const effectiveKey = version ? `${cacheKey}:v${version}` : cacheKey;
    const cached = await env.RATE_LIMIT_KV.get(effectiveKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch {
  }
  const result = await fetchFn();
  try {
    const versionKey = resolveCacheVersionKey(cacheKey);
    const version = await env.RATE_LIMIT_KV.get(versionKey) || "1";
    const effectiveKey = `${cacheKey}:v${version}`;
    await env.RATE_LIMIT_KV.put(effectiveKey, JSON.stringify(result), {
      expirationTtl: ttlSeconds,
    });
  } catch {
  }
  return result;
}

async function invalidateCache(env, cacheKey) {
  if (!env.RATE_LIMIT_KV) return;
  try {
    const versionKey = resolveCacheVersionKey(cacheKey);
    const currentVersion = await env.RATE_LIMIT_KV.get(versionKey);
    const nextVersion = String(Number(currentVersion || "1") + 1);
    await env.RATE_LIMIT_KV.put(versionKey, nextVersion, { expirationTtl: 3600 });
  } catch {
  }
}

function validateFileUpload(file, contentType, size) {
  if (!file || !(file instanceof ArrayBuffer || file instanceof Uint8Array)) {
    return { valid: false, error: "invalid file data" };
  }
  const fileSize = size || file.byteLength;
  if (fileSize > MAX_FILE_SIZE) {
    return {
      valid: false,
      error: `file size exceeds maximum of ${MAX_FILE_SIZE / (1024 * 1024)}MB`,
    };
  }
  if (!ALLOWED_FILE_TYPES.includes(contentType)) {
    return {
      valid: false,
      error: `file type ${contentType} not allowed. Allowed: ${ALLOWED_FILE_TYPES.join(", ")}`,
    };
  }
  return { valid: true, size: fileSize };
}

function getFileExtension(contentType, originalName) {
  const mimeToExt = {
    "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif",
    "image/webp": "webp", "application/pdf": "pdf", "text/plain": "txt",
    "text/markdown": "md", "application/json": "json", "application/zip": "zip",
  };
  if (originalName && originalName.includes(".")) {
    return originalName.split(".").pop();
  }
  return mimeToExt[contentType] || "bin";
}

function generateJwtSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  // Base64 is compact and safe for storage/transport.
  return btoa(binary);
}

/**
 * Sampled request counters: write one D1 row every `interval` requests and
 * carry the weight in the value, so the aggregate total stays correct while
 * the write volume drops by the same factor.
 */
/**
 * Central read-only gate predicate: a JWT carrying the `ro` claim may not
 * write through ANY mutating HTTP method. Per-route gates (messages, agent
 * invoke, AG-UI run, HITL decisions, MCP send_message) enforce the same
 * rule at the handler; this predicate lets workerFetch enforce it for every
 * other mutating route without touching each route file.
 *
 * Open by design (no gate): non-mutating methods; join/info-only POSTs
 * (`/ag-ui/join`, `/auth/channel`); credential entrances where the JWT is
 * not the credential (`/auth/*`, `/demo/session` mint); MCP JSON-RPC
 * (`/mcp`, `/mcp/rooms/*` — read tools stay open, write tools are gated in
 * the tool layer); and read-like POST computations whose last path segment
 * is search/evaluate/check/parse/preview.
 * @param {string} method
 * @param {string} pathname
 * @returns {boolean} true when a read-only token must be refused
 */
export function readonlyWriteBlocked(method, pathname) {
  const m = String(method || "").toUpperCase();
  if (m !== "POST" && m !== "PUT" && m !== "PATCH" && m !== "DELETE") return false;
  const path = String(pathname || "");
  if (path === "/ag-ui/join" || path === "/auth/channel" || path === "/demo/session") return false;
  if (path === "/mcp" || path.startsWith("/mcp/")) return false;
  if (path.startsWith("/auth/")) return false;
  const lastSegment = path.split("/").filter(Boolean).pop() || "";
  if (["search", "evaluate", "check", "parse", "preview"].includes(lastSegment)) return false;
  return true;
}

export function sampledMetricValue(interval, random = Math.random) {
  const n = Math.max(1, Math.floor(Number(interval) || 1));
  return random() * n < 1 ? n : 0;
}

async function workerFetch(request, env, ctx) {
    registerMockAdapterForEnv(env);
    const url = new URL(request.url);
    const traceId = getOrCreateTraceId(request);
    let resolvedProjectIdForMetrics = env.DEFAULT_PROJECT_ID || "default";

    const customHostCtx = await lookupActiveCustomDomainCached(
      env,
      normalizeHostname(url.hostname),
    ).catch((err) => {
      logError("custom_domain.lookup_failed", err, {
        traceId,
        hostname: url.hostname,
      });
      return null;
    });

    const boundVerifyJwt = (req) =>
      verifyJwtAndGetContext(req, env, {
        expectedProjectId: customHostCtx?.projectId,
      });

    // CORS: ALLOWED_ORIGINS + per-domain origins (P12-G)
    const allowedOrigins = buildAllowedOriginsList(env, customHostCtx);
    const requestOrigin = request.headers.get("Origin") || "";
    const corsOrigin = allowedOrigins.includes("*")
      ? "*"
      : requestOrigin && allowedOrigins.includes(requestOrigin)
        ? requestOrigin
        : null;

    const cspHeader = env.CSP_ENABLED === "true"
      ? "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self';"
      : null;

    const corsHeaders = {
      ...(corsOrigin ? { "Access-Control-Allow-Origin": corsOrigin } : {}),
      "Access-Control-Allow-Methods": "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Trace-Id,X-Fluxy-Api-Key,X-Project-Id,MCP-Protocol-Version,Mcp-Method,Mcp-Name,mcp-session-id,Stream-TTL,Stream-Expires-At,Stream-Closed,Stream-Seq,Stream-Forked-From,Stream-Fork-Offset,Stream-Fork-Sub-Offset,Producer-Id,Producer-Epoch,Producer-Seq,If-None-Match",
      "Access-Control-Expose-Headers": "X-Trace-Id,Retry-After,Location,ETag,Stream-Next-Offset,Stream-Cursor,Stream-Up-To-Date,Stream-Closed,Stream-TTL,Stream-Expires-At,stream-sse-data-encoding,Producer-Epoch,Producer-Seq,Producer-Expected-Seq,Producer-Received-Seq",
      "X-Trace-Id": traceId,
      ...(cspHeader && { "Content-Security-Policy": cspHeader }),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()",
    };
    const requestLogCtx = sanitizeLogContext({
      traceId,
      method: request.method,
      path: url.pathname,
      search: url.search,
    });

    const notFound = () =>
      new Response("Not found", { status: 404, headers: corsHeaders });
    const json = createJsonResponder({
      traceId,
      corsHeaders,
      onErrorStatus() {
        ctx.waitUntil(
          incrementOperationalMetric(env, {
            metricName: "requests_error",
            projectId: resolvedProjectIdForMetrics,
            value: 1,
          }).catch((err) => logError("metrics.increment_failed", err, requestLogCtx))
        );
      },
    });

    if (request.method === "OPTIONS") {
      if (requestOrigin && !corsOrigin) {
        return new Response("CORS origin not allowed", { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    try {
    const projectId = customHostCtx?.projectId
      ? customHostCtx.projectId
      : await resolveProjectId(request, env);
    resolvedProjectIdForMetrics = projectId;
    const requestMetricValue = sampledMetricValue(
      env.REQUEST_METRIC_SAMPLE_INTERVAL ?? 10,
    );
    if (requestMetricValue) {
      ctx.waitUntil(
        incrementOperationalMetric(env, {
          metricName: "requests_total",
          projectId,
          value: requestMetricValue,
        }).catch((err) => logError("metrics.increment_failed", err, requestLogCtx))
      );
    }
    logInfo("request.received", {
      ...requestLogCtx,
      projectId,
    });
    // P-7: webhook delivery flush is cron-driven (every 5 min via
    // `scheduled-runners.js`). Previously it was also fired on every
    // request, which caused 1 D1 read + 1 fan-out per HTTP hit under
    // load. Operators wanting faster webhook latency can lower the cron
    // interval in `wrangler.toml`.
    // Operational alert rules are evaluated by the same scheduled runner
    // (they used to run on every request).

    const publicDeps = {
      env,
      ctx,
      traceId,
      json,
      corsHeaders,
      requestLogCtx,
      verifyJwtAndGetContext: boundVerifyJwt,
      hasAnyRole,
      logError,
      writeAuditEvent,
      sanitizeString,
      validateFileUpload,
      getFileExtension,
      resolveProjectId,
      insertNewProject,
      isValidId,
      validateRoles,
      signJwtHs256,
      maxRoomNameLength: MAX_ROOM_NAME_LENGTH,
      projectId,
      customDomain: customHostCtx,
      canAccessRoom,
      checkAndConsumeRateLimit,
      timingSafeEqual,
    };
    // Dev-only provision endpoint (POST /dev/provision). 404 unless
    // ALLOW_DEV_PROVISION === "true" AND NODE_ENV is development|test.
    // Mounted before public routes so it short-circuits cleanly.
    const devRes = maybeHandleDevProvision(request, url, env);
    if (devRes) return devRes;

    // Central read-only gate: a JWT with the `ro` claim cannot write through
    // any mutating method (see readonlyWriteBlocked for open-by-design
    // paths). Only spend a verification when a JWT is actually presented;
    // failures fall through so each route produces its own auth error.
    if (readonlyWriteBlocked(request.method, url.pathname)) {
      const authHeader = request.headers.get("Authorization") || "";
      if (authHeader.startsWith("Bearer ") || url.searchParams.has("token")) {
        const roAuth = await boundVerifyJwt(request).catch(() => null);
        if (isReadOnlyAuth(roAuth)) {
          return json({ error: "readonly_connection" }, { status: 403 });
        }
      }
    }

    const publicRes = await dispatchPublicRoutes(request, url, publicDeps);
    if (publicRes) return publicRes;

    const requireAdminAuth = isAdminAuthRequired(env);

    const routeDeps = {
      env,
      ctx,
      traceId,
      corsHeaders,
      json,
      requestLogCtx,
      verifyJwtAndGetContext: boundVerifyJwt,
      hasAnyRole,
      logError,
      logInfo,
      requireAdminAuth,
      projectId,
      customDomain: customHostCtx,
      MAX_MESSAGE_LENGTH,
      checkAndConsumeProjectQuota,
      quotaResetInfo,
      checkAndConsumeRateLimit,
      incrementOperationalMetric,
      validateMessageContent,
      isValidId,
      isValidHandle,
      validateRoles,
      validateRoomName,
      extractMentions,
      extractFirstUrl,
      fetchOgPreview,
      sanitizeMessageAttachments,
      deliverWebhooks,
      invokeMentionedAgents,
      schedulePostMessageAutomations,
      safeSchedulePostMessageAutomations,
      upsertAgentFromBody,
      mapBotRowToAgent,
      listLlmProvidersForApi,
      executeAgentRun,
      createAgentStreamHooks,
      isRoomMember,
      canAccessRoom,
      attachAttachmentsToMessages,
      getProjectPlan,
      getDefaultQuotaLimit,
      monthKeyUtc,
      toMinuteBucketIso,
      evaluateOperationalAlerts,
      hashWebhookSecret,
      getWebhookEncryptionKey,
      encryptWebhookSecret,
      signWebhookPayload,
      timingSafeEqual,
      processPendingWebhookDeliveries,
      escapeLike,
      canBypassRoomMembership,
      generateRoomSummaryAndAnnounce,
      getCachedOrFetch,
      invalidateCache,
      escapeCsvField,
      listProjectsForAdmin,
      insertNewProject,
      canCreateTenantProjects,
      tenantScopeForbidden,
      writeAuditEvent,
      hashApiKey,
      signJwtHs256,
    };

    const privacyBillingDeps = {
      env,
      corsHeaders,
      json,
      requestLogCtx,
      verifyJwt: boundVerifyJwt,
      writeAuditEvent,
      hasAnyRole,
      logError,
      logInfo,
      getProjectPlan,
      monthKeyUtc,
    };

    const workerRes = await dispatchWorkerHttpRoutes(
      request,
      url,
      routeDeps,
      privacyBillingDeps,
    );
    if (workerRes) return workerRes;

    return notFound();
    } catch (err) {
      return handleFetchThrownError(err, {
        corsHeaders,
        traceId,
        logError,
        requestLogCtx,
      });
    }
}

async function workerScheduled(event, env, ctx) {
    registerMockAdapterForEnv(env);
    const cron = event.cron || "";
    logInfo("scheduled.triggered", { scheduledTime: event.scheduledTime, cron });

    if (env.WORKFLOW_SCHEDULES_ENABLED !== "false" && env.WORKFLOW_SCHEDULES_ENABLED !== "0") {
      logInfo("scheduled.skipped_workflow_mode", { cron });
      return;
    }

    ctx.waitUntil(
      runScheduledCronJob(env, cron).catch((err) =>
        logError("scheduled.cron_failed", err, { cron }),
      ),
    );
}

const httpGate = createHttpGateApp(workerFetch);

export default {
  fetch: (request, env, ctx) => httpGate.fetch(request, withRuntimeConfig(env), ctx),
  scheduled: (event, env, ctx) => workerScheduled(event, withRuntimeConfig(env), ctx),
  async email(message, env, ctx) {
    const { handleCloudflareEmailMessage } = await import("./lib/email-inbound.js");
    try {
      const result = await handleCloudflareEmailMessage(message, withRuntimeConfig(env));
      // Audit fix A2-22: reject on every failure that carries a reason — a
      // "temporary failure" that is silently accepted loses the mail.
      if (!result.ok && result.reject && typeof message?.setReject === "function") {
        message.setReject(result.reject);
      }
    } catch (err) {
      logError("email.worker_handler_failed", err, {});
      throw err;
    }
  },
};


// ---------- Hosted SaaS: platform vs tenant project scope ----------
function canCreateTenantProjects(adminAuth, env) {
  return canCreateTenantProjectsPolicy(adminAuth, env);
}

function tenantScopeForbidden(adminAuth, targetProjectId, env) {
  const denied = tenantScopeDenied(adminAuth, targetProjectId, env);
  if (!denied) return null;
  return json({ error: denied.error, reason: denied.reason }, { status: denied.status });
}

async function listProjectsForAdmin(env, adminAuth) {
  if (isHostedMultiTenantMode(env) && adminAuth && !isPlatformOperatorProject(adminAuth.projectId, env)) {
    const row = await env.DB.prepare(
      "SELECT id, name, created_at FROM projects WHERE id = ? LIMIT 1",
    )
      .bind(adminAuth.projectId)
      .first();
    return row ? [row] : [];
  }
  const rows = await env.DB.prepare(
    "SELECT id, name, created_at FROM projects ORDER BY created_at DESC",
  ).all();
  return rows.results || [];
}

async function insertNewProject(env, ctx, name, options = {}) {
  const { audit, traceId, requestLogCtx } = options;
  const now = new Date().toISOString();
  const projectId = crypto.randomUUID();
  const apiKey = `fc_${crypto.randomUUID().replace(/-/g, "")}`;
  const publishableKey = `pk_${crypto.randomUUID().replace(/-/g, "")}`;
  const keyPrefix = apiKey.slice(0, 8);
  const keyHash = await hashApiKey(apiKey, env);
  const keyHmac = keyHash; // dual-write during migration; both columns identical for new keys.
  const pkPrefix = publishableKey.slice(0, 8);
  const pkHash = await hashApiKey(publishableKey, env);
  const jwtSecret = generateJwtSecret();
  const freeLimits = planLimitsForTier(env, "free");

  await env.DB.batch([
    env.DB.prepare("INSERT INTO projects (id, name, created_at) VALUES (?, ?, ?)").bind(
      projectId,
      name,
      now,
    ),
    env.DB.prepare(
      "INSERT OR IGNORE INTO project_secrets (project_id, jwt_secret, created_at) VALUES (?, ?, ?)",
    ).bind(projectId, jwtSecret, now),
    // Audit #28: the secret key (fc_) is never persisted in plaintext — `id` is
    // an opaque UUID and rows are matched by key_hash/key_hmac at auth time.
    // The publishable key (pk_) keeps a recoverable id by design: it is a public
    // browser-side identifier (guest-session/anonymous tokens only) that the CLI
    // bootstrap re-reads to rebuild .env.local.
    env.DB.prepare(
      "INSERT INTO api_keys (id, project_id, key_prefix, key_hash, key_hmac, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), projectId, keyPrefix, keyHash, keyHmac, now),
    env.DB.prepare(
      "INSERT INTO api_keys (id, project_id, key_prefix, key_hash, key_hmac, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(publishableKey, projectId, pkPrefix, pkHash, pkHash, now),
    env.DB.prepare(
      "INSERT INTO project_plans (project_id, plan_name, billing_status, message_limit_monthly, agent_invoke_limit_monthly, webhook_delivery_limit_monthly, pricing_version, manually_overridden, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(
      projectId,
      "free",
      "manual",
      freeLimits.messageLimitMonthly,
      freeLimits.agentInvokeLimitMonthly,
      freeLimits.webhookDeliveryLimitMonthly,
      env.DEFAULT_PRICING_VERSION || "v1",
      0,
      now,
      now,
    ),
  ]);

  if (audit) {
    ctx.waitUntil(
      writeAuditEvent(env, {
        projectId: audit.adminAuth.projectId,
        actorUserId: audit.adminAuth.userId,
        actorRoles: audit.adminAuth.roles,
        action: "admin.project.create",
        targetType: "project",
        targetId: projectId,
        traceId: audit.traceId,
        metadata: { name, keyPrefix },
      }).catch(() => {}),
    );
  }

  ctx.waitUntil(
    provisionBuiltinAgents(env, projectId).catch((err) =>
      logError("provision_builtin_agents_failed", err, requestLogCtx),
    ),
  );
  ctx.waitUntil(
    seedDefaultAlertRules(env, projectId).catch((err) =>
      logError("seed_default_alert_rules_failed", err, requestLogCtx),
    ),
  );
  ctx.waitUntil(
    seedDemoRoom(env, projectId).catch((err) =>
      logError("seed_demo_room_failed", err, { projectId }),
    ),
  );
  ctx.waitUntil(
    import("./lib/llm-models-catalog.js")
      .then(({ syncModelsCatalog }) => syncModelsCatalog(env))
      .catch((err) => logError("models_catalog_sync_failed", err, { projectId })),
  );

  return {
    id: projectId,
    name,
    created_at: now,
    apiKey,
    publishableKey,
    plan: await getProjectPlan(env, projectId),
  };
}

/**
 * Seed a "general" public room with one welcome message so a brand-new
 * project has something to look at (Area 5.1). Implementation lives in
 * lib/demo-room-seed.js (A2-21: project-scoped room id).
 */
async function seedDemoRoom(env, projectId) {
  const { seedDemoRooms } = await import("./lib/demo-room-seed.js");
  return seedDemoRooms(env, projectId);
}

function canBypassRoomMembership(roles) {
  // Audit S-2: only owner/admin can bypass room membership.
  // moderator and bot must actually be a member of the target room.
  return hasAnyRole(roles, ["owner", "admin"]);
}

export function hasAnyRole(roles, allowedRoles) {
  // Gate callers pass either a roles array or the auth context object; accept
  // both shapes and stay fail-closed when no roles are present (A2-1).
  const list = Array.isArray(roles) ? roles : Array.isArray(roles?.roles) ? roles.roles : [];
  if (list.length === 0) return false;
  return list.some((role) => allowedRoles.includes(role));
}

async function signJwtHs256(secret, payload) {
  // Audit F-04: every project token carries a revocable `jti`; verification
  // rejects tokens without one.
  const body = payload?.jti ? payload : { ...payload, jti: crypto.randomUUID() };
  const header = { alg: "HS256", typ: "JWT" };
  const headerB64 = base64urlEncode(JSON.stringify(header));
  const payloadB64 = base64urlEncode(JSON.stringify(body));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signingInput)
  );
  const sigB64 = base64urlEncode(new Uint8Array(sig));
  return `${signingInput}.${sigB64}`;
}

async function hashWebhookSecret(secret) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`fluxy-wh:${secret}`)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export { checkAndConsumeRateLimit } from "./lib/rate-limit.js";

function escapeLike(input) {
  return String(input).replace(/([%_\\])/g, "\\$1");
}

// Sanitize log context to prevent sensitive data leakage
// Audit S-24: redact API keys, tokens, JWT parts, message bodies, webhook
// payloads, email bodies, raw query strings, and any PII-shaped field.
const REDACTED = "[REDACTED]";
const PII_SUMMARY_THRESHOLD = 80;

function summarizeString(value) {
  if (typeof value !== "string") return value;
  if (value.length <= PII_SUMMARY_THRESHOLD) return value;
  return `${value.slice(0, 32)}…(${value.length} chars)`;
}

const SENSITIVE_LOG_KEYS = [
  "apikey", "api_key", "token", "secret", "password", "jwt", "auth",
  "authorization", "cookie", "session", "credential", "key", "sig",
  "signature", "private", "private_key",
];

function isSensitiveLogKey(name) {
  const lower = String(name || "").toLowerCase();
  return SENSITIVE_LOG_KEYS.some((sk) => lower.includes(sk));
}

function redactLogSecret(value) {
  if (typeof value !== "string") return REDACTED;
  return value.length > 8 ? value.slice(0, 4) + "..." + value.slice(-4) : "***";
}

/**
 * Audit F-01: query strings reach requestLogCtx.search and get logged as-is,
 * so `?token=…` / `?apiKey=…` leaked verbatim. Redact sensitive param VALUES.
 */
function redactQueryForLog(rawSearch) {
  if (typeof rawSearch !== "string" || rawSearch.length === 0) return rawSearch;
  try {
    const params = new URLSearchParams(rawSearch.replace(/^\?/, ""));
    const out = new URLSearchParams();
    for (const [name, value] of params) {
      out.append(name, isSensitiveLogKey(name) ? redactLogSecret(value) : value);
    }
    const serialized = out.toString();
    return serialized ? `?${serialized}` : "";
  } catch {
    return "[redacted]";
  }
}

export function sanitizeLogContext(ctx) {
  if (!ctx || typeof ctx !== "object") return ctx;
  const sanitized = { ...ctx };
  const sensitiveKeys = SENSITIVE_LOG_KEYS;
  const piiKeys = [
    "content", "body", "payload", "text", "message", "preview",
    "html", "markdown", "subject", "description",
  ];
  for (const key of Object.keys(sanitized)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === "search" && typeof sanitized[key] === "string") {
      sanitized[key] = redactQueryForLog(sanitized[key]);
      continue;
    }
    if (sensitiveKeys.some((sk) => lowerKey.includes(sk))) {
      sanitized[key] = redactLogSecret(sanitized[key]);
      continue;
    }
    if (piiKeys.some((pk) => lowerKey === pk || lowerKey.endsWith("_" + pk))) {
      const value = sanitized[key];
      if (typeof value === "string") {
        sanitized[key] = summarizeString(value);
      } else {
        sanitized[key] = REDACTED;
      }
      continue;
    }
    if (typeof sanitized[key] === "object" && sanitized[key] !== null) {
      sanitized[key] = sanitizeLogContext(sanitized[key]);
    }
  }
  return sanitized;
}

function getOrCreateTraceId(request) {
  const fromHeader = request.headers.get("X-Trace-Id");
  if (fromHeader && fromHeader.trim()) return fromHeader.trim();
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  return `trace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function writeAuditEvent(env, event) {
  if (!env?.DB) return;
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const metadataJson =
    event.metadata && Object.keys(event.metadata).length
      ? JSON.stringify(event.metadata)
      : null;
  await env.DB.prepare(
    "INSERT INTO operational_audit_events (id, project_id, actor_user_id, actor_roles, action, target_type, target_id, trace_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(
      id,
      event.projectId,
      event.actorUserId || "unknown",
      Array.isArray(event.actorRoles) ? event.actorRoles.join(",") : "",
      event.action,
      event.targetType || null,
      event.targetId || null,
      event.traceId || null,
      metadataJson ? truncateForStorage(metadataJson, 4000) : null,
      now
    )
    .run();

  void appendRoomAuditChainEvent(env, {
    projectId: event.projectId,
    event: {
      type: "operational_audit",
      auditId: id,
      action: event.action,
      actorUserId: event.actorUserId,
      actorRoles: event.actorRoles,
      targetType: event.targetType,
      targetId: event.targetId,
      traceId: event.traceId,
      metadata: event.metadata,
    },
  }).catch(() => {});
}

/**
 * Escape a field for CSV output per RFC 4180.
 * Fields containing commas, double quotes, or newlines must be wrapped in double quotes.
 * Double quotes inside the field are escaped by doubling them.
 */
function escapeCsvField(value) {
  const str = String(value ?? "");
  if (str.includes('"') || str.includes(",") || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// RoomDurableObject lives in ./durable-objects/room-do.js (re-exported above).
