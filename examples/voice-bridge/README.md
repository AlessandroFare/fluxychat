# Voice bridge example

Publishes voice-agent events into a FluxyChat room over
`POST /rooms/:roomId/voice-bridge`. No audio, no SFU, no dependencies: this is the
translation layer a real voice process talks to, with the media stripped out so you can
verify the room side (auth, visibility, HITL records) offline.

```bash
# Terminal 1: your Worker (local dev example)
cd apps/worker && pnpm dev        # http://127.0.0.1:8787, ALLOW_DEV_PROVISION=true

# Mint a room member JWT on your server (fc_ key never reaches a browser)
curl -X POST http://127.0.0.1:8787/auth/token \
  -H "X-Fluxy-Api-Key: fc_your_secret" -H "Content-Type: application/json" \
  -d '{"userId":"voice-bridge","roomId":"general"}'

# Terminal 2: the bridge
cd examples/voice-bridge
FLUXY_JWT=<token> FLUXY_ROOM_ID=general node bridge.mjs --demo
# or mint on startup instead of holding a static JWT:
FLUXY_API_KEY=fc_your_secret FLUXY_ROOM_ID=general node bridge.mjs --source pipecat
```

In interactive mode, typed lines publish as human transcripts, lines starting with `ai:`
publish as agent transcripts, and a lone `handoff` line requests a human handoff.

## The contract

One POST per event, `Authorization: Bearer <member JWT with room access>`:

| Field | Values |
| --- | --- |
| `source` | `livekit-agents` \| `pipecat` \| `openai-realtime` |
| `kind` | `transcript` \| `tool_call` \| `approval_request` \| `coach_whisper` \| `handoff` |
| `text` | transcript/tool text, max 8,000 chars (handoff may be empty) |
| `participantType` | `human` \| `ai` (default `ai`) |
| `toolName`, `approvalId`, `callId` | passthrough labels for the timeline record |
| `visibleToUserId` | restricts the event to one user (coach whispers) |

Responses are `{ ok: true, event }`; failures keep the Worker's named errors.
`handoff` additionally runs the room's human-handoff request path, so the room team sees
the request on the same timeline as the transcript.

## Wiring a real voice process

- **LiveKit Agents:** from your agent callbacks (user transcript events, function-call
  hooks, approval gates), POST the same bodies with `source: "livekit-agents"` from your
  server process. Media stays on LiveKit; only text events reach FluxyChat.
- **Pipecat:** from a processor after STT and around your LLM/tool calls, POST with
  `source: "pipecat"`. Interruption and turn handling stay in Pipecat.

Room controls still apply to whatever the bridge publishes: budgets, the per-agent
kill-switch, and HITL approvals govern room-side agent actions. The bridge itself only
publishes events; it never executes writes around those gates.

## Boundaries (read before you demo this)

- **No emotion decision models.** Do not wire audio tone/frustration scoring into a room
  for workers or students in the EU: emotion recognition at work or in education is a
  prohibited practice under the EU AI Act (see the EU AI Act readiness docs).
- **Confidential rooms stay closed.** Agent access is excluded from confidential rooms by
  design, and a voice agent is a server-side agent. Do not bridge into one.
- **Recording is your decision.** FluxyChat stores transcript events under normal room
  retention. Whether your media provider records audio, for how long, and how you announce
  it follow your jurisdiction and provider configuration, not this example.
- **Fail closed.** Without a valid member JWT the bridge posts get 401/403 and nothing is
  published. There is no anonymous bridge mode.
