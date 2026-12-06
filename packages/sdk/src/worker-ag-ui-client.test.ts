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
});
