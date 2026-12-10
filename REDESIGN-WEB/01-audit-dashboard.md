# 01 — Audit dashboard autenticata (redesign-web, Fase 4B prep)

Subagent: `audit-dashboard` · Branch: `redesign-web` @ `fa9bf135` · Data: 2026-12-10
Perimetro: `apps/dashboard/app` + `apps/dashboard/components` (console, home, rooms/chat, agents, automations, moderation, settings, billing, inbox, onboarding, demo pubblica). Landing esclusa (altro audit); solo confine header/login.
Skill caricati: `design-taste-frontend`, `anti-ui-slop`. `frontend-design`/`web-design-guidelines` non disponibili: applicati i principi (font distintivi, no gradienti viola/blu di default — **non osservati** nella console campionata, no card identiche ripetute, copy specifico, stati completi, accessibilità).
Metodo: lettura statica markup+stati. Screenshot: solo redirect login (sotto). Viste autenticate = **audit statico dichiarato**, nessun dato/credenziale inventato. Nessuna modifica a codice, routing, API, auth, metadata, nomi pubblici.

Severità: **P1** blocca il compito o induce errore · **P2** degrada scansione/accessibilità/consistenza · **P3** rifinitura.

## Screenshot (ambiente locale)

| File | Cosa prova | Esito |
|---|---|---|
| `…/redesign-shots-dashboard/prod3116-dashboard-redirect-1440.png` | `next start` pre-costruito su porta 3116 (mio server, chiuso a fine audit): `/dashboard` → 307 Clerk hosted | Card Clerk centrata orizzontalmente ma nel terzo superiore del viewport 1440×900, ampio vuoto sotto; CTA arancione «Continue», footer «Development mode». Confine ok ma scollegato dal sistema console (nessun richiamo a tenant/progetto). |
| `/demo` su 3116 | — | **Non catturata**: route senza risposta entro 25s in questo ambiente (curl `000`; log server `Failed to proxy …/demo socket hang up` — manca il worker). Audit demo = statico. |
| dev server preesistente 3115 | `next dev --port 3116` rifiutato („Another next dev server is already running… 3115“ PID 25760) | Non toccato/killato. La 3115 risponde 500/proxy rotto (`socket hang up` nei log `.next/dev`): problema di ambiente, **non** un finding UI; screenshot scartato. |
| 3109 | — | Mai usata (occupata dall'utente, come da consegna). |

## Mappa delle viste principali (dal codice)

| Superficie | Route | Shell/header | Stati presenti nel codice |
|---|---|---|---|
| Chrome console | tutte le console route | `app/layout.tsx:51-53` → `ConsoleChrome` (`app/components/console-chrome.tsx:34-72`): sidebar + mobile nav + project chip + banner; onboarding esclusa (`:22-32`) | skip-link `:48-53`, auth-gate spinner `:27-34` in `console-auth-gate.tsx` |
| Navigazione | sidebar 9 gruppi, ~60 voci | `console-nav.ts:79-228` (Build/Agents/Connect/Operate/Trust & compliance/AI & dev tools/Platform/Labs/Account), `console-sidebar.tsx:167-205`; mobile `console-mobile-nav.tsx:17-135`; palette ⌘K `console-command-palette.tsx:261-317` | locked-by-quickstart, active da URL |
| Home console | `/dashboard` | `ConsoleShell` + `ConsolePageHeader` (`app/dashboard/page.tsx:94-112`) | checklist sessione, card Operate, Worker/SLO, Notifications/Inbox overview |
| Rooms (chat) | `/rooms` | `ConsoleShell` (`rooms/page.tsx:530-538`); pannello assistente, crea, lista cartelle, dettaglio/edit, membri | Banner errori `:539-566`, 2 `ConfirmDialog` `:985-1010`, empty custom `:682-702` |
| Agents | `/agents`, `/agents/[id]`, `/new`, sottoviste | layout proprio con header+sidebar (`agents/layout.tsx:64-104`) | template grid, install, feedback nel context |
| Automations | `/automations` | `ConsoleShell`+header (`automations/page.tsx:90-107`) | **modello**: Skeleton `:134-138`, EmptyState `:140-149`, ConsoleFeedback `:109`, gate token `:111-114` |
| Moderation | `/moderation` | `ConsoleShell`+header (`moderation/page.tsx:415-428`) | StatTile `:444-454`, skeleton `:457-461`, empty `:463-468`, 3 ConfirmDialog `:748-787` |
| Settings | `/settings` + ~22 sottoviste | hub `settings/page.tsx`, strip `settings-nav.tsx:14-55` via `settings/layout.tsx:12-18` (sidebar non le contiene, v. `console-page-header.tsx:29-32`) | catalogo filtrato, card account `:164-209`; sottoviste campionate via grep (Skeleton/Empty diffusi, es. retention) |
| Billing | `/billing` | `ConsoleShell max-w-3xl` (`billing/page.tsx:178-184`) | load manuale `:186-224`, skeleton custom `:226-245`, barre quota `:290-341`, confronto piani `:378-407` |
| Inbox | `/inbox` | `ConsoleShell max-w-5xl` (`inbox/page.tsx:130-147`) + pannelli Approvals/Ops `:149-154` | tab `:218-233`, skeleton `:245-249`, empty per sezione, Banner errore `:236` |
| Onboarding | `/onboarding` | senza sidebar (`console-chrome.tsx:22-32`), wizard `onboarding/page.tsx` + `onboarding-playground.tsx` | progress strip, barra sticky `:37-64`, blocker hint `:61-63` |
| Demo pubblica | `/demo` | pagina autonoma, **secondo `<main>`** (`demo/page.tsx:329`) dentro il `<main>` root (`layout.tsx:51`) | loading `:338-348`, errore+retry/simulated `:351-381`, Turnstile `:384-397`, read-only SCENE `:423-435` |
| Analytics (campione extra) | `/analytics` | header+feedback (`analytics/page.tsx:413-419`), grafici `components/analytics/analytics-charts.tsx` | loading testuale `:480-486`, valori `None` `:465-476`, donut `role=img` `:165-166` |

Pattern condivisi esistenti (da riusare, non reinventare): `EmptyState`/`SkeletonCard` (`components/ui/EmptyState.tsx:20-69`, `SkeletonCard.tsx:4-18`, riesportati in `app/components/ui.tsx:189-191`), `ConfirmDialog` (`app/components/confirm-dialog.tsx:25-65`, distruttivo di default senza busy-state), `ConsoleFeedback` (error/notice con `role=alert/status`, `console-feedback.tsx:14-19`), `Banner` (`ui.tsx:16-36`).

## Problemi trasversali (sistemi)

1. **P2 — Due sistemi Button coesistenti.** `app/components/ui.tsx:156-187` (`h-8 rounded-md`, varianti primary/neutral/…) vs `components/ui/button.tsx:7-43` (`rounded-lg`, hover `-translate-y-px`, loading integrato). Le pagine importano entrambi (es. `agents/page.tsx:7-9`). Stessa azione, due altezze/padding/hover diversi.
2. **P2 — Raggi incoerenti.** Token `--radius: 0.125rem` (`globals.css:53`) ma Section `rounded-2xl` (`ui.tsx:54`), card `rounded-xl/2xl` sparse, bottoni `rounded-lg`, override console input `2px` (`globals.css:1341-1346`). Nessuna scala unica leggibile.
3. **P2 — Tipografia: drift dal design doc.** `DESIGN.md:14-20` dichiara Geist/Syne; il codice carica Schibsted Grotesk + Martian Mono (`app/landing/c-fonts.ts:1-14`) e `.font-heading` = stesso sans del body (`globals.css:182-188`): gli heading si distinguono solo per peso/dimensione. In console l'H1 è in scala marketing (`clamp(2rem,3vw,2.75rem)`, `console-page-header.tsx:101`) sopra contenuti operativi da 14px: gerarchia invertita, spreco verticale (`mb-7 pb-5`, `:42`).
4. **P2 — Hardcode slate/white fuori token (rischio dark mode).** Classi `bg-white/80|90`, `bg-slate-50`, `text-slate-600/700` in home (`dashboard/page.tsx:252,287,234`), rooms (`rooms/page.tsx:680,769`), automations (`:151`), palette (`console-command-palette.tsx:175-255` interamente slate). Su tema scuro le superfici restano chiare: contrasto e identità si rompono. Da verificare a schermo in Fase 4B; evidenza codice certa.
5. **P2 — Doppio accento brand.** Console: verde `#1e8c4e` ring/brand (`globals.css:48-52`); logo/CTA: arancione `#ff6a1a` (`:67-68`); Clerk `#c2410c` (`:91`). `DESIGN.md:31` prescrive arancione+un accento per vista: in pratica due identità competono.
6. **P2 — Skip-link non è il primo tabbable.** Lo skip-link è dopo sidebar/mobile-nav/project-chip (`console-chrome.tsx:40-53`) e dopo l'header globale: da tastiera si attraversano decine di link nav prima del contenuto. (Focus ring globale esiste ed è buono: `globals.css:1319-1322`.)
7. **P3 — Micro-copy a 9–11px ovunque.** Label gruppi nav 11px mono (`console-sidebar.tsx:92,141`), badge agenti 9px (`agents/page.tsx:174,178`), timestamp inbox 11px (`inbox/page.tsx:272`). Il `--text-muted #595b57` su `#f3f3f0` è ≈6:1 (AA ok): il problema è dimensione/densità, non il contrasto del token. Eccezione: icone `text-slate-400` (`dashboard/page.tsx:172`, ~2.9:1) — decorative (`aria-hidden`) con testo adiacente, severità bassa.
8. **P3 — Nessuna tabella semantica campionata.** Dati tabulari resi con liste/barre (billing, moderation, analytics): su mobile le righe `flex-wrap` vanno a capo in modo imprevedibile. Nessun `<table>` trovato in analytics/billing/moderation campionati.

## Per superficie

### Chrome / navigazione
- **P2 Densità/scoperta.** ~60 voci in 9 gruppi collassabili (`console-nav.ts:212-228`); aperto di default solo Build. Le `description` esistono nel modello (`:58-65`) ma la sidebar non le mostra (solo label+icona, `console-sidebar.tsx:48-63`): voci nuove/enigmatiche (es. «Processes» `:116`) senza contesto. La palette ⌘K invece le mostra (`console-command-palette.tsx:232-236`) — due livelli di informazione diversi per lo stesso oggetto.
- **P2 Tastiera — stati locked.** Le voci bloccate da quickstart sono `<span aria-disabled>` non focalizzabili, spiegazione solo in `title` (`console-sidebar.tsx:33-45`, mobile `console-mobile-nav.tsx:95-107`): l'utente tastiera non le incontra mai e non riceve il perché dalla voce stessa.
- **P2 Header confusion.** In console l'header globale mostra solo «Console» + tema/auth (`Header.tsx:24-74`); il contesto progetto sta in una riga separata (`console-chrome.tsx:44-46`, duplicata mobile `:44-47`). Tre strisce prima del contenuto (header, chip/project, banner superficie) + sidebar logo ridondante (`console-sidebar.tsx:172-176`) vs header mobile (`Header.tsx:26-33`).
- **P3 Mobile nav.** Griglia di sole label senza icone (`console-mobile-nav.tsx:89-127`, target 44px corretti): comprensibile ma gruppi aperti occupano tutta la viewport; la voce attiva è indistinguibile se non per il bordo.
- **P3 Palette.** Funziona da tastiera (⌘K/Ctrl-K `:266-278`, frecce), ma gli `option` sono `<button>` tutti tabbabili (`:212-224`) invece di un unico controllo con `aria-activedescendant`: Tab attraversa l'intera lista.
- Positivo: breadcrumb con `aria-current` (`console-page-header.tsx:49-98`), gruppi auto-aperti sulla pagina corrente (`console-sidebar.tsx:129-146`).

### Home console (`/dashboard`)
- **P2 Stati.** Nessuno skeleton: prima dell'idratazione la sessione mostra il copy «Run the quickstart…» (`dashboard/page.tsx:118-126`) — flash di stato sbagliato per chi è già connesso. `install`/`invite` sono hardcoded `false` (`:70-71`): due righe permanentemente «non fatte» (mitigate da «optional», `:189`).
- **P2 Card identiche ripetute (anti-slop).** «Operate» (`:247-262`) e «Quick links» (`:282-297`) sono due griglie dello stesso componente link-only (label+description, icone del modello non usate), ~13 voci che duplicano la sidebar senza conteggi/stato. La sezione Sessione domina; il lavoro quotidiano (rooms/inbox) è sotto.
- **P2 Dark mode.** Card `bg-white/80` (`:252,287`) e blocchi `bg-slate-50/text-slate-600` (`:165,234-235`).
- **P3** Checklist sempre aperta (`<details open>`, `:135`) benché lunga; copy metanarrativa «live in one catalog so the main console stays…» (`:302`) rivolta all'operatore interno, non all'utente.

### Rooms / chat (`/rooms`) — superficie a maggior traffico
- **P1 Gerarchia.** Ordine verticale: banner seed → `AssistantRoomPanel` (`:568-573`) → sezione «Session» con un solo bottone Load (`:575-579`) → crea room → lista/dettaglio. Le tre azioni di creazione (Create / Decision Room / Enterprise Agent Room, `:599-621`) hanno pari peso e si spiegano solo via `title` tooltip (`:610,618`): il presete giusto è invisibile finché non ci passi sopra.
- **P2 Stati di caricamento assenti.** Nessun `SkeletonCard`: caricamento = testo del bottone («Loading…» `:576-578`) e «Loading members…» (`:1064`); la lista mostra il copy di empty (`roomsEmpty`, `:682-702`) anche durante il load (nessun guard su `loading`) → falso vuoto al primo paint. Fallback lazy = `<p>` nudo (`:41`).
- **P2 Superfici fuori token.** Pannelli lista/dettaglio `bg-white/90 … backdrop-blur` (`:680,769`) contro `surface-card` del resto della console.
- **P2 Accessibilità form.** Input nome modifica room senza `<label>` (solo placeholder, `:784-789`); label «Folder» è uno `<span>` non associato al `<select>` (`:803-816`). Il form crea ha label corrette (`:588-590`) — pattern applicato a metà.
- **P3 Distruttivo incoerente.** Delete room e rimozione membro hanno `ConfirmDialog` (`:985-1010`, positivo); l'eliminazione cartella è immediata al click sulla «×» (`:715-723`, `removeFolder` `:193`) senza conferma né undo visibile.
- **P3** Empty lista custom ben scritta ma non usa `EmptyState` (`:683-702`): terzo pattern empty dopo componente e `ConsoleFeedback`.
- Non campionato in dettaglio: pannelli avanzati oltre `:820` e il componente chat vero (fuori perimetro `apps/dashboard`, pacchetto UI) — da includere in Fase 4B.

### Agents (`/agents`)
- **P2 Stati.** Template iniziali = starter hardcoded (`page.tsx:18-69,83`); se il marketplace remoto fallisce, `catch` silenzioso (`:94-96`) e restano i starter: impossibile distinguere «catalogo vero» da «fallback». Nessuno skeleton.
- **P2 Feedback inaccessibile.** Errori/notice sono `<p>` colorati senza `role` (`:140-142`), mentre il layout usa `ConsoleFeedback` con live-region (`agents/layout.tsx:92`): due pattern nella stessa schermata. Il bottone Install è `disabled` senza token (`:189`) ma il ramo d'errore «Connect a project session first» (`:103-106`) è irraggiungibile da click: nessuna spiegazione visibile accanto al controllo disabilitato.
- **P2 Gerarchia.** Layout mantiene H1 «Agents» per tutte le sottoviste (commento `:19-21`): new/platform/observability si intitolano allo stesso modo a schermo (solo `<title>` cambia).
- **P3** Badge categoria/tag a 9px (`:174-181`); card template identiche tra loro (`:155-198`) con micro-gradiente sull'icona (`:161`).

### Automations (`/automations`) — riferimento positivo, con riserve
- Stati esemplari: skeleton+`aria-busy` (`:134-138`), `EmptyState` con azione che fa focus al form (`:140-149`), gate token chiaro (`:111-114`).
- **P2 Accessibilità.** Solo il primo input ha `id`; keyword/agent/room sono placeholder-only (`:121-126`), nessuna label visibile.
- **P3** Lista `bg-white/90` (`:151`, tema scuro); il form «Create rule» resta sopra la lista anche con workflow esistenti (densità); il notice espone gergo API all'operatore: «activate via PATCH» (`:67`). Stato workflow in badge outline senza codifica colore (`:157`).

### Moderation (`/moderation`)
- **P1 Contenuto troncato.** Ogni evento della coda HITL mostra il messaggio in **una riga troncata** (`truncate`, `:490`): il moderatore deve giudicare testo che non si vede; nessun expand/report completo campionato. Click ovunque sulla riga = toggle selezione (`<label>` `:472-504`): facile sbagliare selezione su righe interattive dense.
- **P2 Dati mancanti ambigui.** StatTile mostrano «None» sia per zero vero sia per dato non caricato (`:446-450`, es. `flaggedTotal ?? "None"`), indistinguibile a vista.
- **P2 Azioni bulk lontane.** La barra batch compare sotto l'intera lista (`:509-535`), non sticky né con conteggio selezione visibile in testa.
- **P3** Severity in badge outline senza colore (`:484`); form mute/ban placeholder-only (`:540-546`) e conferma condizionata alla completezza campi (`:550-551,560-561`) — comportamento da verificare a runtime in Fase 4B, pattern fragile a lettura statica.
- Positivo: skeleton `:457-461`, empty con suggerimento «clear the room filter» `:463-468`, 3 `ConfirmDialog` per azioni irreversibili.

### Settings (`/settings` + sottoviste)
- **P2 Gerarchia hub.** Il catalogo (22 voci in box identici, `page.tsx:100-136`) precede «Your account» (`:164`): profilo/API/notifiche — il 90% dei casi d'uso — sono sotto l'indice completo. Le stesse destinazioni compaiono due volte (catalogo + card `:166-209`).
- **P2 Falso empty.** `loadStatus` ha `catch {}` vuoto (`:50`): se il profilo non carica, la card mostra «No status set» (`:186`) come stato vero.
- **P3** Nessun risultato filtro = `<p>` nudo (`:145`), non `EmptyState`; strip sottoviste `overflow-x-auto` senza affordance di scroll (22 voci, `settings-nav.tsx:29`), attiva solo `bg-muted` (`:44-47`).
- Positivo: ricerca filtro nel catalogo (`:92-99`) con `aria-label`; sottoviste campionate (retention, usage, support…) usano diffusamente Skeleton/Empty/Confirm.

### Billing (`/billing`)
- **P2 Attrito.** La pagina all'apertura richiede il click «Load plan and usage» (`:186-190`): il dato chiave (piano+quote) non si carica da solo; se mancano JWT/progetto il bottone resta disabilitato con spiegazione testuale sotto (`:191-222`, onesta ma tutta da leggere).
- **P2 Barre quota inaccessibili.** Riempimento solo-c`<div>`, nessun `role=progressbar`/`aria-valuenow` (`:332-334`); soglie comunicate solo a colore verde/ambra/rosso (`:57-59`) senza percentuale testuale (ci sono solo usato/limite `:328-330`).
- **P3 Coerenza.** Skeleton custom invece di `SkeletonCard` (`:226-245`); stili inline per il layout azioni (`:273`) e bottoni `bg-brand hover:#e8614d` fuori varianti (`:274,277,394`); CTA «Upgrade» duplicata in header sezione e nelle card piano. Prosa tecnica lunga («402 quota_exceeded», guardrail Cloudflare `:343-376`) spinge il confronto piani sotto il fold.
- Positivo: warning soglia ≥80% (`:316-321`), stati paymentsEnabled gestiti con copy chiaro (`:282-287`).

### Inbox (`/inbox`)
- **P2 Gerarchia.** Prima del feed personale stanno i pannelli Approvals e Ops (`:149-154`): approvazioni operative dominano menzioni/non letti dell'utente. Il «Items feed» è limitato alla tab All e tagliato a 12 (`:156-191`).
- **P2 Tab non semantiche.** Filtri sono `<button>` semplici senza `role=tablist`/`aria-selected` (`:218-233`); conteggio tab «All» sempre 0 (`:122`).
- **P2 Form.** Input follow-up placeholder-only senza label (`:372-383`).
- **P3** Stati incoerenti tra sezioni: «You are caught up» è un `<p>` (`:292`) mentre menzioni/snoozed/follow-up usano `EmptyState`. Skeleton ed empty presenti (`:239-265`), errore via `Banner` (`:236`): precedence corretta ma da preservare in redesign.

### Onboarding (`/onboarding`)
- **P3** Pattern buono: niente sidebar (focus), barra azioni sticky (`onboarding-playground.tsx:37-64`), bottone disabilitato + hint testuale del blocco (`:61-63`) — da generalizzare (cfr. Agents/Billing).
- **P3** Notice verde senza live-region e auto-dismiss a 4s (`onboarding/page.tsx:36-38`); banner review-mode è `<p>` centrato (`:26-34`). Progress strip e singoli step non letti riga per riga: audit statico limitato al wrapper in questa fase.

### Demo pubblica (`/demo`)
- **P2 Landmark duplicato.** La pagina renderizza un secondo `<main>` (`demo/page.tsx:329`) dentro il `<main>` di root (`layout.tsx:51`), contro la regola dichiarata nel codice stesso (`console-chrome.tsx:54`).
- Stati solidi a lettura: loading con testo visibile (`:338-348`), errore con «Try again» + preview simulata etichettata (`:351-381`), sessione read-only dichiarata «SCENE» senza composer (`:423-435`) — copy onesta, nessun contenuto inventato.
- **P3** Bottoni custom con focus diverso dai `Button` condivisi (`:364-378`); hero+sfondo animato prima della chat provabile (`:330-335`): la superficie prodotto compete con l'azione. Badge live/read-only a colori (`:406-407`) — contrasto non verificabile senza screenshot (demo non catturata, v. sopra).

### Analytics (campione)
- **P2** Loading = riga di testo (`analytics/page.tsx:480-486`), niente skeleton; KPI assenti mostrati come «None» (`:465,470,475`) confondibili con zero.
- **P3 Grafic**i: donut con `role="img"` e `aria-label` = sola etichetta centrale (`analytics-charts.tsx:165-166`); la legenda testuale adiacente (`:173-183`) compensa in parte per screen reader, ma il riassunto sonoro non include le fette.

### Confine pubblico/autenticato
- Header condiviso corretto nel distinguere console/landing (`Header.tsx:17-36`), ma in console non offre né ricerca né progetto (v. Chrome). Redirect login verificato a runtime (307 → Clerk hosted, screenshot): il passaggio console→Clerk→console perde il contesto progetto (la destinazione è solo `redirect_url` verso la route).

## Priorità per la Fase 4B

1. **Prima vista: Rooms (`/rooms`, lista+dettaglio+creazione).** È la superficie operativa quotidiana (entrare e parlare in room), concentra i problemi peggiori (P1 gerarchia azioni di creazione pari-peso con tooltip-only, P2 stati di caricamento assenti con falso-empty, superfici fuori-token, form senza label) e fissa i pattern list-detail-edit che home/inbox/agents riusano. La home è soprattutto link duplicati: si riprogetta bene solo dopo rooms.
2. **Prerequisito trasversale (piccolo, prima di rooms):** unificazione Button/radius + token (niente `bg-white/*`/`slate-*` nelle superfici console) + skip-link come primo elemento focalizzabile + font-heading distinto (o scala H1 console ridotta). Senza questo, ogni vista riprogettata eredita incoerenza.
3. **Subito dopo:** Moderation (P1: testo segnalato troncato in una riga — sblocca il compito; poi bulk-bar sticky e «None»→stato esplicito), quindi Inbox (gerarchia Approvals/Ops vs personale, tab semantiche) e Agents (stati marketplace onesti, feedback con live-region, install disabilitato spiegato come in onboarding).
4. **Pattern da copiare:** Automations per stati (skeleton/empty con focus-action), onboarding per hint sui controlli disabilitati, moderation per ConfirmDialog distruttivi. Da evitare dappertutto: card-link identiche senza stato (home), placeholder come unica label, «None» per dato mancante, `catch {}` silenziosi che mostrano empty finti (settings status, agents marketplace).

## Limiti di questo audit

- Nessuna credenziale reale usata: viste autenticate valutate da codice; screenshot solo login-redirect. Demo non catturata (ambiente senza worker). Contrasto dark-mode dei blocchi hardcoded affermato da classi, non misurato a schermo.
- Campionati per intero: chrome/nav/palette, home, agents index+layout, automations, inbox, billing, onboarding wrapper. Campionati a sezioni: rooms (fino al dettaglio membri), moderation (coda+blocklist), settings hub, demo (stati), analytics (stati+grafici). Non letti riga per riga: sottoviste agents/settings secondarie, pannelli avanzati rooms, step interni onboarding, componente chat del pacchetto UI.
- Albero di lavoro con modifiche pre-esistenti non committate rilevato all'avvio (`git status`): nessuna toccata da questo audit.
