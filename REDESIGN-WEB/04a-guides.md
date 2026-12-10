# 04a : Guide pubbliche: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (sezione guide pubbliche) - Direzione 1 «Alluminio e hairline» (`02-direzioni.md`
sezione Direzione 1), token Fase 3 (`03-tokens.md`), pattern contract, wrapper scoped e selettore h1
rafforzato `main.<wrapper> h1.pageTitle` di `04a-legal.md` e `04a-features.md`. Le sezioni guides
degli audit Fase 1 sono una sola classificazione (`01-audit-struttura.md` sezione 1.1: `guides/` 29,
pagine editoriali autonome con mappa verso Fumadocs in `GUIDE_TO_FUMADOCS`) e un richiamo a
ricondurre corpo e tabelle ai token C (`01-audit-landing.md`): inventario e difetti sono verificati
qui dal codice reale.
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti viola o
blu di default, niente card identiche ripetute, copy specifico, stati completi, accessibilita, niente
em dash nel copy nuovo o toccato).
Modalita landing: VARIANCE 7-8 / MOTION 4-6 / DENSITY 2-4. Nessuna logica, routing, data fetching,
auth, API o metadata SEO toccati; nomi pubblici dei componenti invariati. **Contenuti intatti nella
sostanza** (titoli, link, codice, fatti, `seoTopics`, path canonico): solo presentazione. Nessun
contenuto inventato. Le guide dashboard sono superfici separate dai docs Fumadocs (`apps/docs`,
altro prodotto in questo redesign): qui si toccano solo le superfici `/guides` del dashboard.

## Obiettivo e azione primaria per pagina (gia presente, una sola)

Il lettore arriva da ricerca o link esterno: in una scansione capisce di cosa tratta la guida
(titolo, sottotitolo, prime sezioni) e arriva al codice o alla chiusura senza attrito (colonna di
lettura 68ch, corpo 16px, codice leggibile, navigazione coerente).

- **Indice `/guides`**: orientare alla guida giusta e al docs site. Primaria gia presente in hero:
  «Open the playground» (`/demo`, senza signup); secondaria gia presente «Docs site». In chiusura
  resta primaria «Quickstart on docs» (gia presente); «Compare approaches» e «Get started» gia
  presenti restano secondarie con gli stessi href. Nessuna azione nuova.
- **Guide dettaglio (28)**: leggere una guida e chiudere con il passo successivo gia presente in
  `MarketingGuidePage`: primaria «Get started» (`HOSTED_PATHS.getStarted`), secondarie gia presenti
  «Compare vendors» e «Dev.to walkthrough». Il breadcrumb gia presente («All guides», «Home») e la
  lista «Related guides» gia presente restano gli unici percorsi tra guide: nessun prev/next
  inventato, nessun href cambiato.

## Inventario reale (verificato nel codice, 29 route)

- **1 indice** `app/guides/page.tsx` (131 righe): `MarketingShell` + `pageNarrow`, hero, ricerca
  docs (`DocsSearch`), **tabella** delle guide (`pageTable`, 22 righe da `ALL_GUIDES`), articolo
  esterno Dev.to, CTA di chiusura. E l'unica pagina con tabella: il tipo contenuto delle guide
  dettaglio (`lib/guides/types.ts`: title, subtitle, sections con paragraphs/bullets/code/link,
  seoTopics) non ha campi tabella.
- **28 guide dettaglio**: gusci da ~23 righe che delegano a `MarketingGuidePage`
  (`components/marketing/marketing-guide-page.tsx`, usato solo da queste 28 pagine: verificato con
  grep) con contenuto in `lib/guides/<slug>.ts` e related da `relatedGuidesExcept`.
  - **12 con blocchi codice**: agent-events-same-stream (1), build-chat-nextjs-fluxychat (2),
    gdpr-compliance (1), jwt-auth (1), mcp-for-coding-agents (1), migrate-from-partykit (1),
    nextjs-vercel-realtime-chat (1), oauth-encryption (2),
    offline-notify-in-app-plus-sms (1), reconnect-durable-objects-hibernation (2),
    session-security (1), webhook-signing (1).
  - **16 senza codice**, solo paragrafi ed elenchi puntati.
  - **Lunghe**: migrate-from-partykit (~5,8k caratteri di contenuto), reconnect (~4,3k).
    **Corta**: llm-memory-vs-room-state (~1,6k, la piu breve).
- **Difetto strutturale centrale**: `MarketingGuidePage` non monta `MarketingShell`, quindi le 28
  guide dettaglio vivono fuori da `.root`/`.themeable` (niente token C, niente footer landing,
  niente skip-link) con utility Tailwind generiche: paragrafi 14px in muted, H1 `text-3xl/4xl`,
  related e CTA in card `rounded-xl`, link `text-brand` (verde console, non il ruolo arancio
  testuale Fase 3), breadcrumb e related con target inline sotto 44px. L'indice invece usa gia
  `MarketingShell` e classi `page*`, ma con H1 sul clamp marketing (fino a 6,4rem) e tabella con
  `min-width: 640px` e scroll orizzontale interno su mobile.
- **Breadcrumb pubblico**: le guide dettaglio hanno un breadcrumb manuale pubblico corretto
  («All guides» a `/guides`, «Home» a `/`): nessuna scritta Console ne rimando al sign-in per i
  guest, verificato nel codice del componente. Va solo portato a target 44px e focus completo,
  senza regredire. L'indice non ha breadcrumb (hero proprio), invariato.
- **Divergenza dati segnalata, non corretta**: `ALL_GUIDES` (`lib/guides/related-guides.ts`) elenca
  22 guide; 6 route dettaglio (jwt-auth, webhook-signing, api-key-management, session-security,
  oauth-encryption, gdpr-compliance) non compaiono ne nella tabella indice ne nei related.
  Aggiungerle sarebbe modifica di dati, non di presentazione: resta residuo per il coordinatore.

## Dove il layout condiviso copre tutto, dove serve un fix per pagina

- **Copertura condivisa (29/29)**: tutto il restyle articolo sta in `MarketingGuidePage` (le 28
  dettaglio) piu il wrapper scoped sull'indice. Nessuna delle 28 pagine dettaglio richiede fix
  individuali: titolo, sezioni, codice, related e CTA sono renderizzati in un unico componente.
- **Indice**: fix mirato solo sul suo markup esistente (wrapper `main.guidesPage`, tabella che si
  impila su mobile come `legalTable`, nessuna riga o href nuovi).
- **Nessun modulo CSS guides esistente**: il blocco scoped va nel modulo landing
  (`landing-c.module.css`), in coda come i blocchi legal/features, con classi nuove `guide*` usate
  solo dai due wrapper guides. Le classi condivise `.page*` e la console restano intatte altrove.
- **Componente condiviso touchato**: `components/marketing/marketing-guide-page.tsx` e il componente
  delle guide (usato esclusivamente da `app/guides/**`): viene montato dentro `MarketingShell` con
  wrapper `main.guidesPage` (come indice e legali), classi utility sostituite da classi scoped.
  Props, testi, href, `StackBlitzButton`, related e i tre bottoni CTA invariati.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Wrapper scoped `main.guidesPage`** su indice (`MarketingShell` esistente) e dettaglio
  (`MarketingShell` aggiunto dal componente condiviso): selettore rafforzato
  `main.guidesPage h1.pageTitle` a `--type-h1` 44px/48px, lead a `--type-lead` 18px, eyebrow e meta
  a `--type-label` 12px, colonna articolo 68ch, corpo `--type-body` 16px/26px con paragrafi in
  `--ink-2` e titoli di sezione su scala `--type-h2` ridotta in override scoped perche in articolo
  si ripetono (24px), elenchi con marker in `--brand-text`.
- **Codice**: blocco `pre` scoped mono 12px minimo, hairline 1px, fondo panel, raggio 2px,
  `overflow-x: auto` limitato al blocco (su mobile scrolla solo il blocco, mai la pagina),
  `max-width: 100%` e `min-width: 0` sulla colonna.
- **Navigazione tra guide**: breadcrumb («All guides», «Home») e righe «Related guides» come righe
  hairline con link standalone a `min-height: 44px`, testo `--brand-text` AA (light 6,34:1, dark
  10,33:1 da Fase 3) con underline, focus-visible scoped 2px in `--brand-text`. Card related e CTA
  dettaglio diventano superfici piatte hairline (niente card identiche, niente ombra, raggio 2px);
  i tre bottoni CTA esistenti a target minimo 44px.
- **Tabella indice**: stessi dati `ALL_GUIDES`, impilamento per riga su mobile con etichetta per
  cella (`data-label`, pattern `legalTable`), `thead` nascosto sotto 640px, nessun `min-width`,
  nessuno scroll orizzontale. Desktop resta tabella hairline.
- **Dark reale**: token via `.themeable` (`html.dark`), verificato da screenshot light/dark, non
  assunto dal codice. Su mobile 390 nessun overflow di pagina (codice e tabella gestiti come sopra).

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a fine lavoro):
desktop 1440 e mobile 390, light e dark, su indice `/guides` (tabella), guida corta senza codice
`llm-memory-vs-room-state` e guida lunga con codice `migrate-from-partykit`, salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-guides\` e aperti e letti prima del
report. `typecheck` dashboard con heap 8192 verde, lint mirato sui file toccati a 0 errori, `build`
dashboard verde, grep em dash sulle righe aggiunte pari a 0. Nessun commit (committa il coordinatore).
