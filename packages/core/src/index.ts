/**
 * @fluxy-chat/core — framework-agnostic FluxyChat primitives.
 *
 * No React, no DOM requirement: platform capabilities come from `./platform`.
 */
export * from "./platform";
export * from "./errors";
export * from "./connection-state";
export * from "./jwt-utils";
export * from "./url-utils";
export * from "./message-history";
export * from "./message-delivery";
export * from "./message-template";
export * from "./room-rest";
export * from "./agent-outbound";
export * from "./room-e2e";
export * from "./streaming-edit-batcher";
export * from "./outbox";
export * from "./message-stream";
export * from "./ws-inbound";
export * from "./capability-realtime";
export * from "./server-realtime";
export * from "./presence-patch";
export * from "./live-cursors";
export * from "./occupancy";
export * from "./seq-resume";
export * from "./resume-gap";
export * from "./presence-avatars";
export * from "./vertical-platform";
export * from "./room-connection";
export * from "./room-store";
export * from "./room-store-registry";
export * from "./room-session-handle";
export * from "./session-scope";
export * from "./session-token-refresh";
export * from "./concurrency";
export * from "./offline-event-log";
export * from "./stream-offset";
export * from "./client-event-guard";
