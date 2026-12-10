---
name: fluxychat
description: Add tenant chat rooms with AI agents to an app using FluxyChat on Cloudflare (one Durable Object per room, humans and invokeAgent on the same timeline, D1 history). Use when building in-app chat, support copilot, PR/incident review rooms, presence, or Yjs collaboration; when migrating from PartyKit, Pusher, Ably, Stream, or Liveblocks; or when wiring an MCP-connected agent into a room.
---

<!-- Canonical source: this file at the repo root. apps/dashboard/public/SKILL.md (served at https://fluxychat.com/SKILL.md) and skills/fluxychat/SKILL.md are byte-identical copies. Edit here, copy to both. -->

# FluxyChat: instructions for coding agents

FluxyChat is a room layer for in-app SaaS chat on Cloudflare. One room is one Durable Object: live state, presence, and the WebSocket timeline live there. History persists in D1 and replays after reconnect. AI agents stream into the same timeline as humans via `invokeAgent`. It is not an SFU (voice/video media stays with LiveKit or similar), not a support desk, and not generic pub/sub. Hosted FluxyChat is beta. Self-host is MIT on the user's own Cloudflare account, same SDK.

## Install

Scaffold a working app:

```bash
pnpm create @fluxy-chat/create-fluxy-chat my-app --mode hosted -y
# equivalent npx form used in the docs:
npx @fluxy-chat/create-fluxy-chat@latest my-app --mode hosted -y
```

Or add the packages to an existing app:

```bash
pnpm add @fluxy-chat/react @fluxy-chat/sdk
# headless / non-React:
pnpm add @fluxy-chat/sdk
```

Install this skill in a project:

```bash
npx skills add AlessandroFare/fluxychat --skill fluxychat
```

Package versions in this repo (`package.json` files): `@fluxy-chat/sdk` 0.8.0, `@fluxy-chat/react` 0.1.13, `@fluxy-chat/core` 0.1.1, `@fluxy-chat/protocol` 0.1.7, `@fluxy-chat/ui` 0.1.12, `@fluxy-chat/agent` 0.2.3, `@fluxy-chat/create-fluxy-chat` 0.5.29.

## Auth rules

- `pk_...` publishable key: safe in the browser, public rooms only. The SDK mints an anonymous guest JWT (`POST /tokens/anonymous`). Use only for content that is safe to be public.
- `fc_...` secret API key: server only, ever. It mints member JWTs. Never ship it to a browser, a client bundle, git, or logs.
- Member JWT: short-lived, minted on your server, passed to the browser. Expired or revoked tokens are rejected (the verifier requires `exp` and `jti` claims).

Mint a member JWT on your server:

```bash
curl -sS -X POST "$WORKER_URL/auth/token" \
  -H "X-Fluxy-Api-Key: $FLUXY_SECRET_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"userId":"alice","roles":["member"],"ttlSeconds":3600}'
```

`pk_` keys are rejected on this route. Keep the TTL short and refresh through your own endpoint.

## Core concepts

- Room session: `useChat({ roomId })` is one session: messages, presence, cursors, feeds, and agents. Do not mount `useChat` and `useLiveCursors` on the same room unless they share `sessionScope`, or you open two sockets.
- Presence and cursors: `sendCursor`, `liveCursors`, `useMyPresence` ride the same room socket. No extra service.
- History and replay: on connect and reconnect the client reloads REST history from D1 and resumes live events on the socket (`replayHistoryOnReconnect` defaults to true). Do not build a parallel history store.
- Whispers are server-filtered: `visibility: "whisper"` plus `visibleTo: [userId]`. CSS hiding is not privacy. One shared member JWT means one identity in every tab.
- Feeds have no PATCH. A new status is a new feed message (`useFeeds`).
- Yjs is a second binary socket on the same Durable Object: `FluxyYjsProvider` from `@fluxy-chat/sdk/yjs`, nested under `FluxyRealtimeProvider`.

## Snippets (verified exports)

Public room, browser:

```tsx
import { FluxyRealtimeProvider, useChat } from "@fluxy-chat/react";

function App() {
  return (
    <FluxyRealtimeProvider workerUrl={process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL!} publishableKey="pk_...">
      <Room />
    </FluxyRealtimeProvider>
  );
}

function Room() {
  const { messages, sendMessage, connectionState } = useChat({ roomId: "general" });
  return (
    <ul>
      {messages.map((m) => (
        <li key={m.id ?? m.clientMessageId}>{m.content}</li>
      ))}
    </ul>
  );
}
```

Private room: own the mint endpoint. The provider POSTs to `connectUrl` and reads `{ memberJwt, memberUserId? }`, or you pass `authTokenProvider` returning the JWT. A member JWT wins over `publishableKey` when both are set.

```tsx
import { FluxyRealtimeProvider, useChat } from "@fluxy-chat/react";

<FluxyRealtimeProvider
  workerUrl={process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL!}
  connectUrl="/api/fluxy/connect"
>
  <Chat />
</FluxyRealtimeProvider>
```

Server side (headless client, member JWT minted above):

```ts
import { FluxyChatClient } from "@fluxy-chat/sdk";

const client = new FluxyChatClient({ baseUrl: process.env.FLUXYCHAT_WORKER_URL!, userId: "ops-bot", token: memberJwt });
await client.createMessage("general", "Deploy finished");
```

Agent on the timeline, plus the human approval gate for write tools:

```tsx
const { invokeAgent, stopAgentStream } = useChat({ roomId: "support" });
await invokeAgent("Summarize the last hour of this incident room", { agentId: "ops-assistant" });
stopAgentStream(); // aborts the stream, keeps text already shown
```

```ts
import { needsApproval } from "@fluxy-chat/sdk";

// Write tools (postMessage, editMessage, deleteMessage, addReaction, ...) need approval by default.
if (needsApproval("messenger", "postMessage")) {
  const req = await client.requireApproval({
    toolName: "postMessage",
    toolInput: { content },
    reason: "Agent wants to post to #support",
    approverIds: ["alice"],
  });
  // A human approver calls this. Never auto-approve your own request:
  await approverClient.decideHitl(req.approvalId, "approve"); // or "deny"
}
```

Rules that matter: `invokeAgent(content, { agentId })`, not `invokeAgent(agentId, prompt)`. Agent tool steps go to feeds (`useFeeds`, kind `"agent"`), not disguised as user chat messages. A streamed run is durable: partial output persists and the next invoke in the same room resumes it.

## MCP

Remote endpoint (official MCP registry: `io.github.AlessandroFare/fluxychat` 1.0.1):

```bash
curl -sS -X POST "https://api.fluxychat.com/mcp" \
  -H "Authorization: Bearer $MEMBER_JWT" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"tools/list","params":{},"id":1}'
```

- `POST /mcp` (project scope): `list_rooms`, `get_room_messages`, `send_message`, `search_chat`, `get_room_info`.
- `POST /mcp/rooms/:roomId` (one room, room taken from the URL path, no `roomId` argument): `send_message`, `read_timeline`, `list_participants`, `subscribe_events`. `search_knowledge` exists on this endpoint too, but only for `admin`/`owner` callers. SSE alias: `GET /mcp/rooms/:roomId/events`.

Auth and scope, as enforced by the Worker today:

- Required header: `Authorization: Bearer <project JWT>` (HS256, verified against the project secret; `exp` and `jti` required). No token returns 401 with a `WWW-Authenticate` header pointing at the protected-resource metadata.
- The metadata at `/.well-known/oauth-protected-resource` advertises `scopes_supported: ["mcp"]`. That is a label, not an OAuth grant: there is no OAuth authorization server issuing tokens and no read-only vs write OAuth scopes today.
- Per-room token scope, for every role: any JWT with a non-empty `roomId` claim can only use that room. On `POST /mcp/rooms/:roomId` and `GET /mcp/rooms/:roomId/events` another room returns 403 `-32003` `token_not_valid_for_room`; on `POST /mcp`, `get_room_messages`/`send_message`/`get_room_info` reject other rooms, `search_chat` is forced to the scoped room, and `list_rooms` returns only it. Guest-only tokens (`roles: ["guest"]`) also stay limited to public rooms. Tokens without the claim are unchanged: membership governs.
- The scope is a restriction, not a grant: a scoped member/bot token still needs normal room access (member, public room, or logged `owner`/`admin` bypass) for its room.
- Minting a scoped token: `POST /auth/token` with a secret (`fc_`) project API key accepts an optional `roomId` body field, validated as a room of that project (400 invalid id, 404 `room_not_found`); publishable (`pk_`) keys never mint member tokens. Practical substitute stays: mint a dedicated bot/member user per agent, short TTL, revoke by `jti` when done. Tool calls are rate-limited per user and written to the MCP identity audit log.

## AG-UI

`POST /ag-ui/run` streams a live agent run as AG-UI SSE events over the room bus. Same Bearer JWT. Required body fields: `threadId`, `messages` (no `system`/`developer` entries), and `forwardedProps.agentId`. `forwardedProps.roomId` defaults to `threadId`. The caller picks `runId`; reusing one returns 409. Approval-requiring tools interrupt the run (`interruptOnApproval` is on server side); resume by posting again with a `resume` input after the human decision.

```bash
curl -sS -N -X POST "$WORKER_URL/ag-ui/run" \
  -H "Authorization: Bearer $MEMBER_JWT" \
  -H "Content-Type: application/json" \
  -d '{"threadId":"support","runId":"run-1","messages":[{"role":"user","content":"Summarize this room"}],"forwardedProps":{"agentId":"ops-assistant"}}'
```

Events include `RUN_STARTED`, text and tool events mapped from the room stream, and `RUN_ERROR` on pre-run failures. Replay a finished or running run: `GET /ag-ui/runs/:runId/events` (add `?stream=1` to attach live), or `GET /ag-ui/events?roomId=...`. The room WebSocket stays the primary protocol.

## Self-host

MIT Worker on the user's own Cloudflare account, same SDK and same routes:

```bash
git clone https://github.com/AlessandroFare/fluxychat
pnpm install
pnpm --filter @fluxy-chat/worker dev     # wrangler dev, local
pnpm --filter @fluxy-chat/worker deploy  # wrangler deploy, your account
```

Provision the D1 database and Durable Object bindings from the Worker wrangler config before deploying. Full guide: https://docs.fluxychat.com/docs/getting-started/self-hosting

## Limits and costs: read before you ship

- Limits and costs (Durable Object billing traps included): https://docs.fluxychat.com/docs/learn/limits-and-costs
- Status and current limits: https://docs.fluxychat.com/docs/learn/status-and-limits

Never write a Durable Object alarm that re-arms itself unconditionally: a looping alarm billed $34,895 in 8 days with zero users in a public incident report. If you add your own alarm anywhere, require exponential backoff, a terminal condition, a maximum iteration count, and a Cloudflare spend limit.

## Do not

- Expose `fc_...` keys, `DEMO_API_KEY`, JWT secrets, or any server credential in browser code, client bundles, git, or logs. Browser gets `pk_...` (public rooms) or short-lived member JWTs only.
- Run a write tool (`send_message`, post/edit/delete, MCP writes) without the human approval gate where one exists. Never auto-approve your own HITL request.
- Invent claims: no SOC 2, HIPAA, E2EE, uptime SLA, or traction numbers unless the docs page you are reading states them. Hosted is beta; say so.
- Claim an SFU: voice/video media is LiveKit or similar, signalling only here.
- Guess API names. Check the exports in `packages/sdk/src/index.ts` (and `@fluxy-chat/react`) before using a symbol; several plausible-looking helpers are unimplemented stubs that throw at runtime.
- Build a dual runtime "for portability": the room lives on Cloudflare by design. Your frontend can stay on Vercel or Netlify.

## References

- Docs: https://docs.fluxychat.com (agent-readable index: https://docs.fluxychat.com/llms.txt)
- MCP for coding agents: https://fluxychat.com/guides/mcp-for-coding-agents
- Room as MCP server (tools, auth, scope): https://docs.fluxychat.com/docs/guides/room-as-mcp-server
- Source (MIT): https://github.com/AlessandroFare/fluxychat
