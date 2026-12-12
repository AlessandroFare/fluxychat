# 05 - Gate finale Fase 5 (redesign-web)

Branch: `redesign-web` @ `421e9eef` (blocco D). Range redesign verificato:
`fa9bf135..HEAD`, 27 commit (Fase 1 docs, Fase 3 token, 4A pubbliche, 4B
console blocchi A-D). `origin/main` e a `d8beaac0`; il range
`origin/main..HEAD` include anche le wave E2EE gia committate prima del
redesign, quindi per dipendenze, media e conteggi route si usa la base
redesign `fa9bf135`. Data: 2026-12-12. Nessun push e nessun commit in
questo giro: i file del gate restano nel tree per il coordinatore.
Skill caricate: `fixing-accessibility`, `fixing-metadata`,
`fixing-motion-performance`, `anti-ui-slop`. Nota di metodo: `rtk` non
era nel PATH della shell usata, i comandi sono stati eseguiti senza
prefisso `rtk`. Dev server di verifica sulla 3115
(`pnpm exec next dev --webpack -p 3115 -H 127.0.0.1`, env di solo
processo `NEXT_PUBLIC_FLUXY_E2E_SELF_HOST=1`, chiavi Clerk svuotate,
solo `http://127.0.0.1:3115`): spento a fine giro, porta 3115 libera
(verifica `Get-NetTCPConnection` dopo lo stop: nessuna listen).

## 1. Comandi eseguiti ed esiti

| Comando | Esito |
|---|---|
| `tsc --noEmit` (heap 8192) in `apps/dashboard` | exit 0, prima e dopo i fix di gate |
| Lint completo `eslint .` (vedi nota sotto) | exit 0, 0 errori, 38 warning preesistenti |
| Lint mirato sui 4 file tsx toccati dai fix | exit 0, nessun warning |
| Vitest mirati (20 file, elenco sotto) | exit 0, 20 file e 95 test passati |
| `pnpm build` dashboard completa | exit 0, prima e dopo i fix di gate |
| Playwright `e2e/a11y.axe.spec.ts` (harness esistente, 10 pagine pubbliche) | prima run: exit 1, 1/10 (fallivano 9 pagine per il trio landmark moderate); dopo i fix: exit 0, 10/10 |
| Playwright `e2e/landing.smoke.spec.ts`, `moderation.smoke.spec.ts`, `billing.smoke.spec.ts` contro la 3115 | exit 1 per il file combinato come sopra; nel dettaglio: moderation e billing passati, landing 1 test fallito su assert stale (vedi finding N1), gli altri test landing passati |
| AxeBuilder diretto su `/pricing`, `/trust`, `/features` (non nell'elenco harness) | puliti, 0 violazioni di ogni impatto |

Nota lint: il primo tentativo mirato con pathspec relativo alla
workdir dashboard ha matchato 0 file e ESLint senza argomenti ha
lintato tutta la directory (sovrainsieme dei file redesign): exit 0,
0 errori, 38 warning (hook deps e `no-img-element` in file anche non
toccati dal redesign). Un secondo tentativo mirato su 225 file
`.ts/.tsx` del range non e partito (exit 2 da PowerShell: collasso
array e glob `[id]` nei path), sostituito dal lint completo. La pagina
`solutions/[slug]` non e stata lintata standalone per lo stesso motivo
glob; e coperta da typecheck e lint completo.

Vitest mirati eseguiti (exit 0, 95 test): `console-nav`,
`plan-catalog`, `profile/page`, `soc2-reports-panel`, `status-history`,
`labs-worker-verticals`, 6 componenti ops (`ops-approvals-section`,
`ops-inputs-section`, `ops-mcp-connections-card`,
`ops-mcp-servers-card`, `ops-oversight-section`, `ops-tool-activity`),
`onboarding/page`, `onboarding/welcome-step`, `onboarding-tips`,
`webhook-deliveries-panel`, `kernel-surface-campaign`,
`huddles-client`, `vertical-landing`, `voice`.

Smoke saltati e perche: `rooms.kernel.smoke`, le suite
`*.integrated.spec.ts` e `a11y.admin.integrated.spec.ts` non sono
state eseguite perche richiedono worker vivo o `E2E_ADMIN_JWT`
(JWT self-host reale), fuori perimetro di questo giro senza worker.
Le route console del campione (rooms, billing) sono state lette senza
sessione (stato disconnesso), come dichiarato in sezione 4.

## 2. Accessibilita

### 2a. Contrasti ricalcolati dai token reali

Valori reali letti in `apps/dashboard/app/globals.css` (light righe
33-97, dark righe 128-186) e in
`apps/dashboard/app/landing/landing-c.module.css` (light righe 5-17,
dark righe 84-91). Ricalcolo WCAG 2.x da codice sugli hex reali; le
wash sono state composte in sRGB sopra panel prima del calcolo.
Tutti i valori dichiarati in `03-tokens.md` sezione 1 sono confermati
entro l'arrotondamento (scarto massimo 0,01). Nessun ruolo usato come
testo normale risulta sotto AA 4,5:1.

| Ruolo (testo) | Light su ground `#e8e8e4` | Light su panel `#f3f3f0` | Light su surface-muted `#deded9` | Dark su ground `#101210` | Dark su panel `#171a17` | Dark su surface-muted `#1b1f1b` |
|---|---|---|---|---|---|---|
| `--brand-text` (`#8f3600` / `#ffad7d`) | 6,34:1 | 7,01:1 | 5,77:1 | 10,33:1 | 9,63:1 | 9,16:1 |
| `--accent-text` (`#166b3c` / `#4fd486`) | 5,34:1 | 5,90:1 | n.d. | 9,94:1 | 9,27:1 | n.d. |
| `--destructive` (`#b42318` / `#ff6b5e`) | 5,35:1 | 5,91:1 | n.d. | 6,74:1 | 6,28:1 | n.d. |
| Warning amber-800 `#92400e` / amber-300 `#fcd34d` | 5,77:1 su ground | 6,38:1 su panel | 6,37:1 su amber-100 (badge light) | 13,05:1 su ground | 12,17:1 su panel | 10,39:1 su amber-950 (badge dark) |

Su wash (badge e alert): `--accent-text` light su wash success/10
sopra panel 5,26:1; `--destructive` light su wash destructive/10
sopra panel 5,03:1 e dark su wash destructive/20 sopra panel 4,67:1;
testo alert warning amber-700 `#b45309` su amber-100 4,51:1 e
amber-400 `#fbbf24` su amber-950 8,97:1. Tutti AA per testo normale.

Casi verificati a parte:

- Header "No active project" (`app/components/header-auth.tsx:36`,
  `text-amber-800 dark:text-amber-300`): il fix coordinatore regge al
  calcolo, 5,77:1 light su ground e 13,05:1 dark su ground. Il valore
  precedente a contrasto insufficiente segnalato da axe nel giro
  agents-sub non e piu presente nel markup.
- Amber-700 da solo su ground darebbe 4,09:1, ma l'uso reale in
  `components/ui/alert.tsx:16` e su wash amber-100 (4,51:1): nessun
  uso testuale su ground trovato nei file del range.
- Contesto fuori dai ruoli in tabella: bianco su arancio sent bubble
  2,87:1 (token `--fluxy-bubble-sent-*`, `globals.css:72-73`), residuo
  ereditato dichiarato in `03-tokens.md` sezione 8 punto 7, non in
  perimetro Fase 5 (vedi residui).

### 2b. Axe

Harness esistente usato senza modifiche: `e2e/a11y.axe.spec.ts`
(10 pagine: home, why, compare, get-started, docs, enter, guides,
guide-jwt-auth, incident, report; reduced-motion, `iframes: false`).

- Prima run (contro dev 3115, insieme agli smoke): 9 pagine su 10
  rosse per tre violazioni moderate: `landmark-main-is-top-level`,
  `landmark-no-duplicate-main`, `landmark-unique`. Nessuna violazione
  di contrasto segnalata. `/enter` (non `MarketingShell`) verde.
- Fix di gate F1-F4 applicati (sezione 5), poi rerun ufficiale:
  10/10 verdi, exit 0.
- Esecuzione diretta aggiuntiva con AxeBuilder sulle pagine che
  l'harness non elenca ma che il giro chiedeva: `/pricing`,
  `/trust`, `/features` pulite (0 violazioni).
- Nessuna violazione di contrasto residua nelle pagine pubbliche
  campionate. Le pagine console autenticate non sono coperte da axe
  in questo giro (richiedono JWT/worker, vedi sezione 1).

### 2c. Grep statici sui 225 file ts/tsx del range

- Placeholder: 133 tag con `placeholder=`; sospetti placeholder-only
  (nessun `aria-label`, nessuna label wrapping, nessun `htmlFor`
  corrispondente): 1, falso positivo verificato:
  `app/templates/code/page.tsx:145` e una stringa di esempio codice
  (snippet `innerHTML` mostrato in pagina), non un input reale.
  Nessun nuovo placeholder-only reale. Restano fuori perimetro come
  dichiarato nei contratti: primitive legacy `app/components/ui.tsx`
  e picker condivisi onboarding.
- `outline-none`: 13 righe, 5 sospette alla scansione riga; verifica
  puntuale: dialog Radix (`outline-none` sul contenitore, uso
  standard, focus interno), `create-stream-dialog.tsx:82,94,104`
  (focus con ring 1px `ring-brand`, visibile; vedi finding N3),
  input fleet tracking (finding N2). Nessuna rimozione di outline
  senza indicatore sostitutivo trovata.
- Bottoni icon-only: 181 tag `<button>` nativi campionati; i 4
  sospetti euristici sono falsi positivi (testo reso da espressione:
  stato tracking, label pulsante playground, Watch/Watching,
  `action.label` di `EmptyState`). Nessun `size="icon"` nei file
  toccati; gli unici due della app dashboard sono il close del dialog
  (`sr-only` "Close", `components/ui/dialog.tsx:79`) e il submit del
  composer chat (`sr-only` "Send message", non toccato dal redesign).
- Landmark `main`: prima del fix, `main` annidati in root layout
  (`app/layout.tsx:53`), `MarketingShell`, home
  (`landing-c-home.tsx:105`) e solutions (`page.tsx:59`). Dopo F1:
  un solo `main` per pagina, misurato a runtime (sezione 4). Il
  landing principale di `/demo` era gia stato corretto in blocco D
  (nessun `<main>` residuo nel file). `global-not-found` ha il suo
  `main` autonomo (nessun root layout applicato), corretto.

## 3. Performance e SEO (senza Lighthouse live)

- Dipendenze: `git diff fa9bf135..HEAD` su tutti i `package.json` e
  sul lockfile del range redesign: nessun file cambiato. La dashboard
  non ha nuove dipendenze runtime nel range. Nota: il diff contro
  `origin/main` mostra invece le wave E2EE e l'esempio CopilotKit,
  che non appartengono al range redesign e qui non sono valutati.
- Media e font: nessun file immagine, font o video aggiunto o
  modificato nel range redesign. Font invariati (Schibsted Grotesk e
  Martian Mono via `next/font`, come da Fase 3).
- Metadata: il diff del range non contiene nessuna riga aggiunta o
  rimossa su `metadata`, `generateMetadata`, `title`, `description`,
  `openGraph`, `canonical`, `robots`. Zero cambi SEO rispetto alla
  base redesign. I fix di gate F1-F4 non toccano alcun metadata.
- Route build: manifest post-build `app-path-routes-manifest.json`
  con 203 voci (187 non-API + 16 `/api/*`), identico prima e dopo i
  fix. Inventario file `page`/`route` in `app/`: 199 alla base e 199
  a HEAD, delta 0; nessuna route aggiunta o rimossa nel range (i due
  soli file aggiunti sono componenti non-route:
  `root-skip-link.tsx` e `templates.module.css`). Il conteggio
  "196 atteso" non e riproducibile con il metodo manifest dichiarato
  qui; il delta verificabile contro la base e zero (finding N5).
- Motion: nel diff del range compaiono righe aggiunte con keyframes
  (13) e transition (14), nessuna riga `requestAnimationFrame`
  aggiunta. Nessun nuovo loop JS introdotto. Le corse axe sono state
  eseguite con `prefers-reduced-motion` e sono verdi.

## 4. Consistenza cross-superficie

Misure runtime (dev 3115, light, reduced-motion, cookie ack console),
screenshot salvati in `%TEMP%\opencode\gate5\` (home, pilot, rooms,
billing a 1440; pilot e home a 390):

| Pagina | H1 computato | `main` nel DOM | Overflow orizzontale |
|---|---|---|---|
| `/` home | 88px / 500 (ruolo display hero, clamp Fase 3 con tetto 88px) | 1 | nessuno a 1440 e a 390 |
| `/pilot` (residua blocco D) | 44px / 500 (token `--type-h1` via `restPage`) | 1 | nessuno a 1440 e a 390 |
| `/rooms` (console principale) | 24px / 600 (scala console `--type-console-h1`) | 1 | nessuno a 1440 |
| `/billing` (console secondaria) | 24px / 600 | 1 | nessuno a 1440 |

Stessa superficie di pagina (ground/panel da token) tra landing,
console e residua pilot a lettura degli screenshot. Nessun clamp
legacy H1 oltre 44px attivo sulle route in perimetro: le pagine con
`pageTitle` residuo montano i wrapper scoped 4A o `restPage`
(selettore a riga 6294 del modulo, dopo la rinomina F1), e la misura
runtime su pilot conferma 44px. Rooms a `load` completo ha superato
il timeout di navigazione in cattura (fetch worker assente): la
misura e stata presa a `domcontentloaded`, stato senza sessione;
la resa autenticata popolata resta un limite dichiarato (vedi
residui layout).

Em dash nel range (conteggio da diff UTF-8, righe aggiunte
`fa9bf135..HEAD`):

- `apps/dashboard/app`: 2 righe aggiunte con em dash, entrambe
  commenti CSS in `globals.css` (righe 767 e 798, Fase 3). Copy
  visibile nuova con em dash: 0.
- Stato corrente nei file app toccati: 22 occorrenze in 15 file, di
  cui 20 in commenti (CSS o JSX) e 2 righe visibili preesistenti e
  non modificate nel range (`app/demo/page.tsx:432` prosa, e
  `app/status/status-history.tsx:90` testo aria per valore mancante).
- `REDESIGN-WEB`: 187 righe aggiunte in 5 documenti interni Fase 1-3
  (`01-audit-dashboard` 25, `01-audit-landing` 45,
  `01-audit-struttura` 24, `02-direzioni` 66, `03-tokens` 27). I
  contract `04a-*` e `04b-*` non ne aggiungono. Questo report e la
  riga roadmap non contengono em dash.

## 5. Fix applicati in questo giro (4 correzioni, una alla volta)

Ogni fix e stato seguito da verifica mirata prima del successivo
(typecheck, lint dei file o axe diretto sulla pagina). Nessuna
logica, layout visivo o routing toccato.

- F1 Landmark duplicato (axe moderate x3 su 9 pagine pubbliche).
  `app/components/marketing-shell.tsx:19`: wrapper da `<main>` a
  `<div>` (commento aggiornato, righe 17-18).
  `app/landing/landing-c-home.tsx:105` e `:546`: `<main id="main">`
  a `<div>`. `app/solutions/[slug]/page.tsx:59` e `:170`: idem.
  Selettori dipendenti nel modulo landing: tolto il qualificatore
  `main` dai wrapper scoped (righe 3314 pricingPage, 3401 e 3416
  comparePage, 3616 trustPage, 3770 legalPage, 3983 featuresPage,
  4185 whyPage, 5703 guidesPage, 6146 solutionPage, 6221 sharePage,
  6294 restPage). `templates.module.css` usa `main .templatesPage`
  (discendente): resta valido perche il `main` root resta antenato.
  Verifica: typecheck exit 0, lint dei file exit 0, axe landing
  verde al rerun, `main` nel DOM pari a 1 sulle 4 pagine misurate.
  Nota: il duplicato era preesistente alla base redesign (gia
  presente in `fa9bf135`), dichiarato residuo in `04b-layout.md`.
- F2 Link in blocco di testo indistinguibili senza colore (axe
  serious su compare 19 nodi e docs 2 nodi): la regola
  `.root a { text-decoration: none }` del modulo azzerava la classe
  Tailwind `underline` presente nel markup (prova computata:
  `textDecorationLine: none` con classe underline presente).
  Fix: `app/landing/landing-c.module.css:44`, regola
  `.root a:global(.underline)` che ripristina la decorazione solo
  dove il markup la dichiara. Verifica: axe diretto, compare pulita.
- F3 Contrasto testo link Deploy (axe serious color-contrast 2,47:1
  su `/get-started`): il link "Deploy Worker to Cloudflare" in
  `app/components/get-started-self-host.tsx:28` aveva colore
  computato `#595b57` ereditato (`.root a { color: inherit }` vince
  sulla utility `text-background`) su fondo ink. Fix: `style` inline
  `color: var(--ground)` sullo stesso anchor (13,81:1 light,
  16,46:1 dark per costruzione dei token). Verifica: axe diretto,
  get-started pulita.
- F4 Ordine heading su `/docs` (axe moderate heading-order): le card
  guida aprivano la pagina con H3 dopo H1. Fix:
  `app/docs/page.tsx:135` titolo card da `h3` a `h2`;
  `app/landing/landing-c.module.css:3006` selettore titolo card
  allargato a `.pageCard h2, .pageCard h3` (le altre pagine con H3
  correttamente annidato restano invariate). Verifica: axe diretto,
  docs pulita.

Verifiche finali dopo F1-F4: typecheck exit 0, lint file toccati
exit 0, build exit 0, axe ufficiale 10/10 exit 0.

## 6. Finding

### Bloccanti

Nessuno residuo dopo F1-F4. Prima dei fix erano bloccanti per la
suite axe pubblica: F1 (landmark), F2 e F3 (axe serious), risolti
sopra.

### Non bloccanti

- N1 Smoke landing con assert stale: `e2e/landing.smoke.spec.ts:6`
  si aspetta H1 "One room, one machine"; la home approvata in 4A ha
  H1 "Humans and agents in the same room."
  (`app/landing/landing-c-home.tsx:109`). E un test non aggiornato
  rispetto al copy approvato, non un difetto di prodotto. Fuori
  scope dei fix prodotto di questo gate: aggiornamento di una riga
  nel test, decisione del coordinatore (voce in "Pronto per il
  push?").
- N2 Indicatore di focus piu debole del pattone Fase 3:
  `app/fleet/tracking/[tripId]/page.tsx:183` usa `outline-none` con
  solo `focus:border-primary`. Il cambio bordo e visibile, ma non e
  l'outline `--brand-text` standard. Pagina autenticata non
  campionata da axe in questo giro.
- N3 Ring di focus non allineato al token Fase 3:
  `components/stream/create-stream-dialog.tsx:82,94,104` usa
  `focus:ring-brand` (verde segnale) invece dell'outline
  `--brand-text`. Contrasto non-testo light 3,48:1, sopra la soglia
  3:1: difetto di consistenza, non di conformita.
- N4 Copertura axe console assente in questo giro: le route console
  richiedono sessione/worker; la suite admin integrata esistente
  richiede `E2E_ADMIN_JWT`. Il gate copre contrasto da token,
  statici e rendering senza sessione, non il DOM autenticato.
- N5 Conteggio route atteso non riconciliato: atteso 196 nei giri
  precedenti, manifest attuale 203 voci con metodo dichiarato in
  sezione 3. Il delta contro base e zero; serve conferma del metodo
  di conteggio usato nei giri precedenti.
- N6 Artefatti `apps/dashboard/test-results/` rigenerati dalle corse
  Playwright di questo giro (percorso gia escluso nel tree di
  partenza; nessuna azione di pulizia per vincolo di perimetro).

## 7. Residui ereditati dai contract 04b: stato

| Residuo (fonte) | Stato nel gate |
|---|---|
| Doppio `<main>` annidato MarketingShell/home/demo (`04b-layout.md` residui; demo corretto in blocco D) | Corretto in questo giro (F1); demo gia corretto in D |
| Skip-link non primo in assoluto (`03-tokens.md` sezione 5 e 8 punto 4) | Corretto in 4B layout: `RootSkipLink` e primo elemento in `FluxyRealtimeShell` (`app/layout.tsx:50`), target `#main-content`; verificato a lettura |
| Voci nav locked non focalizzabili da tastiera, solo `title` (`04b-layout.md`: serve decisione di pattern) | Confermato, non affrontato (richiede decisione di design) |
| Mobile nav senza focus trap e senza `aria-expanded` sul `summary` nativo (`04b-layout.md`) | Confermato, non affrontato |
| Interno dialog palette con classi slate proprie (`04b-layout.md`, fuori perimetro trigger) | Confermato, non affrontato |
| Primitive legacy `app/components/ui.tsx` (Button/Input/Panel/Section propri) fuori perimetro (`04b-rest-a/b/c/d.md`) | Confermato; le viste usano token locali, le primitive restano come dichiarato |
| Blocchi codice onboarding/admin e pannelli token dei blocchi A-B | Nessun finding nuovo nel campione; nessun hex nuovo introdotto dai fix |
| Demo in-memory etichettate (integrations, analytics, middleware, cli, playground, stream studio, industries) | Confermato: restano demo dichiarate, nessuna promossa a persistenza |
| Bottoni Approve/Deny inerti in devtools, senza handler nel codice attuale (blocco B) | Confermato invariato per vincolo |
| Motori di rendering intatti: canvas collab/spatial, mappe fleet, player stream, preview studio (blocco C) | Confermato; solo chrome testuale toccata nei giri 4B |
| `useWorkerChatClient` e componenti voice condivisi non toccati (blocco C) | Confermato |
| Cleanup globale classi modulo landing (`pageTitle` legacy, `pageCardLink`, `scaffold`) lasciato al gate da blocco D | Confermato non affrontato: il gate ha solo allargato due selettori (F1, F4) e aggiunta una regola mirata (F2); la pulizia globale resta una decisione successiva |
| Pannello agents not-found: semantica "non trovato o in caricamento" invariata (blocco D) | Confermato, non affrontato |
| `/status` server component senza Retry client (blocco D) | Confermato, non affrontato |
| Bubble chat sent: testo bianco su arancio 2,87:1 (`03-tokens.md` sezione 8 punto 7, Fase 4 chat) | Confermato, non affrontato (fuori perimetro redesign viste) |
| Doppio significato storico di `--brand` (arancio landing, verde console) | Confermato invariato come dichiarato in Fase 3 |
| Screenshot autenticati senza worker/JWT (layout e blocchi A-D) | Confermato come limite: rooms a load completo in timeout in cattura; misure prese a `domcontentloaded` senza sessione |

## 8. Pronto per il push?

Si, sul piano tecnico del redesign, a condizione che il coordinatore
chiuda i punti seguenti prima o al momento del commit/push:

1. Commit dei file di questo giro (nessun commit fatto qui):
   `REDESIGN-WEB/05-gate.md`, `docs/audits/2026-12-08-roadmap.md`
   (una riga aggiunta in coda), e i fix F1-F4:
   `apps/dashboard/app/components/marketing-shell.tsx`,
   `apps/dashboard/app/components/get-started-self-host.tsx`,
   `apps/dashboard/app/docs/page.tsx`,
   `apps/dashboard/app/landing/landing-c-home.tsx`,
   `apps/dashboard/app/landing/landing-c.module.css`,
   `apps/dashboard/app/solutions/[slug]/page.tsx`.
   Esclusi come da consegna: `test-results/` e tutto il tree sporco
   preesistente (skills, design, marketing, videos, dx-roast).
2. Aggiornare l'assert H1 in `e2e/landing.smoke.spec.ts:6` al copy
   approvato 4A, oppure accettare consapevolmente 1 smoke rosso in
   CI. Il gate non lo ha toccato perche fuori scope fix prodotto.
3. Confermare il metodo di conteggio route per chiudere N5
   (atteso 196 contro manifest 203; delta file contro base pari a 0).
4. Il push stesso: non eseguito in questo giro per consegna.

Nessun altro blocco trovato: build, typecheck, lint, vitest mirati
(e 95 test), axe pubblico ufficiale (10/10) e axe diretto su
pricing/trust/features sono verdi sul tree finale.
