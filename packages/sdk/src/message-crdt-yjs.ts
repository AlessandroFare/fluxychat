/**
 * Compatibility shim: the Yjs message-list CRDT lives in
 * `@fluxy-chat/core/message-crdt-yjs` (BroadcastChannel multi-tab sync stays
 * feature-detected there, so this is inert under React Native).
 */
export * from "@fluxy-chat/core/message-crdt-yjs";
