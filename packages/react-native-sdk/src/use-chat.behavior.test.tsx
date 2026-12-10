// @vitest-environment jsdom
/**
 * Behavior tests for the unified RN `useChat`: it runs the shared core
 * room session (`startFluxyRoomSession` + refcount registry) instead of a
 * hand-rolled socket/store. Covers provider consumption, explicit-client
 * precedence (no double session), actions, reconnect status, shared
 * sessions per scope, and cleanup after the registry grace window.
 */
import React from "react";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFluxyRoomSessionHandlesForTests } from "@fluxy-chat/core/room-session-handle";
import {
  FLUXY_USE_CHAT_PARITY_ACTIONS,
  FLUXY_USE_CHAT_PARITY_STATE_KEYS,
} from "@fluxy-chat/core/room-store";

interface FakeConnection {
  options: Record<string, unknown> & {
    onStatusChange?: (status: string) => void;
  };
  listeners: Array<(event: never) => void>;
  connect: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  sendJson: ReturnType<typeof vi.fn>;
  reconnectWithFreshCredentials: ReturnType<typeof vi.fn>;
  addEventListener(type: string, listener: (event: never) => void): void;
  onAnyEvent(listener: (event: never) => void): void;
  onServerEvent(listener: (event: never) => void): void;
  noteStreamOffset(messageId: number, offset: number): void;
  clearStreamOffset(messageId: number): void;
  getScheduledReconnectDelayMs(): number;
  dispatch(event: unknown): void;
  setStatus(status: string): void;
  readonly reconnectAttempts: number;
}

function createFakeConnection(): FakeConnection {
  const listeners: Array<(event: never) => void> = [];
  const conn: FakeConnection = {
    options: {},
    listeners,
    connect: vi.fn(),
    close: vi.fn(),
    sendJson: vi.fn(),
    reconnectWithFreshCredentials: vi.fn(),
    addEventListener(_type, listener) {
      listeners.push(listener);
    },
    onAnyEvent() {},
    onServerEvent() {},
    noteStreamOffset() {},
    clearStreamOffset() {},
    getScheduledReconnectDelayMs: () => 0,
    dispatch(event) {
      for (const listener of listeners) listener(event as never);
    },
    setStatus(status) {
      conn.options.onStatusChange?.(status);
    },
    get reconnectAttempts() {
      return 0;
    },
  };
  return conn;
}

interface FakeClient {
  userId: string;
  token: string;
  lastFetchReactions: Record<number, Record<string, number>>;
  connection: FakeConnection;
  isAuthenticated: () => boolean;
  resolveToken: ReturnType<typeof vi.fn>;
  getFeatureFlags: ReturnType<typeof vi.fn>;
  fetchMessages: ReturnType<typeof vi.fn>;
  fetchMessageCrdtSnapshot: ReturnType<typeof vi.fn>;
  createMessage: ReturnType<typeof vi.fn>;
  sendReactionRest: ReturnType<typeof vi.fn>;
  editMessageRest: ReturnType<typeof vi.fn>;
  markReadRest: ReturnType<typeof vi.fn>;
  connectRoom: ReturnType<typeof vi.fn>;
  connectSSE: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

function createFakeClient(userId = "user-1"): FakeClient {
  const connection = createFakeConnection();
  const client: FakeClient = {
    userId,
    token: "test-token",
    lastFetchReactions: {},
    connection,
    isAuthenticated: () => true,
    resolveToken: vi.fn(async () => "test-token"),
    getFeatureFlags: vi.fn(async () => ({})),
    fetchMessages: vi.fn(async () => []),
    fetchMessageCrdtSnapshot: vi.fn(async () => null),
    createMessage: vi.fn(
      async (
        roomId: string,
        content: string,
        replyTo?: number | null,
        _attachments?: unknown,
        clientMessageId?: string,
      ) => ({
        id: 42,
        roomId,
        userId,
        content,
        createdAt: "2026-01-01T00:00:00.000Z",
        parentId: replyTo ?? null,
        clientMessageId,
      }),
    ),
    sendReactionRest: vi.fn(async () => ({})),
    editMessageRest: vi.fn(async () => ({})),
    markReadRest: vi.fn(async () => ({})),
    connectRoom: vi.fn((_roomId: string, options?: FakeConnection["options"]) => {
      connection.options = options ?? {};
      return connection;
    }),
    connectSSE: vi.fn(() => null),
    close: vi.fn(),
  };
  return client;
}

const { providerClients, providerClientArgs } = vi.hoisted(() => ({
  providerClients: [] as Array<Record<string, unknown>>,
  providerClientArgs: [] as Array<Record<string, unknown>>,
}));

vi.mock("@fluxy-chat/core/client", () => ({
  FluxyChatClient: function MockFluxyChatClient(this: Record<string, unknown>, args: Record<string, unknown>) {
    providerClientArgs.push(args);
    const connection = {
      options: {} as Record<string, unknown>,
      listeners: [] as Array<(event: never) => void>,
      connect: vi.fn(),
      close: vi.fn(),
      sendJson: vi.fn(),
      reconnectWithFreshCredentials: vi.fn(),
      addEventListener(_t: string, l: (e: never) => void) {
        (connection.listeners as Array<(e: never) => void>).push(l);
      },
      onAnyEvent() {},
      onServerEvent() {},
      noteStreamOffset() {},
      clearStreamOffset() {},
      getScheduledReconnectDelayMs: () => 0,
      reconnectAttempts: 0,
    };
    const client: Record<string, unknown> = {
      connection,
      userId: String(args?.userId ?? "guest"),
      token: (args?.token as string | undefined) ?? null,
      isAuthenticated: () => true,
      resolveToken: vi.fn(async () => "guest-jwt-token"),
      getFeatureFlags: vi.fn(async () => ({})),
      fetchMessages: vi.fn(async () => []),
      fetchMessageCrdtSnapshot: vi.fn(async () => null),
      createMessage: vi.fn(async () => null),
      connectRoom: vi.fn((_roomId: string, options?: Record<string, unknown>) => {
        connection.options = options ?? {};
        return connection;
      }),
      connectSSE: vi.fn(() => null),
      close: vi.fn(),
    };
    providerClients.push(client);
    Object.assign(this, client);
    return client;
  },
}));

import { FluxyRealtimeProvider } from "./realtime-provider";
import { useChat } from "./use-chat";
import { useFluxyChatOptional } from "./use-fluxy-chat";

type UseChatResult = ReturnType<typeof useChat>;
let latest: UseChatResult | null = null;

function Probe({ roomId }: { roomId: string }) {
  latest = useChat({ roomId });
  return null;
}

beforeEach(() => {
  providerClients.length = 0;
  providerClientArgs.length = 0;
});

afterEach(() => {
  cleanup();
  resetFluxyRoomSessionHandlesForTests();
  latest = null;
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("useChat behavior (shared core session)", () => {
  it("consumes the client from FluxyRealtimeProvider and loads history", async () => {
    render(
      <FluxyRealtimeProvider
        workerUrl="https://worker.example"
        authTokenProvider={() => "test-token"}
        userId="user-1"
      >
        <Probe roomId="room-provider" />
      </FluxyRealtimeProvider>,
    );
    await waitFor(() => expect(providerClients.length).toBeGreaterThan(0));
    const client = providerClients[0] as unknown as FakeClient;
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalled());
    expect(client.connectRoom).toHaveBeenCalledWith("room-provider", expect.anything());
    expect(client.fetchMessages).toHaveBeenCalledWith("room-provider", { limit: 50 });
    expect(latest?.connectionStatus).toBeDefined();
  });

  it("mints a guest session from publishableKey only", async () => {
    let ctxClient: unknown = null;
    function GuestProbe() {
      ctxClient = useFluxyChatOptional()?.client ?? null;
      return null;
    }
    render(
      <FluxyRealtimeProvider workerUrl="https://worker.example" publishableKey="pk_test_123">
        <GuestProbe />
      </FluxyRealtimeProvider>,
    );
    await waitFor(() => expect(providerClientArgs.length).toBeGreaterThan(0));
    expect(providerClientArgs[0]).toMatchObject({ publishableKey: "pk_test_123" });
    const guest = providerClients[0] as unknown as FakeClient;
    await waitFor(() => expect(guest.resolveToken).toHaveBeenCalled());
    await waitFor(() => expect(ctxClient).toBe(guest));
  });

  it("closes provider clients on unmount", async () => {
    const view = render(
      <FluxyRealtimeProvider
        workerUrl="https://worker.example"
        authTokenProvider={() => "test-token"}
        userId="user-1"
      >
        <Probe roomId="room-cleanup-provider" />
      </FluxyRealtimeProvider>,
    );
    await waitFor(() => expect(providerClients.length).toBeGreaterThan(0));
    const client = providerClients[0] as unknown as FakeClient;
    view.unmount();
    expect(client.close).toHaveBeenCalled();
  });

  it("prefers an explicit client over the provider (single session, no double connect)", async () => {
    const explicit = createFakeClient("user-2");
    function ExplicitProbe() {
      latest = useChat({ roomId: "room-explicit", client: explicit as never });
      return null;
    }
    render(
      <FluxyRealtimeProvider
        workerUrl="https://worker.example"
        authTokenProvider={() => "test-token"}
        userId="user-1"
      >
        <ExplicitProbe />
      </FluxyRealtimeProvider>,
    );
    await waitFor(() => expect(explicit.connectRoom).toHaveBeenCalledTimes(1));
    expect(explicit.connectRoom).toHaveBeenCalledWith("room-explicit", expect.anything());
    for (const p of providerClients as unknown as FakeClient[]) {
      expect(p.connectRoom).not.toHaveBeenCalled();
    }
    expect(latest).not.toBeNull();
  });

  it("shares one session for two hooks on the same provider scope", async () => {
    const client = createFakeClient();
    const first = renderHook(() =>
      useChat({ roomId: "room-shared", client: client as never, sessionScope: "shared-test" }),
    );
    const second = renderHook(() =>
      useChat({ roomId: "room-shared", client: client as never, sessionScope: "shared-test" }),
    );
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalledTimes(1));
    first.unmount();
    second.unmount();
  });

  it("reports reconnect status transitions from the connection", async () => {
    const client = createFakeClient();
    const { result } = renderHook(() =>
      useChat({ roomId: "room-reconnect", client: client as never, sessionScope: "reconnect-test" }),
    );
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalled());
    act(() => client.connection.setStatus("connected"));
    expect(result.current.connected).toBe(true);
    expect(result.current.connectionStatus).toBe("connected");
    act(() => client.connection.setStatus("reconnecting"));
    expect(result.current.connected).toBe(false);
    expect(result.current.connectionStatus).toBe("reconnecting");
  });

  it("wires actions: sendMessage ack, setTyping, reaction frames", async () => {
    const client = createFakeClient();
    const { result } = renderHook(() =>
      useChat({ roomId: "room-actions", client: client as never, sessionScope: "actions-test" }),
    );
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalled());
    act(() => client.connection.setStatus("connected"));

    act(() => {
      result.current.sendMessage("hello rn");
    });
    await waitFor(() => expect(client.createMessage).toHaveBeenCalled());
    await waitFor(() => expect(result.current.messages.some((m) => m.id === 42)).toBe(true));

    act(() => {
      result.current.setTyping(true);
    });
    expect(client.connection.sendJson).toHaveBeenCalledWith(
      expect.objectContaining({ type: "typing", isTyping: true }),
    );

    act(() => {
      result.current.sendReaction(42, "👍");
    });
    // Authenticated clients persist reactions via REST (WS is the fallback).
    expect(client.sendReactionRest).toHaveBeenCalledWith(42, "👍", "add");
  });

  it("keeps connection state on the store after unmount grace (cleanup closes socket)", async () => {
    const client = createFakeClient();
    const { unmount } = renderHook(() =>
      useChat({ roomId: "room-unmount", client: client as never, sessionScope: "unmount-test" }),
    );
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalled());
    vi.useFakeTimers();
    unmount();
    // Registry grace: socket stays open during the window, closes after.
    expect(client.connection.close).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(3001);
    });
    expect(client.connection.close).toHaveBeenCalled();
  });

  it("exposes the full 1.x result surface (old keys kept, web keys added)", async () => {
    const client = createFakeClient();
    const { result } = renderHook(() =>
      useChat({ roomId: "room-surface", client: client as never, sessionScope: "surface-test" }),
    );
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalled());
    const expectedKeys = [
      // RN 1.x keys
      "messages", "hasMore", "isLoadingMore", "online", "typingUsers", "connected",
      "connectionStatus", "connectionState", "syncStatus", "pendingOutboxCount",
      "agentTyping", "reactions", "sendMessage", "loadMore", "loadHistory", "setTyping",
      "editMessage", "sendReaction", "sendReadReceipt", "deleteMessage",
      // added web-parity keys
      "historyLoaded", "loadLive", "live", "typingByThread", "typingIntents", "seenBy",
      "onlineUsers", "reconnectAttempt", "connectionError", "connectionErrorInfo",
      "pendingMessages", "failedMessages", "retryMessage", "typingAgentId", "agentStatuses",
      "invokeAgent", "stopAgentStream", "sendRoomReaction", "store",
    ];
    for (const key of expectedKeys) {
      expect(result.current, key).toHaveProperty(key);
    }
    expect(result.current.syncStatus).toBeDefined();
    expect(typeof result.current.invokeAgent).toBe("function");
    expect(typeof result.current.stopAgentStream).toBe("function");
  });

  it("exposes the full core-parity action surface (shared-core plan §4 rows 1-8)", async () => {
    const client = createFakeClient();
    const { result } = renderHook(() =>
      useChat({ roomId: "room-parity", client: client as never, sessionScope: "parity-test" }),
    );
    await waitFor(() => expect(client.connectRoom).toHaveBeenCalled());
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
  });
});
