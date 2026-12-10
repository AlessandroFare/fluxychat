# 04b - Layout e navigazione dashboard: design contract (Fase 4B step 1, redesign-web)

Subagent: Fase 4B step 1 (solo chrome) · Direzione 1 «Alluminio e hairline»
(`02-direzioni.md`), modalità dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding trasversali di `01-audit-dashboard.md`
(skip-link dopo la navigazione, H1 console in scala marketing, superfici fuori
token, Button incoerente fuori perimetro qui), vincoli di `01-audit-struttura.md`
(nessun rename di classi/token pubblici o `data-slot`/`data-testid`; rescue dark
rimossi solo con il markup della superficie).
Skill: `anti-ui-slop` e `design-taste-frontend` caricate; `web-design-guidelines`
non installata, principi applicati (skip-link primo tabbabile con focus ring
visibile, stati completi, target adeguati, niente contenuto inventato, niente
em dash nel copy nuovo o toccato).
Perimetro: solo chrome (root layout per skip-link, `ConsoleChrome`, sidebar,
mobile nav, header console, trigger palette). Nessuna vista singola: Rooms e
le altre superfici vengono in step successivi dedicati. Nessuna logica di
business, routing, data fetching, auth, API, metadata SEO, nome pubblico di
componente o prop viene toccato. Le label di navigazione allineate in ondate
precedenti (`console-nav.ts`) restano invariate, destinazioni incluse.

## Cosa capisce l'utente in 5 secondi dalla chrome

1. **Dove sono.** Lo skip-link è il primo elemento tabbabile della pagina e
   porta al contenuto della shell corrente (console: `#console-main`, dentro
   la colonna dopo la sidebar; marketing: `#main-content` del root layout;
   home: `#main`). La voce attiva in sidebar o mobile nav è segnata da barra
   laterale 3px, peso semibold e icona a piena opacità, mai dal solo colore.
   Il breadcrumb di `ConsolePageHeader` chiude con `aria-current="page"`.
2. **Progetto attivo.** La chip progetto (`ConsoleProjectChip`, nome o id o
   «No project» da `useDashboardSession`) resta visibile su desktop nella
   striscia sotto l'header e su mobile nella riga «Project» di
   `ConsoleMobileNav`: comportamento esistente verificato, non ricreato.
3. **Azione primaria.** La chrome non ha una CTA inventata: l'azione primaria
   resta quella della vista (slot `actions` di `ConsolePageHeader`). Nella
   chrome l'utente trova subito la ricerca console (trigger palette con
   scorciatoia visibile «Ctrl+K» o «⌘K» in sidebar, trigger mobile in testa
   alla mobile nav) e le sezioni in gruppi collassabili con il gruppo della
   pagina corrente aperto.

## Gerarchia

1. Skip-link unico nel root layout, prima di `BetaBanner` e
   `ConditionalHeader`: primo tab stop su ogni route. Target route-aware in
   un client component dedicato (`RootSkipLink`): console verso
   `#console-main`, home verso `#main`, resto del pubblico verso
   `#main-content`. Il `<main>` del root layout riceve `id="main-content"` e
   `tabIndex={-1}` come fallback pubblico; il `<main>` annidato di
   `MarketingShell` perde l'id duplicato (resta il landmark annidato
   preesistente, fuori da questo step). Gli skip-link interni duplicati in
   `ConsoleChrome` (due rami), `MarketingShell` e home landing vengono
   rimossi: un solo skip-link per pagina.
2. Header console (`Header`): wordmark «Console» in sans 12px/600 uppercase
   tracking 0,06em (niente mono come etichetta), tema e auth invariati.
   Focus-visible con outline `--brand-text` anche fuori da `.fc-console`
   (l'header sta sopra il `<main>`, quindi fuori dal blocco console).
3. Sidebar desktop (`ConsoleSidebar`, `lg`+): logo, avviso quickstart se
   `navLocked`, gruppi da `CONSOLE_NAV_GROUPS`, footer con trigger palette e
   link «Product & pricing». Label di gruppo e sottogruppo in sans
   12px/16px peso 600 uppercase tracking 0,06em da token (classe esistente
   `.heading-h4`, tinta `--text-muted`): il mono in nav è rumore a densità
   7-9. Righe voce min-height 36px (`--console-row-h`), toggle di gruppo
   min-height 36px. Area scroll con `scrollbar-gutter-stable` esistente:
   niente layout shift quando compare la scrollbar.
4. Colonna contenuto: mobile nav (sotto `lg`), striscia chip progetto
   (solo `lg`+), `ConsoleSurfaceBanner`, `#console-main` con il contenuto.
5. `ConsolePageHeader`: breadcrumb in sans 12px tracking 0,06em (niente
   mono), H1 alla scala console da token (`--type-console-h1`, 24px/30px
   peso 600 via `.heading-h1`), mai più il clamp marketing attuale.

## Stati

- **Gruppi sidebar:** chiusi o aperti con `aria-expanded` sul toggle; il
  gruppo della pagina corrente è aperto derivando lo stato dall'URL
  (comportamento presente, non regredito) e il toggle manuale vale solo per
  la pagina corrente. Chevron ruotata a 180 gradi quando aperto.
- **Voce attiva:** barra 3px colorata, fondo muted, peso semibold, icona a
  piena opacità, `aria-current="page"` sul link. La stessa grammatica in
  mobile nav (barra 2px, peso semibold, `aria-current`) con target minimi
  44px già presenti sulle voci e corretti su «Home» e trigger palette mobile.
- **Voce bloccata da quickstart:** resta uno `<span aria-disabled>` non
  focalizzabile con titolo «Complete onboarding first» (stato esistente;
  il gap tastiera è documentato sotto, non si inventa un nuovo pattern).
- **Mobile nav aperta/chiusa:** `<details>` nativo invariato come struttura;
  Esc chiude il pannello e riporta il focus al `<summary>` trigger, stesso
  pattern Escape già usato in `landing-chrome.tsx`; nessun focus trap nuovo
  (non esiste in questa superficie: gap dichiarato, non improvvisato).
- **Palette aperta:** invariata (dialog Radix esistente, scorciatoia
  Ctrl/Cmd+K, frecce e Invio). Solo il trigger viene toccato: kbd su token
  (`border-border`, `bg-background`, muted) al posto di slate/white, altezza
  minima 36px in sidebar, 44px su mobile. L'interno del dialog (classi slate
  proprie) resta residuo documentato, fuori dal perimetro trigger.
- **Skip-link:** invisibile a riposo (`sr-only`), visibile al focus in
  posizione fixed con outline `--brand-text` in entrambe le shell.
- **Hover/focus console:** solo cambio fondo 80-120ms (budget MOTION 1-2);
  focus-visible `--brand-text` già globale in `.fc-console`, esteso
  all'header sopra il main.

## Contenuti reali (da codice, niente invenzioni)

- Gruppi e voci: `CONSOLE_NAV_GROUPS` in `console-nav.ts` (Build, Agents,
  Connect, Operate, Trust & compliance, AI & dev tools, Platform, Labs,
  Account), label e href invariati.
- Progetto attivo: nome/id da `useDashboardSession`, fallback «No project»,
  link a `/projects`, titolo «Active project: open Projects to switch».
- Trigger palette: testo «Search…» in sidebar, «Search console…» su mobile,
  scorciatoia da `navigator.platform` (⌘K su Mac/iPhone/iPad, Ctrl+K altrove).
- Avviso lock: «Finish Quickstart to unlock the rest of the console» quando
  `useQuickstartNavLock` è locked, in sidebar e mobile nav.
- Header console: wordmark «Console», `ThemeToggle`, `HeaderAuth` invariati.
- Breadcrumb e H1: risolti da `resolveConsoleNavContext` e prop esistenti di
  `ConsolePageHeader`, testi invariati.

## Interventi previsti per superficie

1. **Root layout e shell:** nuovo `RootSkipLink` client come primo elemento
   dentro `FluxyRealtimeShell`; id e tabIndex sul `<main>` root; rimozione
   degli skip-link interni in `ConsoleChrome`, `MarketingShell` (con id
   duplicato sul main annidato) e home landing; regola CSS focus per lo
   skip-link fuori dalle shell in `globals.css`.
2. **Sidebar:** label gruppo/sottogruppo su `.heading-h4`, righe voce a
   min-height 36px con voce attiva semibold + barra + `aria-current`
   (anche su `QuickstartNavLink` e `InboxNavLink` che riusano
   `consoleNavLinkClass`), link footer in sans a 36px, scroll area con
   gutter stabile.
3. **Header console:** H1 e breadcrumb da token in `ConsolePageHeader`;
   wordmark «Console» in sans in `Header`; focus ring brand-text sui link
   header fuori da `.fc-console` tramite classe globale esistente nel file
   CSS. Chip progetto mobile verificata a screenshot, non toccata.
4. **Mobile nav:** Home e trigger palette a 44px, voce attiva semibold con
   `aria-current`, Esc che chiude e restituisce il focus al trigger.
5. **Palette trigger:** solo classi del trigger (sidebar e mobile), dialog
   invariato.

## Residui e gap dichiarati (non toccati in questo step)

- Voci locked non focalizzabili da tastiera (solo `title`): serve una
  decisione di pattern, non un ritocco di classe.
- Nessun focus trap nella mobile nav e nessun `aria-expanded` esposto dal
  `<summary>` nativo: Esc e restore focus sono il massimo senza cambiare
  sistema.
- Interno del dialog palette ancora con classi slate hardcoded di sua
  superficie; la sua migrazione a token va con la superficie palette.
- Doppio `<main>` annidato su pagine `MarketingShell`/home/demo: landmark
  duplicato preesistente, fuori dal perimetro «solo ordine e visibilità».
- Button duplicati e superfici slate nelle viste: step successivi per vista.
- Screenshot autenticati non possibili senza worker/JWT self-host in questo
  ambiente: le prove visive sono chrome pubblica e redirect login, dichiarate
  come tali nel report.
