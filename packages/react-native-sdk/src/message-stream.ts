/**
 * Compatibility shim: the implementation lives in `@fluxy-chat/core/message-stream`.
 * The old RN fork never assigned `messageId`, so it never sent delta/end frames;
 * the core implementation resolves the id from the `started`/`message` events.
 */
export { FluxyMessageStream, type FluxyMessageStreamOptions } from "@fluxy-chat/core/message-stream";
