import { describe, expect, it } from "vitest";
import { buildHitlDecisionsExportPath } from "./hitl-approval-client";

describe("buildHitlDecisionsExportPath", () => {
  it("includes only the filters that are set", () => {
    expect(buildHitlDecisionsExportPath({})).toBe("/admin/audit-export/hitl-decisions");
    expect(buildHitlDecisionsExportPath({ format: "csv", status: "rejected" })).toBe(
      "/admin/audit-export/hitl-decisions?format=csv&status=rejected",
    );
    expect(
      buildHitlDecisionsExportPath({
        format: "json",
        status: " approved ",
        startTime: "2026-12-01T00:00:00.000Z",
        endTime: "2026-12-31T23:59:59.999Z",
        limit: 1000,
      }),
    ).toBe(
      "/admin/audit-export/hitl-decisions?format=json&status=approved&startTime=2026-12-01T00%3A00%3A00.000Z&endTime=2026-12-31T23%3A59%3A59.999Z&limit=1000",
    );
  });

  it("omits blank status and dates", () => {
    expect(buildHitlDecisionsExportPath({ status: "  ", startTime: "", endTime: "" })).toBe(
      "/admin/audit-export/hitl-decisions",
    );
  });
});
