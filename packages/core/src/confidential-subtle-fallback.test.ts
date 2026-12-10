import { describe, expect, it } from "vitest";
import {
  ConfidentialCryptoError,
  base64UrlEncode,
  createPureJsSubtle,
  exportSeedBackupCode,
  generateIdentityFromSeed,
  generateRoomSecret,
  importSeedBackupCode,
  openMessage,
  sealMessage,
  unwrapRoomSecret,
  wrapRoomSecret,
  type ConfidentialCryptoOptions,
  type ConfidentialIdentity,
} from "./confidential-crypto";
import { createPureJsSubtle as createDirect } from "./confidential-subtle-fallback";

const SEED_A = Uint8Array.from({ length: 32 }, (_, i) => i); // same fixed seed as confidential-crypto.test.ts
const SEED_B = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
const ROOM = { roomId: "room-vector", epoch: 3, deviceId: "device-signer-1", clientMessageId: "msg-1" };
// Pinned WebCrypto vectors (seed 0..31) from confidential-crypto.test.ts.
const SIGN_SPKI = "MCowBQYDK2VwAyEARsHcowxJ2_AfmHyLknh0Tz-MVFzS6x88Q2sjeA9WqPo";
const WRAP_SPKI =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEXThRrMr81x7-SEtuIuwK626DR19r1tkwEr1LKAyS1RFg3BmqbhxmLWK5qdc8AQkFWrwDi_67N8DF7uGRIj5zfg";

const pure = (): ConfidentialCryptoOptions => ({ subtle: createPureJsSubtle() });
const pureOptIn: ConfidentialCryptoOptions = { subtle: undefined, enablePureJsFallback: true };
const pureViaPlatform: ConfidentialCryptoOptions = {
  platform: {
    crypto: {
      enablePureJsFallback: true,
      randomValues: (array) => globalThis.crypto.getRandomValues(array),
    },
  },
};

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

function expectPinned(identity: ConfidentialIdentity): void {
  expect(identity.signPublicKeySpki).toBe(SIGN_SPKI);
  expect(identity.wrapPublicKeySpki).toBe(WRAP_SPKI);
  expect(identity.signFingerprint).toBe("zqpcsSLtWJ6s5KfE");
  expect(identity.wrapFingerprint).toBe("sF8XyerfI-_Dd6YL");
}

describe("pure-JS fallback identity (deterministic, same vectors as WebCrypto)", () => {
  it("derives the pinned SPKI/fingerprints via an injected fallback subtle", async () => {
    expectPinned(await generateIdentityFromSeed(SEED_A, pure()));
  });

  it("same identity via the enablePureJsFallback opt-in (subtle explicitly undefined)", async () => {
    expectPinned(await generateIdentityFromSeed(SEED_A, pureOptIn));
  });

  it("same identity via platform.crypto.enablePureJsFallback with no subtle on the platform", async () => {
    expectPinned(await generateIdentityFromSeed(SEED_A, pureViaPlatform));
  });

  it("direct factory and re-exported factory are the same function surface", async () => {
    expect(createDirect).toBeTypeOf("function");
    const viaDirect = await generateIdentityFromSeed(SEED_A, { subtle: createDirect() });
    expectPinned(viaDirect);
  });

  it("seed backup code round-trips through the fallback digest", async () => {
    const code = await exportSeedBackupCode(SEED_A, pure());
    expect(base64UrlEncode(await importSeedBackupCode(code, pure()))).toBe(base64UrlEncode(SEED_A));
  });
});

describe("opt-in semantics: default stays fail-closed", () => {
  it("subtle: undefined without the flag still throws missing_subtle", async () => {
    await expectCode(generateIdentityFromSeed(SEED_A, { subtle: undefined }), "missing_subtle");
  });

  it("a real subtle still wins over the flag (fallback only when none is available)", async () => {
    const identity = await generateIdentityFromSeed(SEED_A, {
      enablePureJsFallback: true,
      subtle: globalThis.crypto.subtle,
    });
    expectPinned(identity);
  });
});

describe("fallback subtle surface vs WebCrypto", () => {
  it("digest SHA-256/SHA-512 match WebCrypto byte-for-byte", async () => {
    const data = new TextEncoder().encode("fluxy ⚡");
    for (const name of ["SHA-256", "SHA-512"] as const) {
      const expected = new Uint8Array(await globalThis.crypto.subtle.digest(name, data));
      const got = new Uint8Array(await createPureJsSubtle().digest(name, data));
      expect(base64UrlEncode(got)).toBe(base64UrlEncode(expected));
    }
  });

  it("exportKey on a non-extractable key and pkcs8 export fail loudly (declared limits)", async () => {
    const identity = await generateIdentityFromSeed(SEED_A, pure());
    const fallback = createPureJsSubtle();
    await expect(fallback.exportKey("jwk", identity.wrapPrivateKey)).rejects.toThrow(/not extractable/);
    await expect(fallback.exportKey("pkcs8", identity.wrapPrivateKey)).rejects.toThrow(/not extractable/);
    const extractablePub = identity.wrapPublicKey; // imported extractable: true
    await expect(fallback.exportKey("pkcs8", extractablePub)).rejects.toThrow(/pkcs8.*declared limit/);
    await expect(fallback.exportKey("spki", extractablePub)).resolves.toBeInstanceOf(ArrayBuffer);
  });
});

describe("cross-path wrap/unwrap and seal/open", () => {
  it("wrap with WebCrypto -> unwrap with fallback, and vice versa", async () => {
    const signerWeb = await generateIdentityFromSeed(SEED_A);
    const recipWeb = await generateIdentityFromSeed(SEED_B);
    const signerPure = await generateIdentityFromSeed(SEED_A, pure());
    const recipPure = await generateIdentityFromSeed(SEED_B, pure());
    const secret = generateRoomSecret();
    const ctx = { roomId: ROOM.roomId, epoch: ROOM.epoch, fromDeviceId: ROOM.deviceId };

    // WebCrypto wrap (public key as SPKI string) -> fallback unwrap.
    const envWeb = await wrapRoomSecret(secret, recipWeb.wrapPublicKeySpki, signerWeb.signPrivateKey, ctx);
    const openedByPure = await unwrapRoomSecret(
      envWeb,
      recipPure.wrapPrivateKey,
      { roomId: ROOM.roomId, epoch: ROOM.epoch },
      signerPure.signPublicKeySpki,
      { ...pure(), recipientPublicKey: recipPure.wrapPublicKeySpki },
    );
    expect(base64UrlEncode(openedByPure)).toBe(base64UrlEncode(secret));

    // Fallback wrap -> WebCrypto unwrap.
    const envPure = await wrapRoomSecret(secret, recipPure.wrapPublicKeySpki, signerPure.signPrivateKey, ctx, pure());
    const openedByWeb = await unwrapRoomSecret(
      envPure,
      recipWeb.wrapPrivateKey,
      { roomId: ROOM.roomId, epoch: ROOM.epoch },
      signerWeb.signPublicKeySpki,
      { recipientPublicKey: recipWeb.wrapPublicKeySpki },
    );
    expect(base64UrlEncode(openedByWeb)).toBe(base64UrlEncode(secret));

    // Pure-only round-trip (fallback identity keys as CryptoKey inputs).
    const envPureKeys = await wrapRoomSecret(secret, recipPure.wrapPublicKey, signerPure.signPrivateKey, ctx, pure());
    const openedPureKeys = await unwrapRoomSecret(
      envPureKeys,
      recipPure.wrapPrivateKey,
      { roomId: ROOM.roomId, epoch: ROOM.epoch },
      signerPure.signPublicKey,
      pure(),
    );
    expect(base64UrlEncode(openedPureKeys)).toBe(base64UrlEncode(secret));
  });

  it("seal with WebCrypto -> open with fallback, and vice versa", async () => {
    const signerWeb = await generateIdentityFromSeed(SEED_A);
    const signerPure = await generateIdentityFromSeed(SEED_A, pure());
    const secret = generateRoomSecret();
    const text = "hello confidential 🔐";

    const sealedWeb = await sealMessage(secret, text, {
      ...ROOM,
      signKey: signerWeb.signPrivateKey,
      signPublicKey: signerWeb.signPublicKey,
    });
    expect(await openMessage(sealedWeb, secret, ROOM, signerPure.signPublicKeySpki, pure())).toBe(text);

    const sealedPure = await sealMessage(
      secret,
      text,
      { ...ROOM, signKey: signerPure.signPrivateKey, signPublicKey: signerPure.signPublicKey },
      pure(),
    );
    expect(await openMessage(sealedPure, secret, ROOM, signerWeb.signPublicKeySpki)).toBe(text);
    expect(await openMessage(sealedPure, secret, ROOM, signerPure.signPublicKeySpki, pure())).toBe(text);
  });
});

describe("tamper is rejected through the fallback too", () => {
  it("tampered wrap signature / wrong signer -> bad_signature under fallback", async () => {
    const signer = await generateIdentityFromSeed(SEED_A, pure());
    const recip = await generateIdentityFromSeed(SEED_B, pure());
    const secret = generateRoomSecret();
    const env = await wrapRoomSecret(secret, recip.wrapPublicKeySpki, signer.signPrivateKey, {
      roomId: ROOM.roomId,
      epoch: ROOM.epoch,
      fromDeviceId: ROOM.deviceId,
    }, pure());
    const expected = { roomId: ROOM.roomId, epoch: ROOM.epoch };
    await expectCode(
      unwrapRoomSecret({ ...env, sig: flipFirstChar(env.sig) }, recip.wrapPrivateKey, expected, signer.signPublicKeySpki, pure()),
      "bad_signature",
    );
    await expectCode(
      unwrapRoomSecret(env, recip.wrapPrivateKey, expected, recip.signPublicKeySpki, pure()),
      "bad_signature",
    );
    const outsider = await generateIdentityFromSeed(new Uint8Array(32).fill(7), pure());
    await expectCode(
      unwrapRoomSecret(env, outsider.wrapPrivateKey, expected, signer.signPublicKeySpki, pure()),
      "decrypt_failed",
    );
  });

  it("tampered message ciphertext/signature and wrong secret are rejected under fallback", async () => {
    const signer = await generateIdentityFromSeed(SEED_A, pure());
    const secret = generateRoomSecret();
    const env = await sealMessage(secret, "secret text", { ...ROOM, signKey: signer.signPrivateKey }, pure());
    await expectCode(
      openMessage({ ...env, c: flipFirstChar(env.c) }, secret, ROOM, signer.signPublicKeySpki, pure()),
      "bad_signature",
    );
    await expectCode(
      openMessage({ ...env, sig: flipFirstChar(env.sig) }, secret, ROOM, signer.signPublicKeySpki, pure()),
      "bad_signature",
    );
    await expectCode(
      openMessage(env, generateRoomSecret(), ROOM, signer.signPublicKeySpki, pure()),
      "decrypt_failed",
    );
  });
});
