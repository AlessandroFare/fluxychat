/**
 * POST /auth/token roomId scope minting: a roomId in the body is signed into
 * the JWT only after format and same-project room checks. The endpoint
 * already requires a secret (fc_) API key, so publishable keys never mint.
 */
import { describe, expect, it, vi } from "vitest";
import { dispatchPublicRoutes } from "./public-http.js";

const PROJECT_ID = "proj_1";
// room_1 lives in this project; room_other lives in another project.
const ROOMS = [
  { id: "room_1", project_id: PROJECT_ID },
  { id: "room_other", project_id: "proj_2" },
];

function buildDeps({ signJwtHs256 = vi.fn(async () => "signed.jwt") } = {}) {
  return {
    env: {
      NODE_ENV: "test",
      RATE_LIMIT_FALLBACK_ALLOW: "true",
      DB: {
        prepare(sql) {
          const stmt = {
            args: [],
            bind(...args) {
              stmt.args = args;
              return stmt;
            },
            async first() {
              if (sql.includes("FROM project_secrets")) {
                return { jwt_secret: "test-jwt-secret" };
              }
              if (sql.includes("FROM rooms")) {
                const [roomId, projectId] = stmt.args;
                const room = ROOMS.find(
                  (r) => r.id === roomId && r.project_id === projectId,
                );
                return room ? { id: room.id } : null;
              }
              return null;
            },
            async all() {
              return { results: [] };
            },
            async run() {
              return {};
            },
          };
          return stmt;
        },
      },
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
    resolveProjectId: async () => PROJECT_ID,
    insertNewProject: async () => ({}),
    isValidId: (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id),
    validateRoles: (roles) => ({
      valid: true,
      roles: Array.isArray(roles) && roles.length ? roles : ["member"],
    }),
    signJwtHs256,
    maxRoomNameLength: 128,
    projectId: "default",
    checkAndConsumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
    canAccessRoom: async () => true,
    customDomain: null,
    timingSafeEqual: async (a, b) => a === b,
  };
}

async function callToken(deps, body, apiKey = "fc_test-secret-key") {
  const request = new Request("https://api.example.com/auth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Fluxy-Api-Key": apiKey,
    },
    body: JSON.stringify(body),
  });
  const response = await dispatchPublicRoutes(request, new URL(request.url), deps);
  expect(response).not.toBeNull();
  return response;
}

describe("POST /auth/token roomId scope", () => {
  it("signs a valid same-project roomId claim", async () => {
    const signJwtHs256 = vi.fn(async () => "signed.jwt");
    const response = await callToken(buildDeps({ signJwtHs256 }), {
      userId: "bot_1",
      roomId: "room_1",
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.claims.roomId).toBe("room_1");
    const [, payload] = signJwtHs256.mock.calls[0];
    expect(payload).toMatchObject({ sub: "bot_1", tid: PROJECT_ID, roomId: "room_1" });
  });

  it("mints no roomId claim when roomId is omitted", async () => {
    const signJwtHs256 = vi.fn(async () => "signed.jwt");
    const response = await callToken(buildDeps({ signJwtHs256 }), { userId: "bot_1" });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.claims).not.toHaveProperty("roomId");
    const [, payload] = signJwtHs256.mock.calls[0];
    expect(payload).not.toHaveProperty("roomId");
  });

  it("400s on a malformed roomId without minting", async () => {
    const signJwtHs256 = vi.fn(async () => "signed.jwt");
    const response = await callToken(buildDeps({ signJwtHs256 }), {
      userId: "bot_1",
      roomId: "bad room!",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("roomId");
    expect(signJwtHs256).not.toHaveBeenCalled();
  });

  it("404s when the room does not exist in this project", async () => {
    const signJwtHs256 = vi.fn(async () => "signed.jwt");
    const missing = await callToken(buildDeps({ signJwtHs256 }), {
      userId: "bot_1",
      roomId: "nope",
    });
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toBe("room_not_found");

    const crossProject = await callToken(buildDeps({ signJwtHs256 }), {
      userId: "bot_1",
      roomId: "room_other",
    });
    expect(crossProject.status).toBe(404);
    expect((await crossProject.json()).error).toBe("room_not_found");
    expect(signJwtHs256).not.toHaveBeenCalled();
  });

  it("never mints with a publishable key", async () => {
    const signJwtHs256 = vi.fn(async () => "signed.jwt");
    const response = await callToken(
      buildDeps({ signJwtHs256 }),
      { userId: "bot_1", roomId: "room_1" },
      "pk_test-publishable-key",
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe("publishable_key_not_allowed");
    expect(signJwtHs256).not.toHaveBeenCalled();
  });
});
