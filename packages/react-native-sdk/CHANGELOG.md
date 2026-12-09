# @fluxy-chat/react-native-sdk

## 1.2.0 (2026-12-09)

### Added

- `useChat` binding parity with the web bindings (shared-core plan §4 rows 1-8): `invokeAgent`, `stopAgentStream`, `sendRoomReaction` + `roomReactions`, `retryMessage` + `pendingMessages`/`failedMessages`, typed `setTyping` (wire intents `composing | away | viewing_thread | idle`), and `loadMore(): Promise<boolean>`. The 1.x result keys are unchanged; the parity lists are exported as `FLUXY_USE_CHAT_PARITY_ACTIONS` / `FLUXY_USE_CHAT_PARITY_STATE_KEYS`.
- `FluxyCorePresenceIntent` export for the wire-valid presence intents (the legacy `FluxyPresenceIntent` values remain available, deprecated).

### Deprecated

- Legacy RN clients are deprecated in 1.x and will be removed in 2.0: `ApiClient`, `WebSocketClient` (+ `ConnectionStatus`), `LegacyFluxyChatClient`, and the legacy `Message` type (`id: string`). Use the shared `FluxyChatClient` from `@fluxy-chat/core` and the numeric-id `FluxyChatMessage`. No removals in this release.

## 1.1.4 (2026-10-23)

### Fixed

- URL-encode room, message, poll and WebSocket path/query values so IDs or tokens containing `/`, `?`, `#`, `&`, `+` or `=` cannot address a different endpoint (audit F-92).

## 1.1.3 (2026-10-11)

### Changed

- Typed connection errors (`FluxyAuthError`, `FluxyConnectionError`, `FluxySendError`). Reconnect backoff matches the JS SDK (equal jitter).
