// Pure demo mission catalog: events -> completed missions, persistence helpers,
// and human-readable wire-event summaries. No React, no sockets, no storage I/O
// (callers own localStorage reads/writes) so every rule here is unit-testable.

export type MissionId = "enter" | "agent" | "approve" | "presence-doc" | "replay" | "code";

export interface MissionDef {
  id: MissionId;
  title: string;
  hint: string;
}

export const MISSIONS: readonly MissionDef[] = [
  {
    id: "enter",
    title: "Say hello to the room",
    hint: "Send any message in the composer. This is a live guest room — your message really lands in the timeline.",
  },
  {
    id: "agent",
    title: "Get the agent to respond",
    hint: "Ask the agent something, e.g. “Summarize this room in three bullets”. The prompt is real even if the agent is unavailable.",
  },
  {
    id: "approve",
    title: "Approve or reject the agent's first action",
    hint: "Try “Refund order #1042 for 240 EUR”. A live HITL request uses the real panel; if none arrives, a labeled SCENE card appears and nothing is executed.",
  },
  {
    id: "presence-doc",
    title: "See another presence or edit the shared doc",
    hint: "Open the room on a second device, switch on the simulated companions (SCENE, local only, never sent over the socket), or type in the shared doc.",
  },
  {
    id: "replay",
    title: "Fall over and get back up",
    hint: "Use “Disconnect, then replay”. The socket really detaches and re-attaches, and history is restored into the timeline.",
  },
  {
    id: "code",
    title: "Look under the hood and copy the code",
    hint: "Open the Events tab to watch wire activity in plain words, then copy the useChat snippet.",
  },
] as const;

export type DemoMissionEvent =
  | { type: "message_sent" }
  | { type: "agent_prompt_sent" }
  | { type: "approval_decided"; source: "live" | "scene" }
  | { type: "presence_other" }
  | { type: "doc_edited" }
  | { type: "companions_shown" }
  | { type: "replay_restored"; replayed: number; durationSec: number }
  | { type: "snippet_copied" };

export interface MissionCompletion {
  doneAt: string;
  evidence: string;
}

export type MissionProgress = Partial<Record<MissionId, MissionCompletion>>;

/** Which missions an event completes. Both live and scene approvals count for
 * `approve`; presence-doc completes via any of its three honest paths. */
export function missionIdsForEvent(event: DemoMissionEvent): MissionId[] {
  switch (event.type) {
    case "message_sent":
      return ["enter"];
    case "agent_prompt_sent":
      return ["enter", "agent"];
    case "approval_decided":
      return ["approve"];
    case "presence_other":
    case "doc_edited":
    case "companions_shown":
      return ["presence-doc"];
    case "replay_restored":
      return ["replay"];
    case "snippet_copied":
      return ["code"];
    default:
      return [];
  }
}

export function evidenceForEvent(event: DemoMissionEvent): string {
  switch (event.type) {
    case "message_sent":
      return "Message sent to the room";
    case "agent_prompt_sent":
      return "Prompt sent to the agent";
    case "approval_decided":
      return event.source === "live"
        ? "Live approval decision"
        : "SCENE approval — no call executed";
    case "presence_other":
      return "Another member present (live)";
    case "doc_edited":
      return "Typed in the shared doc (live)";
    case "companions_shown":
      return "Simulated companions shown (SCENE, local only)";
    case "replay_restored":
      return `Reconnected — ${event.replayed} messages restored in ${event.durationSec.toFixed(1)}s`;
    case "snippet_copied":
      return "Snippet copied";
    default:
      return "";
  }
}

/** Idempotent: the first completion of a mission wins, later events are no-ops. */
export function reduceMissionProgress(
  state: MissionProgress,
  event: DemoMissionEvent,
  doneAt: string = new Date().toISOString(),
): MissionProgress {
  const ids = missionIdsForEvent(event);
  if (ids.length === 0) return state;
  let next: MissionProgress | null = null;
  for (const id of ids) {
    if (state[id]) continue;
    next ??= { ...state };
    next[id] = { doneAt, evidence: evidenceForEvent(event) };
  }
  return next ?? state;
}

export interface SceneApprovalVisibilityInput {
  fallbackElapsed: boolean;
  liveApprovalPending: boolean;
  decided: boolean;
}

/** The labeled SCENE approval card is only a fallback: it shows once the grace
 * period elapsed with no live approval, and never while a real pending
 * approval exists or after any decision (live or scene). */
export function shouldShowSceneApprovalCard(input: SceneApprovalVisibilityInput): boolean {
  return input.fallbackElapsed && !input.liveApprovalPending && !input.decided;
}

export function nextMissionId(progress: MissionProgress): MissionId | null {
  for (const mission of MISSIONS) {
    if (!progress[mission.id]) return mission.id;
  }
  return null;
}

export function doneMissionCount(progress: MissionProgress): number {
  return MISSIONS.filter((m) => progress[m.id]).length;
}

const MISSION_IDS = new Set<string>(MISSIONS.map((m) => m.id));

export function storageKeyForRoom(roomId: string): string {
  return `fluxychat.demo.missions.v1:${roomId.trim() || "demo"}`;
}

/** Parse persisted progress defensively: unknown ids / malformed rows are dropped. */
export function parseMissionProgress(raw: string | null | undefined): MissionProgress {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: MissionProgress = {};
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!MISSION_IDS.has(id)) continue;
    const row = value as { doneAt?: unknown; evidence?: unknown } | null;
    if (!row || typeof row !== "object") continue;
    out[id as MissionId] = {
      doneAt: typeof row.doneAt === "string" ? row.doneAt : new Date(0).toISOString(),
      evidence: typeof row.evidence === "string" ? row.evidence : "",
    };
  }
  return out;
}

export function serializeMissionProgress(progress: MissionProgress): string {
  return JSON.stringify(progress);
}

/** Deep-link `?mission=<id>`; unknown values are ignored, never thrown. */
export function parseMissionParam(value: string | null | undefined): MissionId | null {
  if (!value) return null;
  return MISSION_IDS.has(value) ? (value as MissionId) : null;
}

// --- Wire-event inspector helpers (pure) -------------------------------------

export type WireEventKind = "message" | "tool" | "presence" | "replay" | "approval" | "typing" | "other";

export interface WireSummary {
  kind: WireEventKind;
  label: string;
  detail: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(record: Record<string, unknown> | null, key: string): string | null {
  const v = record?.[key];
  return typeof v === "string" && v.trim() ? v : null;
}

function numberField(record: Record<string, unknown> | null, key: string): number | null {
  const v = record?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Human-readable one-liner for a raw wire event. Never echoes message bodies,
 * tokens, or headers — only type + a few safe scalar fields. */
export function summarizeWireEvent(event: unknown): WireSummary {
  const rec = asRecord(event);
  const type = stringField(rec, "type") ?? "event";
  const lower = type.toLowerCase();
  const inner =
    asRecord(rec?.message) ?? asRecord(rec?.payload) ?? asRecord(rec?.data) ?? rec;
  const toolName =
    stringField(rec, "toolName") ??
    stringField(inner, "toolName") ??
    stringField(rec, "tool") ??
    stringField(inner, "name");
  const connections =
    numberField(rec, "connections") ??
    numberField(asRecord(rec?.occupancy), "connections");

  if (lower.includes("approval") || lower.includes("approve")) {
    return {
      kind: "approval",
      label: toolName ? `Approval: ${toolName}` : "Approval event",
      detail: type,
    };
  }
  if (lower.includes("tool")) {
    return {
      kind: "tool",
      label: `Tool call${toolName ? ` ${toolName}` : ""} — waiting for approval`,
      detail: type,
    };
  }
  if (lower.includes("presence") || lower.includes("occupancy")) {
    return {
      kind: "presence",
      label: connections != null ? `Presence update · ${connections} connections` : "Presence update",
      detail: type,
    };
  }
  if (
    lower.includes("replay") ||
    lower.includes("reconnect") ||
    lower.includes("history") ||
    lower === "connected"
  ) {
    return { kind: "replay", label: "Connection restored / replay", detail: type };
  }
  if (lower.includes("typing")) {
    return { kind: "typing", label: "Typing activity", detail: type };
  }
  if (lower.includes("message")) {
    return { kind: "message", label: "New message in the room", detail: type };
  }
  return { kind: "other", label: type, detail: type };
}

export function isRelevantWireEvent(event: unknown): boolean {
  const kind = summarizeWireEvent(event).kind;
  return kind === "tool" || kind === "approval" || kind === "presence" || kind === "replay";
}

const SENSITIVE_KEY = /token|authorization|secret|password|jwt|api[-_]?key/i;
const MAX_STRING = 120;
const MAX_DEPTH = 3;
const MAX_ITEMS = 8;

/** Deep-copy a payload for display: sensitive keys dropped, strings truncated. */
export function redactForInspector(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[truncated]";
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ITEMS).map((v) => redactForInspector(v, depth + 1));
  }
  const rec = asRecord(value);
  if (!rec) return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(rec)) {
    if (SENSITIVE_KEY.test(key)) continue;
    out[key] = redactForInspector(v, depth + 1);
  }
  return out;
}
