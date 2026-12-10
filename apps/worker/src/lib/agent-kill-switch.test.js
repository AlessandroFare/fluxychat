/**
 * Trust OS-lite per-agent kill-switch: flag evaluation, fail-open reads on
 * un-migrated DBs, and the gate inside invokeMentionedAgents (a disabled
 * agent must never reach an LLM call).
 */
import { describe, expect, it } from "vitest";
import {
  evaluateAgentDisabled,
  checkAgentDisabled,
  getAgentKillSwitch,
  setAgentDisabled,
} from "./agent-kill-switch.js";
import { invokeMentionedAgents } from "./agent-runtime.js";

describe("agent-kill-switch — pure policy", () => {
  it("only explicit 1 / true / '1' disable an agent", () => {
    expect(evaluateAgentDisabled({ disabled: 1 })).toMatchObject({ disabled: true, allowed: false, reason: "agent_disabled" });
    expect(evaluateAgentDisabled({ disabled: true }).disabled).toBe(true);
    expect(evaluateAgentDisabled({ disabled: "1" }).disabled).toBe(true);
    expect(evaluateAgentDisabled({ disabled: 0 }).allowed).toBe(true);
    expect(evaluateAgentDisabled({ disabled: null }).allowed).toBe(true);
    expect(evaluateAgentDisabled(null).allowed).toBe(true);
    expect(evaluateAgentDisabled(undefined).allowed).toBe(true);
  });
});

function makeDb({ disabledAgents = new Set() } = {}) {
  const state = { disabledAgents, statements: [], botRows: [] };
  const DB = {
    prepare(sql) {
      state.statements.push(sql);
      return {
        bind(...params) {
          return {
            async first() {
              if (sql.includes("disabled FROM bots")) {
                return { id: params[1], disabled: state.disabledAgents.has(params[1]) ? 1 : 0 };
              }
              if (sql.includes("FROM room_agent_budgets")) return null;
              if (sql.includes("SUM(COALESCE(input_tokens")) return { used: 0 };
              if (sql.includes("COUNT(*) AS used")) return { used: 0, oldest: null };
              return null;
            },
            async all() {
              if (sql.includes("FROM bots")) return { results: state.botRows };
              return { results: [] };
            },
            async run() {
              if (sql.includes("UPDATE bots SET disabled")) {
                const [value, , agentId] = params;
                if (value) state.disabledAgents.add(agentId);
                else state.disabledAgents.delete(agentId);
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 1, last_row_id: 7 } };
            },
          };
        },
      };
    },
  };
  return { DB, state };
}

describe("agent-kill-switch — storage", () => {
  it("set then get round-trips, scoped by project", async () => {
    const { DB, state } = makeDb();
    const saved = await setAgentDisabled({ DB }, "p1", "bot-1", true);
    expect(saved).toMatchObject({ agentId: "bot-1", disabled: true, updated: 1 });
    expect(state.disabledAgents.has("bot-1")).toBe(true);

    expect(await getAgentKillSwitch({ DB }, "p1", "bot-1")).toEqual({ agentId: "bot-1", disabled: true });
    expect((await checkAgentDisabled({ DB }, "p1", "bot-1")).allowed).toBe(false);

    await setAgentDisabled({ DB }, "p1", "bot-1", false);
    expect((await checkAgentDisabled({ DB }, "p1", "bot-1")).allowed).toBe(true);
  });

  it("checks fail open when the DB throws (pre-0266 schema), writes throw", async () => {
    const broken = {
      DB: {
        prepare() {
          throw new Error("no such column: disabled");
        },
      },
    };
    expect((await checkAgentDisabled(broken, "p1", "bot-1")).allowed).toBe(true);
    expect(await getAgentKillSwitch(broken, "p1", "bot-1")).toEqual({ agentId: "bot-1", disabled: false });
    await expect(setAgentDisabled(broken, "p1", "bot-1", true)).rejects.toThrow(/no such column/);
  });

  it("no DB means not disabled", async () => {
    expect((await checkAgentDisabled({}, "p1", "bot-1")).allowed).toBe(true);
    expect((await checkAgentDisabled(null, "p1", "bot-1")).allowed).toBe(true);
  });
});

function botRow() {
  return {
    id: "bot-1",
    name: "Helper",
    handle: "@helper",
    provider: "openai",
    model: "gpt-4o-mini",
    config: null,
    system_prompt: "be brief",
    context_fetch_url: null,
    tool_execute_url: null,
    tools_schema: null,
    rate_limit_rpm: null,
  };
}

function mentionEnv(DB) {
  const announced = [];
  return {
    announced,
    env: {
      DB,
      ROOM: {
        idFromName: (name) => `do:${name}`,
        get: () => ({
          async fetch(_url, init) {
            if (init?.body) announced.push(JSON.parse(init.body));
            return new Response("{}", { status: 200 });
          },
        }),
      },
    },
  };
}

describe("agent-kill-switch — the gate inside invokeMentionedAgents", () => {
  it("disabled agent: typed agent_disabled event, no typing, no run/message writes", async () => {
    const { DB, state } = makeDb({ disabledAgents: new Set(["bot-1"]) });
    state.botRows = [botRow()];
    const { env, announced } = mentionEnv(DB);

    await invokeMentionedAgents(env, "p1", "room-1", "user-1", "hi @helper", ["@helper"], null);

    const disabled = announced.find((a) => a.type === "agent_disabled");
    expect(disabled).toBeDefined();
    expect(disabled.reason).toBe("agent_disabled");
    expect(disabled.agentId).toBe("bot-1");
    expect(announced.some((a) => a.type === "agentTyping")).toBe(false);
    expect(state.statements.some((s) => s.includes("INSERT INTO messages"))).toBe(false);
    expect(state.statements.some((s) => s.includes("INSERT INTO agent_runs"))).toBe(false);
  });

  it("enabled agent passes the gate and starts typing", async () => {
    const { DB, state } = makeDb();
    state.botRows = [botRow()];
    const { env, announced } = mentionEnv(DB);

    await invokeMentionedAgents(env, "p1", "room-1", "user-1", "hi @helper", ["@helper"], null);

    expect(announced.some((a) => a.type === "agent_disabled")).toBe(false);
    expect(announced.some((a) => a.type === "agentTyping" && a.isTyping === true)).toBe(true);
  });
});
