import { beforeEach, describe, expect, it, vi } from "vitest";
import { json } from "../lib/http-json.js";
import { dispatchAuditExportRoutes } from "./audit-export-http.js";

vi.mock("../lib/hitl-decision-export.js", () => ({
  queryHitlDecisions: vi.fn(),
  hitlDecisionsToCsv: vi.fn(() => "id,outcome\napr-1,rejected\n"),
  HITL_DECISION_EXPORT_MAX_LIMIT: 10000,
}));

import { queryHitlDecisions } from "../lib/hitl-decision-export.js";

function makeHandler(roles = ["admin"], overrides = {}) {
  return {
    env: {},
    json,
    corsHeaders: {},
    verifyJwtAndGetContext: async () => ({ projectId: "p1", userId: "u1", roles }),
    hasAnyRole: (roles, allowed) => Array.isArray(roles) && roles.some((role) => allowed.includes(role)),
    ...overrides,
  };
}

async function call(handler, method, path) {
  const request = new Request(`https://worker.test${path}`, { method });
  return dispatchAuditExportRoutes(request, new URL(request.url), handler);
}

beforeEach(() => {
  vi.clearAllMocks();
  queryHitlDecisions.mockResolvedValue({ decisions: [{ id: "apr-1", outcome: "rejected" }], truncated: false });
});

describe("hitl decisions export route", () => {
  it("returns 401 without a JWT and 403 for a member", async () => {
    const noAuth = makeHandler(["admin"], { verifyJwtAndGetContext: async () => null });
    expect((await call(noAuth, "GET", "/admin/audit-export/hitl-decisions")).status).toBe(401);

    const member = makeHandler(["member"]);
    expect((await call(member, "GET", "/admin/audit-export/hitl-decisions")).status).toBe(403);
  });

  it("returns JSON decisions scoped to the caller's project with filters forwarded", async () => {
    const res = await call(
      makeHandler(),
      "GET",
      "/admin/audit-export/hitl-decisions?status=rejected&startTime=2026-12-01T00:00:00.000Z&limit=10",
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      decisions: [{ id: "apr-1", outcome: "rejected" }],
      count: 1,
      truncated: false,
    });
    expect(queryHitlDecisions).toHaveBeenCalledWith({}, {
      projectId: "p1",
      startTime: "2026-12-01T00:00:00.000Z",
      endTime: null,
      status: "rejected",
      limit: 10,
    });
  });

  it("returns a CSV attachment when format=csv", async () => {
    const res = await call(makeHandler(), "GET", "/admin/audit-export/hitl-decisions?format=csv");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("hitl-decisions-p1-");
    expect(await res.text()).toContain("apr-1,rejected");
  });

  it("rejects bad format, bad dates and bad limits with 400 before querying", async () => {
    const handler = makeHandler();
    expect((await call(handler, "GET", "/admin/audit-export/hitl-decisions?format=xml")).status).toBe(400);
    expect((await call(handler, "GET", "/admin/audit-export/hitl-decisions?startTime=nope")).status).toBe(400);
    expect((await call(handler, "GET", "/admin/audit-export/hitl-decisions?limit=abc")).status).toBe(400);
    expect(queryHitlDecisions).not.toHaveBeenCalled();
  });

  it("clamps an over-cap limit to the 10000 maximum", async () => {
    const res = await call(makeHandler(), "GET", "/admin/audit-export/hitl-decisions?limit=999999");
    expect(res.status).toBe(200);
    expect(queryHitlDecisions).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ limit: 10000 }),
    );
  });
});
