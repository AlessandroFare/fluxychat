/**
 * POST /upload: opaque ciphertext blobs (application/octet-stream) are only
 * accepted for confidential rooms; normal rooms keep the MIME allowlist.
 */
import { describe, expect, it, vi } from "vitest";
import { dispatchPublicRoutes } from "./public-http.js";

function fakeDb(mode) {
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
          return { results: [] };
        },
        async first() {
          if (sql.includes("encryption_mode")) return { encryption_mode: mode, e2e_enabled: 0 };
          return null; // project_media_settings: defaults (10MB cap)
        },
        async run() {
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };
}

function buildDeps(mode) {
  const put = vi.fn(async () => {});
  return {
    put,
    deps: {
      env: { NODE_ENV: "test", DB: fakeDb(mode), ATTACHMENTS: { put }, RATE_LIMIT_FALLBACK_ALLOW: "true" },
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
      verifyJwtAndGetContext: async () => ({ userId: "user-1", projectId: "p1", roles: ["member"] }),
      hasAnyRole: () => false,
      logError: () => {},
      writeAuditEvent: async () => {},
      sanitizeString: (value) => value,
      validateFileUpload: () => ({ valid: true }),
      getFileExtension: (contentType, name) =>
        name && name.includes(".") ? name.split(".").pop() : "bin",
      resolveProjectId: async () => "p1",
      insertNewProject: async () => ({}),
      isValidId: () => true,
      validateRoles: () => ({ valid: true, roles: [] }),
      signJwtHs256: async () => "signed.jwt",
      maxRoomNameLength: 128,
      projectId: "p1",
      checkAndConsumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
      canAccessRoom: async () => true,
      customDomain: null,
      timingSafeEqual: async (a, b) => a === b,
    },
  };
}

async function uploadOctetStream(mode) {
  const { deps, put } = buildDeps(mode);
  const request = new Request("https://api.example.com/upload", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-File-Name": "encrypted-blob",
      "X-Room-Id": "room-1",
      Authorization: "Bearer test",
    },
    body: new Uint8Array([12, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]),
  });
  const res = await dispatchPublicRoutes(request, new URL(request.url), deps);
  return { res, put };
}

describe("POST /upload confidential octet-stream", () => {
  it("accepts an opaque blob for a confidential room", async () => {
    const { res, put } = await uploadOctetStream("confidential");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.file.contentType).toBe("application/octet-stream");
    expect(body.file.url).toContain("/attachments/");
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("still rejects octet-stream for a normal room (unchanged allowlist)", async () => {
    const { res, put } = await uploadOctetStream("none");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "mime_type_not_allowed" });
    expect(put).not.toHaveBeenCalled();
  });
});
