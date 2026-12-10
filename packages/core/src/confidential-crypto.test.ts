import { beforeAll, describe, expect, it } from "vitest";
import {
  ConfidentialCryptoError,
  base64UrlDecode,
  base64UrlEncode,
  generateIdentityFromSeed,
  generateRoomSecret,
  openMessage,
  exportSeedBackupCode,
  importSeedBackupCode,
  sealMessage,
  unwrapRoomSecret,
  wrapRoomSecret,
  type ConfidentialIdentity,
  type ConfidentialMessageEnvelope,
  type ConfidentialWrapEnvelope,
} from "./confidential-crypto";

const seedFrom = (fn: (i: number) => number) => Uint8Array.from({ length: 32 }, (_, i) => fn(i));
const SEED_A = seedFrom((i) => i); // fixed vector seed: bytes 0..31
const SEED_B = seedFrom((i) => 255 - i);
const SEED_C = new Uint8Array(32).fill(7);

const ROOM = { roomId: "room-vector", epoch: 3, deviceId: "device-signer-1", clientMessageId: "msg-1" };

let signer: ConfidentialIdentity;
let recipient: ConfidentialIdentity;
let outsider: ConfidentialIdentity;
let roomSecret: Uint8Array;
let wrapEnvelope: ConfidentialWrapEnvelope;
let messageEnvelope: ConfidentialMessageEnvelope;

function flipFirstChar(value: string): string {
  return (value[0] === "A" ? "B" : "A") + value.slice(1);
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ConfidentialCryptoError);
  expect((error as ConfidentialCryptoError).code).toBe(code);
}

beforeAll(async () => {
  signer = await generateIdentityFromSeed(SEED_A);
  recipient = await generateIdentityFromSeed(SEED_B);
  outsider = await generateIdentityFromSeed(SEED_C);
  roomSecret = generateRoomSecret();
  wrapEnvelope = await wrapRoomSecret(roomSecret, recipient.wrapPublicKey, signer.signPrivateKey, {
    roomId: ROOM.roomId,
    epoch: ROOM.epoch,
    fromDeviceId: ROOM.deviceId,
  });
  messageEnvelope = await seal(roomSecret, "hello confidential 🔐");
});

async function seal(secret: Uint8Array, plaintext: string) {
  return sealMessage(secret, plaintext, {
    ...ROOM,
    signKey: signer.signPrivateKey,
    signPublicKey: signer.signPublicKey,
  });
}

describe("identity from seed", () => {
  it("is deterministic and matches the pinned fixed vector for seed 0..31", async () => {
    expect(signer.signPublicKeySpki).toBe("MCowBQYDK2VwAyEARsHcowxJ2_AfmHyLknh0Tz-MVFzS6x88Q2sjeA9WqPo");
    expect(signer.wrapPublicKeySpki).toBe(
      "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEXThRrMr81x7-SEtuIuwK626DR19r1tkwEr1LKAyS1RFg3BmqbhxmLWK5qdc8AQkFWrwDi_67N8DF7uGRIj5zfg",
    );
    expect(signer.signFingerprint).toBe("zqpcsSLtWJ6s5KfE");
    expect(signer.wrapFingerprint).toBe("sF8XyerfI-_Dd6YL");
    expect(signer.fingerprint).toBe(signer.signFingerprint);

    const again = await generateIdentityFromSeed(SEED_A);
    expect(again.signPublicKeySpki).toBe(signer.signPublicKeySpki);
    expect(again.wrapPublicKeySpki).toBe(signer.wrapPublicKeySpki);
    expect(base64UrlEncode(again.signSeed)).toBe(base64UrlEncode(signer.signSeed));
    expect(base64UrlEncode(again.wrapSeed)).toBe(base64UrlEncode(signer.wrapSeed));
  });

  it("different seed produces different keys", () => {
    expect(recipient.signPublicKeySpki).not.toBe(signer.signPublicKeySpki);
    expect(recipient.wrapPublicKeySpki).not.toBe(signer.wrapPublicKeySpki);
    expect(outsider.wrapFingerprint).not.toBe(recipient.wrapFingerprint);
  });

  it("rejects seeds that are not 32 bytes", async () => {
    await expectCode(generateIdentityFromSeed(new Uint8Array(31)), "invalid_seed");
    await expectCode(generateIdentityFromSeed(new Uint8Array(33)), "invalid_seed");
  });

  it("honors an injected platform subtle", async () => {
    const viaPlatform = await generateIdentityFromSeed(SEED_A, {
      platform: { crypto: { subtle: globalThis.crypto.subtle } },
    });
    expect(viaPlatform.signPublicKeySpki).toBe(signer.signPublicKeySpki);
    expect(viaPlatform.wrapPublicKeySpki).toBe(signer.wrapPublicKeySpki);
  });
});

describe("missing subtle fails closed", () => {
  it("identity generation throws a typed error, never a fallback", async () => {
    await expectCode(generateIdentityFromSeed(SEED_A, { subtle: undefined }), "missing_subtle");
  });

  it("seal throws a typed error instead of returning plaintext", async () => {
    await expectCode(
      sealMessage(roomSecret, "secret", { ...ROOM, signKey: signer.signPrivateKey }, { subtle: undefined }),
      "missing_subtle",
    );
  });

  it("wrap throws a typed error", async () => {
    await expectCode(
      wrapRoomSecret(
        roomSecret,
        recipient.wrapPublicKey,
        signer.signPrivateKey,
        { roomId: ROOM.roomId, epoch: ROOM.epoch, fromDeviceId: ROOM.deviceId },
        { subtle: undefined },
      ),
      "missing_subtle",
    );
  });
});

describe("room secret wrapping", () => {
  it("round-trips through JSON and unwraps for the recipient", async () => {
    const parsed = JSON.parse(JSON.stringify(wrapEnvelope)) as ConfidentialWrapEnvelope;
    const unwrapped = await unwrapRoomSecret(
      parsed,
      recipient.wrapPrivateKey,
      { roomId: ROOM.roomId, epoch: ROOM.epoch },
      signer.signPublicKeySpki,
      { recipientPublicKey: recipient.wrapPublicKeySpki },
    );
    expect(base64UrlEncode(unwrapped)).toBe(base64UrlEncode(roomSecret));
  });

  it("unwraps without a signer key when none is supplied (caller-chosen)", async () => {
    const unwrapped = await unwrapRoomSecret(wrapEnvelope, recipient.wrapPrivateKey, {
      roomId: ROOM.roomId,
      epoch: ROOM.epoch,
    });
    expect(base64UrlEncode(unwrapped)).toBe(base64UrlEncode(roomSecret));
  });

  it("a non-recipient member cannot unwrap", async () => {
    await expectCode(
      unwrapRoomSecret(
        wrapEnvelope,
        outsider.wrapPrivateKey,
        { roomId: ROOM.roomId, epoch: ROOM.epoch },
        signer.signPublicKey,
      ),
      "decrypt_failed",
    );
  });

  it("wrong expected epoch throws epoch_mismatch", async () => {
    await expectCode(
      unwrapRoomSecret(wrapEnvelope, recipient.wrapPrivateKey, { roomId: ROOM.roomId, epoch: ROOM.epoch + 1 }),
      "epoch_mismatch",
    );
  });

  it("wrong expected room throws aad_mismatch", async () => {
    await expectCode(
      unwrapRoomSecret(wrapEnvelope, recipient.wrapPrivateKey, { roomId: "other-room", epoch: ROOM.epoch }),
      "aad_mismatch",
    );
  });

  it("tampered wrapped key, signature, or wrong signer key throws bad_signature", async () => {
    const expected = { roomId: ROOM.roomId, epoch: ROOM.epoch };
    await expectCode(
      unwrapRoomSecret(
        { ...wrapEnvelope, wrappedKey: flipFirstChar(wrapEnvelope.wrappedKey) },
        recipient.wrapPrivateKey,
        expected,
        signer.signPublicKey,
      ),
      "bad_signature",
    );
    await expectCode(
      unwrapRoomSecret(
        { ...wrapEnvelope, sig: flipFirstChar(wrapEnvelope.sig) },
        recipient.wrapPrivateKey,
        expected,
        signer.signPublicKey,
      ),
      "bad_signature",
    );
    await expectCode(
      unwrapRoomSecret(wrapEnvelope, recipient.wrapPrivateKey, expected, outsider.signPublicKey),
      "bad_signature",
    );
  });

  it("rejects room secrets that are not 32 bytes", async () => {
    await expectCode(
      wrapRoomSecret(new Uint8Array(16), recipient.wrapPublicKey, signer.signPrivateKey, {
        roomId: ROOM.roomId,
        epoch: ROOM.epoch,
        fromDeviceId: ROOM.deviceId,
      }),
      "invalid_room_secret",
    );
  });
});

describe("messages", () => {
  it("round-trips through JSON", async () => {
    const parsed = JSON.parse(JSON.stringify(messageEnvelope)) as ConfidentialMessageEnvelope;
    const opened = await openMessage(parsed, roomSecret, ROOM, signer.signPublicKeySpki);
    expect(opened).toBe("hello confidential 🔐");
    expect(parsed.e2e).toBe(2);
    expect(parsed.suite).toBe("AES-256-GCM/HKDF-SHA256");
  });

  it("uses a fresh IV per message", async () => {
    const again = await seal(roomSecret, "hello confidential 🔐");
    expect(again.iv).not.toBe(messageEnvelope.iv);
    expect(again.c).not.toBe(messageEnvelope.c);
    expect(base64UrlDecode(again.iv)).toHaveLength(12);
  });

  it("wrong roomId in the expected AAD throws aad_mismatch", async () => {
    await expectCode(
      openMessage(messageEnvelope, roomSecret, { ...ROOM, roomId: "other-room" }, signer.signPublicKey),
      "aad_mismatch",
    );
  });

  it("wrong epoch throws epoch_mismatch", async () => {
    await expectCode(
      openMessage(messageEnvelope, roomSecret, { ...ROOM, epoch: ROOM.epoch + 1 }, signer.signPublicKey),
      "epoch_mismatch",
    );
  });

  it("wrong signer public key throws bad_signature", async () => {
    await expectCode(openMessage(messageEnvelope, roomSecret, ROOM, outsider.signPublicKey), "bad_signature");
  });

  it("tampered ciphertext or signature throws bad_signature (verified before decrypt)", async () => {
    await expectCode(
      openMessage({ ...messageEnvelope, c: flipFirstChar(messageEnvelope.c) }, roomSecret, ROOM, signer.signPublicKey),
      "bad_signature",
    );
    await expectCode(
      openMessage({ ...messageEnvelope, sig: flipFirstChar(messageEnvelope.sig) }, roomSecret, ROOM, signer.signPublicKey),
      "bad_signature",
    );
  });

  it("tampered header field throws (AAD binding)", async () => {
    await expectCode(
      openMessage(
        { ...messageEnvelope, clientMessageId: "other-msg" },
        roomSecret,
        ROOM,
        signer.signPublicKey,
      ),
      "aad_mismatch",
    );
  });

  it("valid signature but wrong room secret throws decrypt_failed", async () => {
    await expectCode(
      openMessage(messageEnvelope, generateRoomSecret(), ROOM, signer.signPublicKey),
      "decrypt_failed",
    );
  });

  it("rejects room secrets that are not 32 bytes", async () => {
    await expectCode(
      sealMessage(new Uint8Array(16), "x", { ...ROOM, signKey: signer.signPrivateKey }),
      "invalid_room_secret",
    );
    await expectCode(openMessage(messageEnvelope, new Uint8Array(16), ROOM, signer.signPublicKey), "invalid_room_secret");
  });
});

describe("seed backup code (fluxy-seed1, not BIP39)", () => {
  it("round-trips grouped and ungrouped forms to the same 32-byte seed", async () => {
    const code = await exportSeedBackupCode(SEED_A);
    expect(code).toMatch(/^fluxy-seed1-[A-Za-z0-9_-]{4}(-[A-Za-z0-9_-]{4}){10}$/);
    expect(base64UrlEncode(await importSeedBackupCode(code))).toBe(base64UrlEncode(SEED_A));
    const ungrouped = `fluxy-seed1-${code.slice("fluxy-seed1-".length).replace(/-/g, "")}`;
    expect(base64UrlEncode(await importSeedBackupCode(`  ${ungrouped}\n`))).toBe(base64UrlEncode(SEED_A));
    // A recovered seed derives the same identity.
    const recovered = await generateIdentityFromSeed(await importSeedBackupCode(code));
    expect(recovered.signPublicKeySpki).toBe(signer.signPublicKeySpki);
  });

  it("rejects tamper, wrong prefix, wrong length, and bad seeds as invalid_seed", async () => {
    const code = await exportSeedBackupCode(SEED_A);
    const tampered = flipFirstChar(code.slice("fluxy-seed1-".length));
    await expectCode(importSeedBackupCode(`fluxy-seed1-${tampered}`), "invalid_seed");
    await expectCode(importSeedBackupCode(code.replace("fluxy-seed1-", "fluxy-seed2-")), "invalid_seed");
    await expectCode(importSeedBackupCode(code.slice(0, -1)), "invalid_seed");
    await expectCode(importSeedBackupCode(`${code}-extra`), "invalid_seed");
    await expectCode(importSeedBackupCode(""), "invalid_seed");
    await expectCode(exportSeedBackupCode(new Uint8Array(16)), "invalid_seed");
  });
});

describe("generateRoomSecret", () => {
  it("returns distinct 32-byte secrets", () => {
    const a = generateRoomSecret();
    const b = generateRoomSecret();
    expect(a).toHaveLength(32);
    expect(b).toHaveLength(32);
    expect(base64UrlEncode(a)).not.toBe(base64UrlEncode(b));
  });
});
