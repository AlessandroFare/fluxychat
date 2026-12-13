import { describe, expect, it, vi } from "vitest";
import { issueAnonymousToken } from "./anonymous-token.js";

describe("issueAnonymousToken", () => {
  it("returns 401 without api key", async () => {
    const result = await issueAnonymousToken(
      { DEFAULT_PROJECT_ID: "default", PUBLIC_GUEST_ENABLED: "true", DB: { prepare: vi.fn() } },
      {
        signJwtHs256: vi.fn(),
        isValidId: (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id),
        resolveProjectId: vi.fn(),
      },
      new Request("http://localhost/tokens/anonymous", { method: "POST" }),
    );
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
  });

  it("mints token for valid api key", async () => {
    const signJwtHs256 = vi.fn(async () => "signed.jwt.token");
    const env = {
      DEFAULT_PROJECT_ID: "default", PUBLIC_GUEST_ENABLED: "true",
      DB: {
        prepare: vi.fn(() => ({
          bind: vi.fn(() => ({
            first: vi.fn(async () => ({ jwt_secret: "secret" })),
          })),
        })),
      },
    };
    const request = new Request("http://localhost/tokens/anonymous", {
      method: "POST",
      headers: { "X-Fluxy-Api-Key": "fc_test" },
    });
    const result = await issueAnonymousToken(
      env,
      {
        signJwtHs256,
        isValidId: (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id),
        resolveProjectId: vi.fn(async () => "proj1"),
      },
      request,
    );
    expect(result.ok).toBe(true);
    expect(result.body.token).toBe("signed.jwt.token");
    expect(result.body.userId).toMatch(/^anon_/);
    expect(signJwtHs256).toHaveBeenCalled();
  });

  it("ignores a client-supplied anonId (audit F-31)", async () => {
    const signJwtHs256 = vi.fn(async (_secret, payload) => JSON.stringify(payload));
    const env = {
      DEFAULT_PROJECT_ID: "default", PUBLIC_GUEST_ENABLED: "true",
      DB: {
        prepare: vi.fn(() => ({
          bind: vi.fn(() => ({
            first: vi.fn(async () => ({ jwt_secret: "secret" })),
          })),
        })),
      },
    };
    const request = new Request("http://localhost/tokens/anonymous", {
      method: "POST",
      headers: { "X-Fluxy-Api-Key": "fc_test" },
    });
    const result = await issueAnonymousToken(
      env,
      {
        signJwtHs256,
        isValidId: (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id),
        resolveProjectId: vi.fn(async () => "proj1"),
      },
      request,
      { anonId: "victim_user" },
    );
    expect(result.ok).toBe(true);
    expect(result.body.userId).toMatch(/^anon_/);
    expect(result.body.userId).not.toBe("victim_user");
    expect(result.body.claims.sub).not.toBe("victim_user");
  });

  it("returns 404 when public guest minting is disabled", async () => {
    const result = await issueAnonymousToken(
      { DEFAULT_PROJECT_ID: "default", DB: { prepare: vi.fn() } },
      {
        signJwtHs256: vi.fn(),
        isValidId: (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id),
        resolveProjectId: vi.fn(async () => "proj1"),
      },
      new Request("http://localhost/tokens/anonymous", {
        method: "POST",
        headers: { "X-Fluxy-Api-Key": "fc_test" },
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.status).toBe(404);
    expect(result.body.error).toBe("public_guest_disabled");
  });

  it("clamps client-requested TTL to one hour", async () => {
    const signJwtHs256 = vi.fn(async () => "signed.jwt.token");
    const env = {
      DEFAULT_PROJECT_ID: "default", PUBLIC_GUEST_ENABLED: "true",
      DB: {
        prepare: vi.fn(() => ({
          bind: vi.fn(() => ({
            first: vi.fn(async () => ({ jwt_secret: "secret" })),
          })),
        })),
      },
    };
    const request = new Request("http://localhost/tokens/anonymous", {
      method: "POST",
      headers: { "X-Fluxy-Api-Key": "fc_test" },
    });
    const result = await issueAnonymousToken(
      env,
      {
        signJwtHs256,
        isValidId: (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id),
        resolveProjectId: vi.fn(async () => "proj1"),
      },
      request,
      { ttlSeconds: 86_400 },
    );
    expect(result.ok).toBe(true);
    expect(result.body.expiresIn).toBe(3600);
  });
});
