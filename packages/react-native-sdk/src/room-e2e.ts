/**
 * Compatibility shim: the implementation lives in `@fluxy-chat/core/room-e2e`.
 * The RN public names are kept as aliases of the core ones.
 */
export {
  isRoomContentEnvelope as isE2eContentEnvelope,
  encryptRoomContent as encryptE2eContent,
  decryptRoomContent as decryptE2eContent,
  type FluxyRoomContentEnvelope as FluxyE2eEnvelope,
} from "@fluxy-chat/core/room-e2e";
