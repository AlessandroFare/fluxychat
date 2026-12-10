import { describe, expect, it } from "vitest";
import {
  FLUXY_USE_CHAT_PARITY_ACTIONS,
  FLUXY_USE_CHAT_PARITY_STATE_KEYS,
  INERT_FLUXY_ROOM_SNAPSHOT,
} from "./room-store";

describe("INERT_FLUXY_ROOM_SNAPSHOT", () => {
  it("is referentially stable for useSyncExternalStore server snapshots", () => {
    expect(INERT_FLUXY_ROOM_SNAPSHOT).toBe(INERT_FLUXY_ROOM_SNAPSHOT);
    expect(INERT_FLUXY_ROOM_SNAPSHOT.connectionStatus).toBe("idle");
    expect(INERT_FLUXY_ROOM_SNAPSHOT.messages).toHaveLength(0);
    expect(INERT_FLUXY_ROOM_SNAPSHOT.connected).toBe(false);
  });

  it("exposes no-op actions without throwing until session binds real handlers", () => {
    expect(() => INERT_FLUXY_ROOM_SNAPSHOT.sendMessage("hi")).not.toThrow();
    expect(() => INERT_FLUXY_ROOM_SNAPSHOT.setTyping(true)).not.toThrow();
    expect(() => INERT_FLUXY_ROOM_SNAPSHOT.sendRoomReaction("👏")).not.toThrow();
  });

  it("keeps every parity action on the snapshot (constant cannot drift from the store)", () => {
    for (const action of FLUXY_USE_CHAT_PARITY_ACTIONS) {
      expect(typeof INERT_FLUXY_ROOM_SNAPSHOT[action], action).toBe("function");
    }
    for (const key of FLUXY_USE_CHAT_PARITY_STATE_KEYS) {
      if (key === "roomReactions") {
        expect(INERT_FLUXY_ROOM_SNAPSHOT.roomReactions).toEqual([]);
      }
      if (key === "agentStatuses") {
        expect(INERT_FLUXY_ROOM_SNAPSHOT.agentStatuses).toEqual({});
      }
    }
    expect(new Set(FLUXY_USE_CHAT_PARITY_ACTIONS).size).toBe(FLUXY_USE_CHAT_PARITY_ACTIONS.length);
  });

  it("loadMore resolves false on the inert snapshot (Promise<boolean> contract)", async () => {
    await expect(INERT_FLUXY_ROOM_SNAPSHOT.loadMore()).resolves.toBe(false);
  });
});
