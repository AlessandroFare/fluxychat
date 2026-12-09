import type { FluxyChatClient } from "./index";
import type { AgUiStreamEvent } from "./ag-ui-adapter";

export interface AgUiRunSnapshot {
  id: string;
  agentId: string;
  roomId: string | null;
  status: string;
  latencyMs?: number | null;
  estimatedCost?: number | null;
  partialContent?: string | null;
  updatedAt?: string | null;
  createdAt?: string | number | null;
}

export interface AgUiEventsResult {
  roomId: string;
  run: AgUiRunSnapshot | null;
  events: AgUiStreamEvent[];
}

export interface AgUiJoinResult {
  roomId: string;
  eventsUrl: string;
  runEventsUrl: string;
}

/** One entry of RunAgentInput.resume (AG-UI interrupts). */
export interface AgUiResumeEntry {
  interruptId: string;
  status: "resolved" | "cancelled";
  payload?: unknown;
}

/** AG-UI RunAgentInput. tools are client tools; resume answers interrupts. */
export interface AgUiRunAgentInput {
  threadId: string;
  runId?: string;
  messages: Array<{
    id?: string;
    role: string;
    content: unknown;
    toolCallId?: string;
    [key: string]: unknown;
  }>;
  tools?: Array<Record<string, unknown>>;
  state?: Record<string, unknown> | null;
  context?: Array<Record<string, unknown>>;
  forwardedProps?: Record<string, unknown>;
  resume?: AgUiResumeEntry[];
  [key: string]: unknown;
}

export interface WorkerAgUiClient {
  joinRoom(roomId: string): Promise<AgUiJoinResult>;
  getRoomEvents(roomId: string): Promise<AgUiEventsResult>;
  getRunEvents(runId: string): Promise<AgUiEventsResult>;
  streamRunEvents(runId: string, options?: { signal?: AbortSignal }): AsyncGenerator<AgUiStreamEvent>;
  runAgent(
    input: AgUiRunAgentInput,
    options?: { signal?: AbortSignal },
  ): AsyncGenerator<AgUiStreamEvent>;
  resumeRun(
    input: AgUiRunAgentInput & { resume: AgUiResumeEntry[] },
    options?: { signal?: AbortSignal },
  ): AsyncGenerator<AgUiStreamEvent>;
}

async function headers(client: FluxyChatClient): Promise<HeadersInit> {
  await client.resolveToken?.();
  return (client as unknown as { authHeaders?: () => HeadersInit }).authHeaders?.() ?? {};
}

function base(client: FluxyChatClient): string {
  return (client as unknown as { baseUrl?: string }).baseUrl?.replace(/\/$/, "") ?? "";
}

/**
 * Parse an AG-UI SSE stream. Each frame is one JSON event; `[DONE]` is
 * tolerated (and terminates) for older OpenAI-style replay endpoints.
 */
export async function* parseAgUiSseStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<AgUiStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n\n");
      while (index !== -1) {
        const frame = buffer.slice(0, index).replace(/\r/g, "");
        buffer = buffer.slice(index + 2);
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data) {
          if (data === "[DONE]") return;
          yield JSON.parse(data) as AgUiStreamEvent;
        }
        index = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}

async function* postRunAgent(
  client: FluxyChatClient,
  input: AgUiRunAgentInput,
  options?: { signal?: AbortSignal },
): AsyncGenerator<AgUiStreamEvent> {
  const res = await fetch(`${base(client)}/ag-ui/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await headers(client)) },
    body: JSON.stringify(input),
    signal: options?.signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`runAgent failed: ${res.status}`);
  }
  yield* parseAgUiSseStream(res.body);
}

export function createWorkerAgUiClient(client: FluxyChatClient): WorkerAgUiClient {
  return {
    async joinRoom(roomId) {
      const res = await fetch(`${base(client)}/ag-ui/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await headers(client)) },
        body: JSON.stringify({ roomId }),
      });
      if (!res.ok) throw new Error(`joinRoom failed: ${res.status}`);
      const body = (await res.json()) as AgUiJoinResult & { ok: boolean };
      return {
        roomId: body.roomId,
        eventsUrl: body.eventsUrl,
        runEventsUrl: body.runEventsUrl,
      };
    },

    async getRoomEvents(roomId) {
      const url = new URL(`${base(client)}/ag-ui/events`);
      url.searchParams.set("roomId", roomId);
      const res = await fetch(url.toString(), { headers: await headers(client) });
      if (!res.ok) throw new Error(`getRoomEvents failed: ${res.status}`);
      return (await res.json()) as AgUiEventsResult;
    },

    async getRunEvents(runId) {
      const res = await fetch(
        `${base(client)}/ag-ui/runs/${encodeURIComponent(runId)}/events`,
        { headers: await headers(client) },
      );
      if (!res.ok) throw new Error(`getRunEvents failed: ${res.status}`);
      return (await res.json()) as AgUiEventsResult;
    },

    async *streamRunEvents(runId, options) {
      const res = await fetch(
        `${base(client)}/ag-ui/runs/${encodeURIComponent(runId)}/events?stream=1`,
        { headers: await headers(client), signal: options?.signal },
      );
      if (!res.ok || !res.body) {
        throw new Error(`streamRunEvents failed: ${res.status}`);
      }
      yield* parseAgUiSseStream(res.body);
    },

    async *runAgent(input, options) {
      yield* postRunAgent(client, input, options);
    },

    async *resumeRun(input, options) {
      if (!Array.isArray(input.resume) || input.resume.length === 0) {
        throw new Error("resumeRun requires at least one resume entry");
      }
      yield* postRunAgent(client, input, options);
    },
  };
}
