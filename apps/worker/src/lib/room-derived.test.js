import { describe, expect, it } from "vitest";
import { DERIVED_MAX_BYTES, mergeJsonPatch, sanitizeDerivedState } from "./room-derived.js";

describe("room-derived", () => {
  it("accepts a small object", () => {
    expect(sanitizeDerivedState({ score: 3, turn: "ada" })).toEqual({
      ok: true,
      state: { score: 3, turn: "ada" },
    });
  });

  it("clears on null", () => {
    expect(sanitizeDerivedState(null)).toEqual({ ok: true, state: {} });
  });

  it("rejects arrays and oversized payloads", () => {
    expect(sanitizeDerivedState([1, 2]).ok).toBe(false);
    expect(sanitizeDerivedState({ blob: "x".repeat(DERIVED_MAX_BYTES) }).ok).toBe(false);
  });

  it("merges a patch without clobbering other keys, null deletes", () => {
    expect(
      mergeJsonPatch(
        { turn: "ada", nested: { x: 1, y: 2 } },
        { turn: "grace", nested: { y: null, z: 3 }, added: [1] },
      ),
    ).toEqual({ turn: "grace", nested: { x: 1, z: 3 }, added: [1] });
    expect(mergeJsonPatch({ a: 1 }, null)).toBeNull();
    expect(mergeJsonPatch({ a: 1 }, [1, 2])).toEqual([1, 2]);
  });

  it("caps merge depth instead of overflowing on a hostile payload", () => {
    let deep = {};
    const root = deep;
    for (let i = 0; i < 60; i++) {
      deep.next = {};
      deep = deep.next;
    }
    expect(() => mergeJsonPatch({}, root)).not.toThrow();
  });
});
