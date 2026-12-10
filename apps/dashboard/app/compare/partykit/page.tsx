import { PARTYKIT_STATUS } from "@/lib/compare-vendor-prices";
import { buildPageMetadata } from "@/lib/site-metadata";
import { VendorComparePage } from "~/components/marketing/vendor-compare-page";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs PartyKit after the hosted shutdown",
  description:
    "PartyKit's hosted platform shut down in October 2026 (deploys stopped 16 Oct, platform off 23 Oct). The open-source server still deploys to your own Cloudflare account. Migration path to FluxyChat rooms.",
  path: "/compare/partykit",
});

export default function ComparePartykitPage() {
  return (
    <VendorComparePage
      content={{
        vendorName: "PartyKit",
        path: "/compare/partykit",
        intro:
          "PartyKit joined Cloudflare in 2024 to build stateful serverless computing on Durable Objects, then shut the hosted platform down in October 2026. The open-source stack (Server class, PartySocket, y-partykit) still deploys to your own Cloudflare account. This page is the honest fork in the road: redeploy the same code yourself, or migrate to a productized room kernel.",
        sourceUrl: PARTYKIT_STATUS.sourceUrl,
        sourceLabel: "partykit.io",
        asOf: PARTYKIT_STATUS.asOf,
        priceRows: [
          {
            plan: "Hosted platform",
            list: "Shut down. Deploys stopped 16 October 2026; the hosted platform shut down 23 October 2026.",
          },
          {
            plan: "Open source, self-deployed",
            list: "Free MIT-style stack on your own Cloudflare account. You pay Cloudflare Durable Object usage directly.",
          },
          {
            plan: "FluxyChat",
            list: "Free tier (200k persisted messages/mo) or MIT self-host on your account. Hosted is beta.",
          },
        ],
        notes: [...PARTYKIT_STATUS.facts],
        buying: [
          "PartyKit OSS: you own a Server class (onConnect/onMessage/onRequest) and run it yourself, with maximum control. You build auth, history, and reconnect.",
          "FluxyChat: the room is already built: tenant JWTs, D1 history with SDK replay, presence/cursors, Yjs provider, agents on the timeline, operator console, signed webhooks.",
          "Cloudflare Agents SDK is now the platform's own primitive for durable agents in a Durable Object. It does not replace either choice above; it raises the DIY baseline.",
        ],
        stayWith: [
          "You already self-deploy PartyKit on your Cloudflare account and it works. Keep it. Nothing about the shutdown forces you off your own deployment.",
          "Your server logic is deeply custom (game rules, trading engines) and a productized room would fight you.",
          "You only used PartyKit for a throwaway multiplayer demo and the free OSS path is enough.",
        ],
        migration: [
          "First: establish where your state lives. Hosted *.partykit.dev rooms are gone unless you exported; self-deployed storage is still in your Durable Objects.",
          "Map Party.name/room to FluxyChat roomId (tenant-scope it), PartySocket/usePartySocket to FluxyRealtimeProvider + useChat.",
          "Map Server.onMessage custom protocols to FluxyChat messages for user content and HTTP ingest for server/system events. y-partykit sync moves to FluxyYjsProvider on the same room.",
          "Full walkthrough with code: /guides/migrate-from-partykit.",
        ],
      }}
    />
  );
}
