import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createWorkerAgUiClient,
  parseAgUiSseStream,
} from "./worker-ag-ui-client";
import type { FluxyChatClient } from "./index";

const client = {
  baseUrl: "https://api.test/",
  authHeaders: () => ({ Authorization: "Bearer token" }),
  resolveToken: async () => "token",
} as unknown as FluxyChatClient;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("worker AG-UI client", () => {
  it("parses SSE replay frames and stops at [DONE]", async () => {
    const payload =
      'data: {"type":"RUN_STARTED","runId":"r1"}\n\n' +
      'data: {"type":"TEXT_MESSAGE_CONTENT","delta":"hi"}\n\n' +
      "data: [DONE]\n\n";
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(payload));
        controller.close();
      },
    });
    const events = [];
    for await (const event of parseAgUiSseStream(body)) events.push(event);
    expect(events.map((event) => event.type)).toEqual([
      "RUN_STARTED",
      "TEXT_MESSAGE_CONTENT",
    ]);
  });

  it("fetches a run snapshot from the run-addressed endpoint", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        ok: true,
        roomId: "room-1",
        run: { id: "run-1", agentId: "agent-1", roomId: "room-1", status: "completed" },
        events: [{ type: "RUN_STARTED", runId: "run-1" }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = createWorkerAgUiClient(client);
    const result = await api.getRunEvents("run-1");
    expect(result.run?.id).toBe("run-1");
    expect(result.events).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.test/ag-ui/runs/run-1/events",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
  });

  it("streams run events as an async iterable", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"RUN_STARTED","runId":"run-1"}\n\ndata: [DONE]\n\n',
              ),
            );
            controller.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = createWorkerAgUiClient(client);
    const events = [];
    for await (const event of api.streamRunEvents("run-1")) events.push(event);
    expect(events).toEqual([{ type: "RUN_STARTED", runId: "run-1" }]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.test/ag-ui/runs/run-1/events?stream=1",
      expect.objectContaining({ signal: undefined }),
    );
  });

  it("posts a RunAgentInput to /ag-ui/run and streams the events", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"RUN_STARTED","threadId":"room-1","runId":"run-9"}\n\n' +
                  'data: {"type":"RUN_FINISHED","threadId":"room-1","runId":"run-9"}\n\n',
              ),
            );
            controller.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = createWorkerAgUiClient(client);
    const input = {
      threadId: "room-1",
      runId: "run-9",
      messages: [{ role: "user", content: "hi" }],
      state: { turn: "grace" },
      context: [{ description: "open file", value: "src/index.ts" }],
      forwardedProps: { agentId: "agent-1", writeState: true },
    };
    const events = [];
    for await (const event of api.runAgent(input)) events.push(event);
    expect(events.map((event) => event.type)).toEqual(["RUN_STARTED", "RUN_FINISHED"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.test/ag-ui/run",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer token" },
        body: JSON.stringify(input),
      }),
    );
  });

  it("resumes an interrupt through the same run endpoint", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"TOOL_CALL_RESULT","toolCallId":"c1","content":"ok"}\n\n' +
                  'data: {"type":"RUN_FINISHED","threadId":"room-1","runId":"run-10"}\n\n',
              ),
            );
            controller.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = createWorkerAgUiClient(client);
    const input = {
      threadId: "room-1",
      runId: "run-10",
      messages: [
        { role: "user", content: "hi" },
        { role: "tool", toolCallId: "c1", content: "ok" },
      ],
      resume: [{ interruptId: "i1", status: "resolved" as const, payload: { ok: true } }],
      forwardedProps: { agentId: "agent-1" },
    };
    const events = [];
    for await (const event of api.resumeRun(input)) events.push(event);
    expect(events.map((event) => event.type)).toEqual(["TOOL_CALL_RESULT", "RUN_FINISHED"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.test/ag-ui/run",
      expect.objectContaining({ body: JSON.stringify(input) }),
    );
  });

  it("refuses resumeRun without resume entries", async () => {
    const api = createWorkerAgUiClient(client);
    const iterate = async () => {
      for await (const _ of api.resumeRun({
        threadId: "room-1",
        messages: [],
        resume: [],
      })) {
        /* unreachable */
      }
    };
    await expect(iterate()).rejects.toThrow(/resume entry/);
  });
});
