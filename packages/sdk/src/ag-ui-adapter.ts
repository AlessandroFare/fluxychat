import {
  createTextPart,
  createToolCallPart,
  createToolResultPart,
  type TextUIPart,
  type ToolCallUIPart,
  type ToolResultUIPart,
  type UIPart,
} from "./generative-ui";

/** AG-UI / agent stream events (subset + passthrough for unknown types). */
export interface AgUiStreamEvent {
  type: string;
  [key: string]: unknown;
}

/** One RFC 6902 op as emitted by STATE_DELTA / ACTIVITY_DELTA. */
export interface AgUiJsonPatchOp {
  op: string;
  path: string;
  value?: unknown;
}

export interface AgUiActivity {
  activityType: string;
  content: unknown;
}

export interface AgUiRunState {
  runId: string;
  parts: UIPart[];
  /** Last state document from the server (run state, room state, extensions). */
  state: Record<string, unknown> | null;
  /** Last MESSAGES_SNAPSHOT (room history as AG-UI messages). */
  messages: unknown[];
  /** ACTIVITY_SNAPSHOT/DELTA documents keyed by messageId (e.g. the agent plan). */
  activities: Record<string, AgUiActivity>;
  /** CUSTOM events, e.g. `a2ui` generative-UI surfaces. */
  customEvents: AgUiStreamEvent[];
  /** Interrupts carried by RUN_FINISHED (AG-UI interrupt outcome). */
  interrupts: AgUiStreamEvent[];
  /** Raw events not mapped to UIPart (preserved for replay / forward compatibility). */
  unknownEvents: AgUiStreamEvent[];
}

export interface AgUiAdapterOptions {
  onUnknownEvent?: (event: AgUiStreamEvent) => void;
}

export interface AgUiAdapter {
  createRun(runId: string): AgUiRunState;
  applyEvent(state: AgUiRunState, event: AgUiStreamEvent): AgUiRunState;
  partsToEvents(parts: UIPart[]): AgUiStreamEvent[];
}

function parseJsonPointer(path: unknown): string[] | null {
  if (typeof path !== "string") return null;
  if (path === "") return [];
  if (!path.startsWith("/")) return null;
  return path
    .slice(1)
    .split("/")
    .map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/**
 * Lenient RFC 6902 applier for STATE_DELTA / ACTIVITY_DELTA: add, replace and
 * remove are honored, missing intermediate objects are created for add and
 * replace, and malformed ops are skipped instead of throwing on a bad server
 * frame. Never mutates the input.
 */
export function applyAgUiStateDelta<T>(target: T, ops: AgUiJsonPatchOp[]): T {
  if (!Array.isArray(ops) || ops.length === 0) return target;
  let doc: unknown;
  try {
    doc = JSON.parse(JSON.stringify(target ?? {}));
  } catch {
    return target;
  }
  for (const op of ops) {
    if (!op || typeof op !== "object") continue;
    const tokens = parseJsonPointer(op.path);
    if (!tokens || tokens.length === 0) continue;
    let parent = doc as Record<string, unknown>;
    let ok = true;
    for (const token of tokens.slice(0, -1)) {
      const current = parent[token];
      if (current == null || typeof current !== "object") {
        if (op.op === "add" || op.op === "replace") {
          parent[token] = {};
        } else {
          ok = false;
          break;
        }
      }
      parent = parent[token] as Record<string, unknown>;
    }
    if (!ok) continue;
    const last = tokens[tokens.length - 1];
    if (Array.isArray(parent)) {
      const index = last === "-" ? parent.length : Number(last);
      if (!Number.isInteger(index) || index < 0) continue;
      if (op.op === "remove") parent.splice(index, 1);
      else if (op.op === "add") parent.splice(index, 0, op.value);
      else if (op.op === "replace") parent[index] = op.value;
    } else if (last === "-") {
      // "-" only addresses the end of an array; never create a literal key.
      continue;
    } else if (op.op === "remove") {
      delete (parent as Record<string, unknown>)[last];
    } else if (op.op === "add" || op.op === "replace") {
      (parent as Record<string, unknown>)[last] = op.value;
    }
  }
  return doc as T;
}

export function createAgUiAdapter(options: AgUiAdapterOptions = {}): AgUiAdapter {
  return {
    createRun(runId) {
      return {
        runId,
        parts: [],
        state: null,
        messages: [],
        activities: {},
        customEvents: [],
        interrupts: [],
        unknownEvents: [],
      };
    },

    applyEvent(state, event) {
      const next: AgUiRunState = {
        runId: state.runId,
        parts: [...state.parts],
        state: state.state,
        messages: [...state.messages],
        activities: { ...state.activities },
        customEvents: [...state.customEvents],
        interrupts: [...state.interrupts],
        unknownEvents: [...state.unknownEvents],
      };

      switch (event.type) {
        case "text_delta":
        case "TEXT_MESSAGE_CONTENT": {
          const delta = String(event.delta ?? event.content ?? "");
          if (!delta) return next;
          const last = next.parts[next.parts.length - 1];
          if (last && last.type === "text") {
            next.parts[next.parts.length - 1] = createTextPart(last.text + delta);
          } else {
            next.parts.push(createTextPart(delta));
          }
          return next;
        }

        case "tool_call":
        case "TOOL_CALL_START": {
          const toolName = String(event.toolName ?? event.toolCallName ?? event.name ?? "tool");
          const toolCallId = String(event.toolCallId ?? event.id ?? crypto.randomUUID());
          const args =
            typeof event.args === "object" && event.args !== null
              ? (event.args as Record<string, unknown>)
              : {};
          next.parts.push(createToolCallPart(toolName, toolCallId, args));
          return next;
        }

        case "tool_result":
        case "TOOL_CALL_RESULT": {
          const toolName = String(event.toolName ?? event.name ?? "tool");
          const toolCallId = String(event.toolCallId ?? event.id ?? "");
          const failed = event.ok === false || event.error != null;
          next.parts.push(
            createToolResultPart(
              toolName,
              toolCallId,
              failed ? "output-error" : "output-available",
              event.output ?? event.result ?? event.content,
              failed ? String(event.error ?? "tool_failed") : undefined,
            ),
          );
          return next;
        }

        case "TOOL_CALL_ARGS": {
          const toolCallId = String(event.toolCallId ?? "");
          const delta = typeof event.delta === "string" ? event.delta : "";
          let index = -1;
          for (let i = next.parts.length - 1; i >= 0; i--) {
            const part = next.parts[i];
            if (part.type === "text") continue;
            if (part.state === "call-available" && part.toolCallId === toolCallId) {
              index = i;
              break;
            }
          }
          if (index === -1 || !delta) {
            next.unknownEvents.push(event);
            options.onUnknownEvent?.(event);
            return next;
          }
          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(delta) as Record<string, unknown>;
          } catch {
            next.unknownEvents.push(event);
            options.onUnknownEvent?.(event);
            return next;
          }
          const call = next.parts[index] as ToolCallUIPart;
          next.parts[index] = createToolCallPart(call.toolName, call.toolCallId, {
            ...call.args,
            ...parsed,
          });
          return next;
        }

        case "TOOL_CALL_END":
          return next;

        case "STATE_SNAPSHOT":
          next.state =
            event.snapshot && typeof event.snapshot === "object"
              ? (event.snapshot as Record<string, unknown>)
              : null;
          return next;

        case "STATE_DELTA":
          next.state = applyAgUiStateDelta(
            next.state ?? {},
            Array.isArray(event.delta) ? (event.delta as AgUiJsonPatchOp[]) : [],
          );
          return next;

        case "MESSAGES_SNAPSHOT":
          next.messages = Array.isArray(event.messages) ? event.messages : [];
          return next;

        case "ACTIVITY_SNAPSHOT": {
          const messageId = String(event.messageId ?? "");
          if (!messageId) return next;
          next.activities[messageId] = {
            activityType: String(event.activityType ?? "activity"),
            content: event.content ?? null,
          };
          return next;
        }

        case "ACTIVITY_DELTA": {
          const messageId = String(event.messageId ?? "");
          const current = next.activities[messageId];
          // A delta without its snapshot is dropped: there is nothing to patch.
          if (!current) return next;
          next.activities[messageId] = {
            ...current,
            content: applyAgUiStateDelta(
              current.content ?? {},
              Array.isArray(event.patch) ? (event.patch as AgUiJsonPatchOp[]) : [],
            ),
          };
          return next;
        }

        case "CUSTOM":
          next.customEvents.push(event);
          return next;

        case "RUN_ERROR": {
          const message = String(event.message ?? "run_error");
          next.state = applyAgUiStateDelta(next.state ?? {}, [
            { op: "add", path: "/run/status", value: "error" },
            { op: "add", path: "/run/error", value: message },
          ]);
          return next;
        }

        case "run_finished":
        case "RUN_FINISHED": {
          const outcome = event.outcome as { interrupts?: unknown } | undefined;
          const interrupts = Array.isArray(outcome?.interrupts)
            ? (outcome.interrupts as AgUiStreamEvent[])
            : Array.isArray(event.interrupts)
              ? (event.interrupts as AgUiStreamEvent[])
              : Array.isArray((event.result as { interrupts?: unknown })?.interrupts)
                ? ((event.result as { interrupts: AgUiStreamEvent[] }).interrupts)
                : [];
          if (interrupts.length > 0) next.interrupts = interrupts;
          return next;
        }

        default:
          next.unknownEvents.push(event);
          options.onUnknownEvent?.(event);
          return next;
      }
    },

    partsToEvents(parts) {
      const events: AgUiStreamEvent[] = [];
      for (const part of parts) {
        if (part.type === "text") {
          events.push({ type: "text_delta", delta: part.text });
          continue;
        }
        if (part.state === "call-available") {
          const call = part as ToolCallUIPart;
          events.push({
            type: "tool_call",
            toolName: call.toolName,
            toolCallId: call.toolCallId,
            args: call.args,
          });
          continue;
        }
        const result = part as ToolResultUIPart;
        events.push({
          type: "tool_result",
          toolName: result.toolName,
          toolCallId: result.toolCallId,
          ok: result.state !== "output-error",
          output: result.output,
          error: result.errorText,
        });
      }
      return events;
    },
  };
}

export function mergeAgUiTextParts(parts: UIPart[]): UIPart[] {
  const merged: UIPart[] = [];
  for (const part of parts) {
    if (part.type === "text" && merged.length > 0 && merged[merged.length - 1].type === "text") {
      const prev = merged[merged.length - 1] as TextUIPart;
      merged[merged.length - 1] = createTextPart(prev.text + part.text);
    } else {
      merged.push(part);
    }
  }
  return merged;
}
