# 04b - Blocco B viste residue Tools e Trust: design contract (Fase 4B, redesign-web)

Subagent: Fase 4B blocco B (viste console residue Tools e Trust).
Direzione 1 "Alluminio e hairline" (`02-direzioni.md`), modalita dashboard
VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding trasversali di `01-audit-dashboard.md`,
contract gia committati `04b-layout.md`, `04b-rooms.md`, `04b-settings.md` e
in particolare `04b-rest-a.md` (blocco A: stessi pattern, non ridefiniti):
guard `hasHydrated` anti flash senza sessione e anti falso-empty, skeleton
con `aria-busy`, `ConsoleFeedback` o `Banner` esistente con Retry sulla stessa
fetch esistente, label visibili associate a ogni input (mai placeholder-only),
hint accanto ai controlli disabilitati, liste hairline su token,
`tabular-nums`, `<time dateTime>`, chip stato con testo oltre al colore,
valori mancanti espliciti ("Not configured" o "Not recorded", mai "None"),
blocchi codice e preview su token senza hex nuovi, target coarse 44px sui
controlli standalone, dark reale da screenshot, mobile senza overflow.
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione
primaria per sezione, stati completi e distinguibili, nessun contenuto
inventato, niente em dash nel copy nuovo o toccato).

Perimetro: solo le viste sotto e i componenti montati solo da loro
(verificato con grep). Nessun tocco a chrome/layout, rooms, moderation,
inbox, agents e sottoviste, settings e sottopagine (privacy/security console
gia rifatte), billing, projects/overview/account, blocco A
(onboarding/connect/operate), marketing gia rifatto in 4A, worker, docs,
pacchetti. Nessuna logica di business, routing, data fetching oltre
Retry/Refresh sulle stesse fetch esistenti, auth, API, metadata/SEO, nome
pubblico di componente o prop esistente. Handler esistenti (tool calls
devtools, pipeline middleware locale, card builder playground, scaffold CLI,
domini custom, embed install, search query, transcript export/delete,
governance registry, SOC2 export e DLP scan, verifica hash chain audit,
e-discovery hold/export) semanticamente identici.

Componenti condivisi con viste gia rifatte, non toccati nel loro interno:
`RoomPicker` si usa solo tramite la prop additiva `label` gia esistente ai
mount point; `ConsoleShell`, `ConsolePageHeader`, `ConsoleFeedback`,
`Banner`, `Button`, `Input`, `Panel`, `Section`, `EmptyState`,
`SkeletonCard`, `ConfirmDialog` restano invariati.
Componenti montati solo da questo blocco e quindi toccabili solo per gli
stessi ritocchi puntuali: `Soc2ReportsPanel` (solo `/soc2`, piu il suo test)
e `RoomSentimentPanel` (solo `/search`): solo superfici token, date in
`<time>`, conteggi `tabular-nums`, errore con Retry sulla stessa fetch gia
caricata dal componente; nessun cambio di semantica ne di endpoint.

Verita di compliance intoccabile: nessuna delle viste Trust dichiara una
certificazione ottenuta e questo step non ne aggiunge ne rafforza nessuna.
Su `/soc2`, `/ai-governance`, `/ai-governance/eu-ai-act`, `/soc2/audit-chain`
e `/ediscovery` si riordinano e si rietichettano solo testi gia presenti
(disclaimer "Not a formal SOC 2 attestation" e "Technical controls only, not
legal advice" invariati), con gli stessi handler e gli stessi link. Nessun
contenuto inventato: metriche e stati solo dai payload esistenti.

## Inventario reale delle viste (mount dal codice)

Tutte le route sotto montano `ConsoleShell`: sono console autenticate, non
pagine pubbliche. In particolare `/soc2` e una console (JWT admin da
sessione, fetch `/api/soc2/*`): grep dei marker 4A (`MarketingShell`,
`landing-c`, `brand-text`) in `app/soc2` = 0 occorrenze, quindi `/soc2`
risulta NON gia rifatta in 4A e si tratta come le altre viste console, senza
toccare claim, disclaimer ne link esistenti.

| Vista | Path reale | Tipo | Scopo in 1 riga | Azione primaria esistente |
|---|---|---|---|---|
| DevTools | `/devtools` | console | Playground streaming agente: risposte, tool call, eventi SSE grezzi, Chat API e PostableObject | Preset prompt o invio messaggio ("Send") |
| Middleware | `/middleware` | console | Pipeline LLM locale: stage toggle, config guardrail, test messaggio simulato | "Run through pipeline" |
| Playground | `/playground` | console | Card builder visuale: elementi, preview live, codice generato, invio a stanza | "Copy" codice / "Send" card |
| CLI | `/cli` | console | Scaffold `create-fluxy-chat`: comandi rapidi, demo terminale interattiva, template | "Run step" della demo |
| Custom domains | `/custom-domains` | console | Hostname custom (Cloudflare for SaaS): registrazione, activate, disable, delete | "Register domain" |
| Embed | `/embed` | console | Widget embed: config, snippet di installazione, trigger proattivi, hardening guest | "Save & enable" |
| Search | `/search` | console | Ricerca messaggi keyword/ibrida/semantica con filtro stanza e mood stanza | "Search" |
| Transcripts | `/transcripts` | console | Transcript per utente da worker D1: lista, conteggio, delete con conferma | "Search" per user key |
| AI governance | `/ai-governance` | console | Registry modelli, prompt e tool con risk tier, valutazioni, export evidenze | "Register" per sezione, "Export evidence" |
| EU AI Act | `/ai-governance/eu-ai-act` | console | Classificazione rischio UE, oversight HITL, disclosure, export Annex IV e Art. 50 | "Save agent profile" / export esistenti |
| SOC 2 | `/soc2` | console | Controlli, evidenze, rischi, policy e DLP scan per preparazione SOC 2 | "Refresh" dashboard, export esistenti |
| Audit chain | `/soc2/audit-chain` | console | Hash chain SHA-256 append-only: verifica, entries recenti, archivio R2 | "Re-verify" / "Archive to R2" |
| E-discovery | `/ediscovery` | console | Casi legali, custodian, preservation order, evidenze chain-of-custody | "Create case" |

## Obiettivo in 5 secondi per gruppo

1. **Tools (`/devtools`, `/middleware`, `/playground`, `/cli`,
   `/custom-domains`, `/embed`, `/search`, `/transcripts`): provarlo subito
   senza ambiguita sullo stato.** Ogni vista dice subito se serve una
   sessione (guard `hasHydrated`, mai "Connect a session" o "Admin JWT
   required" al primo paint), cosa e pronto da provare (un campo o un
   preset con label visibile), e con che stato e andata l'ultima azione
   (badge con testo oltre al colore, conteggi `tabular-nums`, date in
   `<time>`). Errori e output su superfici token, mai su palette hardcoded
   slate/rosso/verde che si rompono in dark.
2. **Trust (`/ai-governance*`, `/soc2*`, `/ediscovery`): capire stato,
   evidenza e prossima azione.** In testa, lo stato gia presente nel payload
   come testo (conteggi registry, score di assessment solo se caricato,
   valid/broken della hash chain, conteggi casi e evidenze) con la prossima
   azione esistente accanto (register, export, re-verify, open). Il percorso
   verso la vista successiva (EU AI Act, audit chain, retention) resta un
   link testuale visibile. Nessun claim nuovo: i disclaimer esistenti
   restano dove sono e con lo stesso testo.

## Stati completi richiesti per vista

- **Loading (non empty):** prima dell'idratazione (`hasHydrated` da
  `useDashboardSession`, pattern blocco A) e durante il primo caricamento,
  skeleton esistente con `aria-busy` o testo di stato con `role="status"`.
  Mai il copy empty, mai lo stato senza sessione al primo paint. Dove il
  caricamento principale e oggi solo spinner o testo (ai-governance,
  eu-ai-act, audit-chain, e-discovery, soc2 reports), skeleton o stato
  `aria-busy` al suo posto, stessa fetch. Le viste senza fetch iniziale
  (middleware, playground, cli, devtools) dichiarano lo stato locale
  (idle/running/risultato) con testo, non con un falso loading.
- **Empty vero:** sessione presente e zero elementi: `EmptyState` esistente
  con copy gia in pagina, o il testo vuoto esistente invariato dove non c'e
  `EmptyState`. Assente non e errore: i pannelli risultato di playground,
  middleware e devtools restano "not-run" dichiarati in testo.
- **Errore con Retry:** feedback esistente in testa (`ConsoleFeedback` dove
  gia c'e, `Banner` dove gia c'e) e, a lista o pannello vuoto, blocco di
  errore nella sezione con Retry/Refresh che richiama la stessa fetch
  esistente (`reload`, `loadAll`, `load`, `loadCases`, `runSearch` via
  bottone Search esistente, `handleSearch` transcripts). Con dati gia
  presenti l'errore resta nel feedback e il contenuto resta visibile.
- **Senza sessione:** dopo idratazione senza token, lo stato esistente
  ("Admin JWT required", "Sign in required", "Connect a session") con link
  esistente a Projects o Quickstart, mai al primo paint.
- **Senza permesso o input incompleto:** dove il gate esiste gia (admin JWT
  per custom-domains, embed, transcripts, trust; stanza o token per
  playground send; agente o purpose per eu-ai-act), il bottone disabilitato
  resta con il motivo visibile accanto o sotto, collegato con
  `aria-describedby` dove un hint esiste gia in pagina.
- **Dato mancante in riga:** testo esplicito ("Not configured",
  "Not recorded", "Not synced yet" gia in pagina dove esiste), mai "None",
  mai stringa vuota spacciata per dato. Vale per room assente in una
  preservation e-discovery ("all" resta il testo esistente solo dove il
  payload significa davvero tutte le stanze), data assente, hostname senza
  brand o room di default.
- **Focus:** outline globale `--brand-text` `.fc-console` (Fase 3) su tutti
  i controlli; nessun override locale che la rimuova.
- **Target coarse:** controlli standalone principali (azioni primarie,
  select, input di form, azioni riga, preset e tab) con
  `[@media(pointer:coarse)]:min-h-11` come nelle viste 04b precedenti.
- **Dark reale:** via token esistenti soltanto. Rimossi localmente alle
  viste di questo blocco: `bg-white/80|90`, `bg-slate-950` e testi
  `text-slate-*`/`text-blue-*` nei blocchi codice (sostituiti dal pattern
  token gia usato in blocco A: `bg-foreground` con testo `text-background`
  per i pannelli codice verificati leggibili in entrambi i temi),
  rosso/emerald/amber/blu hardcoded per testi e chip di stato (badge su
  varianti token esistenti: success, warning, destructive, outline),
  `rounded-xl/2xl` e ombre sulle superfici toccate (`rounded-sm`, hairline).
  Nessun hex o rgb nuovo. Nessun nuovo rescue globale.

## Interventi previsti per vista

1. **DevTools:** error banner su token (`ConsoleFeedback` esistente);
   label visibile associata al composer ("Message to the agent") e al
   parametro Chat API (label dal `paramLabel` gia in pagina, oggi solo
   hint sotto l'input); label Postable gia presenti associate con
   `htmlFor`/`id`, asterisco required su token destructive; tab metodo e
   tipo con selezione non solo colore (`aria-pressed`, peso) e target
   coarse; blocchi codice e stream grezzo su token (`bg-foreground`/
   `text-background`), badge stato tool call su token con testo invariato;
   conteggi token `tabular-nums`, timestamp eventi in `<time dateTime>`;
   stato risposta Chat API e Post come testo oltre al colore (invariato
   nel testo). Send, stream, abort, approve/deny inerti e post invariati.
2. **Middleware:** label visibili associate per test message ("Test
   message"), pattern bloccati, max length, cache TTL e log level (oggi
   label scollegate o assenti); toggle stage con stato testuale "Active"/
   "Off" oltre al colore e target coarse; chip pattern bloccati e
   `StatusBadge` su token con testo invariato; risultati pipeline hairline
   su token (niente rosso/ambra/verde hardcoded); output trasformato su
   token come sopra; conteggio stage attivi `tabular-nums`; hint visibile
   quando "Run through pipeline" e disabilitato perche il messaggio e
   vuoto. Configurazione locale e simulazione invariate: nessuna
   persistenza nuova dichiarata.
3. **Playground:** label visibili associate per ogni editor elemento
   (contenuto testuale, stile, label pulsante, id, stile pulsante, URL
   immagine, alt, label/valore campi, intestazioni e righe tabella, room
   di invio), oggi placeholder-only; bottoni icona reorder/remove con
   `aria-label` specifici per elemento e target coarse, azione distruttiva
   su token destructive; toggle formato codice con `aria-pressed` e
   selezione non solo colore; preview card su superficie token
   (`bg-card`, niente `bg-white` ne ombra), badge azioni preview invariati
   come contenuto; codice generato su token come sopra; stato invio come
   testo oltre al colore; hint visibile quando Send e disabilitato
   (nessuna stanza) o quando manca un progetto attivo (gia presente).
   Builder, generazione codice e invio invariati.
4. **CLI:** step demo con stato testuale oltre al colore (completato,
   corrente, da fare) e `aria-current="step"` sullo step corrente, conteggio
   "Step X of 5" in testo; terminale demo su token come sopra (il carattere
   terminale resta un pannello codice token, nessuna palette slate);
   chip step a raggio token senza emerald/blue hardcoded; bottoni copy con
   `aria-label` gia presenti conservati e target coarse, stato "Copied"
   come testo; card template hairline senza ombra hover; comandi rapidi
   invariati nel testo. Demo locale e reset invariati.
5. **Custom domains:** guard `hasHydrated` anti flash senza token; label
   visibili per hostname, room di default e brand name; stato riga come
   testo in badge token (pending/active/disabled oltre al testo gia
   presente); room o brand assenti dichiarati ("Not configured") invece di
   stringa vuota; errore a lista vuota con Retry su `reload` (il Refresh
   in testa resta la stessa fetch); skeleton con `aria-busy`; hint
   visibile quando "Register domain" e disabilitato (nessun hostname o
   nessuna sessione). Register/activate/disable/delete invariati.
6. **Embed:** guard `hasHydrated` anti flash "Sign in required"; label gia
   wrapping verificate e conservate, `aria-label` sul bottone icona rimozione
   regola trigger (oggi icona senza nome); select posizione e input con
   target coarse; stato widget come testo oltre al colore (gia presente,
   invariato); snippet su token come sopra, conteggi hardening
   `tabular-nums`; errore a pannello vuoto con Retry su `reload`. Save,
   disable e validazione stanza invariati.
7. **Search:** guard `hasHydrated` anti flash "Connect a session"; label
   visibile per query ("Search query") e per filtro stanza tramite prop
   `label` esistente di `RoomPicker`; radio mode con selezione leggibile
   (testo invariato) e target coarse sulle label radio; avviso semantic
   mode su token (niente `text-amber-700` hardcoded); skeleton gia presente
   con `aria-busy`; risultati hairline su token, conteggio con
   `tabular-nums`, data/id in `<time dateTime>`, score come testo oltre al
   colore (gia presente); errore con Retry: il bottone Search esistente
   richiama la stessa `runSearch`. `RoomSentimentPanel` (solo questa vista)
   riceve solo superfici token e date in `<time>`.
8. **Transcripts:** pannelli di stato (senza sessione, errore, esito
   delete) su token invece di amber/red/green hardcoded; label gia
   presente associata con `htmlFor`/`id`; chip ruolo su token con testo
   invariato (user/assistant/system oltre al colore); timestamp in
   `<time dateTime>`, conteggio `tabular-nums`; errore con Retry sulla
   stessa `handleSearch` esistente quando presente una user key; hint
   visibile quando Search/Delete sono disabilitati; empty vero distinto da
   loading gia presente, invariato nel copy. Delete con conferma invariata.
9. **AI governance:** skeleton con `aria-busy` al posto del solo spinner;
   label visibili per id modello, provider, tier, id prompt, template,
   id tool e nome tool, select tier associate; liste registry hairline su
   token (niente `bg-white/90`), righe con stato testuale (status e tier in
   testo, invariati) e bottone evaluate con `aria-label` per riga e target
   coarse; conteggi registry `tabular-nums`; valutazioni recenti con
   esito in badge token e data in `<time>` dove il payload la porta;
   errore a registry vuoto con Retry su `loadAll`; hint quando Export e
   disabilitato senza token (gia nel bottone, testo invariato). Register,
   evaluate ed export invariati; nessun claim nuovo.
10. **EU AI Act:** skeleton con `aria-busy`; label gia presenti associate
    con `htmlFor`/`id` dove oggi sono solo testi sopra i controlli; score
    e conteggi assessment `tabular-nums`, stato "No blocking gaps" o
    conteggio severita come testo oltre al colore (invariato); icone stato
    su token accent/destructive invece di emerald/amber hardcoded; gap
    list hairline su token senza `bg-white/90`; select e checkbox con
    target coarse; hint visibile quando "Save agent profile" e
    disabilitato (nessun agente o purpose vuoto: testo gia in pagina sui
    campi obbligatori, reso accanto al bottone). Save, export Annex IV e
    Art. 50 e disclaimer invariati.
11. **SOC 2:** stato senza token dichiarato subito dopo idratazione (mai
    "Admin JWT required" al primo paint): i bottoni export restano dove
    sono con il motivo visibile nel testo di stato esistente; label
    visibile per il campo DLP scan ("Sample text to scan"); conteggi
    dashboard e self-assessment `tabular-nums`, badge con status e conteggio
    come testo (invariati); pannello vuoto sostituito da skeleton solo
    durante il primo load, distinto dal testo "Load dashboard..." esistente;
    output DLP su token come sopra; errore dashboard con Retry su
    `loadDashboard` (il Refresh in testa resta la stessa fetch).
    `Soc2ReportsPanel` (solo questa vista): date in `<time>`, conteggi in
    `tabular-nums`, errore con Retry sulla stessa fetch reports. Nessun
    claim di certificazione aggiunto o rafforzato: disclaimer e link
    esistenti invariati.
12. **Audit chain:** skeleton con `aria-busy` al posto del solo
    "Verifying chain"; stato valid/broken come testo oltre all'icona (gia
    presente, invariato), icona valida su token accent invece di
    `text-green-600`; conteggio entries `tabular-nums`, date entries in
    `<time dateTime>`, hash troncati invariati; lista entries hairline su
    token; errore a lista vuota con Retry su `load` (il bottone Re-verify
    resta la stessa fetch). Verify, export regolari ed export R2 invariati.
13. **E-discovery:** skeleton con `aria-busy` al posto del solo pannello
    "Loading"; label visibili per case number, title, description, nome ed
    email custodian, motivo preservation, itemType, itemId e roomId
    evidenza; `RoomPicker` preservation tramite prop `label` esistente;
    riga caso selezionata con peso e `aria-current` oltre al ring (il
    bottone Open resta l'azione esistente); conteggi stats e casi
    `tabular-nums`, date in `<time>`; "None" in evidenza senza stanza
    sostituito da "Not recorded"; errore a lista vuota con Retry su
    `loadCases`; hint visibili quando Create case e disabilitato (token o
    campi obbligatori mancanti). Create, custodian, preservation ed
    evidence invariati; nessun claim nuovo.
14. **Dark/mobile trasversale:** verifica a screenshot light/dark desktop
    1440 e mobile 390; nessun overflow orizzontale di pagina introdotto
    (URL lunghi e JSON in `break-all`/`whitespace-pre-wrap` dove il markup
    e toccato, tabelle preview con contenitore scroll esistente).

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- `Panel`/`Section`/`Button`/`Input` legacy e primitive condivise: non si
  toccano. Le superfici locali usano classi token dove il markup e della
  pagina.
- Pannelli codice devtools, middleware, playground e cli: migrati al
  pattern token del blocco A (`bg-foreground` con `text-background`). Se in
  dark la resa risulta invertita rispetto all'intento terminale, resta
  leggibile in entrambi i temi per costruzione del token; nessun hex nuovo.
- Demo locali di middleware (simulazione in pagina), cli (terminale
  simulato) e playground (preview): restano demo client-side con le loro
  etichette esistenti; nessuna diventa persistenza reale in questo step.
- Bottoni Approve/Deny inerti in devtools (tool call in attesa): invariati
  per vincolo (handler inesistenti nel codice attuale, nessuna semantica
  nuova introdotta).
- `Composer` devtools e primitive chat in `components/ui`: non toccate;
  si aggiunge solo il nome accessibile al mount point della pagina.
- Grafici e barre di `RoomSentimentPanel`: colori dato esistenti invariati
  nella semantica, accompagnati dal testo mood e dai conteggi gia presenti.
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice, nessun JWT vero.
