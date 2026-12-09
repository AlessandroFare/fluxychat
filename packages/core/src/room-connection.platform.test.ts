import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FluxyRoomConnection, type FluxyRoomClient } from "./room-connection";

type WsHandler = (event?: { code?: number; reason?: string; data?: string }) => void;

describe("FluxyRoomConnection platform port", () => {
  let instances: MockWebSocket[] = [];

  class MockWebSocket {
    static OPEN = 1;
    static CLOSED = 3;
    readyState = MockWebSocket.OPEN;
    sent: string[] = [];
    private listeners: Record<string, WsHandler[]> = {};

    constructor(_url: string) {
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

  const client = {
    userId: "u",
    connect: () => new MockWebSocket("ws://test"),
    fetchMessages: vi.fn().mockResolvedValue([]),
  } as unknown as FluxyRoomClient;

  beforeEach(() => {
    instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports background presence from the platform and never touches document", async () => {
    let visibilityListener: ((hidden: boolean) => void) | undefined;
    const platform = {
      isHidden: () => true,
      onVisibilityChange: (listener: (hidden: boolean) => void) => {
        visibilityListener = listener;
        return () => {
          visibilityListener = undefined;
        };
      },
    };
    // Throws if the engine reads `document` at all (even `typeof document`).
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      get() {
        throw new Error("document must not be accessed");
      },
    });
    try {
      const conn = new FluxyRoomConnection(client, "room-platform", {
        platform,
        heartbeatIntervalMs: 0,
        replayHistoryOnReconnect: false,
      });
      conn.connect();
      await vi.waitFor(() => expect(instances.length).toBe(1));
      const ws = instances[0]!;
      const presenceFrames = () =>
        ws.sent
          .map((row) => JSON.parse(row) as { type: string; state?: string })
          .filter((row) => row.type === "presence_state")
          .map((row) => row.state);
      expect(presenceFrames()).toContain("background");

      ws.sent.length = 0;
      visibilityListener?.(true);
      expect(presenceFrames()).toEqual(["background"]);

      ws.sent.length = 0;
      visibilityListener?.(false);
      expect(presenceFrames()).toEqual(["active"]);

      conn.close();
      expect(visibilityListener).toBeUndefined();
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  });
});
