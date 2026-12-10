import { describe, expect, it } from "vitest";
import {
  DEMO_DEVICE_ID_STORAGE_KEY,
  getOrCreateDemoDeviceId,
  isValidDemoDeviceId,
} from "./demo-device-id";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    dump: () => Object.fromEntries(map),
  };
}

describe("getOrCreateDemoDeviceId", () => {
  it("generates and persists a valid id when none is stored", () => {
    const storage = memoryStorage();
    const id = getOrCreateDemoDeviceId(storage);
    expect(isValidDemoDeviceId(id)).toBe(true);
    expect(storage.dump()[DEMO_DEVICE_ID_STORAGE_KEY]).toBe(id);
  });

  it("reuses the stored id on the next call (same device, same guest)", () => {
    const storage = memoryStorage({
      [DEMO_DEVICE_ID_STORAGE_KEY]: "11111111-2222-3333-4444-555555555555",
    });
    expect(getOrCreateDemoDeviceId(storage)).toBe(
      "11111111-2222-3333-4444-555555555555",
    );
  });

  it("regenerates when the stored value is invalid", () => {
    const storage = memoryStorage({
      [DEMO_DEVICE_ID_STORAGE_KEY]: "../not a valid id!!",
    });
    const id = getOrCreateDemoDeviceId(storage);
    expect(isValidDemoDeviceId(id)).toBe(true);
    expect(id).not.toContain("..");
    expect(storage.dump()[DEMO_DEVICE_ID_STORAGE_KEY]).toBe(id);
  });

  it("returns an ephemeral valid id when storage throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(isValidDemoDeviceId(getOrCreateDemoDeviceId(broken))).toBe(true);
  });

  it("different devices get different ids", () => {
    expect(getOrCreateDemoDeviceId(memoryStorage())).not.toBe(
      getOrCreateDemoDeviceId(memoryStorage()),
    );
  });
});

describe("isValidDemoDeviceId", () => {
  it("accepts uuids and opaque ids, rejects short/bad-charset values", () => {
    expect(isValidDemoDeviceId("11111111-2222-3333-4444-555555555555")).toBe(true);
    expect(isValidDemoDeviceId("device_ABC123")).toBe(true);
    expect(isValidDemoDeviceId("short")).toBe(false);
    expect(isValidDemoDeviceId("has spaces in it")).toBe(false);
    expect(isValidDemoDeviceId("a/b/../../etc")).toBe(false);
    expect(isValidDemoDeviceId(42)).toBe(false);
    expect(isValidDemoDeviceId(undefined)).toBe(false);
  });
});
