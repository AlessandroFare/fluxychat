import { ABLY_PRICES } from "@/lib/compare-vendor-prices";
import { buildPageMetadata } from "@/lib/site-metadata";
import { VendorComparePage } from "~/components/marketing/vendor-compare-page";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs Ably pricing",
  description:
    "Ably list prices (5 Dec 2026): billed per MAU from $29/1K on Pro, every product included: Pub/Sub, Chat, AI Transport, LiveObjects, Spaces, LiveSync. When a room kernel beats a realtime network.",
  path: "/compare/ably",
});

export default function CompareAblyPage() {
  return (
    <VendorComparePage
      content={{
        vendorName: "Ably",
        path: "/compare/ably",
        intro:
          "Ably sells a dependable realtime network by MAU: pub/sub, chat APIs, AI Transport durable agent sessions, LiveObjects state, Spaces presence, and LiveSync database sync, for one price covering every product. FluxyChat sells one thing underneath all of that for tenant chat: the room. One Durable Object per room on your Cloudflare account (MIT) or hosted beta, history in D1, agents on the same timeline.",
        sourceUrl: ABLY_PRICES.sourceUrl,
        sourceLabel: "ably.com/pricing",
        asOf: ABLY_PRICES.asOf,
        priceRows: ABLY_PRICES.rows,
        notes: ABLY_PRICES.notes,
        buying: [
          "Ably: 12 regions, 750+ edge locations, 99.999% uptime SLA with rebate, 6.5ms in-region latency, and a seven-year no-global-outage record they put on the homepage.",
          "AI Transport specifically solves durable agent sessions: resumable token streams, mid-stream steering, human handover pauses, crash recovery. If that is your whole problem, it is a good buy.",
          "FluxyChat: the agent session lives inside the tenant room instead of a transport layer next to it, on the same timeline as humans, tool calls replay from D1, and the operator console is part of the product, not a separate observability stack. Streamed partials persist to D1 during a run (agent_runs.partial_content) with per-iteration checkpoints, and a run interrupted by disconnect or hibernation resumes automatically on the next invoke in the room from its durable partial. The previous run is marked `resumed`, so the audit trail shows the lineage.",
        ],
        stayWith: [
          "You need generic pub/sub, LiveObjects state sync, or database-to-frontend sync (LiveSync) at scale. FluxyChat is not those products.",
          "Procurement requires their published SLA, SOC 2 report, and HIPAA BAA today.",
          "Your realtime surface is mostly agent token streaming with no tenant room model.",
        ],
        migration: [
          "Keep Ably if pub/sub is the product. Move only the tenant-chat slice: channels become roomIds, Ably Chat messages become FluxyChat messages with D1 replay.",
          "Agent runs: replace a separate AI Transport session with invokeAgent in the room when the conversation must survive as a shared, auditable timeline.",
          "Self-host option: the same Worker shape runs on your Cloudflare account, so the data-plane question (who owns history) has a different answer than any hosted network.",
        ],
      }}
    />
  );
}
