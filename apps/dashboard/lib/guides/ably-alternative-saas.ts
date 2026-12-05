import type { GuideContent } from "@/lib/guides/types";

export const ABLY_ALTERNATIVE_SAAS_GUIDE: GuideContent = {
  title: "Ably alternative for tenant in-app chat",
  subtitle:
    "Ably is a superb realtime network billed per MAU — Pro from $29 per 1,000 MAU, every product included, AI Transport durable agent sessions included. If what you need is narrower — tenant rooms with history, an operator console, and a price that does not scale with connected users — the room layer is the better buy.",
  sections: [
    {
      title: "What Ably is (and is not) selling you",
      bullets: [
        "A network: delivery, ordering, failover across 12 regions and 750+ edge locations, 99.999% SLA at paid tiers.",
        "Products on top: Pub/Sub, Chat APIs, AI Transport (durable agent sessions), LiveObjects state, Spaces presence, LiveSync Postgres-to-frontend sync.",
        "One MAU price for all of it. No per-feature gates — and no self-host, no tenant-room kernel, no operator console for your rooms.",
      ],
    },
    {
      title: "The room-shaped gap",
      paragraphs: [
        "Tenant chat inside SaaS is not a stream of anonymous channel events. It is membership, history that survives reconnects and audits, moderation hooks, webhooks, and an agent whose tool calls belong in the same replayable timeline as the humans. FluxyChat is that unit: one Durable Object per room, history in D1, MIT self-host on your Cloudflare account or hosted beta.",
      ],
      bullets: [
        "AI sessions: Ably AI Transport persists the session in Ably's infrastructure. FluxyChat invokeAgent persists in the room timeline in D1 — the transcript is the product surface, not a transport side-effect.",
        "Data ownership: procurement can fork the MIT Worker onto their own CF account. No hosted network offers that answer.",
        "Price shape: persisted messages (Starter $20 / Pro $50) instead of MAU meters that grow with your customers' success.",
      ],
    },
    {
      title: "Migration sketch",
      bullets: [
        "Keep Ably for generic pub/sub if you use it there. Move only tenant chat: channel → roomId, Chat API messages → FluxyChat messages with D1 replay.",
        "Agent streaming that must be resumable and multi-device: either stay on AI Transport, or run invokeAgent in-room where the whole conversation is the durable session.",
        "Presence-heavy surfaces: Spaces-style presence maps to room presence (usePresence/sendCursor) inside the same socket.",
      ],
    },
    {
      title: "When to stay on Ably",
      paragraphs: [
        "You need the network properties (99.999% SLA with rebate, regional constraints, HIPAA BAA, TCPS/PrivateLink-class enterprise controls) or products like LiveObjects/LiveSync today. Those are real, published, and expensive for a reason. FluxyChat wins the narrower job: tenant rooms in SaaS, on Cloudflare, at infra prices.",
      ],
    },
  ],
  seoTopics: [
    "ably alternative",
    "ably chat alternative",
    "ably ai transport alternative",
    "realtime room layer saas",
  ],
};
