# CopilotKit example for FluxyChat AG-UI

A standalone Next.js example. CopilotKit runs in this Next.js host and drives
the FluxyChat Worker AG-UI endpoint (`POST /ag-ui/run`) through an AG-UI
`HttpAgent`. CopilotKit is never deployed inside the Worker.

This folder is intentionally outside the repo pnpm/npm workspaces
(`examples/` is not a workspace member). It has its own `package.json` with
exact pins and its own `package-lock.json`, installed with npm. Nothing at
the repo root changes when you install it.

## How it connects

```text
Browser (CopilotChat)
  -> POST /api/copilotkit                        (this Next.js app, single-route envelope)
  -> CopilotRuntime calls the "fluxy" agent
  -> FluxyAgent (HttpAgent subclass, server side)
  -> POST {FLUXY_WORKER_URL}/ag-ui/run            (FluxyChat Worker, SSE)
       Authorization: Bearer {room JWT}           (server env only; minted per room
                                             when FLUXY_API_KEY is set)
       forwardedProps: { agentId, roomId }
       threadId: { roomId }
  -> AG-UI events stream back to the chat
```

Facts that matter:

- The Worker reads `forwardedProps.agentId` (required) and
  `forwardedProps.roomId` (falls back to `threadId`). The subclass above
  injects both on every run and forces one AG-UI thread per Fluxy room.
- The browser never sees the Fluxy credential. It stays in
  `app/api/copilotkit/route.ts`, which runs only on the server: with
  `FLUXY_API_KEY` set the route mints a room-scoped JWT per room and caches
  it until shortly before expiry; without it, it attaches the static
  `FLUXY_DEMO_JWT`.
- `roomId` and `agentId` come from `FLUXY_ROOM_ID` / `FLUXY_AGENT_ID` by
  default. Appending `?roomId=...&agentId=...` to the runtime endpoint
  overrides them for that request (useful for manual checks with curl).

See also `apps/docs/content/docs/guides/generative-ui.mdx` in the repo root
for the full AG-UI contract, client tools, and interrupts.

## Prerequisites

1. A running FluxyChat Worker: either a deployed one, or a local one.
   For local development, start the worker the usual way from
   `apps/worker` in the repo root (wrangler dev, default port 8787).
2. An existing room and an existing room agent (bot) in that project. The
   run fails without them: the Worker rejects unknown agents.
3. A member JWT for that room, minted server side. Instructions below for
   local development, plus the production note.

## Mint a demo JWT (local Worker only)

Local only. `/dev/provision` answers 404 unless the Worker runs with
`ALLOW_DEV_PROVISION=true` and `NODE_ENV=development` (or `test`) in its
local env file. Never enable it on a deployed Worker.

```bash
# 1. Provision the dev-local project. First call returns an fc_ secret key
#    (later calls reuse the active key and return apiKey: null).
curl -X POST http://127.0.0.1:8787/dev/provision

# 2. Mint a room-scoped member JWT with that secret key.
curl -X POST http://127.0.0.1:8787/auth/token \
  -H "X-Fluxy-Api-Key: fc_your_secret_key" \
  -H "Content-Type: application/json" \
  -d '{"userId":"demo-user","roomId":"dev-local-general"}'
# Response contains { "token": "...", "expiresIn": 3600, "claims": { ... } }
```

Notes:

- The publishable `pk_` key cannot mint member JWTs. Use the `fc_` secret
  key, server side only.
- Provisioning seeds built-in bots for the `dev-local` project. Their ids
  look like `<template-id>-dev-local`. Use an existing bot id as
  `FLUXY_AGENT_ID`, or pick any agent already configured in your project.
- On a deployed Worker, mint the JWT with your normal server-side flow
  (secret API key held by your backend, same `/auth/token` call). Store the
  resulting token in `FLUXY_DEMO_JWT` with a TTL that fits your demo.

## Configuration

Copy `.env.example` to `.env.local` in this folder and fill it in:

| Variable | Meaning |
| --- | --- |
| `FLUXY_WORKER_URL` | Worker base URL, e.g. `http://127.0.0.1:8787` |
| `FLUXY_API_KEY` | Preferred. Secret `fc_` key: the host mints fresh room JWTs and caches each until shortly before expiry. Server side only |
| `FLUXY_USER_ID` | Identity for minted tokens, default `demo-user` |
| `FLUXY_DEMO_JWT` | Fallback static member JWT when `FLUXY_API_KEY` is empty. Dies at its own expiry. Server side only, never `NEXT_PUBLIC_` |
| `FLUXY_AGENT_ID` | Existing room agent id (`forwardedProps.agentId`) |
| `FLUXY_ROOM_ID` | Existing room id (`forwardedProps.roomId`), default `dev-local-general` |

If neither `FLUXY_API_KEY` nor `FLUXY_DEMO_JWT` is set, `/api/copilotkit`
answers 500 with a short explanation instead of calling the Worker.

## Run it

```bash
cd examples/copilotkit-fluxychat
cp .env.example .env.local   # then edit .env.local
npm install
npm run dev                  # http://127.0.0.1:3000
```

Production build: `npm run build && npm run start`.

## What to try

- Send a message in the chat. The agent run starts in the configured Fluxy
  room, tokens stream into the chat, and the exchange is part of that room:
  open the same room in the FluxyChat UI and you will see the run there.
- Ask something that makes the agent call one of its server-side tools. The
  tool call and result arrive as AG-UI tool call events and CopilotChat
  renders them.
- Check the failure paths on purpose: remove `FLUXY_DEMO_JWT` (500 from this
  host), or set a wrong `FLUXY_AGENT_ID` (the Worker rejects the run).

## Known limits (honest list)

- Interrupts and resume are not wired in this minimal UI. The Worker ends a
  client-tool run with `RUN_FINISHED { outcome: interrupt }` and accepts a
  follow-up run with a `tool` message plus `resume` entries. Answering those
  from CopilotKit needs frontend tools / human-in-the-loop registration,
  which this example deliberately leaves out. For that flow today, use the
  SDK client (`createWorkerAgUiClient`) or the generative-ui guide.
- Resume after reload has two tiers. The page pins `threadId` to the room, so a
  same-process reload replays the runner's full local history. After a Next
  restart (or on a second instance), the custom runner falls back to the
  Worker's durable replay of the room's latest run only; earlier turns are
  not restored in that tier. A run still in flight at attach time streams
  live from the Worker endpoint (pre-attach tool calls are not re-sent).
  `lastSeenEventId` is ignored in this phase by design: the stock browser
  proxy never populates it, so slicing by cursor has no producer yet.
- Shared state events (`STATE_SNAPSHOT`, `STATE_DELTA`, activity/plan,
  A2UI custom events) reach CopilotKit, but the minimal chat does not render
  a custom shared-state view.
- Single-user demo. Every visitor of this host shares the one server-side
  JWT, and the runtime is configured with open thread access so the demo
  works without per-user identity. Do not expose this host publicly as is:
  anyone who can reach it can spend runs against that room and agent.
- Token refresh depends on how you configure the host. With `FLUXY_API_KEY`
  set, the route mints a fresh room JWT when the cached one approaches expiry
  (60 seconds or 20% of TTL before `expiresIn`), so runs do not die at the
  hour boundary. With only the static `FLUXY_DEMO_JWT`, there is no refresh:
  when it expires, runs fail with Worker auth errors until you mint a new one.
- The CopilotKit runtime prints a telemetry notice at startup. Set
  `COPILOTKIT_TELEMETRY_DISABLED=true` in `.env.local` to opt out.

## Package versions

Exact pins in `package.json`, resolved by `package-lock.json` (npm). The
CopilotKit packages used here are the v2 surfaces:
`@copilotkit/react-core/v2` on the client and `@copilotkit/runtime/v2`
(`CopilotRuntime` plus `createCopilotRuntimeHandler`) on the server.
