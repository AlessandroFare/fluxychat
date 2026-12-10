import { describe, expect, it } from "vitest";
import {
  evaluateEncryptionMode,
  getConfidentialMinEpoch,
  getRoomEncryptionMode,
  parseConfidentialMessageEnvelope,
  validateConfidentialMessageContent,
} from "./confidential-rooms.js";
import { executeAgentRun, invokeMentionedAgents } from "./agent-runtime.js";

describe("evaluateEncryptionMode", () => {
  it("prefers a valid encryption_mode and falls back to e2e_enabled", () => {
    expect(evaluateEncryptionMode({ encryption_mode: "confidential", e2e_enabled: 1 })).toBe(
      "confidential",
    );
    expect(evaluateEncryptionMode({ encryption_mode: "server-envelope" })).toBe("server-envelope");
    expect(evaluateEncryptionMode({ encryption_mode: "none", e2e_enabled: 1 })).toBe("none");
    expect(evaluateEncryptionMode({ e2e_enabled: 1 })).toBe("server-envelope");
    expect(evaluateEncryptionMode({ encryption_mode: "bogus", e2e_enabled: 0 })).toBe("none");
    expect(evaluateEncryptionMode(null)).toBe("none");
  });
});

function gateDb({ confidential, sqls }) {
  return {
    prepare(sql) {
      sqls.push(sql);
      return {
        bind() {
          return {
            first: async () => {
              if (sql.includes("encryption_mode")) {
                return confidential
                  ? { encryption_mode: "confidential", e2e_enabled: 0 }
                  : { encryption_mode: "none", e2e_enabled: 0 };
              }
              return null;
            },
            all: async () => ({ results: [] }),
            run: async () => ({ success: true, meta: { changes: 0, last_row_id: 1 } }),
          };
        },
      };
    },
  };
}

describe("getRoomEncryptionMode", () => {
  it("fails open to none when the column is missing (pre-0269)", async () => {
    const env = {
      DB: {
        prepare() {
          return {
            bind() {
              return {
                first: async () => {
                  throw new Error("no such column: encryption_mode");
                },
              };
            },
          };
        },
      },
    };
    await expect(getRoomEncryptionMode(env, "p1", "r1")).resolves.toEqual({
      found: true,
      mode: "none",
    });
  });

  it("reports not found for a room outside the project", async () => {
    const env = {
      DB: {
        prepare() {
          return { bind: () => ({ first: async () => null }) };
        },
      },
    };
    await expect(getRoomEncryptionMode(env, "p2", "r1")).resolves.toEqual({
      found: false,
      mode: "none",
    });
  });
});

describe("agent gates in confidential rooms", () => {
  it("executeAgentRun refuses before any LLM work with a typed error", async () => {
    const sqls = [];
    const env = { DB: gateDb({ confidential: true, sqls }) };
    const result = await executeAgentRun(env, {
      agentRow: { id: "bot-1", name: "Helper", handle: "@helper" },
      projectId: "p1",
      roomId: "room-secret",
      userMessage: "hi @helper",
      userId: "u1",
      traceId: "t",
    });
    expect(result.status).toBe("failed");
    expect(result.error).toBe("confidential_room");
    // No context/history reads happened past the mode lookup.
    expect(sqls.some((s) => s.includes("FROM messages"))).toBe(false);
    expect(sqls.some((s) => s.includes("FROM bots"))).toBe(false);
  });

  it("invokeMentionedAgents returns before bot lookup, budget holds and LLM calls", async () => {
    const sqls = [];
    const env = { DB: gateDb({ confidential: true, sqls }) };
    await invokeMentionedAgents(env, "p1", "room-secret", "u1", "hi @helper", ["@helper"], "t");
    expect(sqls.some((s) => s.includes("encryption_mode"))).toBe(true);
    expect(sqls.some((s) => s.includes("FROM bots"))).toBe(false);
    expect(sqls.some((s) => s.includes("FROM messages"))).toBe(false);
  });
});

function envelopeJson(overrides = {}) {
  return JSON.stringify({
    e2e: 2,
    v: 1,
    suite: "AES-256-GCM/HKDF-SHA256",
    roomId: "room-1",
    epoch: 2,
    deviceId: "device-1",
    clientMessageId: "msg-1",
    iv: "AAAAAAAAAAAAAAAA",
    c: "Y2lwaGVydGV4dA",
    sig: "c2lnbmF0dXJl",
    ...overrides,
  });
}

describe("confidential message envelope validation (shape only)", () => {
  it("accepts a well-formed v2 envelope at the latest epoch", () => {
    const verdict = validateConfidentialMessageContent(envelopeJson(), {
      roomId: "room-1",
      latestEpoch: 2,
      clientMessageId: "msg-1",
    });
    expect(verdict.ok).toBe(true);
    expect(verdict.envelope.epoch).toBe(2);
  });

  it("rejects plaintext and malformed envelopes", () => {
    const expected = { roomId: "room-1", latestEpoch: 2 };
    expect(validateConfidentialMessageContent("hello", expected)).toMatchObject({
      ok: false,
      error: "confidential_envelope_invalid",
    });
    expect(parseConfidentialMessageEnvelope(envelopeJson({ e2e: 1 })).ok).toBe(false);
    expect(parseConfidentialMessageEnvelope(envelopeJson({ suite: "other" })).ok).toBe(false);
    expect(parseConfidentialMessageEnvelope(envelopeJson({ iv: "short" })).ok).toBe(false);
    expect(parseConfidentialMessageEnvelope(envelopeJson({ c: "not base64url!" })).ok).toBe(false);
    expect(parseConfidentialMessageEnvelope(envelopeJson({ epoch: 0 })).ok).toBe(false);
  });

  it("rejects room mismatch and clientMessageId mismatch", () => {
    expect(
      validateConfidentialMessageContent(envelopeJson(), { roomId: "room-2", latestEpoch: 2 }),
    ).toMatchObject({ ok: false, error: "confidential_envelope_invalid" });
    expect(
      validateConfidentialMessageContent(envelopeJson(), {
        roomId: "room-1",
        latestEpoch: 2,
        clientMessageId: "msg-other",
      }),
    ).toMatchObject({ ok: false, error: "confidential_envelope_invalid" });
  });

  it("rejects a stale epoch below the latest published epoch", () => {
    expect(
      validateConfidentialMessageContent(envelopeJson({ epoch: 1 }), {
        roomId: "room-1",
        latestEpoch: 2,
      }),
    ).toMatchObject({ ok: false, error: "confidential_epoch_stale" });
  });

  it("rejects an epoch below minEpoch even when it equals the latest published epoch", () => {
    expect(
      validateConfidentialMessageContent(envelopeJson({ epoch: 2 }), {
        roomId: "room-1",
        latestEpoch: 2,
        minEpoch: 3,
      }),
    ).toMatchObject({ ok: false, error: "confidential_epoch_stale" });
  });

  it("accepts an envelope at minEpoch and ignores an absent or zero minEpoch", () => {
    expect(
      validateConfidentialMessageContent(envelopeJson({ epoch: 3 }), {
        roomId: "room-1",
        latestEpoch: 2,
        minEpoch: 3,
      }).ok,
    ).toBe(true);
    expect(
      validateConfidentialMessageContent(envelopeJson({ epoch: 2 }), {
        roomId: "room-1",
        latestEpoch: 2,
        minEpoch: 0,
      }).ok,
    ).toBe(true);
    expect(
      validateConfidentialMessageContent(envelopeJson({ epoch: 2 }), {
        roomId: "room-1",
        latestEpoch: 2,
      }).ok,
    ).toBe(true);
  });
});

describe("getConfidentialMinEpoch", () => {
  it("fails open to 0 when the column is missing (pre-0271)", async () => {
    const env = {
      DB: {
        prepare() {
          return {
            bind() {
              return {
                first: async () => {
                  throw new Error("no such column: confidential_min_epoch");
                },
              };
            },
          };
        },
      },
    };
    await expect(getConfidentialMinEpoch(env, "p1", "r1")).resolves.toBe(0);
  });

  it("returns the stored floor and 0 for unknown rooms", async () => {
    const env = {
      DB: {
        prepare() {
          return {
            bind(...args) {
              return {
                first: async () => (args[0] === "r1" ? { confidential_min_epoch: 3 } : null),
              };
            },
          };
        },
      },
    };
    await expect(getConfidentialMinEpoch(env, "p1", "r1")).resolves.toBe(3);
    await expect(getConfidentialMinEpoch(env, "p1", "gone")).resolves.toBe(0);
  });
});
