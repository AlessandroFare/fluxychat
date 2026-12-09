/**
 * Audit P0: /admin/member-token must apply the same tenant scope as its
 * sibling admin routes before reading project_secrets and minting a JWT.
 */
import { describe, expect, it } from "vitest";
import { dispatchAdminProjectsRoutes } from "./admin-projects-http.js";

function createHarness({ adminProjectId = "p_tenant_a" } = {}) {
  const secretReads = [];
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            return {
              first: async () => {
                if (sql.includes("project_secrets")) {
                  secretReads.push(args[0]);
                  return { jwt_secret: `secret-of-${args[0]}` };
                }
                return null;
              },
              run: async () => ({ meta: {} }),
            };
          },
        };
      },
    },
  };
  const h = {
    env,
    ctx: { waitUntil: () => {} },
    traceId: "t1",
    corsHeaders: {},
    json: (body, init = {}) =>
      new Response(JSON.stringify(body), {
        status: init.status || 200,
        headers: { "content-type": "application/json" },
      }),
    requestLogCtx: {},
    verifyJwtAndGetContext: async () => ({
      projectId: adminProjectId,
      userId: "u1",
      roles: ["owner"],
    }),
    hasAnyRole: (roles, allowed) => roles.some((r) => allowed.includes(r)),
    logError: () => {},
    requireAdminAuth: true,
    projectId: adminProjectId,
    // Same contract as worker.js: a Response on denial, null when allowed.
    tenantScopeForbidden: (adminAuth, targetProjectId) =>
      adminAuth.projectId === targetProjectId
        ? null
        : new Response(JSON.stringify({ error: "forbidden", reason: "tenant_scope" }), {
            status: 403,
            headers: { "content-type": "application/json" },
          }),
    writeAuditEvent: async () => {},
    hashApiKey: async (key) => `hash:${key}`,
    getProjectPlan: async () => null,
    getDefaultQuotaLimit: () => 0,
    listProjectsForAdmin: async () => [],
    insertNewProject: async () => ({}),
    canCreateTenantProjects: () => true,
    signJwtHs256: async (secret) => `jwt:${secret}`,
    validateRoles: (roles) => ({ valid: true, roles }),
    isValidId: () => true,
  };
  return { h, secretReads };
}

function memberTokenRequest(body) {
  return new Request("https://x/admin/member-token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("admin member-token tenant scope (audit P0)", () => {
  it("rejects an admin of tenant A asking for a token of tenant B", async () => {
    const { h, secretReads } = createHarness({ adminProjectId: "p_tenant_a" });
    const url = new URL("https://x/admin/member-token");
    const res = await dispatchAdminProjectsRoutes(
      memberTokenRequest({ userId: "u_evil", projectId: "p_tenant_b" }),
      url,
      h,
    );

    expect(res.status).toBe(403);
    // The other tenant's secret must never be read.
    expect(secretReads).toEqual([]);
  });

  it("still mints a token for the admin's own tenant", async () => {
    const { h, secretReads } = createHarness({ adminProjectId: "p_tenant_a" });
    const url = new URL("https://x/admin/member-token");
    const res = await dispatchAdminProjectsRoutes(
      memberTokenRequest({ userId: "u_ok", projectId: "p_tenant_a" }),
      url,
      h,
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.claims).toMatchObject({ sub: "u_ok", tid: "p_tenant_a" });
    expect(secretReads).toEqual(["p_tenant_a"]);
  });
});
