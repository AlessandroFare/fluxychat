import { describe, expect, it, vi } from "vitest";
import { dispatchAdminSearchAutomationRoutes } from "./admin-search-automation-http.js";

const AUTH_BY_TOKEN = {
  "owner-own": { projectId: "proj_own", userId: "u_owner", roles: ["owner"] },
  "admin-own": { projectId: "proj_own", userId: "u_admin", roles: ["admin"] },
  "member-own": { projectId: "proj_own", userId: "u_member", roles: ["member"] },
  "mod-own": { projectId: "proj_own", userId: "u_mod", roles: ["moderator"] },
  "owner-other": { projectId: "proj_other", userId: "u_other", roles: ["owner"] },
};

function deliveryRow(overrides = {}) {
  return {
    id: "del_1",
    project_id: "proj_own",
    webhook_id: "wh_1",
    webhook_url: "https://hooks.example.com/a",
    event_type: "message.created",
    payload: JSON.stringify({
      type: "message.created",
      projectId: "proj_own",
      payload: { roomId: "r1" },
    }),
    status: "failed",
    attempt_count: 5,
    next_attempt_at: "2026-05-01T04:00:00.000Z",
    last_http_status: 500,
    last_error: "http_500",
    delivered_at: null,
    created_at: "2026-05-01T03:00:00.000Z",
    updated_at: "2026-05-01T03:30:00.000Z",
    ...overrides,
  };
}

function fakeDb(rows) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const stmt = {
        params: [],
        bind(...params) {
          stmt.params = params;
          calls.push({ sql, params });
          return stmt;
        },
        async all() {
          if (sql.includes("FROM webhook_deliveries")) {
            let out = rows.filter((r) => r.project_id === stmt.params[0]);
            let idx = 1;
            if (sql.includes("AND status = ?")) {
              const status = stmt.params[idx++];
              out = out.filter((r) => r.status === status);
            }
            if (sql.includes("AND webhook_id = ?")) {
              const webhookId = stmt.params[idx++];
              out = out.filter((r) => r.webhook_id === webhookId);
            }
            return { results: out };
          }
          return { results: [] };
        },
        async first() {
          if (sql.includes("FROM webhook_deliveries")) {
            return (
              rows.find((r) => r.id === stmt.params[0] && r.project_id === stmt.params[1]) ??
              null
            );
          }
          return null;
        },
        async run() {
          if (sql.includes("SET status = 'pending', attempt_count = 0")) {
            const [, , id, projectId] = stmt.params;
            const row = rows.find((r) => r.id === id && r.project_id === projectId);
            if (!row || !["pending", "failed", "delivered"].includes(row.status)) {
              return { meta: { changes: 0 } };
            }
            row.status = "pending";
            row.attempt_count = 0;
            row.last_http_status = null;
            row.last_error = null;
            row.delivered_at = null;
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

function buildDeps(rows) {
  const ctxPromises = [];
  const processPendingWebhookDeliveries = vi.fn(async () => {});
  const writeAuditEvent = vi.fn(async () => {});
  const h = {
    env: { DB: fakeDb(rows) },
    ctx: {
      waitUntil(promise) {
        ctxPromises.push(Promise.resolve(promise));
      },
    },
    traceId: "trace-test",
    corsHeaders: {},
    json: (body, init = {}) =>
      new Response(JSON.stringify(body), {
        status: init.status ?? 200,
        headers: { "Content-Type": "application/json" },
      }),
    requestLogCtx: {},
    verifyJwtAndGetContext: async (request) => {
      const token = String(request.headers.get("Authorization") || "").replace("Bearer ", "");
      const auth = AUTH_BY_TOKEN[token];
      if (!auth) throw new Response("Unauthorized", { status: 401 });
      return auth;
    },
    hasAnyRole: (roles, allowed) => (roles || []).some((role) => allowed.includes(role)),
    logError: () => {},
    requireAdminAuth: true,
    projectId: null,
    canAccessRoom: async () => true,
    processPendingWebhookDeliveries,
    escapeLike: (value) => value,
    canBypassRoomMembership: () => true,
    generateRoomSummaryAndAnnounce: async () => {},
    canCreateTenantProjects: () => false,
    writeAuditEvent,
  };
  return {
    h,
    processPendingWebhookDeliveries,
    writeAuditEvent,
    async flushCtx() {
      await Promise.all(ctxPromises.splice(0));
    },
  };
}

function call(deps, path, { method = "GET", token = "admin-own" } = {}) {
  const req = new Request(`https://worker.example${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  return dispatchAdminSearchAutomationRoutes(req, new URL(req.url), deps.h);
}

describe("GET /admin/webhooks/deliveries", () => {
  it("lists only the caller project for owner/admin, with honest payload and truncated error", async () => {
    const rows = [
      deliveryRow({ last_error: "x".repeat(600) }),
      deliveryRow({
        id: "del_2",
        status: "delivered",
        attempt_count: 1,
        payload: null,
        last_error: null,
        last_http_status: 200,
        webhook_id: "wh_2",
      }),
      deliveryRow({ id: "del_other", project_id: "proj_other" }),
    ];
    const deps = buildDeps(rows);

    const res = await call(deps, "/admin/webhooks/deliveries?limit=9999");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deliveries.map((d) => d.id).sort()).toEqual(["del_1", "del_2"]);
    const failed = body.deliveries.find((d) => d.id === "del_1");
    expect(failed).toMatchObject({
      webhookId: "wh_1",
      eventType: "message.created",
      status: "failed",
      attemptCount: 5,
      lastHttpStatus: 500,
    });
    expect(failed.payload).toEqual({
      type: "message.created",
      projectId: "proj_own",
      payload: { roomId: "r1" },
    });
    expect(failed.lastError.length).toBeLessThanOrEqual(503);
    expect(failed.lastError.endsWith("...")).toBe(true);
    const delivered = body.deliveries.find((d) => d.id === "del_2");
    expect(delivered.payload).toBeNull();
    // limit is clamped to 200 in the SQL bind
    const listCall = deps.h.env.DB.calls.at(-1);
    expect(listCall.params.at(-1)).toBe(200);
  });

  it("refuses members and moderators (payload is admin-only)", async () => {
    const deps = buildDeps([deliveryRow()]);
    expect((await call(deps, "/admin/webhooks/deliveries", { token: "member-own" })).status).toBe(403);
    expect((await call(deps, "/admin/webhooks/deliveries", { token: "mod-own" })).status).toBe(403);
  });

  it("filters by status and webhookId and rejects unknown statuses", async () => {
    const deps = buildDeps([
      deliveryRow(),
      deliveryRow({ id: "del_2", status: "delivered", webhook_id: "wh_2" }),
    ]);
    const byStatus = await (await call(deps, "/admin/webhooks/deliveries?status=failed")).json();
    expect(byStatus.deliveries.map((d) => d.id)).toEqual(["del_1"]);
    const byWebhook = await (
      await call(deps, "/admin/webhooks/deliveries?webhookId=wh_2")
    ).json();
    expect(byWebhook.deliveries.map((d) => d.id)).toEqual(["del_2"]);
    expect((await call(deps, "/admin/webhooks/deliveries?status=bogus")).status).toBe(400);
  });
});

describe("POST /admin/webhooks/deliveries/:id/resend", () => {
  it("re-queues a failed delivery of the same project and audits it", async () => {
    const rows = [deliveryRow()];
    const deps = buildDeps(rows);

    const res = await call(deps, "/admin/webhooks/deliveries/del_1/resend", {
      method: "POST",
      token: "owner-own",
    });
    await deps.flushCtx();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      deliveryId: "del_1",
      status: "pending",
      previousStatus: "failed",
      previousAttemptCount: 5,
    });
    expect(rows[0]).toMatchObject({
      status: "pending",
      attempt_count: 0,
      last_http_status: null,
      last_error: null,
      delivered_at: null,
    });
    expect(deps.processPendingWebhookDeliveries).toHaveBeenCalledTimes(1);
    expect(deps.writeAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        projectId: "proj_own",
        actorUserId: "u_owner",
        action: "admin.webhook_delivery.resend",
        targetType: "webhook_delivery",
        targetId: "del_1",
        metadata: expect.objectContaining({
          webhookId: "wh_1",
          previousStatus: "failed",
          previousAttemptCount: 5,
        }),
      }),
    );
  });

  it("returns 404 for a delivery of another project and changes nothing", async () => {
    const rows = [deliveryRow({ project_id: "proj_other" })];
    const deps = buildDeps(rows);

    const res = await call(deps, "/admin/webhooks/deliveries/del_1/resend", { method: "POST" });
    expect(res.status).toBe(404);
    expect(rows[0].status).toBe("failed");
    expect(deps.processPendingWebhookDeliveries).not.toHaveBeenCalled();
    expect(deps.writeAuditEvent).not.toHaveBeenCalled();
  });

  it("refuses non-admins and in-flight or cancelled deliveries", async () => {
    const rows = [
      deliveryRow(),
      deliveryRow({ id: "del_proc", status: "processing" }),
      deliveryRow({ id: "del_canc", status: "cancelled", last_error: "gdpr_erasure" }),
    ];
    const deps = buildDeps(rows);

    expect(
      (await call(deps, "/admin/webhooks/deliveries/del_1/resend", { method: "POST", token: "member-own" }))
        .status,
    ).toBe(403);
    expect(
      (await call(deps, "/admin/webhooks/deliveries/del_proc/resend", { method: "POST" })).status,
    ).toBe(409);
    expect(
      (await call(deps, "/admin/webhooks/deliveries/del_canc/resend", { method: "POST" })).status,
    ).toBe(409);
    expect(rows.map((r) => r.status)).toEqual(["failed", "processing", "cancelled"]);
    expect(deps.processPendingWebhookDeliveries).not.toHaveBeenCalled();
  });
});
