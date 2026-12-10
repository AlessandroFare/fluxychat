import { describe, expect, it } from "vitest";
import { dispatchPublicRoutes } from "./public-http.js";

function buildDemoHandlerDeps(overrides = {}) {
  return {
    env: {
      DEMO_ENABLED: "true",
      NODE_ENV: "test",
      DEMO_ROOM_ID: "public-demo",
      DEMO_API_KEY: "fc_demo_key",
      DEMO_USER_ID: "demo-guest",
      RATE_LIMIT_FALLBACK_ALLOW: "true",
      DB: {
        prepare(sql) {
          const stmt = {
            async first() {
              if (sql.includes("COUNT(*)")) return { c: 0 };
              if (sql.includes("FROM rooms")) return { id: "public-demo" };
              if (sql.includes("jwt_secret")) return { jwt_secret: "demo-jwt-secret-for-tests-32b" };
              if (sql.includes("FROM bots")) {
                return {
                  id: "builtin-assistant-proj-demo",
                  name: "Assistant",
                  handle: "@assistant",
                };
              }
              return null;
            },
            async all() {
              if (sql.includes("builtin_agent_templates")) {
                return { results: [] };
              }
              return { results: [] };
            },
            async run() {
              return {};
            },
            bind() {
              return stmt;
            },
          };
          return stmt;
        },
        async batch() {
          return [];
        },
      },
      ...overrides.env,
    },
    ctx: { waitUntil() {} },
    traceId: "trace-test",
    json(body, init = {}) {
      return new Response(JSON.stringify(body), {
        status: init.status ?? 200,
        headers: { "Content-Type": "application/json" },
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
    resolveProjectId: async () => "proj-demo",
    insertNewProject: async () => ({}),
    isValidId: (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id),
    validateRoles: () => ({ valid: true, roles: ["member"] }),
    signJwtHs256: async () => "demo.jwt.token",
    maxRoomNameLength: 128,
    projectId: "default",
    checkAndConsumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    canAccessRoom: async () => true,
    customDomain: null,
    timingSafeEqual: async (a, b) => a === b,
    ...overrides,
  };
}

/** Creates a mock R2 object (what env.ATTACHMENTS.get returns) */
function mockR2Object({
  contentType = "image/png",
  fileName = "test.png",
  size = 1024,
  custom = {},
} = {}) {
  return {
    httpMetadata: { contentType },
    customMetadata: { fileName, ...custom },
    size,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(size));
        controller.close();
      },
    }),
  };
}

/** Builds a deps object that mocks a valid authenticated session for a given project */
function buildAuthDeps(projectId = "proj-test", overrides = {}) {
  const base = buildDemoHandlerDeps(overrides);
  return {
    ...base,
    projectId,
    verifyJwtAndGetContext: async () => ({
      userId: "user-test",
      projectId,
      email: "test@example.com",
    }),
    env: {
      ...base.env,
      ATTACHMENTS: {
        get: async () =>
          mockR2Object({
            contentType: "image/png",
            fileName: "safe.png",
            size: 512,
          }),
      },
      ...(overrides.env || {}),
    },
  };
}

describe("GET /demo/status", () => {
  it("returns public demo configuration probe", async () => {
    const request = new Request("https://api.example.com/demo/status");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, buildDemoHandlerDeps());
    expect(response).not.toBeNull();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.enabled).toBe(true);
    expect(body.configured).toBe(true);
    expect(body.ready).toBe(true);
    expect(body.roomId).toBe("public-demo");
    expect(body.agentName).toBe("FluxyBot");
  });
});

describe("GET /demo/session", () => {
  it("returns a guest session when demo env and rate limit deps are wired", async () => {
    const request = new Request("https://api.example.com/demo/session", { headers: { Origin: "https://api.example.com" } });
    // demo-guard (added post-test) requires an allowlisted Origin.
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, buildDemoHandlerDeps());
    expect(response).not.toBeNull();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.enabled).toBe(true);
    expect(body.roomId).toBe("public-demo");
    // No deviceId sent: server falls back to a random per-session guest.
    expect(body.userId).toMatch(/^demo-guest:[0-9a-f-]{36}$/);
    expect(body.token).toBe("demo.jwt.token");
    expect(typeof body.expiresAt).toBe("string");
    expect(Number.isFinite(Date.parse(body.expiresAt))).toBe(true);
    expect(body.agentId).toBe("builtin-assistant-proj-demo");
    expect(body.agentName).toBe("FluxyBot");
  });

  it("namespaces the subject with a valid ?deviceId= on the GET contract", async () => {
    const captured = {};
    const deps = buildDemoHandlerDeps({
      signJwtHs256: async (_secret, payload) => {
        captured.payload = payload;
        return "demo.jwt.token";
      },
    });
    const deviceId = "11111111-2222-3333-4444-555555555555";
    const request = new Request(
      `https://api.example.com/demo/session?deviceId=${deviceId}`,
      { headers: { Origin: "https://api.example.com" } },
    );
    const response = await dispatchPublicRoutes(request, new URL(request.url), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.userId).toBe(`demo-guest:${deviceId}`);
    expect(captured.payload.sub).toBe(`demo-guest:${deviceId}`);
    expect(captured.payload.roles).toEqual(["member"]);
    expect(captured.payload.ro).toBeUndefined();
  });

  it("expiresAt matches the JWT exp claim exactly", async () => {
    const captured = {};
    const deps = buildDemoHandlerDeps({
      signJwtHs256: async (_secret, payload) => {
        captured.payload = payload;
        return "demo.jwt.token";
      },
    });
    const request = new Request("https://api.example.com/demo/session", {
      headers: { Origin: "https://api.example.com" },
    });
    const response = await dispatchPublicRoutes(request, new URL(request.url), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Date.parse(body.expiresAt)).toBe(captured.payload.exp * 1000);
    expect(captured.payload.exp - captured.payload.iat).toBe(body.expiresIn);
  });

  it("two different deviceIds mint two different guest identities", async () => {
    async function mint(deviceId) {
      const request = new Request(
        `https://api.example.com/demo/session?deviceId=${deviceId}`,
        { headers: { Origin: "https://api.example.com" } },
      );
      const response = await dispatchPublicRoutes(
        request,
        new URL(request.url),
        buildDemoHandlerDeps(),
      );
      return (await response.json()).userId;
    }
    expect(await mint("11111111-2222-3333-4444-555555555555")).not.toBe(
      await mint("99999999-8888-7777-6666-555555555555"),
    );
  });

  it("an invalid ?deviceId= falls back to a server-random guest", async () => {
    const request = new Request(
      "https://api.example.com/demo/session?deviceId=..%2F..%2Fetc%2Fpasswd",
      { headers: { Origin: "https://api.example.com" } },
    );
    const response = await dispatchPublicRoutes(
      request,
      new URL(request.url),
      buildDemoHandlerDeps(),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.userId).toMatch(/^demo-guest:[0-9a-f-]{36}$/);
  });

  it("accepts deviceId in the POST body (Turnstile contract)", async () => {
    const captured = {};
    const deps = buildDemoHandlerDeps({
      signJwtHs256: async (_secret, payload) => {
        captured.payload = payload;
        return "demo.jwt.token";
      },
    });
    const deviceId = "11111111-2222-3333-4444-555555555555";
    const request = new Request("https://api.example.com/demo/session", {
      method: "POST",
      headers: { Origin: "https://api.example.com", "Content-Type": "application/json" },
      body: JSON.stringify({ turnstileToken: "tok", deviceId }),
    });
    const response = await dispatchPublicRoutes(request, new URL(request.url), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.userId).toBe(`demo-guest:${deviceId}`);
    expect(captured.payload.sub).toBe(`demo-guest:${deviceId}`);
  });

  it("DEMO_READ_ONLY=true mints the ro claim into the JWT payload", async () => {
    const captured = {};
    const deps = buildDemoHandlerDeps({
      signJwtHs256: async (_secret, payload) => {
        captured.payload = payload;
        return "demo.jwt.token";
      },
    });
    deps.env.DEMO_READ_ONLY = "true";
    const request = new Request("https://api.example.com/demo/session", {
      headers: { Origin: "https://api.example.com" },
    });
    const response = await dispatchPublicRoutes(request, new URL(request.url), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.readOnly).toBe(true);
    expect(captured.payload.ro).toBe(true);
  });
});

describe("POST /demo/events", () => {
  function postEvent(body, { deps, headers } = {}) {
    const request = new Request("https://api.example.com/demo/events", {
      method: "POST",
      headers: {
        Origin: "https://api.example.com",
        "Content-Type": "application/json",
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return dispatchPublicRoutes(request, new URL(request.url), deps || buildDemoHandlerDeps());
  }

  it("accepts a valid mission_complete event with 204 and saves nothing", async () => {
    const deps = buildDemoHandlerDeps();
    let dbCalls = 0;
    const originalPrepare = deps.env.DB.prepare.bind(deps.env.DB);
    deps.env.DB.prepare = (...args) => {
      dbCalls += 1;
      return originalPrepare(...args);
    };
    const response = await postEvent(
      { event: "mission_complete", missionId: "approve" },
      { deps },
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(dbCalls).toBe(0);
  });

  it("accepts every allowlisted event shape", async () => {
    const valid = [
      { event: "first_decision_ms", bucket: "30-90s" },
      { event: "replay_done", restored: 0, durationSec: 0 },
      { event: "replay_done", restored: 42, durationSec: 1.8 },
      { event: "snippet_copied" },
      { event: "cta_click", cta: "npx" },
      { event: "scenario_selected", scenarioId: "fleet" },
    ];
    for (const body of valid) {
      const response = await postEvent(body);
      expect(response.status, JSON.stringify(body)).toBe(204);
    }
  });

  it("rejects unknown events, extra content fields, and bad values with 400", async () => {
    const invalid = [
      { event: "page_view" },
      { event: "mission_complete", missionId: "nope" },
      { event: "mission_complete" },
      { event: "mission_complete", missionId: "enter", text: "message body must never be saved" },
      { event: "first_decision_ms", bucket: "12345" },
      { event: "replay_done", restored: -1, durationSec: 1 },
      { event: "replay_done", restored: 1.5, durationSec: 1 },
      { event: "replay_done", restored: 1, durationSec: -2 },
      { event: "cta_click", cta: "buy_stuff" },
      { event: "scenario_selected", scenarioId: "mars" },
      { event: "snippet_copied", userId: "demo-guest:abc" },
      "null",
      "{not json",
      "[1,2]",
    ];
    for (const body of invalid) {
      const response = await postEvent(body);
      expect(response.status, typeof body === "string" ? body : JSON.stringify(body)).toBe(400);
    }
  });

  it("returns 404 when DEMO_METRICS_ENABLED=false", async () => {
    const deps = buildDemoHandlerDeps();
    deps.env.DEMO_METRICS_ENABLED = "false";
    const response = await postEvent({ event: "snippet_copied" }, { deps });
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error).toBe("demo_metrics_disabled");
  });

  it("returns 403 for a disallowed origin", async () => {
    const deps = buildDemoHandlerDeps();
    deps.env.DEMO_ALLOWED_ORIGINS = "https://allowed.example";
    const response = await postEvent(
      { event: "snippet_copied" },
      { deps, headers: { Origin: "https://evil.example" } },
    );
    expect(response.status).toBe(403);
  });

  it("returns 429 with Retry-After when the IP rate limiter refuses", async () => {
    const deps = buildDemoHandlerDeps();
    deps.env.IP_RATE_LIMITER = {
      idFromName: () => ({}),
      get: () => ({
        fetch: async () => ({
          ok: true,
          json: async () => ({ allowed: false, retryAfterSeconds: 7 }),
        }),
      }),
    };
    const response = await postEvent({ event: "snippet_copied" }, { deps });
    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.error).toBe("rate_limit_exceeded");
    // The test harness json() drops Response headers; Retry-After is set
    // from this same value in the route.
    expect(body.retryAfterSeconds).toBe(7);
  });
});

describe("GET /attachments/:fileKey content-type and disposition", () => {
  it("serves a safe image/png with inline disposition", async () => {
    const deps = buildAuthDeps("proj-test", {
      env: {
        ATTACHMENTS: {
          get: async () =>
            mockR2Object({
              contentType: "image/png",
              fileName: "screenshot.png",
              size: 1024,
            }),
        },
      },
    });
    const request = new Request("https://api.example.com/attachments/proj-test/valid-key");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Content-Disposition")).toContain("inline");
    expect(response.headers.get("Content-Disposition")).toContain('"screenshot.png"');
  });

  it("forces attachment disposition for text/html", async () => {
    const deps = buildAuthDeps("proj-test", {
      env: {
        ATTACHMENTS: {
          get: async () =>
            mockR2Object({
              contentType: "text/html",
              fileName: "malicious.html",
              size: 128,
            }),
        },
      },
    });
    const request = new Request("https://api.example.com/attachments/proj-test/mal-key");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/html");
    expect(response.headers.get("Content-Disposition")).toContain("attachment");
    expect(response.headers.get("Content-Disposition")).toContain('"malicious.html"');
  });

  it("falls back to application/octet-stream for unknown content types", async () => {
    const deps = buildAuthDeps("proj-test", {
      env: {
        ATTACHMENTS: {
          get: async () =>
            mockR2Object({
              contentType: "application/vnd.ms-excel",
              fileName: "spreadsheet.xls",
              size: 4096,
            }),
        },
      },
    });
    const request = new Request("https://api.example.com/attachments/proj-test/unknown-key");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/vnd.ms-excel");
    // Not in risky set, not in safe inline set -> attachment disposition
    expect(response.headers.get("Content-Disposition")).toContain("attachment");
  });

  it("returns 401 when no auth", async () => {
    const deps = buildDemoHandlerDeps({
      // verifyJwtAndGetContext already returns null
    });
    const request = new Request("https://api.example.com/attachments/unknown/file");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(401);
  });

  it("returns 400 for invalid file key (contains ..)", async () => {
    const deps = buildAuthDeps("proj-test");
    // Use a raw URL with .. that won't be normalized by URL constructor
    const request = new Request("https://api.example.com/attachments/proj-test/..%2Fetc%2Fpasswd");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(400);
  });

  it("returns 400 when file key starts with /", async () => {
    const deps = buildAuthDeps("proj-test");
    const request = new Request("https://api.example.com/attachments//etc/passwd");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(400);
  });

  it("returns 400 when file key contains null byte (\\x00)", async () => {
    const deps = buildAuthDeps("proj-test");
    // Use a raw URL with null byte in path
    const request = new Request("https://api.example.com/attachments/proj-test/key%00malicious");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(400);
  });

  it("returns 400 when file key contains %00 (URL-encoded null)", async () => {
    // URL-encoded %00 should be decoded by the runtime, but test both paths
    const deps = buildAuthDeps("proj-test");
    const request = new Request("https://api.example.com/attachments/proj-test/key%00");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(400);
  });

  it("passes validation for valid file key", async () => {
    const deps = buildAuthDeps("proj-test", {
      env: {
        ATTACHMENTS: {
          get: async () =>
            mockR2Object({
              contentType: "image/png",
              fileName: "valid.png",
              size: 512,
            }),
        },
      },
    });
    const request = new Request("https://api.example.com/attachments/proj-test/valid-key");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Content-Disposition")).toContain("inline");
    expect(response.headers.get("Content-Disposition")).toContain('"valid.png"');
  });

  it("sanitizes filename to remove path separators", async () => {
    const deps = buildAuthDeps("proj-test", {
      env: {
        ATTACHMENTS: {
          get: async () =>
            mockR2Object({
              contentType: "image/png",
              fileName: "foo/bar/sneaky.png",
              size: 128,
            }),
        },
      },
    });
    const request = new Request("https://api.example.com/attachments/proj-test/sneaky-key");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(200);
    // The filename in disposition should have / replaced with _
    expect(response.headers.get("Content-Disposition")).not.toContain("/");
    // Since safe inline type (image/png) starts with "image/", we get inline
    expect(response.headers.get("Content-Disposition")).toContain("inline");
  });

  it("returns 503 when ATTACHMENTS is not configured", async () => {
    const deps = buildAuthDeps("proj-test", {
      env: {
        ATTACHMENTS: undefined,
      },
    });
    const request = new Request("https://api.example.com/attachments/proj-test/file");
    const url = new URL(request.url);
    const response = await dispatchPublicRoutes(request, url, deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(503);
  });
});

describe("GET /public/demo-credentials", () => {
  it("returns 404 when PUBLIC_DEMO_PUBLISHABLE_KEY is unset", async () => {
    const deps = buildDemoHandlerDeps();
    const request = new Request("https://api.example.com/public/demo-credentials");
    const response = await dispatchPublicRoutes(request, new URL(request.url), deps);
    expect(response).not.toBeNull();
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.configured).toBe(false);
  });

  it("returns pk_ and room when configured", async () => {
    const deps = buildDemoHandlerDeps();
    deps.env.PUBLIC_DEMO_PUBLISHABLE_KEY = "pk_demo";
    deps.env.PUBLIC_DEMO_ROOM_ID = "lobby";
    const request = new Request("https://api.example.com/public/demo-credentials");
    const response = await dispatchPublicRoutes(request, new URL(request.url), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      configured: true,
      publishableKey: "pk_demo",
      roomId: "lobby",
    });
  });
});