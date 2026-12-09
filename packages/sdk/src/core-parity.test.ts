/**
 * Parity guard: the SDK's shared primitives must be the SAME function objects as
 * `@fluxy-chat/core`. A future fork of a shim fails here first.
 *
 * (The plan asked for this test inside core, but core importing the SDKs would
 * create a workspace dependency cycle; each binding guards its own side instead.)
 */
import { describe, expect, it } from "vitest";
import * as core from "@fluxy-chat/core";
import * as sdk from "./index";

describe("core parity (@fluxy-chat/sdk)", () => {
  const sameName = [
    // errors
    "FluxyAuthError",
    "FluxyConnectionError",
    "FluxySendError",
    "FluxyTimeoutError",
    "FluxyNotMemberError",
    "FluxyTokenExpiredError",
    "computeReconnectBackoffMs",
    "mapWebSocketCloseToError",
    "mapWebSocketCloseToDisconnectReason",
    "describeConnectionError",
    "toFluxyErrorInfo",
    // jwt
    "decodeFluxyJwtPayload",
    "jwtRefreshDelayMs",
    // connection state
    "buildFluxyConnectionState",
    "getConnectionStatusLabel",
    // message history / delivery
    "sortMessagesChronological",
    "mergeMessagesChronological",
    "clampHistoryLimit",
    "createClientMessageId",
    "createOptimisticMessage",
    "applyServerMessageAck",
    "markMessageDeliveryFailed",
    "tryMatchPendingByInbound",
    "mergeHistoryWithPendingDelivery",
    // room rest / agent outbound
    "normalizeRoomMember",
    "normalizeRoomMembers",
    "validateAgentOutboundMessage",
    "buildAgentOutboundWsPayload",
    // e2e / streaming / template / stream
    "isRoomContentEnvelope",
    "encryptRoomContent",
    "decryptRoomContent",
    "renderMessageTemplate",
    "extractTemplateVarNames",
    "FluxyMessageStream",
    // outbox
    "createMemoryOutboxStore",
    "createOutboxProcessor",
    // room store / session registry (Phase 4: single core implementation;
    // `startFluxyRoomSession` itself is a web wrapper injecting IndexedDB
    // defaults, so it is intentionally not identity-checked)
    "createFluxyRoomStore",
    "syncRoomConnectionState",
    "INERT_FLUXY_ROOM_SNAPSHOT",
    "acquireFluxyRoomSession",
    "resetFluxyRoomSessionHandlesForTests",
    "createConcurrencyStrategy",
    "applyStreamTailToLocal",
    "warnIfPointerOnClientEvent",
    "sessionTokenFingerprint",
    "createMemoryEventLog",
  ] as const;

  for (const name of sameName) {
    it(`${name} is the core implementation`, () => {
      expect((sdk as Record<string, unknown>)[name]).toBe((core as Record<string, unknown>)[name]);
    });
  }

  it("keeps the 4000-char message limit", () => {
    expect(sdk.FLUXY_MAX_MESSAGE_LENGTH).toBe(4000);
  });
});
