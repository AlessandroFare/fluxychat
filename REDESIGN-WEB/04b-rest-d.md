# 04b - Blocco D route residue: design contract (Fase 4B, redesign-web)

Subagent: Fase 4B blocco D (route residue non coperte dai blocchi precedenti).
Direzione 1 "Alluminio e hairline" (`02-direzioni.md`), modalita landing
VARIANCE 7-8 / MOTION 4-6 / DENSITY 2-4 e modalita console VARIANCE 2-3 /
MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding pertinenti di `01-audit-dashboard.md`
(demo pubblica) e `01-audit-landing.md` (F-01 chrome/root, F-04 arancio come
testo), contract gia committati `04a-home.md`, `04a-pricing.md`,
`04a-compare.md`, `04a-trust.md`, `04a-features.md`, `04a-why.md`,
`04a-legal.md`, `04a-guides.md`, `04a-templates.md`,
`04a-remaining-public.md` (wrapper scoped `solutionPage`, `sharePage`,
`authPage` nel modulo landing, selettore H1 rafforzato, classi condivise
intatte) e `04b-rest-a.md`, `04b-rest-b.md`, `04b-rest-c.md` (pattern console:
label visibili, hint accanto ai controlli disabilitati, superfici token,
`tabular-nums`, target coarse 44px, valori mancanti espliciti mai "None").
Skill: `anti-ui-slop` e `design-taste-frontend` caricate;
`web-design-guidelines` non installata, principi applicati (una azione
primaria per sezione, stati completi e distinguibili, nessun contenuto
inventato, niente em dash nel copy nuovo o toccato).

Perimetro: solo le route residue sotto e i componenti montati solo da loro
(verificato con grep). Nessun tocco a layout/chrome condiviso, rooms,
moderation, inbox, agents hub/dettaglio/sottoviste, settings e sottopagine,
`/privacy`, `/security`, billing, projects/overview/account, blocchi A, B, C,
marketing gia rifatto in 4A (home, pricing, compare e subroute, trust,
features e realtime, why, templates indice e code, legali, guides, solutions,
share, sign-in, sign-up), worker, docs app, pacchetti. Nessuna logica di
business, routing, data fetching oltre Retry sulle fetch esistenti, auth, API,
metadata/SEO, nome pubblico di componente o prop esistente. Handler esistenti
(gate `/enter`, bootstrap CLI, sessione demo, invii form DSA, health status)
semanticamente identici. Nessun contenuto o claim inventato: testi nuovi
limitatissimi ai soli hint di stato accanto a controlli gia disabilitati.

## Inventario reale verificato nel codice (classificazione obbligatoria)

Elenco completo di `app/**/page.tsx` confrontato con tutti i blocchi gia
committati. Le route gia coperte non sono state riaperte. Residue reali:
quelle in tabella piu `/landing`, trovata in inventario e non in nessun
blocco.

| Route | Classificazione | Mount verificato | Esito previsto |
|---|---|---|---|
| `/enter` | utility-auth (gate operatore, `ConsoleShell`) | `ConsoleShell`, ack via `/api/console-ack`, label gia associata | Toccata: solo residui evidenti |
| `/cli-auth` | utility-auth (`MarketingShell`) | `MarketingShell` senza `authPage`, Clerk `clerkAuthAppearance` condiviso con sign-in | Toccata: solo presentazione |
| `/demo` | altro: playground pubblico autonomo | nessun shell; `main` interno annidato nel `main` root, `LandingFooter`, chat `FluxyChat` e `DemoWorkbench` esterni | Toccata: solo chrome della pagina |
| `/docs` | pubblica marketing (`MarketingShell`) | classi landing `pageWide/pageHero/pageTitle`, sezioni basse generiche Tailwind | Toccata: wrapper scoped + superfici basse |
| `/get-started` | pubblica marketing (`MarketingShell`) | classi landing, piu `QuickstartSdkSnippet`, `GetStartedSelfHostSection`, `GetStartedAuthCta` montati solo qui | Toccata: wrapper scoped + componenti sole-vista |
| `/for-teams` | pubblica marketing (`MarketingShell`) | solo classi landing `pageNarrow/pageHero/pageTitle` | Toccata: solo wrapper scoped |
| `/incident` | pubblica marketing (`MarketingShell`) | `VerticalUseCasePage` condiviso solo da incident, operations, support, pr-review | Toccata tramite componente condiviso |
| `/operations` | pubblica marketing (`MarketingShell`) | idem | Toccata tramite componente condiviso |
| `/pilot` | pubblica marketing (`MarketingShell`) | Tailwind generico, nessun classe landing, link `text-brand` | Toccata: allineamento a `pageNarrow` e classi landing |
| `/pr-review` | pubblica marketing (`MarketingShell`) | `VerticalUseCasePage` | Toccata tramite componente condiviso |
| `/report` | pubblica marketing (`MarketingShell`) | classi landing + `DsaReportForm` montato solo qui | Toccata: wrapper scoped + form |
| `/status` | pubblica marketing (`MarketingShell`) | classi landing + `StatusHistorySection` montato solo qui (con test) | Toccata: wrapper scoped + token stato |
| `/support` | pubblica marketing (`MarketingShell`) | `VerticalUseCasePage` | Toccata tramite componente condiviso |
| `/labs` | pubblica marketing (`MarketingShell`) | classi landing + `LabsWorkerVerticals` montato solo qui (con test) | Toccata: solo wrapper scoped |
| `/migrate-chatgpt` | pubblica marketing (`MarketingShell`) | solo classi landing `pageNarrow/pageHero/pageTitle` | Toccata: solo wrapper scoped |
| `/agents/[id]/chat` | console autenticata (layout agents) | `Panel` + `ConsolePanelHeader` + `FluxyChat` gia montati | Toccata: solo pannello attorno alla chat |
| `/agents/[id]/invoke` | console autenticata (layout agents) | `Panel`, `RoomPicker`, `Input`, run history gia montati | Toccata: solo presentazione del pannello |
| `/agents/[id]/edit` | console autenticata (layout agents) | mount point di `AgentProfileEditor` | Dichiarata allineata (micro-fix agenti-sub); solo token del pannello not-found nel mount |
| `/templates/code` | console autenticata | `templates.module.css` presente (wrapper 4A gia committato) | Invariata: gia rifatta in 4A, marker verificato |
| `/share/[roomId]` | pubblica marketing (`MarketingShell`) | classe `sharePage` nel mount e `pageTitle` nella vista (4A remaining-public) | Invariata: gia rifatta in 4A, marker verificati |
| `/landing` | altro: redirect puro | `permanentRedirect("/")`, 6 righe | Invariata: redirect invariato, solo verifica navigazione |

Route reali in inventario gia coperte da blocchi precedenti e quindi escluse
con classificazione ereditata dai loro contract: `/` e legali, guides,
solutions, sign-in, sign-up (pubbliche 4A); `/privacy` e `/security`
(console, contract settings); `/settings/status` e `/settings/support`
(console, sottopagine settings); threads, saved, activities, profile,
notifications, user-activity, users (console, projects-account).

## Residuo trasversale trovato (motivo del wrapper scoped)

Le pagine pubbliche residue usano `pageTitle` e `pageH2` legacy del modulo
landing (clamp fino a 6,4rem e 3,1rem) senza il wrapper scoped che in 4A ha
riportato H1 e H2 alla scala token (`main.<wrapper> h1.pageTitle`,
`--type-h1` 44px, `--type-h2` clamp 28-36px). Intervento coerente col pattern
4A, senza ridefinire wrapper esistenti: una sola classe nuova `restPage` nel
modulo landing, con regola H1 (`main.restPage h1.pageTitle`), regola H2
(`.restPage .pageH2`) e lede (`.restPage .pageLede`) sui token Fase 3,
aggiunta in coda al modulo dopo `authPage`. La classe viene applicata via
`className` a `MarketingShell` (o al suo interno in `VerticalUseCasePage`)
solo sulle route residue sopra. Nessuna classe condivisa esistente viene
modificata.

## Interventi previsti per route

1. **`/enter` (utility-auth):** H1 da clamp marketing 2,4-3,2rem a scala
   console 24px semibold; eyebrow da mono 10px a sans 12px semibold uppercase
   con icona su `--brand-text`; errore da `text-red-600` libero a token
   destructive con `role="alert"`; bottoni primari e secondari con target
   coarse 44px. Label del codice gia associata, invariata. Semantica ack
   (`acknowledge`, `nextPath`, codici) identica.
2. **`/cli-auth` (utility-auth):** riuso di `styles.authPage` gia esistente
   sul `MarketingShell` (stesso wrapper di sign-in e sign-up); eyebrow da
   `text-brand` (verde console 3,48:1 su ground light, sotto AA per testo
   piccolo) a `text-[var(--brand-text)]`; H1 da clamp inline a `text-3xl`
   semibold; card di stato e card senza Clerk da `rounded-2xl` con ombra a
   `rounded-sm` hairline su token senza ombra; errore bootstrap da palette
   rossa hardcoded a wash destructive su token con `role="alert"`; CTA senza
   Clerk da hex inline e pill con hover lift alle classi landing esistenti
   `btnPrimary` (stesso trattamento `.root`/`.chrome` di Fase 3) e H1 a
   `pageTitle` capped da `restPage`. Props Clerk,
   `redirect_uri`, bootstrap e redirect invariati.
3. **`/demo` (altro, playground pubblico):** solo chrome della pagina.
   `main` interno diventa `div` (landmark unico nel `main` root, finding
   audit dashboard); accento hero da hex Clerk hardcoded a `--brand-text`;
   focus-visible da `--ring` a `--brand-text` su link hero e bottoni di
   errore; pannello errore con icona ambra hardcoded sostituito da wash
   destructive su token e `role="alert"`; pannello Turnstile da
   `rounded-2xl` con ombra a `rounded-sm` hairline; bottoni prompt simulati
   e CTA finali da `rounded-xl` con ombre a token `rounded-sm`, focus-visible
   dichiarato e target coarse. `FluxyChat`, `DemoWorkbench`, background,
   sessione guest, Turnstile, missioni e footer restano invariati nella
   semantica e non si toccano gli interni della chat.
4. **`/docs` (pubblica):** aggiunta di `restPage`; sezioni basse fuori dal
   sistema landing allineate senza cambiare testi: blocchi codice da
   `bg-zinc-950`/`rounded-xl` al pattern token codice dei blocchi A e B
   (`bg-foreground` con `text-background`, `rounded-sm`); card StackBlitz da
   `rounded-xl` con ombra a `rounded-sm` hairline senza ombra. Link, search,
   hero e dati restano come sono.
5. **`/get-started` (pubblica):** aggiunta di `restPage`.
   `QuickstartSdkSnippet` (solo questa vista): contenitore da dark hardcoded
   slate con `rounded-2xl` e ombra al pattern token codice sopra, `pre` da
   11px a 12px minimo, bottoni copia con target coarse e focus-visible su
   token inverso del pannello; testi e comandi invariati.
   `GetStartedSelfHostSection` (solo questa vista): sezione da `rounded-2xl`
   a `rounded-sm`; CTA arancio hardcoded `#F6821F` a token foreground/background
   con focus dichiarato (testo invariato); link secondari a `rounded-sm`.
   `GetStartedAuthCta`: verificato, gia su `Button` token, invariato.
6. **`/for-teams`, `/labs`, `/migrate-chatgpt` (pubbliche):** sola aggiunta
   di `restPage` al `MarketingShell`. Markup, copy e link invariati.
   `LabsWorkerVerticals` resta invariato (gia su classi landing).
7. **`/incident`, `/operations`, `/support`, `/pr-review` (pubbliche):**
   sola aggiunta di `restPage` dentro `VerticalUseCasePage`, unico componente
   condiviso dalle quattro route. Dati `verticalLandingBySlug`, scaffold e
   copy invariati.
8. **`/pilot` (pubblica):** la pagina e l'unica pubblica residua fuori dal
   sistema landing. Allineamento minimo con lo stesso markup testuale:
   `MarketingShell` con `pageNarrow` piu `restPage`; H1 a `pageTitle`;
   introduzione a `pageLede`; sezioni a `pageSection` con `pageBody`;
   H2 a `pageH2`; rimossi `text-brand` e classi tipografiche generiche
   sostituite dalle classi landing (i link in `pageBody` sono gia
   `--brand-text` AA nel modulo). Nessuna parola di copy cambiata, incluso
   il mailto esistente.
9. **`/report` (pubblica):** aggiunta di `restPage`; link di coda da
   `text-brand` a `text-[var(--brand-text)]`. `DsaReportForm` (solo questa
   vista): input e textarea con target coarse 44px; errore da `text-red-600`
   a token destructive (ruolo esistente invariato); pannello di successo a
   `rounded-sm` con `role="status"`. Submit, validazione e endpoint invariati.
10. **`/status` (pubblica):** aggiunta di `restPage`; colore di stato
    "down" da hex `#b42318` inline a `var(--destructive)` (stesso valore
    misurato AA in Fase 3, ora via token) in pagina e in
    `StatusHistorySection`; data "Checked at" in `<time dateTime>`.
    `StatusHistorySection`: solo il token colore di cui sopra, nessun cambio
    a conteggi, barre, legenda ne testi (test esistenti invariati nella
    semantica). Fetch health/status e calcolo uptime invariati: nessun Retry
    aggiunto perche la pagina e server component con fetch esistenti e lo
    stato di errore e gia dichiarato in tabella.
11. **`/agents/[id]/chat` (console):** solo pannello attorno alla chat gia
    montata: `rounded-2xl` del `Panel` e del pannello not-found a `rounded-sm`
    da token; chip del deep link a `rounded-sm`. `FluxyChat`, room, header e
    navigazione invariati.
12. **`/agents/[id]/invoke` (console):** solo presentazione: pannelli a
    `rounded-sm`; campo Room tramite prop `label` esistente di `RoomPicker`;
    campo Message con label visibile associata `htmlFor`/`id`; bottone
    Invoke senza classi hardcoded `bg-brand`/hover hex (variante token di
    default) con target coarse; hint testuale accanto quando Invoke e
    disabilitato perche mancano stanza o messaggio (motivo gia nei guard
    esistenti); pulsante testuale "Chat in room" da `text-brand` a
    `text-[var(--brand-text)]`. Semantica invoke, run history e handler
    invariati.
13. **`/agents/[id]/edit` (console):** verificato e dichiarato allineato.
    `AgentProfileEditor` risulta gia allineato dal micro-fix del giro
    agents-sub (grep: nessun `rounded-xl/2xl`, nessun `bg-white`/`slate`,
    nessun hex nel componente; `Panel rounded-sm`; prop additiva
    `primaryHint` presente). Nel mount point si corregge solo il pannello
    not-found da `rounded-2xl` a `rounded-sm`, come chat e invoke. Nessun
    tocco all'editor ne alla pagina `new`.
14. **`/templates/code`:** invariata. Marker 4A verificato: import di
    `../templates.module.css` e classi del wrapper templates gia committati.
15. **`/share/[roomId]`:** invariata. Marker 4A verificati: classe
    `sharePage` sul `MarketingShell` nel mount, `pageTitle` nella vista, e
    grep senza `text-brand`, `rounded-2xl`, `bg-white`, `slate` ne ombre
    residue nella vista.
16. **`/landing`:** redirect invariato. File di 6 righe con
    `permanentRedirect("/")`: nessun chrome ne contenuto aggiunto, nessuna
    modifica al file. Solo verifica di navigazione a runtime.

## Stati richiesti dove applicabili

- **Loading:** invariati (skeleton esistenti in `/enter`, stati demo
  esistenti, `SkeletonCard` run history in invoke). Nessun nuovo stato
  inventato; nessuna vista residua mostra un falso empty nuovo.
- **Errore:** `/enter`, `/cli-auth` e `/report` presentano l'errore gia
  esistente con `role="alert"` su token destructive; `/demo` idem sul
  pannello errore gia presente. Nessuna fetch nuova: i Retry esistenti
  (demo "Try again", refresh) richiamano le stesse chiamate.
- **Senza permesso o input incompleto:** hint visibile accanto a Invoke
  (stanza o messaggio mancanti) e, in `/enter`, motivo del codice gia in
  pagina conservato; in `/cli-auth` lo stato senza Clerk resta dichiarato
  nel testo esistente.
- **Dato mancante:** nessun valore nuovo introdotto; `/status` dichiara
  gia "Unknown", "No samples yet" e gap come testo, invariati.
- **Focus:** outline `--brand-text` dichiarato dove i markup toccati usano
  classi locali (`authPage` esistente per cli-auth, regole landing per le
  pubbliche, outline globale `.fc-console` per enter e agents).
- **Target coarse:** controlli standalone toccati con
  `[@media(pointer:coarse)]:min-h-11` o `min-h-11` come nelle viste 04b
  precedenti; link inline in prosa invariati.
- **Dark reale:** via token esistenti soltanto. Rimossi localmente alle
  route toccate: hex inline e palette hardcoded (Clerk orange demo, zinc
  docs, slate snippet, `#F6821F` self-host, `#b42318` status, rosso/ambra
  hardcoded in cli-auth, enter, report, demo), `rounded-2xl` e ombre sulle
  superfici toccate (`rounded-sm`, hairline). Nessun hex o rgb nuovo.
  Nessun nuovo rescue globale.

## Verifiche previste

Screenshot PRIMA e DOPO (workdir `apps/dashboard`,
`pnpm exec next dev --webpack -p 3115 -H 127.0.0.1`, env di solo processo
`NEXT_PUBLIC_FLUXY_E2E_SELF_HOST=1` e chiave Clerk svuotata, navigazione solo
su `http://127.0.0.1:3115`, mai localhost, mai 3109; server spento a fine
lavoro e porta verificata libera): desktop 1440 e mobile 390, light e dark,
su campione rappresentativo delle route effettivamente toccate (almeno una
console, una pubblica, una utility). Stati popolati solo via intercettazione
locale dichiarata nello script di cattura. PNG salvate in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-4b-rest-d\`
e aperte prima del report. Per i redirect solo verifica di navigazione.
Typecheck dashboard (heap 8192) verde, lint mirato 0 errori sui file
toccati, build dashboard verde, test esistenti delle viste toccate verdi
(status history, labs). Grep em dash sulle righe aggiunte pari a 0, codice
e contract inclusi. Nessun commit (committa il coordinatore).

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- Interni chat e pannelli condivisi non si toccano: `FluxyChat`,
  `DemoWorkbench`, `ChatWindow` (share, gia fuori perimetro 4A),
  `AgentProfileEditor` (gia allineato), primitive legacy
  `Panel`/`Button`/`Input` in `app/components/ui.tsx`.
- Classi condivise del modulo landing (`pageCardLink` a 11,2px mono,
  `scaffold`, `pageTitle` legacy) non si modificano: il blocco D copre solo
  le route residue tramite `restPage`; eventuale pulizia globale del modulo
  e residuo per il gate Fase 5.
- Pannello not-found degli agents (`Agent not found or still loading`):
  semantica invariata (confonde carico e assenza come nel resto del giro
  agents gia committato); si tocca solo il raggio.
- Demo `/demo` resta senza `MarketingShell` per vincolo (secondo `main`
  risolto a `div`, ma header e footer restano quelli esistenti): nessuna
  unificazione di shell in questo giro.
- `/status` resta server component senza Retry client: lo stato di errore
  Worker e gia presentato in tabella e in history; aggiungere un client
  cambierebbe la semantica della fetch.
