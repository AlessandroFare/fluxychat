import { callLlmOpenAIStream } from "./llm-stream.js";
import {
  formatModelRef,
  isAnthropicConnection,
  normalizeAgentLlmFields,
  resolveLlmConnection,
  resolveLlmConnectionWithFallback,
} from "./llm-providers.js";
import { createAgentStreamHooks, roomStreamOp, isStreamStoppedError } from "./room-stream.js";
import { fanoutRoomInternal, internalDoHeaders } from "./room-shard.js";
import { isPrivateUrl } from "./url-ssrf.js";
import { logInfo, logError } from "./worker-log.js";
import { createLogger } from "./logger.js";
const agentLog = createLogger("agent-runtime");
import {
  MAX_TOOL_ITERATIONS,
  callLlmForConnection,
  extractLlmResponse,
  buildToolResultMessage,
  estimateCost,
} from "./agent-llm.js";
import { parseAgentToolAllowListFromEnv } from "./agent-tool-calls.js";
import { enforceToolPolicy } from "./ai-action-policy.js";
import { emitGenAiChatSpan, emitGenAiToolSpan, emitGenAiInvokeAgentSpan, tokenUsageFromLlmResponse } from "./genai-spans.js";
import { classifyDoFailure } from "./do-retry-taxonomy.js";
import { executeToolCall, fetchAppContext } from "./agent-tools.js";
import {
  isNestedAgentToolName,
  runNestedAgentTool,
  withNestedAgentTool,
} from "./agent-nested-run.js";
import { safeJsonParse, truncateForStorage } from "./storage-utils.js";
import { buildToolsWithOverrides } from "./tool-overrides.js";
import { createPlan, addTask, updateTaskStatus, getPlanProgress } from "./plan.js";
import { cardToFallbackText } from "./cards.js";
import { createSentMessage } from "./sent-message.js";
import { createThreadStateStore } from "./thread-state.js";
import { resolveAppKv } from "./app-kv.js";
import { invokeRoomRunAgent } from "./agent-do-session.js";
import { createLLMMiddleware, wrapLanguageModel, createLoggingMiddleware } from "./llm-middleware.js";
import { createLoopController, LOOP_PRESETS } from "./loop-control.js";
import { createApprovalStore, createApprovalGate } from "./hitl-approval.js";
import { createD1ApprovalStore } from "./hitl-approval-d1.js";
import { getRoomApprovalChain, getRoomConfig } from "./room-config.js";
import { snapshotApprovalChain } from "./room-approval-chain.js";
import { createPolicyAwareApprovalGate, getProjectToolPolicy, resolveOnHoldPhrase } from "./agent-tool-policy.js";
import {
  MAX_MESSAGE_LENGTH,
  validateMessageContent,
} from "./message-validation.js";
import { safeSchedulePostMessageAutomations } from "./post-message-automations-safe.js";
import { CONFIDENTIAL_ROOM_ERROR, isRoomConfidential } from "./confidential-rooms.js";
import { isHumanHandoffActive } from "./room-handoff.js";
import {
  evaluateTwoKeyTurn,
  parseMarkdownHostAllowlist,
  rewriteUntrustedMarkdown,
  stripHiddenUnicode,
  twoKeyGuardEnabled,
  wrapTwoKeyApprovalGate,
} from "./shared-room-agent-guard.js";
import {
  applySystemOneToolPass,
  buildClmRoomState,
  clmChoice,
  filterAgentRowsByHandle,
  isSystemOneConfigured,
  logClmFeed,
  shouldSystemOneEscalate,
  wrapClmApprovalGate,
} from "./clm-system-one.js";
import { buildWebSearchContext, compactResearchUserMessage, detectResearchMode } from "./web-search.js";
import { composeAgentSystemPrompt } from "./fluxychat-product-knowledge.js";
import { listCommands } from "./room-commands.js";
import { getModelCapabilities } from "./llm-model-catalog.js";
import {
  imagePartsFromAttachments,
  loadAttachmentsByMessageIds,
  userContentWithImages,
} from "./agent-vision.js";
import { persistArt50OnAgentMessage } from "./art-50-mark.js";
import { getProjectEuAiActSettings } from "./eu-ai-act-compliance.js";
import {
  APPROVAL_RESPONSE_SCHEMA,
  createAgUiInterruptStore,
  interruptRowToAgUi,
  mergeClientTools,
} from "./ag-ui-interrupts.js";

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Remove legacy `[speakerId]:` prefixes echoed by some models. */
export function stripSpeakerPrefix(content, speakerId) {
  if (typeof content !== "string" || !speakerId) return content;
  const pattern = new RegExp(`^\\[${escapeRegExp(speakerId)}\\]:\\s*`, "i");
  return content.replace(pattern, "").trimStart();
}

export function sanitizeAgentReply(content, agentId, options = {}) {
  if (typeof content !== "string") return content;
  let out = stripSpeakerPrefix(content, agentId).trim();
  if (options.rewriteLinks) {
    out = rewriteUntrustedMarkdown(out, options.allowedHosts);
  }
  return out;
}

export function buildHistoryMessage(msg, { userId, agentId }) {
  const raw = typeof msg.content === "string" ? stripHiddenUnicode(msg.content).trim() : "";
  if (!raw) return null;
  if (msg.user_id === agentId) {
    return { role: "assistant", content: sanitizeAgentReply(raw, agentId) };
  }
  if (msg.user_id === userId) {
    return { role: "user", content: raw };
  }
  return { role: "user", content: `[${msg.user_id}]: ${raw}` };
}

export function toFiniteMessageId(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Best-effort realtime tool/run events for connected room clients. */
async function announceRoomEvent(env, roomId, payload, projectId) {
  try {
    const init = {
      method: "POST",
      headers: internalDoHeaders(env),
      body: JSON.stringify(payload, (_key, value) =>
        typeof value === "bigint" ? Number(value) : value,
      ),
    };
    if (projectId) {
      await fanoutRoomInternal(env, projectId, roomId, "/announce", init);
      return;
    }
    await env.ROOM.get(env.ROOM.idFromName(roomId)).fetch("https://internal/announce", init);
  } catch (err) {
    // Audit F-58: best-effort is fine, silence is not â€” a swallowed failure
    // hid realtime announce outages from operators.
    logError("agent.announce_failed", err, { roomId, projectId: projectId || null });
  }
}

/** Completing chat bubble so connected clients do not wait for a reload. */
export async function announceRoomChatMessage(env, {
  roomId,
  projectId,
  messageId,
  content,
  userId,
  parentId = null,
  createdAt,
  participantType = null,
  metadata = null,
}) {
  const id = toFiniteMessageId(messageId);
  if (!id || !env?.ROOM || !roomId) return;
  await announceRoomEvent(env, roomId, {
    type: "message",
    id,
    roomId,
    content,
    userId,
    senderId: userId,
    parentId,
    createdAt: createdAt || new Date().toISOString(),
    ...(participantType ? { participantType } : {}),
    ...(metadata ? { metadata } : {}),
  }, projectId);
}

export async function finalizeAgentChatMessage(env, {
  roomId,
  projectId,
  messageId,
  content,
  userId,
  parentId = null,
  createdAt,
  extraMetadata = null,
}) {
  const id = toFiniteMessageId(messageId);
  if (!id) return null;
  let firstContactDisclosure = true;
  try {
    const settings = await getProjectEuAiActSettings(env, projectId);
    firstContactDisclosure = settings.firstContactDisclosure !== false && settings.enforceAiDisclosure !== false;
  } catch {
    firstContactDisclosure = true;
  }
  const metadata = await persistArt50OnAgentMessage(env, {
    projectId,
    roomId,
    messageId: id,
    agentId: userId,
    createdAt,
    extraMetadata,
    firstContactDisclosure,
  });
  await announceRoomChatMessage(env, {
    roomId,
    projectId,
    messageId: id,
    content,
    userId,
    parentId,
    createdAt,
    participantType: "ai",
    metadata,
  });
  if (metadata?.firstContactInRoom) {
    await announceRoomEvent(env, roomId, {
      type: "server_event",
      name: "art50_first_contact",
      data: {
        notice: metadata.firstContactNotice,
        agentId: userId,
        messageId: id,
      },
      userId: userId || "system",
    }, projectId).catch(() => {});
  }
  return metadata;
}

export function mapBotRowToAgent(row) {
  const provider = row.provider || null;
  const model = row.model || null;
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    handle: row.handle || null,
    provider,
    model,
    modelRef: provider && model ? formatModelRef(provider, model) : null,
    capabilities: row.capabilities
      ? String(row.capabilities)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    config: row.config ? safeJsonParse(row.config) : null,
    systemPrompt: row.system_prompt || null,
    contextFetchUrl: row.context_fetch_url || null,
    toolExecuteUrl: row.tool_execute_url || null,
    toolsSchema: row.tools_schema ? safeJsonParse(row.tools_schema) : null,
    rateLimitRpm: row.rate_limit_rpm || null,
    createdAt: row.created_at,
  };
}

export async function upsertAgentFromBody(env, projectId, body) {
  if (body.contextFetchUrl && isPrivateUrl(body.contextFetchUrl, env)) {
    throw new Error("contextFetchUrl must not target private/internal networks");
  }
  if (body.toolExecuteUrl && isPrivateUrl(body.toolExecuteUrl, env)) {
    throw new Error("toolExecuteUrl must not target private/internal networks");
  }
  const llmBaseUrl = body.config?.llm?.baseUrl;
  if (llmBaseUrl && isPrivateUrl(llmBaseUrl, env)) {
    throw new Error("config.llm.baseUrl must not target private/internal networks");
  }
  const now = new Date().toISOString();
  const agentId = body.id || crypto.randomUUID();
  const llmFields = normalizeAgentLlmFields(body.provider, body.model);
  await env.DB.prepare(
    "INSERT OR REPLACE INTO bots (id, project_id, name, webhook_url, handle, provider, model, capabilities, config, system_prompt, context_fetch_url, tool_execute_url, tools_schema, rate_limit_rpm, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM bots WHERE id = ?), ?))"
  )
    .bind(
      agentId,
      projectId,
      body.name,
      body.webhookUrl || null,
      body.handle || null,
      llmFields.provider,
      llmFields.model,
      Array.isArray(body.capabilities)
        ? body.capabilities.join(",")
        : body.capabilities || null,
      body.config ? JSON.stringify(body.config) : null,
      body.systemPrompt || null,
      body.contextFetchUrl || null,
      body.toolExecuteUrl || null,
      body.toolsSchema ? JSON.stringify(body.toolsSchema) : null,
      body.rateLimitRpm || null,
      agentId,
      now
    )
    .run();
  return {
    id: agentId,
    projectId,
    name: body.name,
    handle: body.handle || null,
    provider: llmFields.provider,
    model: llmFields.model,
    modelRef: llmFields.modelRef,
    capabilities: Array.isArray(body.capabilities)
      ? body.capabilities
      : body.capabilities
      ? String(body.capabilities)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    config: body.config || null,
    systemPrompt: body.systemPrompt || null,
    contextFetchUrl: body.contextFetchUrl || null,
    toolExecuteUrl: body.toolExecuteUrl || null,
    toolsSchema: body.toolsSchema || null,
    rateLimitRpm: body.rateLimitRpm || null,
    createdAt: now,
  };
}

/** Normalize @handle / handle for mention lookups (DB may store either form). */
export function normalizeMentionHandle(handle) {
  return String(handle || "")
    .replace(/^@/, "")
    .trim()
    .toLowerCase();
}

/**
 * Agent-run durability (0263): a streaming run writes a `running` row up
 * front and throttled partial_content updates while tokens flow, so the text
 * generated so far survives disconnects/hibernation in D1. The next invoke in
 * the room continues a stale run from this partial (0264). All helpers are
 * best-effort: on a database without the 0263 columns they log and no-op.
 */
export async function upsertRunningAgentRun(env, { runId, projectId, agentId, roomId, createdAt }) {
  try {
    await env.DB.prepare(
      "INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, partial_content, updated_at, created_at) VALUES (?, ?, ?, ?, 'running', '', ?, ?) ON CONFLICT(id) DO UPDATE SET status = 'running', updated_at = excluded.updated_at"
    ).bind(runId, projectId, agentId, roomId, createdAt, createdAt).run();
  } catch (err) {
    logError("agent.run_start_persist_failed", err, { projectId, agentId, roomId, runId });
  }
}

export async function updateAgentRunPartial(env, runId, partialContent) {
  try {
    await env.DB.prepare(
      "UPDATE agent_runs SET partial_content = ?, updated_at = ? WHERE id = ? AND status = 'running'"
    ).bind(partialContent, new Date().toISOString(), runId).run();
  } catch (err) {
    logError("agent.run_partial_persist_failed", err, { runId });
  }
}

export async function finalizeAgentRunRecord(env, { runId, status, content, error }) {
  try {
    await env.DB.prepare(
      "UPDATE agent_runs SET status = ?, partial_content = COALESCE(?, partial_content), error = COALESCE(?, error), updated_at = ? WHERE id = ?"
    ).bind(status, content ?? null, error ?? null, new Date().toISOString(), runId).run();
  } catch (err) {
    logError("agent.run_finalize_persist_failed", err, { runId });
  }
}

/**
 * Automatic resume (0264): per-iteration LLM checkpoint + stale-run lookup.
 * A run left `running` with a durable partial (disconnect, hibernation,
 * worker death) is resumed on the next invoke in the same room: the caller
 * appends the partial as an assistant-prefix message and the model
 * continues it. The old row is finalized as "resumed" — audit trail kept.
 */
const RUN_CHECKPOINT_MAX_CHARS = 65_536;

export function serializeRunCheckpoint(messages) {
  if (!Array.isArray(messages) || !messages.length) return null;
  const slim = messages.map((m) => {
    if (typeof m?.content === "string") return { role: m.role, content: m.content };
    if (Array.isArray(m?.content)) {
      const text = m.content
        .filter((p) => p?.type === "text" && typeof p.text === "string")
        .map((p) => p.text)
        .join("");
      return { role: m.role, content: text };
    }
    return { role: m?.role || "user", content: "" };
  });
  let json = JSON.stringify(slim);
  while (json.length > RUN_CHECKPOINT_MAX_CHARS && slim.length > 2) {
    // Drop the oldest non-system message first; keep system + recent tail.
    const dropIdx = slim.findIndex((m, idx) => idx > 0 && m.role !== "system");
    if (dropIdx < 0) break;
    slim.splice(dropIdx, 1);
    json = JSON.stringify(slim);
  }
  return json.length > RUN_CHECKPOINT_MAX_CHARS ? json.slice(0, RUN_CHECKPOINT_MAX_CHARS) : json;
}

export async function updateAgentRunCheckpoint(env, runId, checkpointJson) {
  if (!checkpointJson) return;
  try {
    await env.DB.prepare(
      "UPDATE agent_runs SET checkpoint_json = ?, updated_at = ? WHERE id = ? AND status = 'running'"
    ).bind(checkpointJson, new Date().toISOString(), runId).run();
  } catch (err) {
    logError("agent.run_checkpoint_persist_failed", err, { runId });
  }
}

export async function findStaleRunningAgentRun(env, { projectId, roomId, agentId, staleMs = 120_000, now = Date.now() }) {
  try {
    const row = await env.DB.prepare(
      "SELECT id, partial_content, checkpoint_json, updated_at FROM agent_runs WHERE project_id = ? AND room_id = ? AND agent_id = ? AND status = 'running' AND partial_content IS NOT NULL AND partial_content <> '' ORDER BY created_at DESC LIMIT 1"
    ).bind(projectId, roomId, agentId).first();
    if (!row?.id || !row.partial_content) return null;
    const updatedMs = Date.parse(row.updated_at || "");
    if (!Number.isFinite(updatedMs) || now - updatedMs < staleMs) return null;
    return {
      runId: row.id,
      partialContent: String(row.partial_content),
      checkpointJson: row.checkpoint_json || null,
    };
  } catch (err) {
    logError("agent.run_resume_lookup_failed", err, { projectId, roomId, agentId });
    return null;
  }
}

export async function persistMentionAgentRun(env, { runId, projectId, agentId, roomId, result, createdAt, errorOverride = null }) {
  const status = result.status === "completed" ? "completed" : "failed";
  const errorText = errorOverride ?? result.error ?? null;
  const metrics = [
    status,
    result.latencyMs ?? 0,
    result.inputTokens ?? 0,
    result.outputTokens ?? 0,
    result.estimatedCost ?? 0,
    errorText,
    result.toolCalls?.length ? JSON.stringify(result.toolCalls) : null,
    result.contextFetched ?? 0,
    result.iterations ?? 0,
  ];
  let finalized = false;
  try {
    const upd = await env.DB.prepare(
      "UPDATE agent_runs SET status = ?, latency_ms = ?, input_tokens = ?, output_tokens = ?, estimated_cost = ?, error = ?, tool_calls_json = ?, context_fetched = ?, iterations = ?, partial_content = COALESCE(?, partial_content), updated_at = ? WHERE id = ?"
    ).bind(...metrics, result.content ?? null, createdAt, runId).run();
    finalized = Number(upd?.meta?.changes ?? 0) > 0;
  } catch (err) {
    logError("agent.mention_invoke_finalize_update_failed", err, { projectId, agentId, roomId, runId });
  }
  if (!finalized) {
    try {
      await env.DB.prepare(
        "INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, tool_calls_json, context_fetched, iterations, partial_content, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(runId, projectId, agentId, roomId, ...metrics, result.content ?? null, createdAt, createdAt).run();
    } catch (err) {
      try {
        await env.DB.prepare(
          "INSERT INTO agent_runs (id, project_id, agent_id, room_id, status, latency_ms, input_tokens, output_tokens, estimated_cost, error, tool_calls_json, context_fetched, iterations, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(runId, projectId, agentId, roomId, ...metrics, createdAt).run();
      } catch (fallbackErr) {
        logError("agent.mention_invoke_persist_failed", fallbackErr, { projectId, agentId, roomId, runId });
      }
    }
  }
  if (status === "completed") {
    const tokens = Number(result.inputTokens ?? 0) + Number(result.outputTokens ?? 0);
    void import("./stripe-agent-meter.js")
      .then((m) =>
        m.reportStripeAgentTokenMeter(env, { projectId, tokens, identifier: runId }),
      )
      .catch(() => {});
  }
}

/** Per-invoke budget hold estimate (the default per-call max output, 1024). */
const ROOM_AGENT_INVOKE_HOLD_TOKENS = 1024;

export async function invokeMentionedAgents(
  env,
  projectId,
  roomId,
  userId,
  content,
  mentions,
  traceId,
  parentId = null,
  options = {},
) {
  const resolvedParentId =
    parentId != null && Number.isFinite(Number(parentId))
      ? Math.floor(Number(parentId))
      : null;
  const agentHandles = mentions.map((m) => (m.startsWith("@") ? m.slice(1) : m));
  if (!agentHandles.length) return;

  const normalized = [
    ...new Set(agentHandles.map((h) => normalizeMentionHandle(h)).filter(Boolean)),
  ];
  if (!normalized.length) return;

  if (await isHumanHandoffActive(env, projectId, roomId)) {
    logInfo("agent.mention_invoke_skipped_handoff", { projectId, roomId });
    return;
  }

  // Confidential rooms: agents never enter (content is client ciphertext).
  // Refused here, before budget holds, history reads and any LLM call.
  if (await isRoomConfidential(env, projectId, roomId)) {
    logInfo("agent.invoke_blocked_confidential_room", { projectId, roomId });
    await announceRoomEvent(env, roomId, {
      type: CONFIDENTIAL_ROOM_ERROR,
      reason: CONFIDENTIAL_ROOM_ERROR,
      roomId,
    }, projectId);
    return;
  }

  // F2 hard circuit breaker: reject BEFORE any LLM call when the room's
  // monthly agent-token budget is exhausted. This is the single choke point
  // every mention-driven invocation passes through.
  const { checkRoomAgentBudget, checkRoomHourlyInvokeBudget, tryReserveRoomAgentTokens, releaseRoomAgentTokens } =
    await import("./agent-budget.js");
  const budget = await checkRoomAgentBudget(env, projectId, roomId);
  if (!budget.allowed) {
    logInfo("agent.invoke_blocked_budget", {
      projectId,
      roomId,
      usedTokens: budget.usedTokens,
      budget: budget.budget,
      monthKey: budget.monthKey,
    });
    await announceRoomEvent(env, roomId, {
      type: "agent_budget_exceeded",
      roomId,
      usedTokens: budget.usedTokens,
      budget: budget.budget,
      monthKey: budget.monthKey,
    }, projectId);
    return;
  }

  // G1 hourly invoke kill-switch: AGENT_INVOKE_BUDGET_PER_ROOM_PER_HOUR caps
  // invokes per room over a rolling hour. Unset means no cap and no extra
  // D1 read. Blocked mentions never reach an LLM call; nested agent tool
  // runs are not invokes and are not counted here.
  const hourlyBudget = await checkRoomHourlyInvokeBudget(env, projectId, roomId);
  if (!hourlyBudget.allowed) {
    logInfo("agent.invoke_blocked_hourly_budget", {
      projectId,
      roomId,
      usedInvokes: hourlyBudget.usedInvokes,
      budget: hourlyBudget.budget,
      retryAfterSeconds: hourlyBudget.retryAfterSeconds,
    });
    await announceRoomEvent(env, roomId, {
      type: "agent_budget_exceeded",
      reason: "agent_invoke_budget_exceeded",
      roomId,
      usedInvokes: hourlyBudget.usedInvokes,
      budget: hourlyBudget.budget,
      windowSeconds: hourlyBudget.windowSeconds,
      retryAfterSeconds: hourlyBudget.retryAfterSeconds,
      resetsAt: hourlyBudget.resetsAt,
    }, projectId);
    return;
  }

  let holdTokens = 0;
  if (budget.budget != null) {
    // Audit fix M5: hold a per-invoke estimate, not the whole remaining budget
    // â€” holding everything let one in-flight run reject every concurrent
    // mention. Near exhaustion (< estimate) the remainder is still held whole.
    const hold = Math.max(
      1,
      Math.min(Number(budget.remaining) || 1, ROOM_AGENT_INVOKE_HOLD_TOKENS),
    );
    const reserved = await tryReserveRoomAgentTokens(
      env,
      projectId,
      roomId,
      hold,
      budget.monthKey,
    );
    if (!reserved.ok) {
      logInfo("agent.invoke_blocked_budget", {
        projectId,
        roomId,
        usedTokens: budget.usedTokens,
        budget: budget.budget,
        monthKey: budget.monthKey,
        reason: "reserve_lost_race",
      });
      await announceRoomEvent(env, roomId, {
        type: "agent_budget_exceeded",
        roomId,
        usedTokens: budget.usedTokens,
        budget: budget.budget,
        monthKey: budget.monthKey,
      }, projectId);
      return;
    }
    holdTokens = reserved.held;
  }

  try {
  const placeholders = normalized.map(() => "?").join(",");
  const agentRows = await env.DB.prepare(
    `SELECT id, name, handle, provider, model, config, system_prompt, context_fetch_url, tool_execute_url, tools_schema, rate_limit_rpm, allowed_tools FROM bots WHERE project_id = ? AND LOWER(REPLACE(handle, '@', '')) IN (${placeholders})`
  )
    .bind(projectId, ...normalized)
    .all();

  if (!(agentRows.results || []).length) {
    logInfo("agent.mention_invoke_no_matching_bot", { projectId, roomId, handles: normalized });
    return;
  }

  // Trust OS-lite kill-switch: a disabled agent is dropped here, before the
  // handle router and before any LLM call. Other mentioned agents still run.
  const { checkAgentDisabled } = await import("./agent-kill-switch.js");
  let mentionAgentRows = [];
  for (const agentRow of agentRows.results || []) {
    const killSwitch = await checkAgentDisabled(env, projectId, agentRow.id);
    if (killSwitch.disabled) {
      logInfo("agent.invoke_blocked_disabled", { projectId, roomId, agentId: agentRow.id });
      await announceRoomEvent(env, roomId, {
        type: "agent_disabled",
        reason: "agent_disabled",
        roomId,
        agentId: agentRow.id,
      }, projectId);
      continue;
    }
    mentionAgentRows.push(agentRow);
  }
  if (!mentionAgentRows.length) return;
  if (mentionAgentRows.length >= 2 && isSystemOneConfigured(env)) {
    const criteria = {};
    for (const row of mentionAgentRows) {
      const key = normalizeMentionHandle(row.handle);
      if (key && !criteria[key]) criteria[key] = `${row.name || key} (@${key})`;
    }
    if (Object.keys(criteria).length >= 2) {
      let historyRows = [];
      try {
        const hist = await env.DB.prepare(
          "SELECT user_id, content FROM messages WHERE project_id = ? AND room_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 12",
        )
          .bind(projectId, roomId)
          .all();
        historyRows = (hist.results || []).reverse();
      } catch {
        historyRows = [];
      }
      const picked = await clmChoice(env, {
        state: buildClmRoomState(content, historyRows),
        questionId: "handle",
        instructions: "Which room agent should answer this mention?",
        criteria,
      });
      if (picked.ok) {
        mentionAgentRows = filterAgentRowsByHandle(mentionAgentRows, picked.choice);
        const { recordRoomDecision, choiceMargin } = await import("./room-decisions.js");
        recordRoomDecision(env, {
          projectId,
          roomId,
          kind: "shouldRespond",
          mode: "enforce",
          choice: picked.choice,
          options: criteria,
          probabilities: picked.probabilities,
          margin: choiceMargin(picked.probabilities),
          model: "system_one",
        }).catch(() => {});
        logClmFeed(env, {
          projectId,
          roomId,
          userId,
          body: `clm handle_router choice=${picked.choice}`,
          status: "ok",
        }).catch(() => {});
      }
    }
  }

  for (const agentRow of mentionAgentRows) {
    try {
      await announceRoomEvent(env, roomId, {
        type: "agentTyping",
        agentId: agentRow.id,
        isTyping: true,
      }, projectId);

      let result = null;
      let mentionMessageId = null;
      let streamedByHooks = false;
      const roomRun = await invokeRoomRunAgent(env, {
        projectId,
        roomId,
        agentId: agentRow.id,
        userId,
        content,
        traceId,
        replyTo: resolvedParentId,
        attachments: options.attachments,
      });
      if (roomRun?.run) {
        // Ran on the room's agent DO: turns are serialized per room (TurnQueue).
        result = roomRun.run;
        mentionMessageId = toFiniteMessageId(roomRun.messageId);
        streamedByHooks = Boolean(mentionMessageId);
      } else if (roomRun?.reason === "turn_queue_full") {
        logInfo("agent.mention_turn_queue_full", { projectId, roomId, agentId: agentRow.id });
      } else {
        // No AGENT binding / DO unreachable: run inline on this caller.
        const streamHooks = createAgentStreamHooks(env, {
          projectId,
          roomId,
          userId: agentRow.id,
          parentId: resolvedParentId,
        });
        result = await executeAgentRun(env, {
          agentRow,
          projectId,
          roomId,
          userMessage: content,
          userId,
          traceId,
          streamHooks,
          attachments: options.attachments,
        });
        mentionMessageId = toFiniteMessageId(streamHooks.getMessageId());
        streamedByHooks = Boolean(mentionMessageId);
      }

      if (result && result.status === "completed" && result.content) {
        const createdAt = new Date().toISOString();
        const contentValidation = validateMessageContent(result.content);
        const agentContent = contentValidation.valid ? contentValidation.content : result.content.slice(0, MAX_MESSAGE_LENGTH);

        if (!mentionMessageId) {
          const agentMsgInsert = await env.DB.prepare(
            "INSERT INTO messages (project_id, room_id, user_id, content, created_at, parent_id, mentions, og_title, og_description, og_image, og_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
          )
            .bind(
              projectId,
              roomId,
              agentRow.id,
              agentContent,
              createdAt,
              resolvedParentId,
              null,
              null,
              null,
              null,
              null,
            )
            .run();
          mentionMessageId = toFiniteMessageId(agentMsgInsert.meta.last_row_id);
        }

        if (mentionMessageId) {
          await finalizeAgentChatMessage(env, {
            roomId,
            projectId,
            messageId: mentionMessageId,
            content: agentContent,
            userId: agentRow.id,
            parentId: resolvedParentId,
            createdAt,
            extraMetadata: { aiDisclosure: `${agentRow.name || "AI assistant"} (AI)` },
          }).catch(() => {});
        }

        if (mentionMessageId && !streamedByHooks) {
          await safeSchedulePostMessageAutomations(env, {
            projectId,
            roomId,
            authorUserId: agentRow.id,
            messageId: mentionMessageId,
            content: agentContent,
            traceId,
          });
        }

        logInfo("agent.mention_invoke_completed", { projectId, agentId: agentRow.id, roomId, runId: result.runId, streamed: true });
      } else if (result && result.status === "failed") {
        logInfo("agent.mention_invoke_failed", {
          projectId,
          agentId: agentRow.id,
          roomId,
          runId: result.runId,
          error: result.error,
        });
        const createdAt = new Date().toISOString();
        // Never surface the raw provider error in room-visible content (craft P1):
        // the technical detail stays on the run (persistMentionAgentRun below)
        // and in the worker log (agent.mention_invoke_failed).
        const errorContent =
          "I couldn't reply â€” my LLM provider returned an error. Check the agent run log in the console (provider settings: AI_BASE_URL / AI_API_KEY).";
        try {
          const insert = await env.DB.prepare(
            "INSERT INTO messages (project_id, room_id, user_id, content, created_at, parent_id, mentions, og_title, og_description, og_image, og_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
          )
            .bind(
              projectId,
              roomId,
              agentRow.id,
              errorContent,
              createdAt,
              resolvedParentId,
              null,
              null,
              null,
              null,
              null,
            )
            .run();
          await finalizeAgentChatMessage(env, {
            roomId,
            projectId,
            messageId: insert.meta.last_row_id,
            content: errorContent,
            userId: agentRow.id,
            parentId: resolvedParentId,
            createdAt,
            extraMetadata: { aiDisclosure: `${agentRow.name || "AI assistant"} (AI)` },
          }).catch(() => {});
        } catch (announceErr) {
          logError("agent.mention_invoke_error_announce_failed", announceErr, {
            projectId,
            agentId: agentRow.id,
            roomId,
          });
        }
      }

      if (result) {
        await persistMentionAgentRun(env, {
          runId: result.runId,
          projectId,
          agentId: agentRow.id,
          roomId,
          result,
          createdAt: new Date().toISOString(),
        });
      }

      await announceRoomEvent(env, roomId, {
        type: "agentTyping",
        agentId: agentRow.id,
        isTyping: false,
      }, projectId);
    } catch (err) {
      logError("agent.mention_invoke_error", err, { projectId, agentId: agentRow.id, roomId });
      const failedRunId = crypto.randomUUID();
      const errorText = truncateForStorage(err instanceof Error ? err.message : "agent_mention_invoke_failed");
      await persistMentionAgentRun(env, {
        runId: failedRunId,
        projectId,
        agentId: agentRow.id,
        roomId,
        result: {
          status: "failed",
          latencyMs: 0,
          inputTokens: 0,
          outputTokens: 0,
          estimatedCost: 0,
          toolCalls: [],
          contextFetched: 0,
          iterations: 0,
          error: errorText,
        },
        createdAt: new Date().toISOString(),
        errorOverride: errorText,
      });
      await announceRoomEvent(env, roomId, {
        type: "agentTyping",
        agentId: agentRow.id,
        isTyping: false,
      }, projectId);
    }
  }
  } finally {
    if (holdTokens) {
      await releaseRoomAgentTokens(env, projectId, roomId, holdTokens);
    }
  }
}

export async function executeAgentRun(env, { agentRow, projectId, roomId, userMessage, userId, invokerRoles, traceId, streamHooks, parentRunId = null, parentToolCallId = null, nestDepth = 0, skipRoomAnnounce = false, attachments = [], runId: requestedRunId = null, agUi = null }) {
  // Wall clock: loop-control compares this against Date.now() for maxTimeMs.
  const startTime = Date.now();
  const runId =
    typeof requestedRunId === "string" && requestedRunId.trim()
      ? requestedRunId.trim().slice(0, 128)
      : crypto.randomUUID();
  // Confidential-room backstop (design section 2): this is the single point
  // every run funnels through (mention inline fallback, HTTP invoke
  // fallback, Agent DO room runs, nested run_agent children), so the typed
  // refusal lands before any context read or LLM call on every path. Entry
  // routes answer 403 earlier; this keeps scheduled/direct callers honest.
  if (roomId && projectId && (await isRoomConfidential(env, projectId, roomId))) {
    logInfo("agent.run_blocked_confidential_room", { projectId, roomId, agentId: agentRow?.id, runId });
    return {
      runId,
      status: "failed",
      content: null,
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCost: 0,
      toolCalls: [],
      contextFetched: 0,
      iterations: 0,
      error: CONFIDENTIAL_ROOM_ERROR,
      reason: CONFIDENTIAL_ROOM_ERROR,
    };
  }
  // AG-UI surface (Phase 2): client tools, resume entries and interrupt mode.
  // Null for every WebSocket-driven run, so the primary protocol is unchanged.
  const agUiContext = agUi && typeof agUi === "object" ? agUi : null;
  const agUiThreadId = String(agUiContext?.threadId || roomId);
  const interruptOnApproval = agUiContext?.interruptOnApproval === true;
  const resumeInterrupts = Array.isArray(agUiContext?.resumeInterrupts)
    ? agUiContext.resumeInterrupts
    : [];
  const clientToolsInput = Array.isArray(agUiContext?.clientTools) ? agUiContext.clientTools : [];
  const extraMessages = Array.isArray(agUiContext?.extraMessages) ? agUiContext.extraMessages : [];
  const agUiInterruptStore = agUiContext ? createAgUiInterruptStore(env) : null;
  const interrupts = [];
  // Attribute live text frames to this run (AG-UI tap filters by runId).
  streamHooks?.setRunId?.(runId);
  // Automatic resume (0264): a previous run in this room left `running` with
  // a durable partial (disconnect/hibernation) continues from that partial
  // on this invoke. Nested runs never resume a parent.
  const resumeCandidate =
    nestDepth === 0 && !parentRunId
      ? await findStaleRunningAgentRun(env, { projectId, roomId, agentId: agentRow.id })
      : null;
  let resumeApplied = false;
  const lineagePayload =
    parentRunId
      ? {
          parentRunId,
          parentToolCallId,
          nestDepth: Math.max(0, Number(nestDepth) || 0),
        }
      : {};
  const announce = skipRoomAnnounce
    ? async () => {}
    : (payload) =>
        announceRoomEvent(
          env,
          roomId,
          {
            ...payload,
            // Explicit agent identity on every agentRun frame (completed,
            // failed, interrupted): clients attribute run status from the
            // frame instead of correlating runIds. Additive fields only.
            ...(payload.type === "agentRun" && payload.run
              ? {
                  agentId: agentRow.id,
                  run: {
                    agentId: agentRow.id,
                    agentHandle: agentRow.handle ?? null,
                    ...payload.run,
                  },
                }
              : {}),
            ...lineagePayload,
          },
          projectId,
        );

  agentLog.info("agent_lifecycle_onStart", { runId, agentId: agentRow.id, roomId, userId, traceId });

  // P22-F10: Track thread state for this agent run
  const appKv = resolveAppKv(env);
  const threadStateStore = appKv ? createThreadStateStore(appKv) : null;
  const threadKey = `${projectId}:${roomId}`;
  if (threadStateStore) {
    await threadStateStore.set(threadKey, {
      agentId: agentRow.id,
      runId,
      status: "running",
      startedAt: new Date().toISOString(),
    }, 300_000); // 5 min TTL
  }

  const agentConfig = agentRow.config
    ? typeof agentRow.config === "string"
      ? safeJsonParse(agentRow.config)
      : agentRow.config
    : null;
  const modelParams = agentConfig?.modelParams || {};
  const llmOpts = {
    maxTokens: modelParams.maxTokens || 1024,
    temperature: modelParams.temperature ?? 0.7,
    topP: modelParams.topP,
    frequencyPenalty: modelParams.frequencyPenalty,
    presencePenalty: modelParams.presencePenalty,
    stopSequences: modelParams.stopSequences,
    projectId,
    roomId,
    runId,
  };
  const { routeTurnLlm } = await import("./room-decisions.js");
  const routed = await routeTurnLlm(env, {
    projectId,
    roomId,
    userMessage,
    runId,
    agentId: agentRow.id,
  });
  if (routed.apply && routed.choice === "skip") {
    const latencyMs = Math.round(performance.now() - startTime);
    await announce({
      type: "agentRun",
      run: {
        id: runId,
        status: "completed",
        latency_ms: latencyMs,
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost: 0,
        room_id: roomId,
        tool_calls: [],
        iterations: 0,
        error: null,
        created_at: new Date().toISOString(),
      },
    });
    emitGenAiInvokeAgentSpan(env, {
      projectId,
      roomId,
      agentId: agentRow.id,
      agentName: agentRow.name || agentRow.handle || agentRow.id,
      runId,
      ok: true,
      startedAtMs: Date.now() - latencyMs,
      endedAtMs: Date.now(),
    });
    return {
      runId,
      status: "completed",
      content: "OK.",
      latencyMs,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCost: 0,
      toolCalls: [],
      contextFetched: 0,
      iterations: 0,
    };
  }

  const { primary: primaryResolved, fallback: fallbackResolved } = await resolveLlmConnectionWithFallback(env, {
    provider: agentRow.provider || null,
    model: agentRow.model || null,
    config: agentConfig,
    projectId,
  });
  if (!primaryResolved.ok || !primaryResolved.apiKey) {
    const latencyMs = Math.round(performance.now() - startTime);
    const errorText = !primaryResolved.ok
      ? (primaryResolved.error || "llm_provider_not_configured")
      : "llm_api_key_not_configured";
    await announce( {
      type: "agentRun",
      run: {
        id: runId,
        status: "failed",
        latency_ms: latencyMs,
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost: 0,
        room_id: roomId,
        tool_calls: [],
        iterations: 0,
        error: errorText,
        created_at: new Date().toISOString(),
      },
    });
    return {
      runId,
      status: "failed",
      content: null,
      latencyMs,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCost: 0,
      toolCalls: [],
      contextFetched: 0,
      iterations: 0,
      error: errorText,
    };
  }
  let connection = primaryResolved;
  if (routed.apply && routed.choice === "small") {
    llmOpts.maxTokens = Math.min(Number(llmOpts.maxTokens) || 1024, 256);
    const smallModel = String(env.ROOM_LLM_SMALL_MODEL || "").trim();
    if (smallModel) {
      const smallConn = await resolveLlmConnection(env, {
        provider: agentRow.provider || null,
        model: smallModel,
        config: agentConfig,
        projectId,
      });
      if (smallConn?.ok && smallConn.apiKey) connection = smallConn;
    }
  }
  const hasFallback = !!(fallbackResolved && fallbackResolved.ok);
  const { getRehearsalByRoomId, buildRehearsalAgentSystemPrompt } = await import("./rehearsal-rooms.js");
  const rehearsal = await getRehearsalByRoomId(env, projectId, roomId);
  const rehearsalPrompt = buildRehearsalAgentSystemPrompt(rehearsal);
  const { buildEmpathyPromptSuffix } = await import("./room-empathy.js");
  const empathySuffix = await buildEmpathyPromptSuffix(env, {
    projectId,
    roomId,
    userId,
  }).catch(() => "");
  const commandCatalog = await listCommands(env, { projectId }).catch(() => []);
  const customCommands = commandCatalog.filter((c) => !c.handler || !["help", "poll", "remind", "assign", "mute", "unmute", "pin", "unpin", "escalate", "summarize", "broadcast", "export", "members", "info", "clear"].includes(c.handler));
  const effectiveSystemPrompt = composeAgentSystemPrompt({
    tenantPrompt: agentRow.system_prompt,
    agentRow,
    rehearsalPrompt,
    empathyBlock: empathySuffix,
    customCommands,
  });
  const toolsSchemaRaw = agentRow.tools_schema;
  const contextFetchUrl = agentRow.context_fetch_url;
  const toolExecuteUrl = agentRow.tool_execute_url;
  const toolsSchema = toolsSchemaRaw ? safeJsonParse(toolsSchemaRaw) : null;
  let tools = Array.isArray(toolsSchema) && toolsSchema.length > 0 ? toolsSchema : null;

  // P22-D1: AI Tool Preset â€” only when tools can actually execute.
  if (!tools && toolExecuteUrl?.trim()) {
    const preset = agentConfig?.toolPreset || "reader";
    const overrides = agentConfig?.toolOverrides || {};
    const presetTools = buildToolsWithOverrides(preset, overrides);
    if (presetTools.length > 0) {
      tools = presetTools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.inputSchema,
        },
      }));
    }
  }

  // Builtin agents without tool_execute_url still get `run_agent` (room timeline).
  tools = withNestedAgentTool(tools, Boolean(toolExecuteUrl?.trim()));
  const { withAskHumanTool } = await import("./agent-inbox.js");
  tools = withAskHumanTool(tools);
  const { withRefundOrderTool } = await import("./demo-refund-tool.js");
  const demoRoomId = String(env.DEMO_ROOM_ID || "").trim();
  const assistantHandle = String(agentRow.handle || "")
    .replace(/^@/, "")
    .toLowerCase();
  if ((demoRoomId && roomId === demoRoomId) || assistantHandle === "assistant") {
    tools = withRefundOrderTool(tools);
  }
  // AG-UI client tools: the caller owns execution, the model only sees the
  // schema. A client tool never shadows a server tool of the same name.
  const { tools: mergedTools, clientToolNames } = mergeClientTools(tools, clientToolsInput);
  tools = mergedTools.length ? mergedTools : null;
  // Audit S-35: agent-level tool allow-list. NULL means "not set" (legacy
  // behaviour: trust the declared schema); an empty array means "deny all";
  // a non-empty array means "allow exactly these names". The list is
  // enforced at extraction time so an LLM that hallucinates a tool name
  // outside the allow-list is silently dropped.
  const allowedToolsRaw = agentRow.allowed_tools;
  const allowedToolsParsed = allowedToolsRaw != null ? safeJsonParse(allowedToolsRaw) : null;
  const toolAllowSet = Array.isArray(allowedToolsParsed)
    ? new Set(allowedToolsParsed.filter((n) => typeof n === "string"))
    : null;
  // Client tools execute on the client, not the server: they are not subject
  // to the server tool allow-list (the caller supplied them for this run).
  const effectiveAllowSet =
    toolAllowSet && clientToolNames.size
      ? new Set([...toolAllowSet, ...clientToolNames])
      : toolAllowSet;

  // Audit A-5: global env-driven allow-list. When the env var is set
  // (including to empty string), it is the highest-priority gate.
  // When the env var is absent, this is null and we fall through to
  // the DB-level `toolAllowSet` only.
  const envAllowList = parseAgentToolAllowListFromEnv(env);
  if (envAllowList !== null) {
    logInfo("tool-allowlist.env_active", {
      projectId,
      agentId: agentRow.id,
      allowListSize: envAllowList.size,
    });
  }

  const { resolveEuAiActRuntimePolicy, logEuAiActEvent } = await import("./eu-ai-act-compliance.js");
  const euAiActPolicy = await resolveEuAiActRuntimePolicy(env, {
    projectId,
    agentId: agentRow.id,
    agentName: agentRow.name,
    tools,
    agentConfig,
  });

  if (euAiActPolicy.blocked) {
    const latencyMs = Math.round(performance.now() - startTime);
    const errorText = euAiActPolicy.error || "eu_ai_act_blocked";
    await logEuAiActEvent(env, {
      projectId,
      agentId: agentRow.id,
      roomId,
      eventType: "agent_run_blocked",
      euRiskCategory: euAiActPolicy.profile?.euRiskCategory,
      metadata: { error: errorText, runId },
    }).catch(() => {});
    await announce( {
      type: "agentRun",
      run: {
        id: runId,
        status: "failed",
        latency_ms: latencyMs,
        input_tokens: 0,
        output_tokens: 0,
        estimated_cost: 0,
        room_id: roomId,
        tool_calls: [],
        iterations: 0,
        error: euAiActPolicy.message || errorText,
        created_at: new Date().toISOString(),
      },
    });
    return {
      runId,
      status: "failed",
      content: null,
      latencyMs,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCost: 0,
      toolCalls: [],
      contextFetched: 0,
      iterations: 0,
      error: euAiActPolicy.message || errorText,
      euAiActMetadata: euAiActPolicy.messageMetadata ?? null,
    };
  }

  const euAiActSystemSuffix = euAiActPolicy.systemPromptSuffix || "";
  const euAiActMessageMetadata = euAiActPolicy.messageMetadata ?? null;

  const allToolCalls = [];
  let contextFetched = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let iterations = 0;
  let lastContent = null;

  // P24-2: Loop control â€” configurable stop conditions per agent
  const loopPreset = agentConfig?.loopPreset || "standard";
  const loopConfig = LOOP_PRESETS[loopPreset] || LOOP_PRESETS.standard;
  const loopController = createLoopController({
    ...loopConfig,
    ...(agentConfig?.loopControl || {}),
  });

  // P23-2: HITL approval â€” gate sensitive tool calls (EU AI Act may override for high-risk)
  const approvalStore = appKv ? createApprovalStore(appKv) : null;
  const d1ApprovalStore = createD1ApprovalStore(env);
  const activeApprovalStore = d1ApprovalStore ?? approvalStore;
  const baseApprovalGate =
    euAiActPolicy.approvalGate ?? createApprovalGate(agentConfig?.approvalGate || {});
  const clmHitlCtx = { stateText: userMessage, projectId, roomId, userId, runId, agentId: agentRow.id };
  const twoKeyTurn = { readUntrusted: false, hasPrivateData: false };
  const { config: roomCfg } = await getRoomConfig(env, { projectId, roomId });
  const { withRefundOrderGate } = await import("./demo-refund-tool.js");
  const innerGate = wrapClmApprovalGate(
    createPolicyAwareApprovalGate(withRefundOrderGate(baseApprovalGate), env, projectId),
    env,
    clmHitlCtx,
  );
  const approvalGate = twoKeyGuardEnabled(env, roomCfg)
    ? wrapTwoKeyApprovalGate(innerGate, twoKeyTurn)
    : innerGate;
  const sanitizeOutgoing = (content) =>
    sanitizeAgentReply(content, agentRow.id, {
      rewriteLinks: twoKeyTurn.readUntrusted,
      allowedHosts: parseMarkdownHostAllowlist(env),
    });

  // One execution path for tool calls from the loop and from an AG-UI resume:
  // the project's AI action policy is enforced either way, so an approved
  // interrupt can never become a policy bypass.
  const executeRegisteredTool = async (toolCall, input) => {
    const policyDecision = await enforceToolPolicy(env, {
      projectId,
      toolName: toolCall.name,
      userRoles: invokerRoles,
      agentId: agentRow.id,
      userId,
      roomId,
    }).catch((err) => {
      logError("agent.tool_policy_check_failed", err, { runId, toolName: toolCall.name });
      return { allowed: false, reason: "policy_check_failed", requireApproval: false };
    });
    if (!policyDecision.allowed) {
      return { success: false, error: `policy_${policyDecision.reason}` };
    }
    if (isNestedAgentToolName(toolCall.name)) {
      return runNestedAgentTool({
        executeAgentRun,
        env,
        projectId,
        roomId,
        userId,
        // Audit F-57: carry the invoker roles into the nested run.
        invokerRoles,
        traceId,
        parentAgentRow: agentRow,
        parentRunId: runId,
        nestDepth: Math.max(0, Number(nestDepth) || 0),
        toolCall,
      });
    }
    if (toolCall.name === "refund_order") {
      return (await import("./demo-refund-tool.js")).executeDemoRefundOrder(input);
    }
    if (toolExecuteUrl) {
      return executeToolCall(env, toolExecuteUrl, toolCall, projectId, runId, traceId);
    }
    return { success: false, error: "tool_execute_url_missing" };
  };

  // Persist one AG-UI interrupt (client tool or HITL approval). Returns null
  // when the store is unavailable: the caller then keeps the old behaviour
  // instead of promising a resume it cannot serve.
  const requestAgUiInterrupt = async ({ kind, toolCall, input, approvalRequestId = null, expiresAt = null }) => {
    if (!agUiInterruptStore) return null;
    try {
      const row = await agUiInterruptStore.create({
        projectId,
        roomId,
        threadId: agUiThreadId,
        runId,
        agentId: agentRow.id,
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        toolInput: input,
        kind,
        approvalRequestId,
        responseSchema: kind === "approval" ? APPROVAL_RESPONSE_SCHEMA : null,
        expiresAt,
      });
      const event = interruptRowToAgUi(row);
      if (event) interrupts.push(event);
      return row;
    } catch (err) {
      logError("agent.ag_ui_interrupt_persist_failed", err, {
        projectId,
        runId,
        toolName: toolCall.name,
      });
      return null;
    }
  };

  // P22-F6: Track multi-step agent run with plan
  const agentPlan = createPlan(`Agent run: ${agentRow.name}`);
  const planTask = addTask(agentPlan, "Execute agent run");
  updateTaskStatus(agentPlan, planTask.id, "in_progress");
  // AG-UI projects the plan as ACTIVITY; additive frame, WS clients ignore it.
  void announce({
    type: "agent_plan",
    runId,
    agentId: agentRow.id,
    plan: agentPlan.getPostData(),
    progress: getPlanProgress(agentPlan),
  }).catch(() => {});

  try {
    const contextRows = await env.DB.prepare(
      "SELECT id, user_id, content, created_at, visibility, visible_to_json, participant_type, metadata_json FROM messages WHERE project_id = ? AND room_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 30"
    ).bind(projectId, roomId).all();
    const { messageVisibleToAgentContext } = await import("./message-visibility.js");
    const conversationHistory = (contextRows.results || [])
      .reverse()
      .filter((row) => messageVisibleToAgentContext(row, userId));
    clmHitlCtx.stateText = buildClmRoomState(userMessage, conversationHistory);
    clmHitlCtx.onDecision = (decision) =>
      logClmFeed(env, {
        projectId,
        roomId,
        userId,
        agentId: agentRow.id,
        body: `clm hitl_noul tool=${decision.toolName} noul=${decision.noul} human=${decision.requiresHuman}`,
        status: decision.requiresHuman ? "hold" : "ok",
      });
    if (Array.isArray(tools) && isSystemOneConfigured(env)) {
      const pass = await applySystemOneToolPass(env, { state: clmHitlCtx.stateText, tools });
      tools = pass.tools;
      if (pass.decision) {
        const { recordRoomDecision } = await import("./room-decisions.js");
        recordRoomDecision(env, {
          projectId,
          roomId,
          kind: "nextTool",
          mode: "shadow",
          choice: pass.decision.choice || "none",
          noul: pass.decision.needsTool,
          agentId: agentRow.id,
          runId,
          model: "system_one",
        }).catch(() => {});
        logClmFeed(env, {
          projectId,
          roomId,
          userId,
          agentId: agentRow.id,
          body: `system_one tool_pass needs=${pass.decision.needsTool} choice=${pass.decision.choice} escalate=${pass.decision.escalate}`,
          status: shouldSystemOneEscalate(pass.decision.escalate, env) ? "hold" : "ok",
        }).catch(() => {});
        if (
          shouldSystemOneEscalate(pass.decision.escalate, env) &&
          (env.SYSTEM_ONE_AUTO_HANDOFF === "true" || env.SYSTEM_ONE_AUTO_HANDOFF === "1")
        ) {
          const { requestHumanHandoff } = await import("./room-handoff.js");
          await requestHumanHandoff(env, {
            projectId,
            roomId,
            userId,
            agentId: agentRow.id,
            source: "system_one",
            note: `system_one escalate noul=${pass.decision.escalate}`,
          }).catch(() => {});
        }
      }
    }
    const historyAtts = await loadAttachmentsByMessageIds(
      env,
      projectId,
      roomId,
      conversationHistory.map((row) => row.id),
    );

    const messages = [{ role: "system", content: `${effectiveSystemPrompt}${euAiActSystemSuffix}` }];

    let appContext = null;
    if (contextFetchUrl) {
      appContext = await fetchAppContext(env, contextFetchUrl, projectId, roomId, userId, traceId);
      if (appContext) {
        contextFetched = 1;
        messages.push({ role: "system", content: `[App Context]\n${JSON.stringify(appContext).slice(0, 4000)}` });
      }
    }
    Object.assign(
      twoKeyTurn,
      evaluateTwoKeyTurn({
        history: conversationHistory,
        invokerUserId: userId,
        invokerRoles,
        agentId: agentRow.id,
        appContext,
        contextFetchUrl,
      }),
    );

    const allowVision = Boolean(
      getModelCapabilities(connection.model, connection.apiStyle || "openai-compatible").imageInput,
    );

    for (const msg of conversationHistory) {
      const historyMsg = buildHistoryMessage(msg, { userId, agentId: agentRow.id });
      if (!historyMsg) continue;
      if (typeof historyMsg.content === "string") {
        historyMsg.content = compactResearchUserMessage(historyMsg.content);
      }
      const histImages =
        allowVision && historyMsg.role === "user"
          ? await imagePartsFromAttachments(env, historyAtts.get(msg.id) || [], projectId)
          : [];
      if (histImages.length) {
        messages.push({
          role: "user",
          content: userContentWithImages(historyMsg.content, histImages),
        });
      } else {
        messages.push(historyMsg);
      }
    }
    const promptImages = allowVision
      ? await imagePartsFromAttachments(env, attachments, projectId)
      : [];
    messages.push({
      role: "user",
      content: userContentWithImages(compactResearchUserMessage(userMessage), promptImages),
    });

    if (resumeInterrupts.length) {
      // AG-UI resume: rebuild the assistant tool-call turn the interrupted run
      // left open, then answer each interrupt. Client tools take the client's
      // ToolMessage; approval interrupts re-read the HITL row and re-run the
      // same policy gate before the approved tool executes.
      const extraByToolCall = new Map();
      for (const extra of extraMessages) {
        const toolCallId = String(extra?.toolCallId || "");
        if (!toolCallId || extraByToolCall.has(toolCallId)) continue;
        extraByToolCall.set(
          toolCallId,
          typeof extra.content === "string"
            ? extra.content
            : JSON.stringify(extra.content ?? null),
        );
      }
      const pendingCalls = resumeInterrupts
        .map((entry) => ({
          id: String(entry.toolCallId || ""),
          name: String(entry.toolName || "tool"),
          arguments: JSON.stringify(entry.toolInput ?? {}),
        }))
        .filter((call) => call.id);
      if (isAnthropicConnection(connection)) {
        messages.push({
          role: "assistant",
          content: pendingCalls.map((call) => ({
            type: "tool_use",
            id: call.id,
            name: call.name,
            input: safeJsonParse(call.arguments, {}),
          })),
        });
      } else {
        messages.push({
          role: "assistant",
          content: "",
          tool_calls: pendingCalls.map((call) => ({
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: call.arguments },
          })),
        });
      }
      for (const entry of resumeInterrupts) {
        const toolCall = {
          id: String(entry.toolCallId || ""),
          name: String(entry.toolName || "tool"),
          arguments: JSON.stringify(entry.toolInput ?? {}),
        };
        if (!toolCall.id) continue;
        let toolResult;
        if (entry.status === "cancelled") {
          toolResult = { success: false, error: "cancelled_by_client" };
        } else if (entry.clientOwned) {
          const content = extraByToolCall.has(toolCall.id)
            ? extraByToolCall.get(toolCall.id)
            : JSON.stringify(entry.payload ?? null);
          toolResult = { success: true, result: content };
        } else {
          const hitl =
            entry.approvalRequestId && d1ApprovalStore
              ? await d1ApprovalStore.get(entry.approvalRequestId).catch(() => null)
              : null;
          if (!hitl || hitl.status !== "approved") {
            toolResult = { success: false, error: `approval_${hitl?.status || "missing"}` };
          } else {
            toolResult = await executeRegisteredTool(toolCall, entry.toolInput ?? {});
          }
        }
        await announce({
          type: toolResult.success ? "tool_result" : "tool_error",
          runId,
          agentId: agentRow.id,
          toolCallId: toolCall.id,
          name: toolCall.name,
          result: toolResult.success ? toolResult.result : undefined,
          error: toolResult.success ? undefined : toolResult.error || "tool_failed",
        });
        if (entry.clientOwned && toolResult.success) {
          // The client's output is already a string: do not JSON-encode it twice.
          const content = String(toolResult.result ?? "");
          messages.push(
            isAnthropicConnection(connection)
              ? {
                  role: "user",
                  content: [{ type: "tool_result", tool_use_id: toolCall.id, content }],
                }
              : { role: "tool", tool_call_id: toolCall.id, content },
          );
        } else {
          messages.push(buildToolResultMessage(connection, toolCall, toolResult));
        }
        allToolCalls.push({
          id: toolCall.id,
          name: toolCall.name,
          arguments: toolCall.arguments,
          success: toolResult.success,
          result: toolResult.success ? toolResult.result : undefined,
          error: toolResult.success ? undefined : toolResult.error,
        });
      }
    }

    const {
      fetchConsumedWarmupFromRoomDo,
      formatWarmupContextForAgent,
    } = await import("./speculative-warmup.js");
    const warmup = await fetchConsumedWarmupFromRoomDo(env, {
      roomId,
      userId,
      submittedText: userMessage,
    });
    const warmupContext = warmup?.hit ? formatWarmupContextForAgent(warmup.results) : null;
    if (warmupContext) {
      contextFetched += 1;
      messages.push({ role: "system", content: warmupContext });
      agentLog.info("agent.speculative_warmup_hit", {
        projectId,
        agentId: agentRow.id,
        runId,
        contextCount: warmup.results?.length ?? 0,
      });
    } else if (warmup?.outcome === "miss") {
      agentLog.info("agent.speculative_warmup_miss", { projectId, agentId: agentRow.id, runId });
    }

    const researchMode = detectResearchMode(userMessage);
    if (researchMode) {
      tools = null;
      const searchContext = await buildWebSearchContext(env, userMessage, researchMode);
      if (searchContext) {
        messages.push({ role: "system", content: searchContext });
      }
    }

    await updateAgentRunCheckpoint(env, runId, serializeRunCheckpoint(messages));

    for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
      iterations++;
      loopController.nextStep();

      const { drainRoomAgentSteer, consumeRoomAgentStop } = await import("./room-agent-steer.js");
      if (await consumeRoomAgentStop(env, projectId, roomId)) {
        agentLog.info("agent_run_cross_device_stop", { projectId, agentId: agentRow.id, runId, roomId, userId });
        break;
      }
      const steered = await drainRoomAgentSteer(env, projectId, roomId);
      if (steered.length) {
        messages.push({
          role: "user",
          content: `[mid-turn from room]\n${steered.join("\n")}`,
        });
      }

      // Automatic resume: continue the interrupted reply from its durable
      // partial (assistant-prefix continuation), then mark the old run
      // "resumed" so the audit trail shows the lineage.
      if (resumeCandidate && !resumeApplied) {
        resumeApplied = true;
        const partial = String(resumeCandidate.partialContent || "");
        const lastMsg = messages[messages.length - 1];
        const lastText = typeof lastMsg?.content === "string" ? lastMsg.content : "";
        if (partial && !(lastMsg?.role === "assistant" && lastText.startsWith(partial))) {
          messages.push({ role: "assistant", content: partial });
        }
        await finalizeAgentRunRecord(env, {
          runId: resumeCandidate.runId,
          status: "resumed",
          content: partial,
          error: null,
        });
        agentLog.info("agent.run_resumed_from_partial", {
          projectId,
          agentId: agentRow.id,
          roomId,
          runId,
          resumedRunId: resumeCandidate.runId,
        });
      }
      await updateAgentRunCheckpoint(env, runId, serializeRunCheckpoint(messages));

      // P24-2: Check loop stop conditions
      const loopContext = {
        step: iterations,
        maxSteps: loopConfig.maxSteps || MAX_TOOL_ITERATIONS,
        content: lastContent || "",
        toolCalls: allToolCalls.map((tc) => ({ id: tc.id, name: tc.name, arguments: tc.arguments })),
        toolResults: allToolCalls.map((tc) => ({ toolCallId: tc.id, result: tc.result, success: tc.success })),
        totalTokens: { input: totalInputTokens, output: totalOutputTokens },
        startTime,
      };
      if (iterations > 1 && !loopController.shouldContinue(loopContext)) {
        const stopReason = loopController.getStopReason(loopContext);
        agentLog.info("agent_run_loop_stop", { projectId, agentId: agentRow.id, runId, stopReason, iterations });
        break;
      }
      const canStreamFinal =
        streamHooks && !tools && connection.supportsStreaming;

      if (canStreamFinal) {
        const streamStarted = Date.now();
        const llmAbort = new AbortController();
        let lastPartialPersistAt = 0;
        let lastPartialPersistLen = 0;
        try {
          await upsertRunningAgentRun(env, {
            runId,
            projectId,
            agentId: agentRow.id,
            roomId,
            createdAt: new Date().toISOString(),
          });
          await streamHooks.onStart("");
          const { content, usage } = await callLlmOpenAIStream(
            connection.baseUrl,
            connection.apiKey,
            connection.model,
            messages,
            {
              ...llmOpts,
              chatCompletionsUrl: connection.chatCompletionsUrl,
              gatewayHeaders: connection.gatewayHeaders,
              abortSignal: llmAbort.signal,
              env,
            },
            async (delta, fullContent) => {
              const sanitizedFull = sanitizeOutgoing(fullContent);
              try {
                await streamHooks.onDelta(delta, sanitizedFull);
              } catch (deltaErr) {
                if (isStreamStoppedError(deltaErr) && !llmAbort.signal.aborted) llmAbort.abort();
                throw deltaErr;
              }
              // Durable partial (throttled): survives disconnect/hibernation mid-stream.
              const nowMs = Date.now();
              if (
                nowMs - lastPartialPersistAt >= 1000 ||
                sanitizedFull.length - lastPartialPersistLen >= 1000
              ) {
                lastPartialPersistAt = nowMs;
                lastPartialPersistLen = sanitizedFull.length;
                await updateAgentRunPartial(env, runId, sanitizedFull);
              }
            }
          );
          totalInputTokens += usage.prompt_tokens || 0;
          totalOutputTokens += usage.completion_tokens || 0;

          if (content?.trim()) {
            const sanitized = sanitizeOutgoing(content);
            await streamHooks.onEnd(sanitized);
            lastContent = sanitized;
            emitGenAiChatSpan(env, {
              projectId,
              roomId,
              agentId: agentRow.id,
              runId,
              provider: connection.providerId,
              model: connection.model,
              inputTokens: usage.prompt_tokens || 0,
              outputTokens: usage.completion_tokens || 0,
              finishReason: "stop",
              ok: true,
              startedAtMs: streamStarted,
              endedAtMs: Date.now(),
            });
            break;
          }

          agentLog.info("agent.stream_empty_retry_non_stream", {
            projectId,
            agentId: agentRow.id,
            runId,
            outputTokens: usage.completion_tokens || 0,
          });
          if (streamHooks.getMessageId()) {
            await roomStreamOp(env, roomId, {
              projectId,
              userId: agentRow.id,
              op: "abort",
            }).catch(() => {});
            streamHooks.clearMessageId();
          }
          // Same iteration: fall through to non-stream completion below.
        } catch (streamErr) {
          if (!llmAbort.signal.aborted) llmAbort.abort();
          if (isStreamStoppedError(streamErr)) {
            streamHooks.clearMessageId();
            emitGenAiChatSpan(env, {
              projectId,
              roomId,
              agentId: agentRow.id,
              runId,
              provider: connection.providerId,
              model: connection.model,
              ok: true,
              finishReason: "stop",
              startedAtMs: streamStarted,
              endedAtMs: Date.now(),
            });
            break;
          }
          emitGenAiChatSpan(env, {
            projectId,
            roomId,
            agentId: agentRow.id,
            runId,
            provider: connection.providerId,
            model: connection.model,
            ok: false,
            startedAtMs: streamStarted,
            endedAtMs: Date.now(),
          });
          if (streamHooks.getMessageId()) {
            await roomStreamOp(env, roomId, {
              projectId,
              userId: agentRow.id,
              op: "abort",
            }).catch(() => {});
            streamHooks.clearMessageId();
          }
          if (hasFallback && i === 0 && fallbackResolved?.ok) {
            logInfo("agent.stream_fallback", {
              projectId,
              agentId: agentRow.id,
              from: connection.providerId,
              to: fallbackResolved.providerId,
              error: streamErr.message,
            });
            connection = fallbackResolved;
            if (connection.supportsStreaming) {
              continue;
            }
          } else {
            throw streamErr;
          }
        }
      }

      let response;
      const llmStarted = Date.now();
      try {
        response = await callLlmForConnection(connection, messages, tools, effectiveSystemPrompt, llmOpts);
      } catch (primaryErr) {
        if (hasFallback && i === 0 && fallbackResolved?.ok) {
          logInfo("agent.provider_fallback", {
            projectId,
            agentId: agentRow.id,
            from: connection.providerId,
            to: fallbackResolved.providerId,
            error: primaryErr.message,
          });
          connection = fallbackResolved;
          try {
            response = await callLlmForConnection(connection, messages, tools, effectiveSystemPrompt, llmOpts);
          } catch (fallbackErr) {
            emitGenAiChatSpan(env, {
              projectId,
              roomId,
              agentId: agentRow.id,
              runId,
              provider: connection.providerId,
              model: connection.model,
              ok: false,
              startedAtMs: llmStarted,
              endedAtMs: Date.now(),
            });
            await finalizeAgentRunRecord(env, {
              runId,
              status: "failed",
              content: null,
              error: `primary: ${primaryErr.message}; fallback: ${fallbackErr.message}`,
            });
            return { runId, status: "failed", content: null, latencyMs: performance.now() - startTime, inputTokens: 0, outputTokens: 0, estimatedCost: 0, toolCalls: allToolCalls, contextFetched, iterations, error: `primary: ${primaryErr.message}; fallback: ${fallbackErr.message}` };
          }
        } else {
          emitGenAiChatSpan(env, {
            projectId,
            roomId,
            agentId: agentRow.id,
            runId,
            provider: connection.providerId,
            model: connection.model,
            ok: false,
            startedAtMs: llmStarted,
            endedAtMs: Date.now(),
          });
          throw primaryErr;
        }
      }
      const extracted = extractLlmResponse(connection, response, tools, runId, effectiveAllowSet, envAllowList);
      const llmUsage = tokenUsageFromLlmResponse(response, isAnthropicConnection(connection));
      emitGenAiChatSpan(env, {
        projectId,
        roomId,
        agentId: agentRow.id,
        runId,
        provider: connection.providerId,
        model: connection.model,
        inputTokens: llmUsage.inputTokens,
        outputTokens: llmUsage.outputTokens,
        finishReason: extracted.finishReason || extracted.stopReason,
        ok: true,
        startedAtMs: llmStarted,
        endedAtMs: Date.now(),
      });
      // Audit A-5: log every stripped tool so operators can correlate
      // dropped tool calls to specific runs.
      for (const w of extracted.invalidWarnings || []) {
        if (w.includes("blocked_by_env_allowlist")) {
          const m = w.match(/name=([^\s]+)/);
          logInfo(`[tool-allowlist] stripped tool "${m ? m[1] : "unknown"}" (not in AGENT_TOOL_ALLOWLIST)`, {
            projectId,
            runId,
            agentId: agentRow.id,
          });
        }
      }
      lastContent = sanitizeOutgoing(extracted.content);

      if (isAnthropicConnection(connection)) {
        totalInputTokens += response.usage?.input_tokens || 0;
        totalOutputTokens += response.usage?.output_tokens || 0;
      } else {
        totalInputTokens += response.usage?.prompt_tokens || 0;
        totalOutputTokens += response.usage?.completion_tokens || 0;
      }

      const hasToolCalls = extracted.toolCalls && extracted.toolCalls.length > 0;
      const shouldStop = !hasToolCalls
        || (isAnthropicConnection(connection) && extracted.stopReason === "end_turn")
        || (!isAnthropicConnection(connection) && extracted.finishReason === "stop");

      if (!hasToolCalls || shouldStop) break;

      const nestedCalls = extracted.toolCalls.filter((tc) => isNestedAgentToolName(tc.name));
      const clientCalls = extracted.toolCalls.filter((tc) => clientToolNames.has(tc.name));
      if (!toolExecuteUrl && !nestedCalls.length && !clientCalls.length) break;

      if (isAnthropicConnection(connection)) {
        const assistantContent = [];
        if (extracted.content) assistantContent.push({ type: "text", text: extracted.content });
        for (const tc of extracted.toolCalls) {
          let input = {};
          try { input = JSON.parse(tc.arguments); } catch { input = {}; }
          assistantContent.push({ type: "tool_use", id: tc.id, name: tc.name, input });
        }
        messages.push({ role: "assistant", content: assistantContent });
      } else {
        messages.push({
          role: "assistant",
          content: extracted.content || "",
          tool_calls: extracted.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: tc.arguments },
          })),
        });
      }

      for (const tc of extracted.toolCalls) {
        let input = {};
        try { input = JSON.parse(tc.arguments); } catch { input = {}; }
        // AG-UI client tool: the caller executes it. Announce the call, persist
        // the interrupt and stop the run; the result comes back on resume.
        if (clientToolNames.has(tc.name)) {
          await announce({
            type: "tool_call",
            runId,
            agentId: agentRow.id,
            toolCallId: tc.id,
            name: tc.name,
            arguments: tc.arguments,
          });
          allToolCalls.push({
            id: tc.id,
            name: tc.name,
            arguments: tc.arguments,
            success: false,
            error: "client_tool_interrupt",
          });
          const row = await requestAgUiInterrupt({ kind: "client_tool", toolCall: tc, input });
          if (row) break;
          messages.push(
            buildToolResultMessage(connection, tc, {
              success: false,
              error: "interrupt_store_unavailable",
            }),
          );
          continue;
        }
        if (String(tc.name).toLowerCase() === "askhuman") {
          const { askHumanTool } = await import("./agent-inbox.js");
          const asked = askHumanTool(input);
          if (!asked.ok) {
            allToolCalls.push({
              id: tc.id,
              name: tc.name,
              arguments: tc.arguments,
              success: false,
              error: asked.error || "ask_human_invalid",
            });
            messages.push(buildToolResultMessage(connection, tc, { success: false, error: asked.error }));
            continue;
          }
          if (!activeApprovalStore) {
            allToolCalls.push({
              id: tc.id,
              name: tc.name,
              arguments: tc.arguments,
              success: false,
              error: "approval_required_no_store",
            });
            messages.push(
              buildToolResultMessage(connection, tc, {
                success: false,
                error: "askHuman needs HITL store",
              }),
            );
            continue;
          }
          const roomChain = await getRoomApprovalChain(env, projectId, roomId);
          const chainSnapshot = snapshotApprovalChain(roomChain);
          const request = await activeApprovalStore.create({
            projectId,
            toolName: "askHuman",
            toolInput: input,
            toolCallId: tc.id,
            roomId,
            userId,
            agentId: agentRow.id,
            runId,
            approvalChainSnapshot: chainSnapshot,
            reason: asked.interrupt.prompt,
          });
          await announce({
            type: "approval_requested",
            runId,
            agentId: agentRow.id,
            approvalRequestId: request.id,
            toolCallId: tc.id,
            toolName: "askHuman",
            arguments: tc.arguments,
            currentApproverId: request.currentApproverId ?? null,
            approvalChainSnapshot: chainSnapshot,
          });
          allToolCalls.push({
            id: tc.id,
            name: "askHuman",
            arguments: tc.arguments,
            success: false,
            error: "approval_required",
          });
          messages.push(
            buildToolResultMessage(connection, tc, {
              success: false,
              error: "Waiting for a human on Agent Inbox",
            }),
          );
          continue;
        }
        // P23-2: HITL approval â€” check if tool call needs approval
        if (approvalGate) {
          let needsApproval = false;
          try {
            needsApproval = await approvalGate.needsApproval(tc.name, input, {
              userId,
              roomId,
              runId,
              projectId,
            });
          } catch (policyErr) {
            if (policyErr?.code === "policy_denied") {
              allToolCalls.push({
                id: tc.id,
                name: tc.name,
                arguments: tc.arguments,
                success: false,
                error: "policy_denied",
              });
              const resultMsg = buildToolResultMessage(connection, tc, {
                success: false,
                error: policyErr.message || "Tool denied by policy",
              });
              messages.push(resultMsg);
              continue;
            }
            throw policyErr;
          }
          if (needsApproval) {
            if (!activeApprovalStore) {
              allToolCalls.push({
                id: tc.id,
                name: tc.name,
                arguments: tc.arguments,
                success: false,
                error: "approval_required_no_store",
              });
              const resultMsg = buildToolResultMessage(connection, tc, {
                success: false,
                error: "Tool requires approval but HITL store is not configured",
              });
              messages.push(resultMsg);
              continue;
            }
            const roomChain = await getRoomApprovalChain(env, projectId, roomId);
            const chainSnapshot = snapshotApprovalChain(roomChain);
            const request = await activeApprovalStore.create({
              projectId,
              toolName: tc.name,
              toolInput: input,
              toolCallId: tc.id,
              roomId,
              userId,
              agentId: agentRow.id,
              runId,
              approvalChainSnapshot: chainSnapshot,
              reason: `Tool "${tc.name}" requires human approval`,
            });
            try {
              const { linkDecisionToHitl, recordRoomDecision } = await import("./room-decisions.js");
              const linked = await linkDecisionToHitl(env, {
                projectId,
                roomId,
                runId,
                toolName: tc.name,
                hitlRequestId: request.id,
              });
              if (!linked) {
                await recordRoomDecision(env, {
                  projectId,
                  roomId,
                  kind: "approveTool",
                  mode: "enforce",
                  choice: "approve",
                  model: "deterministic",
                  toolName: tc.name,
                  runId,
                  agentId: agentRow.id,
                  hitlRequestId: request.id,
                  twoKey: Boolean(twoKeyTurn.readUntrusted && twoKeyTurn.hasPrivateData),
                });
              }
            } catch {
              /* audit must not block HITL */
            }
            await announce( {
              type: "approval_requested",
              runId,
              agentId: agentRow.id,
              approvalRequestId: request.id,
              toolCallId: tc.id,
              toolName: tc.name,
              arguments: tc.arguments,
              currentApproverId: request.currentApproverId ?? null,
              approvalChainSnapshot: chainSnapshot,
            });
            agentLog.info("agent_run_approval_required", { projectId, agentId: agentRow.id, runId, toolName: tc.name, requestId: request.id });
            // AG-UI: the approval becomes an interrupt of this run instead of
            // a failed tool result. The HITL row stays the decision gate.
            if (interruptOnApproval) {
              await announce({
                type: "tool_call",
                runId,
                agentId: agentRow.id,
                toolCallId: tc.id,
                name: tc.name,
                arguments: tc.arguments,
              });
              const row = await requestAgUiInterrupt({
                kind: "approval",
                toolCall: tc,
                input,
                approvalRequestId: request.id,
                expiresAt: request.expiresAt ?? null,
              });
              if (row) break;
            }
            allToolCalls.push({
              id: tc.id,
              name: tc.name,
              arguments: tc.arguments,
              success: false,
              result: undefined,
              error: "approval_required",
            });
            const resultMsg = buildToolResultMessage(connection, tc, { success: false, error: "Tool call requires human approval and was not approved" });
            messages.push(resultMsg);
            continue;
          }
        }

        await announce( {
          type: "tool_call",
          runId,
          agentId: agentRow.id,
          toolCallId: tc.id,
          name: tc.name,
          arguments: tc.arguments,
        });
        // NW-200: announce on-hold phrase for voice duplex / UI filler during tool exec
        try {
          const toolPolicy = await getProjectToolPolicy(env, projectId);
          const onHoldPhrase = resolveOnHoldPhrase(toolPolicy, tc.name);
          if (onHoldPhrase) {
            await announce( {
              type: "agent_on_hold",
              runId,
              agentId: agentRow.id,
              toolCallId: tc.id,
              toolName: tc.name,
              phrase: onHoldPhrase,
              bargeInCancels: true,
            });
          }
        } catch {
          /* non-fatal */
        }
        agentLog.info("agent_lifecycle_onToolExecutionStart", { runId, toolName: tc.name, toolCallId: tc.id });
        const toolStarted = Date.now();
        const toolResult = await executeRegisteredTool(tc, input);
        agentLog.info("agent_lifecycle_onToolExecutionEnd", {
          runId,
          toolName: tc.name,
          toolCallId: tc.id,
          success: toolResult.success,
        });
        emitGenAiToolSpan(env, {
          projectId,
          roomId,
          agentId: agentRow.id,
          runId,
          toolName: tc.name,
          toolCallId: tc.id,
          success: toolResult.success,
          startedAtMs: toolStarted,
          endedAtMs: Date.now(),
        });
        await announce( {
          type: toolResult.success ? "tool_result" : "tool_error",
          runId,
          agentId: agentRow.id,
          toolCallId: tc.id,
          name: tc.name,
          result: toolResult.success ? toolResult.result : undefined,
          error: toolResult.success ? undefined : toolResult.error || "tool_failed",
        });
        allToolCalls.push({
          id: tc.id,
          name: tc.name,
          arguments: tc.arguments,
          success: toolResult.success,
          result: toolResult.success ? toolResult.result : undefined,
          error: toolResult.success ? undefined : toolResult.error,
        });
        const resultMsg = buildToolResultMessage(connection, tc, toolResult);
        messages.push(resultMsg);
        twoKeyTurn.readUntrusted = true;
        if (!toolResult.success) break;
      }
      if (interrupts.length) break;
    }

    if (interrupts.length) {
      const latencyMs = Math.round(performance.now() - startTime);
      await announce({
        type: "agentRun",
        run: {
          id: runId,
          status: "interrupted",
          latency_ms: latencyMs,
          input_tokens: totalInputTokens,
          output_tokens: totalOutputTokens,
          estimated_cost: 0,
          room_id: roomId,
          tool_calls: allToolCalls,
          iterations,
          error: null,
          interrupts,
          created_at: new Date().toISOString(),
        },
      });
      await finalizeAgentRunRecord(env, {
        runId,
        status: "interrupted",
        content: lastContent,
        error: null,
      });
      emitGenAiInvokeAgentSpan(env, {
        projectId,
        roomId,
        agentId: agentRow.id,
        agentName: agentRow.name || agentRow.handle || agentRow.id,
        model: connection.model,
        runId,
        ok: true,
        startedAtMs: Date.now() - latencyMs,
        endedAtMs: Date.now(),
      });
      return {
        runId,
        status: "interrupted",
        content: lastContent,
        latencyMs,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        estimatedCost: 0,
        toolCalls: allToolCalls,
        contextFetched,
        iterations,
        interrupts,
        error: null,
      };
    }

    const latencyMs = Math.round(performance.now() - startTime);
    const trimmedContent =
      typeof lastContent === "string"
        ? sanitizeOutgoing(lastContent)
        : "";
    let gatedContent = trimmedContent;
    try {
      const { applyNlPolicyToAgentReply } = await import("./room-decisions.js");
      const policyText = roomCfg?.nlPolicy || env.ROOM_NL_POLICY || "";
      const gated = await applyNlPolicyToAgentReply(env, {
        text: trimmedContent,
        policyText,
        projectId,
        roomId,
        agentId: agentRow.id,
        runId,
      });
      gatedContent = gated.text;
    } catch {
      gatedContent = trimmedContent;
    }
    let finalContent = gatedContent;
    if (!finalContent) {
      if (totalOutputTokens > 0) {
        finalContent =
          "The model returned tokens but no visible text. Try again or switch model (e.g. openai/gpt-oss-20b on Groq).";
      } else {
        finalContent = "I was unable to generate a response.";
      }
    }

    // Tool rounds skip live streaming (`canStreamFinal` requires !tools). Push the
    // finished reply onto the room DO so connected clients do not wait for reload.
    if (streamHooks && !streamHooks.getMessageId()) {
      try {
        await streamHooks.onStart(finalContent);
        await streamHooks.onEnd(finalContent);
      } catch (streamFinalErr) {
        logError("agent.stream_final_failed", streamFinalErr, { projectId, roomId, runId });
      }
    }

    // P22-F6: Mark plan as complete
    updateTaskStatus(agentPlan, planTask.id, "complete", {
      output: `Completed in ${latencyMs}ms, ${allToolCalls.length} tool calls`,
    });
    void announce({
      type: "agent_plan",
      runId,
      agentId: agentRow.id,
      plan: agentPlan.getPostData(),
      progress: getPlanProgress(agentPlan),
    }).catch(() => {});
    agentLog.info("agent_run_completed", {
      projectId,
      agentId: agentRow.id,
      runId,
      latencyMs,
      planProgress: getPlanProgress(agentPlan),
      euAiActRiskCategory: euAiActMessageMetadata?.euAiActRiskCategory,
    });

    await logEuAiActEvent(env, {
      projectId,
      agentId: agentRow.id,
      roomId,
      eventType: "agent_run_completed",
      euRiskCategory: euAiActMessageMetadata?.euAiActRiskCategory,
      metadata: { runId, toolCalls: allToolCalls.length, latencyMs },
    }).catch(() => {});

    // P22-F10: Update thread state on completion
    if (threadStateStore) {
      await threadStateStore.set(threadKey, {
        agentId: agentRow.id,
        runId,
        status: "completed",
        latencyMs,
        completedAt: new Date().toISOString(),
      }, 300_000);
    }

    await announce( {
      type: "agentRun",
      run: {
        id: runId,
        status: "completed",
        latency_ms: latencyMs,
        input_tokens: totalInputTokens,
        output_tokens: totalOutputTokens,
        estimated_cost: estimateCost(
          connection.providerId,
          connection.model,
          totalInputTokens,
          totalOutputTokens,
        ),
        room_id: roomId,
        tool_calls: allToolCalls,
        iterations,
        created_at: new Date().toISOString(),
      },
    });
    emitGenAiInvokeAgentSpan(env, {
      projectId,
      roomId,
      agentId: agentRow.id,
      agentName: agentRow.name || agentRow.handle || agentRow.id,
      model: connection.model,
      runId,
      ok: true,
      startedAtMs: Date.now() - latencyMs,
      endedAtMs: Date.now(),
    });

    await finalizeAgentRunRecord(env, { runId, status: "completed", content: finalContent, error: null });
    return {
      runId,
      status: "completed",
      content: finalContent,
      latencyMs,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      estimatedCost: estimateCost(connection.providerId, connection.model, totalInputTokens, totalOutputTokens),
      toolCalls: allToolCalls,
      contextFetched,
      iterations,
      error: null,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - startTime);
    const classified = classifyDoFailure(err);
    const errorText = truncateForStorage(classified.message || "agent_run_failed");
    await announce( {
      type: "agentRun",
      run: {
        id: runId,
        status: "failed",
        latency_ms: latencyMs,
        input_tokens: totalInputTokens,
        output_tokens: totalOutputTokens,
        estimated_cost: 0,
        room_id: roomId,
        tool_calls: allToolCalls,
        iterations,
        error: errorText,
        retry_code: classified.code,
        retryable: classified.retry,
        created_at: new Date().toISOString(),
      },
    });
    emitGenAiInvokeAgentSpan(env, {
      projectId,
      roomId,
      agentId: agentRow.id,
      agentName: agentRow.name || agentRow.handle || agentRow.id,
      runId,
      ok: false,
      startedAtMs: Date.now() - latencyMs,
      endedAtMs: Date.now(),
    });
    await finalizeAgentRunRecord(env, { runId, status: "failed", content: null, error: errorText });
    return {
      runId,
      status: "failed",
      content: null,
      latencyMs,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      estimatedCost: 0,
      toolCalls: allToolCalls,
      contextFetched,
      iterations,
      error: errorText,
      retryCode: classified.code,
      retryable: classified.retry,
    };
  }
}
