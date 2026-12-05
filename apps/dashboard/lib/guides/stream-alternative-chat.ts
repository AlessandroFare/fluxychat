import type { GuideContent } from "@/lib/guides/types";

export const STREAM_ALTERNATIVE_CHAT_GUIDE: GuideContent = {
  title: "Stream Chat alternative without the MAU bill",
  subtitle:
    "Stream Start is $399/month at 10K MAU (annual), then $0.09 per extra MAU — before video, which is a separate SKU. If your chat is a feature inside a SaaS product rather than a consumer network, a room kernel on Cloudflare costs an order of magnitude less.",
  sections: [
    {
      title: "Where the Stream bill comes from",
      bullets: [
        "MAU meter: every user who connects in a month counts, whether they send one message or a thousand.",
        "Concurrent-connection overages at $0.99 each beyond plan allowance.",
        "Video, feeds, and advanced moderation are separate products and prices.",
      ],
      paragraphs: [
        "None of that is unfair for a consumer social app at Bumble scale. It is a poor fit when chat is table stakes inside per-seat SaaS: your MAU grows with your customer, and the chat bill grows with it.",
      ],
    },
    {
      title: "The FluxyChat shape",
      bullets: [
        "One Durable Object per tenant room: chat, presence, Yjs, and invokeAgent on one timeline.",
        "Bill on persisted messages (Free 200k/mo, Starter $20 at 500k, Pro $50 at 5M), not on users who merely connected.",
        "Hosted beta, or MIT self-host on your Cloudflare account with the same SDK.",
      ],
    },
    {
      title: "Migration sketch",
      bullets: [
        "Channels → roomIds, tenant-scoped the same way your Stream teams were.",
        "Stream user tokens → FluxyChat member JWTs minted server-side; public rooms can start on a publishable pk_ key.",
        "UI kits → useChat from @fluxy-chat/react. You keep your design system; the SDK owns connection, replay, and hibernation.",
        "Bots: webhook-only agents become invokeAgent in the room, so tool calls replay with the conversation.",
      ],
    },
    {
      title: "When to stay on Stream",
      paragraphs: [
        "Consumer chat at six-figure MAU, published 99.999% SLA, moderation dashboard with AI filters, HIPAA on the Elevate tier, and native UI kits your team does not want to rebuild. Pay for the finished product — that is the honest trade. Run the parity table on /compare with your real MAU and message counts first.",
      ],
    },
  ],
  seoTopics: [
    "stream chat alternative",
    "stream alternative pricing",
    "cheap stream chat alternative",
    "in-app chat api pricing per mau",
  ],
};
