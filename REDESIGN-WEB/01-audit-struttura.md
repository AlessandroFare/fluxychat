# 01 — Audit struttura (redesign-web)

Branch `redesign-web` @ `fa9bf135`. Audit **read-only**: nessuna modifica a codice, routing,
logica, dati, auth, API, SEO o nomi pubblici. Albero con modifiche non committate preesistenti:
non toccate. Metodo: lettura diretta dei file citati + grep/conteggi eseguiti (metodo dichiarato
per ogni tabella). Nessun conteggio è stimato.

Skill applicate: `design-taste-frontend`, `anti-ui-slop` (caricate). Principi usati come lente:
font distintivi ma già presenti nel repo, niente gradienti viola/blu di default nelle nuove
direzioni, niente card identiche ripetute, stati completi (loading/empty/error/disabled),
accessibilità (`prefers-reduced-motion`, focus-visible, contrasto).

Non esiste `REDESIGN/02-direzioni.md` né cartella `REDESIGN/` nel repo (verificato con
`Test-Path`: entrambi `False` prima di questa scrittura). Quindi per la coerenza Flutter si
segnalano solo asset/token già presenti (§5).

---

## 1. Mappa route (apps/dashboard/app/**/page.tsx)

Verifica eseguita: walk ricorsivo di `apps/dashboard/app`, filtro `page.tsx` → **180 pagine**,
**23 `layout.tsx`** (root + layout di segmento: activities, admin, agent-queue, agents, analytics,
billing, custom-domains, embed, enter, features, inbox, landing, notifications, onboarding,
privacy, projects, rooms, search, settings, sign-in, sign-up, transcripts).

La classificazione pubblico/console **non è un'ipotesi**: è il codice.

- Pubblico = `isPublicSitePath()` in `lib/public-site-paths.ts` (prefissi in
  `PUBLIC_SITE_PATH_PREFIXES`), riesposto come `isMarketingPath()` in `lib/hosted-product.ts:105`.
- Console = tutto il resto: `isConsoleRoute()` in `app/components/console-nav.ts:272` è definita
  come `return !isMarketingPath(pathname)`.
- Header: `app/components/ConditionalHeader.tsx` — route marketing → `LandingHeader`
  (da `app/landing/landing-chrome.tsx`); resto → `Header` console; `/`, `/landing`, `/enter`,
  `/solutions/*` e `/onboarding` → nessun header globale (header proprio della pagina o assente).
- Chrome: `app/components/console-chrome.tsx` applica `.fc-console` + sidebar solo se
  `isConsoleRoute(pathname)`; `/onboarding` ha un ramo speciale (`.fc-console` senza sidebar,
  con `QuickstartGate` + `ConsoleAuthGate`).

Conteggio (prefissi di `lib/public-site-paths.ts` applicati alle 180 pagine):
**68 pubbliche (root inclusa) / 112 console**.

### 1.1 Pubbliche — 68 pagine

| Gruppo | Pagine | Note strutturali |
|---|---|---|
| Root `/` | `app/page.tsx` (1) | Re-export di `app/landing/landing-home` (1 riga). |
| Legacy | `app/landing/page.tsx` (1) | `permanentRedirect("/")`; layout di segmento con `data-marketing-route="landing"`. |
| Landing/editoriali in `app/landing/**` | — (componenti, non route) | La home è composta da ~48 file in `app/landing/` (§3). |
| `guides/` | 29 | Pagine editoriali autonome; mappa verso Fumadocs in `GUIDE_TO_FUMADOCS` (`lib/hosted-product.ts:31`). |
| `compare/` | 9 (`compare` + ably, centrifugo, cometchat, liveblocks, partykit, pusher, sendbird, stream) | Template confronto. |
| `features/` | 2 (`features`, `features/realtime`) | Layout di segmento proprio. |
| Singole pubbliche | `pricing`, `pilot`, `why`, `enter`, `get-started`, `docs`, `demo`, `cli-auth`, `status`, `subprocessors`, `dpa`, `terms`, `privacy-policy`, `for-teams`, `trust`, `migrate-chatgpt`, `operations`, `incident`, `support`, `pr-review`, `labs`, `report` | Di cui `/enter` e `/solutions/[slug]` senza header globale (header nella pagina/shell). |
| Dinamiche pubbliche | `solutions/[slug]`, `share/[roomId]`, `sign-in/[[...sign-in]]`, `sign-up/[[...sign-up]]` | `solutions/[slug]` usa `styles.root + styles.themeable` + font C (vedi §4). |
| Prefisso senza page.tsx | `/r` | Presente in `PUBLIC_SITE_PATH_PREFIXES` ma nessuna `page.tsx` sotto `app/r/` nel walk. Non è una route-pagina del redesign. |

Attenzione (verificato nel sorgente, commento in `lib/public-site-paths.ts:4`): `/privacy`,
`/security`, `/soc2`, `/embed`, `/health`, `/rooms`, `/iot` **non** sono pubblicipur sembrando
pagine trust: ricadono in console (gate auth). `/privacy-policy` è l'unica privacy pubblica.
Qualsiasi riassegnazione va fatta lì, non per pagina.

Shell pubblica condivisa: `app/components/marketing-shell.tsx` (`MarketingShell`: `styles.root` +
`themeable` + variabili font C + `LandingFooter` + `LandingMotion`), usata dalle pagine pubbliche
non-landing (es. `app/docs/page.tsx`, `app/solutions/[slug]/page.tsx`).

### 1.2 Console — 112 pagine

Tutto ciò che non è nell'elenco pubblico. Per dimensione (conteggio per primo segmento, walk):

| Segmento | n. page.tsx |
|---|---|
| `settings/` | 24 (root + 23 sotto-pagine: agent-tools … usage) |
| `agents/` | 15 (incl. `[id]`, `[id]/chat`, `[id]/edit`, `[id]/invoke`, `new`, `eval`, `a2a`, `ambient`, `cross-org`, `debate`, `llm-keys`, `observability`, `platform`, `rehearsal`) |
| `ops/` | 4 (`ops`, `ops/guest`, `ops/runs`, `ops/settings`) |
| `bridges/` | 3 |
| `collab/` | 2 (`collab`, `collab/[roomId]`) |
| `stream/` | 4 (`stream`, `[eventId]`, `[eventId]/broadcast`, `demo`) |
| `ai-governance/`, `fleet/`, `marketplace/`, `soc2/`, `templates/` | 2 ciascuna |
| Tutti gli altri segmenti console | 1 ciascuna: activities, admin, agent-queue, analytics, automations, billing, cartography, chatbot-builder, cli, continuity, cross-channel, custom-domains, customers, dashboard, devtools, driver, ediscovery, edu, embed, events, finance, game, health, huddles, inbox, integrations, iot, knowledge, middleware, moderation, notifications, onboarding, playground, privacy, profile, projects, rooms, saved, search, security, spatial, threads, transcripts, transport, truth-market, user-activity, users/[id], voice-ai, web3, webhooks |

(La riga dettagliata per segmento è riproducibile dal walk in §1: 180 totali, 68 pubbliche ⇒ 112 console.)

Superficie console: `.fc-console` in `app/globals.css:1307-1538` (vedi §2) + `ConsoleSidebar`,
`ConsoleMobileNav`, `ConsoleCommandPaletteProvider`, `QuickstartGate`, `SystemStatusBanner`
(`app/components/console-chrome.tsx`).

### 1.3 Demo / onboarding / entry (sottoinsiemi trasversali)

| Route | Classe | Chrome |
|---|---|---|
| `/demo` | pubblica (prefisso `demo`) | LandingHeader globale |
| `/stream/demo` | console | Sidebar console (`.fc-console`) |
| `/playground` | console (non in `PUBLIC_SITE_PATH_PREFIXES`) | Sidebar console |
| `/onboarding` | console, ramo speciale | **Nessuna** sidebar/header; `.fc-console` + `QuickstartGate` + `ConsoleAuthGate` (`console-chrome.tsx:22-31`; header null in `ConditionalHeader.tsx:20`) |
| `/get-started` | pubblica | LandingHeader |
| `/enter` | pubblica | Nessun header globale (null in `ConditionalHeader.tsx:28`) |
| `/pilot` | pubblica | LandingHeader |
| `/cli-auth` | pubblica | LandingHeader |
| `/cli` | console | Sidebar console |
| `/sign-in`, `/sign-up` | pubbliche | Layout di segmento propri; token Clerk in `globals.css:190-228` |

### 1.4 Docs — confine (Fumadocs fuori dal redesign)

`apps/docs/` è un'app separata (Fumadocs, `source.config.ts`, `apps/docs/app/layout.tsx` con font
**Geist**, `apps/docs/app/global.css` proprio). Nessun componente header condiviso col dashboard.
Integrazioni visive rilevate (solo queste):

- Dashboard → docs: `LandingHeader` voce "Docs" (`app/landing/landing-chrome.tsx:21,230`, via
  `docsHomeHref()`), `Header.tsx:63` (`HOSTED_PATHS.docs`), hub pubblico `app/docs/page.tsx`
  che linka `docsSiteHref()` (default `docs.fluxychat.com/docs`) e mappa guide→Fumadocs
  (`GUIDE_TO_FUMADOCS`, `lib/hosted-product.ts:10-54`).
- Docs → dashboard: `apps/docs/lib/layout.shared.tsx:10-16` voce esterna "Dashboard" →
  `https://fluxychat.com`, titolo nav proprio (`DocsNavTitle`).
- Root layout dashboard: link `<link rel="llms">` in `<head>` (`app/layout.tsx:61-78`).

Conclusione confine: il redesign tocca dashboard+landing; lato docs al massimo coerenza di
link/wordmark. Font e CSS docs sono un sistema separato (Geist ≠ Schibsted/Martian, vedi §2).

---

## 2. Stile globale: token, font, Tailwind

### 2.1 `apps/dashboard/app/globals.css` (1538 righe) — tre sistemi in un file

1. **Token Fluxy** — `:root, .light` (righe 14-94) e `.dark` (96-172):
   `--am-*` (palette Direction C: aluminium `#e8e8e4`, graphite `#1b1d1b`, taupe, mint, canary),
   `--background/--foreground` + triplette `-rgb`, `--surface*`, `--text-*`, `--border`,
   `--brand #1e8c4e` / `--brand-hover #166b3c`, `--destructive`, `--success`, `--ring`,
   `--radius: 0.125rem`, `--shadow-1..5`, token chat `--fluxy-bubble-*`, `--fluxy-header-*`,
   `--fluxy-btn-primary-*`, `--fluxy-mention-*`, `--fluxy-banner-*`, `--fluxy-logo-color: #ff6a1a`,
   `--fluxy-cta-color`, più token Clerk `--clerk-primary` (`#c2410c` light / `#ff7a2f` dark).
2. **Token shadcn duplicati** — `@layer base` (righe 886-963) ridefinisce `:root`/`.dark` con
   `--primary/--card/--popover/--secondary/--muted/--accent/--sidebar-*` (new-york style).
   **Due blocchi `:root` nello stesso file**: chi cambia un token deve sapere quale dei due vince
   (ordine/cascade). È la prima duplicazione strutturale da sciogliere in Fase 3.
3. **Rescue dark** (non decorazione: reggono la leggibilità di pagine scritte con colori legacy):
   - `html.dark:not(:has(#fc-marketing-root)) .bg-white/.bg-slate-50/.text-slate-900/...`
     (righe 235-272): rimappa classi Tailwind hardcoded quando non siamo sulla landing.
   - `#fc-marketing-root` + token `--mkt-*` (274-741): sistema marketing separato
     (brand arancio `#ff6a1a` dark / `#c2410c` light, bande `mkt-band-light/dark/glass` con
     rimappe `.text-white`, `.bg-[#121214]` ecc., animazioni scroll-driven con
     `prefers-reduced-motion`).
   - `.fc-console` (1307-1538): chrome console Direction C — rimappe `.bg-white`, slate/gray,
     blu→verde segnale (`--brand-hover`) per classi legacy, status tint dark-mode,
     `.text-[10px]/[9px]/[8px]` forzati a 11px, `[data-slot="card/button"]` senza ombre/hover-lift.
   - Override Clerk (190-233) e invert per icona GitHub dark.

Altri blocchi rilevanti: classi legacy `.heading-h1..h4`, `.card`, `.am-focus`,
`.am-text-gradient*` (748-883, con `@apply`); regola globale `* { transition-property: … }`
(righe 777-781) — da trattare con cautela in Fase 3 (costo performance/animazioni involontarie);
utility chat/scrollbar/shimmer (1105-1185); keyframe landing `rt-*`, `landing-hero-blob-*`,
`fc-typing-dot` (965-1301). Nota di lente anti-slop: `.am-text-gradient--hero` (841-855) è un
gradiente arancio→**viola** (`#6d28d9/#5b21b6`) ancora nel globale: nelle nuove direzioni va
evitato per principio (non è la palette brand).

### 2.2 `app/landing/landing-c.module.css` (4410 righe) — Direction C

Token locali in `.root` (righe 4-25): `--ground #e8e8e4`, `--panel #f3f3f0`, `--ink #1b1d1b`,
`--ink-2 #595b57`, `--rule rgba(27,29,27,.14)`, `--accent #1e8c4e`, `--brand #ff6a1a`,
`--brand-text #8f3600`, `--mx clamp(20px,5vw,120px)`, `--display`, `--ease`.
**Blocco `.chrome` (54-67) duplica gli stessi token** per header/footer fuori da `.root`.

`.themeable` (70-80): override **solo dark** via `:global(html.dark) .themeable`
(`--ground #101210`, `--accent #4fd486`, `--brand #ff7a2f`, `--brand-text #ffad7d`).
Le pagine light non-themeable restano light anche se l'utente ha salvato dark: è il comportamento
attuale e va conservato consapevolmente (§6).

Classi modulo usate fuori dalla landing (grep `themeable|styles.root|styles.chrome` in
`app/**/*.tsx`): `landing-c-home.tsx`, `landing-chrome.tsx` (header/footer, themeToggle
condizionale), `marketing-shell.tsx`, `solutions/[slug]/page.tsx`, `beta-banner.tsx`,
`cookie-consent-banner.tsx`. Rinominare queste classi rompe 6 superfici.

Hardcoded interni (conteggi §4): token di syntax `.tokKey #a23c00`, `.tokStr #1f6b45`,
`.tokTag #23304d` + varianti dark (1037-1077); `wallArc rgba(47,77,255,.16)` (riga 1899, blu).

### 2.3 Font

- Unica definizione: `app/landing/c-fonts.ts` — `next/font/google`:
  **Schibsted Grotesk** (`--fx-sans`) + **Martian Mono** (`--fx-mono`), `subsets: ["latin"]`,
  `display: "swap"`, nessun peso specificato (default del loader), nessun `@font-face` manuale
  nel dashboard (grep `@font-face`: 0 risultati). "Self-hosted" solo nel senso di `next/font`
  (file serviti dall'app, sorgente Google a build).
- Caricamento: `app/layout.tsx:15,69` applica `cSans.variable` + `cMono.variable` a `<html>`
  per **tutto** il dashboard (pubblico e console), più iniezioni locali in `landing-c-home`,
  `landing-chrome`, `marketing-shell`, `solutions/[slug]`, `beta-banner`, `cookie-consent-banner`,
  `global-not-found.tsx`. Fallback: `system-ui` / `ui-monospace` in `globals.css` e
  `tailwind.config.js` (fontFamily sans/heading/mono).
- Nessun font logo dedicato: wordmark = testo con `--fx-sans` uppercase letterspaced
  (classe `.mark` del modulo landing); asset SVG `public/fluxychat-logo.svg` e
  `public/fluxychat-icon.svg` (icona anche in metadata root, `app/layout.tsx:23-26`).
- Docs usa Geist: sistema font separato (§1.4).

### 2.4 Tailwind / shadcn

- Dashboard: **Tailwind v3** (devDependency `tailwindcss ^3.4.19` in `apps/dashboard/package.json`),
  config file `apps/dashboard/tailwind.config.js` (`darkMode: "class"`, content app + components +
  `../../packages/ui/src/**`). PostCSS: `postcss.config.mjs` (tailwindcss + autoprefixer).
  Quindi **non** CSS-first v4 per il dashboard (le `@import` in testa a `globals.css` per
  `tw-animate-css` e `shadcn/dist/tailwind.css` convivono con le direttive `@tailwind base/components/utilities`).
- Mapping token→utility in `tailwind.config.js:11-70`: colori via `rgb(var(--*-rgb) / <alpha-value>)`
  (background, foreground, border, surface, card…), radius collassato quasi tutto a `2px`
  (sm/default/md/lg/xl = 2px, 2xl = 4px, 3xl = 6px, full = 9999px), shadow da `--shadow-*`.
  Rinominare una variabile CSS rompe le utility generate.
- shadcn: `components.json` (style `radix-nova`, baseColor neutral, cssVariables, alias
  `@/components/ui`). Componenti in `apps/dashboard/components/ui/` — **35 file**:
  alert, attachment, badge, breakout-panel, bubble, button, card, composer,
  counterfactual-compare, counterfactual-replay-panel, custom-status-dialog, decision, dialog,
  EmptyState, input, link-preview, marker, mention-menu, merge-conflict-compare, message,
  message-scroller, Panel, pinned-messages, poll, reaction-picker, readiness-badge,
  room-cartography-map, room-sentiment-panel, schedule-send, skeleton, SkeletonCard,
  slash-commands, ThemeToggle, typing-indicator, user-status.
- CSS per-componente fuori da globals/landing: solo `components/collab/collab-excalidraw.css`
  (29 righe). Tutto il resto è Tailwind inline o i due CSS sopra.

---

## 3. Inventario componenti condivisi (con path)

| Famiglia | Sorgente canonica dichiarata | Dove viene davvero usata / duplicati |
|---|---|---|
| Button | `components/ui/button.tsx` (shadcn, varianti default/outline/secondary/ghost/destructive/link, size xs→icon-lg, `loading`, `asChild`) | Import `components/ui/button`: 71 file (`rg -l`, app+components). **Ma** `app/components/ui.tsx` definisce un secondo `Button` (varianti primary/neutral/ghost/outline/destructive/default/secondary, size sm/md/lg, niente loading/asChild) e `packages/ui/src/primitives/button.tsx` un terzo (token `--am-*`, senza `link`/`lg`/`icon-lg`). Landing usa classi proprie `.btn/.btnPrimary/.btnGhost/.btnSmall/.textLink` (6 file in `app/landing/`). `<button` raw in 127 file (app+components): in parte pulsanti icona legittimi, in parte bypass. |
| Input/Textarea | `components/ui/input.tsx` (import in 20 file) | Secondo `Input`/`Textarea` in `app/components/ui.tsx` (size sm/md/lg custom, ref esplicito per React 19). |
| Card / Panel / Section | `components/ui/card.tsx` (shadcn `Card*`, `data-slot="card"`) | Import Card: solo **4 file**. Superficie reale console = `components/ui/Panel.tsx` (21 righe, `rounded-sm border bg-card p-4`) + `Section` di `app/components/ui.tsx` + classe legacy `.card` in globals + classi landing `.mkt-panel/.stackCard/.atlasCard/.codePanel`. |
| Badge | `components/ui/badge.tsx` (9 varianti incl. success/warning/mutanti custom) | Import: 79 file. Specializzati non basati su Badge (per nome file, da verificare in Fase 3): `components/ui/readiness-badge.tsx`, `components/ui/user-status.tsx`, `app/components/model-capability-badges.tsx`, `app/components/worker-backend-badge.tsx`. Landing: `.status/.dot/.accountDot` propri nel modulo. |
| Dialog/Modal | `components/ui/dialog.tsx` (Radix, `data-slot="dialog-*"`) | Import: 8 file. Composti sopra: `app/components/confirm-dialog.tsx`. Dialog custom per feature: `components/ui/custom-status-dialog.tsx`, `components/chat/forward-message-dialog.tsx`, `components/chat/message-history-dialog.tsx`, `components/stream/create-stream-dialog.tsx`, `components/fleet/fleet-modal.tsx`. |
| Alert / Banner / Error | `components/ui/alert.tsx` (varianti default/destructive/info/success/warning/muted) | **Alert importato in 0 file** (grep verificato). Di fatto: `Banner` di `app/components/ui.tsx` (info/success/warn/warning/error, border-l colorata) + `role="alert"` custom in `app/error.tsx` + pagine `app/error.tsx`, `app/not-found.tsx`, `app/global-not-found.tsx`, `app/components/not-found-content.tsx`. |
| Toast | — | **Assente**: `rg -i "toast|sonner|Toaster"` su app+components+packages/ui/src (esclusi test): 0 risultati. Feedback = Banner/inline. Nessuna duplicazione da unificare, una lacuna da decidere. |
| Skeleton / loading | `components/ui/skeleton.tsx` (primitiva) | Import skeleton: 10 file. `SkeletonCard.tsx` (composta Skeleton, ma con hex dark hardcoded `#1f2937/#020617`) + utility `.shimmer` in globals (thinking/upload: 3° meccanismo). |
| Empty state | `components/ui/EmptyState.tsx` (icona/titolo/descrizione/azione, `compact`) | Riferito in 46 file, importato quasi sempre via re-export del wrapper `app/components/ui.tsx:189` (`from "../components/ui"`), non dal path canonico. |
| Chat primitives | `packages/ui/src/primitives/*` (condivise SDK) | **9 file con lo stesso nome** esistono anche in `components/ui/`: attachment, bubble, button, composer, marker, message, message-scroller, reaction-picker, typing-indicator. Differenze reali lette (button): token `--am-*` vs `--fluxy-*`, varianti/size diverse. Usate dal dashboard solo in 9 file con import `@fluxy-chat/ui` (grep `rg -l "@fluxy-chat/ui"` in app+components). |
| Chrome pubblico | `app/landing/landing-chrome.tsx`, `app/components/marketing-shell.tsx` | Header/footer C condivisi pubblico+landing+banner beta/cookie. |
| Chrome console | `app/components/console-chrome.tsx`, `Header.tsx`, `console-sidebar/mobile-nav`, `console-nav.ts` (classi link `consoleNavLinkClass`) | Unico sistema console. |

---

## 4. Duplicazioni e hardcoded — conteggi (metodo dichiarato)

Metodo: Node walk ricorsivo, file `.tsx/.ts/.css` esclusi `*.test.*`, conteggio occorrenze regex
nel sorgente grezzo. Aree sovrapposte dichiarate (non sommabili tra loro). Pattern:
`bg-white` · `(text-black|bg-black|text-white)` · hex literal `#[0-9a-fA-F]{3,8}` ·
arbitrary `[…px]` · `(bg|text|border)-(slate|gray|zinc|neutral)-\d` ·
`hex-arbitrary (bg|text|border)-\[#`.

| Area (file) | bg-white | b/w | hex literal | arb. px | slate/gray/zinc | hex arbitrario classe |
|---|---|---|---|---|---|---|
| `app/landing/**` (48) | 52 occ/10 file | 100/14 | 144/13 | 85/12 | 234/15 | 19/6 |
| Pagine pubbliche `page.tsx` (68, solo i file page) | 0/0 | 4/1 | 8/3 | 13/4 | 4/1 | 3/2 |
| `app/` escl. landing/components/guides/compare (462) | 109/35 | 176/42 | 489/42 | 510/136 | 418/45 | — (non ricalcolato) |
| `app/components/**` (123) | 18/5 | 9/6 | 20/5 | 107/46 | 45/11 | 0/0* |
| `components/**` dashboard (141) | 72/34 | 90/27 | 239/33 | 249/73 | 152/25 | — |
| `components/ui/**` (35) | 5/5 | 2/2 | 8/2 | 51/20 | 27/6 | 8/2 |
| `packages/ui/src/**` (51) | 6/3 | 4/1 | 161/18 | 17/6 | 11/3 | 2/1 |

\* per `app/components` la colonna hex-arbitrario è dal primo passaggio con pattern corretto solo
su landing/ui/pkg (vedi ultime righe): il valore 0/0 per app_shared è riportato dal passaggio
iniziale e non va usato come evidenza (pattern lì era `[(bg|…)-#`). Tutti gli zero sono
"0 risultati del pattern dichiarato", non assenza di colore hardcoded in senso lato.

Lettura (con i numeri sopra, senza inferenze ulteriori):

- Il colore hardcoded nelle pagine è in gran parte **smaltito dai rescue CSS** (§2.1): le classi
  `bg-white/slate-*` esistono nel markup (109+52 occorrenze nelle due aree principali) e vengono
  rimappate a token da `html.dark…` e `.fc-console`. Togliere i rescue senza toccare il markup
  riaccende il bug dark; toccare il markup senza i rescue lascia rescue morti ma innocui.
- Magic number ricorrenti (app+components, esclusi test; regex `\[[^\]]*?(\d+px)`):
  `10px:405, 11px:170, 9px:56, 3px:11, 12px:9, 8px:9, 80px:8, 520px:8, 200px:7, 2px:7, 1px:7`.
  I `text-[10px]` non sono solo stile: i selettori rescue `.fc-console .text-\[10px\]` in globals
  dipendono dal valore esatto.
- `packages/ui` concentra hex nei temi/preset (161 occorrenze/18 file): è in gran parte la
  tabella `themes/presets.ts`, cioè token dichiarati, non drift.

### Tabella duplicazioni da unificare (Fase 3)

Costo: S = rename/alias locale o sostituzione meccanica; M = toccare più superfici con verifica visiva; L = migrazione tra sistemi (API diverse / package boundary).

| # | Cosa | Dove (path) | Costo | Nota per Fase 3 |
|---|---|---|---|---|
| 1 | **Button ×3 + landing btn** | `components/ui/button.tsx`; `app/components/ui.tsx:127-187`; `packages/ui/src/primitives/button.tsx`; classi `.btn*` in `landing-c.module.css` | **L** (console/wrapper), **M** (landing) | API incompatibili (size/varianti/loading). Wrapper e shadcn convivono: 71 file importano lo shadcn, le pagine console storiche importano il wrapper. Unificazione = migrare gli import del wrapper o farne un adapter che delega allo shadcn mantenendo size sm/md/lg. Package ui: non fondere senza decisione SDK (vedi #8). |
| 2 | **Input/Textarea ×2** | `components/ui/input.tsx`; `app/components/ui.tsx:73-125` | M | Stesso pattern del Button (wrapper custom con size). |
| 3 | **Card/Panel/Section/.card** | `components/ui/card.tsx` (4 import); `components/ui/Panel.tsx`; `Section` in `app/components/ui.tsx:38-71`; `.card` globals 772-774 | M | Scegliere una superficie "sezione" per console (Panel o Section) e mappare l'altra come alias; non introdurne una quarta. Landing non deve adottare Card shadcn (usa pannelli hairline propri). |
| 4 | **Alert inutilizzato vs Banner/error custom** | `components/ui/alert.tsx` (0 import); `Banner` wrapper; `app/error.tsx` | S–M | Decidere: adottare Alert (già tokenizzato) o promuovere Banner a primitiva in `components/ui`. Finché restano entrambi, i nuovi stati error nascono inline. |
| 5 | **Toast assente** | — (0 risultati grep) | M (se introdotto) | Non è una duplicazione: è una decisione. Se serve feedback effimero, un solo host va bene per dashboard; landing/console/chat devono condividere lo stesso. |
| 6 | **Skeleton ×3 meccanismi** | `components/ui/skeleton.tsx`; `SkeletonCard.tsx`; `.shimmer` globals | S | SkeletonCard va ripulita dagli hex dark hardcoded usando token; shimmer resta per stati in-chat (thinking/upload), documentarla come tale. |
| 7 | **Dialog custom per feature** | `components/ui/dialog.tsx` + `confirm-dialog.tsx` + 5 dialog/modal di feature (§3) | M | Verificare che i custom usino Radix Dialog (focus trap/Escape) come base; concentrare su `DialogContent` + `ConfirmDialog` pattern. Non cambiare API Radix. |
| 8 | **Primitives chat duplicate (9 nomi)** | `components/ui/{attachment,bubble,button,composer,marker,message,message-scroller,reaction-picker,typing-indicator}.tsx` vs `packages/ui/src/primitives/` | **L** | Boundary package: `packages/ui` è la libreria SDK (temi propri `--am-*`/`presets.ts`), dashboard ha fork allineate ai token Fluxy. Unificare = decidere chi possiede le primitive chat e param. per token. Da non fare come rename meccanico. |
| 9 | **Doppio blocco token `:root/.dark` in globals** | `globals.css` 14-172 vs `@layer base` 886-963 | S–M | Fusione in un blocco sorgente unico (mantenendo nomi `--primary/--card/…` e `--fluxy-*`/`--am-*`): rischio cascade, verifica dark/light obbligatoria. |
| 10 | **Token landing duplicati `.root`/`.chrome`** | `landing-c.module.css` 4-25 e 54-67 | S | Un solo blocco token condiviso via `:where(.root,.chrome)` o classe compose; nessun effetto visivo atteso. |
| 11 | **Badge specializzati** | `badge.tsx` + readiness/user-status/model-capability/worker-backend (§3) | S | Verificare che compongano `Badge`; se no, allinearli come varianti. |
| 12 | **Classi colore legacy nel markup** | Conteggi §4 (console 462 file, landing 48) | L se rimozione totale; **0 se si tengono i rescue** | Raccomandazione Fase 3: tenere i rescue come debt esplicito finché non c'è una passata per-superficie. La rimozione "globale" dei rescue senza sweep è vietata (§6). |

---

## 5. Asset/token già riutilizzabili per coerenza con un'app Flutter

(NDR: nessuna `REDESIGN/02-direzioni.md` esiste — §intro. Solo materiale già nel repo.)

| Asset/token | Valori (letti) | Path |
|---|---|---|
| Arancio brand (logo/bubble) | `#ff6a1a` (`--fluxy-logo-color`, `--fluxy-bubble-sent-bg` light, `--mkt-brand` dark, `--brand` landing) | `globals.css:67,70,308`; `landing-c.module.css:11,61` |
| Arancio testo/primario light | `#c2410c` (`--clerk-primary`, `--mkt-brand` light, `--fluxy-btn-primary-bg` dark bubble) | `globals.css:91,323,147` |
| Arancio su testo scuro landing | `--brand-text #8f3600` light / `#ffad7d` dark | `landing-c.module.css:12,78` |
| Verde segnale console/light | `--accent/--brand #1e8c4e`, hover `#166b3c`; dark `#4fd486`/`#6ce39b` | `landing-c.module.css:10,76`; `globals.css:48-49,128-129` |
| Ground/ink alluminio-grafite | light `#e8e8e4`/`#f3f3f0`/`#1b1d1b`; dark `#101210`/`#171a17`/`#f0f0eb` | `globals.css:33-44,112-123`; `landing-c.module.css:5-9,71-76` |
| Token chat (bubble/header/mention/btn) | Set completo `--fluxy-bubble-*`, `--fluxy-header-*`, `--fluxy-mention-*`, `--fluxy-btn-primary-*` in chiaro e scuro | `globals.css:70-89,147-167`; tipizzati in `packages/ui/src/themes/presets.ts:1-14` |
| Preset temi embeddabili | `default/dark/minimal/brand` — default bubble `#FF6A1A`, header `#C2410C` (dark `#E85F17/#111827`). Nota: preset `brand` è indaco `#6366F1` (lente anti-slop: è un preset chat opzionale, non l'identità landing) | `packages/ui/src/themes/presets.ts:19-76` |
| Font | Schibsted Grotesk (`--fx-sans`) + Martian Mono (`--fx-mono`), `display swap`, latin | `app/landing/c-fonts.ts` |
| Logo | `fluxychat-logo.svg`, `fluxychat-icon.svg` (anche favicon/metadata) | `apps/dashboard/public/`; `app/layout.tsx:23-26` |
| Radius/shadow concept | Radius quasi piatto 2px (console/Directions C), pill solo landing header/bottoni; scale `--shadow-1..5` | `tailwind.config.js:71-81`; `globals.css:54-64` |

Per Flutter: la palette da portare è arancio `#ff6a1a`/`#c2410c` + ground alluminio + verde segnale;
i token `--fluxy-bubble/header/mention/btn` sono già una tabella pronta da tradurre in
`ThemeData`/`ColorScheme`. Warning: i valori `Mkt` (marketing dark `#0b0b0c` ecc.) sono una
palette landing-specifica, non va confusa con quella console.

---

## 6. Vincoli per la Fase 3 (design system) — cosa NON rompere

1. **Themeable landing.** `.themeable` esiste solo come override dark
   (`:global(html.dark) .themeable`, modulo landing 70-80). Punti d'uso da non rinominare:
   `landing-c-home`, `landing-chrome` (header condizionale `themeToggle` + footer),
   `marketing-shell`, `solutions/[slug]`, `beta-banner`, `cookie-consent-banner`.
   `.root`/`.chrome` e le loro variabili (`--fx-sans/--fx-mono`) sono il contratto: rinominarle
   richiede aggiornare tutti e 6 i punti + `globals.css` (che legge `--fx-*`).
2. **Rescue dark esistenti.** Tre blocchi reggono pagine legacy: `html.dark:not(:has(#fc-marketing-root))`
   (globals 235-272), `#fc-marketing-root .mkt-band-*` (651-741, rimappe `.text-white`,
   `.bg-[#121214]`…), `.fc-console *` (1307-1538, incluse `.text-[10px]`→11px e blu→verde).
   Regola Fase 3: **rescue e markup si rimuovono insieme, per superficie**. Rimuovere un rescue
   "perché tanto i token nuovi sono puliti" rompe dark in silenzio sulle pagine non ancora migrati.
   L'id `#fc-marketing-root` è funzionale (gate `:has()`): rinominarlo riattiva i rescue sulla landing.
3. **Nomi consumati da Tailwind.** Le utility `bg-background`, `text-foreground`, `bg-card`,
   `border-border`, `bg-muted`… nascono dal mapping `rgb(var(--*-rgb)/<alpha-value>)` in
   `tailwind.config.js:11-70` + `@layer base` di globals. Rinominare `--background-rgb` ecc.
   spezza le utility in tutto il repo. Stesso per `--font-sans/--font-mono` (config + globals).
4. **`data-slot` è API.** `card/button/badge/dialog/skeleton/alert/input` espongono
   `data-slot="…"`; `.fc-console [data-slot=…]` (globals 1324-1346) e gli stati hover del modulo
   landing ci si appoggiano. Non rimuovere `data-slot` dalle primitive in Fase 3.
5. **Test e screenshot.** E2E in `apps/dashboard/e2e/` usa soprattutto `getByRole/getByText`
   e alcuni `data-testid` (`billing-page`, `billing-load-btn`, `cloudflare-cost-table`,
   `status-heading`, `deal-*`): non cambiare testi heading/`data-testid` senza aggiornare gli spec.
   Esiste `e2e/craft-baseline.integrated.spec.ts` (screenshot locali, saltati in CI): le classi
   strutturali landing (`.root/.hero/.console/.plans/.stackCard/.atlasCard`, `data-fx`,
   `data-motion`, `data-marketing-route="landing"`) sono il riferimento visivo di quegli scatti.
6. **Tema globale.** `<html class="light …">` + `ThemeProvider defaultTheme="light" enableSystem={false}`
   (`app/layout.tsx:40,69`) e script `THEME_INIT_SCRIPT`: `.light` è un alias di `:root`.
   Cambiare default o rimuovere `.light` altera primo paint e classi `html.dark` lette dai rescue.
7. **CSS-first è vietato come assunzione.** Il dashboard è Tailwind v3 con config file e `@apply`
   in globals (`.heading-*`, `.card`, layer base). Una migrazione a v4 CSS-first è un progetto a sé,
   non un sottoprodotto del design system.
8. **Accessibilità esistente da conservare.** Blocchi `prefers-reduced-motion` per
   `mkt-enter/marquee/blob/shimmer/cursor` (globals 447-462, 1031-1046, 1180-1185; modulo landing
   cursor con `forced-colors` e non mostrare su `pointer: coarse`), focus ring `.fc-console :focus-visible`
   e skip-link console (`#console-main`, `console-chrome.tsx:48-63`) e skipLink landing.
   La regola `* { transition: … 150ms }` (globals 777-781) va invece rivalutata: è globale e
   colpisce anche hover non previsti.
9. **Boundary docs.** Non assorbire font/CSS di `apps/docs` (Geist/Fumadocs) nel dashboard
   redesign; tenere solo i link reciproci (§1.4). Non rinominare rotte pubbliche `/docs`, `/guides`,
   `/compare` (mappa `GUIDE_TO_FUMADOCS` e SEO dipendono dai path, fuori scope Fase 3).

---

## 7. Sintesi operativa per la Fase successiva

- Superfici: **pubblico** (68 pagine, shell C/`MarketingShell`, squadratura landing) ·
  **console** (112 pagine, `.fc-console`) · **demo/onboarding** (vedi §1.3, chrome miste).
- Il design system di fatto è già: token Fluxy+shadcn in globals (doppio blocco `:root`),
  font C globali, `components/ui` shadcn, wrapper legacy `app/components/ui.tsx`,
  primitive chat forkate in `packages/ui`, CSS landing monolitico (4410 righe).
- Debito prioritario basso-rischio: #9/#10 (fusione blocchi token), #6 (SkeletonCard hex),
  #4 (Alert vs Banner), #11 (badge). Debito strutturale: #1/#2/#8 (Button/Input/primitive),
  #12 (legacy colors vs rescue) — vanno in fasi per-superficie, mai big-bang.

*Fine audit — nessun file di codice modificato. Questo file è l'unica scrittura.*
