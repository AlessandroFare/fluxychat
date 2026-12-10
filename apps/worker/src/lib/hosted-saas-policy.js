/**
 * Hosted SaaS: platform operator vs tenant boundaries and shared-resource policy.
 */

export function isHostedMultiTenantMode(env) {
  return env.HOSTED_MULTI_TENANT === "true" || env.HOSTED_SAAS === "true";
}

/** Hosted tenants must not share Worker-env GitHub/Linear/Jira PATs. */
export function hostedSharedWorkerPatForbidden(env) {
  return isHostedMultiTenantMode(env);
}

export function getPlatformProjectIdSet(env) {
  const raw =
    env.FLUXY_PLATFORM_PROJECT_ID ||
    env.PLATFORM_PROJECT_ID ||
    env.FLUXY_CONSOLE_PROJECT_ID ||
    "";
  return new Set(
    String(raw)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

export function isPlatformOperatorProject(projectId, env) {
  if (!isHostedMultiTenantMode(env)) return true;
  const platformIds = getPlatformProjectIdSet(env);
  if (platformIds.size === 0) return false;
  return platformIds.has(projectId);
}

export function canCreateTenantProjects(adminAuth, env) {
  if (!isHostedMultiTenantMode(env)) return true;
  return isPlatformOperatorProject(adminAuth?.projectId, env);
}

/**
 * Tenants may only access their own project; platform operators are unrestricted.
 * @returns {null | { status: number, error: string, reason: string }}
 */
export function tenantScopeForbidden(adminAuth, targetProjectId, env) {
  if (!isHostedMultiTenantMode(env)) return null;
  if (isPlatformOperatorProject(adminAuth.projectId, env)) return null;
  if (adminAuth.projectId !== targetProjectId) {
    return { status: 403, error: "forbidden", reason: "tenant_scope" };
  }
  return null;
}

/**
 * In hosted mode, only the platform operator project may change plans via the admin API.
 * @returns {null | { status: number, error: string, reason: string, message?: string }}
 */
export function hostedTenantPlanMutationForbidden(adminAuth, env) {
  if (!isHostedMultiTenantMode(env)) return null;
  if (isPlatformOperatorProject(adminAuth?.projectId, env)) return null;
  return {
    status: 403,
    error: "forbidden",
    reason: "platform_operator_required",
    message: "Plan changes are managed by the platform. Upgrade via Billing when available.",
  };
}

/**
 * Whether Worker-level LLM keys (AI_API_KEY, ANTHROPIC_API_KEY, etc.) may be used for a project.
 * Hosted tenants must bring their own provider keys (project_llm_credentials).
 */
export function workerSharedLlmAllowed(env, projectId) {
  if (!isHostedMultiTenantMode(env)) return true;
  if (env.ALLOW_WORKER_LLM_FALLBACK === "true") return true;
  return isPlatformOperatorProject(projectId, env);
}

/** Paid tiers stored on project_plans.plan_name (plan-tier-limits.ts ALLOWED_PLAN_NAMES minus free). */
const PAID_SAML_PLAN_NAMES = new Set(["starter", "pro", "team", "growth"]);

/** Billing states that fail closed even when plan_name still reads as a paid tier. */
const NON_PAID_SAML_BILLING_STATUSES = new Set([
  "cancelled",
  "canceled",
  "unpaid",
  "incomplete",
  "incomplete_expired",
  "paused",
]);

function normalizedSamlEnv(env) {
  return String(env?.SAML_SSO_ENABLED || "")
    .trim()
    .toLowerCase();
}

/** Global kill switch: an explicit SAML_SSO_ENABLED=false/0 turns SAML off everywhere. */
export function isSamlSsoKillSwitched(env) {
  const v = normalizedSamlEnv(env);
  return v === "false" || v === "0";
}

/**
 * Whether a plan (name string or project_plans row / getProjectPlan result) is a paid tier.
 * A cancelled/unpaid billing status fails closed: subscription.deleted already rewrites
 * plan_name to free, but a stale paid name must not keep SAML on by itself.
 */
export function isPaidSamlPlan(plan) {
  if (!plan) return false;
  const name =
    typeof plan === "string" ? plan : plan.planName ?? plan.plan_name ?? "";
  if (!PAID_SAML_PLAN_NAMES.has(String(name).trim().toLowerCase())) return false;
  const status =
    typeof plan === "object" && plan !== null
      ? plan.billingStatus ?? plan.billing_status
      : undefined;
  if (
    status != null &&
    NON_PAID_SAML_BILLING_STATUSES.has(String(status).trim().toLowerCase())
  ) {
    return false;
  }
  return true;
}

/**
 * SAML SSO gate.
 * - SAML_SSO_ENABLED=false/0: off for everyone, hosted and self-host (kill switch).
 * - Self-host (not hosted multi-tenant): on, unchanged, unless killed above.
 * - Hosted with SAML_SSO_ENABLED=true/1: on for every project (operator rollout switch).
 * - Hosted with the flag unset: on only when `plan` is a paid tier (see isPaidSamlPlan);
 *   free, missing, or cancelled plans stay off and still need a per-project IdP config.
 */
export function isHostedSamlLoginEnabled(env, plan) {
  if (isSamlSsoKillSwitched(env)) return false;
  if (!isHostedMultiTenantMode(env)) return true;
  const v = normalizedSamlEnv(env);
  if (v === "true" || v === "1") return true;
  return isPaidSamlPlan(plan);
}
