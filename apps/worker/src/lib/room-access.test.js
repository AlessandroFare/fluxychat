import { describe, expect, it } from "vitest";
import { isRoomMember } from "./room-access.js";

/**
 * Minimal D1 stand-in that executes the two queries isRoomMember issues
 * against in-memory `rooms` / `room_members` tables. It honours the project
 * scoping of the SQL it is given, so a query without the project filter leaks
 * exactly like the real database would.
 */
function createDb({ rooms = [], members = [] } = {}) {
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => {
              if (sql.includes("FROM room_members")) {
                const scoped = sql.includes("JOIN rooms");
                const [projectId, roomId, userId] = scoped ? args : [null, ...args];
                const member = members.find((m) => m.roomId === roomId && m.userId === userId);
                if (!member) return null;
                if (scoped && !rooms.some((r) => r.id === roomId && r.projectId === projectId)) {
                  return null;
                }
                return { ok: 1 };
              }
              if (sql.includes("FROM rooms")) {
                const [roomId, projectId] = args;
                const room = rooms.find((r) => r.id === roomId && r.projectId === projectId);
                return room ? { id: room.id, type: room.type } : null;
              }
              return null;
            },
          };
        },
      };
    },
  };
}

describe("isRoomMember project scoping (audit P1)", () => {
  const rooms = [
    { id: "room-a", projectId: "project-a", type: "private" },
    { id: "room-b", projectId: "project-b", type: "private" },
    { id: "room-pub", projectId: "project-a", type: "public" },
  ];
  const members = [{ roomId: "room-b", userId: "shared-user" }];

  it("rejects a user who is a member of the same room id in another project", async () => {
    const env = { DB: createDb({ rooms, members }) };
    expect(await isRoomMember(env, "project-a", "room-b", "shared-user")).toBe(false);
  });

  it("accepts a member of a room in the same project", async () => {
    const env = {
      DB: createDb({ rooms, members: [{ roomId: "room-a", userId: "member-a" }] }),
    };
    expect(await isRoomMember(env, "project-a", "room-a", "member-a")).toBe(true);
  });

  it("keeps the public-room fallback for the room's own project", async () => {
    const env = { DB: createDb({ rooms, members }) };
    expect(await isRoomMember(env, "project-a", "room-pub", "anyone")).toBe(true);
    expect(await isRoomMember(env, "project-b", "room-pub", "anyone")).toBe(false);
  });

  it("rejects a non-member of a private room", async () => {
    const env = { DB: createDb({ rooms, members }) };
    expect(await isRoomMember(env, "project-a", "room-a", "stranger")).toBe(false);
  });
});
