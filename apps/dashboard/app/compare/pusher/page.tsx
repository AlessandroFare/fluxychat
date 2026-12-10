import { PUSHER_PRICES } from "@/lib/compare-vendor-prices";
import { buildPageMetadata } from "@/lib/site-metadata";
import { VendorComparePage } from "~/components/marketing/vendor-compare-page";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs Pusher Channels pricing",
  description:
    "Pusher Channels list prices (5 Dec 2026): $49 Startup to $1,199 Growth Plus, messages counted per publish plus per delivery. FluxyChat rooms bill persisted messages instead.",
  path: "/compare/pusher",
});

export default function ComparePusherPage() {
  return (
    <VendorComparePage
      content={{
        vendorName: "Pusher Channels",
        path: "/compare/pusher",
        intro:
          "Pusher sells bidirectional transport: trigger events to channels, subscribe on the client. FluxyChat sells the room on top of that transport, with tenant membership, D1 history with replay, presence, and agents streaming on the same WebSocket. Hosted FluxyChat is still beta; self-host is MIT on your account.",
        sourceUrl: PUSHER_PRICES.sourceUrl,
        sourceLabel: "pusher.com/channels/pricing",
        asOf: PUSHER_PRICES.asOf,
        priceRows: PUSHER_PRICES.rows,
        notes: PUSHER_PRICES.notes,
        buying: [
          "Pusher: a mature pub/sub network, presence channels, and Beams push notifications as a separate product. Fourteen years of “it just delivers.”",
          "FluxyChat: one Durable Object per tenant room: chat, presence/cursors, Yjs, invokeAgent tool calls on one timeline, history replayed from D1 after reconnect.",
          "The billing unit changes the math: Pusher charges per delivery (fan-out), FluxyChat charges per persisted message. Cursors are not billed as messages.",
        ],
        stayWith: [
          "You need generic pub/sub or telco-scale fan-out, not tenant chat rooms.",
          "Your traffic is millions of daily deliveries where their published tiers are cheaper than your own socket fleet.",
          "You need Pusher's dashboard and support contract tomorrow, with no migration window.",
        ],
        migration: [
          "Map channel names to roomIds (tenant-scope them: one room per customer object).",
          "Replace trigger() calls with the FluxyChat HTTP/SDK publish path; replace subscribe/bind with useChat in @fluxy-chat/react.",
          "Mint member JWTs on your server for private rooms; public rooms can start from a publishable pk_ key.",
          "History you used to build yourself comes from D1 replay in the SDK. Use loadMore instead of building a second messages table.",
        ],
      }}
    />
  );
}
