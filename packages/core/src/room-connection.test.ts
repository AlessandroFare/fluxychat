import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FluxyRoomConnection,
  FLUXY_WS_CLOSE_HEARTBEAT,
  type FluxyRoomClient,
  type FluxyRoomConnectOptions,
  type FluxyRoomConnectionOptions,
} from "./room-connection";
import { FluxyAuthError, FluxySendError, FLUXY_WS_CLOSE_POLICY } from "./errors";

type WsHandler = (event?: { code?: number; reason?: string; data?: string }) => void;

interface TestMessage {
  type: "message";
  id: number;
  roomId: string;
  userId: string;
  content: string;
  createdAt: string;
  streaming?: boolean;
  seq?: number;
}
interface TestHistory {
  type: "history";
  messages: TestMessage[];
}
interface TestStateChange {
  type: "state_change";
  roomId: string;
  previous: string;
  current: string;
  retryIn?: number;
  error?: string;
}
interface TestOccupancy {
  type: "occupancy";
  roomId: string;
  connections: number;
  presenceMembers: number;
}
interface TestTyping {
  type: "typing";
  userId: string;
  isTyping: boolean;
}
interface TestDiscontinuity {
  type: "discontinuity";
  code: number;
  expectedSeq: number;
  receivedSeq: number;
}
type TestEvent =
  | TestMessage
  | TestHistory
  | TestStateChange
  | TestOccupancy
  | TestTyping
  | TestDiscontinuity;

/** Client stub: only the socket factory and history replay are exercised here. */
class MockClient {
  userId = "u";
  fetchMessages = vi.fn().mockResolvedValue([]);

  connect(_roomId: string, options?: FluxyRoomConnectOptions): WebSocket {
    const Ctor = globalThis.WebSocket as unknown as new (url: string) => WebSocket;
    return new Ctor(`ws://test/ws/room/x?protocol=1&replay=${options?.replay ?? "connect"}`);
  }
}

function makeConnection(roomId: string, options?: FluxyRoomConnectionOptions) {
  const client = new MockClient();
  const conn = new FluxyRoomConnection<TestEvent>(
    client as unknown as FluxyRoomClient,
    roomId,
    options,
  );
  return { client, conn };
}

describe("FluxyRoomConnection", () => {
  let instances: MockWebSocket[] = [];

  class MockWebSocket {
    static OPEN = 1;
    static CLOSED = 3;
    readyState = MockWebSocket.OPEN;
    url: string;
    sent: string[] = [];
    private listeners: Record<string, WsHandler[]> = {};

    constructor(url: string) {
      this.url = url;
      instances.push(this);
      queueMicrotask(() => this.emit("open"));
    }

    addEventListener(type: string, handler: WsHandler) {
      (this.listeners[type] ||= []).push(handler);
    }

    emit(type: string, event?: { code?: number; reason?: string; data?: string }) {
      for (const handler of this.listeners[type] || []) {
        handler(event);
      }
    }

    close(code?: number, reason?: string) {
      this.readyState = MockWebSocket.CLOSED;
      this.emit("close", { code: code ?? 1000, reason: reason ?? "" });
    }

    send(data: string) {
      this.sent.push(data);
    }
  }

  beforeEach(() => {
    instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ messages: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stops reconnecting on auth close 1008", async () => {
    const client = new MockClient();
    const onAuthError = vi.fn();
    const onReconnectFailed = vi.fn();

    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-a", {
      maxReconnectAttempts: 5,
      onAuthError,
      onReconnectFailed,
    });
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    expect(instances[0]!.url).toContain("protocol=1");
    conn.sendJson({ type: "typing", userId: "u", isTyping: true });
    expect(conn.getOutboundQueueDepth()).toBe(0);

    instances[0]!.emit("close", { code: FLUXY_WS_CLOSE_POLICY, reason: "Unauthorized" });

    await vi.waitFor(() => expect(onAuthError).toHaveBeenCalledTimes(1));
    expect(onAuthError.mock.calls[0]?.[0]).toBeInstanceOf(FluxyAuthError);
    expect(onReconnectFailed).not.toHaveBeenCalled();
    expect(instances.length).toBe(1);
    expect(conn.connectionStatus).toBe("failed");
    expect(conn.getOutboundQueueDepth()).toBe(0);
  });

  it("queues outbound frames while reconnecting and flushes on open", async () => {
    vi.useFakeTimers();

    const client = new MockClient();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-q", {
      maxReconnectAttempts: 3,
      baseBackoffMs: 100,
      maxBackoffMs: 100,
      replayHistoryOnReconnect: false,
      heartbeatIntervalMs: 0,
    });
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    const first = instances[0]!;
    expect(first.sent.some((s) => s.includes('"type":"ping"'))).toBe(false);

    first.emit("close", { code: 1006, reason: "gone" });
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("reconnecting"));

    conn.sendJson({ type: "typing", userId: "u", isTyping: true });
    expect(conn.getOutboundQueueDepth()).toBe(1);

    await vi.advanceTimersByTimeAsync(100);
    await vi.waitFor(() => expect(instances.length).toBe(2));

    const second = instances[1]!;
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("connected"));
    expect(
      second.sent.some((s) => s.includes('"type":"typing"') && s.includes('"isTyping":true')),
    ).toBe(true);
    expect(conn.getOutboundQueueDepth()).toBe(0);

    vi.useRealTimers();
  });

  it("throws when sending while disconnected without connect", () => {
    const client = new MockClient();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-idle", { heartbeatIntervalMs: 0 });
    expect(() => conn.sendJson({ type: "ping" })).toThrow(FluxySendError);
  });

  it("sends heartbeat ping and ignores pong without delivering to listeners", async () => {
    vi.useFakeTimers();

    const client = new MockClient();
    const onMessage = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-hb", {
      heartbeatIntervalMs: 25_000,
      heartbeatTimeoutMs: 60_000,
      replayHistoryOnReconnect: false,
    });
    conn.addEventListener("message", onMessage);
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    const ws = instances[0]!;

    await vi.advanceTimersByTimeAsync(25_000);
    expect(ws.sent.some((s) => s === JSON.stringify({ type: "ping" }))).toBe(true);

    ws.emit("message", { data: JSON.stringify({ type: "pong", ts: Date.now() }) });
    expect(onMessage).not.toHaveBeenCalled();

    vi.useRealTimers();
  });

  it("closes socket when heartbeat times out", async () => {
    vi.useFakeTimers();

    const client = new MockClient();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-hb-timeout", {
      maxReconnectAttempts: 1,
      baseBackoffMs: 50,
      maxBackoffMs: 50,
      heartbeatIntervalMs: 10_000,
      heartbeatTimeoutMs: 20_000,
      replayHistoryOnReconnect: false,
    });
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    const ws = instances[0]!;
    const closeSpy = vi.spyOn(ws, "close");

    await vi.advanceTimersByTimeAsync(30_000);
    expect(closeSpy).toHaveBeenCalledWith(FLUXY_WS_CLOSE_HEARTBEAT, "heartbeat_timeout");

    vi.useRealTimers();
  });

  it("drops oldest frame when outbound queue exceeds cap", async () => {
    vi.useFakeTimers();

    const client = new MockClient();
    const onDrop = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-cap", {
      maxOutboundQueue: 2,
      maxOutboundQueueAgeMs: 60_000,
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
      maxReconnectAttempts: 2,
      baseBackoffMs: 100,
      onOutboundQueueDrop: onDrop,
    });
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("close", { code: 1006, reason: "gone" });
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("reconnecting"));

    conn.sendJson({ type: "a", n: 1 });
    conn.sendJson({ type: "b", n: 2 });
    conn.sendJson({ type: "c", n: 3 });

    expect(conn.getOutboundQueueDepth()).toBe(2);
    expect(onDrop).toHaveBeenCalled();

    vi.useRealTimers();
  });

  it("skips REST history replay when WS replay snapshot arrives on reconnect", async () => {
    vi.useFakeTimers();

    let socketCount = 0;
    class ReconnectMockWebSocket {
      static OPEN = 1;
      static CLOSED = 3;
      readyState = ReconnectMockWebSocket.OPEN;
      url: string;
      sent: string[] = [];
      private listeners: Record<string, WsHandler[]> = {};

      constructor(url: string) {
        this.url = url;
        instances.push(this);
        socketCount += 1;
        if (socketCount === 1) {
          queueMicrotask(() => this.emit("open"));
        }
      }

      addEventListener(type: string, handler: WsHandler) {
        (this.listeners[type] ||= []).push(handler);
      }

      emit(type: string, event?: { code?: number; reason?: string; data?: string }) {
        for (const handler of this.listeners[type] || []) {
          handler(event);
        }
      }

      close(code?: number, reason?: string) {
        this.readyState = ReconnectMockWebSocket.CLOSED;
        this.emit("close", { code: code ?? 1000, reason: reason ?? "" });
      }

      send(data: string) {
        this.sent.push(data);
      }
    }
    vi.stubGlobal("WebSocket", ReconnectMockWebSocket as unknown as typeof WebSocket);

    const client = new MockClient();
    const fetchMessages = vi.spyOn(client, "fetchMessages").mockResolvedValue([]);
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-replay", {
      maxReconnectAttempts: 3,
      baseBackoffMs: 50,
      maxBackoffMs: 50,
      replayHistoryOnReconnect: true,
      heartbeatIntervalMs: 0,
    });
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("close", { code: 1006, reason: "gone" });
    await vi.advanceTimersByTimeAsync(50);
    await vi.waitFor(() => expect(instances.length).toBe(2));

    instances[1]!.emit("message", {
      data: JSON.stringify({
        type: "replay",
        messages: [
          {
            id: 1,
            roomId: "room-replay",
            userId: "u",
            content: "hi",
            createdAt: new Date().toISOString(),
          },
        ],
      }),
    });
    instances[1]!.emit("open");
    await Promise.resolve();
    expect(fetchMessages).not.toHaveBeenCalled();

    vi.useRealTimers();
  });

  it("onAnyEvent receives all events including state_change", async () => {
    const client = new MockClient();
    const onAny = vi.fn();
    const onTyped = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-any", {
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
    });
    conn.onAnyEvent(onAny);
    conn.addEventListener("message", onTyped);
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    const ws = instances[0]!;
    ws.emit("open", {});

    await vi.waitFor(() =>
      expect(onAny.mock.calls.some((c) => c[0]?.type === "state_change")).toBe(true),
    );

    ws.emit("message", {
      data: JSON.stringify({ type: "typing", userId: "other", isTyping: true }),
    });
    expect(onAny).toHaveBeenCalledWith(
      expect.objectContaining({ type: "typing", userId: "other" }),
    );
    expect(onTyped).toHaveBeenCalledWith(
      expect.objectContaining({ type: "typing", userId: "other" }),
    );
  });

  it("delivers a completing message frame after a streaming stub with the same id", async () => {
    const client = new MockClient();
    const onAny = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-stream", {
      replayHistoryOnReconnect: false,
      heartbeatIntervalMs: 0,
    });
    conn.onAnyEvent(onAny);
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    const ws = instances[0]!;
    ws.emit("open", {});
    ws.emit("message", {
      data: JSON.stringify({
        type: "message",
        id: 9,
        roomId: "room-stream",
        userId: "agent-1",
        content: "",
        createdAt: "2026-01-01T00:00:00.000Z",
        streaming: true,
      }),
    });
    ws.emit("message", {
      data: JSON.stringify({
        type: "message",
        id: 9,
        roomId: "room-stream",
        userId: "agent-1",
        content: "Agent finished this reply.",
        createdAt: "2026-01-01T00:00:00.000Z",
        streaming: false,
      }),
    });

    const completing = onAny.mock.calls
      .map((c) => c[0])
      .filter((e) => e?.type === "message" && e.id === 9);
    expect(completing.some((e) => e.content === "Agent finished this reply.")).toBe(true);
  });

  it("sends lastSeq and streamOffsets on WS resume", async () => {
    vi.useFakeTimers();
    const client = new MockClient();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-seq", {
      maxReconnectAttempts: 3,
      baseBackoffMs: 50,
      maxBackoffMs: 50,
      replayHistoryOnReconnect: false,
      heartbeatIntervalMs: 0,
    });
    conn.connect();

    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("message", {
      data: JSON.stringify({
        type: "message",
        id: 7,
        seq: 12,
        roomId: "room-seq",
        userId: "u",
        content: "hi",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    conn.noteStreamOffset(99, 6);
    expect(conn.lastSeq).toBe(12);

    instances[0]!.emit("close", { code: 1006, reason: "gone" });
    await vi.advanceTimersByTimeAsync(50);
    await vi.waitFor(() => expect(instances.length).toBe(2));
    await Promise.resolve();

    const resume = instances[1]!.sent
      .map((row) => JSON.parse(row) as { type: string; lastSeq?: number; streamOffsets?: Record<string, number> })
      .find((row) => row.type === "resume");
    expect(resume).toMatchObject({
      type: "resume",
      lastSeq: 12,
      streamOffsets: { "99": 6 },
    });

    vi.useRealTimers();
  });

  it("marks auth close as failed (not disconnected)", async () => {
    const client = new MockClient();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-auth-failed", { heartbeatIntervalMs: 0 });
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("close", { code: FLUXY_WS_CLOSE_POLICY, reason: "not_member" });
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("failed"));
  });

  it("enters suspended after suspendedAfterAttempts, then failed at max", async () => {
    vi.useFakeTimers();
    const onFailed = vi.fn();
    let socketCount = 0;
    class BounceMockWebSocket {
      static OPEN = 1;
      static CLOSED = 3;
      readyState = BounceMockWebSocket.OPEN;
      url: string;
      sent: string[] = [];
      private listeners: Record<string, WsHandler[]> = {};

      constructor(url: string) {
        this.url = url;
        instances.push(this);
        socketCount += 1;
        if (socketCount === 1) {
          queueMicrotask(() => this.emit("open"));
        }
      }

      addEventListener(type: string, handler: WsHandler) {
        (this.listeners[type] ||= []).push(handler);
      }

      emit(type: string, event?: { code?: number; reason?: string; data?: string }) {
        for (const handler of this.listeners[type] || []) {
          handler(event);
        }
      }

      close(code?: number, reason?: string) {
        this.readyState = BounceMockWebSocket.CLOSED;
        this.emit("close", { code: code ?? 1000, reason: reason ?? "" });
      }

      send(data: string) {
        this.sent.push(data);
      }
    }
    vi.stubGlobal("WebSocket", BounceMockWebSocket as unknown as typeof WebSocket);

    const client = new MockClient();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-suspend", {
      maxReconnectAttempts: 2,
      suspendedAfterAttempts: 1,
      baseBackoffMs: 50,
      maxBackoffMs: 50,
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
      onReconnectFailed: onFailed,
    });
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("close", { code: 1006, reason: "gone" });
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("reconnecting"));

    await vi.advanceTimersByTimeAsync(50);
    await vi.waitFor(() => expect(instances.length).toBe(2));
    instances[1]!.emit("close", { code: 1006, reason: "gone" });
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("suspended"));

    await vi.advanceTimersByTimeAsync(50);
    await vi.waitFor(() => expect(instances.length).toBe(3));
    instances[2]!.emit("close", { code: 1006, reason: "gone" });
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("failed"));
    expect(onFailed).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("FX-OCC-1 notifies onOccupancy for occupancy frames", async () => {
    const client = new MockClient();
    const onOccupancy = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-occ", { heartbeatIntervalMs: 0, replayHistoryOnReconnect: false });
    conn.onOccupancy(onOccupancy);
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("message", {
      data: JSON.stringify({ type: "occupancy", roomId: "room-occ", connections: 3, presenceMembers: 2 }),
    });
    expect(onOccupancy).toHaveBeenCalledWith(
      expect.objectContaining({ type: "occupancy", connections: 3, presenceMembers: 2 }),
    );
  });

  it("fills a live seq gap from a resume replay", async () => {
    const client = new MockClient();
    const onAny = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-gap", {
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
    });
    conn.onAnyEvent(onAny);
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    const ws = instances[0]!;
    ws.emit("message", {
      data: JSON.stringify({
        type: "message",
        id: 1,
        seq: 1,
        roomId: "room-gap",
        userId: "u",
        content: "one",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    ws.emit("message", {
      data: JSON.stringify({
        type: "message",
        id: 3,
        seq: 3,
        roomId: "room-gap",
        userId: "u",
        content: "three",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    expect(conn.lastSeq).toBe(1);
    expect(ws.sent.some((row) => row.includes('"type":"resume"') && row.includes('"lastSeq":1'))).toBe(
      true,
    );
    expect(onAny.mock.calls.some((c) => c[0]?.content === "three")).toBe(false);

    ws.emit("message", {
      data: JSON.stringify({
        type: "replay",
        events: [
          {
            seq: 2,
            messageId: 2,
            eventType: "create",
            payload: {
              id: 2,
              content: "two",
              userId: "u",
              roomId: "room-gap",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          },
        ],
      }),
    });

    const contents = onAny.mock.calls.map((c) => c[0]?.content).filter(Boolean);
    expect(contents).toEqual(expect.arrayContaining(["one", "two", "three"]));
    expect(conn.lastSeq).toBe(3);
  });

  it("emits discontinuity when a seq hole is not filled in time", async () => {
    vi.useFakeTimers();
    const client = new MockClient();
    const onAny = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-disc", {
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
      gapFillTimeoutMs: 40,
    });
    conn.onAnyEvent(onAny);
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("message", {
      data: JSON.stringify({
        type: "message",
        id: 1,
        seq: 1,
        roomId: "room-disc",
        userId: "u",
        content: "one",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    instances[0]!.emit("message", {
      data: JSON.stringify({
        type: "message",
        id: 4,
        seq: 4,
        roomId: "room-disc",
        userId: "u",
        content: "four",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    });
    await vi.advanceTimersByTimeAsync(40);
    const disc = onAny.mock.calls.map((c) => c[0]).find((e) => e?.type === "discontinuity");
    expect(disc).toMatchObject({ type: "discontinuity", code: 10200, expectedSeq: 2, receivedSeq: 4 });
    expect(conn.lastSeq).toBe(4);
    vi.useRealTimers();
  });

  it("FX-DISC-1 emits typed disconnect reasons for transport closes", async () => {
    const client = new MockClient();
    const cases = [
      { room: "room-disc-net", code: 1006, reason: "gone", expected: "network" },
      {
        room: "room-disc-hb",
        code: FLUXY_WS_CLOSE_HEARTBEAT,
        reason: "heartbeat_timeout",
        expected: "heartbeat_timeout",
      },
    ] as const;
    for (let i = 0; i < cases.length; i += 1) {
      const c = cases[i]!;
      const expectedCount = i + 1;
      const onDisconnect = vi.fn();
      const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, c.room, {
        onDisconnect,
        heartbeatIntervalMs: 0,
        baseBackoffMs: 60000,
        maxBackoffMs: 60000,
        replayHistoryOnReconnect: false,
      });
      conn.connect();
      await vi.waitFor(() => expect(instances.length).toBe(expectedCount));
      instances[expectedCount - 1]!.emit("close", { code: c.code, reason: c.reason });
      expect(onDisconnect).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: c.expected,
          code: c.code,
          reasonText: c.reason,
          willReconnect: true,
        }),
      );
      expect(conn.disconnectReason).toBe(c.expected);
      conn.close();
    }
  });

  it("FX-DISC-2 client close reports client_initiated", async () => {
    const client = new MockClient();
    const onDisconnect = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-disc-close", {
      onDisconnect,
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
    });
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    conn.close();
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("disconnected"));
    expect(onDisconnect).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "client_initiated", willReconnect: false }),
    );
  });

  it("FX-DISC-3 moderator removal keeps the raw reason and reconnects", async () => {
    vi.useFakeTimers();
    const client = new MockClient();
    const onDisconnect = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-disc-removed", {
      onDisconnect,
      baseBackoffMs: 25,
      maxBackoffMs: 25,
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
    });
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("close", { code: 4001, reason: "terminated_by_moderator" });
    expect(onDisconnect).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "removed",
        code: 4001,
        reasonText: "terminated_by_moderator",
        willReconnect: true,
      }),
    );
    await vi.advanceTimersByTimeAsync(25);
    await vi.waitFor(() => expect(instances.length).toBe(2));
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("connected"));
    expect(conn.disconnectReason).toBe("removed");
    vi.useRealTimers();
  });

  it("FX-DISC-4 reports reconnect_failed when attempts are exhausted", async () => {
    const client = new MockClient();
    const onDisconnect = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-disc-giveup", {
      onDisconnect,
      maxReconnectAttempts: 0,
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
    });
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0]!.emit("close", { code: 1006, reason: "gone" });
    expect(onDisconnect).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: "reconnect_failed", willReconnect: false }),
    );
    expect(conn.disconnectReason).toBe("reconnect_failed");
    expect(conn.connectionStatus).toBe("failed");
  });

  it("FX-DISC-5 in-place credentials restart emits no disconnect", async () => {
    const client = new MockClient();
    const onDisconnect = vi.fn();
    const conn = new FluxyRoomConnection<TestEvent>(client as unknown as FluxyRoomClient, "room-disc-refresh", {
      onDisconnect,
      heartbeatIntervalMs: 0,
      replayHistoryOnReconnect: false,
    });
    conn.connect();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("connected"));

    conn.reconnectWithFreshCredentials();
    await vi.waitFor(() => expect(instances.length).toBe(2));
    await vi.waitFor(() => expect(conn.connectionStatus).toBe("connected"));
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(conn.disconnectReason).toBeNull();
    conn.close();
  });
});
