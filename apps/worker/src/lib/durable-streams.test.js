import { describe, expect, it } from "vitest";
import {
  formatStreamOffset,
  isJsonContentType,
  isStreamClosedHeader,
  parseJsonAppend,
  parseJsonInitial,
  parseProducerHeaders,
  parseReadOffset,
  streamCursor,
  streamEtag,
  validateExpiresAt,
  validateTtl,
} from "./durable-streams.js";

describe("durable-streams protocol helpers", () => {
  it("mints opaque, lexicographically sortable offsets", () => {
    expect(formatStreamOffset(0)).toBe("0000000000000000");
    expect(formatStreamOffset(9)).toBe("0000000000000009");
    expect(formatStreamOffset(10) > formatStreamOffset(9)).toBe(true);
  });

  it("accepts the -1 / now sentinels and rejects malformed offsets", () => {
    expect(parseReadOffset(null)).toEqual({ ok: true, kind: "start", seq: 0 });
    expect(parseReadOffset("-1")).toEqual({ ok: true, kind: "start", seq: 0 });
    expect(parseReadOffset("now")).toEqual({ ok: true, kind: "tail", seq: 0 });
    expect(parseReadOffset("0000000000000042")).toEqual({
      ok: true,
      kind: "seq",
      seq: 42,
    });
    expect(parseReadOffset("nope").ok).toBe(false);
    expect(parseReadOffset("-2").ok).toBe(false);
  });

  it("flattens one JSON array level and rejects an empty append array", () => {
    expect(parseJsonAppend('[{"a":1},{"b":2}]')).toEqual({
      ok: true,
      messages: ['{"a":1}', '{"b":2}'],
    });
    expect(parseJsonAppend("[[1,2],[3,4]]")).toEqual({
      ok: true,
      messages: ["[1,2]", "[3,4]"],
    });
    expect(parseJsonAppend("[]").ok).toBe(false);
    expect(parseJsonAppend("not json").ok).toBe(false);
    expect(parseJsonInitial("[]")).toEqual({ ok: true, messages: [] });
  });

  it("validates TTL and absolute expiry", () => {
    expect(validateTtl(null)).toEqual({ ok: true, value: null });
    expect(validateTtl("3600")).toEqual({ ok: true, value: 3600 });
    expect(validateTtl("03600").ok).toBe(false);
    expect(validateTtl("3.6e3").ok).toBe(false);
    expect(validateExpiresAt("2030-01-01T00:00:00Z").ok).toBe(true);
    expect(validateExpiresAt("tomorrow").ok).toBe(false);
  });

  it("requires all producer headers together", () => {
    const partial = new Headers({ "Producer-Id": "p1" });
    expect(parseProducerHeaders(partial)).toEqual({
      present: true,
      error: "producer_headers_incomplete",
    });
    const full = new Headers({
      "Producer-Id": "p1",
      "Producer-Epoch": "2",
      "Producer-Seq": "7",
    });
    expect(parseProducerHeaders(full)).toEqual({
      present: true,
      id: "p1",
      epoch: 2,
      seq: 7,
    });
    expect(parseProducerHeaders(new Headers())).toEqual({ present: false });
  });

  it("treats only the literal true as closed", () => {
    expect(isStreamClosedHeader("true")).toBe(true);
    expect(isStreamClosedHeader("TRUE")).toBe(true);
    expect(isStreamClosedHeader("1")).toBe(false);
    expect(isStreamClosedHeader(null)).toBe(false);
  });

  it("detects JSON streams and builds closure-sensitive ETags", () => {
    expect(isJsonContentType("application/json; charset=utf-8")).toBe(true);
    expect(isJsonContentType("text/plain")).toBe(false);
    expect(streamEtag("0", "2", false, 1)).not.toBe(streamEtag("0", "2", true, 1));
  });

  it("advances a cursor the client already saw", () => {
    const now = Date.UTC(2024, 9, 9) + 20_000 * 100;
    expect(streamCursor(null, now)).toBe("100");
    const advanced = Number(streamCursor("100", now));
    expect(advanced).toBeGreaterThan(100);
  });
});
