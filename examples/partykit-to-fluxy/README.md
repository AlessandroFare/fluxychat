# PartyKit → FluxyChat migration example

PartyKit's hosted platform shut down in October 2026 (deploys stopped
16 Oct 2026, platform off 23 Oct 2026). The open-source Server in this
folder (`party-server.ts`) still runs when you deploy it to your own
Cloudflare account — keep it if it works. This example shows the other
fork: migrate the same room to a productized FluxyChat room.

Full guide: https://fluxychat.com/guides/migrate-from-partykit

## The mapping

| PartyKit | FluxyChat |
|---|---|
| `PartySocket` / `usePartySocket({ host, party, room })` | `FluxyRealtimeProvider` + `useChat({ roomId })` |
| `Server.onConnect(conn, ctx)` | join via provider (`publishableKey` pk_ public, or member JWT) |
| `Server.onMessage(msg, sender)` custom JSON protocol | messages for user content; feed messages for system/agent traces |
| `room.broadcast(...)` | SDK fan-out — the Durable Object owns connection sets |
| `room.getConnections()` / tags | room presence (`usePresence`, cursors) |
| `room.storage` (per-room KV) | D1 history for messages; export your own storage keys first and keep app state in your tables |
| `y-partykit` provider | `FluxyYjsProvider` from `@fluxy-chat/sdk/yjs` on the same room |
| auth you bolted on | member JWTs minted server-side (`authTokenProvider` / `connectUrl`) |
| `onRequest(req)` room HTTP | your own Worker/API endpoints publishing into the room (HTTP or MCP `send_message`) |

## Run the "after" side

```tsx
// fluxy-client.tsx — drop into any React app
pnpm add @fluxy-chat/react
```

1. Create a project (hosted beta or MIT self-host on your Cloudflare
   account) and copy your `pk_…` publishable key + worker URL.
2. Set `NEXT_PUBLIC_FLUXYCHAT_WORKER_URL`, put your `pk_` in the provider.
3. Map your old party names/ids to `roomId`s 1:1 (tenant-scope them).
4. For private rooms, mint member JWTs on your server and pass
   `authTokenProvider` instead of `publishableKey`.
5. Verify the two-tab check from the guide (identity, whisper isolation,
   reconnect replay) before cutover.

## Honest caveats

- **No automatic state migration.** Hosted `*.partykit.dev` data is gone
  unless you exported it. Self-deployed DO storage is yours to export.
- **Custom server logic stays yours.** Game rules, matching, trading —
  keep them in your Worker and publish results into the room. FluxyChat
  is a productized room, not a raw `onMessage` runtime.
- **Agents:** `invokeAgent` streams on the room timeline; streamed
  partials persist to D1 (`agent_runs.partial_content`). Generation does
  not auto-resume after hibernation — re-invoke to continue.
- **Stuck?** The hosted pilot program (https://fluxychat.com/pilot)
  includes migration help under a written agreement.
