import { describe, expect, it, vi } from "vitest";
import { runOpsAgentStep } from "./ops-agent.js";

function gatewayWith(tools, call) {
  return {
    tools,
    policy: { confidentialTools: [], agentLlmEnabled: true },
    call: vi.fn(call),
  };
}

function readTool(name = "files.search") {
  return {
    name,
    description: "Search files",
    side: "read",
    enabled: true,
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  };
}

function storeStub(events = []) {
  return {
    getBudget: async () => ({ tokens: 0, maxTokens: 200_000 }),
    saveBudget: async () => {},
    appendEvent: async (event) => {
      events.push(event);
    },
  };
}

const connection = {
  ok: true,
  providerId: "custom",
  model: "test-model",
  modelRef: "custom/test-model",
  baseUrl: "https://llm.example.test/v1",
  apiKey: "test-key",
  apiKeyConfigured: true,
  apiStyle: "openai-compatible",
};

const step = {
  id: "gather",
  type: "agent_task",
  instruction: "Search the runbook and summarize it.",
  tools: ["files.search"],
  budget: { maxToolCalls: 3, maxTokens: 20_000 },
  cite: true,
};

describe("ops agent_task", () => {
  it("lets the model choose a read tool, then returns its answer", async () => {
    const events = [];
    const gateway = gatewayWith([readTool()], async () => ({
      ok: true,
      data: { chunks: [{ id: "c1", text: "Restart the pooler." }] },
      chunks: [{ id: "c1", text: "Restart the pooler." }],
      citations: [{ id: "runbook-pooler.txt" }],
    }));
    const responses = [
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "files.search", arguments: '{"query":"pooler"}' },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      },
      {
        choices: [{ message: { content: "Restart the pooler [runbook-pooler.txt]." } }],
        usage: { prompt_tokens: 20, completion_tokens: 10 },
      },
    ];
    const callModel = vi.fn(async () => responses.shift());
    const run = {
      id: "r1",
      projectId: "p1",
      status: "running",
      context: { toolInputs: { "files.search": { query: "pooler" } } },
      trigger: { type: "manual" },
      cost: {},
    };

    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1", AI_API_KEY: "test-key" },
      store: storeStub(events),
      projectId: "p1",
      run,
      step,
      gateway,
      resolveConnection: async () => ({ primary: connection, fallback: null }),
      callModel,
    });

    expect(result.status).toBe("done");
    expect(result.mode).toBe("llm");
    expect(result.output).toContain("Restart the pooler");
    expect(result.calls).toHaveLength(1);
    expect(gateway.call).toHaveBeenCalledWith("files.search", { query: "pooler" }, {
      actor: undefined,
      simulate: undefined,
    });
    expect(run.context.lastCitations).toEqual([{ id: "runbook-pooler.txt" }]);
    expect(events.map((event) => event.eventType)).toEqual([
      "ops.agent.started",
      "ops.agent.completed",
    ]);
  });

  it("falls back to the declared read chain when no model is configured", async () => {
    const gateway = gatewayWith([readTool()], async () => ({
      ok: true,
      data: { chunks: [{ id: "c1", text: "Restart the pooler." }] },
      chunks: [{ id: "c1", text: "Restart the pooler." }],
      citations: [{ id: "runbook-pooler.txt" }],
    }));
    const run = {
      id: "r2",
      projectId: "p1",
      status: "running",
      context: { toolInputs: { "files.search": { query: "pooler" } } },
      trigger: { type: "manual" },
      cost: {},
    };

    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1" },
      store: storeStub(),
      projectId: "p1",
      run,
      step,
      gateway,
      resolveConnection: async () => ({
        primary: { ok: false, error: "provider_custom_requires_base_url" },
        fallback: null,
      }),
      callModel: vi.fn(),
    });

    expect(result.status).toBe("done");
    expect(result.mode).toBe("deterministic");
    expect(result.fallbackReason).toBe("provider_custom_requires_base_url");
    expect(gateway.call).toHaveBeenCalledWith("files.search", { query: "pooler" }, {
      actor: undefined,
      simulate: undefined,
    });
  });

  it("refuses a write tool inside an agent step", async () => {
    const gateway = gatewayWith(
      [{ ...readTool("notify.send"), side: "write" }],
      async () => ({ ok: true }),
    );
    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1", AI_API_KEY: "test-key" },
      store: storeStub(),
      projectId: "p1",
      run: { id: "r3", projectId: "p1", status: "running", context: {}, cost: {} },
      step: { ...step, tools: ["notify.send"] },
      gateway,
      resolveConnection: async () => ({ primary: connection, fallback: null }),
      callModel: vi.fn(),
    });

    expect(result.status).toBe("read_only_violation");
    expect(result.error).toBe("agent_task_read_only");
    expect(gateway.call).not.toHaveBeenCalled();
  });

  it("fails when the step's declared reads are unavailable", async () => {
    const gateway = gatewayWith([], async () => ({ ok: true }));
    const callModel = vi.fn();
    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1", AI_API_KEY: "test-key" },
      store: storeStub(),
      projectId: "p1",
      run: { id: "r6", projectId: "p1", status: "running", context: {}, cost: {} },
      step: { ...step, tools: ["files.search"] },
      gateway,
      resolveConnection: async () => ({ primary: connection, fallback: null }),
      callModel,
    });

    expect(result.status).toBe("no_read_tools");
    expect(callModel).not.toHaveBeenCalled();
  });

  it("fails instead of treating an invalid tool call as a finished answer", async () => {
    const gateway = gatewayWith([readTool()], async () => ({ ok: true }));
    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1", AI_API_KEY: "test-key" },
      store: storeStub(),
      projectId: "p1",
      run: { id: "r7", projectId: "p1", status: "running", context: {}, cost: {} },
      step,
      gateway,
      resolveConnection: async () => ({ primary: connection, fallback: null }),
      callModel: vi.fn(async () => ({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "invented.tool", arguments: "{}" },
                },
              ],
            },
          },
        ],
      })),
    });

    expect(result.status).toBe("llm_error");
    expect(result.error).toBe("invalid_tool_call");
    expect(gateway.call).not.toHaveBeenCalled();
  });

  it("does not call the model when the run token budget is exhausted", async () => {
    const gateway = gatewayWith([readTool()], async () => ({ ok: true }));
    const callModel = vi.fn();
    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1", AI_API_KEY: "test-key" },
      store: {
        ...storeStub(),
        getBudget: async () => ({ tokens: 200_000, maxTokens: 200_000 }),
      },
      projectId: "p1",
      run: { id: "r8", projectId: "p1", status: "running", context: {}, cost: {} },
      step,
      gateway,
      resolveConnection: async () => ({ primary: connection, fallback: null }),
      callModel,
    });

    expect(result.status).toBe("budget_exceeded");
    expect(callModel).not.toHaveBeenCalled();
  });

  it("redacts nested secrets from the prompt", async () => {
    const gateway = gatewayWith([readTool()], async () => ({ ok: true }));
    const callModel = vi.fn(async () => ({
      choices: [{ message: { content: "No tools needed." } }],
    }));
    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1", AI_API_KEY: "test-key" },
      store: storeStub(),
      projectId: "p1",
      run: {
        id: "r5",
        projectId: "p1",
        status: "running",
        context: {
          invoiceNumber: "INV-1042",
          toolInputs: { "files.search": { query: "invoice", apiKey: "sk-secret" } },
        },
        cost: {},
      },
      step: { ...step, tools: ["files.search"] },
      gateway,
      resolveConnection: async () => ({ primary: connection, fallback: null }),
      callModel,
    });

    expect(result.status).toBe("done");
    const messages = JSON.stringify(callModel.mock.calls[0][1]);
    expect(messages).toContain("INV-1042");
    expect(messages).not.toContain("sk-secret");
  });

  it("fails when a file search returns chunks without citations", async () => {
    const gateway = gatewayWith([readTool()], async () => ({
      ok: true,
      data: { chunks: [{ id: "c1", text: "Restart the pooler." }] },
      chunks: [{ id: "c1", text: "Restart the pooler." }],
      citations: [],
    }));
    const result = await runOpsAgentStep({
      env: { AI_BASE_URL: "https://llm.example.test/v1", AI_API_KEY: "test-key" },
      store: storeStub(),
      projectId: "p1",
      run: {
        id: "r4",
        projectId: "p1",
        status: "running",
        context: { toolInputs: { "files.search": { query: "pooler" } } },
        cost: {},
      },
      step,
      gateway,
      resolveConnection: async () => ({ primary: connection, fallback: null }),
      callModel: vi.fn(async () => ({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "files.search", arguments: '{"query":"pooler"}' },
                },
              ],
            },
          },
        ],
      })),
    });

    expect(result.status).toBe("citations_required");
  });
});
