# Ricerca round 3 — domanda, costi DO, competitor self-hosted, piani

2026-12-05 (terzo giro) · Fonti: API npm (range settimanali ott–dic 2026), API GitHub (search create>=2026 + repo stats), HN Algolia (filtro >=2025), pagine live Centrifugo e pricing Durable Objects Cloudflare (modificata 2026-11-13). Ricerca web generica ancora non disponibile (HTTP 402): volumi Google assenti, proxy pubblici verificabili al loro posto.

> **PUNTO CENTRALE (sottolineato dal fondatore): la ripresa automatica della generazione.**
> Oggi i parziali persistono su D1 (migrazione 0263) ma la generazione non riprende da sola dopo ibernazione/abort: va re-invocata. Il Piano J qui sotto è il progetto che chiude questo gap — run a step con checkpoint su D1, ripresa automatica da checkpoint con indicatore di stato in room, handover umano come messaggio approvabile. È il differenziale tecnico #1 contro Ably AI Transport e Centrifugo AI streaming, e il primo item tecnico quando si implementa il round 3.

## 1. La domanda, misurata meglio

### Download npm settimanali (ott–dic 2026)
- `partysocket`: stabile ~4–5M/settimana, **cresciuto dopo** lo shutdown hosted (1,9M → 5,0M nella settimana del 26 ott). Lettura: la base OSS/DO non migra in massa perché non deve — self-deploy è la norma. La migrazione "forzata" riguarda solo gli hosted, una fetta ignota ma reale. Non contare su un'onda infinita: contare su chi cerca la destinazione di prodotto.
- `pusher-js`: ~3–4,7M/settimana, piatto. Mercato maturo, nessuna erosione visibile dai download.
- `@fluxy-chat/sdk`: picco 705 nella settimana del 5 ott (release), poi decay a 25–90/settimana. `@fluxy-chat/react` ~107/settimana, `create-fluxy-chat` ~150/settimana. **Rapporto create > SDK**: la gente scaffolda più di quanto integri — il leak è tra scaffold e prima room funzionante, esattamente ciò che misura il funnel `firstRoomCreated → firstMessageSent` dell'endpoint launch-kpis.

### Creazioni GitHub da giugno 2026 (domanda per caso d'uso)
- "ai agent room": **2.323 repo**. Il fermento è lì.
- "incident room ai": 68 · "support copilot chat": 63 · "deal room chat": **3** · "multiplayer editor yjs": 8.
- Lettura: la homepage ordina i casi d'uso con deal room in evidenza; la domanda reale premia incident/support. Riallineare showcase e template in testa alla gallery a questa gerarchia.

### HN 2025+ (255 hit "ably realtime", 27 "pusher pricing")
- Ably AI Transport Show HN (gen 2026): 7 punti, 1 commento. Nessuna viralità: la distribuzione Ably passa da blog/enterprise, non dalla community dev.
- Segnale forte e unico: **"Durable Object alarm loop: $34k in 8 days, zero users"** (apr 2026, 31pt). L'ansia da bolletta DO è un tema reale e cercato — prima ancora che "alternative a Pusher".
- "durable objects ai agent": 28 hit, picchi su agenti multi-giocatore e un coding agent completo dentro un DO: l'asticella DIY dell'agente-in-DO è già alta.

## 2. Il costo vero delle Durable Objects (pagina CF aggiornata 13 nov 2026)

Numeri che cambiano la nostra storia economica — e rischiano di rendere stale la tabella costi in homepage finché non la aggiorniamo:

- Requests: 1M/mese inclusi, poi **$0.15/M**. Messaggi WebSocket in entrata pesati 20:1 ai fini billing.
- Duration: 400k GB-s inclusi, poi **$12.50/M GB-s** (128MB per istanza, wall-clock finché non ibernabile).
- **SQLite storage fatturato dal 7 gennaio 2026**: rows read 25B inclusi poi $0.001/M; rows written 50M inclusi poi $1/M; stored data $0.20/GB-month. Chi ha scritto la tabella costi prima del 2026 descrive un mondo che non esiste più.
- Esempio CF identico carico: **senza hibernation $142,95/mese, con WebSocket Hibernation API $20,65/mese** (100 DO × 100 connessioni, 1 msg/min/cliente). 7× di differenza.
- Esiste il **DO spending limit** nativo (requests/duration/storage, con pause): è un controllo costo che possiamo surface- are in console invece di reinventarlo.

Lettura: il nostro vantaggio "hibernation quando è quieta" è reale e quantificabile con gli esempi ufficiali CF — ma va dimostrato con numeri gennaio-2026, non con la tabella scritta prima. E il messaggio anti-shock ("$34k in 8 giorni") è contenuto che la gente sta già cercando: chi lo possiede diventa la fonte fidata.

## 3. Il competitor che mancava: Centrifugo (self-hosted)

- 11.071★, Go, "spin up once and forever", docker in un comando. Trasporti multipli (WS/SSE/WebTransport/gRPC), history, presence, delta state sync, SDK ovunque.
- **Ha una pagina AI apps**: "resumable streams, multi-viewer sessions, transport fallback… No per-token billing, your data on your network" — cioè vende esattamente il nostro argomento room+sessione, lato trasporto, self-hosted.
- Monetizza con **Centrifugo PRO** (analytics ClickHouse, tracing, SSO, push API, ottimizzazioni): è la prova che l'open-source self-hosted monetizza con enterprise add-on, non con i messaggi a consumo.
- Posizionamento diverso ma contiguo: Centrifugo è il motore; FluxyChat è la stanza (tenant, D1, console, agenti, JWT). Non sono sostituti perfetti: chi parte da Centrifugo compra un server, chi parte da noi compra stanze. Ma nelle search "self-hosted realtime alternative" si pestano i piedi.

Altri segnali di adozione da pesare:
- `cloudflare/agents`: **6.232★**, push quotidiano. La primitiva CF ha momentum reale (non è un esperimento).
- `modelcontextprotocol/servers`: 92.550★ — MCP è infrastruttura, non trend.
- `liveblocks/skills`: 9★ (la distribuzione skill passa dai registri canali-agent, non da GitHub).
- `ably/ably-js`: 368★ — l'ecosistema Ably vive fuori da GitHub (blog/enterprise), coerente con HN quieta.

## 4. Cosa significa (aggiornamento finestre)

- **Costo controllo > costo basso**: dopo lo shock-alarm e la fatturazione storage 2026, il compratore chiede "come faccio a non farmi esplodere la bolletta?" prima di "quanto costa?". Chi risponde con spend-cap integrati + esempio hibernation quantificato vince la fiducia.
- **Il self-hosted ha un re incontrastato su GitHub (Centrifugo)**: il nostro MIT deve scegliere: essere la "room sopra le DO" (non un altro server di trasporto) e dirlo con una pagina compare dedicata, oppure perdere la keyword.
- **La domanda per verticale è misurabile**: incident e support copilot sono 20× deal room nelle creazioni repo 2026. La gerarchia homepage/template va riallineata (deal room resta, ma non guida).
- **Il leak npm è scaffold→attivazione**: create (150/settim) > react (107/settim) ≈ sdk (decaying). Il funnel esiste (launch-kpis): va letto settimanalmente e il tempo di prima-room va compresso (template che inviano già un messaggio + invokeAgent demo al primo avvio).

## 5. Piani round 3

### Piano G — Cost-control come feature e contenuto (sforzo M; impatto alto)
- Aggiornare la tabella costi homepage/compare ai numeri CF correnti (incluso storage billing gen-2026 e i due esempi ufficiali hibernation on/off).
- Console: mostrare per progetto lo stato spend-cap CF collegabile + i nostri limiti piano esistenti (già enforced lato Worker) in un'unica vista "budget".
- Guida "DO bill shock" (alarm loop $34k): cause (alarm a raffica, duration senza hibernation), come FluxyChat si posiziona (hibernation WebSocket, limiti piano, spend limit CF), checklist di prevenzione.
- KPI: consultazioni tabella costi→signup; ticket "quanto pago" in prevendita.

### Piano H — Pagina vs Centrifugo + posizionamento self-host (sforzo S; impatto medio)
- `/compare/centrifugo`: trasporto+server ovunque vs room di prodotto su Cloudflare; dove Centrifugo vince (multi-transport, scala connessioni, tuo hardware), dove vinciamo (tenant JWT, storia D1, console, agenti in timeline, nessun server da operare).
- Stessa disclosure AI-streaming: loro "resume" è lato trasporto (token persi recuperati in reconnect); il nostro è persistenza D1 del parziale — due garanzie diverse, dette onestamente.
- Monetizzazione stile PRO come benchmark interno: enterprise add-on (SSO console, audit export, tracing) invece di solo consumo.

### Piano I — Riallineamento verticali alla domanda (sforzo S; impatto medio)
- Homepage use-case e gallery: incident room e support copilot in testa; deal room scende a "anche questo".
- Template `create-fluxy-chat`: i due in testa devono arrivare a primo messaggio in <2 minuti con agente demo già collegato (comprime il leak scaffold→attivazione).
- KPI: funnelStage distribution da launch-kpis (quanti restano a firstRoomCreated).

### Piano J — Checkpointed agent runs (il vero anti-AI-Transport; sforzo L; impatto alto, 2027)
- Evoluzione di 0263: run a step persistiti (tool calls + contesto) riprendibili dopo hibernation con re-invoke automatico da checkpoint, handover umano come messaggio approvabile (oggi: parziale persistito, generazione non riprende — dichiarato).
- È il progetto che trasforma la lama "timeline durabile" da claim a demo: crash-test pubblico (kill mid-stream → resume) come asset di lancio.
- KPI: demo crash-test; pilot che citano audit/resume; gap chiuso vs AI Transport su resume (non su SLA).

### Piano K — Lettura settimanale del funnel (sforzo zero; impatto medio)
- Rituale: `/stats/launch-kpis` per i progetti hosted ogni settimana; soglie: se firstRoomCreated→firstMessageSent < 50%, l'onboarding è il problema #1 del mese successivo.
- Baseline npm da battere in 90 giorni: sdk 192/mo → target 2.000/mo; create 1.501/10sett → misurare conversione scaffold→progetto.

### Sequenza
G (costi allineati + guida shock) subito — è contenuto che la gente cerca già. H (pagina Centrifugo) in parallelo, è solo scrittura. I (riallineo verticali) con la prossima passata homepage. J è il trimestre tecnico. K è un'abitudine, parte ora.

## 6. Non determinato
Volumi Google (strumento giù), traffico reale delle pagine competitor, tasso di churn Pusher→altro (download piatti = churn nascosto o assente), quanti ex-hosted PartyKit siano finiti dove (nessuna fonte pubblica), e se il picco npm FluxyChat del 5 ott (705) fosse release o traffico una tantum (serve correlare con le release).

---
*Fonti: api.npmjs.org (range 2026-10-01:2026-12-05), api.github.com search, hn.algolia.com (numericFilters >=2025-01-01), centrifugal.dev, developers.cloudflare.com/durable-objects/platform/pricing (mod. 2026-11-13). Nessun numero inventato.*
