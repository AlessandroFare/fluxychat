import { describe, expect, it } from "vitest";
import {
  hostedTenantPlanMutationForbidden,
  isHostedSamlLoginEnabled,
  isPaidSamlPlan,
  isPlatformOperatorProject,
  isSamlSsoKillSwitched,
  workerSharedLlmAllowed,
} from "./hosted-saas-policy.js";

describe("hosted-saas-policy", () => {
  const platformId = "platform-uuid";
  const tenantId = "tenant-uuid";
  const hostedEnv = {
    HOSTED_MULTI_TENANT: "true",
    FLUXY_PLATFORM_PROJECT_ID: platformId,
  };

  it("denies plan mutation for hosted tenants", () => {
    const deny = hostedTenantPlanMutationForbidden(
      { projectId: tenantId, userId: "u1", roles: ["admin"] },
      hostedEnv,
    );
    expect(deny?.reason).toBe("platform_operator_required");
  });

  it("allows plan mutation for platform operator JWT", () => {
    expect(
      hostedTenantPlanMutationForbidden(
        { projectId: platformId, userId: "op", roles: ["admin"] },
        hostedEnv,
      ),
    ).toBeNull();
  });

  it("blocks worker LLM fallback for hosted tenants", () => {
    expect(workerSharedLlmAllowed(hostedEnv, tenantId)).toBe(false);
    expect(workerSharedLlmAllowed(hostedEnv, platformId)).toBe(true);
    expect(
      workerSharedLlmAllowed({ ...hostedEnv, ALLOW_WORKER_LLM_FALLBACK: "true" }, tenantId),
    ).toBe(true);
  });

  it("keeps SAML login on for self-host and off for hosted unless flagged or paid", () => {
    expect(isHostedSamlLoginEnabled({})).toBe(true);
    expect(isHostedSamlLoginEnabled(hostedEnv)).toBe(false);
    expect(isHostedSamlLoginEnabled(hostedEnv, null)).toBe(false);
    expect(isHostedSamlLoginEnabled(hostedEnv, "free")).toBe(false);
    expect(isHostedSamlLoginEnabled({ ...hostedEnv, SAML_SSO_ENABLED: "true" })).toBe(true);
    expect(isHostedSamlLoginEnabled({ ...hostedEnv, SAML_SSO_ENABLED: "1" }, "free")).toBe(true);
  });

  it("enables SAML by default for hosted paid plans when the flag is unset", () => {
    for (const planName of ["starter", "pro", "team", "growth", "Pro"]) {
      expect(isHostedSamlLoginEnabled(hostedEnv, planName)).toBe(true);
      expect(isPaidSamlPlan(planName)).toBe(true);
    }
    // project_plans row shape (getProjectPlan) and raw DB row shape both work.
    expect(
      isHostedSamlLoginEnabled(hostedEnv, { planName: "pro", billingStatus: "active" }),
    ).toBe(true);
    expect(
      isHostedSamlLoginEnabled(hostedEnv, { plan_name: "team", billing_status: "trialing" }),
    ).toBe(true);
    expect(isPaidSamlPlan({ planName: "pro", billingStatus: "past_due" })).toBe(true);
    expect(isPaidSamlPlan({ planName: "free", billingStatus: "active" })).toBe(false);
    expect(isPaidSamlPlan("enterprise")).toBe(false);
    expect(isPaidSamlPlan(undefined)).toBe(false);
  });

  it("fails closed for hosted paid names with a non-paid billing status", () => {
    expect(
      isHostedSamlLoginEnabled(hostedEnv, { planName: "pro", billingStatus: "cancelled" }),
    ).toBe(false);
    expect(isPaidSamlPlan({ plan_name: "growth", billing_status: "unpaid" })).toBe(false);
  });

  it("treats SAML_SSO_ENABLED=false/0 as a global kill switch", () => {
    expect(isSamlSsoKillSwitched({ SAML_SSO_ENABLED: "false" })).toBe(true);
    expect(isSamlSsoKillSwitched({ SAML_SSO_ENABLED: "0" })).toBe(true);
    expect(isSamlSsoKillSwitched({})).toBe(false);
    // Off everywhere: paid hosted, and self-host too.
    expect(
      isHostedSamlLoginEnabled({ ...hostedEnv, SAML_SSO_ENABLED: "false" }, "pro"),
    ).toBe(false);
    expect(isHostedSamlLoginEnabled({ SAML_SSO_ENABLED: "false" })).toBe(false);
    expect(isHostedSamlLoginEnabled({ SAML_SSO_ENABLED: "0" }, "pro")).toBe(false);
  });

  it("treats self-hosted as platform operator for all projects", () => {
    const env = {};
    expect(isPlatformOperatorProject("any", env)).toBe(true);
    expect(workerSharedLlmAllowed(env, "any")).toBe(true);
  });
});
