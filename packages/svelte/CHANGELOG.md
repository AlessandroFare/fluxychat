# @fluxy-chat/svelte

## 0.1.6 (2026-12-09)

### Added

- Binding parity with React/Vue/RN `useChat` (shared-core plan §4 rows 1-8) as top-level delegates on the returned store: `invokeAgent`, `stopAgentStream`, `sendRoomReaction`, `retryMessage`, typed `setTyping` (wire intents `composing | away | viewing_thread | idle`), `editMessage`, `sendReaction`, `sendReadReceipt`, `deleteMessage`, plus live `roomReactions` / `pendingMessages` / `failedMessages` getters. The subscribed state (`$chat…`) is unchanged. `loadMore()` now types as `Promise<boolean>` (it already resolved at runtime).

### Changed

- Peer `@fluxy-chat/sdk` is `^0.8.0`.

## 0.1.5 (2026-10-23)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.7.0`.

## 0.1.4 (2026-10-15)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.17`.

## 0.1.3 (2026-10-11)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.16`.

## 0.1.2 (2026-10-10)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.15`. Republish so npm no longer advertises `^0.6.12`.

## 0.1.1 (2026-09-09)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.12`. Republish so npm no longer advertises `^0.6.5`.
