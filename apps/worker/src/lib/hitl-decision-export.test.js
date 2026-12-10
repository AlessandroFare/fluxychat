/**
 * Trust OS-lite HITL decision export: row mapping (outcome vocabulary,
 * maker/checker, policy version when present), summary truncation, CSV
 * escaping and the project-scoped query with its truncation flag.
 */
import { describe, expect, it } from "vitest";
import {
  normalizeHitlStatusFilter,
  summarizeToolInput,
  hitlDecisionToExportRow,
  hitlDecisionsToCsv,
  queryHitlDecisions,
} from "./hitl-decision-export.js";

function rawRow(overrides = {}) {
  return {
    id: "apr-1",
    project_id: "p1",
    room_id: "room-1",
    tool_call_id: "tc-1",
    tool_name: "refund_issue",
    tool_input_json: JSON.stringify({ amount: 42, note: "goodwill" }),
    run_id: "run-1",
    agent_id: "bot-1",
    requester_user_id: "maker-1",
    status: "denied",
    approval_chain_snapshot_json: JSON.stringify({
      makerChecker: true,
      policyVersion: 3,
      steps: [{ approverId: "checker-1" }, { approverId: "checker-2" }],
    }),
    current_step_index: 0,
    current_approver_id: "checker-1",
    started_at: "2026-12-01T10:00:00.000Z",
    expires_at: "2026-12-01T10:05:00.000Z",
    decided_at: "2026-12-01T10:02:00.000Z",
    decided_by: "checker-1",
    decision_note: "amount too high",
    created_at: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("hitl-decision-export — mapping", () => {
  it("maps denied to rejected and exposes maker, checker and policy version", () => {
    const row = hitlDecisionToExportRow(rawRow());
    expect(row.outcome).toBe("rejected");
    expect(row.status).toBe("denied");
    expect(row.requesterUserId).toBe("maker-1");
    expect(row.decidedBy).toBe("checker-1");
    expect(row.makerIsChecker).toBe(false);
    expect(row.makerChecker).toBe(true);
    expect(row.policyVersion).toBe(3);
    expect(row.chainSteps).toBe(2);
    expect(row.agentId).toBe("bot-1");
    expect(row.decidedAt).toBe("2026-12-01T10:02:00.000Z");
    expect(row.inputSummary).toContain('"amount":42');
  });

  it("flags maker == checker only when both ids are known", () => {
    const selfApproved = hitlDecisionToExportRow(rawRow({ decided_by: "maker-1" }));
    expect(selfApproved.makerIsChecker).toBe(true);

    const pending = hitlDecisionToExportRow(rawRow({ decided_by: null, status: "pending" }));
    expect(pending.makerIsChecker).toBeNull();
    expect(pending.outcome).toBe("pending");
  });

  it("policyVersion is null when neither snapshot nor input carries one", () => {
    const row = hitlDecisionToExportRow(rawRow({ approval_chain_snapshot_json: "{}" }));
    expect(row.policyVersion).toBeNull();
    expect(row.makerChecker).toBe(false);
  });

  it("truncates long tool inputs in the summary", () => {
    const summary = summarizeToolInput({ blob: "x".repeat(1000) });
    expect(summary.length).toBeLessThanOrEqual(503);
    expect(summary.endsWith("...")).toBe(true);
    expect(summarizeToolInput({ a: 1 })).toBe('{"a":1}');
  });

  it("normalizes the status filter vocabulary", () => {
    expect(normalizeHitlStatusFilter("rejected")).toBe("denied");
    expect(normalizeHitlStatusFilter("DENIED")).toBe("denied");
    expect(normalizeHitlStatusFilter("approved")).toBe("approved");
    expect(normalizeHitlStatusFilter("")).toBeNull();
    expect(normalizeHitlStatusFilter(null)).toBeNull();
  });
});

describe("hitl-decision-export — csv", () => {
  it("quotes cells with commas, quotes and newlines", () => {
    const csv = hitlDecisionsToCsv([
      hitlDecisionToExportRow(rawRow({ decision_note: 'said "no",\nthen left' })),
    ]);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toContain("id,projectId,roomId");
    expect(lines[0]).toContain("decidedAt");
    expect(csv).toContain('"said ""no"",');
    expect(csv.endsWith("\n")).toBe(true);
  });
});

describe("hitl-decision-export — query", () => {
  function fakeDb(rows) {
    const calls = [];
    return {
      calls,
      DB: {
        prepare(sql) {
          return {
            bind(...params) {
              calls.push({ sql, params });
              return { all: async () => ({ results: rows }) };
            },
          };
        },
      },
    };
  }

  it("scopes by project, filters status and date range, flags truncation", async () => {
    const { DB, calls } = fakeDb([rawRow(), rawRow({ id: "apr-2" }), rawRow({ id: "apr-3" })]);
    const { decisions, truncated } = await queryHitlDecisions(
      { DB },
      {
        projectId: "p1",
        startTime: "2026-12-01T00:00:00.000Z",
        endTime: "2026-12-31T00:00:00.000Z",
        status: "rejected",
        limit: 2,
      },
    );
    expect(decisions).toHaveLength(2);
    expect(truncated).toBe(true);
    expect(calls[0].sql).toContain("WHERE project_id = ?");
    expect(calls[0].sql).toContain("status = ?");
    expect(calls[0].sql).toContain("COALESCE(decided_at, created_at) >= ?");
    expect(calls[0].params).toEqual([
      "p1",
      "denied",
      "2026-12-01T00:00:00.000Z",
      "2026-12-31T00:00:00.000Z",
      3, // limit + 1 probe row
    ]);
  });

  it("caps the limit at 10000", async () => {
    const { DB, calls } = fakeDb([]);
    const { truncated } = await queryHitlDecisions({ DB }, { projectId: "p1", limit: 999999 });
    expect(truncated).toBe(false);
    expect(calls[0].params.at(-1)).toBe(10001);
  });
});
