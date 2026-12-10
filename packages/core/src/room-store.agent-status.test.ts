import { describe, expect, it } from "vitest";
import { reduceAgentStatuses, type FluxyAgentStatusMap } from "./room-store";

describe("reduceAgentStatuses", () => {
  it("running: typing starts a run, tool_call names the tool and keeps the start time", () => {
    let statuses: FluxyAgentStatusMap = {};
    statuses = reduceAgentStatuses(statuses, { kind: "run_started", agentId: "bot_1" }, 1000);
    expect(statuses.bot_1).toEqual({ status: "running", since: 1000 });

    statuses = reduceAgentStatuses(
      statuses,
      { kind: "tool_call", agentId: "bot_1", runId: "run_1", toolName: "search" },
      2000,
    );
    expect(statuses.bot_1).toEqual({
      status: "running",
      since: 1000,
      runId: "run_1",
      currentTool: "search",
    });

    // A repeated run_started for the same run is a no-op (same reference).
    const repeated = reduceAgentStatuses(
      statuses,
      { kind: "run_started", agentId: "bot_1", runId: "run_1" },
      3000,
    );
    expect(repeated).toBe(statuses);
  });

  it("waiting_approval: approval_requested pauses, decided resumes, same-tool tool_call keeps waiting", () => {
    let statuses: FluxyAgentStatusMap = {
      bot_1: { status: "running", since: 1000, runId: "run_1", currentTool: "search" },
    };
    statuses = reduceAgentStatuses(
      statuses,
      { kind: "approval_requested", agentId: "bot_1", runId: "run_1", toolName: "refund" },
      2000,
    );
    expect(statuses.bot_1).toEqual({
      status: "waiting_approval",
      since: 2000,
      runId: "run_1",
      currentTool: "refund",
    });

    // AG-UI interrupt order: tool_call for the pending tool must not flip back to running.
    const afterToolCall = reduceAgentStatuses(
      statuses,
      { kind: "tool_call", agentId: "bot_1", runId: "run_1", toolName: "refund" },
      2500,
    );
    expect(afterToolCall).toBe(statuses);

    statuses = reduceAgentStatuses(
      afterToolCall,
      { kind: "approval_decided", agentId: "bot_1", runId: "run_1" },
      3000,
    );
    expect(statuses.bot_1).toEqual({ status: "running", since: 3000, runId: "run_1" });
  });

  it("tool_finished clears only the matching current tool and stays running", () => {
    const statuses: FluxyAgentStatusMap = {
      bot_1: { status: "running", since: 1000, runId: "run_1", currentTool: "search" },
    };
    const next = reduceAgentStatuses(
      statuses,
      { kind: "tool_finished", agentId: "bot_1", runId: "run_1", toolName: "search" },
      2000,
    );
    expect(next.bot_1).toEqual({ status: "running", since: 1000, runId: "run_1" });
  });

  it("idle/error: run_finished cleans runId and tool; error survives typing_stopped", () => {
    const running: FluxyAgentStatusMap = {
      bot_1: { status: "waiting_approval", since: 1000, runId: "run_1", currentTool: "refund" },
    };
    const idle = reduceAgentStatuses(
      running,
      { kind: "run_finished", agentId: "bot_1", runId: "run_1", outcome: "completed" },
      2000,
    );
    expect(idle.bot_1).toEqual({ status: "idle", since: 2000 });

    const failed = reduceAgentStatuses(
      running,
      { kind: "run_finished", agentId: "bot_1", runId: "run_1", outcome: "failed" },
      2000,
    );
    expect(failed.bot_1).toEqual({ status: "error", since: 2000 });

    // The mention path announces agentTyping:false after the failed agentRun.
    const afterTypingStop = reduceAgentStatuses(
      failed,
      { kind: "typing_stopped", agentId: "bot_1" },
      3000,
    );
    expect(afterTypingStop).toBe(failed);

    // A fresh run overwrites the sticky error.
    const restarted = reduceAgentStatuses(
      failed,
      { kind: "run_started", agentId: "bot_1", runId: "run_2" },
      4000,
    );
    expect(restarted.bot_1).toEqual({ status: "running", since: 4000, runId: "run_2" });
  });

  it("interrupted runs wait for a human and keep their runId", () => {
    const statuses: FluxyAgentStatusMap = {
      bot_1: { status: "running", since: 1000, runId: "run_1", currentTool: "refund" },
    };
    const next = reduceAgentStatuses(
      statuses,
      { kind: "run_finished", agentId: "bot_1", runId: "run_1", outcome: "interrupted" },
      2000,
    );
    expect(next.bot_1).toEqual({
      status: "waiting_approval",
      since: 2000,
      runId: "run_1",
      currentTool: "refund",
    });
  });

  it("ignores stale events from a previous run instead of clobbering the current one", () => {
    const statuses: FluxyAgentStatusMap = {
      bot_1: { status: "running", since: 1000, runId: "run_2", currentTool: "search" },
    };
    expect(
      reduceAgentStatuses(
        statuses,
        { kind: "run_finished", agentId: "bot_1", runId: "run_1", outcome: "failed" },
        2000,
      ),
    ).toBe(statuses);
    expect(
      reduceAgentStatuses(
        statuses,
        { kind: "approval_requested", agentId: "bot_1", runId: "run_1", toolName: "refund" },
        2000,
      ),
    ).toBe(statuses);
    expect(
      reduceAgentStatuses(statuses, { kind: "run_started", agentId: " " }, 2000),
    ).toBe(statuses);
  });

  it("typing_stopped idles a running agent and clears run-scoped fields", () => {
    const statuses: FluxyAgentStatusMap = {
      bot_1: { status: "running", since: 1000, runId: "run_1", currentTool: "search" },
    };
    const next = reduceAgentStatuses(statuses, { kind: "typing_stopped", agentId: "bot_1" }, 2000);
    expect(next.bot_1).toEqual({ status: "idle", since: 2000 });
  });
});
