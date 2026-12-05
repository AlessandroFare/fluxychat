import { describe, expect, it, vi } from "vitest";
import { invokeMentionedAgents } from "./agent-runtime.js";

function agentFixture() {
  return {
    id: "agent-1",
    name: "Assistant",
    handle: "@assistant",
    provider: "openai",
    model: "gpt-4o-mini",
    config: null,
    system_prompt: "hi",
    context_fetch_url: null,
    tool_execute_url: null,
    tools_schema: null,
    rate_limit_rpm: null,
  };
}

describe("invokeMentionedAgents parentId", () => {
  it("passes parent_id into stream start when provided", async () => {
    const streamBodies = [];
    const env = {
      DB: {
        prepare: (sql) => ({
          bind: (...args) => ({
            all: async () => {
              if (sql.includes("FROM bots")) {
                return {
                  results: [agentFixture()],
                };
              }
              return { results: [] };
            },
            run: async () => ({ meta: { last_row_id: 99 } }),
            first: async () => null,
          }),
        }),
      },
      ROOM: {
        idFromName: () => "id",
        get: () => ({
          fetch: async (_url, init) => {
            if (init?.body) {
              try {
                streamBodies.push(JSON.parse(init.body));
              } catch {
                /* ignore */
              }
            }
            return new Response(JSON.stringify({ ok: true, id: 42 }));
          },
        }),
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
      })),
    );

    await invokeMentionedAgents(
      { AI_API_KEY: "sk-test", AI_BASE_URL: "https://api.openai.com", ...env },
      "proj-1",
      "room-1",
      "user-1",
      "@assistant hello",
      ["assistant"],
      "trace-1",
      55,
    );

    const streamStart = streamBodies.find((b) => b.op === "start");
    expect(streamStart?.parentId).toBe(55);
    expect(streamBodies.some((b) => b.type === "message" && String(b.content || "").length > 0)).toBe(
      true,
    );

    vi.unstubAllGlobals();
  });

  it("keeps raw provider errors out of the room when the run fails", async () => {
    const messageInserts = [];
    let nextRowId = 900;
    const env = {
      DB: {
        prepare: (sql) => ({
          bind: (...args) => ({
            all: async () => {
              if (sql.includes("FROM bots")) {
                return { results: [agentFixture()] };
              }
              return { results: [] };
            },
            run: async () => {
              if (sql.includes("INSERT INTO messages")) {
                messageInserts.push(args);
              }
              return { meta: { last_row_id: nextRowId++ } };
            },
            first: async () => null,
          }),
        }),
      },
      ROOM: {
        idFromName: () => "id",
        get: () => ({
          fetch: async () => new Response(JSON.stringify({ ok: true })),
        }),
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 400,
        text: async () =>
          JSON.stringify({
            error: {
              type: "server_error",
              message: "Upstream request failed: Model is unavailable",
            },
          }),
      })),
    );

    await invokeMentionedAgents(
      { AI_API_KEY: "sk-test", AI_BASE_URL: "https://api.openai.com", ...env },
      "proj-1",
      "room-1",
      "user-1",
      "@assistant hello",
      ["assistant"],
      "trace-1",
      55,
    );

    const errorInsert = messageInserts.find((args) =>
      String(args[3] || "").includes("couldn't reply"),
    );
    expect(errorInsert, "failed run writes a room message").toBeTruthy();
    const content = String(errorInsert[3]);
    expect(content).not.toContain("OpenAI API error");
    expect(content).not.toContain("Model is unavailable");

    vi.unstubAllGlobals();
  });

  it("persists streamed partials via run durability helpers (0263)", async () => {
    const { upsertRunningAgentRun, updateAgentRunPartial, finalizeAgentRunRecord, persistMentionAgentRun } =
      await import("./agent-runtime.js");
    const writes = [];
    let updateChanges = 1;
    const env = {
      DB: {
        prepare: (sql) => ({
          bind: (...args) => ({
            run: async () => {
              writes.push({ sql, args });
              return { meta: { changes: updateChanges, last_row_id: 1 } };
            },
          }),
        }),
      },
    };

    await upsertRunningAgentRun(env, {
      runId: "run-1",
      projectId: "proj-1",
      agentId: "agent-1",
      roomId: "room-1",
      createdAt: "2026-12-05T00:00:00.000Z",
    });
    await updateAgentRunPartial(env, "run-1", "Hello wor");
    await finalizeAgentRunRecord(env, { runId: "run-1", status: "failed", content: null, error: "boom" });

    expect(writes[0].sql).toContain("INSERT INTO agent_runs");
    expect(writes[0].sql).toContain("'running'");
    expect(writes[1].sql).toContain("SET partial_content = ?");
    expect(writes[1].sql).toContain("status = 'running'");
    expect(writes[1].args[0]).toBe("Hello wor");
    // Finalize must not clobber the durable partial with null content.
    expect(writes[2].sql).toContain("COALESCE(?, partial_content)");
    expect(writes[2].args[0]).toBe("failed");
    expect(writes[2].args[1]).toBeNull();

    // Mention finalize: UPDATE hits the running row → no INSERT.
    writes.length = 0;
    await persistMentionAgentRun(env, {
      runId: "run-1",
      projectId: "proj-1",
      agentId: "agent-1",
      roomId: "room-1",
      result: {
        status: "completed",
        content: "Hello world",
        latencyMs: 10,
        inputTokens: 1,
        outputTokens: 2,
        estimatedCost: 0,
        toolCalls: [],
        contextFetched: 0,
        iterations: 1,
      },
      createdAt: "2026-12-05T00:00:01.000Z",
    });
    expect(writes).toHaveLength(1);
    expect(writes[0].sql.startsWith("UPDATE agent_runs")).toBe(true);
    expect(writes[0].args).toContain("Hello world");

    // No running row (changes=0) → INSERT with partial_content included.
    writes.length = 0;
    updateChanges = 0;
    await persistMentionAgentRun(env, {
      runId: "run-2",
      projectId: "proj-1",
      agentId: "agent-1",
      roomId: "room-1",
      result: {
        status: "completed",
        content: "final text",
        latencyMs: 5,
        inputTokens: 1,
        outputTokens: 1,
        estimatedCost: 0,
        toolCalls: [],
        contextFetched: 0,
        iterations: 1,
      },
      createdAt: "2026-12-05T00:00:02.000Z",
    });
    expect(writes.some((w) => w.sql.includes("INSERT INTO agent_runs"))).toBe(true);
    expect(writes[0].sql).toContain("partial_content");
  });
});
