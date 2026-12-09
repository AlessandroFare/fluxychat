/**
 * Parity guard: every shared primitive must be the SAME function object as in
 * `@fluxy-chat/core`. A future fork of one of these modules fails here first.
 *
 * (The plan asked for this test inside core, but core importing the SDKs would
 * create a workspace dependency cycle; each binding guards its own side instead.)
 */
import { describe, expect, it } from "vitest";
import * as core from "@fluxy-chat/core";
import { FluxyChatClient as CoreFluxyChatClient } from "@fluxy-chat/core/client";
import * as rn from "./index";

describe("core parity (react-native-sdk)", () => {
  const sameName = [
    // errors
    "FluxyAuthError",
    "FluxyConnectionError",
    "FluxySendError",
    "FluxyTimeoutError",
    "computeReconnectBackoffMs",
    "mapWebSocketCloseToError",
    // jwt / url
    "decodeFluxyJwtPayload",
    "jwtRefreshDelayMs",
    "trimTrailingSlashes",
    // connection state
    "buildFluxyConnectionState",
    // message history
    "sortMessagesChronological",
    "mergeMessagesChronological",
    "clampHistoryLimit",
    // message delivery
    "createClientMessageId",
    "createOptimisticMessage",
    "applyServerMessageAck",
    "markMessageDeliveryFailed",
    "tryMatchPendingByInbound",
    // agent outbound
    "validateAgentOutboundMessage",
    "buildAgentOutboundWsPayload",
    // room rest
    "normalizeRoomMember",
    "normalizeRoomMembers",
    // streaming / template
    "createStreamingEditBatcher",
    "renderMessageTemplate",
    "extractTemplateVarNames",
    // message stream
    "FluxyMessageStream",
    // room store (Phase 4: barrel-visible core implementations)
    "createFluxyRoomStore",
    "syncRoomConnectionState",
    "acquireFluxyRoomSession",
  ] as const;

  for (const name of sameName) {
    it(`${name} is the core implementation`, () => {
      expect((rn as Record<string, unknown>)[name]).toBe((core as Record<string, unknown>)[name]);
    });
  }

  it("keeps the RN E2E names as aliases of the core ones", () => {
    expect(rn.isE2eContentEnvelope).toBe(core.isRoomContentEnvelope);
    expect(rn.encryptE2eContent).toBe(core.encryptRoomContent);
    expect(rn.decryptE2eContent).toBe(core.decryptRoomContent);
  });

  it("uses the worker's 4000-char message limit", () => {
    expect(rn.FLUXY_MAX_MESSAGE_LENGTH).toBe(core.FLUXY_MAX_MESSAGE_LENGTH);
    expect(rn.FLUXY_MAX_MESSAGE_LENGTH).toBe(4000);
  });

  it("has no local copy of the shared modules", async () => {
    const local = await import("./message-history");
    expect(local.sortMessagesChronological).toBe(core.sortMessagesChronological);
  });

  it("exports the core client, not the legacy RN fork", () => {
    expect(rn.FluxyChatClient).toBe(CoreFluxyChatClient);
  });

  it("runs the core room session directly (no RN session fork)", async () => {
    const coreSession = await import("@fluxy-chat/core/room-session");
    expect(rn.startFluxyRoomSession).toBe(coreSession.startFluxyRoomSession);
    expect(rn.createFluxyRoomSession).toBe(coreSession.createFluxyRoomSession);
  });
});
