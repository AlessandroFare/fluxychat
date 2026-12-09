# @fluxy-chat/vue

## 0.1.8 (2026-12-09)

### Added

- Binding parity with React/Svelte/RN `useChat` (shared-core plan §4 rows 1-8): `sendRoomReaction` + `roomReactions`, `retryMessage` + `pendingMessages`/`failedMessages`, typed `setTyping` (wire intents `composing | away | viewing_thread | idle`), plus `editMessage`, `sendReaction`, `sendReadReceipt`, `deleteMessage`. `loadMore()` resolves to `Promise<boolean>`.

### Changed

- `sendMessage` now forwards the full core signature `(content, replyTo?, attachments?, options?, existingClientMessageId?)` instead of only `(content, replyTo?)`; existing two-argument calls are unchanged.
- Peer `@fluxy-chat/sdk` is `^0.8.0`.

## 0.1.7 (2026-10-23)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.7.0`.

## 0.1.6 (2026-10-15)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.17`.

## 0.1.5 (2026-10-11)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.16`.

## 0.1.4 (2026-10-10)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.15`. Republish so npm no longer advertises `^0.6.12`.

## 0.1.3 (2026-09-09)

### Changed

- Peer `@fluxy-chat/sdk` is `^0.6.12`. Republish so npm no longer advertises `^0.6.5`.
