import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FluxyChatClient, type FluxyChatEvent, type FluxyChatRoomConnection } from "./client";
import {
  ConfidentialRoomClient,
  ConfidentialRoomError,
  buildConfidentialMessagePayload,
  createConfidentialRoom,
  parsePairingPayload,
  type ConfidentialWrapRecord,
} from "./confidential-room";
import { ConfidentialCryptoError } from "./confidential-crypto";
import { createFluxyRoomSession } from "./room-session";
import type { FluxyKeyValueStorage } from "./platform";

interface FakeDevice {
  userId: string;
  deviceId: string;
  signPublicKeySpki: string;
  wrapPublicKeySpki: string;
}

/** In-memory implementation of the fixed worker contract, behind global fetch. */
class FakeConfidentialServer {
  confidentialEnabled = true;
  rooms = new Map<string, { id: string; name: string; type: string; encryptionMode?: string }>();
  devices = new Map<string, FakeDevice[]>();
  epochs = new Map<string, Map<number, ConfidentialWrapRecord[]>>();
  latest = new Map<string, number | null>();
  sentContents: string[] = [];
  sentAttachments: unknown[] = [];
  private seq = 0;

  fetch = async (input: unknown, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const method = (init?.method ?? "GET").toUpperCase();
    const auth = init?.headers?.Authorization ?? "";
    const userId = auth.replace("Bearer jwt-", "") || "unknown";
    const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

    if (path === "/rooms" && method === "POST") {
      if (body.encryptionMode === "confidential" && !this.confidentialEnabled) {
        return json({ error: "confidential_rooms_disabled" }, 403);
      }
      const id = `room-${++this.seq}`;
      const room = {
        id,
        name: String(body.name ?? id),
        type: String(body.type ?? "group"),
        encryptionMode: body.encryptionMode as string | undefined,
      };
      this.rooms.set(id, room);
      this.devices.set(id, []);
      this.epochs.set(id, new Map());
      this.latest.set(id, null);
      return json({ room: { ...room, created_at: new Date().toISOString() } });
    }

    const infoMatch = path.match(/^\/rooms\/([^/]+)\/info$/);
    if (infoMatch && method === "GET") {
      const room = this.rooms.get(decodeURIComponent(infoMatch[1]));
      if (!room) return json({ error: "room_not_found" }, 404);
      return json({
        ok: true,
        room: {
          id: room.id,
          name: room.name,
          type: room.type,
          encryptionMode: room.encryptionMode,
          e2eEnabled: false,
        },
      });
    }

    const devicesMatch = path.match(/^\/rooms\/([^/]+)\/confidential\/devices$/);
    if (devicesMatch) {
      const roomId = decodeURIComponent(devicesMatch[1]);
      const list = this.devices.get(roomId) ?? [];
      if (method === "POST") {
        const record: FakeDevice = {
          userId,
          deviceId: String(body.deviceId),
          signPublicKeySpki: String(body.signPublicKeySpki),
          wrapPublicKeySpki: String(body.wrapPublicKeySpki),
        };
        const next = [
          ...list.filter((d) => !(d.userId === record.userId && d.deviceId === record.deviceId)),
          record,
        ];
        this.devices.set(roomId, next);
        return json({ ok: true });
      }
      return json({ devices: list });
    }

    const latestMatch = path.match(/^\/rooms\/([^/]+)\/confidential\/epochs\/latest$/);
    if (latestMatch && method === "GET") {
      return json({ epoch: this.latest.get(decodeURIComponent(latestMatch[1])) ?? null });
    }

    const appendMatch = path.match(/^\/rooms\/([^/]+)\/confidential\/epochs\/(\d+)\/wraps$/);
    if (appendMatch && method === "POST") {
      const roomId = decodeURIComponent(appendMatch[1]);
      const epoch = Number(appendMatch[2]);
      if (epoch !== (this.latest.get(roomId) ?? null)) return json({ error: "epoch_not_latest" }, 409);
      const peer = (this.devices.get(roomId) ?? []).find((d) => d.deviceId === String(body.deviceId));
      if (!peer) return json({ error: "recipient_device_not_registered" }, 400);
      const byEpoch = this.epochs.get(roomId) ?? new Map();
      const existing = (byEpoch.get(epoch) ?? []).filter(
        (w) => !(w.userId === peer.userId && w.deviceId === peer.deviceId),
      );
      existing.push({
        userId: peer.userId,
        deviceId: peer.deviceId,
        recipientFingerprint: String(body.recipientFingerprint),
        envelope: body.envelope as ConfidentialWrapRecord["envelope"],
      });
      byEpoch.set(epoch, existing);
      this.epochs.set(roomId, byEpoch);
      return json({ ok: true, epoch, recipientUserId: peer.userId, deviceId: peer.deviceId });
    }

    const wrapsMatch = path.match(/^\/rooms\/([^/]+)\/confidential\/epochs\/(\d+)\/wraps$/);
    if (wrapsMatch && method === "GET") {
      const roomId = decodeURIComponent(wrapsMatch[1]);
      const epoch = Number(wrapsMatch[2]);
      const wraps = (this.epochs.get(roomId)?.get(epoch) ?? []).filter((w) => w.userId === userId);
      return json({ wraps });
    }

    const epochsMatch = path.match(/^\/rooms\/([^/]+)\/confidential\/epochs$/);
    if (epochsMatch && method === "POST") {
      const roomId = decodeURIComponent(epochsMatch[1]);
      const epoch = Number(body.epoch);
      const latest = this.latest.get(roomId) ?? null;
      if (latest !== null && epoch <= latest) return json({ error: "epoch_rollback" }, 409);
      const byEpoch = this.epochs.get(roomId) ?? new Map();
      byEpoch.set(epoch, body.wraps as ConfidentialWrapRecord[]);
      this.epochs.set(roomId, byEpoch);
      this.latest.set(roomId, epoch);
      return json({ ok: true, epoch });
    }

    if (path === "/messages" && method === "POST") {
      this.sentContents.push(String(body.content ?? ""));
      this.sentAttachments.push(body.attachments ?? []);
      return json({
        message: {
          id: 1000 + this.sentContents.length,
          roomId: body.roomId,
          userId,
          content: body.content,
          clientMessageId: body.clientMessageId,
          createdAt: new Date().toISOString(),
        },
      });
    }

    if (path === "/api/messages" && method === "GET") {
      return json({ messages: [] });
    }

    return json({}, 200);
  };
}

function memoryStorage(): FluxyKeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => Promise.resolve(map.get(key) ?? null),
    setItem: (key, value) => {
      map.set(key, value);
      return Promise.resolve();
    },
    removeItem: (key) => {
      map.delete(key);
      return Promise.resolve();
    },
  };
}

function makeUser(server: FakeConfidentialServer, userId: string) {
  const storage = memoryStorage();
  const client = new FluxyChatClient({
    baseUrl: "http://127.0.0.1:8787",
    userId,
    token: `jwt-${userId}`,
  });
  const roomClientFor = (roomId: string) =>
    new ConfidentialRoomClient({ http: client, roomId, platform: { storage } });
  return { client, storage, roomClientFor };
}

async function expectRoomError(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ConfidentialRoomError);
  expect((error as ConfidentialRoomError).code).toBe(code);
}

describe("confidential room client (mock contract server)", () => {
  let server: FakeConfidentialServer;

  beforeEach(() => {
    server = new FakeConfidentialServer();
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("create -> wrap self -> seal/open roundtrip, then rotate lets a second member join and read", async () => {
    const alice = makeUser(server, "alice");
    const created = await createConfidentialRoom(
      alice.client,
      { name: "vault", type: "group" },
      { platform: { storage: alice.storage } },
    );
    expect(created.room.id).toBeTruthy();
    expect(created.epoch).toBe(1);
    expect(server.latest.get(created.room.id)).toBe(1);

    const sealedEpoch1 = await created.client.sealContent("first secret", "msg-1");
    expect(sealedEpoch1).not.toContain("first secret");
    await expect(created.client.open(sealedEpoch1)).resolves.toBe("first secret");

    // Bob registers his device but has no wrap for epoch 1 yet: fail closed.
    const bob = makeUser(server, "bob");
    const bobClient = bob.roomClientFor(created.room.id);
    await expectRoomError(bobClient.joinExisting(), "missing_wrap");

    // Alice rotates: epoch 2 wraps for every registered device, Bob included.
    const rotated = await created.client.rotateEpoch();
    expect(rotated.epoch).toBe(2);
    await expect(bobClient.joinExisting()).resolves.toMatchObject({ epoch: 2 });

    const sealedEpoch2 = await created.client.sealContent("second secret", "msg-2");
    await expect(bobClient.open(sealedEpoch2)).resolves.toBe("second secret");
  });

  it("pairing: a member appends a wrap for a new device of the same user, which then joins", async () => {
    const alice = makeUser(server, "alice");
    const created = await createConfidentialRoom(
      alice.client,
      { name: "vault", type: "group" },
      { platform: { storage: alice.storage } },
    );

    // Second device for alice: own storage, own seed/identity, no wrap yet.
    const aliceSecondDevice = makeUser(server, "alice");
    const newDevice = aliceSecondDevice.roomClientFor(created.room.id);
    await expectRoomError(newDevice.joinExisting(), "missing_wrap");

    // New device registers its public keys and shows a pairing payload; the
    // existing member parses it and appends a wrap for the current epoch.
    const payload = await newDevice.createPairingPayload();
    expect(payload.deviceId).toBeTruthy();
    expect(payload.wrapFingerprint).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const peer = parsePairingPayload(JSON.stringify(payload));
    const appended = await created.client.wrapCurrentSecretForDevice(peer);
    expect(appended).toMatchObject({ epoch: 1, recipientUserId: "alice", deviceId: payload.deviceId });

    // The new device now unwraps on join and can open messages.
    await expect(newDevice.joinExisting()).resolves.toMatchObject({ epoch: 1 });
    const sealed = await created.client.sealContent("paired hello", "msg-pair-1");
    await expect(newDevice.open(sealed)).resolves.toBe("paired hello");
  });

  it("tampered ciphertext fails closed with a typed crypto error", async () => {
    const alice = makeUser(server, "alice");
    const created = await createConfidentialRoom(
      alice.client,
      { name: "vault", type: "group" },
      { platform: { storage: alice.storage } },
    );
    const sealed = await created.client.sealContent("do not leak", "msg-1");
    const envelope = JSON.parse(sealed) as { c: string };
    envelope.c = (envelope.c[0] === "A" ? "B" : "A") + envelope.c.slice(1);
    const error = await created.client.open(JSON.stringify(envelope)).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConfidentialCryptoError);
  });

  it("non-envelope content is refused, never rendered as plaintext", async () => {
    const alice = makeUser(server, "alice");
    const created = await createConfidentialRoom(
      alice.client,
      { name: "vault", type: "group" },
      { platform: { storage: alice.storage } },
    );
    await expectRoomError(created.client.open("plain text"), "invalid_envelope");
  });

  it("403 on create surfaces as feature_disabled", async () => {
    server.confidentialEnabled = false;
    const alice = makeUser(server, "alice");
    await expectRoomError(
      createConfidentialRoom(alice.client, { name: "vault", type: "group" }, { platform: { storage: alice.storage } }),
      "feature_disabled",
    );
  });

  it("server epoch rollback is detected against the highest epoch seen", async () => {
    const alice = makeUser(server, "alice");
    const created = await createConfidentialRoom(
      alice.client,
      { name: "vault", type: "group" },
      { platform: { storage: alice.storage } },
    );
    await created.client.rotateEpoch(); // client has seen epoch 2
    server.latest.set(created.room.id, 1); // hostile rollback
    await expectRoomError(created.client.latestEpoch(), "rollback_detected");
  });
});

type MessageListener = (event: FluxyChatEvent) => void;

function makeFakeConnection() {
  const listeners: MessageListener[] = [];
  const connection = {
    listeners,
    addEventListener(_type: "message", listener: MessageListener) {
      listeners.push(listener);
    },
    onAnyEvent() {
      /* noop */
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
  } as unknown as FluxyChatRoomConnection & { listeners: MessageListener[] };
  return connection;
}

describe("room-session confidential integration", () => {
  let server: FakeConfidentialServer;

  beforeEach(() => {
    server = new FakeConfidentialServer();
    vi.stubGlobal("fetch", server.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("seals sends, opens sealed arrivals, and rejects plaintext arrivals", async () => {
    const alice = makeUser(server, "alice");
    const created = await createConfidentialRoom(
      alice.client,
      { name: "vault", type: "group" },
      { platform: { storage: alice.storage } },
    );

    const fake = makeFakeConnection();
    vi.spyOn(alice.client, "connectRoom").mockReturnValue(fake);
    const { store, stop } = createFluxyRoomSession({
      roomId: created.room.id,
      client: alice.client,
      confidential: created.client,
      replay: "connect",
    });

    // Outbound: wire content is a v2 envelope, never the plaintext.
    store.getState().sendMessage("top secret");
    await vi.waitFor(() => expect(server.sentContents.length).toBeGreaterThan(0));
    const wire = server.sentContents[server.sentContents.length - 1];
    expect(wire).not.toContain("top secret");
    expect(JSON.parse(wire).e2e).toBe(2);

    // Inbound plaintext in a confidential room: visible placeholder, no leak.
    const plainEvent: FluxyChatEvent = {
      type: "message",
      id: 42,
      roomId: created.room.id,
      userId: "alice",
      content: "leaked plaintext",
      createdAt: new Date().toISOString(),
      clientMessageId: "inbound-plain",
    } as FluxyChatEvent;
    for (const listener of fake.listeners) listener(plainEvent);
    await vi.waitFor(() => {
      const msg = store.getState().messages.find((m) => m.id === 42);
      expect(msg?.content).toBe("[Encrypted message could not be verified]");
    });

    // Inbound sealed envelope opens to its plaintext.
    const sealed = await created.client.sealContent("sealed hello", "msg-inbound-2");
    const sealedEvent: FluxyChatEvent = {
      type: "message",
      id: 43,
      roomId: created.room.id,
      userId: "alice",
      content: sealed,
      createdAt: new Date().toISOString(),
      clientMessageId: "msg-inbound-2",
    } as FluxyChatEvent;
    for (const listener of fake.listeners) listener(sealedEvent);
    await vi.waitFor(() => {
      const msg = store.getState().messages.find((m) => m.id === 43);
      expect(msg?.content).toBe("sealed hello");
    });

    stop();
  });

  it("sends encrypted attachments inside the sealed payload only, and opens them on receipt", async () => {
    const alice = makeUser(server, "alice");
    const created = await createConfidentialRoom(
      alice.client,
      { name: "vault", type: "group" },
      { platform: { storage: alice.storage } },
    );
    const fake = makeFakeConnection();
    vi.spyOn(alice.client, "connectRoom").mockReturnValue(fake);
    const { store, stop } = createFluxyRoomSession({
      roomId: created.room.id,
      client: alice.client,
      confidential: created.client,
      replay: "connect",
    });

    // Sender side: encrypt bytes, wrap the file key for the storage locator
    // the upload endpoint will return, then send via the session.
    const fileBytes = new TextEncoder().encode("quarterly numbers (secret)");
    const fileId = "http://127.0.0.1:8787/attachments/proj-1/alice/2026_encrypted.bin";
    const { fileKey, blob } = await created.client.encryptAttachmentBytes(fileBytes);
    expect(new TextDecoder().decode(blob)).not.toContain("quarterly numbers");
    const keyWrap = await created.client.wrapAttachmentKey(fileKey, fileId);

    store.getState().sendMessage("see attached", null, [
      {
        kind: "file",
        url: fileId,
        name: "numbers-2026.txt",
        sizeBytes: fileBytes.length,
        contentType: "text/plain",
        confidential: { keyWrap },
      },
    ]);
    await vi.waitFor(() => expect(server.sentContents.length).toBeGreaterThan(0));
    const wire = server.sentContents[server.sentContents.length - 1];
    // Envelope only: no plaintext text, filename or file bytes on the wire,
    // and no server-side attachment metadata at all.
    expect(JSON.parse(wire).e2e).toBe(2);
    expect(wire).not.toContain("see attached");
    expect(wire).not.toContain("numbers-2026");
    expect(wire).not.toContain("quarterly numbers");
    expect(server.sentAttachments[server.sentAttachments.length - 1] ?? []).toHaveLength(0);

    // Receiver side: a sealed payload payload opens to text + attachments,
    // and the blob decrypts with the unwrapped file key.
    const sealed = await created.client.sealContent(
      buildConfidentialMessagePayload("doc inside", [
        { fileId, name: "numbers-2026.txt", size: fileBytes.length, mime: "text/plain", keyWrap },
      ]),
      "msg-att-inbound",
    );
    const sealedEvent: FluxyChatEvent = {
      type: "message",
      id: 44,
      roomId: created.room.id,
      userId: "alice",
      content: sealed,
      createdAt: new Date().toISOString(),
      clientMessageId: "msg-att-inbound",
    } as FluxyChatEvent;
    for (const listener of fake.listeners) listener(sealedEvent);
    await vi.waitFor(() => {
      const msg = store.getState().messages.find((m) => m.id === 44);
      expect(msg?.content).toBe("doc inside");
      expect(msg?.attachments).toHaveLength(1);
      expect(msg?.attachments?.[0].name).toBe("numbers-2026.txt");
      expect(msg?.attachments?.[0].confidential?.keyWrap).toBe(keyWrap);
    });
    const opened = await created.client.decryptAttachmentBytes(keyWrap, fileId, blob);
    expect(opened).toEqual(fileBytes);

    stop();
  });

  it("normal rooms without a confidential client still send plaintext (unchanged flow)", async () => {
    const alice = makeUser(server, "alice");
    const room = await alice.client.createRoom({ name: "plain", type: "group" });
    const fake = makeFakeConnection();
    vi.spyOn(alice.client, "connectRoom").mockReturnValue(fake);
    const { store, stop } = createFluxyRoomSession({
      roomId: room.id,
      client: alice.client,
      replay: "connect",
    });
    store.getState().sendMessage("hello plain");
    await vi.waitFor(() => expect(server.sentContents.length).toBeGreaterThan(0));
    expect(server.sentContents[server.sentContents.length - 1]).toBe("hello plain");
    stop();
  });
});
