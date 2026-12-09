/**
 * Outbox store/processor live in `@fluxy-chat/core/outbox`; re-exported here for
 * compatibility. This file keeps the lane processor and the chaos harness.
 */
import type { OutboxStore } from "@fluxy-chat/core/outbox";

export {
  createMemoryOutboxStore,
  createOutboxProcessor,
  type OutboxEntry,
  type OutboxOptions,
  type OutboxStore,
} from "@fluxy-chat/core/outbox";

export type LaneType = "transient" | "durable";

export interface LaneMessage<T = unknown> {
  id: string;
  lane: LaneType;
  roomId: string;
  payload: T;
  priority: number;
  createdAt: string;
}

export interface LaneProcessor<T = unknown> {
  enqueue(msg: LaneMessage<T>): void;
  enqueueBatch(msgs: LaneMessage<T>[]): void;
  registerHandler(lane: LaneType, handler: (msg: LaneMessage<T>) => Promise<void>): void;
  start(): void;
  stop(): void;
  getQueueDepth(lane?: LaneType): number;
}

export function createLaneProcessor<T = unknown>(outboxStore?: OutboxStore): LaneProcessor<T> {
  const transient: LaneMessage<T>[] = [];
  const durable: LaneMessage<T>[] = [];
  const handlers = new Map<LaneType, (msg: LaneMessage<T>) => Promise<void>>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let active = false;

  function insertSorted(queue: LaneMessage<T>[], msg: LaneMessage<T>) {
    let i = queue.length;
    while (i > 0 && queue[i - 1].priority < msg.priority) i--;
    queue.splice(i, 0, msg);
  }

  async function processLane(lane: LaneType) {
    const handler = handlers.get(lane);
    if (!handler) return;
    const queue = lane === "transient" ? transient : durable;
    while (queue.length > 0) {
      const msg = queue.shift()!;
      try {
        await handler(msg);
      } catch {
        if (lane === "durable" && outboxStore) {
          await outboxStore.push({
            id: msg.id,
            roomId: msg.roomId,
            type: "lane_message",
            payload: msg.payload as Record<string, unknown>,
            createdAt: msg.createdAt,
            retryCount: 0,
            maxRetries: 5,
          });
        }
      }
    }
  }

  async function tick() {
    await Promise.all([processLane("transient"), processLane("durable")]);
  }

  return {
    enqueue(msg: LaneMessage<T>) {
      if (msg.lane === "transient") {
        insertSorted(transient, msg);
      } else {
        insertSorted(durable, msg);
      }
    },
    enqueueBatch(msgs: LaneMessage<T>[]) {
      for (const msg of msgs) this.enqueue(msg);
    },
    registerHandler(lane: LaneType, handler: (msg: LaneMessage<T>) => Promise<void>) {
      handlers.set(lane, handler);
    },
    start() {
      if (active) return;
      active = true;
      tick();
      timer = setInterval(tick, 100);
    },
    stop() {
      active = false;
      if (timer) { clearInterval(timer); timer = null; }
    },
    getQueueDepth(lane?: LaneType) {
      if (lane === "transient") return transient.length;
      if (lane === "durable") return durable.length;
      return transient.length + durable.length;
    },
  };
}

export interface ChaosConfig {
  failureRate?: number;
  latencyMs?: [number, number];
  disconnectAfter?: number;
  maxReconnectDelay?: number;
}

export interface ChaosEvent {
  type: "send_failure" | "latency" | "disconnect" | "reconnect" | "queue_drop";
  detail: string;
  timestamp: string;
}

export function createChaosHarness(sender: (msg: unknown) => Promise<boolean>, config: ChaosConfig = {}) {
  let failureRate = config.failureRate ?? 0;
  const latencyMs: [number, number] = [config.latencyMs?.[0] ?? 0, config.latencyMs?.[1] ?? 0];
  const disconnectAfter = config.disconnectAfter ?? Infinity;
  const maxReconnectDelay = config.maxReconnectDelay ?? 5000;
  const events: ChaosEvent[] = [];
  let sentCount = 0;
  let disconnected = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  function record(type: ChaosEvent["type"], detail: string) {
    events.push({ type, detail, timestamp: new Date().toISOString() });
  }

  async function chaoticSend(msg: unknown): Promise<boolean> {
    if (disconnected) {
      record("send_failure", "Disconnected");
      return false;
    }
    sentCount++;
    if (failureRate > 0 && Math.random() < failureRate) {
      record("send_failure", `Random failure (rate=${failureRate})`);
      return false;
    }
    if (latencyMs[1] > 0) {
      const delay = latencyMs[0] + Math.random() * (latencyMs[1] - latencyMs[0]);
      record("latency", `${delay.toFixed(0)}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
    if (sentCount >= disconnectAfter) {
      disconnected = true;
      record("disconnect", `After ${sentCount} sends`);
      reconnectTimer = setTimeout(() => {
        disconnected = false;
        record("reconnect", "Reconnected");
      }, maxReconnectDelay);
    }
    try {
      return await sender(msg);
    } catch (e) {
      record("send_failure", e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  return {
    send: chaoticSend,
    getEvents: () => [...events],
    getSentCount: () => sentCount,
    isDisconnected: () => disconnected,
    reset() {
      sentCount = 0;
      disconnected = false;
      events.length = 0;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    },
    setFailureRate(rate: number) { failureRate = rate; },
  };
}
