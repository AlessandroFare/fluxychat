import { describe, expect, it } from "vitest";
import {
  fluxyPlanForMessages,
  PARITY_SCENARIOS,
  parityCostsForMau,
} from "./compare-parity-costs";

function byVendor(mau: number, prefix: string) {
  const row = parityCostsForMau(mau).find((r) => r.vendor.startsWith(prefix));
  if (!row) throw new Error(`no row for ${prefix} at ${mau} MAU`);
  return row;
}

describe("compare parity costs (list prices captured 5 Dec 2026)", () => {
  it("maps FluxyChat persisted messages to self-serve tiers at the boundaries", () => {
    expect(fluxyPlanForMessages(200_000)).toEqual({ label: "Free", monthlyUsd: 0 });
    expect(fluxyPlanForMessages(200_001)).toEqual({ label: "Starter", monthlyUsd: 20 });
    expect(fluxyPlanForMessages(5_000_000)).toEqual({ label: "Pro", monthlyUsd: 50 });
    expect(fluxyPlanForMessages(100_000_001)).toBeNull();
  });

  it("prices the 10K MAU scenario from published list prices", () => {
    expect(byVendor(10_000, "FluxyChat").monthlyUsd).toBe(50); // 2M persisted msgs → Pro
    expect(byVendor(10_000, "Stream").monthlyUsd).toBe(399); // Start annual, 10K included
    expect(byVendor(10_000, "Ably").monthlyUsd).toBe(290); // 10 × $29/1K MAU
    expect(byVendor(10_000, "Pusher").monthlyUsd).toBe(49); // ≈267k counted msgs/day → Startup
    expect(byVendor(10_000, "Liveblocks").monthlyUsd).toBe(1_200); // 600k collab-min × $0.002
  });

  it("prices the 50K MAU scenario with overages", () => {
    expect(byVendor(50_000, "FluxyChat").monthlyUsd).toBe(99); // 10M msgs → Team
    expect(byVendor(50_000, "Stream").monthlyUsd).toBe(3_999); // 399 + 40k × $0.09
    expect(byVendor(50_000, "Ably").monthlyUsd).toBe(1_450); // 50 × $29
    expect(byVendor(50_000, "Pusher").monthlyUsd).toBe(99); // ≈1.33M/day → Pro
    expect(byVendor(50_000, "Liveblocks").monthlyUsd).toBe(6_000); // 3M min × $0.002
  });

  it("keeps free tiers free at 1K MAU and sorts cheapest first", () => {
    expect(byVendor(1_000, "FluxyChat").monthlyUsd).toBe(0);
    expect(byVendor(1_000, "Stream").monthlyUsd).toBe(0);
    const rows = parityCostsForMau(10_000);
    const costs = rows.map((r) => r.monthlyUsd ?? Number.POSITIVE_INFINITY);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    for (const mau of PARITY_SCENARIOS) {
      expect(parityCostsForMau(mau)).toHaveLength(5);
    }
  });
});
