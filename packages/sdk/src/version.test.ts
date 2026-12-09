import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FLUXY_SDK_VERSION } from "./version";

describe("FLUXY_SDK_VERSION", () => {
  it("matches the version in package.json", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(FLUXY_SDK_VERSION).toBe(pkg.version);
  });
});
