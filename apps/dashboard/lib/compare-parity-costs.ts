/**
 * Like-for-like monthly cost estimates for the /compare scenario table.
 *
 * Every competitor number derives from the public list prices captured in
 * compare-vendor-prices.ts (5 Dec 2026). The scenario assumptions are stated
 * here and on the page — change them here and the table follows.
 *
 * Scenario: one chat product, MAU = monthly active users who connect to chat.
 * - Each MAU sends/persists 200 messages per month.
 * - Pusher counts 1 publish + average 3 deliveries per message (fan-out ×4).
 * - Liveblocks counts 60 collaboration minutes per MAU per month (2+ people
 *   or agents in the room); solo sessions are free there.
 */

export const PARITY_SCENARIO = {
  messagesPerMauMonth: 200,
  pusherFanoutPerMessage: 4,
  liveblocksCollabMinutesPerMauMonth: 60,
  asOf: "5 Dec 2026",
} as const;

export interface ParityCostRow {
  vendor: string;
  monthlyUsd: number | null;
  basis: string;
}

const STREAM_START_ANNUAL_USD = 399;
const STREAM_INCLUDED_MAU = 10_000;
const STREAM_FREE_MAU = 1_000;
const STREAM_MAU_OVERAGE_USD = 0.09;

const ABLY_FREE_MAU = 500;
const ABLY_PRO_PER_1K_MAU_USD = 29;

const LIVEBLOCKS_FREE_MINUTES = 3_000;
const LIVEBLOCKS_PRO_USD = 30;
const LIVEBLOCKS_TEAM_FROM_USD = 600;
const LIVEBLOCKS_MINUTE_USD = 0.002;

const FLUXY_TIERS = [
  { maxMessages: 200_000, label: "Free", monthlyUsd: 0 },
  { maxMessages: 500_000, label: "Starter", monthlyUsd: 20 },
  { maxMessages: 5_000_000, label: "Pro", monthlyUsd: 50 },
  { maxMessages: 20_000_000, label: "Team", monthlyUsd: 99 },
  { maxMessages: 100_000_000, label: "Growth (from)", monthlyUsd: 199 },
] as const;

const PUSHER_TIERS = [
  { maxMessagesPerDay: 200_000, label: "Sandbox", monthlyUsd: 0 },
  { maxMessagesPerDay: 1_000_000, label: "Startup", monthlyUsd: 49 },
  { maxMessagesPerDay: 4_000_000, label: "Pro", monthlyUsd: 99 },
  { maxMessagesPerDay: 10_000_000, label: "Business", monthlyUsd: 299 },
  { maxMessagesPerDay: 20_000_000, label: "Premium", monthlyUsd: 499 },
  { maxMessagesPerDay: 40_000_000, label: "Growth", monthlyUsd: 699 },
  { maxMessagesPerDay: 60_000_000, label: "Plus", monthlyUsd: 899 },
  { maxMessagesPerDay: 90_000_000, label: "Growth Plus", monthlyUsd: 1_199 },
] as const;

export function fluxyPlanForMessages(
  persistedMessagesPerMonth: number,
): { label: string; monthlyUsd: number } | null {
  for (const tier of FLUXY_TIERS) {
    if (persistedMessagesPerMonth <= tier.maxMessages) {
      return { label: tier.label, monthlyUsd: tier.monthlyUsd };
    }
  }
  return null;
}

function streamCost(mau: number): ParityCostRow {
  if (mau <= STREAM_FREE_MAU) {
    return {
      vendor: "Stream Chat (Build free)",
      monthlyUsd: 0,
      basis: `Free tier: ${STREAM_FREE_MAU.toLocaleString("en-US")} MAU, 100 concurrent connections.`,
    };
  }
  const overageMau = Math.max(0, mau - STREAM_INCLUDED_MAU);
  const monthlyUsd = STREAM_START_ANNUAL_USD + overageMau * STREAM_MAU_OVERAGE_USD;
  return {
    vendor: "Stream Chat (Start, annual)",
    monthlyUsd,
    basis: `$${STREAM_START_ANNUAL_USD}/mo incl. ${STREAM_INCLUDED_MAU.toLocaleString("en-US")} MAU, then $${STREAM_MAU_OVERAGE_USD}/MAU. Video is a separate SKU.`,
  };
}

function ablyCost(mau: number): ParityCostRow {
  if (mau <= ABLY_FREE_MAU) {
    return {
      vendor: "Ably (Free)",
      monthlyUsd: 0,
      basis: `Free tier: ${ABLY_FREE_MAU} MAU, no credit card.`,
    };
  }
  const units = Math.ceil(mau / 1_000);
  return {
    vendor: "Ably (Pro, from)",
    monthlyUsd: units * ABLY_PRO_PER_1K_MAU_USD,
    basis: `$${ABLY_PRO_PER_1K_MAU_USD}/mo per 1,000 MAU (from price, annual). Every product included.`,
  };
}

function pusherCost(mau: number): ParityCostRow {
  const messagesPerMonth =
    mau * PARITY_SCENARIO.messagesPerMauMonth * PARITY_SCENARIO.pusherFanoutPerMessage;
  const messagesPerDay = Math.ceil(messagesPerMonth / 30);
  for (const tier of PUSHER_TIERS) {
    if (messagesPerDay <= tier.maxMessagesPerDay) {
      return {
        vendor: `Pusher Channels (${tier.label})`,
        monthlyUsd: tier.monthlyUsd,
        basis: `≈${messagesPerDay.toLocaleString("en-US")} counted messages/day (${PARITY_SCENARIO.messagesPerMauMonth}/MAU × fan-out ${PARITY_SCENARIO.pusherFanoutPerMessage}). Transport only.`,
      };
    }
  }
  return {
    vendor: "Pusher Channels (Enterprise)",
    monthlyUsd: null,
    basis: `≈${messagesPerDay.toLocaleString("en-US")} counted messages/day exceeds published tiers. Custom quote.`,
  };
}

function liveblocksCost(mau: number): ParityCostRow {
  const minutes = mau * PARITY_SCENARIO.liveblocksCollabMinutesPerMauMonth;
  if (minutes <= LIVEBLOCKS_FREE_MINUTES) {
    return {
      vendor: "Liveblocks (Free)",
      monthlyUsd: 0,
      basis: `Free tier: ${LIVEBLOCKS_FREE_MINUTES.toLocaleString("en-US")} collaboration minutes/mo, hard cap.`,
    };
  }
  const usageUsd = minutes * LIVEBLOCKS_MINUTE_USD;
  const proCost = LIVEBLOCKS_PRO_USD + Math.max(0, usageUsd - LIVEBLOCKS_PRO_USD);
  const teamCost = Math.max(LIVEBLOCKS_TEAM_FROM_USD, usageUsd);
  const useTeam = teamCost < proCost;
  return {
    vendor: useTeam ? "Liveblocks (Team, from)" : "Liveblocks (Pro + overage)",
    monthlyUsd: useTeam ? teamCost : proCost,
    basis: `≈${minutes.toLocaleString("en-US")} collaboration minutes/mo at $${LIVEBLOCKS_MINUTE_USD}/min. Built for shared documents, not tenant chat rooms.`,
  };
}

function fluxyCost(mau: number): ParityCostRow {
  const messages = mau * PARITY_SCENARIO.messagesPerMauMonth;
  const plan = fluxyPlanForMessages(messages);
  if (!plan) {
    return {
      vendor: "FluxyChat (custom)",
      monthlyUsd: null,
      basis: `≈${messages.toLocaleString("en-US")} persisted messages/mo exceeds self-serve tiers. Talk to us.`,
    };
  }
  return {
    vendor: `FluxyChat (${plan.label})`,
    monthlyUsd: plan.monthlyUsd,
    basis: `≈${messages.toLocaleString("en-US")} persisted messages/mo. Cursors are not billed as messages.`,
  };
}

/** Monthly list-price estimates for one scenario, cheapest first (nulls last). */
export function parityCostsForMau(mau: number): ParityCostRow[] {
  const rows = [fluxyCost(mau), streamCost(mau), ablyCost(mau), pusherCost(mau), liveblocksCost(mau)];
  return rows.sort((a, b) => {
    if (a.monthlyUsd === null) return 1;
    if (b.monthlyUsd === null) return -1;
    return a.monthlyUsd - b.monthlyUsd;
  });
}

export const PARITY_SCENARIOS = [1_000, 10_000, 50_000] as const;
