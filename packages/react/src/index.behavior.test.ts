// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FLUXY_ROOM_SESSION_GRACE_MS,
  FLUXY_USE_CHAT_PARITY_ACTIONS,
  FLUXY_USE_CHAT_PARITY_STATE_KEYS,
  resetFluxyRoomSessionHandlesForTests,
} from "@fluxy-chat/sdk";
import { useChat } from "./index";

afterEach(() => {
  resetFluxyRoomSessionHandlesForTests();
  vi.useRealTimers();
});

describe("useChat mount/unmount", () => {
  it("exposes the initial room state on mount", () => {
    const { result, unmount } = renderHook(() =>
      useChat({ roomId: "smoke-room", sessionScope: "behavior-test" }),
    );
    expect(result.current.messages).toEqual([]);
    expect(result.current.connected).toBe(false);
    expect(result.current.connectionStatus).toBe("disconnected");
    expect(typeof result.current.sendMessage).toBe("function");
    unmount();
  });

  it("exposes the full core-parity action surface (shared-core plan §4 rows 1-8)", async () => {
    const { result, unmount } = renderHook(() =>
      useChat({ roomId: "parity-room", sessionScope: "parity-test" }),
    );
    for (const action of FLUXY_USE_CHAT_PARITY_ACTIONS) {
      expect(typeof result.current[action], action).toBe("function");
    }
    for (const key of FLUXY_USE_CHAT_PARITY_STATE_KEYS) {
      if (key === "agentStatuses") {
        expect(result.current[key], key).toEqual({});
      } else {
        expect(Array.isArray(result.current[key]), key).toBe(true);
      }
    }
    // loadMore contract: Promise<boolean>, not void.
    await expect(result.current.loadMore()).resolves.toBe(false);
    unmount();
  });

  it("releases the shared room session only after the last unmount and the grace window", () => {
    vi.useFakeTimers();
    const first = renderHook(() =>
      useChat({ roomId: "smoke-room", sessionScope: "behavior-test" }),
    );
    const second = renderHook(() =>
      useChat({ roomId: "smoke-room", sessionScope: "behavior-test" }),
    );
    // Both hooks share one refcounted session: no teardown timer yet.
    expect(vi.getTimerCount()).toBe(0);

    first.unmount();
    // One holder left: still no teardown.
    expect(vi.getTimerCount()).toBe(0);

    second.unmount();
    // Last holder gone: teardown is scheduled after the grace window.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(FLUXY_ROOM_SESSION_GRACE_MS);
    expect(vi.getTimerCount()).toBe(0);
  });
});

function createFakeConnection() {
  const connection = {
    options: {} as { onStatusChange?: (status: string) => void },
    connect: vi.fn(),
    close: vi.fn(),
    sendJson: vi.fn(),
    reconnectWithFreshCredentials: vi.fn(),
    addEventListener: vi.fn(),
    onAnyEvent: vi.fn(),
    onServerEvent: vi.fn(),
    noteStreamOffset: vi.fn(),
    clearStreamOffset: vi.fn(),
    getScheduledReconnectDelayMs: () => 0,
    reconnectAttempts: 0,
  };
  return connection;
}

function createFakeClient() {
  const connection = createFakeConnection();
  return {
    connection,
    userId: "behavior-user",
    token: "test-token",
    lastFetchReactions: {},
    isAuthenticated: () => true,
    resolveToken: vi.fn(async () => "test-token"),
    getFeatureFlags: vi.fn(async () => ({})),
    fetchMessages: vi.fn(async () => []),
    fetchMessageCrdtSnapshot: vi.fn(async () => null),
    createMessage: vi.fn(
      async (roomId: string, content: string, replyTo?: number | null, _a?: unknown, clientMessageId?: string) => ({
        id: 7,
        roomId,
        userId: "behavior-user",
        content,
        createdAt: "2026-01-01T00:00:00.000Z",
        parentId: replyTo ?? null,
        clientMessageId,
      }),
    ),
    sendReactionRest: vi.fn(async () => ({})),
    connectRoom: vi.fn((_roomId: string, options?: typeof connection.options) => {
      connection.options = options ?? {};
      return connection;
    }),
    connectSSE: vi.fn(() => null),
    close: vi.fn(),
  };
}

describe("useChat actions / reconnect / cleanup (explicit client)", () => {
  it("connects, tracks reconnect status, sends, and closes after grace", async () => {
    const client = createFakeClient();
    const { result, unmount } = renderHook(() =>
      useChat({
        roomId: "behavior-actions-room",
        client: client as never,
        sessionScope: "behavior-actions",
      }),
    );
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalledTimes(1));

    act(() => client.connection.options.onStatusChange?.("connected"));
    expect(result.current.connected).toBe(true);
    act(() => client.connection.options.onStatusChange?.("reconnecting"));
    expect(result.current.connectionStatus).toBe("reconnecting");
    act(() => client.connection.options.onStatusChange?.("connected"));

    act(() => {
      result.current.sendMessage("hello react");
    });
    await waitFor(() => expect(client.createMessage).toHaveBeenCalled());
    await waitFor(() => expect(result.current.messages.some((m) => m.id === 7)).toBe(true));

    act(() => {
      result.current.setTyping(true);
    });
    expect(client.connection.sendJson).toHaveBeenCalledWith(
      expect.objectContaining({ type: "typing", isTyping: true }),
    );

    vi.useFakeTimers();
    unmount();
    expect(client.connection.close).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(FLUXY_ROOM_SESSION_GRACE_MS + 1);
    });
    expect(client.connection.close).toHaveBeenCalled();
  });
});
