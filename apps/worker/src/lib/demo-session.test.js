import { describe, expect, it } from "vitest";
import {
  issueDemoSession,
  resolveDemoUserId,
  sanitizeDemoDeviceId,
} from "./demo-session.js";

const DEVICE_A = "11111111-2222-3333-4444-555555555555";
const DEVICE_B = "99999999-8888-7777-6666-555555555555";

function mockEnv(overrides = {}) {
  return {
    DEMO_ENABLED: "true",
    DEMO_ROOM_ID: "public-demo",
    DEMO_API_KEY: "fc_demo_key",
    DB: {
      prepare(sql) {
        const stmt = {
          async first() {
            if (sql.includes("FROM rooms")) return { id: "public-demo" };
            if (sql.includes("jwt_secret")) {
              return { jwt_secret: "demo-jwt-secret-for-tests-32b" };
            }
            if (sql.includes("FROM bots")) {
              return { id: "builtin-assistant-proj-demo", name: "Assistant", handle: "@assistant" };
            }
            return null;
          },
          async all() {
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
    ...overrides,
  };
}

function mockDeps(captured = {}) {
  return {
    resolveProjectId: async () => "proj-demo",
    // Deliberately the pre-namespace regex: the minted `demo-guest:<id>`
    // subject must not depend on this dep accepting a colon.
    isValidId: (id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id),
    signJwtHs256: async (_secret, payload) => {
      captured.payload = payload;
      return "demo.jwt.token";
    },
  };
}

describe("sanitizeDemoDeviceId", () => {
  it("accepts uuid-shaped and opaque ids", () => {
    expect(sanitizeDemoDeviceId(DEVICE_A)).toBe(DEVICE_A);
    expect(sanitizeDemoDeviceId("device_ABC123")).toBe("device_ABC123");
    expect(sanitizeDemoDeviceId(`  ${DEVICE_A}  `)).toBe(DEVICE_A);
  });

  it("rejects absent, short, overlong and bad-charset values", () => {
    expect(sanitizeDemoDeviceId(undefined)).toBeNull();
    expect(sanitizeDemoDeviceId(null)).toBeNull();
    expect(sanitizeDemoDeviceId(42)).toBeNull();
    expect(sanitizeDemoDeviceId("")).toBeNull();
    expect(sanitizeDemoDeviceId("short")).toBeNull();
    expect(sanitizeDemoDeviceId("x".repeat(65))).toBeNull();
    expect(sanitizeDemoDeviceId("../../etc/passwd")).toBeNull();
    expect(sanitizeDemoDeviceId("has spaces in it ok")).toBeNull();
    expect(sanitizeDemoDeviceId("demo-guest:spoofed12")).toBeNull();
  });
});

describe("resolveDemoUserId", () => {
  it("namespaces a valid device id onto the demo-guest base", () => {
    expect(resolveDemoUserId({}, DEVICE_A)).toBe(`demo-guest:${DEVICE_A}`);
    expect(resolveDemoUserId({ DEMO_USER_ID: "custom" }, DEVICE_A)).toBe(
      `custom:${DEVICE_A}`,
    );
  });

  it("falls back to a fresh server-random device id when absent/invalid", () => {
    const a = resolveDemoUserId({}, undefined);
    const b = resolveDemoUserId({}, "../../etc/passwd");
    expect(a).toMatch(/^demo-guest:[0-9a-f-]{36}$/);
    expect(b).toMatch(/^demo-guest:[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });

  it("returns null for an invalid configured base id", () => {
    expect(resolveDemoUserId({ DEMO_USER_ID: "bad base!" }, DEVICE_A)).toBeNull();
  });
});

describe("issueDemoSession", () => {
  it("mints sub demo-guest:<deviceId> for a valid device id, without ro by default", async () => {
    const captured = {};
    const issued = await issueDemoSession(mockEnv(), mockDeps(captured), {
      deviceId: DEVICE_A,
    });
    expect(issued.ok).toBe(true);
    expect(issued.body.userId).toBe(`demo-guest:${DEVICE_A}`);
    expect(issued.body.readOnly).toBe(false);
    expect(captured.payload).toMatchObject({
      sub: `demo-guest:${DEVICE_A}`,
      tid: "proj-demo",
      roles: ["member"],
    });
    expect(captured.payload.ro).toBeUndefined();
  });

  it("two devices mint two different subs", async () => {
    const a = await issueDemoSession(mockEnv(), mockDeps(), { deviceId: DEVICE_A });
    const b = await issueDemoSession(mockEnv(), mockDeps(), { deviceId: DEVICE_B });
    expect(a.body.userId).not.toBe(b.body.userId);
  });

  it("absent device id falls back to a server-random guest identity", async () => {
    const captured = {};
    const issued = await issueDemoSession(mockEnv(), mockDeps(captured));
    expect(issued.ok).toBe(true);
    expect(issued.body.userId).toMatch(/^demo-guest:[0-9a-f-]{36}$/);
    expect(captured.payload.sub).toBe(issued.body.userId);
  });

  it("invalid device id falls back instead of being reflected into sub", async () => {
    const issued = await issueDemoSession(mockEnv(), mockDeps(), {
      deviceId: "../../../etc/passwd",
    });
    expect(issued.body.userId).toMatch(/^demo-guest:[0-9a-f-]{36}$/);
    expect(issued.body.userId).not.toContain("..");
  });

  it("DEMO_READ_ONLY=true adds the ro claim and surfaces readOnly in the body", async () => {
    const captured = {};
    const issued = await issueDemoSession(
      mockEnv({ DEMO_READ_ONLY: "true" }),
      mockDeps(captured),
      { deviceId: DEVICE_A },
    );
    expect(issued.body.readOnly).toBe(true);
    expect(captured.payload.ro).toBe(true);
    expect(captured.payload.sub).toBe(`demo-guest:${DEVICE_A}`);
  });
});
