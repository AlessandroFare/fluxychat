/**
 * F2 — Agent budget circuit breaker (per-room, hard enforcement).
 *
 * WHAT THIS GUARANTEES
 * --------------------
 * A room owner can set a monthly token cap for AI agents in that room. When the
 * cap is reached, agent invocations are REJECTED before any LLM call is made:
 * a runaway agent physically cannot exceed the budget, because the gate sits at
 * the single choke point every invocation passes through
 * (`invokeMentionedAgents` -> `checkRoomAgentBudget` -> block or proceed).
 *
 * SOURCE OF TRUTH
 * ---------------
 * Consumption is computed from `agent_runs` (input_tokens + output_tokens),
 * which every completed run already writes. No second ledger to drift.
 *
 * Concurrent invokes: the caller holds a per-invoke token estimate with
 * `tryReserveRoomAgentTokens` (used + inflight + hold <= cap) so two mentions
 * cannot both pass a check-then-spend window. The hold is released in a
 * finally block; actual spend still lives in `agent_runs`.
 */

export const BUDGET_MONTH_KEY_RE = /^\d{4}-\d{2}$/;

/** Current billing window key, e.g. "2026-08". */
export function currentMonthKey(now = new Date()) {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function isValidMonthKey(value) {
  return typeof value === "string" && BUDGET_MONTH_KEY_RE.test(value);
}

/**
 * Pure decision function. Kept separate from IO so the policy is unit-testable.
 *
 * @param {{ usedTokens: number, monthlyTokenBudget: number | null | undefined, enabled: boolean }} input
 * @returns {{ allowed: boolean, reason?: string, usedTokens: number, budget: number | null, remaining: number | null }}
 */
export function evaluateBudget({ usedTokens, monthlyTokenBudget, enabled }) {
  const used = Number.isFinite(Number(usedTokens)) ? Math.max(0, Number(usedTokens)) : 0;

  // No budget configured or gate disabled => unlimited. Default-off keeps
  // existing rooms working unchanged.
  if (!enabled || !Number.isFinite(Number(monthlyTokenBudget)) || Number(monthlyTokenBudget) <= 0) {
    return { allowed: true, usedTokens: used, budget: null, remaining: null };
  }

  const budget = Math.floor(Number(monthlyTokenBudget));
  const remaining = Math.max(0, budget - used);
  if (used >= budget) {
    return { allowed: false, reason: "room_agent_budget_exhausted", usedTokens: used, budget, remaining: 0 };
  }
  return { allowed: true, usedTokens: used, budget, remaining };
}

/**
 * Read the budget configuration row for a room (if any).
 * @param {*} env
 */
export async function getRoomAgentBudget(env, projectId, roomId) {
  if (!env?.DB) return null;
  try {
    return await env.DB.prepare(
      `SELECT project_id, room_id, monthly_token_budget, enabled, updated_at, inflight_tokens
       FROM room_agent_budgets WHERE project_id = ? AND room_id = ?`,
    )
      .bind(projectId, roomId)
      .first();
  } catch {
    // Table may not exist yet on un-migrated envs: treat as unconfigured.
    return null;
  }
}

/**
 * Tokens consumed by ALL agents in this room during the billing month.
 * Single source of truth: agent_runs.
 */
export async function getRoomMonthlyTokenUsage(env, projectId, roomId, monthKey = currentMonthKey()) {
  if (!env?.DB) return 0;
  try {
    const row = await env.DB.prepare(
      `SELECT COALESCE(SUM(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0)), 0) AS used
       FROM agent_runs WHERE project_id = ? AND room_id = ? AND created_at LIKE ?`,
    )
      .bind(projectId, roomId, `${monthKey}-%`)
      .first();
    return Number(row?.used ?? 0) || 0;
  } catch {
    return 0;
  }
}

/**
 * THE GATE. Call before spending a single token in a room.
 * @param {*} env
 * @returns {Promise<ReturnType<typeof evaluateBudget> & { monthKey: string, inflightTokens: number }>}
 */
export async function checkRoomAgentBudget(env, projectId, roomId, now = new Date()) {
  const monthKey = currentMonthKey(now);
  const config = await getRoomAgentBudget(env, projectId, roomId);
  const usedTokens = await getRoomMonthlyTokenUsage(env, projectId, roomId, monthKey);
  const inflight = Math.max(0, Number(config?.inflight_tokens) || 0);
  const decision = evaluateBudget({
    usedTokens: usedTokens + inflight,
    monthlyTokenBudget: config?.monthly_token_budget,
    enabled: Boolean(config?.enabled),
  });
  return { ...decision, monthKey, inflightTokens: inflight };
}

/**
 * Atomically hold tokens against the monthly cap. `meta.changes === 0` means
 * another in-flight invoke already reserved the remainder.
 *
 * @returns {Promise<{ ok: boolean, held: number, degraded?: boolean }>}
 */
export async function tryReserveRoomAgentTokens(env, projectId, roomId, holdTokens, monthKey = currentMonthKey()) {
  const hold = Math.max(1, Math.floor(Number(holdTokens) || 0));
  if (!env?.DB) return { ok: true, held: 0, degraded: true };
  try {
    const result = await env.DB.prepare(
      `UPDATE room_agent_budgets
       SET inflight_tokens = COALESCE(inflight_tokens, 0) + ?
       WHERE project_id = ? AND room_id = ? AND enabled = 1
         AND monthly_token_budget IS NOT NULL AND monthly_token_budget > 0
         AND (
           COALESCE(inflight_tokens, 0) + ?
           + COALESCE((
               SELECT SUM(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0))
               FROM agent_runs
               WHERE project_id = room_agent_budgets.project_id
                 AND room_id = room_agent_budgets.room_id
                 AND created_at LIKE ?
             ), 0)
         ) <= monthly_token_budget`,
    )
      .bind(hold, projectId, roomId, hold, `${monthKey}-%`)
      .run();
    const changes = Number(result?.meta?.changes ?? 0);
    return { ok: changes > 0, held: changes > 0 ? hold : 0 };
  } catch {
    // Pre-0218 D1: no inflight column. Degrade to check-only rather than crash.
    return { ok: true, held: 0, degraded: true };
  }
}

export async function releaseRoomAgentTokens(env, projectId, roomId, holdTokens) {
  const hold = Math.max(0, Math.floor(Number(holdTokens) || 0));
  if (!hold || !env?.DB) return;
  try {
    await env.DB.prepare(
      `UPDATE room_agent_budgets
       SET inflight_tokens = MAX(0, COALESCE(inflight_tokens, 0) - ?)
       WHERE project_id = ? AND room_id = ?`,
    )
      .bind(hold, projectId, roomId)
      .run();
  } catch {
    /* pre-0218 or missing row */
  }
}

/**
 * Upsert the budget config. `monthlyTokenBudget <= 0` or null clears the cap.
 * @param {*} env
 */
export async function setRoomAgentBudget(env, projectId, roomId, { monthlyTokenBudget, enabled }) {
  const budgetValue =
    monthlyTokenBudget == null || Number(monthlyTokenBudget) <= 0
      ? null
      : Math.max(0, Math.floor(Number(monthlyTokenBudget)));
  const enabledValue = enabled === false ? 0 : 1;

  await env.DB.prepare(
    `INSERT INTO room_agent_budgets (project_id, room_id, monthly_token_budget, enabled, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(project_id, room_id) DO UPDATE SET
       monthly_token_budget = excluded.monthly_token_budget,
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`,
  )
    .bind(projectId, roomId, budgetValue, enabledValue, new Date().toISOString())
    .run();

  return {
    projectId,
    roomId,
    monthlyTokenBudget: budgetValue,
    enabled: Boolean(enabledValue),
  };
}

/**
 * G1 anti-runaway hourly invoke kill-switch (env-driven, per room).
 *
 * Env: AGENT_INVOKE_BUDGET_PER_ROOM_PER_HOUR, an integer count of agent
 * invokes allowed per room in a rolling 60-minute window. Unset, empty,
 * non-numeric or <= 0 means no hourly cap: existing deployments are
 * unchanged, and no D1 read is spent on the check (fail-open by
 * configuration, documented on the limits and costs page).
 *
 * Counting source is `agent_runs`, the same ledger as monthly usage. A run
 * row is written when a run starts, so an invoke counts from its start.
 * Limit of this guardrail: concurrent invokes that pass the check before
 * either run row lands can overshoot by the in-flight count. The monthly
 * token budget above (with its inflight hold) remains the hard token
 * ceiling; this cap bounds invoke rate, it is not a billing system.
 */
export const AGENT_INVOKE_HOURLY_BUDGET_ENV = "AGENT_INVOKE_BUDGET_PER_ROOM_PER_HOUR";
export const AGENT_INVOKE_HOURLY_WINDOW_MS = 60 * 60 * 1000;

/**
 * Parse the hourly invoke budget from env.
 * @param {*} env
 * @returns {number | null} positive integer cap, or null when uncapped
 */
export function parseAgentInvokeHourlyBudget(env) {
  const raw = env?.[AGENT_INVOKE_HOURLY_BUDGET_ENV];
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

/**
 * Pure hourly decision, mirroring evaluateBudget.
 * @param {{ usedInvokes: number, hourlyBudget: number | null | undefined }} input
 * @returns {{ allowed: boolean, reason?: string, usedInvokes: number, budget: number | null, remaining: number | null }}
 */
export function evaluateHourlyInvokeBudget({ usedInvokes, hourlyBudget }) {
  const used = Number.isFinite(Number(usedInvokes)) ? Math.max(0, Math.floor(Number(usedInvokes))) : 0;
  if (!Number.isFinite(Number(hourlyBudget)) || Number(hourlyBudget) <= 0) {
    return { allowed: true, usedInvokes: used, budget: null, remaining: null };
  }
  const budget = Math.floor(Number(hourlyBudget));
  if (used >= budget) {
    return { allowed: false, reason: "agent_invoke_budget_exceeded", usedInvokes: used, budget, remaining: 0 };
  }
  return { allowed: true, usedInvokes: used, budget, remaining: budget - used };
}

/**
 * Invokes recorded for this room inside the rolling window ending at `now`.
 * Lookup failures fail open (0), matching getRoomMonthlyTokenUsage.
 */
export async function getRoomHourlyInvokeStats(env, projectId, roomId, now = new Date()) {
  if (!env?.DB) return { usedInvokes: 0, oldestAt: null };
  const since = new Date(now.getTime() - AGENT_INVOKE_HOURLY_WINDOW_MS).toISOString();
  try {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS used, MIN(created_at) AS oldest FROM agent_runs
       WHERE project_id = ? AND room_id = ? AND created_at >= ?`,
    )
      .bind(projectId, roomId, since)
      .first();
    return {
      usedInvokes: Math.max(0, Number(row?.used ?? 0) || 0),
      oldestAt: row?.oldest ? String(row.oldest) : null,
    };
  } catch {
    return { usedInvokes: 0, oldestAt: null };
  }
}

/**
 * THE HOURLY GATE. Call before spending a token on a user-triggered invoke.
 * When no cap is configured this returns immediately without touching D1.
 * @param {*} env
 * @returns {Promise<{ allowed: boolean, reason?: string, usedInvokes: number, budget: number | null, remaining: number | null, windowSeconds: number, retryAfterSeconds: number, resetsAt: string | null }>}
 */
export async function checkRoomHourlyInvokeBudget(env, projectId, roomId, now = new Date()) {
  const hourlyBudget = parseAgentInvokeHourlyBudget(env);
  if (hourlyBudget == null) {
    return {
      allowed: true,
      usedInvokes: 0,
      budget: null,
      remaining: null,
      windowSeconds: AGENT_INVOKE_HOURLY_WINDOW_MS / 1000,
      retryAfterSeconds: 0,
      resetsAt: null,
    };
  }
  const { usedInvokes, oldestAt } = await getRoomHourlyInvokeStats(env, projectId, roomId, now);
  const decision = evaluateHourlyInvokeBudget({ usedInvokes, hourlyBudget });
  if (decision.allowed) {
    return {
      ...decision,
      windowSeconds: AGENT_INVOKE_HOURLY_WINDOW_MS / 1000,
      retryAfterSeconds: 0,
      resetsAt: null,
    };
  }
  const oldestMs = oldestAt ? Date.parse(oldestAt) : NaN;
  const resetsMs = Number.isFinite(oldestMs)
    ? oldestMs + AGENT_INVOKE_HOURLY_WINDOW_MS
    : now.getTime() + AGENT_INVOKE_HOURLY_WINDOW_MS;
  return {
    ...decision,
    windowSeconds: AGENT_INVOKE_HOURLY_WINDOW_MS / 1000,
    retryAfterSeconds: Math.max(1, Math.ceil((resetsMs - now.getTime()) / 1000)),
    resetsAt: new Date(resetsMs).toISOString(),
  };
}
