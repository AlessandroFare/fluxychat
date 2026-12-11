# 04b - Blocco A viste operative residue: design contract (Fase 4B, redesign-web)

Subagent: Fase 4B blocco A (viste console operative residue).
Direzione 1 "Alluminio e hairline" (`02-direzioni.md`), modalita dashboard
VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding trasversali e di vista di
`01-audit-dashboard.md`, pattern gia committati in `04b-layout.md`,
`04b-rooms.md`, `04b-moderation.md`, `04b-inbox.md`, `04b-settings.md`,
`04b-billing.md`, `04b-projects-account.md` (contract prima del codice,
guard `hasHydrated` anti falso-empty e anti flash senza sessione, skeleton
con `aria-busy`, `ConsoleFeedback` o `Banner` esistente con Retry sulla
stessa fetch esistente, label visibili e associate, `tabular-nums`,
`<time dateTime>`, valori mancanti espliciti "Not configured" o
"Not recorded" mai "None", target coarse 44px sui controlli standalone,
superfici solo token, selezione e stato mai solo colore).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard)
caricate; `web-design-guidelines` non installata, principi applicati
(una azione primaria per sezione, stati completi e distinguibili, nessun
contenuto inventato, niente em dash nel copy nuovo o toccato).

Perimetro: solo le viste sotto e i componenti montati solo da loro
(verificato con grep). Nessun tocco a layout/chrome, rooms, moderation,
inbox, agents e sottoviste, settings e sottopagine, billing,
projects/overview/account, privacy/security console, marketing gia rifatto
in 4A, worker, docs, pacchetti. Nessuna logica di business, routing, data
fetching oltre Retry/Refresh sulle stesse fetch esistenti, auth, API,
metadata/SEO, nome pubblico di componente o prop esistente. Handler
esistenti (registra/verify/replay webhook, claim/handoff agent-queue,
create/run workflow automations, ops run/answer input, admin
users/announcements) semanticamente identici. In `/onboarding` step, gate
di lock navigazione e semantica di completamento invariati: solo
presentazione e stati degli step esistenti.

Componenti condivisi con viste gia rifatte, non toccati nel loro interno:
`RoomPicker` si usa solo tramite la prop additiva `label` gia esistente ai
mount point; `ConsoleShell`, `ConsolePageHeader`, `ConsoleFeedback`,
`Banner`, `Button`, `Input`, `Panel`, `Section`, `EmptyState`,
`SkeletonCard`, `ConfirmDialog` restano invariati.

## Inventario reale delle viste (mount dal codice)

| Vista | Path reale | Scopo in 1 riga | Azione primaria esistente |
|---|---|---|---|
| Quickstart | `/onboarding` | Wizard in 3 step: progetto, approvazione agente in chat, snippet per la propria app | "Create and try it" / "See the approval" / "Put it in your app" |
| Knowledge | `/knowledge` | Fonti KB (URL o paste manuale), ingest e ricerca per RAG | "Add source", poi "Sync" per riga |
| Customers | `/customers` | Profili CDP, segmenti, campagne broadcast, identita cross-channel e journey | "Upsert customer", poi azioni per sezione |
| Integrations | `/integrations` | Stato Turnstile/SMS, entity rooms via webhook firmati, demo SDK in-memory | "Save connection" / "Link entity" (kit); le demo hanno le loro azioni gia presenti |
| Bridges | `/bridges` | Bridge Slack/Discord: creazione, mapping stanze, segreti, deliveries | "Create bridge", poi "Configure" |
| Bridges forms | `/bridges/forms` | Form strutturati WhatsApp/RCS inviati in una stanza | "Send structured form" |
| Bridges matrix | `/bridges/matrix` | Bridge Matrix: creazione, health check, mapping stanze, token appservice | "Create bridge" / "Health check all" |
| Webhooks | `/webhooks` | Endpoint registrati con esito ultima delivery, deliveries recenti, catalogo eventi | "Refresh" e "Resend" per delivery (dettaglio via link esistente) |
| Agent queue | `/agent-queue` | Coda handoff agente: claim, release, resolve con disposition e timer SLA | "Add task", poi "Claim" / "Resolve" |
| Automations | `/automations` | Workflow IF-THEN: trigger keyword, invoke agent, notify agent queue | "Create workflow", poi "Run" |
| Ops builder | `/ops` | Draft di processi da linguaggio naturale, publish con approvazione, template | "Draft process" / "Start a run" |
| Ops runs | `/ops/runs` | Task assegnati, approvazioni, input, oversight, tool activity, tutte le run, invito guest | "Done" per task, "Stop" per run, "Send scoped link" |
| Ops settings | `/ops/settings` | Tool abilitati, modello agent step, card MCP, domini guest e quorum, workflow incidenti | Toggle tool, "Save policy" e salvataggi esistenti |
| Ops guest | `/ops/guest` | Riscatto link scoped per revisore esterno (upload/commento) | "Confirm invite" |
| Analytics | `/analytics` | Statistiche stanza e progetto, costi, SLO, benchmark, KPI + demo journey/conversation in-memory | "Refresh", "Export", "Run benchmark" |
| Admin | `/admin` | Azioni utente (mute/ban), report, notice DSA, audit, webhook register/list, card playground/deliveries/contacts/realtime/watchlist sole-vista, annunci, bot AI | "Refresh" per sezione, "Register webhook", "Send announcement" |

Componenti montati solo da queste viste (grep verificato, unico uso fuori
dai rispettivi test): `onboarding/*` inclusi `OnboardingAuthStep` e
`OnboardingTips`; `integrations-console`, `integration-kit-panel`,
`IntegrationsStatusCard` (solo `/integrations`);
`app/components/analytics/*` (`AnalyticsVisualSections`, `StatCard`,
`AnalyticsProCharts`, `FluxyEChart`, `HorizontalBarChart`, `UsageMeter`,
`HealthGauge`, `DonutChart`: solo `/analytics`);
`OpsApprovalsSection`, `OpsInputsSection`, `OpsOversightSection`,
`OpsToolActivity` (solo `/ops/runs`); `OpsMcpServersCard`,
`OpsMcpConnectionsCard` (solo `/ops/settings`);
`WebhookPlaygroundCard`, `SentDeliveriesCard`, `SentContactsCard`,
`RealtimeEventInspector`, `UserWatchlistCard` (solo `/admin`).
`WebhookDeliveriesPanel` e montato solo da `/webhooks`: riceve solo una
prop additiva opzionale documentata qui (`hydrated`, default true,
usata dalla pagina per non mostrare lo stato senza token prima
dell'idratazione; i test esistenti che renderizzano il pannello senza
provider restano invariati).

## Obiettivo in 5 secondi per gruppo

1. **Quickstart (`/onboarding`): prossimo passo chiaro.** Lo strip di
   progresso dice in testo "Step X of 3" e quale step e corrente, fatto o
   bloccato (icona piu testo, mai solo colore). Sotto, una sola azione
   primaria per step con il motivo visibile del blocco quando il bottone
   e disabilitato (hint esistente, conservato). I pannelli di successo e
   i blocchi codice usano superfici token, gli input hanno label visibile.
2. **Connect (`/knowledge`, `/customers`, `/integrations`, `/bridges*`):
   collegare o monitorare una fonte.** Ogni vista dice subito che fonte
   e collegata e con che stato testuale: sorgenti KB con tipo e ultimo
   sync, clienti e segmenti con conteggi reali, stato integrazioni con
   righe "Configured" / "Not configured" gia in pagina, bridge con badge
   di stato in testo e avvisi gia presenti (segreto mancante). La form
   di connessione ha label visibili per ogni campo, prima placeholder-only.
3. **Operate (`/webhooks`, `/agent-queue`, `/automations`, `/ops*`,
   `/analytics`, `/admin`): stato del sistema e azione successiva.**
   Webhook e agent queue mostrano conteggi e SLA in testo con numeri
   tabulari; automazioni e ops mostrano lo stato di ogni riga come testo
   oltre al colore; analytics mostra valori testuali espliciti accanto a
   barre e gauge (mai "None" per dato assente); admin dice in testa
   progetto attivo e sezione corrente, con azioni esistenti a target
   coarse e date in `<time>`.

## Stati completi richiesti per vista

- **Loading (non empty):** prima dell'idratazione della sessione
  (`hasHydrated` da `useDashboardSession`, pattern Billing/Moderation) e
  durante il primo caricamento, skeleton esistente con `aria-busy` o
  testo di stato. Mai il copy empty, mai "Connect a session" o "Admin
  JWT required" al primo paint. Dove il caricamento principale e oggi
  solo spinner o testo (matrix, ops runs/settings, analytics room stats),
  skeleton o stato con `aria-busy` al suo posto, stessa fetch.
- **Empty vero:** sessione presente e zero elementi: `EmptyState`
  esistente con copy gia in pagina. Le liste a righe senza `EmptyState`
  usano il testo vuoto esistente invariato.
- **Errore con Retry:** feedback esistente in testa (`ConsoleFeedback`
  dove gia c'e, `Banner` dove gia c'e) e, a lista vuota, blocco di
  errore nella sezione con Retry/Refresh che richiama la stessa fetch
  esistente (`loadSources`, `loadAll`, `loadBridges`, `loadWorkflows`,
  `load`, `reload`, `fetchStats`). Con dati gia presenti l'errore resta
  nel feedback e il contenuto resta visibile.
- **Senza sessione:** dopo idratazione senza token, lo stato esistente
  ("Admin JWT required", "Sign in...") con link esistente a Projects o
  Quickstart. Mai distinto solo dal colore.
- **Senza permesso:** dove il gate esiste gia (admin JWT in knowledge,
  customers, bridges, automations, admin webhook register, ops tools),
  il bottone disabilitato resta con il motivo visibile accanto o sotto,
  collegato con `aria-describedby` dove un hint esiste gia in pagina.
- **Dato mancante in riga:** testo esplicito ("Not configured",
  "Not recorded", "Awaiting first delivery" gia esistente), mai "None",
  mai stringa vuota spacciata per dato. Vale per KPI analytics assenti,
  `fluxychatMessageId` assente nelle deliveries bridge, data di sync KB
  assente.
- **Focus:** outline globale `--brand-text` `.fc-console` (Fase 3) su
  tutti i controlli; nessun override locale che la rimuova.
- **Target coarse:** controlli standalone principali (azioni primarie,
  select, input di form, azioni riga) con
  `[@media(pointer:coarse)]:min-h-11` come nelle viste 04b precedenti.
- **Dark reale:** via token esistenti soltanto. Rimossi localmente alle
  viste di questo blocco: `bg-white/80|90`, `text-slate-*`,
  `bg-slate-50` nei badge, rosso/emerald/amber hardcoded per testo di
  stato, `rounded-xl/2xl` e ombre `shadow-[var(--shadow-2)]` sulle
  superfici toccate, hex testuali `#e5e7eb`/`#6b7280`/`text-blue` in
  admin, chip canale con `backgroundColor` inline in analytics (le
  etichette canale restano testo su token neutro, il colore resta solo
  come dato poi gia accompagnato dal nome testuale). Nessun hex o rgb
  nuovo. Nessun nuovo rescue globale.

## Interventi previsti per vista

1. **Onboarding:** notice di successo e blocco progetto creato su token
   (wash success AA di Fase 3 al posto di emerald hardcoded); label
   visibile per nome progetto e per il textarea di import CLI; blocchi
   codice su token superficie scura esistente (`bg-foreground` con testo
   `bg` deve restare leggibile in entrambi i temi: si usa il pattern
   token gia presente in console per i pannelli codice, nessun hex
   nuovo); strip progresso con `aria-current="step"` sullo step corrente
   e testo step a 12px; chip prompt e bottoni copia con target coarse e
   `aria-label` dove oggi c'e solo `title`; banner review mode a raggio
   token. Step, lock e completamento invariati.
2. **Knowledge:** guard `hasHydrated` anti flash senza token; label
   visibili per nome sorgente, tipo, URL, titolo documento, contenuto e
   ricerca; lista sorgenti e hit su token hairline (niente `bg-white`,
   niente ombra), data sync in `<time>`, delete in token destructive;
   errore a lista vuota con Retry su `loadSources`.
3. **Customers:** guard `hasHydrated`; label visibili per tutti gli
   input/select/textarea oggi placeholder-only (profilo, segmento,
   campagna con select segmento, canale, channel user ID, merge ID);
   `RoomPicker` non e usato qui, nessuna prop nuova; conteggi statistica
   con `tabular-nums`; riga cliente selezionata con peso e
   `aria-current` oltre al colore; date in `<time>`; badge a 12px (niente
   piu 9px locali); errore a lista vuota con Retry su `loadAll`; hint
   visibile quando Bind/Merge/Record sono disabilitati perche nessun
   cliente e selezionato (testo gia in pagina "click a profile above"
   reso accanto ai controlli).
4. **Integrations:** `IntegrationsStatusCard` dichiara lo stato di
   caricamento della config guest (loading esplicito, non "Not
   configured" falso prima della fetch); token, kit panel e demo SDK
   con label visibili per ogni input/select/textarea oggi
   placeholder-only, select con `htmlFor`/`id`, bottoni icona con
   `aria-label` gia presenti conservati; pannelli a raggio token senza
   `rounded-2xl`; icone decorative a colore pieno Tailwind
   (`text-blue-500`, `text-purple-500`, `text-amber-500`) su token
   muted/foreground; punteggi demo con `tabular-nums`. Nessuna demo
   diventa salvataggio reale: le demo restano etichettate in-memory come
   oggi.
5. **Bridges:** guard `hasHydrated`; label visibili per piattaforma,
   nome bridge, bot token, segreto di firma, mapping (con `RoomPicker`
   tramite prop `label` esistente) e segreti di patch; riga bridge
   selezionata con peso e `aria-current` oltre al ring; `None` in
   deliveries sostituito da "Not recorded"; date in `<time>`; errore a
   lista vuota con Retry su `loadBridges`. Forms: label associate con
   `htmlFor`/`id` per Room (via `RoomPicker` prop `label`), recipient e
   canale; data in `<time>`; Retry su `load` a lista vuota. Matrix:
   skeleton al posto dello spinner nudo, label per homeserver, token,
   bot user, display name e mapping; empty bridge via `EmptyState`
   compatto; date in `<time>`; token appservice rivelato una sola volta
   in blocco warning su token (testo resta leggibile in dark); Retry su
   `loadAll`.
6. **Webhooks:** guard `hasHydrated` anti flash "Mint an admin JWT";
   badge di stato su token (wash AA Fase 3, testo oltre al colore gia
   presente); righe endpoint e deliveries hairline su token (niente
   `bg-white/80`, niente `slate`, niente ombra), URL a capo senza
   troncamento distruttivo su mobile; date in `<time>`, conteggi failure
   con `tabular-nums`; skeleton con `aria-busy`; pannello deliveries con
   prop additiva `hydrated` opzionale e Retry su `load` a lista vuota.
   Register/verify/replay restano dove sono (register in `/admin`,
   resend invariato con conferma esistente).
7. **Agent queue:** guard `hasHydrated`; label visibili per room id e
   nota di enqueue e per la select disposition di ogni riga; filtri
   All/My claims con `aria-pressed` e selezione non solo colore;
   conteggi e SLA con `tabular-nums`, data SLA in `<time>`; stato task
   come testo oltre al colore (invariato nel testo, wash su token);
   skeleton con `aria-busy`; errore a lista vuota con Retry su `reload`
   (il bottone Refresh in testa resta la stessa fetch).
8. **Automations:** label visibili per nome regola, keyword, agent id e
   room id (oggi solo la prima ha `id`); lista su token hairline (niente
   `bg-white/90`); conteggio run con `tabular-nums`; guard
   `hasHydrated`; errore a lista vuota con Retry su `loadWorkflows`.
   Create/run invariati.
9. **Ops builder (`/ops`):** label visibile per il textarea di
   descrizione e per il textarea contesto di ogni template; bottoni
   publish disabled con motivo visibile gia presente (lint in testo)
   collegato con `aria-describedby` dove possibile senza cambiare
   semantica; stati lint come testo oltre al colore (invariati);
   template senza token o senza lista dichiarati come oggi. Nessun
   cambio a draft/publish/run.
10. **Ops runs:** skeleton con `aria-busy` al posto del solo testo
    "Loading"; stato run come testo con `tabular-nums` sui conteggi
    tool call; date in `<time>`; label visibile per email guest e hint
    quando "Send scoped link" e disabilitato (nessuna run o nessun
    token); errore a lista vuota con Retry che richiama la stessa
    `loadKey` esistente. I componenti figli sole-vista
    (`OpsApprovalsSection`, `OpsInputsSection`, `OpsOversightSection`,
    `OpsToolActivity`) ricevono solo gli stessi ritocchi puntuali
    (label gia wrapping verificate, date in `<time>` dove il payload le
    porta, superfici gia hairline); answer input e complete invariati.
11. **Ops settings:** label gia wrapping verificate e conservate; hint
    visibile quando il modello e disabilitato perche LLM agent step e
    spento (testo gia in pagina collegato al campo); stati tool come
    testo nel bottone esistente; loading con `aria-busy`. Le card MCP
    sole-vista ricevono label visibili per gli input oggi
    placeholder-only; semantica patch tool e salvataggi invariata.
12. **Ops guest:** stati esistenti invariati (idle/ok/err con banner);
    bottone conferma con motivo visibile quando il link e incompleto
    (banner warn esistente); fallback Suspense con `role="status"`.
    Nessun cambio a `opsRedeemGuest`.
13. **Analytics:** valori assenti "Not recorded" al posto di "None"
    nelle StatCard (hint invariati); `RoomPicker` con prop `label`
    esistente; label visibili per export format (gia `aria-label`),
    user ID demo journey e input sentiment demo; loading room stats
    con skeleton/`aria-busy` distinto dal testo "Select a room";
    `UsageMeter` e `HealthGauge` con semantica `progressbar` quando
    rappresentano una quota reale (used/limit e valore/max), testo
    "X of Y" e percentuale gia presenti mantenuti; `HorizontalBarChart`
    resta decorativa con valori testuali adiacenti (la barra confronta
    valori non quote: nessun `aria-valuenow` inventato); `DonutChart`
    con `aria-label` che include le fette principali dal payload
    esistente oltre all'etichetta centrale; superfici StatCard/gauge
    a raggio token senza ombra; chip stato demo analytics su token
    neutro con nome testuale (il colore canale resta dato visivo
    secondario, mai unico portatore del nome); tempi journey in
    `<time>`; conteggi con `tabular-nums`. `AnalyticsProCharts` e i
    suoi grafici echarts invariati nella semantica dati: nessuna soglia
    o metrica nuova.
14. **Admin:** superfici locali da `consoleDarkCardClass` sostituite a
    token dove il markup e della pagina (testi `#e5e7eb`, `#6b7280`,
    `text-slate-100`, link/code `text-blue-300`); label visibili per
    Room (via `RoomPicker` prop `label`), User ID (oggi solo
    `aria-label`), webhook URL/eventi/segreto, annuncio, e per riga
    webhook (URL, eventi, nuovo segreto con `aria-label` per id riga);
    date in `<time>`, conteggi in `tabular-nums`; layout inline
    `style={{display:flex...}}` convertito a classi utility token senza
    cambiare ordine visivo; stati loading delle liste gia a bottone
    ("Loading...") conservati, vuoti testuali esistenti invariati;
    bottone annuncio disabilitato senza stanza o testo con hint visibile
    gia presente nel paragrafo di conferma. Le card sole-vista montate
    da admin (`WebhookPlaygroundCard`, `SentDeliveriesCard`,
    `SentContactsCard`, `RealtimeEventInspector`, `UserWatchlistCard`)
    ricevono solo label visibili dove oggi sono placeholder-only e
    superfici token se gia fuori token; handler register/verify/replay,
    mute/ban con conferma e announcement invariati.
15. **Dark/mobile trasversale:** verifica a screenshot light/dark
    desktop 1440 e mobile 390; nessun overflow orizzontale di pagina
    introdotto (le righe esistenti con `truncate` su URL lunghi diventano
    `break-all` dove il markup e toccato); token esistenti soltanto.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- `Section`/`Panel`/`Button`/`Input`/`Banner` legacy in
  `app/components/ui.tsx` (raggi e ombre propri) e primitive condivise:
  non si toccano. Le superfici locali usano classi token dove il markup
  e' della pagina.
- Blocchi codice onboarding/admin (comandi npx, snippet, token rivelati):
  resa scura intenzionale esistente. Si migra a token superficie
  esistenti equivalenti senza hex nuovi; se un token equivalente non
  copre entrambi i temi, il blocco resta dichiarato residuo nel report
  con lo screenshot.
- `OnboardingFeatureCard`: nessun mount nel codice (verificato con
  grep), non si tocca.
- Demo in-memory di `/integrations` e `/analytics` (CRM, KB, link,
  traduzione, journey, sentiment): restano demo client-side con la loro
  etichetta esistente; nessuna diventa persistenza reale in questo step.
- Grafici echarts di `AnalyticsProCharts`: palette e tooltip esistenti
  invariati; i valori devono restare leggibili in testo nelle card
  circostanti gia presenti.
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice, nessun JWT vero.
