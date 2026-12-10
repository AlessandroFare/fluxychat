import { STREAM_CHAT_PRICES } from "@/lib/compare-vendor-prices";
import { buildPageMetadata } from "@/lib/site-metadata";
import { VendorComparePage } from "~/components/marketing/vendor-compare-page";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs Stream Chat pricing",
  description:
    "Stream Chat list prices (5 Dec 2026): free 1K MAU, Start $399/mo at 10K MAU, $0.09/MAU overage, video sold separately. FluxyChat rooms start at $20 self-serve.",
  path: "/compare/stream",
});

export default function CompareStreamPage() {
  return (
    <VendorComparePage
      content={{
        vendorName: "Stream Chat",
        path: "/compare/stream",
        intro:
          "Stream sells a complete consumer chat SaaS: UI kits, moderation, feeds, and video as separate SKUs, priced per monthly active user. FluxyChat sells the room kernel on Cloudflare, with chat, presence, Yjs, and agents on one Durable Object, at a tenth of the entry price, hosted beta or MIT self-host on your account.",
        sourceUrl: STREAM_CHAT_PRICES.sourceUrl,
        sourceLabel: "getstream.io/chat/pricing",
        asOf: STREAM_CHAT_PRICES.asOf,
        priceRows: STREAM_CHAT_PRICES.rows,
        notes: STREAM_CHAT_PRICES.notes,
        buying: [
          "Stream: production-ready UI kits (React, React Native, Flutter, iOS, Android, Unity), moderation dashboard with AI filters, offline support, and proof at eBay/Bumble scale.",
          "FluxyChat: tenant rooms with D1 history, operator console, signed webhooks, and invokeAgent streaming beside humans. No mobile UI kit, no feeds network, no SFU. Media stays on LiveKit by design.",
          "Agent distribution: Stream ships a SKILL.md and CLI for coding agents. FluxyChat ships a public skill and MCP endpoint for the same workflow (see /guides/mcp-for-coding-agents).",
        ],
        stayWith: [
          "You need consumer-scale chat (100K+ MAU) with their 99.999% SLA, moderation suite, and customer references today.",
          "HIPAA on a published tier (Elevate+) is a hard requirement this quarter.",
          "Your team wants finished mobile/web UI kits instead of building the composer.",
        ],
        migration: [
          "Map Stream channels to roomIds; keep your user model and mint FluxyChat member JWTs server-side.",
          "Rebuild the message list on useChat (history replay from D1, optimistic sends in the SDK).",
          "Move any bot/agent from webhooks-only into the room timeline with invokeAgent, so tool calls replay with the conversation.",
          "Budget check first: export your MAU and message counts, then run the parity table on /compare before you commit.",
        ],
      }}
    />
  );
}
