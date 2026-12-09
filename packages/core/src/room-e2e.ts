import { resolvePlatform, type FluxyPlatform } from "./platform";

const ROOM_CONTENT_ENVELOPE_PREFIX = '{"e2e":1';

export interface FluxyRoomContentEnvelope {
  e2e: 1;
  v: 1;
  c: string;
  iv: string;
}

export function isRoomContentEnvelope(content: string | null | undefined): boolean {
  if (!content || typeof content !== "string") return false;
  if (!content.startsWith(ROOM_CONTENT_ENVELOPE_PREFIX)) return false;
  try {
    const parsed = JSON.parse(content) as FluxyRoomContentEnvelope;
    return parsed.e2e === 1 && typeof parsed.c === "string" && typeof parsed.iv === "string";
  } catch {
    return false;
  }
}

/** WebCrypto BufferSource wants an ArrayBuffer-backed view (TS 5.9 typed arrays). */
function asBufferSource(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function importAesKey(keyB64: string, platform: FluxyPlatform): Promise<CryptoKey> {
  const resolved = resolvePlatform(platform);
  const keyBytes = resolved.base64.decode(keyB64.trim());
  if (keyBytes.byteLength !== 32) {
    throw new Error("Room content key must be 32 bytes (base64-encoded)");
  }
  const subtle = resolved.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      "crypto.subtle (AES-GCM) is not available on this platform; provide FluxyPlatform.crypto.subtle",
    );
  }
  return subtle.importKey("raw", asBufferSource(keyBytes), { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

function randomIv(platform: FluxyPlatform): Uint8Array {
  const iv = new Uint8Array(12);
  const randomValues = platform.crypto?.randomValues;
  if (!randomValues) {
    throw new Error(
      "crypto.getRandomValues is not available on this platform; provide FluxyPlatform.crypto.randomValues",
    );
  }
  randomValues(iv);
  return iv;
}

export async function encryptRoomContent(
  plaintext: string,
  keyB64: string,
  platform: FluxyPlatform = {},
): Promise<string> {
  const resolved = resolvePlatform(platform);
  const key = await importAesKey(keyB64, platform);
  const iv = randomIv(resolved);
  const ct = await resolved.crypto!.subtle!.encrypt(
    { name: "AES-GCM", iv: asBufferSource(iv) },
    key,
    asBufferSource(resolved.textCodec.encode(plaintext)),
  );
  const envelope: FluxyRoomContentEnvelope = {
    e2e: 1,
    v: 1,
    c: resolved.base64.encode(new Uint8Array(ct)),
    iv: resolved.base64.encode(iv),
  };
  return JSON.stringify(envelope);
}

export async function decryptRoomContent(
  content: string,
  keyB64: string,
  platform: FluxyPlatform = {},
): Promise<string> {
  if (!isRoomContentEnvelope(content)) return content;
  const resolved = resolvePlatform(platform);
  const envelope = JSON.parse(content) as FluxyRoomContentEnvelope;
  const key = await importAesKey(keyB64, platform);
  const pt = await resolved.crypto!.subtle!.decrypt(
    { name: "AES-GCM", iv: asBufferSource(resolved.base64.decode(envelope.iv)) },
    key,
    asBufferSource(resolved.base64.decode(envelope.c)),
  );
  return resolved.textCodec.decode(new Uint8Array(pt));
}
