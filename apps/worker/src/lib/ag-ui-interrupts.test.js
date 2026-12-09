import { describe, expect, it } from "vitest";
import {
  APPROVAL_RESPONSE_SCHEMA,
  interruptRowToAgUi,
  mergeClientTools,
  validatePayloadAgainstSchema,
} from "./ag-ui-interrupts.js";

describe("mergeClientTools", () => {
  it("appends client tools and never shadows a server tool", () => {
    const server = [{ type: "function", function: { name: "search" } }];
    const { tools, clientToolNames } = mergeClientTools(server, [
      { name: "confirm", description: "Ask", parameters: { type: "object" } },
      { name: "search", parameters: {} },
      { name: "bad name", parameters: {} },
      { name: 42 },
    ]);
    expect(tools.map((tool) => tool.function.name)).toEqual(["search", "confirm"]);
    expect([...clientToolNames]).toEqual(["confirm"]);
  });

  it("creates a tool set from client tools alone", () => {
    const { tools } = mergeClientTools(null, [{ name: "confirm" }]);
    expect(tools).toEqual([
      {
        type: "function",
        function: {
          name: "confirm",
          description: "",
          parameters: { type: "object", properties: {} },
        },
      },
    ]);
  });

  it("drops a tool whose schema cannot be serialized", () => {
    const circular = {};
    circular.self = circular;
    const { tools, clientToolNames } = mergeClientTools([], [
      { name: "broken", parameters: circular },
      { name: "fine" },
    ]);
    expect(tools.map((tool) => tool.function.name)).toEqual(["fine"]);
    expect(clientToolNames.has("broken")).toBe(false);
  });
});

describe("interruptRowToAgUi", () => {
  it("maps a client-tool interrupt", () => {
    expect(
      interruptRowToAgUi({
        id: "i1",
        kind: "client_tool",
        tool_name: "confirm",
        tool_call_id: "c1",
        run_id: "r1",
      }),
    ).toEqual({
      id: "i1",
      reason: "tool_call",
      message: 'Client tool "confirm" must run on the client',
      toolCallId: "c1",
      metadata: { kind: "client_tool", runId: "r1" },
    });
  });

  it("maps an approval interrupt to the HITL row", () => {
    const event = interruptRowToAgUi({
      id: "i2",
      kind: "approval",
      tool_name: "refund",
      tool_call_id: "c2",
      run_id: "r1",
      approval_request_id: "a1",
      agent_id: "bot_1",
    });
    expect(event.responseSchema).toEqual(APPROVAL_RESPONSE_SCHEMA);
    expect(event.metadata).toEqual({ kind: "approval", runId: "r1", approvalRequestId: "a1", agentId: "bot_1" });
  });
});

describe("validatePayloadAgainstSchema", () => {
  it("accepts any payload when the interrupt has no schema", () => {
    expect(validatePayloadAgainstSchema({ anything: 1 }, null)).toEqual({ ok: true });
  });

  it("requires the object shape, required fields and enums", () => {
    expect(validatePayloadAgainstSchema({ decision: "approve" }, APPROVAL_RESPONSE_SCHEMA)).toEqual({ ok: true });
    expect(validatePayloadAgainstSchema({}, APPROVAL_RESPONSE_SCHEMA)).toEqual({
      ok: false,
      error: "payload_missing_decision",
    });
    expect(validatePayloadAgainstSchema({ decision: "maybe" }, APPROVAL_RESPONSE_SCHEMA)).toEqual({
      ok: false,
      error: "payload_invalid_decision",
    });
    expect(validatePayloadAgainstSchema("nope", APPROVAL_RESPONSE_SCHEMA)).toEqual({
      ok: false,
      error: "payload_not_object",
    });
  });
});
