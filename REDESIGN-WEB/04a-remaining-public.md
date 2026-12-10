# 04a : Pagine pubbliche rimanenti (solutions, share, sign-in, sign-up): design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (ultime pagine pubbliche) - Direzione 1 «Alluminio e hairline»
(`02-direzioni.md` sezione Direzione 1), token Fase 3 (`03-tokens.md`), finding
pertinenti (`01-audit-landing.md` F-01/F-04/F-14 lato superfici e pattern; nessuno
specifico su queste quattro rotte, perimetro escluso dagli audit precedenti),
pattern delle fasi precedenti (`04a-compare-subroutes.md`, `04a-why.md`: wrapper
scoped nel modulo landing, selettore H1 rafforzato `main.<wrapper> h1.pageTitle`,
classi condivise intatte).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente
gradienti viola o blu di default, niente card identiche ripetute, copy specifico,
stati completi, accessibilita, niente em dash nel copy nuovo o toccato).
Nessuna logica, routing, data fetching, auth, API o metadata SEO toccati; nomi
pubblici dei componenti e delle loro props invariati. Solo presentazione: token,
tipografia, spacing, stati visivi. Nessun contenuto inventato.

## Obiettivi e azioni primarie esistenti (nessuna inventata)

- **Solutions `[slug]`** (`app/solutions/[slug]/page.tsx`, dati `ROOM_CATALOG` in
  `lib/room-catalog.ts`, invariati): il visitatore capisce in una scansione cosa
  gira nella stanza (superfici reali, «Not for» esplicito, fatti Status/Runtime/
  Data/Licence/Entry in colonna laterale) e parte con l'azione gia presente in
  hero: primaria «Open the console» (`room.consoleHref`, solo dove esiste) e
  secondaria testuale gia presente («Read the docs» a `docsSiteHref(room.docsSlug)`
  oppure «See the kernel» a `/#mechanism`). Nessun CTA nuovo in chiusura: la
  pagina ha gia header landing con la sua azione (`LandingHeader startHref`,
  invariato) e una sola primaria per sezione (hero). Breadcrumb esistente:
  «All rooms» a `/#rooms`, pubblico, target gia 44px.
- **Share `[roomId]`** (`app/share/[roomId]/page.tsx` +
  `public-share-live-view.tsx`): il visitatore con un token di condivisione
  valido (`isShareableToken`: 48 hex, `lib/public-share-url.ts`) vede la stanza
  pubblica in sola lettura; il flusso di accesso non cambia (token opaco, non
  roomId; whisper e messaggi `role:`/`visibleTo` mai renderizzati; guest join
  solo se il Worker lo abilita). Compito visivo: capire subito nome stanza,
  modalita spettatore e limiti gia dichiarati nel testo esistente, con stati
  loading / errore link / rifiuto guest join leggibili e onesti. Azioni gia
  presenti e invariate: «Back to home» (`HOSTED_PATHS.landing`) nello stato di
  errore, «Source on GitHub» in coda allo stato valido. Nessun rimando guest a
  sign-in o demo viene inventato: oggi non esiste sulla superficie e non si
  aggiunge.
- **Sign-in / Sign-up** (`app/sign-in/[[...sign-in]]/page.tsx`,
  `app/sign-up/[[...sign-up]]/page.tsx`): concentrazione sul form Clerk gia
  montato (stesse props `routing`, `path`, `signUpUrl`/`signInUrl`,
  `forceRedirectUrl`, `fallbackRedirectUrl`, catch-all invariati). Obiettivo:
  colonna form centrata e sobria sul ground token, nessun attrito visivo, focus
  completo, mobile senza overflow. L'unica azione primaria e quella interna al
  form Clerk («Continue», da `clerkLocalization` esistente).

## Montaggio reale verificato nel codice

- **Solutions**: niente `MarketingShell`; la pagina monta direttamente
  `styles.root` + `styles.themeable`, `LandingHeader`, `LandingMotion`,
  `LandingFooter` e `RoomPlate` (variante `detail`, fuori perimetro di modifica).
  Non esiste un elemento `<main>`: il contenitore e `div.wrap > div.detailMain`,
  quindi il selettore rafforzato richiede di rendere `detailMain` un `<main>`
  (cambio semantico di presentazione, nessun effetto su routing o dati).
  H1 oggi `detailTitle` con clamp fino a 7rem fuori token; H2 `detailH2` fino a
  2.4rem; superfici in righe hairline con marker «+» in `--brand` (arancio
  riempitivo usato come testo, 2,33:1 su ground light: ruolo vietato dalla
  Direzione 1); `detailRelated a:hover` in `--brand` con lo stesso difetto;
  label mono a 11px (`0.6875rem`) sotto il minimo token (12px); nota «Not for»
  a 14px fuori scala body. Link correlati a target sotto 44px.
- **Share**: `MarketingShell` (main `.page`, legacy `.page :global(h1)` a clamp
  fino a 6,4rem domina le utility `text-2xl`/`text-3xl` del componente) +
  `PublicShareLiveView` (client) che monta `ChatWindow` da `@fluxy-chat/ui`
  (tema SDK proprio, fuori perimetro: non si ritoccano i suoi interni).
  Difetti: H1 a clamp legacy; corpo a 14px (`text-sm`); eyebrow con tracking
  0,2em; link «Back to home» e «Source on GitHub» in `text-brand` (in
  `globals.css` e il verde console `#1e8c4e`, 3,48:1 su ground light, sotto AA
  per testo piccolo) e a target inline sotto 44px; errore guest join in
  `amber-700` su ground light al limite AA; stati loading gia presenti
  (`role="status"`, invariati).
- **Sign-in/up**: `MarketingShell` con colonna `max-w-lg` centrata flex +
  componente Clerk con `appearance={clerkAuthAppearance}`
  (`lib/clerk-copy.ts`): variabili gia referenziate a token CSS
  (`--clerk-primary`, `--text-*`, `--surface-*`, `--destructive`, `--success`)
  tranne `borderRadius: "0.75rem"` (12px, fuori scala Fase 3: controllo 2px) e
  nessun `fontFamily` agganciato a `--fx-sans`. Lo stesso oggetto appearance e
  condiviso da `ClerkProvider` (`app/components/clerk-root.tsx`) e dalla pagina
  `cli-auth`: allineare i valori nel punto unico e dichiararlo, nessun cambio di
  semantica auth. La legacy `.page :global(h1:not(.cl-headerTitle))` esclude gia
  il titolo Clerk: nessun override tipografico sul titolo del form.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Wrapper scoped per pagina nel modulo landing, classi condivise intatte**:
  `solutionPage` su `<main className={detailMain + solutionPage}>` in solutions;
  `sharePage` aggiunto via `className` a `MarketingShell` in share (il main
  resta quello dello shell); `authPage` aggiunto via `className` a
  `MarketingShell` in sign-in e sign-up. H1 con classe aggiuntiva `pageTitle`
  e regola `main.<wrapper> h1.pageTitle` a `--type-h1` 44px/48px (pattern
  compare/why) solo su solutions e share; mai sul titolo Clerk.
- **Solutions**: lede a `--type-lead`, H2 a `--type-h2`, superfici e paragrafi a
  `--type-body` 16px/26px, marker «+» e hover correlati da `--brand` a
  `--brand-text` AA, label mono portate a `--type-label` 12px, link correlati a
  target minimo 44px con focus-visible. Righe hairline gia presenti restano il
  pattern: nessuna card identica aggiunta, nessuna azione nuova.
- **Share**: solo gli elementi propri della pagina (eyebrow, H1, paragrafi
  descrittivi, stati loading/errore, link esistenti) passano a classi scoped
  con token landing (`--type-body`, `--ink-2`, `--brand-text` AA light 6,34:1
  e dark 10,33:1; errore guest join con bordo `--brand-text` e testo `--ink-2`
  invece dell'amber generico). Link standalone a `min-height: 44px` con
  underline e focus-visible. Interni di `ChatWindow` e logica di accesso
  (validazione token, fetch meta, guest join, filtro whisper) intatti.
- **Sign-in/up**: solo valori gia configurati in `clerkAuthAppearance`:
  `colorPrimary` da `var(--clerk-primary)` a `var(--brand-text)` (ruolo
  arancio-testo Fase 3, AA su panel in entrambi i temi: light 7,01:1, dark
  9,63:1; il primo piano resta `var(--clerk-primary-foreground)`, bianco su
  `--brand-text` light e ink su `--brand-text` dark, entrambi AA),
  `borderRadius` da `0.75rem` a `var(--radius)` (2px, token controllo Fase 3),
  nuovo `fontFamily: var(--fx-sans, system-ui, sans-serif)` agganciato alla
  variabile font gia caricata dal root layout. Nessuna prop auth, redirect o
  routing toccata; se lo screenshot mostra che Clerk rifiuta un valore, si
  torna al solo wrapper e si dichiara. Wrapper `authPage`: colonna centrata con
  `min-width: 0` anti-overflow e focus-visible esplicito in `--brand-text`
  (aggiuntivo, non sostitutivo di quello Clerk).
- **Dark reale**: token landing via `.themeable`/`html.dark` per solutions e
  share; per auth i token `--brand-text`/`--radius`/`--clerk-*` di `globals.css`
  in light e dark, verificati da screenshot e non assunti. Mobile 390 senza
  overflow di pagina su tutte e quattro le superfici.

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109;
spento a fine lavoro e porta verificata libera): desktop 1440 e mobile 390,
light e dark, su una solutions campione (`/solutions/chat-core`), share
(`/share/` con token di esempio non valido: stato di errore onesto gia gestito
dal componente, nessun token reale inventato o cercato) e sign-in e sign-up,
salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-restanti\` e
aperti e letti prima del report. `typecheck` dashboard con heap 8192 verde,
lint mirato sui file toccati a 0 errori, `build` dashboard verde, grep em dash
sulle righe aggiunte pari a 0. Nessun commit (committa il coordinatore).
