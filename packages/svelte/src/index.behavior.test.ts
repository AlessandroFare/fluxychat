import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FLUXY_ROOM_SESSION_GRACE_MS,
  resetFluxyRoomSessionHandlesForTests,
  type FluxyChatClient,
} from "@fluxy-chat/sdk";
import { useChat } from "./index";

afterEach(() => {
  resetFluxyRoomSessionHandlesForTests();
  vi.useRealTimers();
});

describe("useChat store lifecycle", () => {
  it("releases the room session when the last subscriber unsubscribes", () => {
    vi.useFakeTimers();
    // Minimal stand-in: an unauthenticated client still starts a refcounted session.
    const client = {
      userId: "behavior-test-user",
      token: null,
      isAuthenticated: () => false,
    } as unknown as FluxyChatClient;

    const chat = useChat({ roomId: "smoke-room", client });
    const first = chat.subscribe(() => {});
    const second = chat.subscribe(() => {});

    first();
    expect(vi.getTimerCount()).toBe(0);

    second();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(FLUXY_ROOM_SESSION_GRACE_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("connects, tracks reconnect, sends, and closes after the last unsubscribe grace", async () => {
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
    const client = {
      userId: "behavior-test-user",
      token: "test-token",
      lastFetchReactions: {},
      isAuthenticated: () => true,
      resolveToken: vi.fn(async () => "test-token"),
      getFeatureFlags: vi.fn(async () => ({})),
      fetchMessages: vi.fn(async () => []),
      fetchMessageCrdtSnapshot: vi.fn(async () => null),
      createMessage: vi.fn(
        async (roomId: string, content: string, replyTo?: number | null, _a?: unknown, clientMessageId?: string) => ({
          id: 11,
          roomId,
          userId: "behavior-test-user",
          content,
          createdAt: "2026-01-01T00:00:00.000Z",
          parentId: replyTo ?? null,
          clientMessageId,
        }),
      ),
      connectRoom: vi.fn((_roomId: string, options?: typeof connection.options) => {
        connection.options = options ?? {};
        return connection;
      }),
      connectSSE: vi.fn(() => null),
    } as unknown as FluxyChatClient & {
      connectRoom: ReturnType<typeof vi.fn>;
      createMessage: ReturnType<typeof vi.fn>;
    };

    const chat = useChat({ roomId: "smoke-room", client });
    let connected = false;
    const unsubscribe = chat.subscribe((state) => {
      connected = state.connected;
    });
    await vi.waitFor(() => expect(client.connectRoom).toHaveBeenCalledTimes(1));

    connection.options.onStatusChange?.("connected");
    expect(connected).toBe(true);
    connection.options.onStatusChange?.("reconnecting");
    expect(connected).toBe(false);

    chat.sendMessage("hello svelte");
    await vi.waitFor(() => expect(client.createMessage).toHaveBeenCalled());

    vi.useFakeTimers();
    unsubscribe();
    expect(connection.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FLUXY_ROOM_SESSION_GRACE_MS + 1);
    expect(connection.close).toHaveBeenCalled();
  });
});
