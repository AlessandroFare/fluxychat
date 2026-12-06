import { describe, expect, it } from "vitest";
import { dispatchDurableStreamsRoutes } from "./durable-streams-http.js";

function deps(handler, auth = { projectId: "proj-1", roles: ["member"] }) {
  const calls = [];
  const env = {
    STREAM: {
      idFromName: (name) => ({ name }),
      get: (id) => ({
        fetch: async (input, init) => {
          const request = new Request(input, init);
          calls.push({
            method: request.method,
            url: request.url,
            headers: request.headers,
            body: init?.body,
          });
          return handler(request);
        },
      }),
    },
  };
  return {
    calls,
    h: {
      env,
      corsHeaders: { "Access-Control-Allow-Origin": "https://app.test" },
      json: (data, init) => Response.json(data, init),
      verifyJwtAndGetContext: async () => auth,
    },
  };
}

function request(path, init = {}) {
  const url = new URL(path, "https://api.test");
  return { request: new Request(url, init), url };
}

describe("durable streams route", () => {
  it("rejects unauthenticated requests", async () => {
    const { h } = deps(() => new Response(null, { status: 204 }), null);
    const { request: req, url } = request("/durable-streams/agents/run-1");
    const res = await dispatchDurableStreamsRoutes(req, url, h);
    expect(res?.status).toBe(401);
  });

  it("creates a stream through the object and adds Location + CORS", async () => {
    const { calls, h } = deps(
      () =>
        new Response(null, {
          status: 201,
          headers: { "Stream-Next-Offset": "0000000000000000" },
        }),
    );
    const { request: req, url } = request("/durable-streams/agents/run-1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: "[]",
    });
    const res = await dispatchDurableStreamsRoutes(req, url, h);
    expect(res?.status).toBe(201);
    expect(res?.headers.get("Location")).toBe(
      "https://api.test/durable-streams/agents/run-1",
    );
    expect(res?.headers.get("Access-Control-Allow-Origin")).toBe("https://app.test");
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url).toContain("https://stream.internal/stream");
  });

  it("forwards the read offset and query to the stream object", async () => {
    const { calls, h } = deps(
      () =>
        new Response("[]", {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Stream-Next-Offset": "0000000000000002",
            "Stream-Up-To-Date": "true",
          },
        }),
    );
    const { request: req, url } = request(
      "/durable-streams/agents/run-1?offset=0000000000000002",
    );
    const res = await dispatchDurableStreamsRoutes(req, url, h);
    expect(res?.status).toBe(200);
    expect(calls[0].url).toContain("?offset=0000000000000002");
  });

  it("returns 204 with EOF headers when long-polling a closed stream", async () => {
    const { h } = deps(
      () =>
        new Response("[]", {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Stream-Next-Offset": "0000000000000003",
            "Stream-Up-To-Date": "true",
            "Stream-Closed": "true",
          },
        }),
    );
    const { request: req, url } = request(
      "/durable-streams/agents/run-1?offset=0000000000000003&live=long-poll",
    );
    const res = await dispatchDurableStreamsRoutes(req, url, h);
    expect(res?.status).toBe(204);
    expect(res?.headers.get("Stream-Closed")).toBe("true");
    expect(res?.headers.get("Stream-Up-To-Date")).toBe("true");
    expect(res?.headers.get("Stream-Next-Offset")).toBe("0000000000000003");
  });

  it("emits an SSE control event with streamClosed for a finished stream", async () => {
    const { h } = deps(
      () =>
        new Response("[]", {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Stream-Next-Offset": "0000000000000002",
            "Stream-Up-To-Date": "true",
            "Stream-Closed": "true",
          },
        }),
    );
    const { request: req, url } = request(
      "/durable-streams/agents/run-1?offset=0000000000000002&live=sse",
    );
    const res = await dispatchDurableStreamsRoutes(req, url, h);
    expect(res?.status).toBe(200);
    expect(res?.headers.get("Content-Type")).toContain("text/event-stream");
    const body = await res.text();
    expect(body).toContain("event: control");
    expect(body).toContain('"streamClosed":true');
    expect(body).toContain('"streamNextOffset":"0000000000000002"');
  });

  it("rejects encoded traversal and reserved control paths", async () => {
    const { h } = deps(() => new Response(null, { status: 204 }));
    const traversal = request("/durable-streams/a%2F..%2Fsecret");
    expect(
      (await dispatchDurableStreamsRoutes(traversal.request, traversal.url, h))?.status,
    ).toBe(400);
    const reserved = request("/durable-streams/__ds/subscriptions/1");
    expect(
      (await dispatchDurableStreamsRoutes(reserved.request, reserved.url, h))?.status,
    ).toBe(501);
  });

  it("keeps guest accounts read-only", async () => {
    const { h } = deps(
      () => new Response(null, { status: 201 }),
      { projectId: "proj-1", roles: ["guest"] },
    );
    const { request: req, url } = request("/durable-streams/agents/run-1", {
      method: "PUT",
    });
    const res = await dispatchDurableStreamsRoutes(req, url, h);
    expect(res?.status).toBe(403);
  });

  it("rejects unknown live modes", async () => {
    const { h } = deps(() => new Response(null, { status: 204 }));
    const { request: req, url } = request(
      "/durable-streams/agents/run-1?offset=-1&live=bogus",
    );
    const res = await dispatchDurableStreamsRoutes(req, url, h);
    expect(res?.status).toBe(400);
  });
});
