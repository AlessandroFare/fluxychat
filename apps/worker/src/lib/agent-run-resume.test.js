import { describe, expect, it } from "vitest";
import {
  findStaleRunningAgentRun,
  serializeRunCheckpoint,
  updateAgentRunCheckpoint,
} from "./agent-runtime.js";

describe("serializeRunCheckpoint", () => {
  it("strips non-text parts and keeps roles", () => {
    const json = serializeRunCheckpoint([
      { role: "system", content: "sys" },
      {
        role: "user",
        content: [
          { type: "text", text: "look" },
          { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
        ],
      },
      { role: "assistant", content: "partial reply" },
    ]);
    const parsed = JSON.parse(json);
    expect(parsed).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "look" },
      { role: "assistant", content: "partial reply" },
    ]);
    expect(json).not.toContain("base64");
  });

  it("caps size by dropping oldest non-system messages", () => {
    const messages = [{ role: "system", content: "s" }];
    for (let i = 0; i < 50; i++) messages.push({ role: "user", content: "x".repeat(4000) });
    const json = serializeRunCheckpoint(messages);
    expect(json.length).toBeLessThanOrEqual(65_536);
    expect(JSON.parse(json)[0].role).toBe("system");
  });

  it("returns null for empty input", () => {
    expect(serializeRunCheckpoint([])).toBeNull();
    expect(serializeRunCheckpoint(undefined)).toBeNull();
  });
});

function envWithRow(row) {
  const writes = [];
  return {
    writes,
    env: {
      DB: {
        prepare: (sql) => ({
          bind: (...args) => ({
            first: async () => row,
            run: async () => {
              writes.push({ sql, args });
              return { meta: { changes: 1 } };
            },
          }),
        }),
      },
    },
  };
}

describe("findStaleRunningAgentRun", () => {
  const now = Date.parse("2026-12-05T12:00:00.000Z");

  it("returns the candidate when the running row is stale with a partial", async () => {
    const { env } = envWithRow({
      id: "run-old",
      partial_content: "Hello wor",
      checkpoint_json: "[]",
      updated_at: "2026-12-05T11:50:00.000Z",
    });
    const found = await findStaleRunningAgentRun(
      env,
      { projectId: "p1", roomId: "r1", agentId: "a1", now },
    );
    expect(found).toEqual({
      runId: "run-old",
      partialContent: "Hello wor",
      checkpointJson: "[]",
    });
  });

  it("returns null for a fresh running row (still streaming elsewhere)", async () => {
    const { env } = envWithRow({
      id: "run-new",
      partial_content: "Hi",
      checkpoint_json: null,
      updated_at: "2026-12-05T11:59:30.000Z",
    });
    expect(
      await findStaleRunningAgentRun(env, { projectId: "p1", roomId: "r1", agentId: "a1", now }),
    ).toBeNull();
  });

  it("returns null when there is no running row", async () => {
    const { env } = envWithRow(null);
    expect(
      await findStaleRunningAgentRun(env, { projectId: "p1", roomId: "r1", agentId: "a1", now }),
    ).toBeNull();
  });
});

describe("updateAgentRunCheckpoint", () => {
  it("writes only to running rows", async () => {
    const { env, writes } = envWithRow(null);
    await updateAgentRunCheckpoint(env, "run-1", '{"ok":true}');
    expect(writes).toHaveLength(1);
    expect(writes[0].sql).toContain("checkpoint_json = ?");
    expect(writes[0].sql).toContain("status = 'running'");
    expect(writes[0].args[0]).toBe('{"ok":true}');
  });
});
