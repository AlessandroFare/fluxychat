import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory HITL store mirroring createD1ApprovalStore's mapped shape:
// create() derives currentApproverId from steps[0].approverId, and the
// pending listings return mapped rows (toolName/currentApproverId/snapshot).
const hitlState = vi.hoisted(() => ({ approvals: [], forceEmptyPending: false }));

vi.mock("./hitl-approval-d1.js", () => ({
  createD1ApprovalStore: () => ({
    getPendingForRoom: async () =>
      hitlState.forceEmptyPending
        ? []
        : hitlState.approvals.filter((row) => row.status === "pending"),
    getPendingForApprover: async (_projectId, approverId) =>
      hitlState.approvals.filter(
        (row) => row.status === "pending" && row.currentApproverId === approverId,
      ),
    create: async (request) => {
      const approverId = request.approvalChainSnapshot?.steps?.[0]?.approverId ?? null;
      // Mirror migration 0267's partial unique index: one pending approval
      // per (project, room, approver, tool). The check+push runs with no
      // await in between, so concurrent creates cannot both win.
      const clash = hitlState.approvals.some(
        (row) =>
          row.status === "pending" &&
          row.roomId === request.roomId &&
          row.currentApproverId === approverId &&
          row.toolName === request.toolName,
      );
      if (clash) throw new Error("UNIQUE constraint failed: idx_hitl_approval_pending_approver_tool");
      const entry = {
        id: crypto.randomUUID(),
        status: "pending",
        roomId: request.roomId,
        toolName: request.toolName,
        toolInput: request.toolInput,
        userId: request.userId ?? null,
        agentId: request.agentId ?? null,
        currentApproverId: approverId,
        approvalChainSnapshot: request.approvalChainSnapshot,
      };
      hitlState.approvals.push(entry);
      return entry;
    },
  }),
}));

import { ensureDemoSceneExtras } from "./demo-scene-extras.js";

const GUEST_A = "demo-guest:11111111-2222-3333-4444-555555555555";
const GUEST_B = "demo-guest:99999999-8888-7777-6666-555555555555";

function mockEnv() {
  return {
    DB: {
      prepare: vi.fn((sql) => {
        const stmt = {
          bind: vi.fn(() => stmt),
          // Colleagues already seeded: skip message inserts in these tests.
          first: vi.fn(async () => (sql.includes("COUNT") ? { c: 1 } : null)),
          run: vi.fn(async () => ({})),
          all: vi.fn(async () => ({ results: [] })),
        };
        return stmt;
      }),
    },
  };
}

function seedFor(guestUserId) {
  return ensureDemoSceneExtras(mockEnv(), {
    projectId: "p1",
    roomId: "public-demo",
    agentId: "fluxybot",
    guestUserId,
  });
}

beforeEach(() => {
  hitlState.approvals.length = 0;
  hitlState.forceEmptyPending = false;
});

describe("ensureDemoSceneExtras — per-guest refund approval", () => {
  it("creates one pending refund for a guest and does not duplicate on re-mint", async () => {
    await seedFor(GUEST_A);
    await seedFor(GUEST_A);
    const mine = hitlState.approvals.filter((row) => row.currentApproverId === GUEST_A);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ toolName: "refund_order", status: "pending" });
    expect(mine[0].approvalChainSnapshot.steps).toEqual([{ approverId: GUEST_A }]);
  });

  it("creates a distinct pending refund per device guest", async () => {
    await seedFor(GUEST_A);
    await seedFor(GUEST_B);
    expect(hitlState.approvals).toHaveLength(2);
    expect(hitlState.approvals.map((row) => row.currentApproverId).sort()).toEqual(
      [GUEST_A, GUEST_B].sort(),
    );
    expect(hitlState.approvals[0].id).not.toBe(hitlState.approvals[1].id);
    // Re-minting either device still adds nothing.
    await seedFor(GUEST_A);
    await seedFor(GUEST_B);
    expect(hitlState.approvals).toHaveLength(2);
  });

  it("concurrent mints for one device leave a single pending refund (unique-index race)", async () => {
    // Both mints read "no pending for this guest" before either creates —
    // the 0267 unique index rejects the loser's INSERT and the seed
    // swallows it, so minting succeeds with exactly one pending.
    hitlState.forceEmptyPending = true;
    const [a, b] = await Promise.all([seedFor(GUEST_A), seedFor(GUEST_A)]);
    hitlState.forceEmptyPending = false;
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    const pending = hitlState.approvals.filter(
      (row) => row.status === "pending" && row.currentApproverId === GUEST_A,
    );
    expect(pending).toHaveLength(1);
  });

  it("replenishes a guest's refund after theirs was decided", async () => {
    await seedFor(GUEST_A);
    hitlState.approvals[0].status = "approved";
    await seedFor(GUEST_A);
    const pending = hitlState.approvals.filter((row) => row.status === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0].currentApproverId).toBe(GUEST_A);
    expect(pending[0].id).not.toBe(hitlState.approvals[0].id);
  });
});

describe("ensureDemoSceneExtras", () => {
  it("inserts colleague messages when missing", async () => {
    const inserts = [];
    const env = {
      DB: {
        prepare: vi.fn((sql) => {
          const stmt = {
            bind: vi.fn(() => stmt),
            first: vi.fn(async () => (sql.includes("COUNT") ? { c: 0 } : null)),
            run: vi.fn(async () => {
              inserts.push(sql);
              return {};
            }),
            all: vi.fn(async () => ({ results: [] })),
          };
          return stmt;
        }),
      },
    };

    const result = await ensureDemoSceneExtras(env, {
      projectId: "p1",
      roomId: "public-demo",
      agentId: "fluxybot",
      guestUserId: "demo-guest",
    });
    expect(result.ok).toBe(true);
    expect(inserts.some((sql) => sql.includes("INSERT INTO messages"))).toBe(true);
  });
});
