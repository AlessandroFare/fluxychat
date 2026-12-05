# Analisi competitor + direzione — FluxyChat (v2, ricerca online)

2026-12-05 · Fonti: pagine pubbliche live lette oggi (homepage + pricing di Ably, Pusher, Liveblocks, Stream, PartyKit, Convex, Supabase, Cloudflare Agents) + repo FluxyChat. La ricerca web generica è risultata non disponibile (HTTP 402): competitor letti direttamente, niente fonti di seconda mano. Score marketing (euristico): **66/100**, copertura ~85% (mancano analytics interne e ad library).

## La cosa sola

**Il prodotto è finito; mancano lama, prova e canale.** E la finestra si sta chiudendo: tre fatti letti oggi sulle pagine live dei competitor:
1. **PartyKit hosted è morto** — banner su partykit.io: deploy fermati il 16 ott 2026, shutdown il 23 ott 2026 (entrata in Cloudflare 2024, ora OSS da deployare sul proprio account CF). Migliaia di progetti hosted hanno dovuto migrare: è l'onda di switch più grande del settore da anni, e FluxyChat (Durable Objects, MIT sul tuo CF) è la destinazione naturale — ma solo se esiste una guida di migrazione trovabile oggi.
2. **Ably vende già il tuo claim** — "AI Transport: durable session layer": streaming resumable, sessione che sopravvive a crash/disconnessioni, handover umano, tool-call visibili, branching, multi-device. Con prova nominale (HubSpot Breeze, Intercom Fin). Il differenziale "agente sulla stessa timeline durabile" non è più tuo: è un prodotto in vendita a $29+/1K MAU con SLA 99.999%.
3. **Cloudflare stesso productizza la primitiva gratis** — Agents SDK: ogni agente è un Durable Object con WebSocket, state, scheduler, MCP client manager, canali chat/Slack/voce, esempi completi. Il "DIY con gist" ora è "DIY con SDK ufficiale". Vendere il kernel grezzo non basta più: si vende ciò che sta sopra (tenant JWT, storia D1 interrogabile, console operator, 23 SDK, hosted).

## 1. Noi, oggi (dal repo)

- Kernel completo: 1 Worker + 1 DO/room + D1, `pk_`/JWT membro, presence, thread, Yjs, `invokeAgent` in streaming con replay, ibernazione, MCP client, workflow agent persistente.
- Superficie: 23 package SDK, 24 template `create-fluxy-chat`, 166 route dashboard, 381 pagine docs, `llms.txt`. Ops vertical completa; integration kit aperto.
- Prezzi: Free $0 (200k msg/5k invoke/50k webhook, no carta) · Starter $20 · Pro $50 · Team $99 · Growth da $199 · Business da $699.
- Prova: **zero clienti nominabili**, hosted "beta", nessuno SLA pubblico. Homepage live: hero "In-app chat for SaaS / One room, one machine" (meccanismo chiaro, outcome assente), sotto un atlas di 11 superfici che riannacqua il catalogo.

Scorecard: Messaggio 68 · Conversione 70 · Search 68 · Competitivo 78 · Fiducia 55 · Growth 45 → **66/100**. Le cause del "nulla" (ordinate): nessuna lama in 5 secondi; beta non acquistabile per chi ha budget e free troppo generoso per chi non ce l'ha; zero canali di distribuzione attivi; superficie 166 route che confonde e costa manutenzione; nessun anello di prova (clienti→case study→fiducia).

## 2. Competitor — pagine live, oggi

| | Posizionamento attuale (dalla loro home) | Prezzo d'ingresso | Mosse 2026 | Esposizione |
|---|---|---|---|---|
| **Ably** | "Realtime infrastructure that just works" — Pub/Sub, Chat, **AI Transport**, LiveObjects, Spaces, LiveSync; un prezzo, tutti i prodotti | Free 500 MAU · Pro **$29**/1K MAU · Business **$349**/1K MAU; SLA 99.999%, SOC2/HIPAA BAA | AI Transport GA con prova HubSpot/Intercom; 7+ anni senza outage globale come claim | Chat senza console operator tenant né self-host; enterprise-first |
| **Pusher** (MessageBird) | "Bi-directional hosted APIs" — Channels + Beams, immutato da anni | Sandbox free (200k msg/g, 100 conn) · Startup **$49** · Pro $99 · Business $299 | Nessuna mossa AI visibile in home; posizionamento fermo | Conta la fan-out come messaggi (publish+deliveries): bolletta imprevedibile; devi assemblare tu chat/history/agenti |
| **Liveblocks** | "People and AI agents collaborate without breaking your app" — Sync/Comments/Notifications | Free cap duri · Pro **$30** · Team da **$600/mese**; HIPAA BAA +$350/mese | **Agent-first**: skills (`npx skills add liveblocks/skills`), MCP server ufficiale, llms.txt/llms-full.txt, docs in Markdown | Centrato su documenti/dati condivisi, non stanze tenant con agenti; self-host solo add-on Enterprise |
| **Stream** | Chat+Video+Feeds+Moderation+Vision Agents; prova enorme (eBay, Bumble, Patreon, Robinhood) | Free 1k MAU · Start **$399/mese** (10K MAU) · Elevate $599; overage $0.09/MAU | **Distribuzione agentica**: `SKILL.md` per prodotto + CLI + prompt library ("ask your agent: /stream Build me a Social App"); migration guarantee 30 gg | Prezzo 10–20× Fluxy a parità di scala; lock-in SaaS; video SKU separata |
| **PartyKit** | Ex hosted DO multiplayer; entrata in Cloudflare (apr 2024) | — | **Hosted spento ott 2026**; resta OSS self-deploy sul proprio CF | I suoi utenti hosted sono in migrazione forzata **adesso** |
| **Cloudflare Agents SDK** | "Build and host AI agents": agente = DO con lifecycle, WebSocket, scheduler, MCP manager, canali chat/voce/Slack/email; harness Pi/OpenCode/Think | Infrastruttura CF | La piattaforma productizza gratis ciò che era il kernel: agente durabile in una room | È primitiva, non prodotto: niente tenant JWT/D1-history/console/multi-SDK/hosted — ma alza l'asticella del "lo faccio da solo" |
| **Convex** | Backend reattivo all-in-one (DB + realtime + auth + AI gateway) | Free/Starter PAYG · Pro **$25/sviluppatore/mese** · Business min $2.500/mese; BYOC "soon" | Realtime come sottoscrizione DB; HIPAA/SOC2 dal Pro | Prezzo enterprise si impenna; vendor lock-in totale sul DB |
| **Supabase Realtime** | Realtime come feature di Postgres (changes broadcast) | Free 200 conn peak/2M msg · Pro **$25** + $10/1K connessioni oltre 500, $2.50/M messaggi | Spend cap di default: vende prevedibilità di bolletta | Feature, non prodotto chat: niente moderazione/tenant/agent timeline |

**Sintesi**: (a) la distribuzione via coding-agent (skill + MCP + llms) non è più un'idea: è lo standard di Liveblocks e Stream, va copiata subito — non è più un differenziale, è il costo d'ingresso; (b) il claim "sessione agente durabile" è già in vendita da Ably con prova enterprise: la finestra per appropriarsene è chiusa, resta aperta quella del prezzo (10–20× meno) e del self-host; (c) il quadrante vuoto si è spostato: non più "room kernel MIT" (Cloudflare lo dà gratis) ma **"room di prodotto, chiavi in mano, sul tuo account Cloudflare, a un decimo del prezzo SaaS"** — migrazione PartyKit inclusa.

## 3. Direzione proposta

### Lama aggiornata
> Per i founder che pagano $399/mese a Stream (o la fan-out a Pusher) per stanze con agenti, o che hanno perso la casa con la chiusura di PartyKit hosted,
> FluxyChat è la stanza **sul tuo account Cloudflare** — umani e agenti sulla stessa Durable Object, storia in D1, prezzo da infra, non da MAU —
> perché il Worker MIT è il prodotto: lo forki, lo paghi a Cloudflare, e la migrazione dalla primitiva gratuita (Agents SDK/PartyKit OSS) è già fatta.

### Piano (ordine = priorità, non menu)

**Immediato (giorni, asset già quasi pronti)**
1. **Guida di migrazione PartyKit → FluxyChat** (+ landing "PartyKit alternative"): i termini di ricerca sono caldi adesso; la guida è il ponte tecnico DO→DO. One-shot, non un feature.
2. **Skill pubblica per coding agent** (`SKILL.md` + plugin + `llms.txt` già presente da potenziare) e **server MCP** rooms/webhook: copia lo standard Liveblocks/Stream. Senza, nel 2026 semplicemente non esisti per chi costruisce con agenti.
3. **Calcolatore a parità di scenario** in `/compare`: 10K MAU chat vera → Stream $399 vs Pusher fan-out vs Ably $29–349+ vs Fluxy $20–50/CF. Link alle pricing page competitor come ricevute.

**Breve (settimane 1–4)**
4. Strumenta il funnel (signup→room→messaggio→membro→upgrade); 5–10 colloqui con chi paga già un competitor o ha migrato da PartyKit; obiettivo 3 design partner nominabili.
5. Hero: buyer+outcome+prezzo nella prima riga; atlas 11 superfici ridotto a "optional modules". Landing "alternative a X" per i quattro competitor principali.
6. **Beachhead di prova**: incident room (già costruita/testata) come stanza da vendere a 1–3 team on-call, anche gratis in cambio di nome e numeri. Una prova nominata vale più di dieci verticali.

**Medio (1–3 mesi)**
7. Chiudi la parentesi beta: GA hosted con SLA scritto (limitato ma reale) **o** pilot contrattuale a pagamento per pochi clienti. Finché resta "beta", chi ha budget non compra e chi non ce l'ha si auto-hosta gratis.
8. Case study con numeri (bolletta prima/dopo, tempo di migrazione) — incluso il percorso PartyKit.
9. Listing **Cloudflare Marketplace** + integrazione Vercel; lancio pubblico (HN/PH/dev.to) usando video redesign e demo room già esistenti, con la storia "PartyKit è chiuso, ecco la stanza sul tuo CF".

**Monetizzazione (con le fasi sopra, non prima)**
10. Tieni la metrica messaggi persistiti ma traducila in MAU/conn equivalenti in pricing; tetto stanze/retention nel Free per creare pressione di upgrade; toggle annuale in dollari risparmiati; alert usage all'80%.

**Focus**: congela nuovi verticali/cloni/SDK; porta le 166 route a core visibile + resto labs esplicito. Il prodotto non è il collo di bottiglia.

### KPI
Attivazioni con primo messaggio/sett · design partner nominati (target 3) · conversioni Free→paid (>2%) · traffico dalle pagine alternative/migrazione · route non-core visibili (−50%).

### Kill criteria
- Nessun pilot (nemmeno gratis con impegno orario) dopo migrazione+skill+calcolatore → la lama è sbagliata: pivot a incident room come prodotto verticale (wedge B).
- I pilot accettano solo self-host MIT e rifiutano hosted a ogni prezzo → monetizzazione = enterprise/support (opzione regolamentata), ridisegna pricing di conseguenza.

## 4. Decisioni che spettano a te
1. Wedge primaria: kernel a prezzo infra (A) vs incident room-prodotto (B) — consiglio A con B come prova.
2. Hosted: GA con SLA limitato vs pilot chiuso — e con quali limiti.
3. Quanto catalogo labs sei disposto a nascondere/dichiarare morto.
4. Budget tempo su distribuzione: skill+MCP+guida migrazione sono giorni di lavoro, non mesi.

## 5. Non determinato
Analytics interne (signup/download/conversioni), ad library e recensioni fresche dei competitor (ricerca web generica non disponibile: solo pagine ufficiali lette oggi), elasticità prezzo (servono colloqui reali), stato live del checkout Stripe, criteri interni di uscita dalla beta.

---
Fonti vive lette il 2026-12-05: ably.com (+/ai-transport, /pricing), pusher.com (+/channels/pricing), liveblocks.io (+/pricing), getstream.io (+/chat/pricing), partykit.io (banner shutdown + blog), convex.dev/pricing, supabase.com/pricing, developers.cloudflare.com/agents/. Prezzi e claim sono quelli pubblicati oggi; gli score sono euristici, non performance misurata.
