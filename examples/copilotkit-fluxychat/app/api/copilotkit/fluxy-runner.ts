import { compactEvents, runHttpRequest, transformHttpEventStream } from "@ag-ui/client";
import type { BaseEvent } from "@ag-ui/client";
import { InMemoryAgentRunner } from "@copilotkit/runtime/v2";
import type { AgentRunnerConnectRequest, AgentRunnerRunRequest } from "@copilotkit/runtime/v2";
import { Observable } from "rxjs";

const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "failed",
  "interrupted",
  "resumed",
  "cancelled",
  "canceled",
  "stopped",
]);

export interface FluxyAgentRunnerOptions {
  workerBaseUrl: string;
  jwtForRoom: (roomId: string) => Promise<string>;
  fetchFn?: typeof fetch;
}

/**
 * Phase 1 resume for the local SSE runtime: when this process has never seen
 * the thread (Next restart, second instance, cold start), fall back to the
 * Worker's durable replay for the room instead of completing empty.
 *
 * Contract (verified against @copilotkit/runtime 1.92.1 types): in the local
 * SSE path the runtime calls runner.connect(), never agent.connect(), and
 * the stock browser proxy never populates lastSeenEventId (it arrives null),
 * so Phase 1 ignores the cursor entirely: known thread -> in-memory replay
 * (super), unknown thread -> one Worker source (snapshot for terminal runs,
 * live stream for running ones, never concatenated). Slicing by cursor is
 * Phase 2 for direct AG-UI clients only; see README "Known limits".
 */
export class FluxyAgentRunner extends InMemoryAgentRunner {
  private seenThreads = new Set<string>();
  private readonly workerBaseUrl: string;
  private readonly jwtForRoom: (roomId: string) => Promise<string>;
  private readonly fetchFn: typeof fetch;

  constructor(options: FluxyAgentRunnerOptions) {
    super();
    this.workerBaseUrl = options.workerBaseUrl.replace(/\/$/, "");
    this.jwtForRoom = options.jwtForRoom;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  override run(request: AgentRunnerRunRequest) {
    this.seenThreads.add(request.threadId);
    return super.run(request);
  }

  override connect(request: AgentRunnerConnectRequest) {
    const threadId = request.threadId;
    if (this.seenThreads.has(threadId)) return super.connect(request);

    return new Observable<BaseEvent>((subscriber) => {
      let cancelled = false;
      let liveSub: { unsubscribe: () => void } | undefined;
      const fail = () => {
        if (cancelled) return;
        subscriber.next({ type: "RUN_ERROR", message: "connect_failed" } as BaseEvent);
        subscriber.complete();
      };
      void (async () => {
        try {
          const jwt = await this.jwtForRoom(threadId);
          if (cancelled) return;
          const headers = { Authorization: `Bearer ${jwt}` };
          const res = await this.fetchFn(
            `${this.workerBaseUrl}/ag-ui/events?roomId=${encodeURIComponent(threadId)}`,
            { headers: { ...headers, Accept: "application/json" } },
          );
          if (res.status === 404) {
            subscriber.complete();
            return;
          }
          if (!res.ok) throw new Error(`replay HTTP ${res.status}`);
          const body = (await res.json().catch(() => null)) as {
            run?: { id?: string; runId?: string; status?: string } | null;
            events?: BaseEvent[];
          } | null;
          if (cancelled) return;
          const run = body?.run ?? null;
          const events = Array.isArray(body?.events) ? body.events : [];
          if (!run || events.length === 0) {
            subscriber.complete();
            return;
          }
          const status = String(run.status || "").toLowerCase();
          const lastType = events.at(-1)?.type;
          const terminal =
            TERMINAL_RUN_STATUSES.has(status) || lastType === "RUN_FINISHED" || lastType === "RUN_ERROR";
          if (!terminal) {
            const runId = String(run.id ?? run.runId ?? "");
            if (!runId) {
              subscriber.complete();
              return;
            }
            const streamUrl = `${this.workerBaseUrl}/ag-ui/runs/${encodeURIComponent(runId)}/events?stream=1`;
            const stream$ = transformHttpEventStream(
              runHttpRequest(() =>
                this.fetchFn(streamUrl, { headers: { ...headers, Accept: "text/event-stream" } }),
              ),
            );
            liveSub = stream$.subscribe({
              next: (event) => {
                if (!cancelled) subscriber.next(event);
              },
              error: () => fail(),
              complete: () => {
                if (!cancelled) subscriber.complete();
              },
            });
            return;
          }
          for (const event of compactEvents(events)) {
            if (cancelled) return;
            subscriber.next(event);
          }
          subscriber.complete();
        } catch {
          fail();
        }
      })();
      return () => {
        cancelled = true;
        liveSub?.unsubscribe();
      };
    });
  }
}
