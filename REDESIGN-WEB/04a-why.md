# 04a : Why pubblica: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (pagina why) · Direzione 1 «Alluminio e hairline» (`02-direzioni.md` §Direzione 1),
token Fase 3 (`03-tokens.md`), audit landing (`01-audit-landing.md`: la pagina più umana del sito, voce in
prima persona da preservare) e pattern di `04a-home.md`, `04a-pricing.md`, `04a-compare.md`,
`04a-trust.md`, `04a-features.md`.
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti di default,
niente sezioni centrate ripetute né card identiche, copy specifico senza «seamless/unleash/revolutionize»,
stati completi, accessibilità, niente em dash nel copy nuovo o toccato).
Modalità landing: VARIANCE 7–8 / MOTION 4–6 / DENSITY 2–4. Nessun font/lib nuovo, nessuna logica,
routing, data fetching, auth, API o metadata SEO toccati; nomi pubblici dei componenti invariati.
LA VOCE NON SI RISCRIVE: testi, fatti e numeri restano quelli di `lib/why-copy.ts`; si tocca solo la
presentazione (tipografia, spaziature, gerarchia visiva, stati). Nessun contenuto inventato.

## Obiettivo di pagina e azione primaria

Un visitatore capisce in una scansione perché FluxyChat esiste (il problema WebSocket fuori dal deploy
Cloudflare abituale, detto in prima persona dal fondatore) e sceglie una strada già presente in pagina:
**aprire l'account gratuito** («Start free», `HOSTED_COPY.startFree`, href esistente
`HOSTED_PATHS.getStarted`) oppure **leggere la documentazione** (link quickstart docs già presente in
chiusura). **Una sola azione primaria per blocco, coerente con quelle già presenti:** hero con primaria
account gratuito e secondaria testuale già presente («Compare alternatives»); chiusura con la stessa
primaria e la lettura docs come secondaria; le azioni esterne già presenti in chiusura (guida Dev.to,
repo GitHub) degradano a link testuali secondari con gli stessi href, come già fatto in trust e compare.
Nessun href `/demo` esiste in questa pagina né in `WHY_CTA`: non se ne inventa uno (residuo segnalato al
coordinatore).

## Gerarchia e contenuti reali per blocco (con provenienza)

Montati davvero dalla pagina: la pagina stessa (`app/why/page.tsx`) e `MarketingShell`
(`app/components/marketing-shell.tsx`, fuori perimetro di modifica). Nessun altro componente montato.

1. **Hero (`page.tsx:15-40`, testo `WHY_THESIS` in `lib/why-copy.ts:5-6`):** eyebrow «Why FluxyChat»,
   H1 «Why I built FluxyChat.», lede con la tesi già scritta (REST veloce su Vercel o Netlify, WebSocket
   che mandano altrove, chat, agenti e moduli sulla stessa edge Cloudflare). Azioni esistenti già
   elencate sopra. Meta esistente: build solo, beta aperta, self-host MIT.
2. **Le dieci sezioni (`page.tsx:42-61`, dati `WHY_SECTIONS`):** exists («Why FluxyChat exists», storia
   del fondatore in prima persona), stack (Workers + Durable Objects + D1), operator (console hosted
   beta, sole bullet), hosted (cloud vs self-host), vercel (fronte Vercel o Netlify, chat Cloudflare),
   product-chat (chat in-app vs support desk, con bullet), not (cosa non siamo, sole bullet), compare
   (come pensare alle alternative), cost (filosofia di costo e guardrail, con bullet), architecture
   (architettura in un passaggio, un solo paragrafo). Ordine, titoli e testi invariati: nessuna sezione
   o pull-quote viene aggiunta; in pagina non esiste firma né pull-quote, quindi non se ne crea una.
3. **FAQ (`page.tsx:63-78`, dati `WHY_FAQ`):** nove `<details>` nativi esistenti (prontezza per
   produzione, perché open source con hosted a pagamento, senza Cloudflare, da dove partire, differenza
   da PartyKit, bolletta a sorpresa, Vercel senza Pusher o Ably, lentezza dei Durable Objects, costo
   degli idle WebSocket). Testi invariati.
4. **Chiusura (`page.tsx:80-110`, dati `WHY_CTA`):** «Try the open beta» con corpo esistente (wizard
   quickstart, SDK su npm, repo MIT, «Tell me what breaks.»). Azioni esistenti: primaria account
   gratuito, docs quickstart, guida Dev.to, GitHub.

Nota di confine: nel corpo delle sezioni le rotte (`/compare`, `/guides/...`) sono citate come testo
corrente, non come elementi link: restano testo, nessun link nuovo viene inventato dentro la prosa.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Wrapper scoped per pagina:** `.whyPage` nel modulo CSS, montato da `app/why/page.tsx` insieme a
  `pageWide` invariato (la griglia testa a 3fr e corpo a 9fr resta: con l'H2 da token la testa impilata
  non va più a capo parola per parola come nel clamp attuale). Le classi condivise `.page*` restano intatte
  altrove; ogni override sta sotto `.whyPage`. Per l'H1 vale il pattern già corretto delle pagine
  precedenti, `main.whyPage h1.pageTitle` (0,2,2), perché la regola legacy
  `.page :global(h1:not(.cl-headerTitle))` vince sui selettori scoped semplici.
- **Tipografia da token Fase 3:** eyebrow, H1, lede, H2 e meta mappati su `--type-label`,
  `--type-h1`, `--type-lead`, `--type-h2` (44px, 36px, 18px, 12px); corpo a `--type-body` con
  interlinea 1.625; codice inline con minimo 12px (oggi 11px nella legacy). Hero a colonna singola
  con meta come riga hairline sotto la copia (pattern pricing/trust), lede limitata alla colonna di
  lettura.
- **Ritmo editoriale sistemato, voce intatta:** colonna di lettura coerente per hero e corpo (massimo
  68ch), spaziatura di sezione derivata dal token `--section-y` dimezzato via `calc`, perché il valore
  pieno (96px a 128px) è pensato per le sezioni marketing e qui ci sono dieci sezioni di prosa.
- **Apertura in evidenza senza contenuti nuovi:** il primo paragrafo della sezione `exists` (testo
  esistente) è reso in inchiostro primario a taglio lead via solo CSS; nessun testo aggiunto, spostato
  o riscritto.
- **Bullet come righe hairline:** gli elenchi delle sezioni diventano righe separate da hairline
  (pattern trust), marker e testi invariati; il corpo resta prosa in inchiostro secondario AA.
- **Link e stati completi:** link inline nel testo con trattamento `--brand-text` AA già presente nella
  legacy e ribadito scoped (eccezione documentata per i target: sono running text, non controlli
  standalone); focus-visible in `--brand-text` dichiarato scoped; hover sulle summary FAQ; summary FAQ
  con target minimo 44px; in chiusura Dev.to e GitHub diventano link testuali standalone a ≥44px
  (pattern `trustFinalLinks`), primaria e docs restano bottoni esistenti.
- **Mobile e dark:** la sezione impila già a colonna singola a ≤900px per la regola legacy condivisa
  (verificata da screenshot prima): nessun override mobile nuovo, nessun overflow né scroll
  orizzontale, testi mai sotto 12px; dark verificato da screenshot reale, solo token esistenti.

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a fine lavoro e
porta verificata libera): desktop 1440 e mobile 390, light e dark, fold e pagina intera, salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-why\` e aperti e letti prima del report.
`typecheck` dashboard verde (heap 8192), lint mirato sui file toccati a 0 errori, `build` dashboard
verde, grep em dash sulle righe aggiunte pari a 0. Nessun commit (committa il coordinatore).
