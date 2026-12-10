import { describe, expect, it } from "vitest";
import {
  FLUXY_USE_CHAT_PARITY_ACTIONS,
  FLUXY_USE_CHAT_PARITY_STATE_KEYS,
} from "@fluxy-chat/sdk";
import { useChat } from "./index";

describe("@fluxy-chat/vue README exports", () => {
  it("exposes the documented useChat composable", () => {
    expect(typeof useChat).toBe("function");
  });

  it("returns the documented refs and actions without a client", () => {
    // Outside a component instance Vue only warns (lifecycle hooks no-op), but
    // the returned surface is still built from the room store.
    const chat = useChat({ roomId: "smoke-room" });
    expect(Array.isArray(chat.messages.value)).toBe(true);
    expect(typeof chat.sendMessage).toBe("function");
    expect(typeof chat.invokeAgent).toBe("function");
    expect(typeof chat.stopAgentStream).toBe("function");
    expect(typeof chat.loadHistory).toBe("function");
    expect(typeof chat.loadMore).toBe("function");
    expect(chat.store).toBeDefined();
  });

  it("exposes the full core-parity action surface (shared-core plan §4 rows 1-8)", async () => {
    const chat = useChat({ roomId: "parity-room" });
    for (const action of FLUXY_USE_CHAT_PARITY_ACTIONS) {
      expect(typeof chat[action], action).toBe("function");
    }
    for (const key of FLUXY_USE_CHAT_PARITY_STATE_KEYS) {
      if (key === "agentStatuses") {
        expect(chat[key].value, key).toEqual({});
      } else {
        expect(Array.isArray(chat[key].value), key).toBe(true);
      }
    }
    // loadMore contract: Promise<boolean>, not void.
    await expect(chat.loadMore()).resolves.toBe(false);
    await expect(chat.loadHistory()).resolves.toBeUndefined();
  });
});
