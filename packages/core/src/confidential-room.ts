import {
  ConfidentialCryptoError,
  base64UrlDecode,
  base64UrlEncode,
  decryptFileBytes,
  encryptFileBytes,
  fileKeyWrapEpoch,
  fingerprintForSpki,
  generateFileKey,
  generateIdentityFromSeed,
  generateRoomSecret,
  openMessage,
  sealMessage,
  unwrapFileKey,
  unwrapRoomSecret,
  wrapFileKeyWithRoomSecret,
  wrapRoomSecret,
  type ConfidentialCryptoOptions,
  type ConfidentialIdentity,
  type ConfidentialMessageEnvelope,
  type ConfidentialWrapEnvelope,
} from "./confidential-crypto";
import { resolvePlatform, type FluxyPlatform } from "./platform";

/**
 * Confidential-room client orchestration (MVP): identity from a locally
 * persisted seed, device registration, signed epoch key distribution, and
 * fail-closed seal/open on top of the spike primitives in
 * `confidential-crypto.ts`. Design: docs/audits/e2ee-confidential-rooms-design.md.
 *
 * MVP simplification (declared): the 32-byte seed is generated once and kept
 * in platform storage on this device. No seed phrase or passphrase yet.
 * Phase 2 hook: seed-phrase import and device pairing replace the body of
 * `loadOrCreateConfidentialSeed` (same storage key, same derived identity);
 * callers of this module do not change.
 */

export const CONFIDENTIAL_SEED_STORAGE_KEY = "fluxychat.confidential.seed.v1";
const CONFIDENTIAL_DEVICE_STORAGE_KEY = "fluxychat.confidential.device.v1";

export type ConfidentialRoomErrorCode =
  | "missing_wrap"
  | "rollback_detected"
  | "feature_disabled"
  | "no_room_secret"
  | "invalid_envelope"
  | "invalid_seed"
  | "missing_storage"
  | "invalid_response"
  | "http_error";

/** Fail-closed client error: no plaintext is ever produced on these paths. */
export class ConfidentialRoomError extends Error {
  readonly code: ConfidentialRoomErrorCode;
  readonly status?: number;
  readonly cause?: unknown;

  constructor(code: ConfidentialRoomErrorCode, message: string, options?: { status?: number; cause?: unknown }) {
    super(message);
    this.name = "ConfidentialRoomError";
    this.code = code;
    this.status = options?.status;
    this.cause = options?.cause;
  }
}

export interface ConfidentialDeviceRecord {
  userId: string;
  deviceId: string;
  signPublicKeySpki: string;
  wrapPublicKeySpki: string;
}

export interface ConfidentialWrapRecord {
  userId: string;
  deviceId: string;
  recipientFingerprint: string;
  envelope: ConfidentialWrapEnvelope;
}

/** Narrow HTTP surface used by {@link ConfidentialRoomClient}; `FluxyChatClient` satisfies it. */
export interface ConfidentialRoomHttp {
  userId: string;
  createRoom(body: {
    name: string;
    type: string;
    id?: string;
    members?: { userId: string; role: string }[];
    encryptionMode?: string;
  }): Promise<{ id: string }>;
  registerConfidentialDevice(
    roomId: string,
    body: { deviceId: string; signPublicKeySpki: string; wrapPublicKeySpki: string },
  ): Promise<unknown>;
  listConfidentialDevices(roomId: string): Promise<ConfidentialDeviceRecord[]>;
  publishConfidentialEpoch(
    roomId: string,
    body: { epoch: number; wraps: ConfidentialWrapRecord[] },
  ): Promise<unknown>;
  getLatestConfidentialEpoch(roomId: string): Promise<number | null>;
  getConfidentialWraps(roomId: string, epoch: number): Promise<ConfidentialWrapRecord[]>;
  /**
   * Append one wrap for the current epoch to an already-registered member
   * device (`POST .../confidential/epochs/:epoch/wraps`). Server stores the
   * envelope opaquely; only room members may append, only for the latest
   * epoch. Optional on older transports: pairing fails closed without it.
   */
  appendConfidentialWrap?(
    roomId: string,
    epoch: number,
    body: { deviceId: string; recipientFingerprint: string; envelope: ConfidentialWrapEnvelope },
  ): Promise<unknown>;
}

export interface ConfidentialRoomClientOptions {
  http: ConfidentialRoomHttp;
  roomId: string;
  /** Current user id; defaults to `http.userId`. */
  currentUserId?: string;
  /** Stable device id for this install; persisted in platform storage when omitted. */
  deviceId?: string;
  platform?: FluxyPlatform;
  cryptoOptions?: ConfidentialCryptoOptions;
}

function roomFail(code: ConfidentialRoomErrorCode, message: string, cause?: unknown): never {
  throw new ConfidentialRoomError(code, message, cause !== undefined ? { cause } : undefined);
}

function httpStatusOf(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === "number" ? status : undefined;
  }
  return undefined;
}

/** Map transport failures to typed room errors (403 gated off, 409 rollback). */
function mapHttpError(error: unknown, operation: string): never {
  if (error instanceof ConfidentialRoomError) throw error;
  const status = httpStatusOf(error);
  if (status === 403) {
    throw new ConfidentialRoomError(
      "feature_disabled",
      `${operation} was refused: confidential rooms are not enabled for this project (403).`,
      { status, cause: error },
    );
  }
  if (status === 409) {
    throw new ConfidentialRoomError(
      "rollback_detected",
      `${operation} was refused: the server already holds a newer confidential epoch (409).`,
      { status, cause: error },
    );
  }
  throw new ConfidentialRoomError(
    "http_error",
    `${operation} failed${status ? ` (HTTP ${status})` : ""}.`,
    { status, cause: error },
  );
}

/**
 * Load the persisted seed, or generate and persist one on first use.
 * Phase 2 replaces this body with seed-phrase import / pairing transfer;
 * the storage key and the derived identity stay the same.
 */
export async function loadOrCreateConfidentialSeed(
  platform?: FluxyPlatform,
): Promise<Uint8Array> {
  const resolved = resolvePlatform(platform ?? {});
  const storage = resolved.storage;
  if (!storage) {
    roomFail(
      "missing_storage",
      "No platform storage available to persist the confidential seed; pass FluxyPlatform.storage.",
    );
  }
  const existing = await storage!.getItem(CONFIDENTIAL_SEED_STORAGE_KEY);
  if (existing) {
    let seed: Uint8Array;
    try {
      seed = base64UrlDecode(existing, "invalid_seed");
    } catch (error) {
      throw new ConfidentialRoomError(
        "invalid_seed",
        "Persisted confidential seed is not valid base64url; refusing to overwrite it.",
        { cause: error },
      );
    }
    if (seed.byteLength !== 32) {
      roomFail("invalid_seed", "Persisted confidential seed must be 32 bytes; refusing to overwrite it.");
    }
    return seed;
  }
  const seed = generateRoomSecret({ platform: resolved });
  await storage!.setItem(CONFIDENTIAL_SEED_STORAGE_KEY, base64UrlEncode(seed));
  return seed;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function strField(record: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return "";
}

/** Normalize device records from `GET /rooms/:id/confidential/devices` (camelCase or snake_case). */
export function normalizeConfidentialDevices(raw: unknown): ConfidentialDeviceRecord[] {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(asRecord(raw).devices)
      ? (asRecord(raw).devices as unknown[])
      : [];
  const out: ConfidentialDeviceRecord[] = [];
  for (const item of list) {
    const record = asRecord(item);
    const deviceId = strField(record, "deviceId", "device_id", "id");
    const signPublicKeySpki = strField(record, "signPublicKeySpki", "sign_public_key_spki");
    const wrapPublicKeySpki = strField(record, "wrapPublicKeySpki", "wrap_public_key_spki");
    if (!deviceId || !signPublicKeySpki || !wrapPublicKeySpki) continue;
    out.push({
      userId: strField(record, "userId", "user_id"),
      deviceId,
      signPublicKeySpki,
      wrapPublicKeySpki,
    });
  }
  return out;
}

/** Normalize wrap records from `GET /rooms/:id/confidential/epochs/:epoch/wraps`. */
export function normalizeConfidentialWraps(raw: unknown): ConfidentialWrapRecord[] {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(asRecord(raw).wraps)
      ? (asRecord(raw).wraps as unknown[])
      : Array.isArray(asRecord(raw).data)
        ? (asRecord(raw).data as unknown[])
        : [];
  const out: ConfidentialWrapRecord[] = [];
  for (const item of list) {
    const record = asRecord(item);
    const envelopeCandidate = record.envelope && typeof record.envelope === "object"
      ? (record.envelope as Record<string, unknown>)
      : record;
    if (typeof envelopeCandidate.ephemeralPublicKey !== "string") continue;
    const envelope = envelopeCandidate as unknown as ConfidentialWrapEnvelope;
    out.push({
      userId: strField(record, "userId", "user_id") || strField(envelopeCandidate, "userId", "user_id"),
      deviceId: strField(record, "deviceId", "device_id") || envelope.fromDeviceId || "",
      recipientFingerprint:
        strField(record, "recipientFingerprint", "recipient_fingerprint") || envelope.recipientFingerprint || "",
      envelope,
    });
  }
  return out;
}

/**
 * JSON a new device shows so an existing member can wrap the current epoch
 * secret for it. Public keys only: it carries no secret and is safe to
 * forward over any channel, but the member should still confirm the device
 * id / fingerprint with the device owner out of band before wrapping (the
 * server cannot tell a genuine new device from an attacker's registration).
 */
export interface ConfidentialPairingPayload {
  v: 1;
  roomId: string;
  userId: string;
  deviceId: string;
  signPublicKeySpki: string;
  wrapPublicKeySpki: string;
  /** Fingerprint of the wrapping (ECDH) public key; wraps are bound to it. */
  wrapFingerprint: string;
  /** Fingerprint of the signing (Ed25519) public key, for display. */
  fingerprint: string;
}

/** Parse a pairing payload (JSON string or object) into the peer device record. */
export function parsePairingPayload(payload: string | unknown): ConfidentialDeviceRecord {
  let record: Record<string, unknown>;
  if (typeof payload === "string") {
    try {
      const parsed = JSON.parse(payload) as unknown;
      record = asRecord(parsed);
    } catch (error) {
      roomFail("invalid_response", "Pairing payload is not valid JSON.", error);
    }
  } else {
    record = asRecord(payload);
  }
  const deviceId = strField(record, "deviceId", "device_id");
  const signPublicKeySpki = strField(record, "signPublicKeySpki", "sign_public_key_spki", "signSpki");
  const wrapPublicKeySpki = strField(record, "wrapPublicKeySpki", "wrap_public_key_spki", "wrapSpki");
  if (!deviceId || !signPublicKeySpki || !wrapPublicKeySpki) {
    roomFail(
      "invalid_response",
      "Pairing payload must carry deviceId, signPublicKeySpki, and wrapPublicKeySpki.",
    );
  }
  return {
    userId: strField(record, "userId", "user_id"),
    deviceId: deviceId!,
    signPublicKeySpki: signPublicKeySpki!,
    wrapPublicKeySpki: wrapPublicKeySpki!,
  };
}

/** True when `content` parses as a confidential v2 message envelope. */
export function isConfidentialMessageEnvelope(content: string | null | undefined): boolean {
  if (!content || typeof content !== "string" || !content.startsWith('{"e2e":2')) return false;
  try {
    const parsed = JSON.parse(content) as ConfidentialMessageEnvelope;
    return parsed.e2e === 2 && parsed.v === 1 && typeof parsed.c === "string" && typeof parsed.sig === "string";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Encrypted attachments: the sealed message plaintext is a JSON payload
// `{text, attachments}` where each ref carries the storage locator (`fileId`,
// the uploaded blob URL), the original name/size/mime and `keyWrap` (the
// per-file key wrapped under the room secret). Name/size/mime never leave
// the envelope: the server only stores the ciphertext blob and the sealed
// message.
// ---------------------------------------------------------------------------

export interface ConfidentialAttachmentRef {
  fileId: string;
  name: string;
  size: number;
  mime: string;
  keyWrap: string;
}

export interface ConfidentialMessagePayload {
  text: string;
  attachments: ConfidentialAttachmentRef[];
}

/** Serialize the plaintext of a confidential message carrying attachments. */
export function buildConfidentialMessagePayload(
  text: string,
  attachments: ConfidentialAttachmentRef[],
): string {
  return JSON.stringify({ text, attachments });
}

/**
 * Parse a decrypted confidential plaintext as an attachment payload. Returns
 * `null` for ordinary text (including JSON that is not a well-formed payload
 * with at least one fully-shaped attachment ref).
 */
export function parseConfidentialMessagePayload(
  plaintext: string,
): ConfidentialMessagePayload | null {
  if (typeof plaintext !== "string" || !plaintext.startsWith("{")) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(plaintext);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.text !== "string") return null;
  if (!Array.isArray(record.attachments) || record.attachments.length === 0) return null;
  const attachments: ConfidentialAttachmentRef[] = [];
  for (const item of record.attachments) {
    if (typeof item !== "object" || item === null) return null;
    const ref = item as Record<string, unknown>;
    if (
      typeof ref.fileId !== "string" || ref.fileId.length === 0 ||
      typeof ref.name !== "string" || ref.name.length === 0 ||
      typeof ref.size !== "number" || !Number.isFinite(ref.size) || ref.size < 0 ||
      typeof ref.mime !== "string" || ref.mime.length === 0 ||
      typeof ref.keyWrap !== "string" || ref.keyWrap.length === 0
    ) {
      return null;
    }
    attachments.push({
      fileId: ref.fileId,
      name: ref.name,
      size: ref.size,
      mime: ref.mime,
      keyWrap: ref.keyWrap,
    });
  }
  return { text: record.text, attachments };
}

export class ConfidentialRoomClient {
  readonly roomId: string;
  readonly currentUserId: string;
  readonly deviceId: string;

  private readonly http: ConfidentialRoomHttp;
  private readonly platform?: FluxyPlatform;
  private readonly cryptoOptions?: ConfidentialCryptoOptions;
  private identityPromise: Promise<ConfidentialIdentity> | null = null;
  private deviceIdPromise: Promise<string> | null = null;
  private devicesCache: ConfidentialDeviceRecord[] | null = null;
  private readonly secrets = new Map<number, Uint8Array>();
  private maxEpochSeen: number | null = null;

  constructor(options: ConfidentialRoomClientOptions) {
    this.http = options.http;
    this.roomId = options.roomId;
    this.currentUserId = options.currentUserId ?? options.http.userId;
    this.deviceId = options.deviceId ?? "";
    this.platform = options.platform;
    this.cryptoOptions = options.cryptoOptions;
  }

  private cryptoOpts(): ConfidentialCryptoOptions | undefined {
    if (!this.platform && !this.cryptoOptions) return undefined;
    return {
      ...(this.cryptoOptions ?? {}),
      platform: this.cryptoOptions?.platform ?? this.platform,
    };
  }

  /** Deterministic identity from the persisted seed (cached per client). */
  identity(): Promise<ConfidentialIdentity> {
    this.identityPromise ??= (async () => {
      const seed = await loadOrCreateConfidentialSeed(this.platform);
      return generateIdentityFromSeed(seed, this.cryptoOpts());
    })();
    return this.identityPromise;
  }

  /** Short signing fingerprint shown for out-of-band verification. */
  async fingerprint(): Promise<string> {
    return (await this.identity()).fingerprint;
  }

  async resolvedDeviceId(): Promise<string> {
    if (this.deviceId) return this.deviceId;
    this.deviceIdPromise ??= (async () => {
      const resolved = resolvePlatform(this.platform ?? {});
      const storage = resolved.storage;
      if (storage) {
        const existing = await storage.getItem(CONFIDENTIAL_DEVICE_STORAGE_KEY);
        if (existing) return existing;
      }
      const generated =
        resolved.crypto?.randomUUID?.() ??
        `device-${base64UrlEncode(generateRoomSecret({ platform: resolved })).slice(0, 22)}`;
      if (storage) await storage.setItem(CONFIDENTIAL_DEVICE_STORAGE_KEY, generated);
      return generated;
    })();
    return this.deviceIdPromise;
  }

  /** Upsert this device's public keys for the room. */
  async registerDevice(): Promise<void> {
    const identity = await this.identity();
    const deviceId = await this.resolvedDeviceId();
    try {
      await this.http.registerConfidentialDevice(this.roomId, {
        deviceId,
        signPublicKeySpki: identity.signPublicKeySpki,
        wrapPublicKeySpki: identity.wrapPublicKeySpki,
      });
    } catch (error) {
      mapHttpError(error, "register confidential device");
    }
    this.devicesCache = null;
  }

  /** Member devices known to the server (directory for wrapping and signature checks). */
  async listDevices(forceRefresh = false): Promise<ConfidentialDeviceRecord[]> {
    if (this.devicesCache && !forceRefresh) return this.devicesCache;
    try {
      this.devicesCache = await this.http.listConfidentialDevices(this.roomId);
    } catch (error) {
      mapHttpError(error, "list confidential devices");
    }
    return this.devicesCache!;
  }

  /** Latest published epoch, with monotonic rollback detection against what this client has seen. */
  async latestEpoch(): Promise<number | null> {
    let epoch: number | null;
    try {
      epoch = await this.http.getLatestConfidentialEpoch(this.roomId);
    } catch (error) {
      return mapHttpError(error, "read latest confidential epoch");
    }
    if (epoch !== null) {
      if (typeof epoch !== "number" || !Number.isInteger(epoch) || epoch < 0) {
        roomFail("invalid_response", "Server returned an invalid confidential epoch.");
      }
      if (this.maxEpochSeen !== null && epoch < this.maxEpochSeen) {
        roomFail(
          "rollback_detected",
          `Server epoch ${epoch} is below the highest epoch already seen (${this.maxEpochSeen}); refusing to downgrade.`,
        );
      }
      this.maxEpochSeen = epoch;
    }
    return epoch;
  }

  /** Highest epoch this client has published or verified. */
  knownEpoch(): number | null {
    return this.maxEpochSeen;
  }

  /** Room secret held locally for an epoch, if this device has unwrapped one. */
  roomSecret(epoch?: number): Uint8Array | undefined {
    const target = epoch ?? this.maxEpochSeen ?? undefined;
    return target === undefined ? undefined : this.secrets.get(target);
  }

  private async wrapForDevices(
    secret: Uint8Array,
    epoch: number,
    devices: ConfidentialDeviceRecord[],
  ): Promise<ConfidentialWrapRecord[]> {
    const identity = await this.identity();
    const deviceId = await this.resolvedDeviceId();
    const roster = [...devices];
    if (!roster.some((d) => d.deviceId === deviceId && d.userId === this.currentUserId)) {
      roster.push({
        userId: this.currentUserId,
        deviceId,
        signPublicKeySpki: identity.signPublicKeySpki,
        wrapPublicKeySpki: identity.wrapPublicKeySpki,
      });
    }
    const wraps: ConfidentialWrapRecord[] = [];
    for (const device of roster) {
      const envelope = await wrapRoomSecret(secret, device.wrapPublicKeySpki, identity.signPrivateKey, {
        roomId: this.roomId,
        epoch,
        fromDeviceId: deviceId,
      }, this.cryptoOpts());
      wraps.push({
        userId: device.userId,
        deviceId: device.deviceId,
        recipientFingerprint: await fingerprintForSpki(device.wrapPublicKeySpki, this.cryptoOpts()),
        envelope,
      });
    }
    return wraps;
  }

  private async publishEpoch(epoch: number, secret: Uint8Array): Promise<void> {
    const devices = await this.listDevices(true);
    const wraps = await this.wrapForDevices(secret, epoch, devices);
    try {
      await this.http.publishConfidentialEpoch(this.roomId, { epoch, wraps });
    } catch (error) {
      mapHttpError(error, "publish confidential epoch");
    }
    this.secrets.set(epoch, Uint8Array.from(secret));
    this.maxEpochSeen = epoch;
  }

  /**
   * Bootstrap a freshly created confidential room: register this device,
   * generate the epoch 1 secret, wrap it for self (and any already
   * registered member devices), and publish it.
   */
  async bootstrapEpochOne(): Promise<{ epoch: 1; secret: Uint8Array }> {
    await this.registerDevice();
    const secret = generateRoomSecret(this.cryptoOpts());
    await this.publishEpoch(1, secret);
    return { epoch: 1, secret: Uint8Array.from(secret) };
  }

  /**
   * Join an existing confidential room as a current member: register this
   * device, fetch the latest epoch and this device's wrap, and unwrap it.
   *
   * MVP limit (declared): if no member has published a wrap for this device,
   * the join fails closed with `missing_wrap`. A current member can fix that
   * without a rotation by pairing this device
   * ({@link wrapCurrentSecretForDevice} appends a wrap for the current epoch),
   * or by rotating the epoch, which wraps for all registered devices.
   */
  async joinExisting(): Promise<{ epoch: number; secret: Uint8Array }> {
    await this.registerDevice();
    const identity = await this.identity();
    const deviceId = await this.resolvedDeviceId();
    const epoch = await this.latestEpoch();
    if (epoch === null) {
      roomFail(
        "missing_wrap",
        "This confidential room has no published epoch yet. Ask the creator to bootstrap it, then try again.",
      );
    }
    let wraps: ConfidentialWrapRecord[];
    try {
      wraps = await this.http.getConfidentialWraps(this.roomId, epoch!);
    } catch (error) {
      return mapHttpError(error, "fetch confidential epoch wraps");
    }
    const mine =
      wraps.find((w) => w.userId === this.currentUserId && w.deviceId === deviceId) ??
      wraps.find((w) => w.recipientFingerprint === identity.wrapFingerprint && w.userId === this.currentUserId) ??
      wraps.find((w) => w.recipientFingerprint === identity.wrapFingerprint);
    if (!mine) {
      roomFail(
        "missing_wrap",
        "No room key has been wrapped for this device yet. In this version a current member must rotate the epoch to wrap a key for you; until then this room stays unreadable on this device.",
      );
    }
    const devices = await this.listDevices(true);
    const signer =
      devices.find((d) => d.deviceId === mine!.envelope.fromDeviceId) ??
      (mine!.envelope.fromDeviceId === deviceId
        ? {
            userId: this.currentUserId,
            deviceId,
            signPublicKeySpki: identity.signPublicKeySpki,
            wrapPublicKeySpki: identity.wrapPublicKeySpki,
          }
        : undefined);
    if (!signer) {
      roomFail(
        "invalid_response",
        "Cannot verify the epoch wrap: the signing device is not in the member device directory.",
      );
    }
    const secret = await unwrapRoomSecret(
      mine!.envelope,
      identity.wrapPrivateKey,
      { roomId: this.roomId, epoch: epoch! },
      signer!.signPublicKeySpki,
      { ...(this.cryptoOpts() ?? {}), recipientPublicKey: identity.wrapPublicKey },
    );
    this.secrets.set(epoch!, Uint8Array.from(secret));
    return { epoch: epoch!, secret: Uint8Array.from(secret) };
  }

  /**
   * Rotate to a new epoch with a fresh secret, wrapped for every registered
   * member device. Requires holding the current epoch secret (join first).
   */
  async rotateEpoch(): Promise<{ epoch: number; secret: Uint8Array }> {
    const latest = await this.latestEpoch();
    if (latest === null || !this.secrets.has(latest)) {
      roomFail(
        "no_room_secret",
        "Cannot rotate: this device does not hold the current room secret. Join the room first.",
      );
    }
    await this.registerDevice();
    const secret = generateRoomSecret(this.cryptoOpts());
    const epoch = latest! + 1;
    await this.publishEpoch(epoch, secret);
    return { epoch, secret: Uint8Array.from(secret) };
  }

  /**
   * Build the pairing payload to forward to an existing member. With no
   * argument this device is the peer: it registers its public keys first
   * (devices endpoint), then describes itself. With a peer device record it
   * describes that peer instead (for symmetry with
   * {@link wrapCurrentSecretForDevice}); it does not register anything.
   */
  async createPairingPayload(peerDevice?: ConfidentialDeviceRecord): Promise<ConfidentialPairingPayload> {
    if (peerDevice) {
      if (!peerDevice.deviceId || !peerDevice.signPublicKeySpki || !peerDevice.wrapPublicKeySpki) {
        roomFail(
          "invalid_response",
          "Peer device must carry deviceId, signPublicKeySpki, and wrapPublicKeySpki.",
        );
      }
      return {
        v: 1,
        roomId: this.roomId,
        userId: peerDevice!.userId || this.currentUserId,
        deviceId: peerDevice!.deviceId,
        signPublicKeySpki: peerDevice!.signPublicKeySpki,
        wrapPublicKeySpki: peerDevice!.wrapPublicKeySpki,
        wrapFingerprint: await fingerprintForSpki(peerDevice!.wrapPublicKeySpki, this.cryptoOpts()),
        fingerprint: await fingerprintForSpki(peerDevice!.signPublicKeySpki, this.cryptoOpts()),
      };
    }
    await this.registerDevice();
    const identity = await this.identity();
    const deviceId = await this.resolvedDeviceId();
    return {
      v: 1,
      roomId: this.roomId,
      userId: this.currentUserId,
      deviceId,
      signPublicKeySpki: identity.signPublicKeySpki,
      wrapPublicKeySpki: identity.wrapPublicKeySpki,
      wrapFingerprint: identity.wrapFingerprint,
      fingerprint: identity.fingerprint,
    };
  }

  /**
   * Wrap the current epoch secret for a peer (new) device this member has
   * just paired with, and append it through the server. The peer device must
   * already be registered for a room member (no self-wrap for non-members);
   * the server enforces that plus "current epoch only" and stores the
   * envelope opaquely. This wraps the current epoch only: older epochs are
   * published by rotation, not by pairing. Until a member runs this (or
   * rotates), the new device keeps failing `joinExisting` with
   * `missing_wrap` and sees no history.
   */
  async wrapCurrentSecretForDevice(peerDevice: ConfidentialDeviceRecord): Promise<{
    epoch: number;
    recipientUserId: string;
    deviceId: string;
    recipientFingerprint: string;
    envelope: ConfidentialWrapEnvelope;
  }> {
    if (!peerDevice?.deviceId || !peerDevice.signPublicKeySpki || !peerDevice.wrapPublicKeySpki) {
      roomFail(
        "invalid_response",
        "Peer device must carry deviceId, signPublicKeySpki, and wrapPublicKeySpki.",
      );
    }
    if (typeof this.http.appendConfidentialWrap !== "function") {
      roomFail(
        "http_error",
        "This transport cannot append a confidential wrap, so device pairing is unavailable.",
      );
    }
    let epoch = await this.latestEpoch();
    if (epoch === null || !this.secrets.has(epoch)) {
      try {
        await this.joinExisting();
      } catch {
        /* fall through to the typed failure below */
      }
      epoch = this.maxEpochSeen;
    }
    const secret = epoch === null ? undefined : this.secrets.get(epoch);
    if (epoch === null || !secret) {
      roomFail(
        "no_room_secret",
        "Cannot pair a new device: this device holds no current room secret. Join the room first.",
      );
    }
    const identity = await this.identity();
    const fromDeviceId = await this.resolvedDeviceId();
    const recipientFingerprint = await fingerprintForSpki(peerDevice!.wrapPublicKeySpki, this.cryptoOpts());
    const envelope = await wrapRoomSecret(secret!, peerDevice!.wrapPublicKeySpki, identity.signPrivateKey, {
      roomId: this.roomId,
      epoch: epoch!,
      fromDeviceId,
    }, this.cryptoOpts());
    try {
      await this.http.appendConfidentialWrap!(this.roomId, epoch!, {
        deviceId: peerDevice!.deviceId,
        recipientFingerprint,
        envelope,
      });
    } catch (error) {
      mapHttpError(error, "append confidential wrap for pairing");
    }
    return {
      epoch: epoch!,
      recipientUserId: peerDevice!.userId || "",
      deviceId: peerDevice!.deviceId,
      recipientFingerprint,
      envelope,
    };
  }

  private currentSecret(): { epoch: number; secret: Uint8Array } {
    const epoch = this.maxEpochSeen;
    const secret = epoch === null ? undefined : this.secrets.get(epoch);
    if (epoch === null || !secret) {
      roomFail(
        "no_room_secret",
        "This device holds no confidential room secret yet. Join the room (or bootstrap it) before sending.",
      );
    }
    return { epoch: epoch!, secret: secret! };
  }

  /** Seal a plaintext into a confidential envelope object for the current epoch. */
  async seal(plaintext: string, clientMessageId: string): Promise<ConfidentialMessageEnvelope> {
    const identity = await this.identity();
    const deviceId = await this.resolvedDeviceId();
    const { epoch, secret } = this.currentSecret();
    return sealMessage(secret, plaintext, {
      roomId: this.roomId,
      epoch,
      deviceId,
      clientMessageId,
      signKey: identity.signPrivateKey,
      signPublicKey: identity.signPublicKeySpki,
    }, this.cryptoOpts());
  }

  /** Seal a plaintext into the JSON string stored/sent as message content. */
  async sealContent(plaintext: string, clientMessageId: string): Promise<string> {
    return JSON.stringify(await this.seal(plaintext, clientMessageId));
  }

  /**
   * Encrypt attachment bytes under a fresh per-file key. The caller uploads
   * `blob` through the existing upload endpoint, then wraps `fileKey` for
   * the returned storage locator with {@link wrapAttachmentKey}.
   */
  async encryptAttachmentBytes(
    bytes: Uint8Array,
  ): Promise<{ fileKey: Uint8Array; blob: Uint8Array<ArrayBuffer> }> {
    const fileKey = generateFileKey(this.cryptoOpts());
    const blob = await encryptFileBytes(fileKey, bytes, this.cryptoOpts());
    return { fileKey, blob };
  }

  /** Wrap a per-file key for `fileId` (storage locator) under the current epoch secret. */
  async wrapAttachmentKey(fileKey: Uint8Array, fileId: string): Promise<string> {
    const { epoch, secret } = this.currentSecret();
    return wrapFileKeyWithRoomSecret(secret, fileKey, {
      roomId: this.roomId,
      epoch,
      fileId,
    }, this.cryptoOpts());
  }

  /**
   * Unwrap a per-file key. The epoch comes from the wrap itself; a missing
   * epoch secret triggers one `joinExisting` refresh (catch-up), then fails
   * closed with `no_room_secret`.
   */
  async unwrapAttachmentKey(keyWrap: string, fileId: string): Promise<Uint8Array> {
    const epoch = fileKeyWrapEpoch(keyWrap, this.cryptoOpts());
    let secret = this.secrets.get(epoch);
    if (!secret) {
      try {
        await this.joinExisting();
      } catch {
        /* fall through to the typed failure below */
      }
      secret = this.secrets.get(epoch);
    }
    if (!secret) {
      roomFail(
        "no_room_secret",
        `This device holds no secret for confidential epoch ${epoch}; the attachment cannot be opened here.`,
      );
    }
    return unwrapFileKey(secret!, keyWrap, {
      roomId: this.roomId,
      epoch,
      fileId,
    }, this.cryptoOpts());
  }

  /** Unwrap `keyWrap` for `fileId` and decrypt an uploaded blob under it. */
  async decryptAttachmentBytes(
    keyWrap: string,
    fileId: string,
    blob: Uint8Array,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const fileKey = await this.unwrapAttachmentKey(keyWrap, fileId);
    return decryptFileBytes(fileKey, blob, this.cryptoOpts());
  }

  /**
   * Open a sealed message (envelope object or JSON string). Fail-closed:
   * non-envelope content, unknown signer device, bad signature, AAD mismatch,
   * or a missing epoch secret all throw; plaintext is never passed through.
   * When the epoch secret is missing locally, one `joinExisting` refresh is
   * attempted first (catch-up after a rotation by another member).
   */
  async open(content: string | ConfidentialMessageEnvelope): Promise<string> {
    let envelope: ConfidentialMessageEnvelope;
    if (typeof content === "string") {
      if (!isConfidentialMessageEnvelope(content)) {
        roomFail("invalid_envelope", "Content is not a confidential v2 envelope; refusing to render it as plaintext.");
      }
      envelope = JSON.parse(content) as ConfidentialMessageEnvelope;
    } else {
      envelope = content;
    }
    let secret = this.secrets.get(envelope.epoch);
    if (!secret) {
      try {
        await this.joinExisting();
      } catch {
        /* fall through to the typed failure below */
      }
      secret = this.secrets.get(envelope.epoch);
    }
    if (!secret) {
      roomFail(
        "no_room_secret",
        `This device holds no secret for confidential epoch ${envelope.epoch}; the message cannot be opened here.`,
      );
    }
    const identity = await this.identity();
    const deviceId = await this.resolvedDeviceId();
    let devices = await this.listDevices();
    let signer = devices.find((d) => d.deviceId === envelope.deviceId);
    if (!signer) {
      devices = await this.listDevices(true);
      signer = devices.find((d) => d.deviceId === envelope.deviceId);
    }
    const signerPublicKey =
      signer?.signPublicKeySpki ??
      (envelope.deviceId === deviceId ? identity.signPublicKeySpki : undefined);
    if (!signerPublicKey) {
      roomFail(
        "invalid_response",
        "Cannot verify this message: the sender device is not in the member device directory.",
      );
    }
    return openMessage(
      envelope,
      secret!,
      {
        roomId: this.roomId,
        epoch: envelope.epoch,
        deviceId: envelope.deviceId,
        clientMessageId: envelope.clientMessageId,
      },
      signerPublicKey!,
      this.cryptoOpts(),
    );
  }
}

/**
 * Create a confidential room and bootstrap epoch 1 for the creator.
 * A 403 from the server (feature flag off) surfaces as `feature_disabled`.
 */
export async function createConfidentialRoom(
  http: ConfidentialRoomHttp,
  body: {
    name: string;
    type: string;
    id?: string;
    members?: { userId: string; role: string }[];
  },
  options?: { platform?: FluxyPlatform; cryptoOptions?: ConfidentialCryptoOptions; deviceId?: string },
): Promise<{
  room: { id: string } & Record<string, unknown>;
  client: ConfidentialRoomClient;
  epoch: 1;
  secret: Uint8Array;
}> {
  let room: { id: string };
  try {
    room = await http.createRoom({ ...body, encryptionMode: "confidential" });
  } catch (error) {
    return mapHttpError(error, "create confidential room");
  }
  if (!room?.id) {
    roomFail("invalid_response", "Create room response did not include a room id.");
  }
  const client = new ConfidentialRoomClient({
    http,
    roomId: room!.id,
    deviceId: options?.deviceId,
    platform: options?.platform,
    cryptoOptions: options?.cryptoOptions,
  });
  const { epoch, secret } = await client.bootstrapEpochOne();
  return { room: room as unknown as { id: string } & Record<string, unknown>, client, epoch, secret };
}

export { ConfidentialCryptoError };
/** Seed backup code helpers (see confidential-crypto.ts; not BIP39). */
export { exportSeedBackupCode, importSeedBackupCode } from "./confidential-crypto";
