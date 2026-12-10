/**
 * React Native platform adapter for `@fluxy-chat/core`.
 *
 * `AppState` is injected instead of imported so the SDK stays usable in Node
 * (tests, SSR) without pulling in `react-native`; an app passes its own
 * `AppState` (react-native's fits `RnAppState`).
 */
import type { FluxyPlatform, FluxyKeyValueStorage } from "@fluxy-chat/core/platform";

/** Minimal `AppState` surface (react-native's AppState fits). */
export interface RnAppState {
  currentState: string | null;
  addEventListener(
    type: "change",
    listener: (state: string) => void,
  ): { remove(): void };
}

export interface RnPlatformOptions {
  /** react-native `AppState` (visibility reporting). */
  appState?: RnAppState;
  /** KV storage (e.g. AsyncStorage) used for guest keys and, via `useChat`, the offline outbox. */
  storage?: FluxyKeyValueStorage;
  /** Extra core platform capabilities merged last (base64/text codecs, crypto polyfills). */
  platform?: FluxyPlatform;
  /**
   * Pure-JS confidential-crypto fallback (core `platform.crypto.enablePureJsFallback`).
   *
   * - `true`: always set the flag. Core still prefers a real subtle when one
   *   exists; the flag only takes effect where no subtle is available.
   * - `false`: never set it. Confidential stays fail-closed (`missing_subtle`)
   *   on runtimes without WebCrypto (Hermes).
   * - `undefined` (default): set it only when no subtle is available at all,
   *   neither `globalThis.crypto.subtle` nor `platform.crypto.subtle`. This is
   *   the RN default opt-in for Hermes; an explicit `platform.crypto` flag
   *   from the caller is respected when this option is left undefined.
   *
   * Declared cost: with the compat fallback, seed/key material lives in the
   * JS heap and the arithmetic is not constant-time. RNG must come from the
   * adapter: pass `platform.crypto.randomValues` when
   * `globalThis.crypto.getRandomValues` is missing. Nothing here invents
   * randomness; without either source core fails closed (typed
   * `missing_randomness`, or the pure subtle `generateKey` rejection).
   */
  pureJsFallback?: boolean;
}

function hasGlobalSubtle(): boolean {
  return (globalThis as { crypto?: Crypto }).crypto?.subtle != null;
}

/** RN capabilities: AppState-backed visibility when an AppState is given. */
export function createRnPlatform(
  appStateOrOptions?: RnAppState | RnPlatformOptions,
): FluxyPlatform {
  const options: RnPlatformOptions =
    appStateOrOptions != null &&
    typeof (appStateOrOptions as RnAppState).addEventListener !== "function" &&
    !("currentState" in (appStateOrOptions as RnAppState))
      ? (appStateOrOptions as RnPlatformOptions)
      : { appState: appStateOrOptions as RnAppState | undefined };
  const appState = options.appState;
  const baseCrypto = options.platform?.crypto;
  const enablePureJsFallback =
    options.pureJsFallback ??
    baseCrypto?.enablePureJsFallback ??
    (!baseCrypto?.subtle && !hasGlobalSubtle() ? true : undefined);
  const crypto =
    enablePureJsFallback === undefined && !baseCrypto
      ? undefined
      : {
          ...baseCrypto,
          ...(enablePureJsFallback !== undefined ? { enablePureJsFallback } : {}),
        };
  return {
    ...options.platform,
    crypto,
    storage: options.platform?.storage ?? options.storage,
    isHidden: () => {
      const state = appState?.currentState;
      return state != null && state !== "active";
    },
    onVisibilityChange: (listener) => {
      if (!appState?.addEventListener) return () => {};
      const subscription = appState.addEventListener("change", (state) =>
        listener(state !== "active"),
      );
      return () => subscription.remove();
    },
  };
}

/** Default RN platform (no AppState wired: visibility reporting stays off). */
export const rnPlatform: FluxyPlatform = createRnPlatform();
