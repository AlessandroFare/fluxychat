import { describe, expect, it } from "vitest";
import {
  MISSIONS,
  doneMissionCount,
  evidenceForEvent,
  isRelevantWireEvent,
  missionIdsForEvent,
  nextMissionId,
  parseMissionParam,
  parseMissionProgress,
  redactForInspector,
  reduceMissionProgress,
  serializeMissionProgress,
  shouldShowSceneApprovalCard,
  storageKeyForRoom,
  summarizeWireEvent,
  type MissionProgress,
} from "./missions";

const at = "2026-12-09T10:00:00.000Z";

describe("mission catalog", () => {
  it("has the six UX missions in order", () => {
    expect(MISSIONS.map((m) => m.id)).toEqual([
      "enter",
      "agent",
      "approve",
      "presence-doc",
      "replay",
      "code",
    ]);
  });
});

describe("missionIdsForEvent predicates", () => {
  it("message_sent completes enter only", () => {
    expect(missionIdsForEvent({ type: "message_sent" })).toEqual(["enter"]);
  });

  it("agent_prompt_sent completes enter + agent", () => {
    expect(missionIdsForEvent({ type: "agent_prompt_sent" })).toEqual(["enter", "agent"]);
  });

  it("both live and scene approvals complete approve", () => {
    expect(missionIdsForEvent({ type: "approval_decided", source: "live" })).toEqual(["approve"]);
    expect(missionIdsForEvent({ type: "approval_decided", source: "scene" })).toEqual(["approve"]);
  });

  it("presence-doc completes via presence, doc, or simulated companions", () => {
    expect(missionIdsForEvent({ type: "presence_other" })).toEqual(["presence-doc"]);
    expect(missionIdsForEvent({ type: "doc_edited" })).toEqual(["presence-doc"]);
    expect(missionIdsForEvent({ type: "companions_shown" })).toEqual(["presence-doc"]);
  });

  it("replay_restored and snippet_copied complete replay + code", () => {
    expect(missionIdsForEvent({ type: "replay_restored", replayed: 3, durationSec: 1.2 })).toEqual([
      "replay",
    ]);
    expect(missionIdsForEvent({ type: "snippet_copied" })).toEqual(["code"]);
  });
});

describe("reduceMissionProgress", () => {
  it("completes missions in any order and is idempotent", () => {
    let state: MissionProgress = {};
    state = reduceMissionProgress(state, { type: "snippet_copied" }, at);
    state = reduceMissionProgress(state, { type: "replay_restored", replayed: 2, durationSec: 0.9 }, at);
    const again = reduceMissionProgress(state, { type: "snippet_copied" }, "2026-12-10T00:00:00.000Z");
    expect(again).toBe(state);
    expect(doneMissionCount(state)).toBe(2);
    expect(nextMissionId(state)).toBe("enter");
  });

  it("keeps the first evidence (live beats a later scene event)", () => {
    let state = reduceMissionProgress({}, { type: "approval_decided", source: "live" }, at);
    state = reduceMissionProgress(state, { type: "approval_decided", source: "scene" }, at);
    expect(state.approve?.evidence).toBe("Live approval decision");
  });

  it("scene approval evidence is honestly labeled", () => {
    const state = reduceMissionProgress({}, { type: "approval_decided", source: "scene" }, at);
    expect(state.approve?.evidence).toContain("SCENE");
    expect(state.approve?.evidence).toContain("no call executed");
  });

  it("replay evidence uses the real restored count and duration", () => {
    expect(
      evidenceForEvent({ type: "replay_restored", replayed: 7, durationSec: 1.84 }),
    ).toBe("Reconnected — 7 messages restored in 1.8s");
  });

  it("returns null next mission when all six are done", () => {
    let state: MissionProgress = {};
    for (const ev of [
      { type: "agent_prompt_sent" },
      { type: "approval_decided", source: "scene" },
      { type: "companions_shown" },
      { type: "replay_restored", replayed: 1, durationSec: 1 },
      { type: "snippet_copied" },
    ] as const) {
      state = reduceMissionProgress(state, ev, at);
    }
    expect(doneMissionCount(state)).toBe(6);
    expect(nextMissionId(state)).toBeNull();
  });
});

describe("persistence + deep-link parsing", () => {
  it("namespaces the storage key per room", () => {
    expect(storageKeyForRoom("general")).toBe("fluxychat.demo.missions.v1:general");
    expect(storageKeyForRoom("  ")).toBe("fluxychat.demo.missions.v1:demo");
  });

  it("round-trips progress and drops unknown ids / junk rows", () => {
    const state = reduceMissionProgress({}, { type: "message_sent" }, at);
    const parsed = parseMissionProgress(
      serializeMissionProgress({
        ...state,
        bogus: { doneAt: at, evidence: "x" },
        agent: "junk",
      } as unknown as MissionProgress),
    );
    expect(parsed.enter?.evidence).toBe("Message sent to the room");
    expect(parsed.agent).toBeUndefined();
    expect((parsed as Record<string, unknown>).bogus).toBeUndefined();
  });

  it("tolerates null and invalid JSON", () => {
    expect(parseMissionProgress(null)).toEqual({});
    expect(parseMissionProgress("{not json")).toEqual({});
    expect(parseMissionProgress("[1,2]")).toEqual({});
  });

  it("parses ?mission= values strictly", () => {
    expect(parseMissionParam("approve")).toBe("approve");
    expect(parseMissionParam("presence-doc")).toBe("presence-doc");
    expect(parseMissionParam("nope")).toBeNull();
    expect(parseMissionParam("")).toBeNull();
    expect(parseMissionParam(null)).toBeNull();
  });
});

describe("wire-event summaries", () => {
  it("humanizes a tool_call as awaiting approval without echoing bodies", () => {
    const summary = summarizeWireEvent({
      type: "tool_call",
      toolName: "refund_order",
      content: "secret user text",
    });
    expect(summary.kind).toBe("tool");
    expect(summary.label).toContain("refund_order");
    expect(summary.label).toContain("waiting for approval");
    expect(summary.label).not.toContain("secret user text");
  });

  it("humanizes presence, replay, message, and unknown events", () => {
    expect(summarizeWireEvent({ type: "presence", connections: 4 }).label).toContain("4 connections");
    expect(summarizeWireEvent({ type: "reconnected" }).kind).toBe("replay");
    expect(summarizeWireEvent({ type: "message_created" }).kind).toBe("message");
    expect(summarizeWireEvent({ type: "something_else" }).label).toBe("something_else");
    expect(summarizeWireEvent(null).label).toBe("event");
  });

  it("flags only relevant events for the auto-open inspector", () => {
    expect(isRelevantWireEvent({ type: "tool_call" })).toBe(true);
    expect(isRelevantWireEvent({ type: "approval_requested" })).toBe(true);
    expect(isRelevantWireEvent({ type: "presence" })).toBe(true);
    expect(isRelevantWireEvent({ type: "message_created" })).toBe(false);
  });
});

describe("shouldShowSceneApprovalCard", () => {
  it("shows the fallback only after the grace period, with no live pending or decision", () => {
    expect(
      shouldShowSceneApprovalCard({ fallbackElapsed: true, liveApprovalPending: false, decided: false }),
    ).toBe(true);
    expect(
      shouldShowSceneApprovalCard({ fallbackElapsed: false, liveApprovalPending: false, decided: false }),
    ).toBe(false);
  });

  it("a real pending approval always suppresses the scene card, even after the timeout", () => {
    expect(
      shouldShowSceneApprovalCard({ fallbackElapsed: true, liveApprovalPending: true, decided: false }),
    ).toBe(false);
    expect(
      shouldShowSceneApprovalCard({ fallbackElapsed: false, liveApprovalPending: true, decided: false }),
    ).toBe(false);
  });

  it("any decision suppresses the scene card", () => {
    expect(
      shouldShowSceneApprovalCard({ fallbackElapsed: true, liveApprovalPending: false, decided: true }),
    ).toBe(false);
  });
});

describe("redactForInspector", () => {
  it("drops tokens/headers/secrets at any depth and truncates long strings", () => {
    const out = redactForInspector({
      type: "message",
      token: "abc",
      nested: { Authorization: "Bearer x", api_key: "k", keep: "v".repeat(200) },
    }) as { nested: Record<string, unknown> };
    expect(out).not.toHaveProperty("token");
    expect(out.nested).not.toHaveProperty("Authorization");
    expect(out.nested).not.toHaveProperty("api_key");
    expect(String(out.nested.keep).length).toBeLessThan(200);
    expect(out.nested.keep).toContain("…");
  });
});
