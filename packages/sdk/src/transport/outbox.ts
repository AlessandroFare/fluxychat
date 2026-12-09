/**
 * Compatibility shim: `createMessageOutbox` lives in
 * `@fluxy-chat/core/offline-sync` (store injected by the platform binding).
 */
export {
  createMessageOutbox,
  type MessageOutbox,
  type MessageOutboxOptions,
  type MessageOutboxSendOptions,
  type ReconnectSource,
} from "@fluxy-chat/core/offline-sync";
export { createMemoryOutboxStore, createOutboxProcessor } from "@fluxy-chat/core/outbox";
export type { OutboxEntry, OutboxStore, OutboxOptions } from "@fluxy-chat/core/outbox";
