/**
 * Bots and agents CRUD, invoke, runs, bot messages
 * @returns {Promise<Response|null>}
 */
import { pickRouteDeps } from "./route-http-deps.js";
import { parseAgentInvokeBody, parseBotUpsertBody } from "../lib/http-body.js";
import { isHumanHandoffActive } from "../lib/room-handoff.js";
import { callDurableRpc } from "../lib/do-rpc.js";
import { invokeRoomRunAgent } from "../lib/agent-do-session.js";
import { injectRoomAgentSteer, requestRoomAgentStop } from "../lib/room-agent-steer.js";
import { getFluxyConfig } from "../lib/fluxy-config-runtime.js";
import { resolveAgentPolicy } from "@fluxy-chat/config";
import { maybeAutoCaptureFailedAgentRun } from "../lib/agent-eval.js";
import { finalizeAgentChatMessage, toFiniteMessageId } from "../lib/agent-runtime.js";
import { checkRoomAgentBudget, checkRoomHourlyInvokeBudget } from "../lib/agent-budget.js";
import { checkAgentDisabled, getAgentKillSwitch, setAgentDisabled } from "../lib/agent-kill-switch.js";
import { CONFIDENTIAL_ROOM_ERROR, isRoomConfidential } from "../lib/confidential-rooms.js";
import { internalDoHeaders } from "../lib/room-shard.js";
import { isReadOnlyAuth } from "../lib/jwt-auth.js";

export async function dispatchAgentsRoutes(request, url, h) {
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
    logInfo,
    projectId,
    MAX_MESSAGE_LENGTH,
    checkAndConsumeProjectQuota,
    quotaResetInfo,
    checkAndConsumeRateLimit,
    incrementOperationalMetric,
    validateMessageContent,
    isValidId,
    isValidHandle,
    extractMentions,
    extractFirstUrl,
    fetchOgPreview,
    safeSchedulePostMessageAutomations,
    upsertAgentFromBody,
    mapBotRowToAgent,
    executeAgentRun,
    createAgentStreamHooks,
    writeAuditEvent,
    canAccessRoom,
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
    "logInfo",
    "projectId",
    "MAX_MESSAGE_LENGTH",
    "checkAndConsumeProjectQuota",
    "quotaResetInfo",
    "checkAndConsumeRateLimit",
    "incrementOperationalMetric",
    "validateMessageContent",
    "isValidId",
    "isValidHandle",
    "extractMentions",
    "extractFirstUrl",
    "fetchOgPreview",
    "safeSchedulePostMessageAutomations",
    "upsertAgentFromBody",
    "mapBotRowToAgent",
    "executeAgentRun",
    "createAgentStreamHooks",
    "writeAuditEvent",
    "canAccessRoom",
  ]);

  // Create or update bot/agent: POST /bots
  if (url.pathname === "/bots" && request.method === "POST") {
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
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403, headers: corsHeaders });
    }
    // Audit F-44: agents carry prompts/config/tool URLs — admin-only writes.
    if (!hasAnyRole(auth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403, headers: corsHeaders });
    }
    const { projectId: authProjectId } = auth;
    const rawBody = await request.json().catch(() => null);
    const parsedBot = parseBotUpsertBody(rawBody);
    if (!parsedBot.ok) {
      return json({ error: parsedBot.error }, { status: 400 });
    }
    const body = parsedBot.body;
    let result;
    try {
      result = await upsertAgentFromBody(env, authProjectId, body);
    } catch (err) {
      return json({ error: err.message }, { status: 400 });
    }
    ctx.waitUntil(
      writeAuditEvent(env, {
        projectId: authProjectId,
        action: "agent.create",
        actorUserId: auth.userId,
        targetType: "agent",
        targetId: result.id,
        traceId,
        metadata: { name: body.name, handle: body.handle },
      }).catch(() => {})
    );
    return json({ bot: result });
  }

  const copilotMatch = url.pathname.match(/^\/agents\/([^/]+)\/copilot(?:\/(turns|schedules)(?:\/([^/]+))?)?$/);
  if (copilotMatch) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    // Copilot turns/schedules mutate (turns invoke the agent DO/LLM):
    // refuse mutating methods for read-only tokens; GET state/list stay open.
    if (request.method !== "GET" && isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const agentId = copilotMatch[1];
    const action = copilotMatch[2] || "state";
    const scheduleId = copilotMatch[3];
    const { callAgentDo } = await import("../lib/agent-do-session.js");
    const ids = { projectId: auth.projectId, agentId, userId: auth.userId };
    if (request.method === "GET" && action === "state") {
      const payload = await callAgentDo(env, ids, "state");
      const status = payload.reason === "agent_do_unbound" ? 503 : 200;
      return json(payload, { status });
    }
    if (request.method === "POST" && action === "turns") {
      const body = await request.json().catch(() => ({}));
      const contentValidation = validateMessageContent(body?.content ?? "");
      if (!contentValidation.valid) {
        return json({ error: contentValidation.error }, { status: 400 });
      }
      const payload = await callAgentDo(env, ids, "turn", {
        content: contentValidation.content,
        projectId: auth.projectId,
        agentId,
        userId: auth.userId,
        traceId,
      });
      const status = payload.reason === "agent_do_unbound" ? 503 : payload.ok === false && payload.reason === "agent_not_found" ? 404 : 200;
      return json(payload, { status });
    }
    if (request.method === "GET" && action === "schedules") {
      const payload = await callAgentDo(env, ids, "list_schedules");
      return json(payload, { status: payload.reason === "agent_do_unbound" ? 503 : 200 });
    }
    if (request.method === "POST" && action === "schedules") {
      const body = await request.json().catch(() => ({}));
      const payload = await callAgentDo(env, ids, "schedule", {
        ...body,
        projectId: auth.projectId,
        agentId,
        userId: auth.userId,
        createdBy: auth.userId,
      });
      return json(payload, { status: payload.ok === false ? 400 : 200 });
    }
    if (request.method === "DELETE" && action === "schedules" && scheduleId) {
      const payload = await callAgentDo(env, ids, "cancel_schedule", { scheduleId });
      return json(payload, { status: payload.ok === false ? 404 : 200 });
    }
    return json({ error: "unsupported_copilot_route" }, { status: 405 });
  }

  if (url.pathname === "/agents" && request.method === "GET") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const rows = await env.DB.prepare(
      "SELECT id, project_id, name, handle, provider, model, capabilities, config, created_at FROM bots WHERE project_id = ? ORDER BY created_at DESC LIMIT 100" // perf: unbounded
    )
      .bind(auth.projectId)
      .all();
    return json({
      agents: (rows.results || []).map(mapBotRowToAgent),
    });
  }

  if (url.pathname === "/agents" && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403, headers: corsHeaders });
    }
    // Audit F-44: admin-only agent creation.
    if (!hasAnyRole(auth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 128) {
      return json({ error: "name required (1–128 characters)" }, { status: 400 });
    }
    if (body.handle && !isValidHandle(body.handle)) {
      return json(
        { error: "handle must be 1-64 chars, alphanumeric with _ -" },
        { status: 400 }
      );
    }
    let result;
    try {
      result = await upsertAgentFromBody(env, auth.projectId, body);
    } catch (err) {
      return json({ error: err.message }, { status: 400 });
    }
    ctx.waitUntil(
      writeAuditEvent(env, {
        projectId: auth.projectId,
        action: "agent.create",
        actorUserId: auth.userId,
        targetType: "agent",
        targetId: result.id,
        traceId,
        metadata: { name: body.name, handle: body.handle, provider: body.provider },
      }).catch(() => {})
    );
    return json({ agent: result });
  }

  // Trust OS-lite kill-switch: GET reads the flag (any project member),
  // PUT sets it (owner/admin, same rule as other agent writes).
  const killSwitchMatch = url.pathname.match(/^\/agents\/([^/]+)\/kill-switch$/);
  if (killSwitchMatch && (request.method === "GET" || request.method === "PUT")) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      logError("auth.jwt_verify_failed", err, requestLogCtx);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const agentId = decodeURIComponent(killSwitchMatch[1]);

    if (request.method === "GET") {
      const ks = await getAgentKillSwitch(env, auth.projectId, agentId);
      if (!ks) return json({ error: "agent not found" }, { status: 404 });
      return json({ ok: true, ...ks });
    }

    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403, headers: corsHeaders });
    }
    if (!hasAnyRole(auth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403, headers: corsHeaders });
    }
    const body = await request.json().catch(() => null);
    if (typeof body?.disabled !== "boolean") {
      return json({ error: "disabled must be a boolean" }, { status: 400 });
    }
    const existing = await getAgentKillSwitch(env, auth.projectId, agentId);
    if (!existing) return json({ error: "agent not found" }, { status: 404 });
    let saved;
    try {
      saved = await setAgentDisabled(env, auth.projectId, agentId, body.disabled);
    } catch (err) {
      logError("agent.kill_switch_failed", err, requestLogCtx);
      return json({ error: "kill_switch_unavailable" }, { status: 503, headers: corsHeaders });
    }
    if (saved.updated === 0) return json({ error: "agent not found" }, { status: 404 });
    ctx.waitUntil(
      writeAuditEvent(env, {
        projectId: auth.projectId,
        action: "agent.kill_switch",
        actorUserId: auth.userId,
        targetType: "agent",
        targetId: agentId,
        traceId,
        metadata: { disabled: saved.disabled },
      }).catch(() => {}),
    );
    return json({ ok: true, agentId, disabled: saved.disabled });
  }

  if (
    url.pathname.startsWith("/agents/") &&
    !url.pathname.endsWith("/invoke") &&
    !url.pathname.endsWith("/runs") &&
    request.method === "PATCH"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const agentId = url.pathname.split("/")[2];
    const body = await request.json().catch(() => null);
    if (!agentId || !body) {
      return json({ error: "agent id and body required" }, { status: 400 });
    }
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403, headers: corsHeaders });
    }
    // Audit F-44: admin-only agent updates.
    if (!hasAnyRole(auth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403, headers: corsHeaders });
    }
    const existing = await env.DB.prepare(
      "SELECT id FROM bots WHERE id = ? AND project_id = ?"
    )
      .bind(agentId, auth.projectId)
      .first();
    if (!existing) return json({ error: "agent not found" }, { status: 404 });
    let result;
    try {
      result = await upsertAgentFromBody(env, auth.projectId, { ...body, id: agentId });
    } catch (err) {
      return json({ error: err.message }, { status: 400 });
    }
    ctx.waitUntil(
      writeAuditEvent(env, {
        projectId: auth.projectId,
        action: "agent.update",
        actorUserId: auth.userId,
        targetType: "agent",
        targetId: agentId,
        traceId,
        metadata: { name: body.name },
      }).catch(() => {})
    );
    return json({ agent: result });
  }

  if (
    url.pathname.startsWith("/agents/") &&
    !url.pathname.endsWith("/invoke") &&
    !url.pathname.endsWith("/runs") &&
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
    const agentId = url.pathname.split("/")[2];
    if (!agentId) return json({ error: "agent id required" }, { status: 400 });
    const row = await env.DB.prepare(
      "SELECT id, project_id, name, handle, provider, model, capabilities, config, system_prompt, context_fetch_url, tool_execute_url, tools_schema, rate_limit_rpm, created_at FROM bots WHERE id = ? AND project_id = ?"
    )
      .bind(agentId, auth.projectId)
      .first();
    if (!row) return json({ error: "agent not found" }, { status: 404 });
    return json({ agent: mapBotRowToAgent(row) });
  }

  if (
    url.pathname.startsWith("/agents/") &&
    !url.pathname.endsWith("/invoke") &&
    !url.pathname.endsWith("/runs") &&
    request.method === "DELETE"
  ) {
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
    if (!hasAnyRole(auth.roles, ["owner", "admin"])) {
      return json({ error: "forbidden" }, { status: 403 });
    }
    const agentId = url.pathname.split("/")[2];
    if (!agentId) return json({ error: "agent id required" }, { status: 400 });
    const existing = await env.DB.prepare(
      "SELECT id FROM bots WHERE id = ? AND project_id = ?"
    )
      .bind(agentId, auth.projectId)
      .first();
    if (!existing) return json({ error: "agent not found" }, { status: 404 });
    await env.DB.prepare("DELETE FROM bots WHERE id = ? AND project_id = ?")
      .bind(agentId, auth.projectId)
      .run();
    ctx.waitUntil(
      writeAuditEvent(env, {
        projectId: auth.projectId,
        action: "agent.delete",
        actorUserId: auth.userId,
        targetType: "agent",
        targetId: agentId,
        traceId,
        metadata: {},
      }).catch(() => {})
    );
    return json({ ok: true });
  }

  const steerMatch = url.pathname.match(/^\/rooms\/([^/]+)\/agent-steer$/);
  if (steerMatch && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      return null;
    });
    if (!auth) return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    // Steering injects caller content into a running agent run — an
    // invoke-adjacent write, refused for read-only tokens like /invoke.
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const roomId = decodeURIComponent(steerMatch[1]);
    const body = await request.json().catch(() => ({}));
    const out = await injectRoomAgentSteer(env, {
      projectId: auth.projectId,
      roomId,
      userId: auth.userId,
      content: body.content,
    });
    if (env.AGENT?.idFromName) {
      const stub = env.AGENT.get(env.AGENT.idFromName(`room-run:${auth.projectId}:${roomId}`));
      await callDurableRpc(stub, "inject", {
        projectId: auth.projectId,
        roomId,
        userId: auth.userId,
        content: body.content,
      });
    }
    return json(out, { status: out.ok ? 200 : 400, headers: corsHeaders });
  }

  const stopMatch = url.pathname.match(/^\/rooms\/([^/]+)\/agent-stop$/);
  if (stopMatch && request.method === "POST") {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      return null;
    });
    if (!auth) return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const roomId = decodeURIComponent(stopMatch[1]);
    const out = await requestRoomAgentStop(env, {
      projectId: auth.projectId,
      roomId,
      userId: auth.userId,
    });
    if (env.AGENT?.idFromName) {
      const stub = env.AGENT.get(env.AGENT.idFromName(`room-run:${auth.projectId}:${roomId}`));
      await callDurableRpc(stub, "stop_run", {
        projectId: auth.projectId,
        roomId,
        userId: auth.userId,
      });
    }
    return json(out, { headers: corsHeaders });
  }

  if (
    url.pathname.startsWith("/agents/") &&
    url.pathname.endsWith("/invoke") &&
    request.method === "POST"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    // Read-only JWT: refuse before body parsing, quota, kill-switch, the
    // agent DO and any LLM call (a demo `ro` guest must not spend tokens).
    if (isReadOnlyAuth(auth)) {
      return json({ error: "readonly_connection" }, { status: 403 });
    }
    const parts = url.pathname.split("/");
    const agentId = parts[2];
    const rawBody = await request.json().catch(() => null);
    const parsedInvoke = parseAgentInvokeBody(rawBody);
    if (!agentId || !parsedInvoke.ok) {
      return json(
        { error: parsedInvoke.ok === false ? parsedInvoke.error : "agentId, roomId and content required" },
        { status: 400 },
      );
    }
    const body = parsedInvoke.body;
    // Q-20: hard ceiling on recursion depth. A self-invoking tool that
    // posts a message back through this endpoint cannot drive an
    // unbounded agent chain. Caller may pass `depth`; we reject any
    // request at depth > 3. This is a coarse safety; an attacker with
    // an admin JWT could still POST depth=0 explicitly, so the real
    // defence is a per-agent concurrency cap, which is out of scope.
    const depth = parsedInvoke.depth;
    if (depth > 3) {
      return json({ error: "max_recursion_depth_exceeded" }, { status: 422 });
    }
    const contentValidation = validateMessageContent(body.content);
    if (!contentValidation.valid) {
      return json({ error: contentValidation.error }, { status: 400 });
    }

    // Audit F-39: the DO is keyed by raw roomId (globally, not per project), so
    // invoking an agent into a room of another project would fan out there.
    // Verify membership/access in the caller's project before any DO call.
    if (!(await canAccessRoom(env, auth, body.roomId))) {
      return json({ error: "room_not_found" }, { status: 404 });
    }

    const agentRow = await env.DB.prepare(
      "SELECT id, name, provider, model, config, system_prompt, context_fetch_url, tool_execute_url, tools_schema, rate_limit_rpm, allowed_tools FROM bots WHERE id = ? AND project_id = ?"
    )
      .bind(agentId, auth.projectId)
      .first();
    if (!agentRow) {
      const createdAt = new Date().toISOString();
      const runId = crypto.randomUUID();
      await env.DB.prepare(
        "INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(runId, auth.projectId, agentId, body.roomId, "failed", 0, 0, 0, 0, "agent_not_found", createdAt)
        .run();
      await incrementOperationalMetric(env, { metricName: "agent_runs_failed", projectId: auth.projectId, value: 1 }).catch(() => {});
      ctx.waitUntil(
        maybeAutoCaptureFailedAgentRun(env, { projectId: auth.projectId, runId }).catch(() => {}),
      );
      return json({ error: "agent not found" }, { status: 404 });
    }

    // Confidential rooms refuse agents before quota, the agent DO and any
    // LLM call: room content there is client ciphertext only (design 2).
    if (await isRoomConfidential(env, auth.projectId, body.roomId)) {
      logInfo("agent.invoke_blocked_confidential_room", {
        ...requestLogCtx,
        projectId: auth.projectId,
        agentId,
        roomId: body.roomId,
      });
      return json(
        { error: CONFIDENTIAL_ROOM_ERROR, reason: CONFIDENTIAL_ROOM_ERROR, roomId: body.roomId },
        { status: 403 },
      );
    }

    // Trust OS-lite kill-switch: a disabled agent is refused before quota,
    // rate limit, the agent DO and any LLM call.
    const killSwitch = await checkAgentDisabled(env, auth.projectId, agentId);
    if (killSwitch.disabled) {
      logInfo("agent.invoke_blocked_disabled", {
        ...requestLogCtx,
        projectId: auth.projectId,
        agentId,
        roomId: body.roomId,
      });
      return json(
        { error: "agent_disabled", reason: "agent_disabled", agentId },
        { status: 403 },
      );
    }

    const agentPolicy = resolveAgentPolicy(getFluxyConfig(), agentId);
    if (agentPolicy.mention === false) {
      return json({ error: "agent_invoke_denied" }, { status: 403 });
    }

    const agentRateLimit = await checkAndConsumeRateLimit(env, {
      key: `agent:${auth.projectId}:${agentId}`,
      limit: Number(agentRow.rate_limit_rpm || 60),
      windowSeconds: 60,
    });
    if (!agentRateLimit.allowed) {
      return json({ error: "agent_rate_limit_exceeded", retryAfterSeconds: agentRateLimit.retryAfterSeconds }, { status: 429, headers: { "Retry-After": String(agentRateLimit.retryAfterSeconds) } });
    }

    // Audit F-47: a quota check that errors must not fail open.
    let quotaResult;
    try {
      quotaResult = await checkAndConsumeProjectQuota(env, {
        projectId: auth.projectId,
        metricName: "agent_invokes",
        amount: 1,
      });
    } catch (err) {
      logError("agents.quota_check_failed", err, { projectId: auth.projectId });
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

    // G1 anti-runaway budgets: the monthly per-room token cap (same gate as
    // mention invokes) plus the optional hourly invoke kill-switch
    // (AGENT_INVOKE_BUDGET_PER_ROOM_PER_HOUR). Both answer 429 budget_exceeded
    // before any DO turn or LLM call. Unconfigured rooms pass unchanged.
    const roomBudget = await checkRoomAgentBudget(env, auth.projectId, body.roomId);
    if (!roomBudget.allowed) {
      logInfo("agent.invoke_blocked_budget", {
        ...requestLogCtx,
        projectId: auth.projectId,
        roomId: body.roomId,
        usedTokens: roomBudget.usedTokens,
        budget: roomBudget.budget,
        monthKey: roomBudget.monthKey,
      });
      return json(
        {
          error: "budget_exceeded",
          reason: roomBudget.reason || "room_agent_budget_exhausted",
          usedTokens: roomBudget.usedTokens,
          budget: roomBudget.budget,
          monthKey: roomBudget.monthKey,
        },
        { status: 429 },
      );
    }
    const hourlyBudget = await checkRoomHourlyInvokeBudget(env, auth.projectId, body.roomId);
    if (!hourlyBudget.allowed) {
      logInfo("agent.invoke_blocked_hourly_budget", {
        ...requestLogCtx,
        projectId: auth.projectId,
        roomId: body.roomId,
        usedInvokes: hourlyBudget.usedInvokes,
        budget: hourlyBudget.budget,
        retryAfterSeconds: hourlyBudget.retryAfterSeconds,
      });
      return json(
        {
          error: "budget_exceeded",
          reason: "agent_invoke_budget_exceeded",
          usedInvokes: hourlyBudget.usedInvokes,
          limit: hourlyBudget.budget,
          windowSeconds: hourlyBudget.windowSeconds,
          retryAfterSeconds: hourlyBudget.retryAfterSeconds,
          resetsAt: hourlyBudget.resetsAt,
        },
        { status: 429, headers: { "Retry-After": String(hourlyBudget.retryAfterSeconds || 3600) } },
      );
    }

    if (await isHumanHandoffActive(env, auth.projectId, body.roomId)) {
      return json(
        {
          error: "human_handoff_active",
          message: "AI invoke is paused while a human agent handles this room.",
        },
        { status: 409 },
      );
    }

    const doId = env.ROOM.idFromName(body.roomId);
    const doStub = env.ROOM.get(doId);

    const announceTyping = (isTyping) =>
      ctx.waitUntil(
        doStub.fetch("https://internal/announce", {
          method: "POST",
          headers: internalDoHeaders(env),
          body: JSON.stringify({ type: "agentTyping", agentId, isTyping }),
        }).catch(() => {})
      );

    announceTyping(true);

    const useStream = body.stream !== false;
    let streamHooks = null;
    let ranOnAgentDo = false;
    let doMessageId = null;
    let result;
    const roomRun = await invokeRoomRunAgent(env, {
      projectId: auth.projectId,
      roomId: body.roomId,
      agentId,
      userId: auth.userId,
      invokerRoles: auth.roles,
      content: contentValidation.content,
      traceId,
      stream: useStream,
      replyTo: body.replyTo || null,
    });
    if (roomRun?.run) {
      result = roomRun.run;
      ranOnAgentDo = true;
      // The DO owns the stream hooks; it returns the message it streamed (or
      // inserted) so the route can finalize Art.50 and answer with the id.
      doMessageId = toFiniteMessageId(roomRun.messageId);
    } else if (roomRun?.reason === "turn_queue_full") {
      announceTyping(false);
      return json(
        {
          error: "turn_queue_full",
          message: "The room agent is handling another turn. Retry shortly.",
          retryAfterSeconds: roomRun.retryAfterSeconds || 5,
        },
        { status: 429, headers: { "Retry-After": String(roomRun.retryAfterSeconds || 5) } },
      );
    }
    if (!result) {
      streamHooks = useStream
        ? createAgentStreamHooks(env, {
            projectId: auth.projectId,
            roomId: body.roomId,
            userId: agentId,
            parentId: body.replyTo || null,
          })
        : null;
      result = await executeAgentRun(env, {
        agentRow,
        projectId: auth.projectId,
        roomId: body.roomId,
        userMessage: contentValidation.content,
        userId: auth.userId,
        invokerRoles: auth.roles,
        traceId,
        streamHooks,
      });
    }

    announceTyping(false);

    const createdAt = new Date().toISOString();

    if (result.status === "completed" && result.content) {
      const contentValidation2 = validateMessageContent(result.content);
      const agentContent = contentValidation2.valid ? contentValidation2.content : result.content.slice(0, MAX_MESSAGE_LENGTH);
      const streamedMessageId = toFiniteMessageId(streamHooks?.getMessageId()) || doMessageId;
      let messageId = streamedMessageId;

      if (!messageId) {
        const insert = await env.DB.prepare(
          "INSERT INTO messages (project_id, room_id, user_id, content, created_at, parent_id, mentions, og_title, og_description, og_image, og_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
          .bind(auth.projectId, body.roomId, agentId, agentContent, createdAt, body.replyTo || null, null, null, null, null, null)
          .run();
        messageId = toFiniteMessageId(insert.meta.last_row_id);
      }

      if (messageId) {
        await finalizeAgentChatMessage(env, {
          roomId: body.roomId,
          projectId: auth.projectId,
          messageId,
          content: agentContent,
          userId: agentId,
          parentId: body.replyTo || null,
          createdAt,
          extraMetadata: { aiDisclosure: "AI assistant" },
        }).catch((err) => logError("agent.announce_failed", err, requestLogCtx));
      }

      await env.DB.prepare(
        "INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, tool_calls_json, context_fetched, iterations, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          result.runId, auth.projectId, agentId, body.roomId, "completed",
          result.latencyMs, result.inputTokens, result.outputTokens, result.estimatedCost,
          null,
          result.toolCalls.length ? JSON.stringify(result.toolCalls) : null,
          result.contextFetched, result.iterations, createdAt
        )
        .run();

      logInfo("agent.invoke_completed", { ...requestLogCtx, projectId: auth.projectId, agentId, roomId: body.roomId, runId: result.runId, latencyMs: result.latencyMs, iterations: result.iterations, toolCallsCount: result.toolCalls.length, streamed: !!streamedMessageId });

      ctx.waitUntil(
        writeAuditEvent(env, {
          projectId: auth.projectId,
          action: "agent.invoke",
          actorUserId: auth.userId,
          targetType: "agent",
          targetId: agentId,
          traceId,
          metadata: {
            runId: result.runId,
            roomId: body.roomId,
            status: "completed",
            delegatedByUserId: auth.userId,
            onBehalfOf: auth.userId,
            ranOnAgentDo,
            latencyMs: result.latencyMs,
            iterations: result.iterations,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            estimatedCost: result.estimatedCost,
            streamed: !!streamedMessageId,
          },
        }).catch(() => {})
      );

      if (!streamedMessageId) {
        ctx.waitUntil(
          safeSchedulePostMessageAutomations(env, {
            projectId: auth.projectId,
            roomId: body.roomId,
            authorUserId: agentId,
            messageId,
            content: agentContent,
            traceId,
          })
        );
      }

      return json({
        run: { id: result.runId, status: "completed", latencyMs: result.latencyMs, inputTokens: result.inputTokens, outputTokens: result.outputTokens, estimatedCost: result.estimatedCost, iterations: result.iterations, toolCalls: result.toolCalls, createdAt },
        message: {
          id: messageId,
          roomId: body.roomId,
          userId: agentId,
          senderId: agentId,
          content: agentContent,
          createdAt,
        },
      });
    }

    await env.DB.prepare(
      "INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, tool_calls_json, context_fetched, iterations, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        result.runId, auth.projectId, agentId, body.roomId, "failed",
        result.latencyMs, result.inputTokens, result.outputTokens, 0,
        result.error,
        result.toolCalls.length ? JSON.stringify(result.toolCalls) : null,
        result.contextFetched, result.iterations, createdAt
      )
      .run();
    await incrementOperationalMetric(env, { metricName: "agent_runs_failed", projectId: auth.projectId, value: 1 }).catch(() => {});
    ctx.waitUntil(
      maybeAutoCaptureFailedAgentRun(env, { projectId: auth.projectId, runId: result.runId }).catch(
        () => {},
      ),
    );
    logError("agent.invoke_failed", new Error(result.error || "unknown"), { ...requestLogCtx, projectId: auth.projectId, agentId, roomId: body.roomId, runId: result.runId });
    ctx.waitUntil(
      writeAuditEvent(env, {
        projectId: auth.projectId,
        action: "agent.invoke",
        actorUserId: auth.userId,
        targetType: "agent",
        targetId: agentId,
        traceId,
        metadata: { runId: result.runId, roomId: body.roomId, status: "failed", error: result.error },
      }).catch(() => {})
    );
    return json({ error: result.error || "agent invoke failed", runId: result.runId }, { status: 500 });
  }

  if (
    url.pathname.startsWith("/agents/") &&
    url.pathname.endsWith("/runs") &&
    request.method === "GET"
  ) {
    const auth = await verifyJwtAndGetContext(request, env).catch((err) => {
      if (err instanceof Response) throw err;
      console.error("JWT verify error", err);
      return null;
    });
    if (!auth) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    const agentId = url.pathname.split("/")[2];
    const limit = Number(url.searchParams.get("limit") || "50");
    const rows = await env.DB.prepare(
      "SELECT id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, room_id, tool_calls_json, context_fetched, iterations, partial_content, updated_at, created_at FROM agent_runs WHERE project_id = ? AND agent_id = ? ORDER BY created_at DESC LIMIT ?"
    )
      .bind(auth.projectId, agentId, limit)
      .all();
    const runs = (rows.results || []).map((row) => {
      let toolCalls = [];
      if (row.tool_calls_json) {
        try {
          toolCalls = JSON.parse(row.tool_calls_json);
        } catch {
          toolCalls = [];
        }
      }
      return {
        id: row.id,
        status: row.status,
        latency_ms: row.latency_ms,
        input_tokens: row.input_tokens,
        output_tokens: row.output_tokens,
        estimated_cost: row.estimated_cost,
        error: row.error,
        room_id: row.room_id,
        tool_calls: toolCalls,
        context_fetched: row.context_fetched,
        iterations: row.iterations,
        // Durable partial from an interrupted stream (0263); null on pre-0263 rows.
        partial_content: row.partial_content ?? null,
        updated_at: row.updated_at ?? null,
        created_at: row.created_at,
      };
    });
    return json({ runs });
  }

  // Bot message injection: POST /rooms/:id/messages/from-bot
  if (
    url.pathname.startsWith("/rooms/") &&
    url.pathname.endsWith("/messages/from-bot") &&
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
    const { projectId: authProjectId } = auth;
    const parts = url.pathname.split("/");
    const roomId = parts[2];
    const body = await request.json().catch(() => null);
    if (!body || !body.botId || !body.content) {
      return json({ error: "botId and content required" }, { status: 400 });
    }

    // Optional: validate bot exists for this project
    const botRow = await env.DB.prepare(
      "SELECT id FROM bots WHERE id = ? AND project_id = ?"
    )
      .bind(body.botId, authProjectId)
      .first();
    if (!botRow) {
      return json({ error: "bot not found" }, { status: 404 });
    }

    const createdAt = new Date().toISOString();
    const content = body.content;
    const parentId = body.replyTo || null;
    const mentions = extractMentions(content);
    const firstUrl = extractFirstUrl(content);
    let preview = null;
    if (firstUrl && env.OG_PREVIEW_ENABLED !== "false") {
      preview = await fetchOgPreview(firstUrl, env);
    }

    const resInsert = await env.DB.prepare(
      "INSERT INTO messages (project_id, room_id, user_id, content, created_at, parent_id, mentions, og_title, og_description, og_image, og_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        authProjectId,
        roomId,
        body.botId,
        content,
        createdAt,
        parentId,
        mentions.length ? JSON.stringify(mentions) : null,
        preview?.title || null,
        preview?.description || null,
        preview?.imageUrl || null,
        preview?.url || null
      )
      .run();

    const messageId = resInsert.meta.last_row_id;

    await finalizeAgentChatMessage(env, {
      roomId,
      projectId: authProjectId,
      messageId,
      content,
      userId: body.botId,
      parentId,
      createdAt,
      extraMetadata: { aiDisclosure: "AI assistant" },
    });

    ctx.waitUntil(
      safeSchedulePostMessageAutomations(env, {
        projectId: authProjectId,
        roomId,
        authorUserId: body.botId,
        messageId,
        content,
        traceId,
      })
    );

    return json({
      message: {
        id: messageId,
        roomId,
        senderId: body.botId,
        content,
        createdAt,
      },
    });
  }

  return null;
}
