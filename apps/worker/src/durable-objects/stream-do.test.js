import { describe, expect, it } from "vitest";
import { StreamDurableObject } from "./stream-do.js";
import { MAX_STREAM_READ_BYTES } from "../lib/durable-streams.js";

function fakeSql({ contentType, rows, tail }) {
  return {
    exec(query, ...args) {
      if (query.includes("FROM stream_meta")) {
        return {
          toArray: () => [
            {
              content_type: contentType,
              closed: 0,
              created_at: 1,
              ttl_seconds: null,
              expires_at: null,
              last_seq: null,
              closed_by: null,
            },
          ],
        };
      }
      if (query.includes("MAX(seq)")) {
        return { toArray: () => [{ seq: tail ?? rows.at(-1)?.seq ?? 0 }] };
      }
      if (query.includes("FROM stream_messages")) {
        const start = Number(args[0]) || 0;
        return { toArray: () => rows.filter((r) => r.seq > start) };
      }
      return { toArray: () => [] };
    },
  };
}

function read(streamDo, sql) {
  return streamDo.handleRead(
    sql,
    new URL("https://stream/stream?offset=-1"),
    new Request("https://stream/stream?offset=-1"),
    Date.now(),
  );
}

describe("StreamDurableObject JSON read cap", () => {
  it("returns every JSON message under the byte cap", async () => {
    const rows = [
      { seq: 1, data: '{"n":1}' },
      { seq: 2, data: '{"n":2}' },
    ];
    const res = read(new StreamDurableObject({}, {}), fakeSql({ contentType: "application/json", rows }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it("stops the JSON body at MAX_STREAM_READ_BYTES", async () => {
    const big = JSON.stringify({ blob: "x".repeat(MAX_STREAM_READ_BYTES - 64) });
    const rows = [
      { seq: 1, data: big },
      { seq: 2, data: big },
      { seq: 3, data: big },
    ];
    const res = read(
      new StreamDurableObject({}, {}),
      fakeSql({ contentType: "application/json", rows, tail: 3 }),
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body.length).toBeLessThanOrEqual(MAX_STREAM_READ_BYTES + 2);
    const parsed = JSON.parse(body);
    expect(parsed).toHaveLength(1);
    expect(res.headers.get("Stream-Next-Offset")).toBe("0000000000000001");
    expect(res.headers.get("Stream-Up-To-Date")).toBeNull();
  });

  it("keeps at least one message even when it alone exceeds the cap", async () => {
    const huge = JSON.stringify({ blob: "x".repeat(MAX_STREAM_READ_BYTES + 10) });
    const rows = [{ seq: 1, data: huge }];
    const res = read(
      new StreamDurableObject({}, {}),
      fakeSql({ contentType: "application/json", rows }),
    );
    expect(await res.json()).toHaveLength(1);
  });
});
