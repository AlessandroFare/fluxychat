# Listing drafts — marketplaces & directories (founder submits)

Prepared 2026-12-05. These need Alessandro's accounts/approval to submit;
nothing here has been submitted. Verify each portal's current form fields
(marketplace criteria change) before pasting.

## 1. Cloudflare Marketplace (partner account required)

- Name: FluxyChat — tenant chat rooms with AI agents
- Tagline: In-app chat rooms on Durable Objects: humans and agents on one timeline, history in D1, MIT self-host or hosted beta.
- Description (short): FluxyChat adds tenant-scoped chat rooms to your product: React SDK, presence/cursors, Yjs collaboration, and AI agents (`invokeAgent`) streaming on the same WebSocket as humans. Runs on Workers + Durable Objects + D1 in *your* Cloudflare account (MIT), or hosted. Priced per persisted message (Free 200k/mo · Starter $20 · Pro $50), not per MAU. Rooms hibernate when idle.
- Categories: Realtime / Communication APIs; AI agents
- Links: https://fluxychat.com · Docs https://docs.fluxychat.com · GitHub https://github.com/AlessandroFare/fluxychat · SKILL.md https://fluxychat.com/SKILL.md
- Assets needed at submit time: logo (apps/dashboard/public/fluxychat-logo.svg), 2–3 screenshots (demo room, console, pricing), demo video (videos/fluxychat-redesign/fluxychat-redesign.mp4 once committed).

## 2. Vercel Marketplace (Vercel account + review)

- Name: FluxyChat
- Short: Tenant chat rooms with AI agents for Next.js apps — frontend stays on Vercel, rooms run on Cloudflare Workers/Durable Objects.
- Long: same as Cloudflare draft, plus: "Keep Next.js on Vercel; polymorphic guide: /guides/nextjs-vercel-realtime-chat. Member JWTs minted by your server route; public rooms start with a publishable pk_ key."
- Note: Vercel review checks the integration auth flow — the pk_/member-JWT split is the story.

## 3. AlternativeTo (crowd-sourced, self-serve submission)

- Name: FluxyChat
- One-line: Tenant chat rooms with AI agents on Cloudflare Durable Objects — MIT self-host, hosted beta.
- Description: Room layer for in-app SaaS chat: humans and invokeAgent agents share one Durable Object timeline, history in D1, presence/Yjs/webhooks included. Alternative to hosted chat SDKs (Stream/Sendbird) and DIY Durable Objects setups; priced per persisted message, not per MAU.
- Tags: realtime, websocket, chat, durable-objects, cloudflare-workers, self-hosted, ai-agents, collaboration
- License: MIT (self-host) · Platforms: Web, JS/TS SDKs (React, Vue, Svelte, React Native, Flutter, Kotlin, Swift, Go, .NET, Python, Unity)
- URL: https://fluxychat.com

## 4. MCP registry (modelcontextprotocol/servers — GitHub auth required)

Draft `server.json` for the MCP Registry (remote-only server per
https://modelcontextprotocol.io/registry/quickstart — no npm package
needed; description must be ≤100 chars; endpoint verified live
2026-12-05: GET returns 405 per spec, POST is auth-required):

```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
  "name": "io.github.alessandrofare/fluxychat",
  "title": "FluxyChat",
  "description": "Tenant chat rooms with AI agents: list, read, search and post in rooms over MCP.",
  "websiteUrl": "https://fluxychat.com",
  "repository": {
    "url": "https://github.com/AlessandroFare/fluxychat",
    "source": "github"
  },
  "version": "1.0.0",
  "remotes": [
    {
      "type": "streamable-http",
      "url": "https://api.fluxychat.com/mcp"
    }
  ]
}
```

Room-scoped endpoint (same host): `POST /mcp/rooms/:roomId`.

## 5. skills.sh / agent-skill directories

- Skill install command to publish everywhere: `npx skills add AlessandroFare/fluxychat --skill fluxychat`
- Canonical file: https://fluxychat.com/SKILL.md (mirror: skills/fluxychat/SKILL.md in repo — keep in sync)
- Also list the room-scaffold companion skill: `--skill fluxy-chat-room` (skills/fluxy-chat-room/SKILL.md).

## Submission order (founder)

1. AlternativeTo (5 min, no review queue dependency) + MCP registry (endpoint verified live 2026-12-05: GET /mcp → 405 per spec, POST auth-required).
2. Cloudflare Marketplace (partner program; longest lead).
3. Vercel Marketplace (review; prepare the auth-flow walkthrough).
4. skills.sh directory listings after the skill file is committed and pushed.

## 6. Pitch template — "best alternatives" listicles (devshot / budgetforge / toolradar style)

These sites rank for "pusher alternatives priced at X concurrent" and
recompute bills. Ours is a parity table at 1K/10K/50K MAU. Pitch (adapt
per site rules; only where a submit/update form exists):

Subject: Addition for your Pusher alternatives roundup — FluxyChat (room kernel, per-message pricing)

> Hi — FluxyChat is missing from your alternatives list and probably
> should be in the self-hosted/Cloudflare row: tenant chat rooms on
> Durable Objects (chat, presence, Yjs, agents on one timeline), MIT
> self-host on your own CF account or hosted beta. No per-MAU meter:
> persisted messages (Free 200k/mo, Starter $20/500k, Pro $50/5M).
> We publish a parity table at 1K/10K/50K MAU vs Pusher/Ably/Stream/
> Liveblocks with assumptions stated: https://fluxychat.com/compare#parity-costs
> Happy to provide test-account numbers or a migration walkthrough
> (PartyKit hosted shut down in Oct 2026; migration guide is live).
> — Alessandro Fare, founder
