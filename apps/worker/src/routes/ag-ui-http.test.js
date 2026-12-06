import { describe, expect, it, vi } from "vitest";
import { dispatchAgUiRoutes } from "./ag-ui-http.js";

const RUN_ROW = {
  id: "run_1",
  agent_id: "bot_1",
  room_id: "room_1",
  status: "completed",
  latency_ms: 42,
  estimated_cost: 0.01,
  tool_calls_json: JSON.stringify([{ id: "c1", name: "search", result: { hits: 1 } }]),
  partial_content: "Hello there",
  updated_at: "2026-12-06T10:00:00.000Z",
  created_at: "2026-12-06T09:59:00.000Z",
};

function deps({ run = null, room = { id: "room_1" }, auth = { projectId: "p1", userId: "u1", roles: ["owner"] }, throwPreMigration = false } = {}) {
  const db = {
    prepare: vi.fn((sql) => ({
      bind: vi.fn(() => ({
        first: vi.fn(async () => {
          if (throwPreMigration && sql.includes("partial_content")) {
            throw new Error("no such column: partial_content");
          }
          if (sql.includes("FROM agent_runs")) return run;
          if (sql.includes("FROM rooms")) return room;
          return null;
        }),
        all: vi.fn(async () => ({ results: [] })),
      })),
    })),
  };
  return {
    env: { DB: db },
    corsHeaders: {},
    json: (body, init) =>
      new Response(JSON.stringify(body), {
        status: init?.status ?? 200,
        headers: { "content-type": "application/json" },
      }),
    verifyJwtAndGetContext: vi.fn(async () => auth),
  };
}

function request(path) {
  return new Request(`https://api.example.com${path}`);
}

describe("ag-ui dispatch", () => {
  it("rejects unauthenticated callers", async () => {
    const res = await dispatchAgUiRoutes(request("/ag-ui/events?roomId=room_1"), new URL("https://api.example.com/ag-ui/events?roomId=room_1"), {
      ...deps(),
      verifyJwtAndGetContext: vi.fn(async () => null),
    });
    expect(res.status).toBe(401);
  });

  it("serves a run by id with the durable partial as AG-UI text", async () => {
    const res = await dispatchAgUiRoutes(
      request("/ag-ui/runs/run_1/events"),
      new URL("https://api.example.com/ag-ui/runs/run_1/events"),
      deps({ run: RUN_ROW }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.run.partialContent).toBe("Hello there");
    expect(body.run.updatedAt).toBe("2026-12-06T10:00:00.000Z");
    expect(body.events.some((e) => e.type === "TEXT_MESSAGE_CONTENT" && e.delta === "Hello there")).toBe(true);
    expect(body.events.at(-1).type).toBe("RUN_FINISHED");
  });

  it("returns 404 for an unknown run in the project", async () => {
    const res = await dispatchAgUiRoutes(
      request("/ag-ui/runs/missing/events"),
      new URL("https://api.example.com/ag-ui/runs/missing/events"),
      deps({ run: null }),
    );
    expect(res.status).toBe(404);
  });

  it("refuses a run in a room the caller cannot access", async () => {
    const res = await dispatchAgUiRoutes(
      request("/ag-ui/runs/run_1/events"),
      new URL("https://api.example.com/ag-ui/runs/run_1/events"),
      deps({ run: RUN_ROW, room: null }),
    );
    expect(res.status).toBe(403);
  });

  it("falls back to legacy columns on a pre-0263 database", async () => {
    const res = await dispatchAgUiRoutes(
      request("/ag-ui/runs/run_1/events"),
      new URL("https://api.example.com/ag-ui/runs/run_1/events"),
      deps({
        run: { ...RUN_ROW, partial_content: undefined, updated_at: undefined },
        throwPreMigration: true,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.run.partialContent).toBeNull();
    expect(body.events.some((e) => e.type === "TEXT_MESSAGE_CONTENT")).toBe(false);
  });

  it("streams AG-UI frames when stream=1", async () => {
    const res = await dispatchAgUiRoutes(
      request("/ag-ui/runs/run_1/events?stream=1"),
      new URL("https://api.example.com/ag-ui/runs/run_1/events?stream=1"),
      deps({ run: RUN_ROW }),
    );
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const body = await res.text();
    expect(body).toContain("TEXT_MESSAGE_CONTENT");
    expect(body).toContain("[DONE]");
  });
});
