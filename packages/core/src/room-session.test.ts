import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { FluxyChatClient } from "./client";
import { createFluxyRoomSession } from "./room-session";
import type { FluxyChatEvent, FluxyChatMessage } from "./client";
import type { FluxyChatRoomConnection } from "./client";
import type { ConfidentialRoomClient } from "./confidential-room";

type MessageListener = (event: FluxyChatEvent) => void;

function makeFakeConnection() {
  const listeners: MessageListener[] = [];
  const anyListeners: Array<(event: FluxyChatEvent) => void> = [];
  const connection = {
    listeners,
    anyListeners,
    addEventListener(_type: "message", listener: MessageListener) {
      listeners.push(listener);
    },
    onAnyEvent(listener: (event: FluxyChatEvent) => void) {
      anyListeners.push(listener);
    },
    removeEventListener() {
      /* noop */
    },
    connect: vi.fn(),
    close: vi.fn(),
    sendJson: vi.fn(),
    get reconnectAttempts() {
      return 0;
    },
    getScheduledReconnectDelayMs() {
      return 0;
    },
  } as unknown as FluxyChatRoomConnection & {
    listeners: MessageListener[];
    anyListeners: Array<(event: FluxyChatEvent) => void>;
  };
  return connection;
}

describe("room-session message_updated (P12-B UI)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("patches the matching voice message in the store when message_updated arrives", async () => {
    const baseUrl = "http://127.0.0.1:8787";
    const client = new FluxyChatClient({ baseUrl, userId: "alice", token: "jwt_abc" });
    const fake = makeFakeConnection();
    const connectRoomSpy = vi
      .spyOn(client, "connectRoom")
      .mockReturnValue(fake as unknown as FluxyChatRoomConnection);

    const createdAt = "2026-06-05T10:00:00.000Z";
    const initial: FluxyChatMessage[] = [
      {
        id: 99,
        roomId: "lobby",
        userId: "alice",
        content: "",
        createdAt,
        kind: "voice",
        audioUrl: "/attachments/voice/p/l/99.webm",
        audioMimeType: "audio/webm",
        audioSizeBytes: 1234,
        durationMs: 4200,
        transcription: null,
        transcriptionStatus: "pending",
      },
    ];
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: initial }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
    });

    // Wait for the initial REST history to land
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.getState().messages[0]?.transcriptionStatus).toBe("pending");
    expect(store.getState().messages[0]?.transcription).toBeNull();

    // The session should have called connectRoom exactly once
    expect(connectRoomSpy).toHaveBeenCalledTimes(1);

    // Feed the message_updated event through the captured listener
    const event: FluxyChatEvent = {
      type: "message_updated",
      id: 99,
      roomId: "lobby",
      kind: "voice",
      transcription: "hello from the transcription",
      transcriptionStatus: "done",
      transcriptionModel: "whisper-1",
    };
    for (const listener of fake.listeners) listener(event);

    const patched = store.getState().messages[0];
    expect(patched?.transcription).toBe("hello from the transcription");
    expect(patched?.transcriptionStatus).toBe("done");
    expect(patched?.audioUrl).toBe("/attachments/voice/p/l/99.webm");
    expect(patched?.durationMs).toBe(4200);

    stop();
  });

  it("records transcriptionStatus=failed without overwriting other voice fields", async () => {
    const baseUrl = "http://127.0.0.1:8787";
    const client = new FluxyChatClient({ baseUrl, userId: "alice", token: "jwt_abc" });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(
      fake as unknown as FluxyChatRoomConnection,
    );

    const createdAt = "2026-06-05T10:00:00.000Z";
    const initial: FluxyChatMessage[] = [
      {
        id: 7,
        roomId: "lobby",
        userId: "alice",
        content: "",
        createdAt,
        kind: "voice",
        audioUrl: "/attachments/voice/p/l/7.webm",
        audioMimeType: "audio/webm",
        audioSizeBytes: 500,
        durationMs: 1500,
        transcription: null,
        transcriptionStatus: "pending",
      },
    ];
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: initial }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    for (const listener of fake.listeners) {
      listener({
        type: "message_updated",
        id: 7,
        roomId: "lobby",
        kind: "voice",
        transcription: null,
        transcriptionStatus: "failed",
      });
    }

    const patched = store.getState().messages[0];
    expect(patched?.transcriptionStatus).toBe("failed");
    expect(patched?.transcription).toBeNull();
    expect(patched?.audioUrl).toBe("/attachments/voice/p/l/7.webm");
    expect(patched?.durationMs).toBe(1500);

    stop();
  });

  it("ignores message_updated for unknown ids (no spurious messages)", async () => {
    const baseUrl = "http://127.0.0.1:8787";
    const client = new FluxyChatClient({ baseUrl, userId: "alice", token: "jwt_abc" });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(
      fake as unknown as FluxyChatRoomConnection,
    );

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const before = store.getState().messages.length;
    for (const listener of fake.listeners) {
      listener({
        type: "message_updated",
        id: 9999,
        roomId: "lobby",
        kind: "voice",
        transcription: "spurious",
        transcriptionStatus: "done",
      });
    }
    expect(store.getState().messages.length).toBe(before);

    stop();
  });

  it("collects room_reaction bursts and discontinuity for ChatWindow", async () => {
    const client = new FluxyChatClient({
      baseUrl: "http://127.0.0.1:8787",
      userId: "alice",
      token: "jwt_abc",
    });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(fake as unknown as FluxyChatRoomConnection);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const listener of fake.listeners) {
      listener({ type: "room_reaction", userId: "bob", name: "👏", roomId: "lobby" });
      listener({
        type: "discontinuity",
        roomId: "lobby",
        code: 10200,
        expectedSeq: 2,
        receivedSeq: 9,
      });
    }
    expect(store.getState().roomReactions).toEqual([{ name: "👏", userId: "bob" }]);
    expect(store.getState().lastDiscontinuity?.message).toMatch(/expected 2 received 9/);
    store.getState().sendRoomReaction("🔥");
    expect(fake.sendJson).toHaveBeenCalledWith({ type: "room_reaction", name: "🔥" });
    stop();
  });

  it("uses platform visibility for readOn=visible instead of document", async () => {
    const client = new FluxyChatClient({
      baseUrl: "http://127.0.0.1:8787",
      userId: "alice",
      token: "jwt_abc",
    });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(fake as unknown as FluxyChatRoomConnection);
    const markReadSpy = vi.spyOn(client, "markReadRest").mockResolvedValue(undefined as never);
    const initial: FluxyChatMessage[] = [
      {
        id: 5,
        roomId: "lobby",
        userId: "bob",
        content: "hi",
        createdAt: "2026-06-05T10:00:00.000Z",
      },
    ];
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: initial }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    let hidden = true;
    const visibilityListeners = new Set<(hidden: boolean) => void>();
    const platform = {
      isHidden: () => hidden,
      onVisibilityChange: (listener: (hidden: boolean) => void) => {
        visibilityListeners.add(listener);
        return () => {
          visibilityListeners.delete(listener);
        };
      },
    };

    const { stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
      readOn: "visible",
      crdtMessageList: false,
      platform,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Hidden via platform: no auto read receipt yet.
    expect(markReadSpy).not.toHaveBeenCalled();
    expect(visibilityListeners.size).toBe(1);

    hidden = false;
    for (const listener of visibilityListeners) listener(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(markReadSpy).toHaveBeenCalledWith("lobby", 5);

    stop();
    expect(visibilityListeners.size).toBe(0);
  });

  it("derives agentStatuses from agentTyping, tool, approval and agentRun wire events", async () => {
    const client = new FluxyChatClient({
      baseUrl: "http://127.0.0.1:8787",
      userId: "alice",
      token: "jwt_abc",
    });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(fake as unknown as FluxyChatRoomConnection);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emit = (event: FluxyChatEvent) => {
      for (const listener of fake.listeners) listener(event);
    };

    emit({ type: "agentTyping", agentId: "bot_1", isTyping: true });
    expect(store.getState().agentStatuses.bot_1?.status).toBe("running");

    emit({
      type: "tool_call",
      runId: "run_1",
      agentId: "bot_1",
      toolCallId: "call_1",
      name: "search_docs",
    });
    expect(store.getState().agentStatuses.bot_1).toMatchObject({
      status: "running",
      runId: "run_1",
      currentTool: "search_docs",
    });

    emit({
      type: "approval_requested",
      runId: "run_1",
      agentId: "bot_1",
      approvalRequestId: "appr_1",
      toolCallId: "call_2",
      toolName: "refund_order",
    });
    expect(store.getState().agentStatuses.bot_1).toMatchObject({
      status: "waiting_approval",
      runId: "run_1",
      currentTool: "refund_order",
    });

    // approval_decision carries no agentId on the wire; the session resolves it by runId.
    emit({
      type: "approval_decision",
      approvalId: "appr_1",
      runId: "run_1",
      toolCallId: "call_2",
      status: "approved",
    });
    expect(store.getState().agentStatuses.bot_1).toMatchObject({
      status: "running",
      runId: "run_1",
    });
    expect(store.getState().agentStatuses.bot_1?.currentTool).toBeUndefined();

    // agentRun frames carry no agentId either; runId correlation attributes the failure.
    emit({
      type: "agentRun",
      run: {
        id: "run_1",
        status: "failed",
        error: "model_timeout",
        created_at: "2026-06-05T10:00:01.000Z",
      },
    });
    expect(store.getState().agentStatuses.bot_1?.status).toBe("error");
    expect(store.getState().agentStatuses.bot_1?.runId).toBeUndefined();
    expect(store.getState().lastAgentRun?.id).toBe("run_1");

    // agentTyping:false arrives after the failed run and must not erase the error.
    emit({ type: "agentTyping", agentId: "bot_1", isTyping: false });
    expect(store.getState().agentStatuses.bot_1?.status).toBe("error");

    // A plain run with no tool frames: the single active (typing) agent takes the completion.
    emit({ type: "agentTyping", agentId: "bot_2", isTyping: true });
    emit({
      type: "agentRun",
      run: { id: "run_2", status: "completed", created_at: "2026-06-05T10:00:02.000Z" },
    });
    expect(store.getState().agentStatuses.bot_2?.status).toBe("idle");
    emit({ type: "agentTyping", agentId: "bot_2", isTyping: false });
    expect(store.getState().agentStatuses.bot_2?.status).toBe("idle");

    stop();
  });

  it("attributes agentRun by explicit agentId without any tool frame (multi-agent)", async () => {
    const client = new FluxyChatClient({
      baseUrl: "http://127.0.0.1:8787",
      userId: "alice",
      token: "jwt_abc",
    });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(fake as unknown as FluxyChatRoomConnection);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emit = (event: FluxyChatEvent) => {
      for (const listener of fake.listeners) listener(event);
    };

    // Two agents active at once: the legacy heuristic could not choose.
    emit({ type: "agentTyping", agentId: "bot_1", isTyping: true });
    emit({ type: "agentTyping", agentId: "bot_2", isTyping: true });

    // Explicit identity inside the run payload attributes bot_2's failure,
    // even though no tool frame ever named bot_2's run.
    emit({
      type: "agentRun",
      run: {
        id: "run_9",
        status: "failed",
        agentId: "bot_2",
        agentHandle: "@reviewer",
        error: "model_timeout",
        created_at: "2026-06-05T10:00:03.000Z",
      },
    });
    expect(store.getState().agentStatuses.bot_2?.status).toBe("error");
    expect(store.getState().agentStatuses.bot_1?.status).toBe("running");

    // Frame-level agentId (Room DO stamp) attributes a run never seen before.
    emit({
      type: "agentRun",
      agentId: "bot_3",
      run: {
        id: "run_10",
        status: "completed",
        created_at: "2026-06-05T10:00:04.000Z",
      },
    });
    expect(store.getState().agentStatuses.bot_3?.status).toBe("idle");
    expect(store.getState().agentStatuses.bot_1?.status).toBe("running");

    stop();
  });

  it("seeds agentStatuses from the subscription_succeeded snapshot; newer live events win", async () => {
    const client = new FluxyChatClient({
      baseUrl: "http://127.0.0.1:8787",
      userId: "alice",
      token: "jwt_abc",
    });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(fake as unknown as FluxyChatRoomConnection);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const emit = (event: FluxyChatEvent) => {
      for (const listener of fake.listeners) listener(event);
    };
    const snapshot: FluxyChatEvent = {
      type: "subscription_succeeded",
      roomId: "lobby",
      subscriptionCount: 1,
      members: [],
      agentStatuses: {
        bot_1: { status: "idle", since: 1000, updatedAt: 1000 },
        bot_2: {
          status: "running",
          runId: "run_9",
          currentTool: "search_docs",
          since: 1000,
          updatedAt: 1000,
        },
        bot_3: { status: "error", updatedAt: 2000 },
      },
    };

    // Join after runs already happened: statuses come from the snapshot.
    emit(snapshot);
    expect(store.getState().agentStatuses.bot_1).toMatchObject({ status: "idle", since: 1000 });
    expect(store.getState().agentStatuses.bot_2).toMatchObject({
      status: "running",
      runId: "run_9",
      currentTool: "search_docs",
    });
    expect(store.getState().agentStatuses.bot_3).toMatchObject({ status: "error", since: 2000 });

    // A live event after the snapshot wins for that agent.
    emit({ type: "agentTyping", agentId: "bot_1", isTyping: true });
    expect(store.getState().agentStatuses.bot_1?.status).toBe("running");

    // Re-delivering the older snapshot (reconnect) must not overwrite live state.
    emit(snapshot);
    expect(store.getState().agentStatuses.bot_1?.status).toBe("running");

    emit({
      type: "agentRun",
      agentId: "bot_2",
      run: { id: "run_9", status: "failed", created_at: "2026-06-05T10:00:09.000Z" },
    });
    expect(store.getState().agentStatuses.bot_2?.status).toBe("error");

    stop();
  });
});

describe("room-session confidential rotation on member_removed", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setupSession({
    rotateEpoch,
    hasSecret = true,
  }: {
    rotateEpoch: ReturnType<typeof vi.fn>;
    hasSecret?: boolean;
  }) {
    const client = new FluxyChatClient({
      baseUrl: "http://127.0.0.1:8787",
      userId: "alice",
      token: "jwt_abc",
    });
    const fake = makeFakeConnection();
    vi.spyOn(client, "connectRoom").mockReturnValue(
      fake as unknown as FluxyChatRoomConnection,
    );
    vi.spyOn(client, "getRoomInfo").mockResolvedValue({ encryptionMode: "confidential" } as never);
    const confidential = {
      registerDevice: vi.fn(async () => {}),
      joinExisting: vi.fn(async () => {}),
      roomSecret: vi.fn(() => (hasSecret ? new Uint8Array(32) : undefined)),
      knownEpoch: vi.fn(() => 2),
      rotateEpoch,
      sealContent: vi.fn(async (content: string) => content),
      open: vi.fn(async (content: string) => content),
    } as unknown as ConfidentialRoomClient;
    const { store, stop } = createFluxyRoomSession({
      roomId: "lobby",
      client,
      replay: "connect",
      confidential,
    });
    const fire = (event: FluxyChatEvent) => {
      for (const listener of fake.listeners) listener(event);
    };
    return { fake, fire, store, stop };
  }

  it("presence member_left never rotates; member_removed rotates exactly once and ignores self-removal", async () => {
    let resolveRotate: (() => void) | null = null;
    const rotateEpoch = vi.fn(
      () =>
        new Promise<{ epoch: number; secret: Uint8Array }>((resolve) => {
          resolveRotate = () => resolve({ epoch: 3, secret: new Uint8Array(32) });
        }),
    );
    const { fire, stop } = setupSession({ rotateEpoch });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Presence leave / disconnect: no rotation, ever.
    fire({ type: "member_left", roomId: "lobby", userId: "bob" });
    expect(rotateEpoch).not.toHaveBeenCalled();

    // Self-removal: no rotation.
    fire({ type: "member_removed", roomId: "lobby", userId: "alice" });
    expect(rotateEpoch).not.toHaveBeenCalled();

    // Another member removed: exactly one rotation while in flight.
    fire({ type: "member_removed", roomId: "lobby", userId: "bob" });
    fire({ type: "member_removed", roomId: "lobby", userId: "bob" });
    expect(rotateEpoch).toHaveBeenCalledTimes(1);

    resolveRotate?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rotateEpoch).toHaveBeenCalledTimes(1);
    stop();
  });

  it("treats a 409 epoch_rollback race as benign and does not retry the same epoch", async () => {
    const rollback = Object.assign(new Error("epoch_rollback"), { status: 409 });
    const rotateEpoch = vi.fn(async () => {
      throw rollback;
    });
    const { fire, stop } = setupSession({ rotateEpoch });
    await new Promise((resolve) => setTimeout(resolve, 0));

    fire({ type: "member_removed", roomId: "lobby", userId: "bob" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    fire({ type: "member_removed", roomId: "lobby", userId: "carol" });

    expect(rotateEpoch).toHaveBeenCalledTimes(1);
    stop();
  });

  it("does not rotate when this device holds no room secret yet", async () => {
    const rotateEpoch = vi.fn(async () => ({ epoch: 3, secret: new Uint8Array(32) }));
    const { fire, stop } = setupSession({ rotateEpoch, hasSecret: false });
    await new Promise((resolve) => setTimeout(resolve, 0));

    fire({ type: "member_removed", roomId: "lobby", userId: "bob" });

    expect(rotateEpoch).not.toHaveBeenCalled();
    stop();
  });
});
