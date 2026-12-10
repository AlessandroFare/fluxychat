// Per-device demo guest identity: the worker mints `demo-guest:<deviceId>`
// as the JWT subject, so each browser/device is a distinct presence in the
// shared demo room. The id is not a credential — the JWT stays in memory —
// it only separates this device's presence/messages from other visitors'.

export const DEMO_DEVICE_ID_STORAGE_KEY = "fluxychat.demo.deviceId";

const DEMO_DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function isValidDemoDeviceId(value: unknown): value is string {
  return typeof value === "string" && DEMO_DEVICE_ID_RE.test(value);
}

function randomOpaqueId(): string {
  const c = globalThis.crypto;
  try {
    if (c?.randomUUID) return c.randomUUID();
  } catch {
    // Fall through to the byte fallback below.
  }
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

interface DemoDeviceIdStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function safeLocalStorage(): DemoDeviceIdStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Returns the stored device id, generating and persisting a new one when
 * absent/invalid. Storage failures (private mode, SSR) degrade to an
 * ephemeral id instead of throwing.
 */
export function getOrCreateDemoDeviceId(
  storage?: DemoDeviceIdStorage | null,
): string {
  const store = storage === undefined ? safeLocalStorage() : storage;
  try {
    const existing = store?.getItem(DEMO_DEVICE_ID_STORAGE_KEY);
    if (isValidDemoDeviceId(existing)) return existing;
  } catch {
    // Storage unavailable — fall through to an ephemeral id.
  }
  const generated = randomOpaqueId();
  try {
    store?.setItem(DEMO_DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // Non-fatal: the ephemeral id still scopes this session.
  }
  return generated;
}
