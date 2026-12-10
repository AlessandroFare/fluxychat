import { describe, expect, it, vi } from "vitest";
import {
  handleMcpRequest,
  MCP_SERVER_INFO,
  MCP_TOOLS,
} from "./mcp-server.js";
import { MCP_LEGACY_PROTOCOL_VERSION, MCP_PROTOCOL_VERSION } from "./mcp-protocol.js";
import { incrementOperationalMetric } from "./operational-metrics.js";

vi.mock("./operational-metrics.js", () => ({
  incrementOperationalMetric: vi.fn(async () => {}),
}));

vi.mock("./mcp-room-message.js", () => ({
  publishMcpRoomMessage: vi.fn(async (_env, input) => ({
    ok: true,
    message: {
      id: 99,
      roomId: input.roomId,
      content: input.content,
      createdAt: "2026-08-12T12:00:00.000Z",
      clientMessageId: "mcp_test",
    },
  })),
}));

vi.mock("./room-access.js", () => ({
  canAccessRoom: vi.fn(async (_env, _auth, roomId) => roomId === "room_1"),
  scopedRoomId: (auth) =>
    typeof auth?.roomId === "string" && auth.roomId.trim() ? auth.roomId.trim() : null,
}));

describe("MCP Server", () => {
  const auth = {
    projectId: "proj_1",
    userId: "user_1",
    roles: ["member"],
  };

  function createMcpEnv(overrides = {}, { confidential = false } = {}) {
    const rooms = [
      { id: "room_1", name: "General", type: "group", created_at: "2026-06-01T00:00:00.000Z" },
      { id: "room_2", name: "Support", type: "group", created_at: "2026-06-02T00:00:00.000Z" },
    ];
    const messages = [
      { id: "msg_1", project_id: "proj_1", room_id: "room_1", user_id: "alice", content: "Hello world", kind: "text", created_at: "2026-06-10T10:00:00.000Z", updated_at: null, deleted_at: null },
      { id: "msg_2", project_id: "proj_1", room_id: "room_1", user_id: "bob", content: "Hi there", kind: "text", created_at: "2026-06-10T10:01:00.000Z", updated_at: null, deleted_at: null },
    ];
    const members = [
      { room_id: "room_1", user_id: "user_1" },
      { room_id: "room_2", user_id: "user_1" },
    ];

    return {
      DB: {
        prepare(sql) {
          return {
            bind(...args) {
              return {
                async first() {
                  if (sql.includes("encryption_mode")) {
                    return args[0] === "room_1"
                      ? { encryption_mode: confidential ? "confidential" : "none", e2e_enabled: 0 }
                      : null;
                  }
                  if (sql.includes("SELECT id, name, type")) {
                    const roomId = args[0];
                    return rooms.find((r) => r.id === roomId) || null;
                  }
                  if (sql.includes("COUNT(*) FROM room_members")) {
                    return { cnt: 2 };
                  }
                  if (sql.includes("COUNT(*) FROM messages")) {
                    return { cnt: 5 };
                  }
                  return null;
                },
                async all() {
                  if (sql.includes("FROM rooms r") && sql.includes("room_members rm")) {
                    let found = rooms.filter((r) => members.some((m) => m.room_id === r.id && m.user_id === args[0]));
                    if (sql.includes("r.id = ?")) found = found.filter((r) => r.id === args[2]);
                    return { results: found };
                  }
                  if (sql.includes("FROM messages") && sql.includes("ORDER BY created_at DESC")) {
                    return { results: messages.filter((m) => m.room_id === args[1]) };
                  }
                  return { results: [] };
                },
                async run() {
                  return { success: true };
                },
              };
            },
          };
        },
      },
      RATE_LIMIT_MCP_MESSAGES_PER_MINUTE: "1000",
      RATE_LIMIT_FALLBACK_ALLOW: "true",
      ...overrides,
    };
  }

  function createLogError() {
    return () => {};
  }

  describe("initialize", () => {
    it("returns legacy protocol when params omit a version", async () => {
      const result = await handleMcpRequest(
        { method: "initialize", params: {}, id: 1 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.jsonrpc).toBe("2.0");
      expect(result.id).toBe(1);
      expect(result.result.protocolVersion).toBe(MCP_LEGACY_PROTOCOL_VERSION);
      expect(result.result.serverInfo).toEqual(MCP_SERVER_INFO);
      expect(result.result.capabilities.tools).toBeDefined();
    });
  });

  describe("server/discover", () => {
    it("advertises 2026-07-28 and supported versions", async () => {
      const result = await handleMcpRequest(
        { method: "server/discover", params: {}, id: "discover-1" },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.resultType).toBe("complete");
      expect(result.result.supportedVersions).toContain(MCP_PROTOCOL_VERSION);
      expect(result.result.supportedVersions).toContain(MCP_LEGACY_PROTOCOL_VERSION);
      expect(result.result.capabilities.tools).toBeDefined();
    });
  });

  describe("tools/list", () => {
    it("returns all MCP tools", async () => {
      const result = await handleMcpRequest(
        { method: "tools/list", params: {}, id: 2 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.tools).toHaveLength(MCP_TOOLS.length);
      expect(result.result.tools.map((t) => t.name)).toContain("list_rooms");
      expect(result.result.tools.map((t) => t.name)).toContain("get_room_messages");
      expect(result.result.tools.map((t) => t.name)).toContain("send_message");
      expect(result.result.tools.map((t) => t.name)).toContain("search_chat");
      expect(result.result.tools.map((t) => t.name)).toContain("get_room_info");
    });

    it("each tool has required fields plus title and annotations", async () => {
      const result = await handleMcpRequest(
        { method: "tools/list", params: {}, id: 3 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      for (const tool of result.result.tools) {
        expect(tool.name).toBeTruthy();
        expect(tool.title).toBeTruthy();
        expect(tool.description).toBeTruthy();
        expect(tool.annotations).toBeTruthy();
        expect(tool.inputSchema).toBeDefined();
        expect(tool.inputSchema.type).toBe("object");
        expect(tool.outputSchema).toBeDefined();
        expect(tool.outputSchema.type).toBe("object");
      }
    });

    it("marks read-only tools and write tools with spec annotations", async () => {
      const result = await handleMcpRequest(
        { method: "tools/list", params: {}, id: 6 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      const byName = Object.fromEntries(result.result.tools.map((t) => [t.name, t]));
      expect(byName.list_rooms.annotations.readOnlyHint).toBe(true);
      expect(byName.search_chat.annotations.readOnlyHint).toBe(true);
      expect(byName.send_message.annotations.readOnlyHint).toBeUndefined();
      expect(byName.send_message.annotations.destructiveHint).toBe(false);
    });

    it("counts handled requests into per-method mcp_requests metrics", async () => {
      incrementOperationalMetric.mockClear();
      await handleMcpRequest(
        { method: "tools/list", params: {}, id: 7 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(incrementOperationalMetric).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          metricName: "mcp_requests.tools_list",
          projectId: "proj_1",
          value: 1,
        }),
      );
    });
  });

  describe("ping", () => {
    it("returns empty result", async () => {
      const result = await handleMcpRequest(
        { method: "ping", params: {}, id: 4 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result).toEqual({});
    });
  });

  describe("unknown method", () => {
    it("returns method not found error", async () => {
      const result = await handleMcpRequest(
        { method: "nonexistent", params: {}, id: 5 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.error.code).toBe(-32601);
      expect(result.error.message).toContain("not found");
    });
  });

  describe("tool: list_rooms", () => {
    it("returns rooms the user is a member of", async () => {
      const result = await handleMcpRequest(
        { method: "tools/call", params: { name: "list_rooms", arguments: {} }, id: 10 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBeUndefined();
      const data = JSON.parse(result.result.content[0].text);
      expect(data.rooms).toBeDefined();
      expect(Array.isArray(data.rooms)).toBe(true);
      expect(result.result.structuredContent).toEqual(data);
    });

    it("respects limit parameter", async () => {
      const result = await handleMcpRequest(
        { method: "tools/call", params: { name: "list_rooms", arguments: { limit: 1 } }, id: 11 },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      const data = JSON.parse(result.result.content[0].text);
      expect(data.limit).toBe(1);
    });
  });

  describe("tool: get_room_messages", () => {
    it("returns messages from a room", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "get_room_messages", arguments: { roomId: "room_1" } },
          id: 20,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBeUndefined();
      const data = JSON.parse(result.result.content[0].text);
      expect(data.messages).toBeDefined();
      expect(data.roomId).toBe("room_1");
    });

    it("returns error when roomId is missing", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "get_room_messages", arguments: {} },
          id: 21,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBe(true);
      expect(result.result.content[0].text).toContain("roomId is required");
      expect(result.result.structuredContent).toBeUndefined();
    });
  });

  describe("tool: send_message", () => {
    it("sends a message successfully", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: {
            name: "send_message",
            arguments: { roomId: "room_1", content: "Hello from MCP!" },
          },
          id: 30,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBeUndefined();
      const data = JSON.parse(result.result.content[0].text);
      expect(data.status).toBe("sent");
      expect(data.content).toBe("Hello from MCP!");
      expect(data.id).toBe(99);
    });

    it("send_message with a read-only token is refused before publish", async () => {
      const { publishMcpRoomMessage } = await import("./mcp-room-message.js");
      publishMcpRoomMessage.mockClear();
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: {
            name: "send_message",
            arguments: { roomId: "room_1", content: "must not persist" },
          },
          id: 33,
        },
        {
          env: createMcpEnv(),
          auth: { ...auth, ro: true },
          logError: createLogError(),
        },
      );
      expect(result.result.isError).toBe(true);
      expect(result.result.content[0].text).toContain("readonly_connection");
      expect(publishMcpRoomMessage).not.toHaveBeenCalled();
    });

    it("send_message and get_room_messages in a confidential room are refused, nothing published or read", async () => {
      const { publishMcpRoomMessage } = await import("./mcp-room-message.js");
      publishMcpRoomMessage.mockClear();
      const env = createMcpEnv({}, { confidential: true });

      const sent = await handleMcpRequest(
        {
          method: "tools/call",
          params: {
            name: "send_message",
            arguments: { roomId: "room_1", content: "must not persist" },
          },
          id: 34,
        },
        { env, auth, logError: createLogError() },
      );
      expect(sent.result.isError).toBe(true);
      expect(sent.result.content[0].text).toContain("confidential_room");
      expect(publishMcpRoomMessage).not.toHaveBeenCalled();

      const read = await handleMcpRequest(
        {
          method: "tools/call",
          params: {
            name: "get_room_messages",
            arguments: { roomId: "room_1", limit: 10 },
          },
          id: 35,
        },
        { env, auth, logError: createLogError() },
      );
      expect(read.result.isError).toBe(true);
      expect(read.result.content[0].text).toContain("confidential_room");
      expect(read.result.content[0].text).not.toContain("Hello world");
    });

    it("returns error when content is empty", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "send_message", arguments: { roomId: "room_1", content: "" } },
          id: 31,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBe(true);
    });

    it("returns error when roomId is missing", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "send_message", arguments: { content: "test" } },
          id: 32,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBe(true);
    });
  });

  describe("tool: search_chat", () => {
    it("returns error when query is empty", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "search_chat", arguments: {} },
          id: 40,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBe(true);
      expect(result.result.content[0].text).toContain("query is required");
    });
  });

  describe("tool: get_room_info", () => {
    it("returns room details", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "get_room_info", arguments: { roomId: "room_1" } },
          id: 50,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBeUndefined();
      const data = JSON.parse(result.result.content[0].text);
      expect(data.id).toBe("room_1");
      expect(data.name).toBe("General");
    });

    it("returns error for unknown room", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "get_room_info", arguments: { roomId: "nonexistent" } },
          id: 51,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBe(true);
      expect(result.result.content[0].text).toContain("not found");
    });

    it("returns error when roomId is missing", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "get_room_info", arguments: {} },
          id: 52,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBe(true);
    });
  });

  describe("roomId claim scope", () => {
    const scopedAuth = { ...auth, roomId: "room_1" };

    it("list_rooms returns only the scoped room", async () => {
      const result = await handleMcpRequest(
        { method: "tools/call", params: { name: "list_rooms", arguments: {} }, id: 80 },
        { env: createMcpEnv(), auth: scopedAuth, logError: createLogError() },
      );
      const data = JSON.parse(result.result.content[0].text);
      expect(data.rooms.map((r) => r.id)).toEqual(["room_1"]);
    });

    it("rejects get_room_messages and get_room_info for another room", async () => {
      for (const name of ["get_room_messages", "get_room_info"]) {
        const result = await handleMcpRequest(
          { method: "tools/call", params: { name, arguments: { roomId: "room_2" } }, id: 81 },
          { env: createMcpEnv(), auth: scopedAuth, logError: createLogError() },
        );
        expect(result.result.isError).toBe(true);
        expect(result.result.content[0].text).toContain("token_not_valid_for_room");
      }
    });

    it("rejects send_message and search_chat for another room", async () => {
      const send = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "send_message", arguments: { roomId: "room_2", content: "hi" } },
          id: 82,
        },
        { env: createMcpEnv(), auth: scopedAuth, logError: createLogError() },
      );
      expect(send.result.isError).toBe(true);
      expect(send.result.content[0].text).toContain("token_not_valid_for_room");

      const search = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "search_chat", arguments: { query: "hello", roomId: "room_2" } },
          id: 83,
        },
        { env: createMcpEnv(), auth: scopedAuth, logError: createLogError() },
      );
      expect(search.result.isError).toBe(true);
      expect(search.result.content[0].text).toContain("token_not_valid_for_room");
    });

    it("still allows the scoped room and unscoped tokens", async () => {
      const scoped = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "get_room_messages", arguments: { roomId: "room_1" } },
          id: 84,
        },
        { env: createMcpEnv(), auth: scopedAuth, logError: createLogError() },
      );
      expect(scoped.result.isError).toBeUndefined();

      const search = await handleMcpRequest(
        { method: "tools/call", params: { name: "search_chat", arguments: { query: "hello" } }, id: 85 },
        { env: createMcpEnv(), auth: scopedAuth, logError: createLogError() },
      );
      expect(search.result.isError).toBeUndefined();
    });
  });

  describe("tool error handling", () => {
    it("returns error for unknown tool", async () => {
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "nonexistent_tool", arguments: {} },
          id: 60,
        },
        { env: createMcpEnv(), auth, logError: createLogError() },
      );
      expect(result.result.isError).toBe(true);
      expect(result.result.content[0].text).toContain("Unknown tool");
    });
  });

  describe("modern 2026-07-28", () => {
    it("tools/list includes resultType and cache hints", async () => {
      const headers = new Headers({
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        "Mcp-Method": "tools/list",
      });
      const result = await handleMcpRequest(
        {
          method: "tools/list",
          params: {
            _meta: { "io.modelcontextprotocol/protocolVersion": MCP_PROTOCOL_VERSION },
          },
          id: 70,
        },
        { env: createMcpEnv(), auth, logError: createLogError(), requestHeaders: headers },
      );
      expect(result.result.resultType).toBe("complete");
      expect(result.result.ttlMs).toBeGreaterThan(0);
      expect(result.result.cacheScope).toBe("private");
      expect(result.result.tools).toHaveLength(MCP_TOOLS.length);
    });

    it("send_message without content elicits from a capable client", async () => {
      const headers = new Headers({
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        "Mcp-Method": "tools/call",
        "Mcp-Name": "send_message",
      });
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: {
            name: "send_message",
            arguments: { roomId: "room_1" },
            _meta: {
              "io.modelcontextprotocol/protocolVersion": MCP_PROTOCOL_VERSION,
              "io.modelcontextprotocol/clientCapabilities": { elicitation: {} },
            },
          },
          id: 71,
        },
        { env: createMcpEnv(), auth, logError: createLogError(), requestHeaders: headers },
      );
      expect(result.result.resultType).toBe("input_required");
      // MRTR InputRequests is a map keyed by request id (2026-07-28).
      expect(result.result.inputRequests["elicit-1"].method).toBe("elicitation/create");
    });

    it("refuses to elicit from a client that never declared the capability", async () => {
      const headers = new Headers({
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        "Mcp-Method": "tools/call",
        "Mcp-Name": "send_message",
      });
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: { name: "send_message", arguments: { roomId: "room_1" } },
          id: 73,
        },
        { env: createMcpEnv(), auth, logError: createLogError(), requestHeaders: headers },
      );
      expect(result.result).toBeUndefined();
      expect(result.httpStatus).toBe(400);
      expect(result.error.code).toBe(-32021);
      expect(result.error.data.requiredCapabilities).toEqual({ elicitation: {} });
    });

    it("answers resources/templates/list with the resourceTemplates key", async () => {
      const headers = new Headers({
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        "Mcp-Method": "resources/templates/list",
      });
      const result = await handleMcpRequest(
        {
          method: "resources/templates/list",
          params: { _meta: { "io.modelcontextprotocol/protocolVersion": MCP_PROTOCOL_VERSION } },
          id: 74,
        },
        { env: createMcpEnv(), auth, logError: createLogError(), requestHeaders: headers },
      );
      expect(result.result.resourceTemplates).toEqual([]);
      expect(result.result.resources).toBeUndefined();
    });

    it("retries send_message with inputResponses", async () => {
      const headers = new Headers({
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        "Mcp-Method": "tools/call",
        "Mcp-Name": "send_message",
      });
      const result = await handleMcpRequest(
        {
          method: "tools/call",
          params: {
            name: "send_message",
            arguments: { roomId: "room_1" },
            inputResponses: {
              "elicit-1": { action: "accept", content: { content: "Hello after elicit" } },
            },
          },
          id: 72,
        },
        { env: createMcpEnv(), auth, logError: createLogError(), requestHeaders: headers },
      );
      expect(result.result.resultType).toBe("complete");
      const data = JSON.parse(result.result.content[0].text);
      expect(data.content).toBe("Hello after elicit");
      expect(data.status).toBe("sent");
    });
  });
});
