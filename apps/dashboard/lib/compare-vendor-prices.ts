/**
 * Public list prices for compare pages. Re-check the vendor URLs before a sales call.
 * Captured 30 Sep 2026. Do not invent agent SKUs that are not on these pages.
 */

export const COMPARE_PRICE_AS_OF = "30 Sep 2026";

export const SENDBIRD_CHAT_PRICES = {
  sourceUrl: "https://sendbird.com/pricing/chat",
  asOf: COMPARE_PRICE_AS_OF,
  rows: [
    {
      plan: "Free trial / Developer-style",
      list: "Free. Soft cap around 100 MAU / 10 peak connections on their marketing copy.",
    },
    {
      plan: "Starter 5K MAU",
      list: "$349/month billed annually, or $399/month billed monthly. Overages may apply.",
    },
    {
      plan: "Pro 5K MAU",
      list: "$499/month billed annually, or $599/month billed monthly. Overages may apply.",
    },
    {
      plan: "Enterprise",
      list: "Custom. They market this as millions of MAU.",
    },
  ],
  mauNote:
    "A MAU is a user who connected with the Client SDK in the last 30 days (Sendbird FAQ on that pricing page).",
  agentNote:
    "Chat pricing does not list an Agent / Delight SKU. We do not invent one.",
} as const;

export const COMETCHAT_PRICES = {
  chatSourceUrl: "https://www.cometchat.com/pricing.md",
  chatVerifiedOnPage: "2026-05-20",
  asOf: COMPARE_PRICE_AS_OF,
  chatYearlyRows: [
    { mau: "1k", basic: "$239", advanced: "$359", enterprise: "Starts from 10k MAU" },
    { mau: "10k", basic: "$299", advanced: "$399", enterprise: "$999" },
    { mau: "25k", basic: "$699", advanced: "$949", enterprise: "Get in touch" },
  ],
  chatNote:
    "Yearly billing, shown as monthly equivalent, billed annually. From their LLM pricing.md dump of the Storyblok payload.",
  agentRows: [
    {
      plan: "Web-only",
      list: "$0/month plus pay-as-you-go credit bundles. 1,000 starter credits. Bundles from $25.",
    },
    {
      plan: "Core",
      list: "$123.75/month, or $99/month billed annually. 2,500 credits/month.",
    },
    {
      plan: "Plus",
      list: "$1,248.75/month, or $999/month billed annually. 25,000 credits/month.",
    },
  ],
  extraCredits: "$25 per 2,500 extra credits on Core/Plus (same pricing.md).",
} as const;

/**
 * Fresh captures from the public pricing pages, read 5 Dec 2026.
 * Keep the numbers exactly as published; scenario math lives in
 * compare-parity-costs.ts and must state its assumptions.
 */
export const COMPARE_PRICES_AS_OF = "5 Dec 2026";

export const ABLY_PRICES = {
  sourceUrl: "https://ably.com/pricing",
  asOf: COMPARE_PRICES_AS_OF,
  rows: [
    { plan: "Free", list: "$0. 500 MAU included, no credit card." },
    {
      plan: "Pro (from)",
      list: "$29/month per 1,000 MAU, billed annually. 99.999% uptime SLO.",
    },
    {
      plan: "Business (from)",
      list: "$349/month per 1,000 MAU, billed annually. SOC 2 report, HIPAA BAA, regional constraints (EU/US/AUS).",
    },
    {
      plan: "Enterprise",
      list: "Custom, annual billing only. SAML/SCIM/Okta SSO, CNAME, dedicated cluster.",
    },
  ],
  notes: [
    "Billed by monthly active users across every product (Pub/Sub, Chat, AI Transport, LiveObjects, Spaces, LiveSync): one price, no feature gates by tier.",
    "AI Transport is priced per unique user who talks to your agents; agents, tokens, and streamed responses don't count. On legacy resource pricing, every AI Transport message counts per publish + per subscriber + history store — one conversation with one client can count 4×.",
    "AI Transport is their durable agent-session layer: resumable streaming, crash recovery, human handover, tool-call visibility. It is sold on the same MAU price.",
  ],
} as const;

export const PUSHER_PRICES = {
  sourceUrl: "https://pusher.com/channels/pricing",
  asOf: COMPARE_PRICES_AS_OF,
  rows: [
    { plan: "Sandbox", list: "Free. 200k messages/day, 100 concurrent connections." },
    { plan: "Startup", list: "$49/month. 1M messages/day, 500 concurrent connections." },
    { plan: "Pro", list: "$99/month. 4M messages/day, 2,000 concurrent connections." },
    { plan: "Business", list: "$299/month. 10M messages/day, 5,000 concurrent connections. Premium support." },
    { plan: "Premium", list: "$499/month. 20M messages/day, 10,000 concurrent connections." },
    { plan: "Growth / Plus / Growth Plus", list: "$699 / $899 / $1,199 per month. 40M–90M messages/day, 15k–30k concurrent connections. Contact sales." },
  ],
  notes: [
    "Pusher counts a message per publish AND per delivery: one publish to 50 subscribers is 51 messages (their pricing FAQ).",
    "Channels is transport. Chat history, presence, threads, and agents are yours to build on top.",
  ],
} as const;

export const STREAM_CHAT_PRICES = {
  sourceUrl: "https://getstream.io/chat/pricing/",
  asOf: COMPARE_PRICES_AS_OF,
  rows: [
    { plan: "Build (Free)", list: "$0. 1,000 MAU, 100 concurrent connections, no credit card." },
    {
      plan: "Start",
      list: "$399/month billed annually ($499 monthly). 10,000 MAU, 500 concurrent connections. Advanced moderation, offline support, data export.",
    },
    {
      plan: "Elevate",
      list: "$599/month billed annually ($675 monthly). 10,000 MAU, 500 concurrent connections. Multi-tenancy/teams, advanced search, HIPAA.",
    },
    {
      plan: "Enterprise",
      list: "Custom. 99.999% uptime SLA, dedicated servers, SAML/SSO, shared Slack channel, migration guarantee.",
    },
  ],
  notes: [
    "Overages: $0.09 per additional MAU, $0.99 per additional concurrent connection, $5 per 1M stored messages.",
    "Video & audio is a separate product and price. FluxyChat is not an SFU; voice media is LiveKit by design.",
  ],
} as const;

export const LIVEBLOCKS_PRICES = {
  sourceUrl: "https://liveblocks.io/pricing",
  asOf: COMPARE_PRICES_AS_OF,
  rows: [
    {
      plan: "Free",
      list: "$0 with hard caps: 3,000 collaboration minutes, 200 comments, 3M storage updates, 512 MB files per month. Branding required.",
    },
    {
      plan: "Pro",
      list: "$30/month including $30 of usage credits. Metered overages at list rates, no markup. Branding removed.",
    },
    {
      plan: "Team (from)",
      list: "$600/month including $600 of credits ($500/mo billed annually). SAML SSO, SOC 2 report on annual billing, HIPAA BAA add-on $350/month billed yearly.",
    },
    {
      plan: "Enterprise",
      list: "Custom. Multi-region, SCIM, Management API, volume discounts. Self-hosting only as a paid add-on.",
    },
  ],
  notes: [
    "Meters: collaboration minutes $0.002 (2+ people/agents in a room; solo sessions $0), comments $0.01 each, storage updates $1 per 1M, file/Realtime storage $0.15/GB.",
    "Built for concurrent edits on shared data (docs, boards, canvases) plus comments/notifications — not tenant-scoped chat rooms with an agent timeline.",
  ],
} as const;

export const PARTYKIT_STATUS = {
  sourceUrl: "https://partykit.io/",
  asOf: COMPARE_PRICES_AS_OF,
  facts: [
    "PartyKit joined Cloudflare in April 2024 to build stateful serverless computing.",
    "The hosted PartyKit platform shut down in October 2026: deploys stopped 16 October 2026 and the platform shut down 23 October 2026 (banner on partykit.io).",
    "The open-source stack remains: deploy the same Server code to your own Cloudflare account and pay Cloudflare usage (party.io / partykit packages).",
  ],
  notes: [
    "If you run a self-deployed PartyKit server on your own Cloudflare account, nothing changes — keep it or migrate on your schedule.",
    "If you were on hosted *.partykit.dev, your rooms are gone unless you redeployed. FluxyChat migration path: /guides/migrate-from-partykit.",
  ],
} as const;
