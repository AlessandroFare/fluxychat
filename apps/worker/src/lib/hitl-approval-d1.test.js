/**
 * Trust OS-lite: the D1 HITL store stamps the tool-policy version in force
 * at creation into the approval-chain snapshot, so the decision export can
 * return it for new rows. Legacy snapshots without the stamp stay null.
 */
import { describe, expect, it } from "vitest";
import { createD1ApprovalStore } from "./hitl-approval-d1.js";
import { hitlDecisionToExportRow } from "./hitl-decision-export.js";

function makeEnv({ policyRow = null, policyThrows = false } = {}) {
  const state = { row: null, insertedSnapshot: null };
  return {
    state,
    DB: {
      prepare(sql) {
        const text = String(sql);
        return {
          bind(...args) {
            return {
              async first() {
                if (text.includes("project_agent_tool_policies")) {
                  if (policyThrows) throw new Error("no such table: project_agent_tool_policies");
                  return policyRow;
                }
                if (text.includes("FROM hitl_approval_requests")) return state.row;
                return null;
              },
              async run() {
                if (text.includes("INSERT INTO hitl_approval_requests")) {
                  const [id, projectId, roomId, toolCallId, toolName, toolInputJson, runId, agentId, userId, snapshotJson, approverId, now, expiresAt] = args;
                  state.insertedSnapshot = JSON.parse(snapshotJson);
                  state.row = {
                    id,
                    project_id: projectId,
                    room_id: roomId,
                    tool_call_id: toolCallId,
                    tool_name: toolName,
                    tool_input_json: toolInputJson,
                    run_id: runId,
                    agent_id: agentId,
                    requester_user_id: userId,
                    status: "pending",
                    approval_chain_snapshot_json: snapshotJson,
                    current_step_index: 0,
                    current_approver_id: approverId,
                    started_at: now,
                    expires_at: expiresAt,
                    created_at: now,
                    decided_at: null,
                    decided_by: null,
                    decision_note: null,
                  };
                }
                return { meta: { changes: 1 } };
              },
              async all() {
                return { results: [] };
              },
            };
          },
        };
      },
    },
  };
}

function createRequest(overrides = {}) {
  return {
    projectId: "p1",
    roomId: "r1",
    toolName: "refund_issue",
    toolInput: { amount: 42 },
    toolCallId: "tc-1",
    runId: "run-1",
    agentId: "bot-1",
    userId: "maker-1",
    approvalChainSnapshot: { steps: [] },
    ...overrides,
  };
}

describe("hitl-approval-d1 — policyVersion snapshot stamp", () => {
  it("stamps the enabled project tool policy version at creation and the export returns it", async () => {
    const env = makeEnv({
      policyRow: {
        policy_json: JSON.stringify({ version: 7, defaultEffect: "allow", rules: [] }),
        enabled: 1,
      },
    });
    const entry = await createD1ApprovalStore(env).create(createRequest());
    expect(entry.approvalChainSnapshot.policyVersion).toBe(7);
    expect(env.state.insertedSnapshot.policyVersion).toBe(7);
    expect(hitlDecisionToExportRow(env.state.row).policyVersion).toBe(7);
  });

  it("stamps the built-in default version 1 when no policy row is enabled", async () => {
    const env = makeEnv({ policyRow: null });
    const entry = await createD1ApprovalStore(env).create(createRequest());
    expect(entry.approvalChainSnapshot.policyVersion).toBe(1);
    expect(hitlDecisionToExportRow(env.state.row).policyVersion).toBe(1);
  });

  it("keeps an explicit snapshot policyVersion and does not overwrite it", async () => {
    const env = makeEnv({
      policyRow: {
        policy_json: JSON.stringify({ version: 7, defaultEffect: "allow", rules: [] }),
        enabled: 1,
      },
    });
    const entry = await createD1ApprovalStore(env).create(
      createRequest({ approvalChainSnapshot: { steps: [], policyVersion: 3 } }),
    );
    expect(entry.approvalChainSnapshot.policyVersion).toBe(3);
  });

  it("promotes a snapshot version field to policyVersion", async () => {
    const env = makeEnv({ policyRow: null });
    const entry = await createD1ApprovalStore(env).create(
      createRequest({ approvalChainSnapshot: { steps: [], version: 5 } }),
    );
    expect(entry.approvalChainSnapshot.policyVersion).toBe(5);
  });

  it("still creates the request when the policy lookup fails, leaving policyVersion unset", async () => {
    const env = makeEnv({ policyThrows: true });
    const entry = await createD1ApprovalStore(env).create(createRequest());
    expect(entry.status).toBe("pending");
    expect(env.state.insertedSnapshot.policyVersion).toBeUndefined();
    expect(hitlDecisionToExportRow(env.state.row).policyVersion).toBeNull();
  });

  it("legacy rows without a stamp still export policyVersion null", () => {
    const row = hitlDecisionToExportRow({
      id: "apr-legacy",
      project_id: "p1",
      room_id: "r1",
      tool_call_id: "tc-0",
      tool_name: "refund_issue",
      tool_input_json: "{}",
      run_id: null,
      agent_id: null,
      requester_user_id: "maker-1",
      status: "approved",
      approval_chain_snapshot_json: "{}",
      current_approver_id: null,
      started_at: null,
      expires_at: null,
      created_at: "2026-01-01T00:00:00.000Z",
      decided_at: "2026-01-01T00:01:00.000Z",
      decided_by: "checker-1",
      decision_note: null,
    });
    expect(row.policyVersion).toBeNull();
  });
});
