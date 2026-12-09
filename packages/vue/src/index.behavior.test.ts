// @vitest-environment jsdom
import { createApp, defineComponent, h } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FLUXY_ROOM_SESSION_GRACE_MS, resetFluxyRoomSessionHandlesForTests, type FluxyChatClient } from "@fluxy-chat/sdk";
import { useChat } from "./index";

function mountChat(client?: FluxyChatClient) {
  let chat: ReturnType<typeof useChat> | undefined;
  const app = createApp(
    defineComponent({
      setup() {
        chat = useChat({ roomId: "smoke-room", client });
        return () => h("div");
      },
    }),
  );
  app.mount(document.createElement("div"));
  return { app, chat: chat! };
}

afterEach(() => {
  resetFluxyRoomSessionHandlesForTests();
  vi.useRealTimers();
});

describe("useChat mount/unmount", () => {
  it("exposes the initial room state on mount", () => {
    const { app, chat } = mountChat();
    expect(chat.messages.value).toEqual([]);
    expect(chat.connected.value).toBe(false);
    expect(typeof chat.sendMessage).toBe("function");
    app.unmount();
  });

  it("stops updating and releases the room session on unmount", () => {
    vi.useFakeTimers();
    // Minimal stand-in: an unauthenticated client still starts a refcounted session.
    const client = {
      userId: "behavior-test-user",
      token: null,
      isAuthenticated: () => false,
    } as unknown as FluxyChatClient;

    const { app, chat } = mountChat(client);
    chat.store.setState({ connected: true });
    expect(chat.connected.value).toBe(true);

    app.unmount();
    // Last holder gone: teardown scheduled after the grace window.
    expect(vi.getTimerCount()).toBe(1);

    // The store subscription is gone, so later store updates no longer reach the composable.
    chat.store.setState({ connected: false });
    expect(chat.connected.value).toBe(true);

    vi.advanceTimersByTime(FLUXY_ROOM_SESSION_GRACE_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("connects, tracks reconnect, sends, and closes the socket after unmount grace", async () => {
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
          id: 9,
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

    const { app, chat } = mountChat(client);
    await vi.waitFor(() => expect(client.connectRoom).toHaveBeenCalledTimes(1));

    connection.options.onStatusChange?.("connected");
    expect(chat.connected.value).toBe(true);
    connection.options.onStatusChange?.("reconnecting");
    expect(chat.connectionStatus.value).toBe("reconnecting");
    connection.options.onStatusChange?.("connected");

    chat.sendMessage("hello vue");
    await vi.waitFor(() => expect(client.createMessage).toHaveBeenCalled());
    await vi.waitFor(() => expect(chat.messages.value.some((m: { id: number }) => m.id === 9)).toBe(true));

    vi.useFakeTimers();
    app.unmount();
    expect(connection.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FLUXY_ROOM_SESSION_GRACE_MS + 1);
    expect(connection.close).toHaveBeenCalled();
  });
});
