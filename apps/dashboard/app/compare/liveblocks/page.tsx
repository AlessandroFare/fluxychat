import { LIVEBLOCKS_PRICES } from "@/lib/compare-vendor-prices";
import { buildPageMetadata } from "@/lib/site-metadata";
import { VendorComparePage } from "~/components/marketing/vendor-compare-page";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs Liveblocks pricing",
  description:
    "Liveblocks list prices (5 Dec 2026): credits-based, collaboration minutes at $0.002, Team from $600/mo. Built for concurrent document editing; FluxyChat is tenant chat rooms with agents on Cloudflare.",
  path: "/compare/liveblocks",
});

export default function CompareLiveblocksPage() {
  return (
    <VendorComparePage
      content={{
        vendorName: "Liveblocks",
        path: "/compare/liveblocks",
        intro:
          "Liveblocks sells realtime infrastructure for concurrent edits on shared data: sync, comments, and notifications, billed in credits (collaboration minutes, comments, storage updates). FluxyChat sells tenant rooms for in-app chat: humans and agents on one Durable Object, history in D1. A room is the unit, not a document. Hosted FluxyChat is beta; self-host is MIT.",
        sourceUrl: LIVEBLOCKS_PRICES.sourceUrl,
        sourceLabel: "liveblocks.io/pricing",
        asOf: LIVEBLOCKS_PRICES.asOf,
        priceRows: LIVEBLOCKS_PRICES.rows,
        notes: LIVEBLOCKS_PRICES.notes,
        buying: [
          "Liveblocks: polished multiplayer document editing (cursors, presence, comments inbox, notifications), Yjs binding, and an agent-ready surface, with official skills, an MCP server, and Markdown docs.",
          "FluxyChat: chat history that persists queryably in your D1, room-scoped webhooks, middleware on the edge, and invokeAgent streaming beside humans. Yjs binds to the same room (FluxyYjsProvider) when a whiteboard or editor rides along.",
          "Honest boundary: Liveblocks comment threads are document comments. FluxyChat chat threads nest under messages (parentId). Do not buy either for the other's job.",
        ],
        stayWith: [
          "Multiplayer document/canvas editing is the product (Figma-like cursors, live comments on artifacts).",
          "You need their comments inbox, notifications inbox, and version history UX out of the box.",
          "SOC 2 report / HIPAA BAA on a published tier is a procurement gate today.",
        ],
        migration: [
          "Split the surface: state that must sync an artifact stays Liveblocks (or Yjs on FluxyChat); tenant conversation moves to a FluxyChat room keyed by the same object id.",
          "Comments on a document can be mirrored into the room as messages with metadata linking back to the artifact, so people and agents discuss the work on one timeline.",
          "Run the parity table on /compare with your real collaboration minutes before deciding: at team scale the credit meter, not the base price, sets the bill.",
        ],
      }}
    />
  );
}
