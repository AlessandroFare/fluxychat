/**
 * Platform port for the framework-agnostic core.
 *
 * Every capability is optional: `resolvePlatform` fills the gaps with the
 * feature-detected browser defaults. React Native injects its own adapter
 * (AsyncStorage, AppState, base64/text codecs) instead of relying on DOM APIs.
 */

export interface FluxyKeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

export interface FluxyBase64 {
  encode(bytes: Uint8Array): string;
  decode(text: string): Uint8Array;
}

export interface FluxyTextCodec {
  encode(text: string): Uint8Array;
  decode(bytes: Uint8Array): string;
}

export interface FluxyPlatformCrypto {
  randomUUID?(): string;
  randomValues?(array: Uint8Array): Uint8Array;
  /** AES-GCM for room E2E content. Hermes has none without a native polyfill. */
  subtle?: SubtleCrypto;
  /**
   * Opt-in declaration: when no `subtle` is available, confidential-crypto may
   * use its pure-JS noble fallback (not constant-time; JS-heap key material).
   * Absent/false keeps the spike fail-closed. See confidential-subtle-fallback.
   */
  enablePureJsFallback?: boolean;
}

/** All capabilities are optional; the default uses globals with feature detection. */
export interface FluxyPlatform {
  isHidden?(): boolean;
  onVisibilityChange?(listener: (hidden: boolean) => void): () => void;
  storage?: FluxyKeyValueStorage;
  base64?: FluxyBase64;
  textCodec?: FluxyTextCodec;
  createWebSocket?(url: string): WebSocket;
  crypto?: FluxyPlatformCrypto;
  now?(): number;
}

/** Platform with the always-available capabilities resolved. */
export type ResolvedFluxyPlatform = Omit<FluxyPlatform, "base64" | "textCodec" | "now"> &
  Required<Pick<FluxyPlatform, "base64" | "textCodec" | "now">>;

function missing(capability: string): never {
  throw new Error(
    `${capability} is not available on this platform; pass it through FluxyPlatform`,
  );
}

function utf8Encode(text: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
  return missing("TextEncoder (FluxyPlatform.textCodec)");
}

function utf8Decode(bytes: Uint8Array): string {
  if (typeof TextDecoder !== "undefined") return new TextDecoder().decode(bytes);
  return missing("TextDecoder (FluxyPlatform.textCodec)");
}

function base64Encode(bytes: Uint8Array): string {
  if (typeof btoa !== "function") return missing("btoa (FluxyPlatform.base64)");
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64Decode(text: string): Uint8Array {
  if (typeof atob !== "function") return missing("atob (FluxyPlatform.base64)");
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function browserStorage(): FluxyKeyValueStorage | undefined {
  if (typeof localStorage === "undefined") return undefined;
  return {
    getItem: (key) => Promise.resolve(localStorage.getItem(key)),
    setItem: (key, value) => {
      localStorage.setItem(key, value);
      return Promise.resolve();
    },
    removeItem: (key) => {
      localStorage.removeItem(key);
      return Promise.resolve();
    },
  };
}

function browserCrypto(): FluxyPlatformCrypto | undefined {
  if (typeof globalThis.crypto === "undefined") return undefined;
  const webCrypto = globalThis.crypto;
  return {
    randomUUID: webCrypto.randomUUID ? () => webCrypto.randomUUID() : undefined,
    randomValues: webCrypto.getRandomValues
      ? (array) => webCrypto.getRandomValues(array)
      : undefined,
    subtle: webCrypto.subtle,
  };
}

/** Default platform: browser/Node globals, feature-detected. */
export const browserPlatform: FluxyPlatform = {
  isHidden: () =>
    typeof document !== "undefined" && document.visibilityState === "hidden",
  onVisibilityChange: (listener) => {
    if (typeof document === "undefined") return () => {};
    const handler = () => listener(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  },
  get storage() {
    return browserStorage();
  },
  base64: { encode: base64Encode, decode: base64Decode },
  textCodec: { encode: utf8Encode, decode: utf8Decode },
  createWebSocket:
    typeof WebSocket !== "undefined" ? (url) => new WebSocket(url) : undefined,
  get crypto() {
    return browserCrypto();
  },
  now: () => Date.now(),
};

function withoutUndefined(platform: FluxyPlatform): FluxyPlatform {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(platform)) {
    if (value !== undefined) out[key] = value;
  }
  return out as FluxyPlatform;
}

/** Merge an adapter over the browser defaults (adapter values win when defined). */
export function resolvePlatform(platform: FluxyPlatform = {}): ResolvedFluxyPlatform {
  const merged = { ...browserPlatform, ...withoutUndefined(platform) };
  return {
    ...merged,
    base64: merged.base64 ?? browserPlatform.base64!,
    textCodec: merged.textCodec ?? browserPlatform.textCodec!,
    now: merged.now ?? (() => Date.now()),
  };
}
