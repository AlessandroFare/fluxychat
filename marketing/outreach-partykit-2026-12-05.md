# Outreach drafts — PartyKit migration wave (founder to post)

DRAFTS ONLY. Written 2026-12-05 for Alessandro to post personally. Do not
automate, do not astroturf other accounts. Link targets:
- Guide: https://fluxychat.com/guides/migrate-from-partykit
- Example repo folder: examples/partykit-to-fluxy (in the fluxychat repo)
- Pilot: https://fluxychat.com/pilot
- Parity pricing: https://fluxychat.com/compare#parity-costs

## 1. PartyKit Discord / community reply (when someone asks "where to?")

> If you were on hosted PartyKit: I maintain FluxyChat (rooms on Durable
> Objects, MIT self-host or hosted beta). I wrote up the migration with a
> runnable before/after example — PartyKit Server hooks → FluxyRealtimeProvider
> + useChat, y-partykit → FluxyYjsProvider, storage → D1 history:
> https://fluxychat.com/guides/migrate-from-partykit
>
> Honest caveats in there: no automatic state migration (hosted data is
> gone unless exported), and if your self-deployed Server already works,
> keeping it is a perfectly good answer. Happy to help with the mapping
> for the first few projects — pilot program covers migration help:
> https://fluxychat.com/pilot

## 2. GitHub issue/PR comment (partykit/partykit, only where migration is being discussed)

> Migration data point: we mapped a PartyKit chat room to FluxyChat rooms
> (same Durable Object model). The non-obvious parts were auth (member
> JWTs instead of DIY checks) and history (D1 replay instead of your own
> buffer). Runnable before/after example + mapping:
> https://github.com/AlessandroFare/fluxychat/tree/main/examples/partykit-to-fluxy
> — happy to be corrected on any mapping detail.

## 3. HN comment (only on threads genuinely about PartyKit/DO chat)

> I build FluxyChat (tenant rooms on Durable Objects: chat, presence, Yjs,
> agents on one timeline). After the PartyKit hosted shutdown I wrote the
> migration path I wished existed — Server hooks → provider/useChat,
> y-partykit → FluxyYjsProvider, plus where it does NOT fit (custom game
> logic stays yours). https://fluxychat.com/guides/migrate-from-partykit
> One disclosure: streamed agent partials persist to D1, but generation
> doesn't auto-resume after hibernation; the guide says so plainly.

## 4. Cold email (5 design-partner slots, ex-PartyKit hosted teams)

Subject: your PartyKit rooms after the hosted shutdown

> Hi [name] — saw [project] was running on hosted PartyKit. The platform
> shut down in October; most teams I talk to either redeployed the OSS
> server themselves or are moving to a productized room.
>
> I built FluxyChat: tenant rooms on Durable Objects (chat, presence,
> Yjs, agents in one timeline), MIT self-host on your Cloudflare account
> or hosted beta. There's a runnable migration example (same app before/
> after): https://fluxychat.com/guides/migrate-from-partykit
>
> I'm taking 5 pilot teams this quarter — hosted rooms under a written
> agreement (limits, support targets, export on exit) with migration help
> included: https://fluxychat.com/pilot
>
> 20 minutes to see if the mapping fits your app? — Alessandro

## Posting order (founder checklist)

1. Commit + push (guide, example, /pilot must be live first).
2. Post #1 where the conversation already happens; answer follow-ups same day.
3. Post #2 only on threads/issues that are actually about migrating.
4. HN (#3) only if a relevant thread surfaces — do not manufacture it.
5. Cold email (#4): 5 sends max, personalized first line each. Track replies in the pilot sheet.
