/**
 * Portability guard: the shared client must not use browser-only globals
 * directly. Hermes lacks AbortSignal.timeout/any and localStorage, and the
 * WebSocket factory belongs to the platform adapter.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./client.ts", import.meta.url), "utf8");
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("client kernel portability", () => {
  for (const forbidden of [
    /AbortSignal\.timeout/,
    /AbortSignal\.any/,
    /\blocalStorage\b/,
    /createFluxyWebSocket/,
  ]) {
    it(`does not use ${forbidden.source}`, () => {
      expect(code).not.toMatch(forbidden);
    });
  }

  it("gates EventSource and File behind feature detection", () => {
    expect(code).toMatch(/typeof EventSource === "undefined"/);
    expect(code).toMatch(/typeof File === "undefined"/);
  });
});
