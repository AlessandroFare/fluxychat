import { describe, expect, it } from "vitest";
import { compileSafeRegex, isSafeRegexPattern } from "./safe-regex.js";

// Fixtures the guard must reject. Kept as data so no `new RegExp` is built from
// a literal catastrophic pattern here.
const CATASTROPHIC_PATTERNS = ["(a+)+$", "(a|a)*$", "a*+", "(\\w+)+@", "(a)\\1{10}"];

describe("safe-regex (audit F-51)", () => {
  it("accepts ordinary configured patterns", () => {
    expect(isSafeRegexPattern("urgent")).toBe(true);
    expect(isSafeRegexPattern("incident\\.opened")).toBe(true);
    expect(compileSafeRegex("outage", "i") instanceof RegExp).toBe(true);
  });

  it("rejects catastrophic patterns", () => {
    for (const pattern of CATASTROPHIC_PATTERNS) {
      expect(isSafeRegexPattern(pattern)).toBe(false);
      expect(compileSafeRegex(pattern)).toBeNull();
    }
  });

  it("rejects over-long and invalid patterns", () => {
    expect(isSafeRegexPattern("a".repeat(201))).toBe(false);
    expect(compileSafeRegex("[")).toBeNull();
    expect(isSafeRegexPattern("")).toBe(false);
  });
});
