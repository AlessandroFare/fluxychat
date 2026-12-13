import type { GuideContent } from "@/lib/guides/types";

export const CHAT_PRICING_GUIDE: GuideContent = {
  title: "In-app chat pricing: per-MAU vs per-message",
  subtitle:
    "Stream charges $399/mo at 10K MAU. Ably charges per MAU from $29/1K. Pusher charges per delivery. FluxyChat charges per persisted message from $20. The meter you pick decides your bill more than the sticker price — here is the same chat priced four ways (list prices read 5 Dec 2026).",
  sections: [
    {
      title: "The four meters",
      bullets: [
        "Per MAU (Stream, Ably): every user who connects in a month counts, even if they never send. Predictable for budgeting; punishes apps where chat is a free feature for everyone.",
        "Per delivery (Pusher): a publish counts once, plus once per receiving client. One message to a 50-person room is 51 billable messages. Bills scale with fan-out, not with content.",
        "Per collaboration minute + comments (Liveblocks credits): 2+ people in a room burns $0.002/user-minute; solo sessions are free. Built for shared documents, priced like compute.",
        "Per persisted message (FluxyChat): you pay for messages that exist in history. Cursors, presence, typing, and agent streaming deltas are not messages. Starter $20/mo at 500k persisted messages.",
      ],
    },
    {
      title: "Same chat, four bills (stated assumptions)",
      paragraphs: [
        "Scenario: 200 messages sent per MAU per month; Pusher counted at fan-out ×4 (1 publish + 3 average deliveries); Liveblocks at 60 collaboration minutes per MAU per month. Full model with 1K/10K/50K rows: /compare#parity-costs.",
      ],
      bullets: [
        "10K MAU: FluxyChat Pro $50 · Pusher Startup $49 (at this fan-out) · Ably Pro $29/mo billed annually at 1K MAU (10K MAU sits behind its calculator; $290 would be a linear $29/1K illustration, not a fetched quote) · Stream Start $399 billed annually · Liveblocks ≈$1,200 in minutes.",
        "50K MAU: FluxyChat Team $99 · Pusher Pro $99 · Ably Pro calculator-priced (linear illustration $1,450, not a fetched quote) · Stream Start ≈$3,999 with overages · Liveblocks ≈$6,000 in minutes.",
        "Change the assumptions and the winner changes: at very high fan-out Pusher climbs tiers fast; at very low message volume per MAU, per-MAU pricing can win. Run your real numbers, not a blog's.",
      ],
    },
    {
      title: "Why per-message fits rooms",
      paragraphs: [
        "A tenant room's cost on Cloudflare is dominated by message volume and storage, not by how many users merely connected this month. Pricing on persisted messages aligns the bill with the infrastructure bill — and with self-host, there is no markup at all: you pay Cloudflare directly.",
      ],
      bullets: [
        "Free tier is sized to prototype honestly: 200k persisted messages/mo, no card.",
        "Agent invokes are metered separately (5k/mo free) because tokens are the expensive part — not seats.",
        "Unlimited room ids on every plan: growth in customers should not tax your room count.",
      ],
    },
    {
      title: "When another meter is right",
      paragraphs: [
        "Consumer-scale chat with published SLA and moderation suites (Stream), generic pub/sub at telco fan-out (Pusher/Ably), or multiplayer document editing (Liveblocks) are legitimate buys at their prices. The mistake is paying per-MAU prices for a per-room product. Price the room you actually run, then choose.",
      ],
    },
  ],
  seoTopics: [
    "in-app chat pricing per mau",
    "stream chat pricing alternative",
    "pusher pricing per message fan-out",
    "realtime chat cost calculator",
  ],
};
