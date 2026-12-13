import { describe, expect, it, vi } from "vitest";
import { getRoomInfoPanel } from "./room-info.js";

function fakeDb({ descriptionRow, descriptionThrows = false }) {
  return {
    prepare: vi.fn((sql) => ({
      bind: () => ({
        first: async () => {
          if (sql.includes("SELECT id, name, type, created_at")) {
            return { id: "r1", name: "General", type: "public", created_at: "2026-01-01T00:00:00Z", e2e_enabled: 0, shard_count: 1 };
          }
          if (sql.includes("SELECT description FROM rooms")) {
            if (descriptionThrows) throw new Error("D1_ERROR: no such column: description");
            return descriptionRow;
          }
          if (sql.includes("COUNT(*)")) return { c: 3 };
          if (sql.includes("encryption_mode")) throw new Error("no such column: encryption_mode");
          if (sql.includes("room_message_retention")) throw new Error("no such table");
          return null;
        },
        all: async () => ({ results: [] }),
      }),
    })),
  };
}

describe("getRoomInfoPanel", () => {
  it("stays up pre-migration when rooms.description does not exist yet", async () => {
    const result = await getRoomInfoPanel(
      { DB: fakeDb({ descriptionRow: null, descriptionThrows: true }) },
      { projectId: "p1", roomId: "r1" },
    );
    expect(result.ok).toBe(true);
    expect(result.room.description).toBeNull();
    expect(result.room.id).toBe("r1");
  });

  it("returns the description when the column exists (migration 0274)", async () => {
    const result = await getRoomInfoPanel(
      { DB: fakeDb({ descriptionRow: { description: "Team room" } }) },
      { projectId: "p1", roomId: "r1" },
    );
    expect(result.ok).toBe(true);
    expect(result.room.description).toBe("Team room");
  });
});
