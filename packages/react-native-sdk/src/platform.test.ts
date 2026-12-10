import { afterEach, describe, expect, it, vi } from "vitest";
import { createRnPlatform, type RnAppState } from "./platform";

afterEach(() => {
  vi.unstubAllGlobals();
});

const fakeAppState: RnAppState = {
  currentState: "background",
  addEventListener: () => ({ remove: () => {} }),
};

describe("createRnPlatform pure-JS fallback opt-in", () => {
  it("does not force the fallback when a global subtle exists (Node/WebCrypto)", () => {
    expect(globalThis.crypto?.subtle).toBeTruthy();
    const platform = createRnPlatform();
    expect(platform.crypto?.enablePureJsFallback).not.toBe(true);
  });

  it("enables the fallback by default when the global subtle is missing (Hermes)", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (array: Uint8Array) => array,
    });
    const platform = createRnPlatform();
    expect(platform.crypto?.enablePureJsFallback).toBe(true);
    // No RNG is synthesized by the platform adapter.
    expect(platform.crypto?.randomValues).toBeUndefined();
  });

  it("does not invent randomValues when global getRandomValues is also missing", () => {
    vi.stubGlobal("crypto", {});
    const platform = createRnPlatform();
    expect(platform.crypto?.enablePureJsFallback).toBe(true);
    expect(platform.crypto?.randomValues).toBeUndefined();
  });

  it("pureJsFallback: false prevents the fallback even without a subtle", () => {
    vi.stubGlobal("crypto", {});
    const platform = createRnPlatform({ pureJsFallback: false });
    expect(platform.crypto?.enablePureJsFallback).not.toBe(true);
  });

  it("pureJsFallback: true forces the flag even when a subtle exists", () => {
    const platform = createRnPlatform({ pureJsFallback: true });
    expect(platform.crypto?.enablePureJsFallback).toBe(true);
  });

  it("keeps adapter randomValues and still opts in when only RNG is injected", () => {
    vi.stubGlobal("crypto", {});
    const randomValues = (array: Uint8Array) => array.fill(7);
    const platform = createRnPlatform({ platform: { crypto: { randomValues } } });
    expect(platform.crypto?.enablePureJsFallback).toBe(true);
    expect(platform.crypto?.randomValues).toBe(randomValues);
  });

  it("does not opt in when the adapter provides a subtle", () => {
    vi.stubGlobal("crypto", {});
    const subtle = {} as SubtleCrypto;
    const platform = createRnPlatform({ platform: { crypto: { subtle } } });
    expect(platform.crypto?.enablePureJsFallback).not.toBe(true);
    expect(platform.crypto?.subtle).toBe(subtle);
  });

  it("keeps the legacy positional AppState form working", () => {
    const platform = createRnPlatform(fakeAppState);
    expect(platform.isHidden?.()).toBe(true);
  });
});
