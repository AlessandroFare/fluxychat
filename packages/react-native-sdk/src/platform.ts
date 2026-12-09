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
  return {
    ...options.platform,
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
