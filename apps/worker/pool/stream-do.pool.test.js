import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";

function stub(name) {
  return env.STREAM.get(env.STREAM.idFromName(name));
}

describe("StreamDurableObject in workerd", () => {
  it("creates, appends, reads and closes a JSON stream", async () => {
    const stream = stub("json-stream");
    let res = await stream.fetch("https://stream/stream", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: "[]",
    });
    expect(res.status).toBe(201);
    expect(res.headers.get("Stream-Next-Offset")).toBe("0000000000000000");

    res = await stream.fetch("https://stream/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '[{"n":1},{"n":2}]',
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Stream-Next-Offset")).toBe("0000000000000002");

    res = await stream.fetch("https://stream/stream?offset=-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ n: 1 }, { n: 2 }]);
    expect(res.headers.get("Stream-Up-To-Date")).toBe("true");

    res = await stream.fetch("https://stream/stream", {
      method: "POST",
      headers: { "Stream-Closed": "true" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Stream-Closed")).toBe("true");

    res = await stream.fetch("https://stream/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '[{"n":3}]',
    });
    expect(res.status).toBe(409);
    expect(res.headers.get("Stream-Closed")).toBe("true");

    res = await stream.fetch("https://stream/stream?offset=0000000000000002");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
    expect(res.headers.get("Stream-Closed")).toBe("true");
  });

  it("deduplicates idempotent producer retries", async () => {
    const stream = stub("producer-stream");
    await stream.fetch("https://stream/stream", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: "[]",
    });
    const headers = {
      "Content-Type": "application/json",
      "Producer-Id": "worker-1",
      "Producer-Epoch": "0",
      "Producer-Seq": "0",
    };
    let res = await stream.fetch("https://stream/stream", {
      method: "POST",
      headers,
      body: '{"n":1}',
    });
    expect(res.status).toBe(200);
    res = await stream.fetch("https://stream/stream", {
      method: "POST",
      headers,
      body: '{"n":1}',
    });
    expect(res.status).toBe(204);

    res = await stream.fetch("https://stream/stream?offset=-1");
    expect(await res.json()).toEqual([{ n: 1 }]);
  });

  it("keeps binary streams byte-exact", async () => {
    const stream = stub("binary-stream");
    await stream.fetch("https://stream/stream", {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
    });
    await stream.fetch("https://stream/stream", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array([1, 2, 3]),
    });
    await stream.fetch("https://stream/stream", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array([4, 5]),
    });
    const res = await stream.fetch("https://stream/stream?offset=-1");
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4, 5]),
    );
  });
});
