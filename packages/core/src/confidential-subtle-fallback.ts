import { ed25519 } from "@noble/curves/ed25519.js";
import { p256 } from "@noble/curves/nist.js";
import { gcm } from "@noble/ciphers/aes.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";

/**
 * Pure-JS SubtleCrypto fallback for environments without WebCrypto (Hermes /
 * React Native), over @noble/curves + @noble/hashes + @noble/ciphers.
 *
 * Implements only the sub-surface confidential-crypto.ts actually uses:
 * digest SHA-256/SHA-512, generateKey Ed25519 + ECDH P-256, importKey
 * (raw HKDF/AES-GCM, raw Ed25519 public, JWK Ed25519/EC P-256, SPKI
 * Ed25519/EC P-256), exportKey (spki/jwk/raw where WebCrypto allows),
 * deriveBits (HKDF, ECDH), deriveKey (HKDF -> AES-GCM), sign/verify
 * Ed25519, encrypt/decrypt AES-GCM (ciphertext||16-byte tag, as WebCrypto).
 *
 * Declared limits (fail loudly, never fake): pkcs8 import/export, raw
 * asymmetric *private* import/export, and every other algorithm/method
 * throw. Cross-implementation keys must enter through SPKI/JWK/raw bytes —
 * a real WebCrypto CryptoKey is rejected here and vice versa.
 *
 * Cost/caveat: noble is audited JS, but BigInt/JS arithmetic is NOT
 * constant-time and key material lives in the JS heap. Same caveat class as
 * the spike's hand-rolled BigInt point multiplication. This is an explicit
 * opt-in (see ConfidentialCryptoOptions.enablePureJsFallback), never silent.
 */

export interface PureJsSubtleOptions {
  /** RNG for generateKey; defaults to globalThis.crypto.getRandomValues. */
  randomBytes?: (count: number) => Uint8Array;
}

type KeyKind =
  | "ed25519-private"
  | "ed25519-public"
  | "ecdh-private"
  | "ecdh-public"
  | "aes-gcm"
  | "hkdf-raw";

function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
const ED25519_SPKI_PREFIX = hexBytes("302a300506032b6570032100");
const P256_SPKI_PREFIX = hexBytes("3059301306072a8648ce3d020106082a8648ce3d030107034200");

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}
function unsupported(message: string): never {
  throw namedError("NotSupportedError", message);
}
function invalid(message: string): never {
  throw namedError("SyntaxError", message);
}

// BufferSource -> fresh Uint8Array copy.
function bytesOf(data: Uint8Array | ArrayBuffer | ArrayBufferView): Uint8Array {
  if (data instanceof Uint8Array) return Uint8Array.from(data);
  if (data instanceof ArrayBuffer) return Uint8Array.from(new Uint8Array(data));
  return Uint8Array.from(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
}
function toBuffer(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

// Local unpadded base64url (kept cycle-free: confidential-crypto imports us).
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function b64urlEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64URL[b0 >> 2] + B64URL[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64URL[((b1 & 0x0f) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64URL[b2 & 0x3f];
  }
  return out;
}
function b64urlDecode(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  if (clean.length % 4 === 1 || /[^A-Za-z0-9_-]/.test(clean)) invalid("invalid base64url in JWK");
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of clean) {
    acc = (acc << 6) | B64URL.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

function algName(algorithm: AlgorithmIdentifier): string {
  return typeof algorithm === "string" ? algorithm : algorithm.name;
}
function algRecord(algorithm: AlgorithmIdentifier): Record<string, unknown> {
  return typeof algorithm === "string" ? { name: algorithm } : (algorithm as unknown as Record<string, unknown>);
}

class PureJsCryptoKey {
  readonly type: KeyType;
  readonly extractable: boolean;
  readonly algorithm: KeyAlgorithm;
  readonly usages: readonly KeyUsage[];
  readonly kind: KeyKind;
  /** Secret material: Ed25519 seed, P-256 scalar, AES/HKDF bytes. Null for public keys. */
  readonly secret: Uint8Array | null;
  /** Public material: Ed25519 raw (32) or P-256 uncompressed point (65). Null for secret-only. */
  readonly publicBytes: Uint8Array | null;
  readonly hash: string;

  constructor(init: {
    kind: KeyKind;
    extractable: boolean;
    usages: KeyUsage[];
    secret: Uint8Array | null;
    publicBytes: Uint8Array | null;
    hash?: string;
  }) {
    this.kind = init.kind;
    this.extractable = init.extractable;
    this.usages = [...init.usages];
    this.secret = init.secret ? Uint8Array.from(init.secret) : null;
    this.publicBytes = init.publicBytes ? Uint8Array.from(init.publicBytes) : null;
    this.hash = init.hash ?? "SHA-256";
    this.type =
      init.kind.endsWith("-public") ? "public" : init.kind === "aes-gcm" || init.kind === "hkdf-raw" ? "secret" : "private";
    this.algorithm = (
      init.kind.startsWith("ed25519")
        ? { name: "Ed25519" }
        : init.kind.startsWith("ecdh")
          ? { name: "ECDH", namedCurve: "P-256" }
          : init.kind === "aes-gcm"
            ? { name: "AES-GCM", length: (init.secret?.byteLength ?? 0) * 8 }
            : { name: "HKDF", hash: this.hash }
    ) as unknown as KeyAlgorithm;
  }
}

function asPureKey(key: CryptoKey, what: string): PureJsCryptoKey {
  if (!(key instanceof PureJsCryptoKey)) {
    return invalid(`${what}: CryptoKey was not created by the pure-JS subtle fallback`) as never;
  }
  return key;
}
function requireKind(key: PureJsCryptoKey, kinds: KeyKind[], what: string): PureJsCryptoKey {
  if (!kinds.includes(key.kind)) invalid(`${what}: key kind ${key.kind} is not usable here`);
  return key;
}
function requireUsage(key: PureJsCryptoKey, usage: KeyUsage, what: string): void {
  if (key.usages.length > 0 && !key.usages.includes(usage)) {
    invalid(`${what}: key usages [${key.usages.join(",")}] do not include ${usage}`);
  }
}

function edPublicFromSeed(seed: Uint8Array): Uint8Array {
  if (seed.byteLength !== 32) invalid("Ed25519 seed must be 32 bytes");
  return ed25519.getPublicKey(seed);
}
function ecPublicFromScalar(scalar: Uint8Array): Uint8Array {
  if (scalar.byteLength !== 32 || !p256.utils.isValidSecretKey(scalar)) {
    invalid("P-256 private scalar must be 32 bytes in [1, n-1]");
  }
  return p256.getPublicKey(scalar, false);
}
function assertP256Point(uncompressed: Uint8Array): void {
  if (uncompressed.byteLength !== 65 || uncompressed[0] !== 0x04) invalid("P-256 point must be 65-byte uncompressed");
  try {
    p256.Point.fromBytes(uncompressed).assertValidity();
  } catch {
    invalid("P-256 point is not on the curve");
  }
}
function spkiEncode(kind: "ed25519-public" | "ecdh-public", publicBytes: Uint8Array): Uint8Array {
  return concat([kind === "ed25519-public" ? ED25519_SPKI_PREFIX : P256_SPKI_PREFIX, publicBytes]);
}
function spkiDecode(bytes: Uint8Array): { kind: "ed25519-public" | "ecdh-public"; publicBytes: Uint8Array } {
  const startsWith = (prefix: Uint8Array) =>
    bytes.byteLength > prefix.byteLength && prefix.every((b, i) => bytes[i] === b);
  if (startsWith(ED25519_SPKI_PREFIX) && bytes.byteLength === ED25519_SPKI_PREFIX.byteLength + 32) {
    return { kind: "ed25519-public", publicBytes: bytes.slice(ED25519_SPKI_PREFIX.byteLength) };
  }
  if (startsWith(P256_SPKI_PREFIX) && bytes.byteLength === P256_SPKI_PREFIX.byteLength + 65) {
    const publicBytes = bytes.slice(P256_SPKI_PREFIX.byteLength);
    assertP256Point(publicBytes);
    return { kind: "ecdh-public", publicBytes };
  }
  return invalid("SPKI is neither Ed25519 nor P-256") as never;
}

export function createPureJsSubtle(options?: PureJsSubtleOptions): SubtleCrypto {
  const randomBytes = (count: number): Uint8Array => {
    if (options?.randomBytes) {
      const out = options.randomBytes(count);
      if (!(out instanceof Uint8Array) || out.byteLength !== count) invalid("randomBytes must return count bytes");
      return Uint8Array.from(out);
    }
    const webCrypto = (globalThis as { crypto?: Crypto }).crypto;
    if (!webCrypto?.getRandomValues) {
      return unsupported(
        "no randomness available (globalThis.crypto.getRandomValues missing); pass PureJsSubtleOptions.randomBytes",
      ) as never;
    }
    const out = new Uint8Array(count);
    webCrypto.getRandomValues(out); // method call: Node requires this === Crypto
    return out;
  };

  const hkdfBytes = (
    hashName: string,
    ikm: Uint8Array,
    salt: Uint8Array,
    info: Uint8Array,
    length: number,
  ): Uint8Array => {
    const hash = hashName === "SHA-256" ? sha256 : hashName === "SHA-512" ? sha512 : undefined;
    if (!hash) return unsupported(`HKDF hash ${hashName} is not supported by the fallback`) as never;
    return hkdf(hash, ikm, salt, info, length);
  };

  const subtle = {
    async digest(algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> {
      const name = algName(algorithm).toUpperCase();
      const bytes = bytesOf(data as Uint8Array);
      if (name === "SHA-256") return toBuffer(sha256(bytes));
      if (name === "SHA-512") return toBuffer(sha512(bytes));
      return unsupported(`digest ${name} is not supported by the fallback`) as never;
    },

    async generateKey(
      algorithm: AlgorithmIdentifier,
      extractable: boolean,
      keyUsages: KeyUsage[],
    ): Promise<CryptoKeyPair> {
      const name = algName(algorithm);
      if (name === "Ed25519") {
        const seed = randomBytes(32);
        const pub = edPublicFromSeed(seed);
        const privUsages = keyUsages.filter((u) => u === "sign") as KeyUsage[];
        const pubUsages = keyUsages.filter((u) => u === "verify") as KeyUsage[];
        return {
          privateKey: new PureJsCryptoKey({ kind: "ed25519-private", extractable, usages: privUsages, secret: seed, publicBytes: pub }) as unknown as CryptoKey,
          publicKey: new PureJsCryptoKey({ kind: "ed25519-public", extractable: true, usages: pubUsages, secret: null, publicBytes: pub }) as unknown as CryptoKey,
        };
      }
      if (name === "ECDH") {
        const rec = algRecord(algorithm);
        if (rec.namedCurve !== "P-256") unsupported(`ECDH curve ${String(rec.namedCurve)} is not supported (P-256 only)`);
        let scalar = randomBytes(32);
        while (!p256.utils.isValidSecretKey(scalar)) scalar = randomBytes(32);
        const pub = ecPublicFromScalar(scalar);
        const privUsages = keyUsages.filter((u) => u === "deriveBits" || u === "deriveKey") as KeyUsage[];
        return {
          privateKey: new PureJsCryptoKey({ kind: "ecdh-private", extractable, usages: privUsages, secret: scalar, publicBytes: pub }) as unknown as CryptoKey,
          publicKey: new PureJsCryptoKey({ kind: "ecdh-public", extractable: true, usages: [], secret: null, publicBytes: pub }) as unknown as CryptoKey,
        };
      }
      return unsupported(`generateKey ${name} is not supported by the fallback`) as never;
    },

    async importKey(
      format: string,
      keyData: BufferSource | JsonWebKey,
      algorithm: AlgorithmIdentifier,
      extractable: boolean,
      keyUsages: KeyUsage[],
    ): Promise<CryptoKey> {
      const name = algName(algorithm);
      const rec = algRecord(algorithm);
      const make = (init: ConstructorParameters<typeof PureJsCryptoKey>[0]) =>
        new PureJsCryptoKey(init) as unknown as CryptoKey;

      if (format === "raw") {
        const bytes = bytesOf(keyData as Uint8Array);
        if (name === "HKDF") {
          return make({ kind: "hkdf-raw", extractable, usages: [...keyUsages], secret: bytes, publicBytes: null, hash: typeof rec.hash === "string" ? rec.hash : "SHA-256" });
        }
        if (name === "AES-GCM") {
          if (![16, 24, 32].includes(bytes.byteLength)) invalid("AES-GCM raw key must be 16, 24 or 32 bytes");
          return make({ kind: "aes-gcm", extractable, usages: [...keyUsages], secret: bytes, publicBytes: null });
        }
        if (name === "Ed25519" && bytes.byteLength === 32) {
          // Raw Ed25519 import here is the public key only (verify); private raw is a declared limit.
          if (!keyUsages.includes("verify")) unsupported("raw Ed25519 private import is not supported by the fallback");
          return make({ kind: "ed25519-public", extractable, usages: [...keyUsages], secret: null, publicBytes: bytes });
        }
        return unsupported(`raw importKey for ${name} is not supported by the fallback`) as never;
      }

      if (format === "spki") {
        const bytes = bytesOf(keyData as Uint8Array);
        const { kind, publicBytes } = spkiDecode(bytes);
        if (name === "Ed25519" && kind === "ed25519-public") {
          return make({ kind, extractable, usages: [...keyUsages], secret: null, publicBytes });
        }
        if (name === "ECDH" && kind === "ecdh-public") {
          if (rec.namedCurve !== "P-256") unsupported("ECDH SPKI namedCurve must be P-256");
          return make({ kind, extractable, usages: [...keyUsages], secret: null, publicBytes });
        }
        return invalid(`SPKI key does not match algorithm ${name}`) as never;
      }

      if (format === "jwk") {
        const jwk = keyData as JsonWebKey;
        if (name === "Ed25519") {
          if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string") invalid("JWK must be OKP Ed25519 with x");
          const pub = b64urlDecode(jwk.x);
          if (pub.byteLength !== 32) invalid("Ed25519 JWK x must decode to 32 bytes");
          if (typeof jwk.d === "string") {
            const seed = b64urlDecode(jwk.d);
            if (seed.byteLength !== 32) invalid("Ed25519 JWK d must decode to 32 bytes");
            const derived = edPublicFromSeed(seed);
            if (!derived.every((b, i) => b === pub[i])) invalid("Ed25519 JWK x does not match d");
            return make({ kind: "ed25519-private", extractable, usages: [...keyUsages], secret: seed, publicBytes: derived });
          }
          return make({ kind: "ed25519-public", extractable, usages: [...keyUsages], secret: null, publicBytes: pub });
        }
        if (name === "ECDH") {
          if (rec.namedCurve !== "P-256" || jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
            invalid("JWK must be EC P-256 with x and y");
          }
          const x = b64urlDecode(jwk.x);
          const y = b64urlDecode(jwk.y);
          if (x.byteLength !== 32 || y.byteLength !== 32) invalid("P-256 JWK x/y must decode to 32 bytes");
          const pub = concat([Uint8Array.from([0x04]), x, y]);
          assertP256Point(pub);
          if (typeof jwk.d === "string") {
            const scalar = b64urlDecode(jwk.d);
            const derived = ecPublicFromScalar(scalar);
            if (!derived.every((b, i) => b === pub[i])) invalid("P-256 JWK x/y do not match d");
            return make({ kind: "ecdh-private", extractable, usages: [...keyUsages], secret: scalar, publicBytes: derived });
          }
          return make({ kind: "ecdh-public", extractable, usages: [...keyUsages], secret: null, publicBytes: pub });
        }
        if (name === "AES-GCM" && jwk.kty === "oct" && typeof jwk.k === "string") {
          const bytes = b64urlDecode(jwk.k);
          if (![16, 24, 32].includes(bytes.byteLength)) invalid("AES JWK k must decode to 16, 24 or 32 bytes");
          return make({ kind: "aes-gcm", extractable, usages: [...keyUsages], secret: bytes, publicBytes: null });
        }
        return unsupported(`JWK importKey for ${name} is not supported by the fallback`) as never;
      }

      return unsupported(`importKey format ${format} is not supported by the fallback (pkcs8 is a declared limit)`) as never;
    },

    async exportKey(format: string, key: CryptoKey): Promise<ArrayBuffer | JsonWebKey> {
      const pure = asPureKey(key, "exportKey");
      if (!pure.extractable) {
        throw namedError("InvalidAccessError", "exportKey: key is not extractable");
      }
      if (format === "spki") {
        if (pure.kind !== "ed25519-public" && pure.kind !== "ecdh-public") invalid("exportKey spki requires a public key");
        return toBuffer(spkiEncode(pure.kind, pure.publicBytes!));
      }
      if (format === "jwk") {
        if (pure.kind === "ed25519-public") return { kty: "OKP", crv: "Ed25519", x: b64urlEncode(pure.publicBytes!) };
        if (pure.kind === "ed25519-private") {
          return { kty: "OKP", crv: "Ed25519", x: b64urlEncode(pure.publicBytes!), d: b64urlEncode(pure.secret!) };
        }
        if (pure.kind === "ecdh-public" || pure.kind === "ecdh-private") {
          const jwk: JsonWebKey = {
            kty: "EC",
            crv: "P-256",
            x: b64urlEncode(pure.publicBytes!.subarray(1, 33)),
            y: b64urlEncode(pure.publicBytes!.subarray(33, 65)),
          };
          if (pure.kind === "ecdh-private") jwk.d = b64urlEncode(pure.secret!);
          return jwk;
        }
        if (pure.kind === "aes-gcm") return { kty: "oct", k: b64urlEncode(pure.secret!) };
        return unsupported("exportKey jwk for HKDF keys is not supported by the fallback") as never;
      }
      if (format === "raw") {
        if (pure.kind === "aes-gcm" || pure.kind === "hkdf-raw") return toBuffer(pure.secret!);
        if (pure.kind === "ed25519-public" || pure.kind === "ecdh-public") return toBuffer(pure.publicBytes!);
        return unsupported("raw export of asymmetric private keys is not supported by the fallback") as never;
      }
      return unsupported(`exportKey format ${format} is not supported by the fallback (pkcs8 is a declared limit)`) as never;
    },

    async deriveBits(
      algorithm: AlgorithmIdentifier,
      baseKey: CryptoKey,
      length: number,
    ): Promise<ArrayBuffer> {
      const name = algName(algorithm);
      const rec = algRecord(algorithm);
      const pureKey = asPureKey(baseKey, "deriveBits");
      if (!Number.isInteger(length) || length <= 0 || length % 8 !== 0) invalid("deriveBits length must be a positive multiple of 8");
      if (name === "HKDF") {
        requireKind(pureKey, ["hkdf-raw"], "deriveBits HKDF");
        requireUsage(pureKey, "deriveBits", "deriveBits HKDF");
        const hashName = typeof rec.hash === "string" ? rec.hash : pureKey.hash;
        const salt = rec.salt !== undefined ? bytesOf(rec.salt as Uint8Array) : new Uint8Array();
        const info = rec.info !== undefined ? bytesOf(rec.info as Uint8Array) : new Uint8Array();
        return toBuffer(hkdfBytes(hashName, pureKey.secret!, salt, info, length / 8));
      }
      if (name === "ECDH") {
        requireKind(pureKey, ["ecdh-private"], "deriveBits ECDH");
        requireUsage(pureKey, "deriveBits", "deriveBits ECDH");
        if (length !== 256) unsupported("ECDH deriveBits length must be 256 for P-256");
        const peer = asPureKey(rec.public as CryptoKey, "deriveBits ECDH public");
        requireKind(peer, ["ecdh-public"], "deriveBits ECDH public");
        // noble returns the compressed shared point (33B); WebCrypto returns only X (32B).
        const shared = p256.getSharedSecret(pureKey.secret!, peer.publicBytes!);
        return toBuffer(shared.slice(1, 33));
      }
      return unsupported(`deriveBits ${name} is not supported by the fallback`) as never;
    },

    async deriveKey(
      algorithm: AlgorithmIdentifier,
      baseKey: CryptoKey,
      derivedKeyType: AlgorithmIdentifier,
      extractable: boolean,
      keyUsages: KeyUsage[],
    ): Promise<CryptoKey> {
      const name = algName(algorithm);
      if (name !== "HKDF") return unsupported(`deriveKey ${name} is not supported by the fallback`) as never;
      const pureKey = asPureKey(baseKey, "deriveKey");
      requireKind(pureKey, ["hkdf-raw"], "deriveKey HKDF");
      requireUsage(pureKey, "deriveKey", "deriveKey HKDF");
      const rec = algRecord(algorithm);
      const derivedRec = algRecord(derivedKeyType);
      if (derivedRec.name !== "AES-GCM") unsupported("deriveKey HKDF target must be AES-GCM in the fallback");
      const bits = derivedRec.length as number;
      if (![128, 192, 256].includes(bits)) invalid("AES-GCM derived length must be 128, 192 or 256");
      const hashName = typeof rec.hash === "string" ? rec.hash : pureKey.hash;
      const salt = rec.salt !== undefined ? bytesOf(rec.salt as Uint8Array) : new Uint8Array();
      const info = rec.info !== undefined ? bytesOf(rec.info as Uint8Array) : new Uint8Array();
      const derived = hkdfBytes(hashName, pureKey.secret!, salt, info, bits / 8);
      return new PureJsCryptoKey({
        kind: "aes-gcm",
        extractable,
        usages: [...keyUsages],
        secret: derived,
        publicBytes: null,
      }) as unknown as CryptoKey;
    },

    async sign(algorithm: AlgorithmIdentifier, key: CryptoKey, data: BufferSource): Promise<ArrayBuffer> {
      if (algName(algorithm) !== "Ed25519") unsupported("sign is only supported for Ed25519 in the fallback");
      const pureKey = requireKind(asPureKey(key, "sign"), ["ed25519-private"], "sign");
      requireUsage(pureKey, "sign", "sign");
      return toBuffer(ed25519.sign(bytesOf(data as Uint8Array), pureKey.secret!));
    },

    async verify(
      algorithm: AlgorithmIdentifier,
      key: CryptoKey,
      signature: BufferSource,
      data: BufferSource,
    ): Promise<boolean> {
      if (algName(algorithm) !== "Ed25519") unsupported("verify is only supported for Ed25519 in the fallback");
      const pureKey = requireKind(asPureKey(key, "verify"), ["ed25519-public"], "verify");
      requireUsage(pureKey, "verify", "verify");
      try {
        return ed25519.verify(bytesOf(signature as Uint8Array), bytesOf(data as Uint8Array), pureKey.publicBytes!);
      } catch {
        return false;
      }
    },

    async encrypt(algorithm: AlgorithmIdentifier, key: CryptoKey, data: BufferSource): Promise<ArrayBuffer> {
      const rec = algRecord(algorithm);
      if (rec.name !== "AES-GCM") unsupported("encrypt is only supported for AES-GCM in the fallback");
      if (rec.tagLength !== undefined && rec.tagLength !== 128) unsupported("AES-GCM tagLength must be 128 in the fallback");
      const pureKey = requireKind(asPureKey(key, "encrypt"), ["aes-gcm"], "encrypt");
      requireUsage(pureKey, "encrypt", "encrypt");
      const iv = bytesOf(rec.iv as Uint8Array);
      if (iv.byteLength !== 12) invalid("AES-GCM iv must be 12 bytes");
      const aad = rec.additionalData !== undefined ? bytesOf(rec.additionalData as Uint8Array) : undefined;
      // noble appends the 16-byte tag: ciphertext||tag, identical framing to WebCrypto.
      return toBuffer(gcm(pureKey.secret!, iv, aad).encrypt(bytesOf(data as Uint8Array)));
    },

    async decrypt(algorithm: AlgorithmIdentifier, key: CryptoKey, data: BufferSource): Promise<ArrayBuffer> {
      const rec = algRecord(algorithm);
      if (rec.name !== "AES-GCM") unsupported("decrypt is only supported for AES-GCM in the fallback");
      if (rec.tagLength !== undefined && rec.tagLength !== 128) unsupported("AES-GCM tagLength must be 128 in the fallback");
      const pureKey = requireKind(asPureKey(key, "decrypt"), ["aes-gcm"], "decrypt");
      requireUsage(pureKey, "decrypt", "decrypt");
      const iv = bytesOf(rec.iv as Uint8Array);
      if (iv.byteLength !== 12) invalid("AES-GCM iv must be 12 bytes");
      const aad = rec.additionalData !== undefined ? bytesOf(rec.additionalData as Uint8Array) : undefined;
      return toBuffer(gcm(pureKey.secret!, iv, aad).decrypt(bytesOf(data as Uint8Array)));
    },
  };

  return subtle as unknown as SubtleCrypto;
}
