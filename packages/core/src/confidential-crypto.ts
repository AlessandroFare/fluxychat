import { resolvePlatform, type FluxyPlatform } from "./platform";
import { createPureJsSubtle } from "./confidential-subtle-fallback";

export { createPureJsSubtle } from "./confidential-subtle-fallback";
export type { PureJsSubtleOptions } from "./confidential-subtle-fallback";

/**
 * SPIKE (2026-12-10): confidential-room E2EE primitives, isolated from every
 * existing room flow. Design: docs/audits/e2ee-confidential-rooms-design.md
 * §§1-5. Nothing here is wired into room-session/useChat, and no plaintext
 * fallback exists: without WebCrypto every operation throws.
 *
 * Platform injection: pass `options.subtle` directly, or
 * `options.platform.crypto.subtle` (the existing FluxyPlatformCrypto port).
 * An explicitly-present `subtle: undefined` means "missing" even when a global
 * subtle exists — that is the seam Hermes/native adapters use to fail closed.
 * Default: `globalThis.crypto.subtle`.
 *
 * Pure-JS fallback (opt-in only): when NO subtle is available and the caller
 * set `enablePureJsFallback: true` (here or on `platform.crypto`), the noble
 * fallback in confidential-subtle-fallback.ts is used. Without that explicit
 * flag the semantics are unchanged: missing subtle = `missing_subtle`,
 * fail-closed. The fallback still runs JS/BigInt arithmetic (not
 * constant-time, key material in the JS heap) — declared, not silent. When a
 * real subtle IS available it always wins; to force the fallback pass
 * `subtle: createPureJsSubtle()` or `subtle: undefined` + the flag.
 */

export const CONFIDENTIAL_CRYPTO_VERSION = 1;
export const CONFIDENTIAL_SUITE = "AES-256-GCM/HKDF-SHA256";
/** Seed backup code prefix. This is a Fluxy backup code, not BIP39. */
export const SEED_BACKUP_PREFIX = "fluxy-seed1-";

const SIGN_INFO = "fluxy-confidential/v1/sign";
const WRAP_INFO = "fluxy-confidential/v1/wrap";
const WRAP_SALT = "fluxy-confidential/v1/wrap";
const ROOM_SECRET_BYTES = 32;
const FILE_KEY_BYTES = 32;
const FILE_WRAP_SALT = "fluxy-confidential/v1/file-key";
const IV_BYTES = 12;

export type ConfidentialCryptoErrorCode =
  | "missing_subtle"
  | "missing_randomness"
  | "unsupported_algorithm"
  | "invalid_seed"
  | "invalid_room_secret"
  | "invalid_envelope"
  | "invalid_key"
  | "aad_mismatch"
  | "epoch_mismatch"
  | "bad_signature"
  | "decrypt_failed";

/** Fail-closed spike error: stable `code`, never a plaintext/substitute result. */
export class ConfidentialCryptoError extends Error {
  readonly code: ConfidentialCryptoErrorCode;
  readonly cause?: unknown;

  constructor(code: ConfidentialCryptoErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "ConfidentialCryptoError";
    this.code = code;
    this.cause = cause;
  }
}

export interface ConfidentialCryptoOptions {
  /** Explicit subtle override; present-but-undefined fails closed (unless pure-JS fallback is opted in). */
  subtle?: SubtleCrypto;
  platform?: FluxyPlatform;
  /**
   * Opt-in only: use the pure-JS noble subtle fallback when no WebCrypto
   * subtle is available. Default false = spike stays fail-closed
   * (`missing_subtle`). Also honored as `platform.crypto.enablePureJsFallback`.
   */
  enablePureJsFallback?: boolean;
}

/** A public key as a CryptoKey or base64url SPKI. */
export type ConfidentialPublicKeyInput = CryptoKey | string;

function fail(code: ConfidentialCryptoErrorCode, message: string, cause?: unknown): never {
  throw new ConfidentialCryptoError(code, message, cause);
}

/** WebCrypto BufferSource wants an ArrayBuffer-backed copy (TS 5.9 typed arrays). */
function ab(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

function wantsPureJsFallback(options?: ConfidentialCryptoOptions): boolean {
  return (
    options?.enablePureJsFallback === true ||
    options?.platform?.crypto?.enablePureJsFallback === true
  );
}

/** Pure-JS subtle, wired to the platform RNG when the adapter provides one (Hermes). */
function pureJsSubtle(options?: ConfidentialCryptoOptions): SubtleCrypto {
  const randomValues = resolvePlatform(options?.platform ?? {}).crypto?.randomValues;
  return randomValues
    ? createPureJsSubtle({
        randomBytes: (count) => {
          const out = new Uint8Array(count);
          randomValues(out);
          return out;
        },
      })
    : createPureJsSubtle();
}

function resolveSubtle(options?: ConfidentialCryptoOptions): SubtleCrypto {
  if (options && Object.prototype.hasOwnProperty.call(options, "subtle")) {
    if (!options.subtle) {
      if (wantsPureJsFallback(options)) return pureJsSubtle(options);
      fail(
        "missing_subtle",
        "crypto.subtle is not available (explicitly injected as undefined); provide FluxyPlatform.crypto.subtle or options.subtle",
      );
    }
    return options.subtle;
  }
  const subtle = options?.platform
    ? resolvePlatform(options.platform).crypto?.subtle
    : (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!subtle) {
    if (wantsPureJsFallback(options)) return pureJsSubtle(options);
    fail(
      "missing_subtle",
      "crypto.subtle is not available on this platform; provide FluxyPlatform.crypto.subtle (Hermes needs a native/pure adapter), or opt in with enablePureJsFallback",
    );
  }
  return subtle;
}

function codec(options?: ConfidentialCryptoOptions) {
  return resolvePlatform(options?.platform ?? {}).textCodec;
}

function utf8(text: string, options?: ConfidentialCryptoOptions): Uint8Array {
  return codec(options).encode(text);
}

function randomBytes(count: number, options?: ConfidentialCryptoOptions): Uint8Array {
  const randomValues = resolvePlatform(options?.platform ?? {}).crypto?.randomValues;
  if (!randomValues) {
    fail(
      "missing_randomness",
      "crypto.getRandomValues is not available on this platform; provide FluxyPlatform.crypto.randomValues",
    );
  }
  const out = new Uint8Array(count);
  randomValues(out);
  return out;
}

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64URL_INDEX = new Map<string, number>([...B64URL].map((ch, i) => [ch, i]));

export function base64UrlEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64URL[b0 >> 2];
    out += B64URL[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64URL[((b1 & 0x0f) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64URL[b2 & 0x3f];
  }
  return out;
}

export function base64UrlDecode(
  text: string,
  code: ConfidentialCryptoErrorCode = "invalid_envelope",
): Uint8Array {
  if (typeof text !== "string" || text.length % 4 === 1 || /[^A-Za-z0-9_-]/.test(text)) {
    fail(code, "value is not valid unpadded base64url");
  }
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of text) {
    acc = (acc << 6) | B64URL_INDEX.get(ch)!;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

/** Canonical JSON for AAD/signed bytes: sorted keys, flat string|number values. */
function canonicalJson(obj: Record<string, string | number>): string {
  return `{${Object.keys(obj)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${JSON.stringify(obj[key])}`)
    .join(",")}}`;
}

function assertContextString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail("invalid_envelope", `${name} must be a non-empty string`);
  }
  return value;
}

function assertEpoch(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail("invalid_envelope", "epoch must be a non-negative integer");
  }
  return value;
}

function assertRoomSecret(secret: Uint8Array): Uint8Array {
  if (!(secret instanceof Uint8Array) || secret.byteLength !== ROOM_SECRET_BYTES) {
    fail("invalid_room_secret", `room secret must be ${ROOM_SECRET_BYTES} bytes`);
  }
  return Uint8Array.from(secret);
}

/** 32 random bytes. Fail-closed: no RNG, no secret. */
export function generateRoomSecret(options?: ConfidentialCryptoOptions): Uint8Array {
  return randomBytes(ROOM_SECRET_BYTES, options);
}

// ---------------------------------------------------------------------------
// BigInt point multiplication. WebCrypto cannot import a seed-only Ed25519 or
// P-256 private key and expose its public key (raw/JWK-d-only imports are
// rejected), so deterministic derivation from a seed needs the public point
// computed here. shortcut: affine BigInt arithmetic is not constant-time;
// replace with a constant-time native/pure adapter when Hermes lands (§4.3).
// Verified against the RFC 8032 test vector and platform-generated pairs.
// ---------------------------------------------------------------------------

function mod(value: bigint, modulus: bigint): bigint {
  const r = value % modulus;
  return r >= 0n ? r : r + modulus;
}

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  let b = mod(base, modulus);
  let e = exponent;
  while (e > 0n) {
    if (e & 1n) result = mod(result * b, modulus);
    b = mod(b * b, modulus);
    e >>= 1n;
  }
  return result;
}

function beToBigInt(bytes: Uint8Array): bigint {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return value;
}

function bigIntToBe32(value: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = value;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

interface EcPoint {
  x: bigint;
  y: bigint;
}

// --- P-256 (secp256r1) ---
const P256_P = BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff");
const P256_A = P256_P - 3n;
const P256_N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const P256_G: EcPoint = {
  x: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
  y: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5"),
};

function p256Add(p: EcPoint | null, q: EcPoint | null): EcPoint | null {
  if (p === null) return q;
  if (q === null) return p;
  let lambda: bigint;
  if (p.x === q.x && mod(p.y + q.y, P256_P) === 0n) return null;
  if (p.x === q.x && p.y === q.y) {
    lambda = mod((3n * p.x * p.x + P256_A) * modPow(2n * p.y, P256_P - 2n, P256_P), P256_P);
  } else {
    lambda = mod((q.y - p.y) * modPow(q.x - p.x, P256_P - 2n, P256_P), P256_P);
  }
  const x = mod(lambda * lambda - p.x - q.x, P256_P);
  const y = mod(lambda * (p.x - x) - p.y, P256_P);
  return { x, y };
}

function p256Mul(scalar: bigint): EcPoint {
  let result: EcPoint | null = null;
  let addend: EcPoint | null = P256_G;
  let k = scalar;
  while (k > 0n) {
    if (k & 1n) result = p256Add(result, addend);
    addend = p256Add(addend, addend);
    k >>= 1n;
  }
  if (result === null) fail("invalid_key", "P-256 scalar multiplication produced the identity");
  return result;
}

// --- Ed25519 (twisted Edwards, a = -1) ---
const ED_P = (1n << 255n) - 19n;
const ED_D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const ED_B: EcPoint = {
  x: BigInt("0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51a"),
  y: BigInt("0x6666666666666666666666666666666666666666666666666666666666666658"),
};

function edAdd(p: EcPoint, q: EcPoint): EcPoint {
  const t = mod(ED_D * p.x * q.x * p.y * q.y, ED_P);
  const x = mod((p.x * q.y + q.x * p.y) * modPow(1n + t, ED_P - 2n, ED_P), ED_P);
  const y = mod((p.y * q.y + p.x * q.x) * modPow(1n - t, ED_P - 2n, ED_P), ED_P);
  return { x, y };
}

function edMul(scalar: bigint): EcPoint {
  let result: EcPoint = { x: 0n, y: 1n };
  let addend = ED_B;
  let k = scalar;
  while (k > 0n) {
    if (k & 1n) result = edAdd(result, addend);
    addend = edAdd(addend, addend);
    k >>= 1n;
  }
  return result;
}

function edEncodePoint(point: EcPoint): Uint8Array {
  const out = new Uint8Array(32);
  let y = point.y;
  for (let i = 0; i < 32; i++) {
    out[i] = Number(y & 0xffn);
    y >>= 8n;
  }
  if (point.x & 1n) out[31] |= 0x80;
  return out;
}

async function ed25519PublicFromSeed(
  subtle: SubtleCrypto,
  seed: Uint8Array,
): Promise<Uint8Array> {
  const hash = new Uint8Array(await subtle.digest("SHA-512", ab(seed)));
  const clamped = Uint8Array.from(hash.subarray(0, 32));
  clamped[0] &= 248;
  clamped[31] &= 63;
  clamped[31] |= 64;
  let scalar = 0n;
  for (let i = 31; i >= 0; i--) scalar = (scalar << 8n) | BigInt(clamped[i]);
  return edEncodePoint(edMul(scalar));
}

// ---------------------------------------------------------------------------
// Identity from seed
// ---------------------------------------------------------------------------

export interface ConfidentialIdentity {
  signPrivateKey: CryptoKey;
  signPublicKey: CryptoKey;
  /** base64url SPKI of the Ed25519 signing key. */
  signPublicKeySpki: string;
  /** First 16 base64url chars of SHA-256(sign SPKI). */
  signFingerprint: string;
  wrapPrivateKey: CryptoKey;
  wrapPublicKey: CryptoKey;
  /** base64url SPKI of the ECDH P-256 wrapping key. */
  wrapPublicKeySpki: string;
  /** First 16 base64url chars of SHA-256(wrap SPKI); bound into wrap AAD. */
  wrapFingerprint: string;
  /** Alias of signFingerprint (the short fingerprint shown for verification). */
  fingerprint: string;
  /**
   * Sensitive HKDF outputs the private keys were imported from (Ed25519 seed
   * for sign; normalized P-256 scalar for wrap). Equivalent to the private
   * keys: keep local only, never transmit. The CryptoKeys above are
   * non-extractable.
   */
  signSeed: Uint8Array;
  wrapSeed: Uint8Array;
}

async function hkdfBits(
  subtle: SubtleCrypto,
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  bits = 256,
): Promise<Uint8Array> {
  const key = await subtle.importKey("raw", ab(ikm), "HKDF", false, ["deriveBits"]);
  const derived = await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: ab(salt), info: ab(info) },
    key,
    bits,
  );
  return new Uint8Array(derived);
}

async function fingerprintFromSpkiBytes(
  subtle: SubtleCrypto,
  spkiBytes: Uint8Array,
): Promise<string> {
  const digest = new Uint8Array(await subtle.digest("SHA-256", ab(spkiBytes)));
  return base64UrlEncode(digest).slice(0, 16);
}

/** Short fingerprint of a base64url SPKI public key (design §1.2/§1.3). */
export async function fingerprintForSpki(
  spkiB64Url: string,
  options?: ConfidentialCryptoOptions,
): Promise<string> {
  const subtle = resolveSubtle(options);
  return fingerprintFromSpkiBytes(subtle, base64UrlDecode(spkiB64Url, "invalid_key"));
}

/**
 * Deterministic identity from a 32-byte local seed: HKDF-SHA256 with distinct
 * info labels derives the Ed25519 signing seed and the P-256 wrapping scalar
 * (wrap scalar normalized into [1, n-1]). Same seed -> same keys everywhere.
 */
export async function generateIdentityFromSeed(
  seed32: Uint8Array,
  options?: ConfidentialCryptoOptions,
): Promise<ConfidentialIdentity> {
  if (!(seed32 instanceof Uint8Array) || seed32.byteLength !== 32) {
    fail("invalid_seed", "seed must be 32 bytes");
  }
  const subtle = resolveSubtle(options);
  const salt = utf8("fluxy-confidential/v1", options);

  const signSeed = await hkdfBits(subtle, seed32, salt, utf8(SIGN_INFO, options));
  const wrapSeedRaw = await hkdfBits(subtle, seed32, salt, utf8(WRAP_INFO, options));
  const wrapScalar = 1n + (beToBigInt(wrapSeedRaw) % (P256_N - 1n));
  const wrapSeed = bigIntToBe32(wrapScalar);

  let signPrivateKey: CryptoKey;
  let signPublicKey: CryptoKey;
  let wrapPrivateKey: CryptoKey;
  let wrapPublicKey: CryptoKey;
  try {
    const signPubRaw = await ed25519PublicFromSeed(subtle, signSeed);
    const signPubB64 = base64UrlEncode(signPubRaw);
    signPrivateKey = await subtle.importKey(
      "jwk",
      { kty: "OKP", crv: "Ed25519", x: signPubB64, d: base64UrlEncode(signSeed) },
      { name: "Ed25519" },
      false,
      ["sign"],
    );
    signPublicKey = await subtle.importKey(
      "jwk",
      { kty: "OKP", crv: "Ed25519", x: signPubB64 },
      { name: "Ed25519" },
      true,
      ["verify"],
    );

    const point = p256Mul(wrapScalar);
    const xB64 = base64UrlEncode(bigIntToBe32(point.x));
    const yB64 = base64UrlEncode(bigIntToBe32(point.y));
    wrapPrivateKey = await subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: xB64, y: yB64, d: base64UrlEncode(wrapSeed) },
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits", "deriveKey"],
    );
    wrapPublicKey = await subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: xB64, y: yB64 },
      { name: "ECDH", namedCurve: "P-256" },
      true,
      [],
    );
  } catch (error) {
    if (error instanceof ConfidentialCryptoError) throw error;
    fail("unsupported_algorithm", "platform subtle cannot import Ed25519/P-256 identity keys", error);
  }

  const signSpkiBytes = new Uint8Array(await subtle.exportKey("spki", signPublicKey));
  const signPublicKeySpki = base64UrlEncode(signSpkiBytes);
  const wrapSpkiBytes = new Uint8Array(await subtle.exportKey("spki", wrapPublicKey));
  const wrapPublicKeySpki = base64UrlEncode(wrapSpkiBytes);
  const signFingerprint = await fingerprintFromSpkiBytes(subtle, signSpkiBytes);
  const wrapFingerprint = await fingerprintFromSpkiBytes(subtle, wrapSpkiBytes);

  return {
    signPrivateKey,
    signPublicKey,
    signPublicKeySpki,
    signFingerprint,
    wrapPrivateKey,
    wrapPublicKey,
    wrapPublicKeySpki,
    wrapFingerprint,
    fingerprint: signFingerprint,
    signSeed: Uint8Array.from(signSeed),
    wrapSeed: Uint8Array.from(wrapSeed),
  };
}

// ---------------------------------------------------------------------------
// Seed backup code (NOT BIP39): fluxy-seed1-<base64url(seed || checksum)>
// where checksum is the first byte of SHA-256(seed). 33 bytes encode to 44
// base64url chars, grouped in 4s for readability. Anyone holding the code
// holds the seed and therefore the identity; the 1-byte checksum only catches
// transcription errors, it is not authentication.
// ---------------------------------------------------------------------------

/**
 * Encode a 32-byte seed as a grouped backup code:
 * `fluxy-seed1-xxxx-xxxx-...` (11 groups of 4 base64url chars).
 */
export async function exportSeedBackupCode(
  seed32: Uint8Array,
  options?: ConfidentialCryptoOptions,
): Promise<string> {
  if (!(seed32 instanceof Uint8Array) || seed32.byteLength !== 32) {
    fail("invalid_seed", "seed must be 32 bytes");
  }
  const subtle = resolveSubtle(options);
  const digest = new Uint8Array(await subtle.digest("SHA-256", ab(seed32)));
  const payload = new Uint8Array(33);
  payload.set(seed32, 0);
  payload[32] = digest[0];
  const encoded = base64UrlEncode(payload);
  const groups: string[] = [];
  for (let i = 0; i < encoded.length; i += 4) groups.push(encoded.slice(i, i + 4));
  return `${SEED_BACKUP_PREFIX}${groups.join("-")}`;
}

/**
 * Decode a backup code back to the 32-byte seed. Strict: exact prefix,
 * grouping separators (`-` and whitespace) are ignored, the payload must be
 * exactly 44 base64url chars decoding to 33 bytes, and the checksum byte must
 * match SHA-256(seed)[0]. Every failure is a typed `invalid_seed` error.
 */
export async function importSeedBackupCode(
  code: string,
  options?: ConfidentialCryptoOptions,
): Promise<Uint8Array> {
  if (typeof code !== "string") fail("invalid_seed", "backup code must be a string");
  const trimmed = code.trim();
  if (!trimmed.startsWith(SEED_BACKUP_PREFIX)) {
    fail("invalid_seed", `backup code must start with ${SEED_BACKUP_PREFIX}`);
  }
  const compact = trimmed.slice(SEED_BACKUP_PREFIX.length).replace(/[-\s]/g, "");
  if (compact.length !== 44 || /[^A-Za-z0-9_-]/.test(compact)) {
    fail("invalid_seed", "backup code payload must be 44 base64url characters");
  }
  const payload = base64UrlDecode(compact, "invalid_seed");
  if (payload.byteLength !== 33) {
    fail("invalid_seed", "backup code payload must decode to 33 bytes (32-byte seed plus 1 checksum byte)");
  }
  const seed = payload.subarray(0, 32);
  const subtle = resolveSubtle(options);
  const digest = new Uint8Array(await subtle.digest("SHA-256", ab(seed)));
  if (payload[32] !== digest[0]) {
    fail("invalid_seed", "backup code checksum mismatch");
  }
  return Uint8Array.from(seed);
}

// ---------------------------------------------------------------------------
// Shared key resolution / sign / verify
// ---------------------------------------------------------------------------

async function resolveSignPublic(
  input: ConfidentialPublicKeyInput,
  subtle: SubtleCrypto,
): Promise<CryptoKey> {
  if (typeof input === "string") {
    const bytes = base64UrlDecode(input, "invalid_key");
    try {
      return await subtle.importKey("spki", ab(bytes), { name: "Ed25519" }, false, ["verify"]);
    } catch (error) {
      fail("invalid_key", "signing public key is not a valid Ed25519 SPKI", error);
    }
  }
  if (input.algorithm?.name !== "Ed25519") {
    fail("invalid_key", "signing public key is not an Ed25519 CryptoKey");
  }
  return input;
}

async function resolveWrapPublic(
  input: ConfidentialPublicKeyInput,
  subtle: SubtleCrypto,
): Promise<{ key: CryptoKey; spkiBytes: Uint8Array }> {
  if (typeof input === "string") {
    const bytes = base64UrlDecode(input, "invalid_key");
    try {
      const key = await subtle.importKey(
        "spki",
        ab(bytes),
        { name: "ECDH", namedCurve: "P-256" },
        true,
        [],
      );
      return { key, spkiBytes: bytes };
    } catch (error) {
      fail("invalid_key", "recipient public key is not a valid ECDH P-256 SPKI", error);
    }
  }
  if (input.algorithm?.name !== "ECDH") {
    fail("invalid_key", "recipient public key is not an ECDH CryptoKey");
  }
  try {
    return { key: input, spkiBytes: new Uint8Array(await subtle.exportKey("spki", input)) };
  } catch (error) {
    fail("invalid_key", "recipient public CryptoKey must be extractable to bind its fingerprint", error);
  }
}

async function signBytes(
  subtle: SubtleCrypto,
  privateKey: CryptoKey,
  data: Uint8Array,
): Promise<Uint8Array> {
  try {
    return new Uint8Array(await subtle.sign({ name: "Ed25519" }, privateKey, ab(data)));
  } catch (error) {
    fail("invalid_key", "signing key cannot produce an Ed25519 signature", error);
  }
}

async function verifyBytes(
  subtle: SubtleCrypto,
  publicKey: CryptoKey,
  signature: Uint8Array,
  data: Uint8Array,
): Promise<boolean> {
  try {
    return await subtle.verify({ name: "Ed25519" }, publicKey, ab(signature), ab(data));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Room-secret wrapping (ECDH ephemeral -> HKDF -> AES-GCM-256, signed)
// ---------------------------------------------------------------------------

export interface WrapRoomSecretContext {
  roomId: string;
  epoch: number;
  fromDeviceId: string;
}

export interface ConfidentialWrapEnvelope {
  v: 1;
  roomId: string;
  epoch: number;
  fromDeviceId: string;
  recipientFingerprint: string;
  /** base64url SPKI of the ephemeral ECDH key. */
  ephemeralPublicKey: string;
  iv: string;
  wrappedKey: string;
  sig: string;
}

function wrapSignedObject(envelope: Omit<ConfidentialWrapEnvelope, "sig">) {
  return {
    v: envelope.v,
    roomId: envelope.roomId,
    epoch: envelope.epoch,
    fromDeviceId: envelope.fromDeviceId,
    recipientFingerprint: envelope.recipientFingerprint,
    ephemeralPublicKey: envelope.ephemeralPublicKey,
    iv: envelope.iv,
    wrappedKey: envelope.wrappedKey,
  };
}

function wrapAad(envelope: Pick<ConfidentialWrapEnvelope, "roomId" | "epoch" | "fromDeviceId" | "recipientFingerprint">): string {
  return canonicalJson({
    v: CONFIDENTIAL_CRYPTO_VERSION,
    roomId: envelope.roomId,
    epoch: envelope.epoch,
    fromDeviceId: envelope.fromDeviceId,
    recipientFingerprint: envelope.recipientFingerprint,
  });
}

async function deriveWrapKey(
  subtle: SubtleCrypto,
  shared: Uint8Array,
  aad: string,
  ephemeralSpkiB64: string,
  usage: "encrypt" | "decrypt",
  options?: ConfidentialCryptoOptions,
): Promise<CryptoKey> {
  const hkdfKey = await subtle.importKey("raw", ab(shared), "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: ab(utf8(WRAP_SALT, options)),
      info: ab(utf8(`fluxy-confidential/v1/wrap-key\n${aad}\n${ephemeralSpkiB64}`, options)),
    },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

export async function wrapRoomSecret(
  roomSecret: Uint8Array,
  recipientPublicKey: ConfidentialPublicKeyInput,
  signerPrivateKey: CryptoKey,
  context: WrapRoomSecretContext,
  options?: ConfidentialCryptoOptions,
): Promise<ConfidentialWrapEnvelope> {
  const secret = assertRoomSecret(roomSecret);
  const roomId = assertContextString(context?.roomId, "roomId");
  const epoch = assertEpoch(context?.epoch);
  const fromDeviceId = assertContextString(context?.fromDeviceId, "fromDeviceId");
  const subtle = resolveSubtle(options);

  const recipient = await resolveWrapPublic(recipientPublicKey, subtle);
  const recipientFingerprint = await fingerprintFromSpkiBytes(subtle, recipient.spkiBytes);

  let ephemeral: CryptoKeyPair;
  try {
    ephemeral = await subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
  } catch (error) {
    fail("unsupported_algorithm", "platform subtle cannot generate an ECDH P-256 ephemeral key", error);
  }
  const ephemeralSpki = base64UrlEncode(new Uint8Array(await subtle.exportKey("spki", ephemeral.publicKey)));

  let shared: Uint8Array;
  try {
    shared = new Uint8Array(
      await subtle.deriveBits({ name: "ECDH", public: recipient.key }, ephemeral.privateKey, 256),
    );
  } catch (error) {
    fail("invalid_key", "ECDH with the recipient public key failed", error);
  }

  const unsigned: Omit<ConfidentialWrapEnvelope, "sig"> = {
    v: 1,
    roomId,
    epoch,
    fromDeviceId,
    recipientFingerprint,
    ephemeralPublicKey: ephemeralSpki,
    iv: "",
    wrappedKey: "",
  };
  const aesKey = await deriveWrapKey(subtle, shared, wrapAad(unsigned), ephemeralSpki, "encrypt", options);
  const iv = randomBytes(IV_BYTES, options);
  const wrapped = await subtle.encrypt(
    { name: "AES-GCM", iv: ab(iv), additionalData: ab(utf8(wrapAad(unsigned), options)) },
    aesKey,
    ab(secret),
  );
  unsigned.iv = base64UrlEncode(iv);
  unsigned.wrappedKey = base64UrlEncode(new Uint8Array(wrapped));

  const sig = await signBytes(subtle, signerPrivateKey, utf8(canonicalJson(wrapSignedObject(unsigned)), options));
  return { ...unsigned, sig: base64UrlEncode(sig) };
}

export interface ExpectedRoomContext {
  roomId: string;
  epoch: number;
}

export interface UnwrapRoomSecretOptions extends ConfidentialCryptoOptions {
  /** Own wrapping public key; when given, its fingerprint must match the envelope. */
  recipientPublicKey?: ConfidentialPublicKeyInput;
}

function assertWrapEnvelope(raw: unknown): ConfidentialWrapEnvelope {
  if (typeof raw !== "object" || raw === null) fail("invalid_envelope", "wrap envelope must be an object");
  const env = raw as Record<string, unknown>;
  if (env.v !== 1) fail("invalid_envelope", "wrap envelope v must be 1");
  assertContextString(env.roomId, "roomId");
  assertEpoch(env.epoch);
  assertContextString(env.fromDeviceId, "fromDeviceId");
  for (const field of ["recipientFingerprint", "ephemeralPublicKey", "iv", "wrappedKey", "sig"] as const) {
    if (typeof env[field] !== "string" || (env[field] as string).length === 0) {
      fail("invalid_envelope", `wrap envelope field ${field} must be a non-empty string`);
    }
  }
  return raw as ConfidentialWrapEnvelope;
}

/**
 * Unwrap a room secret for its recipient. Fail-closed: epoch/room mismatch,
 * fingerprint mismatch, bad signature (when a signer key is supplied), or any
 * decrypt failure throws a typed ConfidentialCryptoError.
 */
export async function unwrapRoomSecret(
  envelope: ConfidentialWrapEnvelope,
  recipientPrivateKey: CryptoKey,
  expected: ExpectedRoomContext,
  signerPublicKey?: ConfidentialPublicKeyInput,
  options?: UnwrapRoomSecretOptions,
): Promise<Uint8Array> {
  const env = assertWrapEnvelope(envelope);
  if (env.epoch !== expected.epoch) {
    fail("epoch_mismatch", `wrap envelope epoch ${env.epoch} does not match expected epoch ${expected.epoch}`);
  }
  if (env.roomId !== expected.roomId) {
    fail("aad_mismatch", "wrap envelope roomId does not match the expected room");
  }
  const subtle = resolveSubtle(options);

  if (options?.recipientPublicKey !== undefined) {
    const own = await resolveWrapPublic(options.recipientPublicKey, subtle);
    const ownFingerprint = await fingerprintFromSpkiBytes(subtle, own.spkiBytes);
    if (ownFingerprint !== env.recipientFingerprint) {
      fail("aad_mismatch", "wrap envelope was sealed for a different recipient fingerprint");
    }
  }

  if (signerPublicKey !== undefined) {
    const signerKey = await resolveSignPublic(signerPublicKey, subtle);
    const ok = await verifyBytes(
      subtle,
      signerKey,
      base64UrlDecode(env.sig, "bad_signature"),
      utf8(canonicalJson(wrapSignedObject(env)), options),
    );
    if (!ok) fail("bad_signature", "wrap envelope signature does not verify");
  }

  let ephemeralPublicKey: CryptoKey;
  try {
    ephemeralPublicKey = await subtle.importKey(
      "spki",
      ab(base64UrlDecode(env.ephemeralPublicKey)),
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
  } catch (error) {
    if (error instanceof ConfidentialCryptoError) throw error;
    fail("invalid_envelope", "wrap envelope ephemeralPublicKey is not a valid ECDH P-256 SPKI", error);
  }

  let shared: Uint8Array;
  try {
    shared = new Uint8Array(
      await subtle.deriveBits({ name: "ECDH", public: ephemeralPublicKey }, recipientPrivateKey, 256),
    );
  } catch (error) {
    fail("invalid_key", "recipient private key cannot perform ECDH", error);
  }

  const aesKey = await deriveWrapKey(subtle, shared, wrapAad(env), env.ephemeralPublicKey, "decrypt", options);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await subtle.decrypt(
      {
        name: "AES-GCM",
        iv: ab(base64UrlDecode(env.iv)),
        additionalData: ab(utf8(wrapAad(env), options)),
      },
      aesKey,
      ab(base64UrlDecode(env.wrappedKey)),
    );
  } catch (error) {
    fail("decrypt_failed", "room secret unwrap failed (wrong recipient key or tampered envelope)", error);
  }
  const secret = new Uint8Array(plaintext);
  if (secret.byteLength !== ROOM_SECRET_BYTES) {
    fail("decrypt_failed", "unwrapped room secret has the wrong length");
  }
  return secret;
}

// ---------------------------------------------------------------------------
// Messages (AES-GCM-256 + Ed25519 signature per message, design §1.6)
// Spike simplification vs §1.1: the rotated-per-epoch room secret is used
// directly as the AES-256 key; no extra HKDF epoch-derivation layer here.
// ---------------------------------------------------------------------------

export interface SealMessageContext {
  roomId: string;
  epoch: number;
  deviceId: string;
  clientMessageId: string;
  signKey: CryptoKey;
  /** Optional Ed25519 public key embedded as signerPublicKey (informational). */
  signPublicKey?: ConfidentialPublicKeyInput;
}

export interface MessageAadContext {
  roomId: string;
  epoch: number;
  deviceId: string;
  clientMessageId: string;
}

export interface ConfidentialMessageEnvelope {
  e2e: 2;
  v: 1;
  suite: typeof CONFIDENTIAL_SUITE;
  roomId: string;
  epoch: number;
  deviceId: string;
  clientMessageId: string;
  iv: string;
  c: string;
  sig: string;
  signerPublicKey?: string;
}

function messageAad(context: MessageAadContext): string {
  return canonicalJson({
    v: CONFIDENTIAL_CRYPTO_VERSION,
    roomId: context.roomId,
    epoch: context.epoch,
    deviceId: context.deviceId,
    clientMessageId: context.clientMessageId,
  });
}

function messageSignedObject(envelope: Omit<ConfidentialMessageEnvelope, "sig">) {
  return {
    e2e: envelope.e2e,
    v: envelope.v,
    suite: envelope.suite,
    roomId: envelope.roomId,
    epoch: envelope.epoch,
    deviceId: envelope.deviceId,
    clientMessageId: envelope.clientMessageId,
    iv: envelope.iv,
    c: envelope.c,
    ...(envelope.signerPublicKey !== undefined ? { signerPublicKey: envelope.signerPublicKey } : {}),
  };
}

async function importRoomSecretKey(
  subtle: SubtleCrypto,
  roomSecret: Uint8Array,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  try {
    return await subtle.importKey("raw", ab(roomSecret), { name: "AES-GCM" }, false, usages);
  } catch (error) {
    fail("unsupported_algorithm", "platform subtle cannot import an AES-GCM room key", error);
  }
}

export async function sealMessage(
  roomSecret: Uint8Array,
  plaintextUtf8: string,
  context: SealMessageContext,
  options?: ConfidentialCryptoOptions,
): Promise<ConfidentialMessageEnvelope> {
  const secret = assertRoomSecret(roomSecret);
  if (typeof plaintextUtf8 !== "string") fail("invalid_envelope", "plaintext must be a string");
  const roomId = assertContextString(context?.roomId, "roomId");
  const epoch = assertEpoch(context?.epoch);
  const deviceId = assertContextString(context?.deviceId, "deviceId");
  const clientMessageId = assertContextString(context?.clientMessageId, "clientMessageId");
  const subtle = resolveSubtle(options);

  const key = await importRoomSecretKey(subtle, secret, ["encrypt"]);
  const iv = randomBytes(IV_BYTES, options);
  const aad = messageAad({ roomId, epoch, deviceId, clientMessageId });
  const ciphertext = await subtle.encrypt(
    { name: "AES-GCM", iv: ab(iv), additionalData: ab(utf8(aad, options)) },
    key,
    ab(utf8(plaintextUtf8, options)),
  );

  const unsigned: Omit<ConfidentialMessageEnvelope, "sig"> = {
    e2e: 2,
    v: 1,
    suite: CONFIDENTIAL_SUITE,
    roomId,
    epoch,
    deviceId,
    clientMessageId,
    iv: base64UrlEncode(iv),
    c: base64UrlEncode(new Uint8Array(ciphertext)),
  };
  if (context.signPublicKey !== undefined) {
    if (typeof context.signPublicKey === "string") {
      base64UrlDecode(context.signPublicKey, "invalid_key");
      unsigned.signerPublicKey = context.signPublicKey;
    } else {
      try {
        unsigned.signerPublicKey = base64UrlEncode(new Uint8Array(await subtle.exportKey("spki", context.signPublicKey)));
      } catch (error) {
        fail("invalid_key", "signPublicKey CryptoKey must be extractable to embed it in the envelope", error);
      }
    }
  }

  const sig = await signBytes(subtle, context.signKey, utf8(canonicalJson(messageSignedObject(unsigned)), options));
  return { ...unsigned, sig: base64UrlEncode(sig) };
}

function assertMessageEnvelope(raw: unknown): ConfidentialMessageEnvelope {
  if (typeof raw !== "object" || raw === null) fail("invalid_envelope", "message envelope must be an object");
  const env = raw as ConfidentialMessageEnvelope;
  if (env.e2e !== 2 || env.v !== 1) fail("invalid_envelope", "message envelope must be e2e=2, v=1");
  if (env.suite !== CONFIDENTIAL_SUITE) fail("invalid_envelope", `unsupported message suite: ${String(env.suite)}`);
  assertContextString(env.roomId, "roomId");
  assertEpoch(env.epoch);
  assertContextString(env.deviceId, "deviceId");
  assertContextString(env.clientMessageId, "clientMessageId");
  for (const field of ["iv", "c", "sig"] as const) {
    if (typeof env[field] !== "string" || env[field].length === 0) {
      fail("invalid_envelope", `message envelope field ${field} must be a non-empty string`);
    }
  }
  if (env.signerPublicKey !== undefined && typeof env.signerPublicKey !== "string") {
    fail("invalid_envelope", "message envelope signerPublicKey must be a string when present");
  }
  return env;
}

/**
 * Open a sealed message. The signer public key is mandatory (by type): the
 * signature over the header+ciphertext is verified before any decryption,
 * then AAD/epoch/room binding is enforced by the GCM tag. Fail-closed.
 */
export async function openMessage(
  envelope: ConfidentialMessageEnvelope,
  roomSecret: Uint8Array,
  expectedAad: MessageAadContext,
  signerPublicKey: ConfidentialPublicKeyInput,
  options?: ConfidentialCryptoOptions,
): Promise<string> {
  const secret = assertRoomSecret(roomSecret);
  const env = assertMessageEnvelope(envelope);
  const expectedEpoch = assertEpoch(expectedAad?.epoch);
  if (env.epoch !== expectedEpoch) {
    fail("epoch_mismatch", `message epoch ${env.epoch} does not match expected epoch ${expectedEpoch}`);
  }
  if (
    env.roomId !== expectedAad.roomId ||
    env.deviceId !== expectedAad.deviceId ||
    env.clientMessageId !== expectedAad.clientMessageId
  ) {
    fail("aad_mismatch", "message envelope header does not match the expected AAD context");
  }
  const subtle = resolveSubtle(options);
  const signerKey = await resolveSignPublic(signerPublicKey, subtle);
  const { sig, ...unsigned } = env;
  const signatureOk = await verifyBytes(
    subtle,
    signerKey,
    base64UrlDecode(sig, "bad_signature"),
    utf8(canonicalJson(messageSignedObject(unsigned)), options),
  );
  if (!signatureOk) fail("bad_signature", "message signature does not verify");

  const key = await importRoomSecretKey(subtle, secret, ["decrypt"]);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await subtle.decrypt(
      {
        name: "AES-GCM",
        iv: ab(base64UrlDecode(env.iv)),
        additionalData: ab(utf8(messageAad(env), options)),
      },
      key,
      ab(base64UrlDecode(env.c)),
    );
  } catch (error) {
    fail("decrypt_failed", "message decryption failed (wrong room secret or tampered ciphertext)", error);
  }
  return codec(options).decode(new Uint8Array(plaintext));
}

// ---------------------------------------------------------------------------
// Encrypted file attachments (design Fase 3): a random 32-byte key per file
// encrypts the bytes (AES-GCM-256, blob = iv||ciphertext||tag); the file key
// itself is wrapped under a key derived from the room secret via HKDF, with
// AAD binding roomId+epoch+fileId. The wrap is a base64url JSON string
// {v, epoch, iv, c} so the epoch is checkable before any decryption.
// ---------------------------------------------------------------------------

export interface FileKeyWrapContext {
  roomId: string;
  epoch: number;
  fileId: string;
}

function assertFileKey(bytes: Uint8Array): Uint8Array {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== FILE_KEY_BYTES) {
    fail("invalid_key", `file key must be ${FILE_KEY_BYTES} bytes`);
  }
  return Uint8Array.from(bytes);
}

/** 32 random bytes: the per-file key. Fail-closed: no RNG, no key. */
export function generateFileKey(options?: ConfidentialCryptoOptions): Uint8Array {
  return randomBytes(FILE_KEY_BYTES, options);
}

function fileKeyAad(context: FileKeyWrapContext): string {
  return canonicalJson({
    v: CONFIDENTIAL_CRYPTO_VERSION,
    purpose: "file-key",
    roomId: context.roomId,
    epoch: context.epoch,
    fileId: context.fileId,
  });
}

async function deriveFileWrapKey(
  subtle: SubtleCrypto,
  roomSecret: Uint8Array,
  aad: string,
  usage: "encrypt" | "decrypt",
  options?: ConfidentialCryptoOptions,
): Promise<CryptoKey> {
  const derived = await hkdfBits(
    subtle,
    roomSecret,
    utf8(FILE_WRAP_SALT, options),
    utf8(`fluxy-confidential/v1/file-key\n${aad}`, options),
  );
  try {
    return await subtle.importKey("raw", ab(derived), { name: "AES-GCM" }, false, [usage]);
  } catch (error) {
    fail("unsupported_algorithm", "platform subtle cannot import an AES-GCM file wrap key", error);
  }
}

/**
 * Wrap a per-file key under the room secret. Returns an opaque base64url
 * string for the sealed message plaintext (`keyWrap`).
 */
export async function wrapFileKeyWithRoomSecret(
  roomSecret: Uint8Array,
  fileKey: Uint8Array,
  context: FileKeyWrapContext,
  options?: ConfidentialCryptoOptions,
): Promise<string> {
  const secret = assertRoomSecret(roomSecret);
  const key = assertFileKey(fileKey);
  const roomId = assertContextString(context?.roomId, "roomId");
  const epoch = assertEpoch(context?.epoch);
  const fileId = assertContextString(context?.fileId, "fileId");
  const subtle = resolveSubtle(options);
  const aad = fileKeyAad({ roomId, epoch, fileId });
  const aesKey = await deriveFileWrapKey(subtle, secret, aad, "encrypt", options);
  const iv = randomBytes(IV_BYTES, options);
  const wrapped = await subtle.encrypt(
    { name: "AES-GCM", iv: ab(iv), additionalData: ab(utf8(aad, options)) },
    aesKey,
    ab(key),
  );
  const payload = JSON.stringify({
    v: 1,
    epoch,
    iv: base64UrlEncode(iv),
    c: base64UrlEncode(new Uint8Array(wrapped)),
  });
  return base64UrlEncode(utf8(payload, options));
}

interface ParsedFileKeyWrap {
  epoch: number;
  iv: Uint8Array;
  c: Uint8Array;
}

function parseFileKeyWrap(
  keyWrap: string,
  options?: ConfidentialCryptoOptions,
): ParsedFileKeyWrap {
  if (typeof keyWrap !== "string" || keyWrap.length === 0) {
    fail("invalid_envelope", "file key wrap must be a non-empty string");
  }
  let text: string;
  try {
    text = codec(options).decode(base64UrlDecode(keyWrap));
  } catch (error) {
    if (error instanceof ConfidentialCryptoError) throw error;
    fail("invalid_envelope", "file key wrap is not valid base64url-encoded JSON", error);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text!);
  } catch (error) {
    fail("invalid_envelope", "file key wrap payload is not valid JSON", error);
  }
  if (typeof raw !== "object" || raw === null) {
    fail("invalid_envelope", "file key wrap payload must be an object");
  }
  const env = raw as Record<string, unknown>;
  if (env.v !== 1) fail("invalid_envelope", "file key wrap v must be 1");
  const epoch = assertEpoch(env.epoch);
  if (typeof env.iv !== "string" || env.iv.length === 0) {
    fail("invalid_envelope", "file key wrap field iv must be a non-empty string");
  }
  if (typeof env.c !== "string" || env.c.length === 0) {
    fail("invalid_envelope", "file key wrap field c must be a non-empty string");
  }
  const iv = base64UrlDecode(env.iv);
  const c = base64UrlDecode(env.c);
  if (iv.byteLength !== IV_BYTES) {
    fail("invalid_envelope", `file key wrap iv must be ${IV_BYTES} bytes`);
  }
  return { epoch, iv, c };
}

/** Epoch a file key wrap was sealed under (checked before any decryption). */
export function fileKeyWrapEpoch(
  keyWrap: string,
  options?: ConfidentialCryptoOptions,
): number {
  return parseFileKeyWrap(keyWrap, options).epoch;
}

/**
 * Unwrap a per-file key with the room secret. Epoch mismatch is explicit
 * (`epoch_mismatch`); wrong secret, wrong room/fileId (AAD) or a tampered
 * wrap fail as `decrypt_failed`.
 */
export async function unwrapFileKey(
  roomSecret: Uint8Array,
  keyWrap: string,
  context: FileKeyWrapContext,
  options?: ConfidentialCryptoOptions,
): Promise<Uint8Array> {
  const secret = assertRoomSecret(roomSecret);
  const roomId = assertContextString(context?.roomId, "roomId");
  const epoch = assertEpoch(context?.epoch);
  const fileId = assertContextString(context?.fileId, "fileId");
  const parsed = parseFileKeyWrap(keyWrap, options);
  if (parsed.epoch !== epoch) {
    fail("epoch_mismatch", `file key wrap epoch ${parsed.epoch} does not match expected epoch ${epoch}`);
  }
  const subtle = resolveSubtle(options);
  const aad = fileKeyAad({ roomId, epoch, fileId });
  const aesKey = await deriveFileWrapKey(subtle, secret, aad, "decrypt", options);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await subtle.decrypt(
      { name: "AES-GCM", iv: ab(parsed.iv), additionalData: ab(utf8(aad, options)) },
      aesKey,
      ab(parsed.c),
    );
  } catch (error) {
    fail("decrypt_failed", "file key unwrap failed (wrong room secret or tampered wrap)", error);
  }
  const key = new Uint8Array(plaintext!);
  if (key.byteLength !== FILE_KEY_BYTES) {
    fail("decrypt_failed", "unwrapped file key has the wrong length");
  }
  return key;
}

async function importFileKey(
  subtle: SubtleCrypto,
  fileKey: Uint8Array,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  try {
    return await subtle.importKey("raw", ab(fileKey), { name: "AES-GCM" }, false, usages);
  } catch (error) {
    fail("unsupported_algorithm", "platform subtle cannot import an AES-GCM file key", error);
  }
}

/**
 * Encrypt file bytes with the per-file key. Blob format (single payload):
 * `iv(12) || ciphertext || tag(16)`.
 */
export async function encryptFileBytes(
  fileKey: Uint8Array,
  plaintext: Uint8Array,
  options?: ConfidentialCryptoOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = assertFileKey(fileKey);
  if (!(plaintext instanceof Uint8Array)) fail("invalid_envelope", "file plaintext must be bytes");
  const subtle = resolveSubtle(options);
  const aesKey = await importFileKey(subtle, key, ["encrypt"]);
  const iv = randomBytes(IV_BYTES, options);
  const ciphertext = new Uint8Array(
    await subtle.encrypt({ name: "AES-GCM", iv: ab(iv) }, aesKey, ab(plaintext)),
  );
  const blob = new Uint8Array(IV_BYTES + ciphertext.byteLength);
  blob.set(iv, 0);
  blob.set(ciphertext, IV_BYTES);
  return blob;
}

/** Decrypt a blob produced by {@link encryptFileBytes}. Fail-closed. */
export async function decryptFileBytes(
  fileKey: Uint8Array,
  blobBytes: Uint8Array,
  options?: ConfidentialCryptoOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = assertFileKey(fileKey);
  if (!(blobBytes instanceof Uint8Array) || blobBytes.byteLength < IV_BYTES + 16) {
    fail("decrypt_failed", "encrypted file blob is too short to be valid");
  }
  const subtle = resolveSubtle(options);
  const aesKey = await importFileKey(subtle, key, ["decrypt"]);
  const iv = blobBytes.subarray(0, IV_BYTES);
  const ciphertext = blobBytes.subarray(IV_BYTES);
  try {
    return new Uint8Array(
      await subtle.decrypt({ name: "AES-GCM", iv: ab(iv) }, aesKey, ab(ciphertext)),
    );
  } catch (error) {
    fail("decrypt_failed", "encrypted file decryption failed (wrong file key or tampered blob)", error);
  }
}
