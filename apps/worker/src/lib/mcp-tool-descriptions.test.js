import { describe, expect, it } from "vitest";
import { MCP_TOOLS } from "./mcp-server.js";
import { MCP_ROOM_TOOLS } from "./mcp-room-server.js";

function assertToolDescriptions(tools, label) {
  expect(tools.length, `${label} tool count`).toBeGreaterThan(0);
  for (const tool of tools) {
    expect(tool.description?.trim().length, `${label}:${tool.name} description`).toBeGreaterThan(0);
    const props = tool.inputSchema?.properties ?? {};
    for (const [key, schema] of Object.entries(props)) {
      expect(
        typeof schema?.description === "string" && schema.description.trim().length > 0,
        `${label}:${tool.name}.${key} input description`,
      ).toBe(true);
    }
    for (const required of tool.inputSchema?.required ?? []) {
      expect(props[required], `${label}:${tool.name} required ${required} exists`).toBeTruthy();
    }
  }
}

describe("MCP tool descriptions (discovery quality gate)", () => {
  it("project tools describe every input", () => {
    assertToolDescriptions(MCP_TOOLS, "project");
  });

  it("room tools describe every input", () => {
    assertToolDescriptions(MCP_ROOM_TOOLS, "room");
  });
});
