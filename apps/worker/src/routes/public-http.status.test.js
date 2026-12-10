/**
 * GET /status — public 90-day history aggregate over health_snapshots.
 * No auth: only aggregate state/counts are exposed.
 */
import { describe, expect, it } from "vitest";
import { dispatchPublicRoutes } from "./public-http.js";

function fakeDb(rows) {
  return {
    prepare(sql) {
      const stmt = {
        sql,
        params: [],
        bind(...params) {
          stmt.params = params;
          return stmt;
        },
        async all() {
          return sql.includes("FROM health_snapshots") ? { results: rows } : { results: [] };
        },
        async first() {
          return null;
        },
        async run() {
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };
}

function buildDeps(db) {
  return {
    // No KV/DO limiter in unit tests: opt into the documented local fallback.
    env: { NODE_ENV: "test", DB: db, RATE_LIMIT_FALLBACK_ALLOW: "true" },
    ctx: { waitUntil() {} },
    traceId: "trace-test",
    json(body, init = {}) {
      return new Response(JSON.stringify(body), {
        status: init.status ?? 200,
        headers: { "Content-Type": "application/json", ...(init.headers || {}) },
      });
    },
    corsHeaders: {},
    requestLogCtx: {},
    verifyJwtAndGetContext: async () => null,
    hasAnyRole: () => false,
    logError: () => {},
    writeAuditEvent: async () => {},
    sanitizeString: (value) => value,
    validateFileUpload: () => ({ valid: true }),
    getFileExtension: () => "",
    resolveProjectId: async () => "default",
    insertNewProject: async () => ({}),
    isValidId: () => true,
    validateRoles: () => ({ valid: true, roles: [] }),
    signJwtHs256: async () => "signed.jwt",
    maxRoomNameLength: 128,
    projectId: "default",
    checkAndConsumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    canAccessRoom: async () => true,
    customDomain: null,
    timingSafeEqual: async (a, b) => a === b,
  };
}

async function getStatus(db) {
  const request = new Request("https://api.example.com/status", { method: "GET" });
  return dispatchPublicRoutes(request, new URL(request.url), buildDeps(db));
}

describe("GET /status", () => {
  it("returns the aggregate without auth", async () => {
    const now = Date.now();
    const db = fakeDb([
      { ts_ms: now - 10 * 60000, status: "up", latency_ms: null, version: "0.2.0" },
      { ts_ms: now - 5 * 60000, status: "down", latency_ms: null, version: "0.2.0" },
      { ts_ms: now, status: "up", latency_ms: null, version: "0.2.0" },
    ]);
    const res = await getStatus(db);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.dataAvailable).toBe(true);
    expect(body.status).toBe("up");
    expect(body.windowDays).toBe(90);
    expect(body.intervalMinutes).toBe(5);
    expect(body.counts).toEqual({ up: 2, degraded: 0, down: 1, total: 3 });
    expect(body.days).toHaveLength(90);
    expect(body.incidents).toHaveLength(1);
    expect(body.incidents[0].status).toBe("down");
  });

  it("returns an honest empty summary before any snapshot exists", async () => {
    const res = await getStatus(fakeDb([]));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("unknown");
    expect(body.uptimePercent).toBeNull();
    expect(body.coverage.presentSamples).toBe(0);
    expect(body.coverage.partialWindow).toBe(true);
  });
});
