import { describe, expect, it } from "vitest";
import { humanizeAgentRunError, normalizeAgentRun, parseToolCallsJson } from "./agent-run-display";

describe("agent-run-display", () => {
  it("parses tool_calls_json string", () => {
    const calls = parseToolCallsJson(
      '[{"id":"tc1","name":"search","arguments":"{\\"q\\":\\"x\\"}"}]',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe("search");
  });

  it("humanizes a raw provider model error without leaking the JSON", () => {
    const raw =
      "OpenAI API error 404: model 'deepseek-v4-flash-free' does not exist {\"error\":{\"message\":\"model not found\"}}";
    const summary = humanizeAgentRunError(raw);
    expect(summary).toContain("Agent unavailable right now");
    expect(summary).toContain("model isn't available");
    expect(summary).not.toContain("deepseek");
    expect(summary).not.toContain("{");
  });

  it("humanizes auth, rate-limit, timeout, and generic provider errors", () => {
    expect(humanizeAgentRunError("401 Unauthorized: invalid api key")).toContain("authentication failed");
    expect(humanizeAgentRunError("429 Too Many Requests — rate limit exceeded")).toContain("rate limit");
    expect(humanizeAgentRunError("Request timeout after 30s")).toContain("timed out");
    expect(humanizeAgentRunError('{"error":{"message":"boom"}}')).toBe("Agent unavailable right now.");
  });

  it("passes short plain errors through and defaults empty ones", () => {
    expect(humanizeAgentRunError("Agent hit the tool budget")).toBe("Agent hit the tool budget");
    expect(humanizeAgentRunError(null)).toBe("Agent run failed.");
    expect(humanizeAgentRunError(undefined)).toBe("Agent run failed.");
    expect(humanizeAgentRunError("  ")).toBe("Agent run failed.");
  });

  it("normalizes snake_case run row", () => {
    const run = normalizeAgentRun({
      id: "run-1",
      status: "completed",
      latency_ms: 120,
      tool_calls_json: '[{"id":"a","name":"ping","arguments":"{}"}]',
    });
    expect(run.latency_ms).toBe(120);
    expect(run.tool_calls).toHaveLength(1);
  });
});
