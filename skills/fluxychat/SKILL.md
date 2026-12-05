---
name: fluxychat
description: Add tenant chat rooms with AI agents to an app using FluxyChat on Cloudflare (one Durable Object per room, humans and invokeAgent on the same timeline, D1 history). Use when building in-app chat, support copilot, PR/incident review rooms, presence, or Yjs collaboration; when migrating from PartyKit, Pusher, Ably, Stream, or Liveblocks; or when wiring an MCP-connected agent into a room.
---

# FluxyChat — quickstart for AI coding agents

You are an AI coding agent, and someone handed you this skill to add FluxyChat to their project. FluxyChat is a **room layer for in-app SaaS chat** on Cloudflare: every room is one Durable Object (state, presence, history in one place), history persists in D1 and replays after reconnect, and AI agents stream on the **same WebSocket and timeline as humans** via `invokeAgent`.

It is not an SFU (voice/video media stays LiveKit), not a support desk, and not generic pub/sub. Hosted FluxyChat is **beta**; self-host is **MIT** on the user's own Cloudflare account with the same SDK.

## Install this skill

```bash
npx skills add AlessandroFare/fluxychat --skill fluxychat
```

(docs index also references the room-scaffold skill: `--skill fluxy-chat-room`.)

## Install

```bash
pnpm add @fluxy-chat/react
# headless / non-React:
pnpm add @fluxy-chat/sdk
```

Or scaffold a working app (24 templates: deal room, war room, shared AI room, whiteboard, fleet panel, …):

```bash
npx @fluxy-chat/create-fluxy-chat@latest my-room --example deal-room
```

## Quickstart — public room (minutes)

Public rooms join with a browser-safe publishable key (`pk_…`). The SDK mints an anonymous guest JWT. Use only for content that is safe to be public.

```tsx
import { FluxyRealtimeProvider, useChat } from "@fluxy-chat/react";

function App() {
  return (
    <FluxyRealtimeProvider
      workerUrl={process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL!}
      publishableKey="pk_..."
    >
      <Room />
    </FluxyRealtimeProvider>
  );
}

function Room() {
  const { messages, sendMessage, connectionState } = useChat({ roomId: "general" });
  // messages replay from D1 after reconnect; sendCursor/presence ride the same socket
}
```

## Private rooms — member JWT (what you ship)

Mint short-lived member JWTs **on your server** (your backend `POST /auth/token` flow, `fc_` project credentials never reach the browser) and pass a provider:

```tsx
<FluxyRealtimeProvider
  workerUrl={process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL!}
  authTokenProvider={async () => {
    const res = await fetch("/api/fluxy/token"); // YOUR endpoint, server-minted JWT
    return res.json(); // { token, userId? }
  }}
>
```

Or point `connectUrl` at an endpoint that returns `{ memberJwt }`. Member JWT wins over `publishableKey` when both are set. The provider refreshes before expiry (`refreshBufferMs`, default 5 min).

## Agents in the room

```ts
// stream an agent reply into the same timeline you just rendered
await invokeAgent("Summarize the last hour of this incident room", { agentId: "ops-assistant" });
stopAgentStream(); // aborts the stream, keeps text already shown
```

Rules that matter:

- `invokeAgent(content, { agentId })` — not `invokeAgent(agentId, prompt)`.
- Agent steps/tool calls go to feeds (`useFeeds`, `kind: "agent"`), not disguised as user chat messages. Copilot UI does not write the chat timeline.
- Whispers are server-filtered: `visibility: "whisper"` + `visibleTo: [userId]`. CSS hiding is not privacy. One shared member JWT = one identity in every tab.
- Streamed output is durable and resumable: partial text persists to D1 (`agent_runs.partial_content`, throttled; per-iteration checkpoints in `checkpoint_json`). If a run is interrupted (hibernation, disconnect, worker death), the **next agent invoke in the same room resumes it automatically** from the durable partial (assistant-prefix continuation; the old run is marked `resumed`). Reconnect also replays D1 history. Read runs via `GET /agents/:id/runs`.
- Feeds have no PATCH. New status = new feed message.
- Never write a Durable Object alarm that re-arms itself unconditionally — reported alarm loops have billed $34k in 8 days with zero users (and $10,811 for one written by a coding agent). FluxyChat rooms handle scheduling/quota server-side; if you add your own alarm anywhere, require exponential backoff + a terminal condition + a max iteration count, and set a Cloudflare DO spend limit.

## Presence, Yjs, server publishing

- Presence/cursors: `usePresence`, `sendCursor` on the room socket — no extra service.
- Collaborative state: `FluxyYjsProvider` from `@fluxy-chat/sdk/yjs`, nested under `FluxyRealtimeProvider`, with `authTokenProvider` for room access.
- Server-originated events (bots, IoT/fleet ingest, webhooks): publish over HTTP from your backend, or via MCP `send_message` (below). Users never hold server credentials.

## Operate the project from your agent (MCP)

FluxyChat exposes MCP over Streamable HTTP (authenticated; unauthenticated calls return 401):

- `POST /mcp` — project-wide: `list_rooms`, `get_room_messages`, `send_message`, `search_chat`, `get_room_info`.
- `POST /mcp/rooms/:roomId` — room-scoped: `send_message`, `read_timeline`, `list_participants`, `subscribe_events`, `search_knowledge` (SSE alias `GET /mcp/rooms/:roomId/events`).

Use MCP to inspect a live project and post into rooms; use this skill to write the integration code.

## Migrating from another vendor

- **PartyKit** (hosted platform shut down Oct 2026; OSS still self-deploys): guide at https://fluxychat.com/guides/migrate-from-partykit — Server hooks → provider + `useChat`, `y-partykit` → `FluxyYjsProvider`, custom protocols → messages/feed messages + server publishing.
- **Pusher**: channels → roomIds; `trigger()` fan-out billing becomes persisted-message billing; history/replay comes from D1. See /compare/pusher.
- **Stream / Ably / Liveblocks**: per-vendor pricing, honest “when to stay”, and migration sketches at /compare/stream, /compare/ably, /compare/liveblocks. Scenario cost table: /compare#parity-costs.

## Pricing shape (so you can sanity-check choices)

Free tier: 200k persisted messages / 5k agent invokes / 50k webhook deliveries per month, no card. Starter $20 (500k), Pro $50 (5M), Team $99 (20M). Cursors are not billed as messages. Self-host on the user's Cloudflare account: they pay Cloudflare directly, no per-message markup from FluxyChat.

## Do not

- Invent traction, customers, SOC 2, or HIPAA claims. Hosted is beta; no public uptime SLA exists. Say so.
- Ship `fc_` secrets or server JWTs to the browser. Browser gets `pk_…` (public rooms) or short-lived member JWTs only.
- Claim an SFU, MQTT broker, or finished 14-channel helpdesk. Bridges are console rows: the user creates the vendor app (Slack/Discord/Telegram/…) and pastes the token.
- Confuse chat threads (`parentId` replies) with document comment threads.
- Build a dual runtime (Vercel Functions + Worker) “for portability” — the room lives on Cloudflare by design; your frontend can stay on Vercel/Netlify.

## References

- Docs: https://docs.fluxychat.com — agent-readable index: https://docs.fluxychat.com/llms.txt
- Guides: https://fluxychat.com/guides (JWT auth, webhook signing, MCP for coding agents, Durable Objects cost/hibernation)
- Compare + parity pricing: https://fluxychat.com/compare
- Source (MIT): https://github.com/AlessandroFare/fluxychat
