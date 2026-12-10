export {
  FluxyAuthError,
  FluxyConnectionError,
  FluxySendError,
  FluxyTimeoutError,
  FLUXY_WS_CLOSE_NORMAL,
  FLUXY_WS_CLOSE_POLICY,
  computeReconnectBackoffMs,
  mapWebSocketCloseToError,
} from './errors';

export {
  decodeFluxyJwtPayload,
  jwtRefreshDelayMs,
  type DecodedFluxyJwt,
} from './jwt-utils';

export { trimTrailingSlashes } from './url-utils';

export {
  buildFluxyConnectionState,
  type FluxyChatTransport,
  type FluxyConnectionState,
  type FluxyConnectionStateStatus,
} from './connection-state';

export {
  createClientMessageId,
  createOptimisticMessage,
  applyServerMessageAck,
  markMessageDeliveryFailed,
  tryMatchPendingByInbound,
  type FluxyChatMessageWithDelivery,
  type FluxyDeliverableMessage,
  type FluxyMessageDeliveryFields,
  type FluxyMessageDeliveryStatus,
} from './message-delivery';

export {
  sortMessagesChronological,
  mergeMessagesChronological,
  clampHistoryLimit,
  MAX_HISTORY_LIMIT,
  type HistoryMessage,
} from './message-history';

export {
  validateAgentOutboundMessage,
  buildAgentOutboundWsPayload,
  type AgentOutboundMessageInput,
  type AgentOutboundValidationResult,
} from './agent-outbound';

export {
  FLUXY_MAX_MESSAGE_LENGTH,
  normalizeRoomMember,
  normalizeRoomMembers,
  type FluxyRoomMember,
} from './room-rest';

export {
  isE2eContentEnvelope,
  encryptE2eContent,
  decryptE2eContent,
  type FluxyE2eEnvelope,
} from './room-e2e';

export {
  createStreamingEditBatcher,
  type StreamingEditUpdate,
  type StreamingEditBatcherOptions,
} from './streaming-edit-batcher';

export {
  renderMessageTemplate,
  extractTemplateVarNames,
  type FluxyMessageTemplate,
  type FluxySendMessageOptions,
  type FluxyPresenceIntent,
  type FluxyCorePresenceIntent,
  type FluxyProjectActivity,
} from './message-template';

export {
  FluxyRoomConnection,
  FLUXY_WS_CLOSE_HEARTBEAT,
  type FluxyRoomConnectionOptions,
  type FluxyRoomConnectionStatus,
  type FluxyWaitForOptions,
} from './room-connection';

export { createRnPlatform, rnPlatform, type RnAppState, type RnPlatformOptions } from './platform';

export {
  createFluxyRoomStore,
  reduceAgentStatuses,
  syncRoomConnectionState,
  FLUXY_USE_CHAT_PARITY_ACTIONS,
  FLUXY_USE_CHAT_PARITY_STATE_KEYS,
  type FluxyUseChatParityAction,
  type FluxyRoomStore,
  type FluxyRoomStoreState,
  type FluxyUseChatConnectionStatus,
  type FluxyToolThreadEvent,
  type FluxyAgentStatus,
  type FluxyAgentStatusEvent,
  type FluxyAgentStatusKind,
  type FluxyAgentStatusMap,
} from './room-store';

export { FluxyMessageStream, type FluxyMessageStreamOptions } from './message-stream';

export { FluxyRealtimeContext, useFluxyChat, useFluxyChatOptional, type FluxyRealtimeContextValue } from './use-fluxy-chat';
export { useFluxyRoomStore, useFluxyRoomStoreState, INERT_FLUXY_ROOM_SNAPSHOT } from './use-fluxy-room-store';
export { FluxyRealtimeProvider, type FluxyRealtimeProviderProps, type FluxyAuthTokenResult } from './realtime-provider';

export { useChat, type UseChatOptions, type UseChatResult, type UseChatHistoryReplay, type UseChatReadOn } from './use-chat';

/** Shared room-session engine from `@fluxy-chat/core` (same session the web SDK runs). */
export {
  startFluxyRoomSession,
  createFluxyRoomSession,
  type StartFluxyRoomSessionOptions,
} from '@fluxy-chat/core/room-session';
export {
  acquireFluxyRoomSession,
  FLUXY_ROOM_SESSION_GRACE_MS,
  resetFluxyRoomSessionHandlesForTests,
} from '@fluxy-chat/core/room-session-handle';
export { useUserChannel, type UseUserChannelOptions, type UseUserChannelState } from './use-user-channel';
export { useRooms } from './use-rooms';
export { useNotifications } from './use-notifications';
export { useWebPush, type WebPushPermissionState, type UseWebPushOptions } from './use-web-push';

/** The shared client kernel from `@fluxy-chat/core`. */
export { FluxyChatClient } from '@fluxy-chat/core/client';
/** @deprecated Legacy RN REST client (its `/api/rooms` endpoints are not served by the worker). Use `FluxyChatClient`. */
export { ApiClient } from './legacy/api-client';
/** @deprecated Legacy RN socket client (`/ws?roomId=` is gone). Use `FluxyChatClient.connectRoom`. */
export { WebSocketClient, type ConnectionStatus } from './legacy/websocket-client';
/** @deprecated Legacy RN client kept for 1.x migration only; removed in 2.0. */
export { FluxyChatClient as LegacyFluxyChatClient } from './legacy/client';

export type {
  FluxyChatConfig,
  Message,
  FluxyChatMessage,
  Room,
  FluxyChatRoom,
  User,
  PresenceState,
  ChatEvent,
  FluxyChatEvent,
  EventHandler,
  SendMessageOptions,
  PaginationOptions,
  FluxyInAppNotification,
  FluxyChatAgentRun,
  FluxyChatAttachment,
  FluxyWebSocketConnectOptions,
} from './types';

export {
  createRnOfflineQueue,
  createAsyncStorageOutboxStore,
  createMemoryRnOutboxStore,
  createRnOutboxProcessor,
  type RnOfflineQueue,
  type RnOutboxStore,
  type RnOutboxEntry,
  type RnSyncStatus,
  type RnKeyValueStorage,
} from './offline-queue';

export { usePushRegistration, type PushRegistrationState } from './use-push-registration';
