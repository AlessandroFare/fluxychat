import { describe, expect, it, vi } from "vitest";
import { FluxyAgentRunner } from "./fluxy-runner";

type AnyEvent = { type: string; [key: string]: unknown };

function collect(obs: { subscribe: (o: object) => unknown }): Promise<AnyEvent[]> {
  return new Promise((resolve, reject) => {
    const events: AnyEvent[] = [];
    obs.subscribe({
      next: (e: AnyEvent) => events.push(e),
      error: reject,
      complete: () => resolve(events),
    });
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const TERMINAL_EVENTS: AnyEvent[] = [
  { type: "RUN_STARTED", threadId: "room-1", runId: "run_1", protocolVersion: "1.0" },
  { type: "STATE_SNAPSHOT", snapshot: { run: { status: "completed" } } },
  { type: "TEXT_MESSAGE_START", messageId: "run_1:text", role: "assistant" },
  { type: "TEXT_MESSAGE_CONTENT", messageId: "run_1:text", delta: "Hello" },
  { type: "TEXT_MESSAGE_END", messageId: "run_1:text" },
  { type: "RUN_FINISHED", threadId: "room-1", runId: "run_1" },
];

function makeRunner(fetchFn: typeof fetch) {
  return new FluxyAgentRunner({
    workerBaseUrl: "http://worker.test",
    jwtForRoom: async () => "test-jwt",
    fetchFn,
  });
}

describe("FluxyAgentRunner.connect (Phase 1)", () => {
  it("connect_thread_mai_visto_nessuna_run_completa_vuota", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ ok: true, roomId: "room-1", run: null, events: [] }));
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    const events = await collect(runner.connect({ threadId: "room-1" }));
    expect(events).toEqual([]);
  });

  it("connect_thread_mai_visto_worker_404_copre_come_vuoto", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: "not_found" }, 404));
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    const events = await collect(runner.connect({ threadId: "room-1" }));
    expect(events).toEqual([]);
  });

  it("connect_run_terminale_worker_emette_eventi_e_completa", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ ok: true, roomId: "room-1", run: { id: "run_1", status: "completed" }, events: TERMINAL_EVENTS }),
    );
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    const events = await collect(runner.connect({ threadId: "room-1" }));
    const types = events.map((e) => e.type);
    expect(types[0]).toBe("RUN_STARTED");
    expect(types.at(-1)).toBe("RUN_FINISHED");
    const text = events
      .filter((e) => e.type === "TEXT_MESSAGE_CONTENT")
      .map((e) => String(e.delta || ""))
      .join("");
    expect(text).toBe("Hello");
  });

  it("connect_run_running_delega_stream1_senza_doppio_run_started", async () => {
    const sse = [
      { type: "RUN_STARTED", threadId: "room-1", runId: "run_9", protocolVersion: "1.0" },
      { type: "TEXT_MESSAGE_START", messageId: "msg:9", role: "assistant" },
      { type: "TEXT_MESSAGE_CONTENT", messageId: "msg:9", delta: "Live part" },
      { type: "RUN_FINISHED", threadId: "room-1", runId: "run_9" },
    ]
      .map((e) => `data: ${JSON.stringify(e)}\n\n`)
      .join("");
    const fetchFn = vi.fn(async (url: string) => {
      if (String(url).includes("/ag-ui/runs/")) {
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return jsonResponse({
        ok: true,
        roomId: "room-1",
        run: { id: "run_9", status: "running" },
        events: [{ type: "RUN_STARTED", threadId: "room-1", runId: "run_9", protocolVersion: "1.0" }],
      });
    });
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    const events = await collect(runner.connect({ threadId: "room-1" }));
    expect(events.filter((e) => e.type === "RUN_STARTED")).toHaveLength(1);
    const text = events
      .filter((e) => e.type === "TEXT_MESSAGE_CONTENT")
      .map((e) => String(e.delta || ""))
      .join("");
    expect(text).toBe("Live part");
    expect(fetchFn.mock.calls.map((c) => String(c[0])).some((u) => u.includes("stream=1"))).toBe(true);
  });

  it("connect_thread_gia_visto_usa_super_non_worker", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("worker must not be called for seen threads");
    });
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    (runner as unknown as { seenThreads: Set<string> }).seenThreads.add("room-1");
    const events = await collect(runner.connect({ threadId: "room-1" }));
    expect(events).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("kill_a_meta_stream_nel_fetch_worker_completa_con_run_error", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("socket hang up");
    });
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    const events = await collect(runner.connect({ threadId: "room-1" }));
    expect(events).toEqual([{ type: "RUN_ERROR", message: "connect_failed" }]);
  });

  it("cambio_tab_stesso_thread_id_nessun_duplicato_testo", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ ok: true, roomId: "room-1", run: { id: "run_1", status: "completed" }, events: TERMINAL_EVENTS }),
    );
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    const apply = (events: AnyEvent[]) => {
      const buffers = new Map<string, string>();
      for (const e of events) {
        if (e.type === "TEXT_MESSAGE_START") buffers.set(String(e.messageId), "");
        if (e.type === "TEXT_MESSAGE_CONTENT") {
          buffers.set(String(e.messageId), (buffers.get(String(e.messageId)) || "") + String(e.delta || ""));
        }
      }
      return [...buffers.values()].join("");
    };
    const first = await collect(runner.connect({ threadId: "room-1" }));
    const second = await collect(runner.connect({ threadId: "room-1" }));
    expect(apply(first)).toBe("Hello");
    expect(apply(second)).toBe("Hello");
  });

  it("lastSeenEventId_null_vuoto_e_stringa_indistinti_phase1", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ ok: true, roomId: "room-1", run: { id: "run_1", status: "completed" }, events: TERMINAL_EVENTS }),
    );
    const runner = makeRunner(fetchFn as unknown as typeof fetch);
    const a = await collect(runner.connect({ threadId: "room-1", lastSeenEventId: null }));
    const b = await collect(runner.connect({ threadId: "room-1", lastSeenEventId: "" }));
    const c = await collect(runner.connect({ threadId: "room-1", lastSeenEventId: "fx1.0.0.0.run_1" }));
    expect(a.map((e) => e.type)).toEqual(b.map((e) => e.type));
    expect(b.map((e) => e.type)).toEqual(c.map((e) => e.type));
  });
});
