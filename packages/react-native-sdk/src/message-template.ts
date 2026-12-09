/**
 * Compatibility shim: the implementation lives in `@fluxy-chat/core/message-template`.
 *
 * The core signature is `(body, vars)`; `(template, vars)` is still accepted.
 * `FluxyPresenceIntent` keeps the legacy RN values as a deprecated alias of
 * `FluxyCorePresenceIntent` (the wire-valid values).
 */
export {
  renderMessageTemplate,
  extractTemplateVarNames,
  type FluxyMessageTemplate,
  type FluxyMessageVisibility,
  type FluxySendMessageOptions,
  type FluxyPresenceIntent as FluxyCorePresenceIntent,
  type FluxyProjectActivity,
} from "@fluxy-chat/core/message-template";

/** @deprecated Use `FluxyCorePresenceIntent` (`composing | away | viewing_thread | idle`). */
export type FluxyPresenceIntent = "chat" | "compose" | "idle";
