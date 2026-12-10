# 04a : Features pubblica (indice e realtime): design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (sezione features) · Direzione 1 «Alluminio e hairline» (`02-direzioni.md` §Direzione 1),
token Fase 3 (`03-tokens.md`), pattern contract e wrapper scoped di `04a-home.md`, `04a-pricing.md`,
`04a-compare.md`, `04a-trust.md`; finding F-14 (`01-audit-landing.md`, 54 card identiche e link console
da pagina pubblica) e finding realtime in `01-audit-dashboard.md` (pagina pubblica disegnata da console con
breadcrumb «Console» che mandava i guest al sign-in).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti di default,
niente card identiche ripetute, copy specifico senza «seamless/unleash/revolutionize», stati completi,
accessibilità, niente em dash nel copy nuovo o toccato).
Modalità landing: VARIANCE 7–8 / MOTION 4–6 / DENSITY 2–4. Nessun font/lib nuovo, nessuna logica,
routing, data fetching, auth, API o metadata SEO toccati; nomi pubblici dei componenti invariati.
Nessun contenuto inventato: testi, stati di readiness, link e numeri restano quelli già in pagina, nelle
lib collegate o nel protocollo; un claim non verificabile nel codice non viene rafforzato (segnalato nel report).

## Obiettivo della sezione e azioni primarie (una sola per pagina, già presenti)

**Indice `/features`:** orientare in una scansione alla feature page giusta, distinguendo subito cosa è
production da beta, preview, labs, demo, checklist o API/SDK. Primaria già presente in hero: «Get started»
(`HOSTED_PATHS.getStarted`). In chiusura resta primaria solo «Open the playground» (`/demo`, già presente);
«Pricing» in hero e «Why FluxyChat»/«Guides» in chiusura, già presenti come ghost, diventano link testuali
secondari con gli stessi href (pattern trust/compare). La pagina dichiara già che le card aprono la
superficie console dove esiste: la lede resta, nessun href cambia.

**Realtime `/features/realtime`:** spiegare il realtime FluxyChat con evidenza tecnica e portare alla demo
senza registrazione. Primaria già presente: la demo senza registrazione (`/demo`, «Playground»), promossa
da link inline a bottone primario; secondaria testuale già presente: «Stream studio» (`/stream/demo`).
Breadcrumb pubblico già corretto nelle ondate precedenti e verificato in codice
(`ConsolePageHeader`: per `isPublicSitePath`, prefisso `/features` incluso, breadcrumb «FluxyChat ›
Realtime features» con link a `/`): resta intatto, nessuna regressione. Residuo console attivo da correggere:
la barra progetto/room monta per i guest un avviso «Sign in and connect a project» con CTA sign-in a
sorpresa, ma la sessione showcase è solo la guest demo (`useShowcaseSession` chiama `/demo/session` del
Worker, mai il JWT dashboard): la barra viene rimossa da questa pagina pubblica e sostituita dalla nota
«Same SDK as production» già presente, con la demo come primaria.

## Gerarchia e contenuti reali per blocco (con provenienza)

### Indice (`app/features/page.tsx`)

1. **Hero (`page.tsx:466-489`):** eyebrow «Features / readiness», H1 «What runs today. At what level.»,
   lede esistente (production = persistenza Worker, auth, tenancy e test, non SLA hosted; le card aprono la
   console dove esiste). Meta esistente con conteggi calcolati in pagina (`FEATURE_ITEMS.length`,
   production, non production).
2. **Banner e legenda (`page.tsx:491-502`):** «Preview - static overview.» esistente e legenda dei sette
   stati con definizioni già scritte (`FEATURE_STATUS_LEGEND`). Testi invariati.
3. **Gruppi (`page.tsx:504-535`, dati `GROUPS` e `FEATURE_STATUS`):** i cinque gruppi esistenti (AI &
   agents; Multi-platform & messaging; Enterprise & compliance; Live, events & community; Developer
   experience) con intro, titoli, descrizioni, hrefLabel e stato di readiness già scritti per ogni voce.
   Nessun nuovo stato, nessuna feature aggiunta o tolta: il conteggio e l'errore per label mancante
   (`UNLABELED_FEATURES`) restano invariati. La voce «Realtime feature showcase» linka `/features/realtime`
   con stato production già dichiarato: è il ponte verso la seconda pagina di questa sezione.
4. **Chiusura (`page.tsx:537-548`):** «Try it in a room.» esistente, primaria `/demo`, secondarie `/why`
   e `/guides` già presenti.

### Realtime (`app/features/realtime/page.tsx`)

1. **Intestazione (già in pagina):** titolo «Realtime features» e descrizione esistente (demo SDK live
   contro Worker demo room o sessione guest, per chat, streaming, location, collab, game, IoT, fleet,
   spatial, omnichannel). Breadcrumb pubblico da `ConsolePageHeader` invariato.
2. **Evidenza tecnica (righe nuove, fatti già scritti altrove nel repo):**
   - *Presence:* le descrizioni `REALTIME_FEATURES` in `components/showcase/realtime-feature-content.ts`
     (streaming: i conteggi presence si aggiornano sullo stesso WebSocket della stanza, senza pub/sub
     separato; chat: presence sulla stessa socket) e il tipo `presence_patch` in
     `packages/protocol/src/event-types.ts`.
   - *Seq e resume:* `packages/protocol/src/event-types.ts:72` («client sends lastSeq; server replays
     room_message_events with seq > lastSeq») più la voce indice «Reconnect and history», con il suo limite
     già dichiarato (il refresh durante lo stream non è una garanzia E2E pubblicata).
   - *Offset replay (AI transport):* descrizione `REALTIME_FEATURES` ai-transport (replay basato su offset,
     sessioni che sopravvivono a disconnect e cambio device; l'offset è il contratto).
   Nessun numero nuovo: «one-update-per-second» della location resta solo nella sua showcase, non promosso
   a claim di pagina.
3. **Demo (`page.tsx:44-54`):** frase esistente «Same SDK as production. No-signup version» con link
   `/demo` promosso a primaria e link `/stream/demo` («Stream studio») come secondario testuale.
4. **Showcase a tab (`page.tsx:56-112`):** tablist e pannello invariati (14 feature da `REALTIME_FEATURES`,
   montate una alla volta, solo le componenti showcase già montate). Cambiano solo target minimo dei tab,
   colore del focus e assenza della barra progetto/room.

Montati davvero dalle due pagine, oltre alle pagine stesse: `MarketingShell` e `SimulatedPreviewBanner`
(indice, fuori perimetro di modifica); `ConsoleShell`, `ConsolePageHeader`, `useShowcaseSession` e le
componenti showcase (realtime, fuori perimetro di modifica). Nessun'altra superficie viene toccata.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Wrapper scoped per pagina:** `.featuresPage` sull'indice (dentro `MarketingShell`, come pricing e
  trust) e `.featuresRealtimePage` su realtime (dentro `ConsoleShell`, con alias locali ai token globals
  così le classi landing bottone funzionano senza antenato `.root`). Classi condivise `.page*` e console
  intatte altrove; override solo sotto i due wrapper.
- **Indice senza carrozze identiche:** le 54 card diventano righe hairline per gruppo (titolo e chip di
  stato, descrizione, link standalone a ≥44px). Lo stato resta quello già mappato in `FEATURE_STATUS`:
  production si distingue per testo in `--accent-text` (AA), beta/checklist in `--brand-text`, gli altri
  stati restano etichetta testuale in inchiostro secondario (mai colore da solo). Tipografia mappata sui
  token Fase 3 (`--type-h1/h2/lead/label`, minimo 12px anche per chip, legenda e meta, oggi sotto soglia).
  Hover di riga dichiarato; focus-visible già globale sotto `.root` in `--brand-text`, verificato a screenshot.
- **Realtime in contesto pubblico:** rimossa la barra progetto/room con CTA sign-in per i guest; primaria
  demo senza registrazione; righe di evidenza presence/seq/offset con gli stessi fatti citati sopra;
  tab a ≥44px con focus in `--brand-text` (oggi `ring-ring`, ruolo ambiguo console). ConsolePageHeader,
  tablist, logica di sessione e showcase invariati.
- **Mobile e dark:** righe che impilano titolo, descrizione e link senza scroll orizzontale ne interno a
  tabelle (nessuna tabella in queste due pagine); target ≥44px per controlli standalone (link riga, tab,
  azioni); verifica dark da screenshot su entrambe le pagine, solo token esistenti.

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a fine lavoro):
desktop 1440 e mobile 390, light e dark, per entrambe le pagine, salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-features\` e aperti e letti prima del report.
`typecheck` dashboard verde (heap 8192), lint mirato sui file toccati a 0 errori, `build` verde,
grep em dash sulle righe aggiunte pari a 0. Nessun commit (committa il coordinatore).
