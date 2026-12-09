import { describe, expect, it } from "vitest";
import { dispatchRoomsListExportRoutes } from "./rooms-list-export-http.js";

function createHarness({ rooms, unread }) {
  const statements = [];
  const env = {
    DB: {
      prepare(sql) {
        const entry = { sql, params: [] };
        statements.push(entry);
        return {
          bind(...params) {
            entry.params = params;
            return {
              async all() {
                if (sql.includes("FROM rooms")) return { results: rooms };
                if (sql.includes("FROM messages m")) return { results: unread };
                return { results: [] };
              },
              async first() {
                return null;
              },
              async run() {
                return { meta: { changes: 0 } };
              },
            };
          },
        };
      },
    },
  };
  const h = {
    env,
    corsHeaders: {},
    json: (body, init) => Response.json(body, init),
    requestLogCtx: {},
    verifyJwtAndGetContext: async () => ({
      userId: "u1",
      projectId: "proj_1",
      roles: ["member"],
    }),
    logError: () => {},
    projectId: "proj_1",
    canAccessRoom: async () => true,
    attachAttachmentsToMessages: async (_env, _projectId, _roomId, rows) => rows,
    canBypassRoomMembership: () => false,
    getCachedOrFetch: async (_env, _key, fetchFn) => fetchFn(),
    escapeCsvField: (v) => String(v),
    canCreateTenantProjects: () => false,
    tenantScopeForbidden: () => null,
    writeAuditEvent: async () => {},
  };
  return { h, statements };
}

describe("GET /rooms unread counts", () => {
  it("counts unread messages for many rooms with one aggregate query", async () => {
    const rooms = Array.from({ length: 50 }, (_, i) => ({
      id: `r${i}`,
      type: "channel",
      name: `room ${i}`,
      created_at: `2026-01-01T00:00:${String(i).padStart(2, "0")}Z`,
    }));
    const unread = [
      { room_id: "r0", c: 3 },
      { room_id: "r7", c: 1 },
    ];
    const { h, statements } = createHarness({ rooms, unread });

    const res = await dispatchRoomsListExportRoutes(
      new Request("https://fluxy.local/rooms"),
      new URL("https://fluxy.local/rooms"),
      h,
    );
    const body = await res.json();

    expect(body.rooms).toHaveLength(50);
    expect(body.rooms[0].unreadCount).toBe(3);
    expect(body.rooms[7].unreadCount).toBe(1);
    expect(body.rooms[1].unreadCount).toBe(0);

    // Two queries total regardless of room count: the list + one aggregate.
    expect(statements).toHaveLength(2);
    const aggregate = statements[1];
    expect(aggregate.sql).toContain("LEFT JOIN");
    expect(aggregate.sql).toContain("GROUP BY m.room_id");
    expect(aggregate.sql).not.toContain("UNION ALL");
    // project, user, project, then one placeholder per room
    expect(aggregate.params).toHaveLength(3 + 50);
    expect(aggregate.params.slice(0, 3)).toEqual(["proj_1", "u1", "proj_1"]);
  });
});
