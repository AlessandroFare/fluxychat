import { describe, expect, it } from "vitest";
import { get } from "svelte/store";
import {
  FLUXY_USE_CHAT_PARITY_ACTIONS,
  FLUXY_USE_CHAT_PARITY_STATE_KEYS,
} from "@fluxy-chat/sdk";
import { useChat } from "./index";

describe("@fluxy-chat/svelte README exports", () => {
  it("exposes the documented useChat store factory", () => {
    expect(typeof useChat).toBe("function");
  });

  it("returns a readable store with the documented actions", () => {
    const chat = useChat({ roomId: "smoke-room" });
    expect(typeof chat.subscribe).toBe("function");
    expect(typeof chat.sendMessage).toBe("function");
    expect(typeof chat.loadHistory).toBe("function");
    expect(typeof chat.loadMore).toBe("function");
    expect(Array.isArray(get(chat).messages)).toBe(true);
  });

  it("exposes the full core-parity action surface (shared-core plan §4 rows 1-8)", async () => {
    const chat = useChat({ roomId: "parity-room" });
    for (const action of FLUXY_USE_CHAT_PARITY_ACTIONS) {
      expect(typeof chat[action], action).toBe("function");
      // The subscribed state carries the same actions (core store surface).
      expect(typeof get(chat)[action], `$chat.${action}`).toBe("function");
    }
    for (const key of FLUXY_USE_CHAT_PARITY_STATE_KEYS) {
      if (key === "agentStatuses") {
        expect(chat[key], key).toEqual({});
        expect(get(chat).agentStatuses, "state.agentStatuses").toEqual({});
      } else {
        expect(Array.isArray(chat[key]), key).toBe(true);
      }
    }
    // loadMore contract: Promise<boolean>, not void.
    await expect(chat.loadMore()).resolves.toBe(false);
    await expect(chat.loadHistory()).resolves.toBeUndefined();
  });

  it("derives pending/failed messages from deliveryStatus", () => {
    const chat = useChat({ roomId: "parity-delivery-room" });
    expect(chat.pendingMessages).toEqual([]);
    expect(chat.failedMessages).toEqual([]);
    expect(chat.roomReactions).toEqual([]);
  });
});
