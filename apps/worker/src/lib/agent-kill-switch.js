/**
 * Trust OS-lite: per-agent kill-switch.
 *
 * `bots.disabled = 1` blocks an agent before any LLM call on the two
 * user-triggered invoke paths: mention invokes (`invokeMentionedAgents`)
 * and `POST /agents/:id/invoke`. AG-UI runs, scheduled/ambient runs and
 * nested `run_agent` children do not pass through those gates today, the
 * same documented limit as the hourly budget in agent-budget.js. A run
 * already in flight is not stopped either.
 *
 * Checks fail open while migration 0266 is unapplied (same pattern as the
 * missing room_agent_budgets table), so old envs keep working unchanged.
 * Writes do not fail open: setAgentDisabled throws when the column is
 * missing, so an admin is never told an agent is disabled when it is not.
 */

export const AGENT_DISABLED_REASON = "agent_disabled";

/**
 * Pure decision from a bots row (or anything with a `disabled` field).
 * @param {{ disabled?: unknown } | null | undefined} row
 * @returns {{ disabled: boolean, allowed: boolean, reason?: string }}
 */
export function evaluateAgentDisabled(row) {
  const disabled = row?.disabled === 1 || row?.disabled === true || row?.disabled === "1";
  if (!disabled) return { disabled: false, allowed: true };
  return { disabled: true, allowed: false, reason: AGENT_DISABLED_REASON };
}

/**
 * Gate check for one agent in one project. Missing DB, missing agent row
 * and pre-0266 schemas all mean "not disabled".
 * @param {*} env
 * @returns {Promise<{ disabled: boolean, allowed: boolean, reason?: string }>}
 */
export async function checkAgentDisabled(env, projectId, agentId) {
  if (!env?.DB || !projectId || !agentId) return { disabled: false, allowed: true };
  try {
    const row = await env.DB.prepare(
      `SELECT disabled FROM bots WHERE project_id = ? AND id = ?`,
    )
      .bind(projectId, agentId)
      .first();
    return evaluateAgentDisabled(row);
  } catch {
    return { disabled: false, allowed: true };
  }
}

/**
 * Read the flag for the admin endpoint. Null when the agent does not exist
 * in this project; `{ disabled: false }` when the column is not migrated yet.
 * @param {*} env
 * @returns {Promise<{ agentId: string, disabled: boolean } | null>}
 */
export async function getAgentKillSwitch(env, projectId, agentId) {
  if (!env?.DB) return null;
  try {
    const row = await env.DB.prepare(
      `SELECT id, disabled FROM bots WHERE project_id = ? AND id = ?`,
    )
      .bind(projectId, agentId)
      .first();
    if (!row) return null;
    return { agentId, disabled: evaluateAgentDisabled(row).disabled };
  } catch {
    return { agentId, disabled: false };
  }
}

/**
 * Set the flag. Throws when the column/table is unavailable so callers can
 * answer 503 instead of a false success.
 * @param {*} env
 * @returns {Promise<{ agentId: string, disabled: boolean, updated: number }>}
 */
export async function setAgentDisabled(env, projectId, agentId, disabled) {
  const value = disabled ? 1 : 0;
  const result = await env.DB.prepare(
    `UPDATE bots SET disabled = ? WHERE project_id = ? AND id = ?`,
  )
    .bind(value, projectId, agentId)
    .run();
  return {
    agentId,
    disabled: Boolean(value),
    updated: Number(result?.meta?.changes ?? 0) || 0,
  };
}
