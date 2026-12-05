# Ricerca domanda + focus competitor + piani

2026-12-05 · Fonti dirette lette oggi: API GitHub (search + repo stats), API npm (downloads last-month), HN Algolia API, blog/changelog live di Ably, Stream, Liveblocks, banner/docs di PartyKit e Cloudflare. **Non disponibili**: strumento di ricerca web generica (HTTP 402 anche oggi) → niente volumi Google/[object Object], niente ad library: i segnali qui sotto sono proxy pubblici verificabili (repo creati, download, discussioni), non query volume. Dove dico "cerca" intendo "costruisce/discute/pubblica", che per un tool da sviluppatori è il segnale che conta.

## 1. Cosa sta cercando la gente (nel nostro ambito)

### Numeri che raccontano la storia
| Segnale | Dato (oggi) | Lettura |
|---|---:|---|
| Download npm `partysocket` (ultimo mese) | **21,7M** | L'ecosistema PartyKit/DO non è morto: è morto solo l'hosted. Milioni di client cercano ancora la libreria. |
| Download npm `pusher-js` / `ably` / `@liveblocks/client` | 19,6M / 6,6M / 2,6M | Il mercato esiste ed è enorme. |
| Download npm `@fluxy-chat/sdk` / `@fluxy-chat/react` | **192 / 142** al mese | Baseline onesta: siamo a ~zero. Ogni piano sotto si misura contro questo numero. |
| Stelle GitHub: repo FluxyChat vs `partykit/partykit` | **13** vs 5.752 | Il gap di distribuzione è quantificato: stesso stack tecnico, 400× di visibilità in meno. |
| Repo GitHub "mcp + chat server" | **3.243** | La parola d'ordine del 2026 è MCP applicato alla chat. Domanda esplosiva lato agenti. |
| Repo creati nel 2026: "realtime chat" / "durable objects" | 6.565 / 2.023 | Fermento DIY enorme, nessun prodotto-kernel consolidato su DO. |
| Repo "partykit migration" | **0** | La migrazione più cercata dell'anno non ha ancora una destinazione canonica su GitHub. Vuoto da occupare domani, non tra un trimestre. |
| HN "pusher alternative" | 84 hit, quasi tutti pre-2025 (2026: 1pt) | La gente non discute più di alternative a Pusher su HN: discute di agenti (Rivet YC W23 in homepage, 123pt, nov 2026). |

### Le cinque ricerche reali (comportamenti osservabili)
1. **"Come faccio a far lavorare un agente in una stanza/chat"** — il traffico si è spostato da "websocket alternative" a sessioni agente resilienti: Ably ci ha costruito sopra AI Transport 1.0 (20 nov 2026) e un blog intero (resumable streaming, backpressure, "un token non è un messaggio", handover umano).
2. **Skill per agenti di coding** — Stream vende "build an iOS chat app with a single prompt" via SKILL.md + CLI; Liveblocks ha skills + MCP server + docs in Markdown. Chi costruisce cerca l'integrazione delegata all'agente, non le docs da leggere.
3. **Migrazione da PartyKit hosted** — shutdown ott 2026; 21,7M download/mese di `partysocket` dicono che la base utenti è ancora attiva e in movimento. Zero guide/repo di migrazione: chi arriva primo definisce il percorso.
4. **Self-hosted a costo prevedibile** — Centrifugo (11k★, "self-hosted alternative to Pusher, Ably… set up once and forever") è la prova GitHub che la narrativa self-host vince attenzione; Socketbase e altri piccoli seguono. La gente cerca di possedere il data plane.
5. **Prezzo che non punisce il successo** — Ably ha cambiato pricing a MAU il 5 nov 2026 ("pay for your users, not their activity"): il mercato sta esplicitamente negoziando la metrica. Il nostro persisted-message è un differentiator da difendere con trasparenza, non un dettaglio.

Cosa **non** sta cercando nessuno, dai dati: "un altro SDK in un altro linguaggio" (23 package non muovono il needle), nuove verticali generiche, feature chat consumer (reaction/polls ci sono ovunque).

## 2. Su cosa puntano i competitor (oggi, dai loro canali)

| Competitor | Focus 2026 dichiarato | Traiettoria |
|---|---|---|
| **Ably** | **AI Transport 1.0** (sessioni agente durabili: resume mid-token, steering, handover, crash recovery) + pricing MAU "un prezzo per tutto" | Da rete pub/sub a strato sessioni per agenti. Blog quasi interamente su questo da settembre. |
| **Stream** | **Agent Skills + CLI** come distribuzione; Vision Agents (voce/video AI); moderazione AI "detection → proof" (roadmap 2027); benchmark 5M connessioni | Distribuzione agentica + enterprise proof. Contenuti "alternative a X" aggressivi. |
| **Liveblocks** | "Sync engine for the agentic web": use-case Agentic users / AI activity feed / Chat; skills + MCP server ufficiali; sync engine **open-sourced** (feb 2026); changelog settimanale, rebuild webhook engine | Da collab documenti a piattaforma di collaborazione persone+agenti. |
| **Cloudflare** | **Agents SDK**: agente=DO con lifecycle, WebSocket, scheduler, MCP client manager, canali chat/voce/Slack; harness Pi/OpenCode | La piattaforma productizza la primitiva: il DIY ora è guidato. |
| **PartyKit** | Uscito dall'hosted (ott 2026); OSS da self-deployare sul proprio account CF | I suoi utenti sono il bacino di migrazione più caldo del settore. |
| **Pusher** | Invariato (Channels+Beams, MessageBird) | Ferma: nessun movimento AI in home. Vulnerabile ma entrenched. |
| **Convex / Supabase** | Realtime come sottoscrizione DB (Convex: reactive DB + AI gateway, BYOC soon; Supabase: realtime incluso, spend-cap di default) | Il realtime diventa feature del backend, non prodotto. Competitor per "chat come feature", non per sale room. |

**La convergenza è totale**: tutti i vendor seri puntano su (a) sessioni agente durabili e (b) distribuzione via agenti di coding. Chi arriva tardi su entrambi perde la categoria.

## 3. Cosa significa per noi: finestre aperte e chiuse

**Chiuse**
- "Primitiva room su DO": gratis via Agents SDK + tutorial CF. Non si vende più il kernel grezzo.
- "Agente sulla stessa timeline" come frase: Ably AI Transport la vende già, con HubSpot come prova. La finestra per appropriarsene senza prove è chiusa.
- Skill/MCP come differenziale: è diventato table stakes (Stream, Liveblocks). Averli è igiene, non vantaggio.

**Aperte**
- **Migrazione PartyKit**: 0 guide/repo canonici, base utenti attiva (21,7M dl/mese di `partysocket`), stack identico (DO). Finestra di mesi.
- **Prezzo 10–20× sotto**: nessuno dei grandi può/copy-want seguire (Stream $399 vstup, Ably $29/1K MAU in salita). Il calcolatore parity è già live: va distribuito, non solo pubblicato.
- **Timeline di room persistita vs sessione di trasporto**: Ably persiste la sessione nel *suo* cloud; noi nella timeline D1 della stanza, self-hostabile. Per team che devono auditare "cosa ha detto/fatto l'agente" la room è il record giusto. È una lama piùstretta ma vera — va provata con feature (vedi Piano 2), non solo detta.
- **HN/GitHub vuoti a tema "chat room con agenti su DO"**: le discussioni ci sono (agenti che reagiscono a eventi, fleet di agenti), nessun prodotto si è presentato come risposta. Il fermento DIY (6.565 repo realtime nati nel 2026) cerca un prodotto.

## 4. I piani

### Piano 1 — Onda PartyKit (finestra: adesso; sforzo S; impatto: alto)
Obiettivo: essere la destinazione canonica della migrazione.
- Repo pubblico `partykit-to-fluxy` funzionante (stessa app prima/dopo: Server hooks → provider/useChat, y-partykit → FluxyYjsProvider) — la guida esiste già (/guides/migrate-from-partykit), manca il codice eseguibile.
- Concierge: migrazione assistita gratuita per i primi 10 progetti hosted (tempo founder, non codice) in cambio di nome/numero per il case study.
- Presenza dove vivono gli ex-utenti: Discord/community PartyKit, thread HN/GitHub issues del repo partykit ("what are you migrating to?").
- KPI: repo demo ★, guide views→signup, migrazioni completate. Kill: se dopo 60 giorni zero progetti migrano, la base hosted aveva già scelto (DIY/Cloudflare diretto) → chiudi e sposta budget sul Piano 2.

### Piano 2 — "Room durabile per agenti" vs AI Transport (sforzo M-L; impatto: alto; è il cuore prodotto)
Obiettivo: rendere vera e dimostrabile la lama "timeline persistita", colmando i gap onesti che oggi Ably può colpire (la nostra skill dichiara: se la DO va in ibernazione mid-LLM, la call non riprende).
- **Resume degli agent run**: persistere partial output + stato run su D1; a reconnect/riattivazione l'agente riprende o rigenera da contesto, con indicatore di stato (thinking/streaming/idle) visibile in room (presence agente).
- **Handover umano nativo in room**: pausa per approvazione (abbiamo già quorum/HITL chain) come messaggio di room approvabile da qualsiasi membro — la timeline È l'audit trail.
- **Tool-call cards persistite**: invocation+result come messaggi di sistema replayabili (in parte già: feeds) — demo live vs screenshot Ably.
- Pagina onesta "FluxyChat room vs Ably AI Transport": dove vinciamo (ownership D1, prezzo, console), dove restano davanti (resume mid-token multi-device, SLA).
- KPI: demo che supera il crash-test (kill del client mid-stream → resume in room), 3 pilot che citano l'audit trail come motivo. Kill: se i pilot chiedono solo il trasporto token, siamo un vendor di sessioni — riposiziona o integra Ably come canale sotto la room.

### Piano 3 — Distribuzione agentica completa (sforzo S-M; impatto: medio-alto; in parte fatto)
- Registry: listing della skill (skills.sh / repo skills), MCP server dichiarato in mcp-servers.json pubblico, `llms-full.txt` per docs (oggi esiste llms.txt route; Liveblocks serve anche llms-full.md).
- `SKILL.md` già live su fluxychat.com: aggiungere prompt pronti stile Stream ("build an incident room", "migrate my PartyKit app") in homepage/docs.
- Esempi framework-first: Next.js+Vercel (già guide), + template con harness agente funzionante (il Piano 1 demo lo copre).
- OpenAPI pubblica del Worker se non già completa: gli agenti generano client corretti solo con spec.
- KPI: download skill/npm (oggi 192/mo → target 2.000 in 90gg), ingressi da referrer agenti.

### Piano 4 — Prezzo come arma (sforzo S; impatto: medio)
- Il parity calculator c'è: distribuirlo (pagina dedicata indicizzabile per scenario "10k MAU chat cost"), aggiornarlo a ogni cambio listino competitor (Ably MAU nov 2026 doc insegna: i listini si muovono).
- Packaging: mantenere persisted-message ma aggiungere in pricing la traduzione MAU/connessioni; valutare tier "AI rooms" con invoke inclusi in bundle maggiore (l'agente è il valore, non i messaggi utente).
- Trasparenza self-host: calcolatore costo CF reale (già parziale in homepage) — "la tua bolletta Cloudflare" è la frase che i self-hoster cercano.
- KPI: pagine compare→signup, win/lose contro Stream/Pusher nei pilot.

### Piano 5 — Open-source flywheel (sforzo S-M continuo; impatto: medio, composto)
- Repo pubblico è il prodotto: README riscritto come landing (demo GIF/video, quickstart 2 min, tabella vs primitive CF), topics GitHub, esempio migrazione (Piano 1), template gallery linkata.
- Serie di esempi "build X on Durable Objects" con codice vero (il fermento DIY 2026 cerca codice, non claim): incident room, support copilot, whiteboard Yjs.
- `create-fluxy-chat` come CLI d'ingresso (equivalente del CLI Stream per l'attivazione agentica).
- KPI: ★ repo (13 → 500), fork, npm downloads. Kill: se dopo 2 lanci pubblici (HN/PH) il repo resta <100★, la superficie open-source non è il canale: sposta su partnership (Piano 6).

### Piano 6 — Incident room come prodotto (sforzo M; impatto: medio-alto se un pilot chiude)
- Verticale ops già completa+testata, integrazioni cluster A aperte: confezionala come offerta singola ("incident room con agente che riassume", pilot a pagamento, Piano /pilot già live).
- 1–2 team on-call come design partner; case study con minuti risparmiati e costo vs stack attuale (PagerDuty+Slack+bot).
- KPI: pilot paganti ops. Kill: se il ciclo di vendita ops supera i 90 giorni senza firma, resta una feature del kernel, non un prodotto.

### Sequenza consigliata (90 giorni)
| Settimane | Piano | Perché ora |
|---|---|---|
| 1–2 | P1 demo repo + outreach PartyKit; P3 registri/llms-full | Finestra migrazione aperta adesso; igiene distribuzione immediata |
| 3–6 | P2 resume/handover + pagina vs AI Transport | La lama va resa vera prima che Ably la chiuda del tutto |
| 4–8 | P4 distribuzione parity + packaging | Asset già pronti: serve traffico, non codice |
| 6–12 | P5 esempi/CLI (in parallelo, a bassa intensità continua) | Effetto composto su GitHub/npm |
| 8–12 | P6 pilot ops pagante | Solo dopo che P1/P2 danno i primi nomi |

### Cosa non ho potuto determinare
Volumi di ricerca Google (strumento giù: proxy usati sono GitHub/npm/HN), ad library dei competitor, recensioni G2 fresche, tasso di migrazione reale degli ex-hosted PartyKit (nessuna fonte pubblica li traccia), e la parità tecnica fina del nostro resume agenti (va provata con crash-test in Piano 2, non dichiarata).

---
*Numeri competitor: pagine pubbliche lette il 2026-12-05. Download npm: api.npmjs.orgdownloads point last-month. HN: Algolia API. GitHub: API search. Nessun numero inventato: dove manca, è scritto.*
