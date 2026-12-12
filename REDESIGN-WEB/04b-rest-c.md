# 04b - Blocco C viste Platform, Industries e Labs surface: design contract (Fase 4B, redesign-web)

Subagent: Fase 4B blocco C (ultimo blocco viste: Platform, Industries, Labs surface console).
Direzione 1 "Alluminio e hairline" (`02-direzioni.md`), modalita dashboard
VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding trasversali di `01-audit-dashboard.md`,
contract gia committati `04b-layout.md`, `04b-rest-a.md` e `04b-rest-b.md`
(stessi pattern, non ridefiniti): guard `hasHydrated` anti flash senza
sessione e anti falso-empty, skeleton con `aria-busy`, `ConsoleFeedback`
o `Banner` esistente con Retry sulla stessa fetch esistente, label visibili
associate a ogni input (mai placeholder-only), hint accanto ai controlli
disabilitati, liste e pannelli hairline su token, `tabular-nums`,
`<time dateTime>`, chip stato con testo oltre al colore, valori mancanti
espliciti ("Not configured" o "Not recorded", mai "None"), target coarse
44px sui controlli standalone, dark reale da token, mobile senza overflow
orizzontale.
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard)
caricate; `web-design-guidelines` non installata, principi applicati
(una azione primaria per sezione, stati completi e distinguibili, nessun
contenuto inventato, niente em dash nel copy nuovo o toccato).

Perimetro: solo le viste sotto e i componenti montati solo da loro
(verificato con grep). Nessun tocco a chrome/layout, rooms, moderation,
inbox, agents e sottoviste, settings e sottopagine, billing,
projects/overview/account, blocchi A e B, privacy/security, marketing gia
rifatto in 4A, worker (incluse route WS/SSE/WebRTC dei moduli huddles,
stream, voice, game, fleet), docs, pacchetti. Nessuna logica di business
(matchmaking game, ingest IoT, GPS fleet, publish stream, pipeline voice,
wallet web3, booking edu/events), routing, data fetching oltre
Retry/Refresh sulle stesse fetch esistenti, auth, API, metadata/SEO, nome
pubblico di componente o prop esistente. Handler esistenti semanticamente
identici. Nessun claim nuovo, in particolare nessun claim su rendez-vous,
compliance o garanzie realtime nuovo su queste pagine.

Componenti condivisi con viste gia rifatte o fuori blocco, non toccati nel
loro interno: `ConsoleShell`, `ConsolePageHeader`, `ConsoleFeedback`,
`Banner`, `Button`, `Input`, `Panel`, `Section`, `EmptyState`,
`SkeletonCard`, `ConfirmDialog`, `RoomPicker` (solo prop `label` gia
esistente ai mount point), componenti voice in `components/voice`
(montati anche da chat in `components/chat/fluxychat.tsx`), pannelli
showcase marketing in `components/showcase` (nessuno dei canvas o delle
mappe di questo blocco viene ridisegnato nei motori di rendering).
Componenti montati solo da viste di questo blocco e quindi toccabili solo
per gli stessi ritocchi puntuali di presentazione: `VerticalStudio` e
`VerticalLiveWorkspace` (solo le 5 viste Industries), `StreamPlayer`,
`SyncedReplayPlayer` e `CreateStreamDialog` (solo `/stream*`),
componenti collab in `components/collab` (solo `/collab/[roomId]`),
componenti fleet in `components/fleet` (solo `/fleet*`, più
`DynamicPricing` condiviso solo tra `/fleet` e `/fleet/tracking/[tripId]`,
entrambi in questo blocco): solo chrome e pannelli testuali attorno a
canvas, mappe e video, nessun cambio a motori di rendering, proiezione
mappa, whiteboard o player.

## Inventario reale delle viste (mount dal codice)

Classificazione verificata dal codice (mount e grep dei marker 4A
`MarketingShell` / `landing-c` / `brand-text`): **nessuna route del
perimetro e pubblica o embed**. Tutte le route sotto sono console
autenticate. In particolare:

- `/truth-market` monta `ConsoleShell` con `ConsoleFeedback` e sessione
  dashboard; grep dei marker 4A in `app/truth-market` = 0 occorrenze,
  quindi NON e gia stata rifatta come pubblica in 4A e rientra nel
  perimetro come vista console Labs.
- `/stream/[eventId]` (viewer) monta `ConsoleShell` e carica con token di
  sessione (`Authorization` Bearer su `/api/live/events/:id`): e la vista
  console dello spettatore autenticato, non un viewer pubblico embed.
  Si allinea solo chrome e pannelli testuali attorno al player, senza
  cambiare chrome ne inventarne uno nuovo.
- `/collab/[roomId]` e `/fleet/tracking/[tripId]` sono console a schermo
  intero autenticate senza `ConsoleShell` (header proprio, token da
  sessione dashboard): si toccano solo header, chip di stato, tab e
  pannelli testuali, mai i canvas o le mappe che montano.
- Le 5 Industries montano tutte lo stesso `VerticalStudio` (solo loro,
  verificato con grep) piu `VerticalLiveWorkspace` (solo al suo interno):
  il lavoro Industries si fa li e nelle 5 config gia presenti, senza
  cambiare copy di compliance ne semantica degli step demo.
- `/stream/demo` e una Labs surface console (`ConsoleShell`): la sua
  descrizione in pagina dichiara stato seeded in-memory per stat bar e
  tab ed eventi reali sul Worker per quelli creati; le demo in-memory
  restano etichettate demo come oggi.

| Vista | Path reale | Tipo | Scopo in 1 riga | Azione primaria esistente |
|---|---|---|---|---|
| Collab list | `/collab` | console (`ConsoleShell`) | Elenco stanze con workspace collaborativo (board, note, kanban, doc, commenti su Yjs) | Apertura stanza (link card) |
| Collab room | `/collab/[roomId]` | console schermo intero autenticata | Workspace della stanza: tab overview/board/note/kanban/doc/sheet/file/calendar/AI/comments/history/spatial | Cambio tab, undo/redo |
| Stream list | `/stream` | console (`ConsoleShell`) | Eventi live: stato, ingest WHIP/HLS, player e chat overlay | "Create event" (dialog), apertura evento |
| Stream viewer | `/stream/[eventId]` | console (`ConsoleShell`) | Visione live o replay con chat di stanza e conteggio spettatori | "Watch"/"Watching", toggle chat |
| Stream broadcast | `/stream/[eventId]/broadcast` | console (`ConsoleShell`) | Controllo broadcaster: stato live, chiave stream, provision, camera | Go live / stop, provision |
| Voice AI | `/voice-ai` | console (`ConsoleShell`) | Pipeline voce in-worker: STT/TTS, sessioni duplex, test pipeline, empatia | "Create session" / test esistenti |
| Game | `/game` | console (`ConsoleShell`) | Matchmaking, tick autoritativi, leaderboard, NPC, quest, tornei, party | Quick match / simulate e azioni per tab |
| IoT | `/iot` | console (`ConsoleShell`) | Registrazione device, ingest HTTP readings, shadow desired/reported, regole soglia | "Register device", ingest esistente |
| Fleet | `/fleet` | console (`ConsoleShell`) | Veicoli, viaggi, geofence, mappa GPS live, pricing dinamico | Creazioni veicolo/viaggio/geofence, update stato viaggio |
| Fleet tracking | `/fleet/tracking/[tripId]` | console schermo intero autenticata | Tracking del singolo viaggio: mappa, finestra consegna, chat driver, AR nav | Invio messaggio, azioni copilot esistenti |
| Marketplace | `/marketplace` | console (`ConsoleShell`) | App MCP e template agenti: publish, install/uninstall, review/approve | Publish / install per tab |
| Marketplace template | `/marketplace/templates/[slug]` | console (`ConsoleShell`) | Dettaglio template agente con deploy/uninstall | Deploy / uninstall |
| Chatbot builder | `/chatbot-builder` | console (`ConsoleShell`) | Regole trigger-action su workflow esistenti | Aggiungi regola / trigger |
| Cross-channel | `/cross-channel` | console (`ConsoleShell`) | Identita cliente cross-channel, journey, playground SDK in browser | Upsert / bind esistenti |
| Web3 | `/web3` | console (`ConsoleShell`) | Wallet SIWE: nonce, firma, mint JWT membro, allowlist indirizzi | "Sign in with Ethereum" / "Save allowlist" |
| Driver | `/driver` | console (`ConsoleShell`) | PWA companion driver: GPS a Fleet, viaggi propri, offline queue | Accept/start viaggio, refresh |
| Edu | `/edu` | console (`VerticalStudio`) | Classe live: presenze, poll, breakout, report sessione | Step demo ("Start live class") |
| Health | `/health` | console (`VerticalStudio`) | Care room e consensi: eventi di consenso e audit | Step demo ("Open care room") |
| Events | `/events` | console (`VerticalStudio`) | Venue/stage/Q&A: lobby, palco live, moderazione Q&A | Step demo ("Open control room") |
| Finance | `/finance` | console (`VerticalStudio`) | Market room: alert rischio, bozze fattura con approvazione | Step demo ("Open market room") |
| Continuity | `/continuity` | console (`VerticalStudio`) | Handoff cross-device: checkpoint sessione e cursore canonico | Step demo ("Simulate handoff") |
| Huddles | `/huddles` | console (`ConsoleShell`) | Huddle audio/video in stanza via Realtime SFU, partecipanti, recording | "Start huddle" |
| Stream studio | `/stream/demo` | console Labs (`ConsoleShell`) | Studio live playground con stato seeded in-memory ed eventi reali | Azioni studio gia presenti |
| Spatial | `/spatial` | console (`ConsoleShell`) | Digital twin: scene, entita su canvas 2D, grant, AR overlay | Creazioni entita/scena esistenti |
| Transport | `/transport` | console (`ConsoleShell`) | Readiness trasporti: rilevamento WebTransport/WS/SSE/long-poll locale | Test/negoziazione esistente |
| Truth Market | `/truth-market` | console Labs (`ConsoleShell`) | Stake crediti interni su claim verificabili, dispute ad arbitrato umano | "Stake" claim / dispute esistenti |
| Cartography | `/cartography` | console Labs (`ConsoleShell`) | Mappa tematica stanza da embedding (built in batch, non live) | "Build map" esistente |

## Obiettivo in 5 secondi per gruppo

1. **Platform (`/collab*`, `/stream*`, `/voice-ai`, `/game`, `/iot`,
   `/fleet*`, `/marketplace*`, `/chatbot-builder`, `/cross-channel`,
   `/web3`, `/driver`): avviare o monitorare il modulo.** In testa, lo
   stato gia presente nel payload come testo (stato evento live/replay,
   device health, veicoli e viaggi, sessioni voce, lobby o partite) con
   la prossima azione esistente accanto. Sessione mancante dichiarata
   solo dopo idratazione, mai al primo paint; errori con Retry sulla
   stessa fetch; numeri con `tabular-nums` e date in `<time>`.
2. **Industries (`/edu`, `/health`, `/events`, `/finance`, `/continuity`):
   capire quale workflow verticale si sta provando e se e demo o live.**
   Lo stato sync gia in pagina ("Worker synced", "Partial sync",
   "Local only", "Demo mode" piu banner preview simulata) resta il
   segnale primario, con step journey marcati in testo (corrente,
   completato, da fare) e metriche solo dai conteggi gia calcolati.
   Nessun claim nuovo: note di compliance gia in pagina invariate.
3. **Labs surface (`/huddles`, `/stream/demo`, `/spatial`, `/transport`,
   `/truth-market`, `/cartography`): capire che e una superficie
   sperimentale e cosa provare.** Ogni vista dice subito che cosa e
   seeded o demo in memoria e che cosa invece colpisce il Worker reale
   (testo gia in pagina, conservato), quale azione esistente lo prova, e
   come e andata l'ultima azione (badge con testo oltre al colore).
   Canvas, mappe e player restano quelli di oggi: si allineano solo
   chrome, pannelli testuali e stati attorno.

## Stati completi richiesti per vista

- **Loading (non empty):** prima dell'idratazione della sessione
  (`hasHydrated` da `useDashboardSession`, pattern blocchi A e B) e
  durante il primo caricamento, skeleton esistente con `aria-busy` o
  testo di stato con `role="status"`. Mai il copy empty, mai lo stato
  senza sessione al primo paint. Dove oggi il caricamento principale e
  solo spinner o testo nudo (collab list senza skeleton, stream viewer e
  broadcast, fleet tracking con solo spinner, marketplace template,
  huddles), skeleton o stato `aria-busy` al suo posto, stessa fetch.
  Le viste senza fetch iniziale di sessione propia (transport:
  rilevamento locale; spatial e game tramite `useWorkerChatClient`:
  la guardia si dichiara a livello pagina con `hasHydrated` senza
  toccare l'hook condiviso) dichiarano lo stato locale con testo, non
  un falso loading.
- **Empty vero:** sessione presente e zero elementi: `EmptyState`
  esistente o il testo vuoto esistente invariato dove non c'e
  `EmptyState`. Assente non e errore: collab senza stanze, marketplace
  senza app, truth-market senza claim aperti restano empty distinti
  dal loading e dall'errore.
- **Errore con Retry:** feedback esistente in testa (`ConsoleFeedback`
  dove gia c'e, `Banner` dove gia c'e, blocco errore della vista nei
  viewer stream) e, a lista o pannello vuoto, blocco di errore nella
  sezione con Retry/Refresh che richiama la stessa fetch esistente
  (`loadRooms`, `loadEvents`, `load` stream, `loadAll` fleet e
  tracking, `loadDevices`, `load` marketplace per tab, `loadCalls`,
  `load` truth-market e cartography). Errori oggi ingoiati in silenzio
  a lista vuota (collab `catch` che azzera le stanze, fleet tracking
  `catch` ignorati su carichi principali) diventano stato di errore
  visibile solo presentato, con la stessa fetch in Retry e nessun
  cambio di semantica. Con dati gia presenti l'errore resta nel
  feedback e il contenuto resta visibile.
- **Senza sessione:** dopo idratazione senza token, lo stato esistente
  ("Sign in to list workspaces", "Connect a project session", "Admin
  JWT required", "Stream not found" per evento assente non per sessione)
  con link esistente quando gia presente, mai al primo paint.
- **Senza permesso o input incompleto:** dove il gate esiste gia
  (allowlist web3 senza token, ingest IoT senza device selezionato,
  stake truth-market senza stanza o testo, deploy marketplace senza
  template caricato, huddle senza stanza), il bottone disabilitato
  resta con il motivo visibile accanto o sotto, collegato con
  `aria-describedby` dove un hint esiste gia in pagina.
- **Dato mancante in riga:** testo esplicito ("Not configured",
  "Not recorded", "Not set" dove il payload lo gia dice), mai "None",
  mai stringa vuota spacciata per dato. Vale per health IoT assente,
  lat/lng fleet non impostate, canale journey assente in
  cross-channel, punteggi o conteggi stream studio assenti.
- **Focus:** outline globale `--brand-text` `.fc-console` (Fase 3) su
  tutti i controlli; nessun override locale che la rimuova.
- **Target coarse:** controlli standalone principali (azioni primarie,
  select, input di form, azioni riga, tab collab, preset e chip) con
  `[@media(pointer:coarse)]:min-h-11` come nelle viste 04b precedenti.
- **Dark reale:** via token esistenti soltanto. Rimossi localmente alle
  viste di questo blocco: `bg-white` / `dark:bg-gray-900` e chip
  indigo su collab list, rosso/verde/giallo/blu hardcoded per chip di
  stato e testi di errore (stream, game, marketplace, driver, fleet
  tracking), `text-red-*` e `bg-red-*` su pannelli toccati, `rounded-xl`
  e ombre sulle superfici toccate (`rounded-sm`, hairline). Nessun hex
  o rgb nuovo. Nessun nuovo rescue globale. I colori dato dei canvas,
  delle mappe e dei player non sono superfici testuali e restano
  invariati.

## Interventi previsti per vista

1. **Collab list:** guard `hasHydrated` anti flash "Sign in to list
   workspaces"; skeleton con `aria-busy` durante il primo `loadRooms`
   distinto da empty; errore di caricamento a lista vuota presentato
   in feedback con Retry su `loadRooms` (oggi il `catch` azzera le
   stanze in silenzio: la fetch e la stessa, cambia solo la
   presentazione); card stanza su token hairline (niente `bg-white`,
   niente `shadow`, icona su superficie token), data creazione in
   `<time dateTime>`; empty vero invariato nel copy.
2. **Collab room:** guard `hasHydrated` anti flash "Connect a project
   session"; chip connessione con testo gia presente ("Live"/"Offline"
   oltre al colore, su token invece di verde/giallo hardcoded);
   bottoni undo/redo con `aria-label` (oggi solo `title`) e target
   coarse; tab con `aria-pressed` e selezione non solo colore (peso
   oltre al bordo), target coarse; header su token invariato. Canvas
   whiteboard, Yjs provider e tutti i pannelli tab invariati nella
   semantica: si tocca solo la chrome della pagina.
3. **Stream list:** guard `hasHydrated` anti flash senza token;
   skeleton con `aria-busy` durante il primo `loadEvents` distinto da
   empty; `statusColor` su token con testo di stato invariato oltre al
   colore; card evento hairline su token, conteggi spettatori e
   messaggi con `tabular-nums`, date in `<time>` dove il payload le
   porta; errore a lista vuota con Retry su `loadEvents`.
   `CreateStreamDialog` (solo questa vista) riceve solo label visibili
   per i campi oggi placeholder-only e superfici token, stessa
   semantica di creazione.
4. **Stream viewer:** skeleton/`aria-busy` al posto del solo spinner
   durante il primo load, distinto da "Stream not found"; errore con
   azione Retry che richiama la stessa fetch evento (la funzione di
   carico si estrae dove serve senza cambiare endpoint ne polling
   spettatori); chip LIVE/REPLAY gia testuali conservati, su token
   (niente rosso hardcoded per testo o dot); conteggi footer chat con
   `tabular-nums`, orari replay in `<time dateTime>`; bottone
   Watch/Watching e toggle chat con target coarse e stato in testo
   (gia presente). Player, replay sincronizzato e chat invariati.
5. **Stream broadcast:** come il viewer per loading, errore con Retry
   sulla stessa fetch evento e chip di stato su token; bottone copia
   chiave stream con `aria-label` specifico e stato "Copied" in testo
   dove gia presente; metriche e conteggi con `tabular-nums`; warning
   e azioni provision/go-live su token, handler invariati.
6. **Voice AI:** label visibili associate per gli input oggi
   placeholder-only o scollegati (confidenza minima, stanza sessione,
   campi pipeline test gia presenti verificati); select e bottoni
   principali con target coarse; stati sessione e pipeline come testo
   oltre al colore (invariati nel testo); metriche latenza e conteggi
   con `tabular-nums`, timestamp in `<time>` dove il payload li porta;
   errore gia in `ConsoleFeedback` invariato. Pipeline STT/TTS,
   recording e hook voce invariati; componenti `components/voice`
   condivisi con la chat non si toccano.
7. **Game:** errori `<p text-red-*>` su token destructive con
   `role="alert"` dove il markup e toccato; label visibili per gli
   input oggi placeholder-only (room target, messaggio chat, campi per
   tab quest/tournament/party laddove gia presenti in pagina);
   tab principali con selezione non solo colore (`aria-pressed`, peso)
   e target coarse; badge stato lobby/partita con testo oltre al
   colore (invariato), su token; punteggi, tick e conteggi leaderboard
   con `tabular-nums`, date in `<time>` dove il payload le porta;
   hint visibile quando le azioni sono disabilitate perche manca
   match o stanza (testo gia in pagina del blocco A/B style, senza
   inventare copy di stato nuova oltre il motivo gia presente).
   Matchmaking, tick, NPC, quest, tornei e party invariati.
8. **IoT:** label visibili associate per nome device, fleet id, room
   fan-out, sensor, value, unit, nome regola e threshold (oggi
   placeholder-only su `Input`/`Textarea`/`select`); "None" di health
   sostituito da "Not recorded"; `Health` e shadow come testo oltre
   al colore su token; conteggi e threshold con `tabular-nums`;
   errore a lista vuota con Retry su `loadDevices`; hint visibile
   quando Register/Ingest sono disabilitati perche mancano nome,
   device o token (motivo gia nei guard esistenti, reso accanto ai
   controlli). Register, ingest, desired state e regole invariati.
9. **Fleet:** guard `hasHydrated` anti flash senza token; label
   visibili per nome veicolo, targa, nome geofence, centro/lat/lng/
   raggio e campi viaggio oggi placeholder-only; "None" di lat/lng
   sostituito da "Not set"; badge stato veicolo/viaggio su token con
   testo invariato; velocita, distanze e conteggi con `tabular-nums`,
   date in `<time>`; errore a pannelli vuoti con Retry su `refresh`
   (stessa fetch del polling esistente); mappa con contenitore
   esistente invariato, solo chrome testuale attorno. `FleetMapView`
   e `DynamicPricing` (solo viste di questo blocco) ricevono solo
   superfici token e testi di stato, nessun cambio alla mappa.
10. **Fleet tracking:** skeleton/`aria-busy` al posto del solo spinner
    durante il primo `loadAll`, distinto da "Trip not found"; errore
    dei carichi principali presentato a trip assente con Retry su
    `loadAll` quando il token e presente (oggi i `catch` sono
    ignorati: stessa fetch, solo presentazione); label visibile per
    il composer chat ("Message driver" associato, oggi placeholder);
    chip stato viaggio su token con testo gia presente
    (Waiting/En route/Delivered); velocita e distanza con
    `tabular-nums`, orari messaggi in `<time dateTime>`; bottoni
    icona (copilot, invio) con `aria-label` e target coarse; overlay
    mappa e pannelli su token hairline senza ombre nuove. Mappa,
    copilot, finestra consegna, pricing e AR nav invariati nella
    semantica; polling invariato.
11. **Marketplace:** errori `<p text-red-*>` su token destructive;
    label visibili per i campi oggi placeholder-only nei tab app
    (nome app, grants, search), template (nome, slug, descrizione,
    versione, system prompt, agent id) e MCP; skeleton/`aria-busy`
    dove il loading e oggi solo il ramo template (`loading && agents`
    gia presente conservato con `aria-busy`); righe e card hairline
    su token, badge stato con testo oltre al colore; conteggi e
    rating con `tabular-nums`, date in `<time>` dove il payload le
    porta; errore a lista vuota con Retry sulla stessa fetch del tab
    (`load`, `fetchData`, `loadAll`); hint visibile quando Publish o
    Install sono disabilitati perche manca token o campo obbligatorio
    (motivo gia nei guard esistenti). Publish, install, review e
    approve invariati.
12. **Marketplace template:** skeleton con `aria-busy` durante il
    primo load distinto da errore; errore con Retry sulla stessa
    fetch `load` quando il template e assente; sezioni About,
    Configuration, Tools e System prompt su token hairline; azioni
    deploy/uninstall con target coarse e hint quando disabilitate
    senza token o senza template (motivo gia nei guard); conteggi
    tool con `tabular-nums`. Dettaglio e deploy invariati.
13. **Chatbot builder:** label gia presenti verificate e associate con
    `htmlFor`/`id` dove oggi sono solo testi sopra i controlli; select
    trigger e azioni riga con target coarse; stati regola e workflow
    come testo oltre al colore su token; conteggi regole con
    `tabular-nums`; errore a lista vuota con Retry su `loadWorkflows`.
    Add/remove rule e trigger invariati.
14. **Cross-channel:** label visibili per customer id, channel,
    channel user id e journey step (oggi placeholder-only); canale
    assente in journey sostituito da "Not recorded" al posto di
    "None"; timestamp journey in `<time dateTime>` con ora reale dal
    payload; chip stato identita su token con testo invariato;
    errore con Retry sulla stessa `loadIdentity` quando presente una
    customer key. Upsert, bind e playground SDK invariati; i tab
    playground restano dichiarati in-memory come oggi.
15. **Web3:** label visibile associata al textarea allowlist ("Wallet
    address allowlist, one per line" dal copy gia in pagina, oggi solo
    `h2` sopra il campo) con `htmlFor`/`id`; stato senza token
    dichiarato dopo idratazione (mai "Admin JWT required" al primo
    paint: il bottone resta con il motivo nel testo di stato
    esistente); aree codice e JWT su token hairline, indirizzo con
    `break-all`, conteggio indirizzi salvati con `tabular-nums`
    (testo esistente); bottoni con target coarse. SIWE, nonce, firma
    e allowlist invariati; nessun claim wallet nuovo.
16. **Driver:** guard `hasHydrated` anti flash senza token; stati GPS
    e connessione come testo oltre al colore su token (dot offline e
    chip stato su token invece di rosso/grigio hardcoded, testo
    esistente invariato); conteggi viaggi e velocita con
    `tabular-nums`, orari in `<time dateTime>` dove il payload li
    porta; bottoni accept/start e refresh con target coarse; errore
    a lista vuota con Retry su `loadData` (stessa fetch del polling).
    Ingest GPS, queue offline e update stato invariati. Il pannello
    Y.Doc resta una collaborazione esistente con la sua etichetta.
17. **Industries (VerticalStudio, 5 viste):** in `VerticalStudio` si
    toccano solo presentazione e stati: step journey con
    `aria-current="step"` sullo step corrente e stato testuale
    (completato/corrente/da fare) oltre a icona e badge; metriche gia
    `tabular-nums` verificate; conteggio eventi room con
    `tabular-nums`; pannelli e card a raggio token senza ombre sulle
    superfici toccate (`rounded-2xl` e `shadow-[var(--shadow-2)]` sui
    link connessi solo dove il markup e della pagina); bottone step
    primario con target coarse. In `VerticalLiveWorkspace` (solo
    queste viste) label visibili per gli input oggi placeholder-only
    delle azioni live (poll, attendance, breakout, stage, audit a
    seconda del verticale montato), timestamp feed in `<time>` dove
    il payload li porta, stati azione come testo oltre al colore.
    Workflow demo, sync eventi, adapter SFU demo e workspace live
    invariati nella semantica; demo seeds e banner "Simulated
    preview" invariati; nessuna sede diventa persistenza dichiarata
    oltre quanto gia dice la pagina.
18. **Huddles:** guard `hasHydrated` anti flash senza token; label
    visibile per display name e per la stanza huddle (oggi
    placeholder-only o via `RoomPicker` con prop `label` esistente);
    skeleton o stato `aria-busy` durante il primo `loadCalls`
    distinto da empty; partecipanti e conteggi chiamata con
    `tabular-nums`; stati mic/camera/recording come testo oltre al
    colore su token (invariati nel testo); bottoni icona con
    `aria-label` specifici e target coarse; errore a lista vuota con
    Retry su `loadCalls`. Creazione, join, recording ed estimate
    banda invariati; nessuna garanzia realtime nuova nel copy.
19. **Stream studio (Labs):** il file e grande e in gran parte markup
    di pannelli testuali attorno a preview e chat: si toccano solo
    label visibili per gli input oggi placeholder-only (username,
    messaggio, highlight title, poll question/options, domanda AI
    co-host), "None" dei punteggi sostituito da "Not recorded",
    testi di stato dei pannelli su token invece delle palette
    hardcoded locali, target coarse sui controlli standalone toccati.
    Nessuna logica studio, nessun cambio a preview, overlay o chat;
    lo stato seeded in-memory resta dichiarato come oggi. Se un
    pannello risulta un motore di rendering (player o anteprima
    canvas), non si tocca il suo interno.
20. **Spatial:** label visibili per gli input scena/entita/grant oggi
    placeholder-only o scollegati; log attività con timestamp in
    `<time>` quando il messaggio porta un'ora reale gia in pagina;
    lista entita ed elenco scene hairline su token, selezione scena
    non solo colore (peso e `aria-current` oltre al ring); bottoni
    rimozione entita con `aria-label` per entita e target coarse.
    Canvas 2D `RoomCanvas`, logica twin e AR overlay invariati: si
    tocca solo chrome e pannelli testuali attorno. Nessun fetch di
    sessione nuova: il client worker esistente resta quello di oggi.
21. **Transport:** nessuna fetch nuova; gli stati di rilevamento
    locale (disponibile/non disponibile per trasporto, trasporto
    corrente, log fallback) sono resi come testo oltre al colore su
    token (icona piu etichetta gia presenti, conservate), log con
    timestamp in `<time dateTime>` e conteggi fallback con
    `tabular-nums`; bottoni test con target coarse; pannelli hairline
    su token al posto delle palette hardcoded locali. Adapter e
    negoziazione invariati; questa vista non dichiara sessioni ne
    persistenza, resta readiness locale come oggi.
22. **Truth Market:** label visibili associate per room id, stake
    credits, claim text ed evidence (oggi placeholder-only; il
    composer dispute usa l'input evidence gia in pagina); skeleton
    o stato `aria-busy` durante il primo `load` distinto da
    `EmptyState` "No open claims" gia presente; badge stato claim su
    token con testo invariato; importi stake e conteggi con
    `tabular-nums`, scadenze e date in `<time dateTime>` dove il
    payload le porta; errore a lista vuota con Retry su `load`;
    hint visibile quando Stake/Dispute sono disabilitati perche
    mancano stanza, testo o evidenza (motivi gia nei guard esistenti).
    Stake, dispute, resolve e grant invariati; crediti interni,
    nessuna etichetta di denaro reale nuova.
23. **Cartography:** label visibile associata al campo room (oggi il
    testo sopra il campo non e associato); skeleton o stato
    `aria-busy` durante build/load distinto da empty; cluster e
    routing su token hairline, conteggi messaggi e cluster con
    `tabular-nums`, date in `<time>` dove il payload le porta; stato
    insufficient embeddings gia distinto in pagina conservato come
    empty con motivo, non come errore. Build mappa, clustering ed
    export invariati.
24. **Dark/mobile trasversale:** verifica a screenshot light/dark
    desktop 1440 e mobile 390; nessun overflow orizzontale di pagina
    introdotto (URL lunghi, indirizzi wallet, chiavi stream e JSON in
    `break-all`, canvas e mappe nei contenitori responsivi esistenti,
    nessun ridisegno di mappe o canvas).

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- Motori di rendering intatti: whiteboard e pannelli tab collab,
  player e replay stream, mappa fleet e tracking, canvas spatial,
  anteprime dello studio stream. Si allineano solo chrome e pannelli
  testuali che li circondano nelle pagine di questo blocco. I colori
  dato dentro canvas, mappe e video restano semantica esistente.
- `useWorkerChatClient` (hook condiviso, usato anche fuori blocco):
  non si tocca; le guardie `hasHydrated` in game e spatial si
  dichiarano a livello pagina.
- Componenti voice condivisi con la chat (`components/voice`):
  non si toccano; nome accessibile solo ai mount point di voice-ai
  e huddles dove gia presente.
- Demo seeded e in-memory: stat bar e tab dello studio stream,
  journey e metriche industries senza sync, playground
  cross-channel, adapter SFU demo in edu. Restano demo con le loro
  etichette esistenti; nessuna diventa persistenza reale in questo
  step.
- Bottoni o handler inerti gia presenti nel codice (ad esempio
  azioni o pannelli senza handler): invariati per vincolo,
  nessuna semantica nuova introdotta.
- Polling esistente (spettatori stream, fleet refresh, tracking,
  driver): invariato nel ritmo e negli endpoint; Retry e Refresh
  richiamano le stesse fetch gia caricate dalle viste.
- Screenshot popolati solo via intercettazione locale delle risposte
  API nello script di cattura (dichiarato nel report): nessun dato
  inventato nel codice, nessun JWT vero. Per canvas e mappe si
  accetta la resa reale del componente con dati intercettati o si
  dichiara il limite.
