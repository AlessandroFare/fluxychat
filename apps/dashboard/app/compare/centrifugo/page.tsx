import { buildPageMetadata } from "@/lib/site-metadata";
import { VendorComparePage } from "~/components/marketing/vendor-compare-page";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs Centrifugo",
  description:
    "Centrifugo is a superb self-hosted realtime transport (OSS + PRO). FluxyChat is the tenant room on top of Cloudflare Durable Objects: JWTs, D1 history, console, agents. When each wins.",
  path: "/compare/centrifugo",
});

export default function CompareCentrifugoPage() {
  return (
    <VendorComparePage
      content={{
        vendorName: "Centrifugo",
        path: "/compare/centrifugo",
        intro:
          "Centrifugo is the self-hosted realtime server developers reach for first: one Docker command, Go performance, every transport (WebSocket, SSE, WebTransport, gRPC), battle-tested at VK/Badoo/Grafana scale. FluxyChat is not another transport server — it is the tenant room product on Cloudflare Durable Objects: membership JWTs, D1 history with replay, operator console, and agents streaming inside the room. Choose the layer you actually want to own.",
        sourceUrl: "https://centrifugal.dev/",
        sourceLabel: "centrifugal.dev",
        asOf: "5 Dec 2026",
        priceRows: [
          {
            plan: "Centrifugo OSS",
            list: "Free and open source, self-hosted anywhere (Docker/Kubernetes/your VPS). You operate the fleet.",
          },
          {
            plan: "Centrifugo PRO",
            list: "Commercial enterprise tier: ClickHouse analytics, realtime tracing, performance optimizations, push API, SSO for the admin UI. Custom pricing via Centrifugal Labs.",
          },
          {
            plan: "FluxyChat",
            list: "Free tier (200k persisted messages/mo), Starter $20, Pro $50, Team $99 — or MIT self-host on your Cloudflare account where you pay Cloudflare directly.",
          },
        ],
        notes: [
          "Both are self-hostable; the difference is what you get on day one. Centrifugo gives you channels, presence, history primitives, and state sync. FluxyChat gives you finished tenant rooms: who may join, what persists, how agents answer, and the console to operate them.",
          "AI streaming: Centrifugo markets resumable token streams and multi-viewer sessions at the transport layer with no per-token billing. FluxyChat persists partials to D1 during a run and auto-resumes the interrupted generation on the next invoke in the room — the timeline, not just the stream, survives.",
        ],
        buying: [
          "Centrifugo: maximum transport control on your own infrastructure, million-connection benchmarks, delta state sync, and a decade of production hardening — if you want to own a realtime fleet, this is the respectable choice. The self-hosted set around it (Soketi speaking the Pusher protocol, Mercure, Tako Channels) makes the same bet: you run the transport, you own the bill.",
          "FluxyChat: no fleet to run. One Durable Object per tenant room on Cloudflare (hibernation keeps idle rooms at ~zero), history in D1, signed webhooks, and invokeAgent beside humans on one socket.",
          "Monetization shape mirrors each other honestly: Centrifugo PRO sells enterprise observability/SSO around the OSS core; FluxyChat sells hosted rooms and usage. Self-host either way and you pay infrastructure, not messages.",
        ],
        stayWith: [
          "You need one messaging server across many stacks/transports, or extreme connection counts on hardware you control.",
          "Your realtime plane is generic pub/sub + state sync for dashboards/games/feeds, not tenant chat rooms.",
          "You already run Centrifugo in production. It is good software; a room kernel does not fix a transport you are happy with.",
        ],
        migration: [
          "Keep Centrifugo as transport if fan-out at scale is the job; add FluxyChat rooms only where tenant chat + agents are the product (rooms can sit beside the transport, not replace it).",
          "Map channels → roomIds (tenant-scoped), presence/history primitives → SDK presence and D1 replay via useChat.",
          "Move auth to server-minted member JWTs; move bot/system publishers to HTTP ingest or MCP send_message so credentials never reach clients.",
        ],
      }}
    />
  );
}
