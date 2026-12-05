import { describe, expect, it } from "vitest";
import { VERTICAL_LANDINGS, verticalLandingBySlug } from "./vertical-landing";

describe("vertical-landing", () => {
  it("has incident, support, pr-review, and operations", () => {
    expect(VERTICAL_LANDINGS.map((p) => p.slug)).toEqual([
      "incident",
      "support",
      "pr-review",
      "operations",
    ]);
    expect(verticalLandingBySlug("support")?.scaffold).toContain("shared-ai-room");
  });
});
