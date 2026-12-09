import { describe, expect, it } from "vitest";
import {
  AGENT_DO_META_KEY,
  AGENT_DO_TURNS_KEY,
  AGENT_DO_TURN_PREFIX,
  agentDoName,
  appendCopilotTurn,
  copilotThreadId,
  loadCopilotState,
  MAX_COPILOT_TURNS,
  saveCopilotState,
  serializeCopilotState,
} from "./agent-do-session.js";

function memoryStorage() {
  const bag = new Map();
  const puts = [];
  return {
    bag,
    puts,
    get: async (k) => bag.get(k),
    put: async (k, v) => {
      puts.push(k);
      bag.set(k, v);
    },
    delete: async (k) => {
      bag.delete(k);
    },
    list: async ({ prefix = "" } = {}) =>
      new Map([...bag].filter(([k]) => k.startsWith(prefix))),
  };
}

describe("agent DO session helpers", () => {
  it("names the isolate per project+agent+user", () => {
    expect(agentDoName("p1", "bot", "u1")).toBe("p1__bot__u1");
    expect(copilotThreadId("bot", "u1")).toBe("copilot:bot:u1");
  });

  it("caps stored turns", () => {
    let turns = [];
    for (let i = 0; i < MAX_COPILOT_TURNS + 5; i++) {
      turns = appendCopilotTurn(turns, { role: "user", content: String(i) }, i);
    }
    expect(turns).toHaveLength(MAX_COPILOT_TURNS);
    expect(turns[0].content).toBe("5");
  });

  it("serializes state", () => {
    const out = serializeCopilotState({
      meta: { projectId: "p", agentId: "a", userId: "u", threadId: "copilot:a:u" },
      turns: [{ role: "user", content: "hi" }],
    });
    expect(out.turnCount).toBe(1);
    expect(out.agentId).toBe("a");
  });

  it("appends one storage key per new turn and recomposes them in order", async () => {
    const storage = memoryStorage();
    const turns = [
      { id: "t1", role: "user", content: "one" },
      { id: "t2", role: "assistant", content: "two" },
    ];
    await saveCopilotState(storage, { meta: { threadId: "x" }, turns });

    expect(storage.puts).toContain(AGENT_DO_META_KEY);
    expect(storage.puts.filter((k) => k.startsWith(AGENT_DO_TURN_PREFIX))).toHaveLength(2);
    expect(storage.puts).not.toContain(AGENT_DO_TURNS_KEY);

    const loaded = await loadCopilotState(storage);
    expect(loaded.meta.threadId).toBe("x");
    expect(loaded.turns.map((t) => t.id)).toEqual(["t1", "t2"]);

    storage.puts.length = 0;
    await saveCopilotState(storage, {
      meta: { threadId: "x" },
      turns: [...turns, { id: "t3", role: "user", content: "three" }],
    });
    expect(storage.puts.filter((k) => k.startsWith(AGENT_DO_TURN_PREFIX))).toHaveLength(1);
    expect((await loadCopilotState(storage)).turns.map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
  });

  it("drops the pruned turns from storage", async () => {
    const storage = memoryStorage();
    let turns = [];
    for (let i = 0; i < MAX_COPILOT_TURNS; i++) {
      turns = appendCopilotTurn(turns, { role: "user", content: String(i) }, 1000 + i);
    }
    await saveCopilotState(storage, { meta: {}, turns });
    turns = appendCopilotTurn(turns, { role: "user", content: "newest" }, 9999);
    await saveCopilotState(storage, { meta: {}, turns });

    const keys = [...storage.bag.keys()].filter((k) => k.startsWith(AGENT_DO_TURN_PREFIX));
    expect(keys).toHaveLength(MAX_COPILOT_TURNS);
    const loaded = await loadCopilotState(storage);
    expect(loaded.turns).toHaveLength(MAX_COPILOT_TURNS);
    expect(loaded.turns.at(-1).content).toBe("newest");
    expect(loaded.turns[0].content).toBe("1");
  });

  it("falls back to the legacy v1 blob", async () => {
    const storage = memoryStorage();
    storage.bag.set(AGENT_DO_TURNS_KEY, [{ id: "old", role: "user", content: "legacy" }]);
    const loaded = await loadCopilotState(storage);
    expect(loaded.turns.map((t) => t.id)).toEqual(["old"]);
  });
});
