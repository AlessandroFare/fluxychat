# 04a : Compare pubblica: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (pagina compare) · Direzione 1 «Alluminio e hairline» (`02-direzioni.md` §Direzione 1),
token Fase 3 (`03-tokens.md`), finding F-07 e tabella di parità (`01-audit-landing.md`).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti di default,
niente badge inventati, copy specifica, stati completi, niente em dash nel copy nuovo o toccato).
Modalità landing: VARIANCE 7–8 / MOTION 4–6 / DENSITY 2–4. Nessun font/lib nuovo, nessuna logica,
routing, data fetching, auth, API o metadata SEO toccati; nomi pubblici dei componenti invariati.
Valori di confronto, prezzi e claim restano quelli già in pagina e nelle lib esistenti: nessun
competitor claim nuovo, nessuna metrica nuova.

## Obiettivo di pagina e azioni primarie

La pagina deve far confrontare in una scansione costi e capacità, poi far scegliere una sola
strada: **demo** («Open the playground», `/demo`, già in hero) oppure **account gratuito**
(«Get started», href esistente `HOSTED_PATHS.getStarted`, già presente in coda).
**Una sola azione primaria per sezione:** hero con primaria demo e secondaria testuale docs;
sezioni di confronto senza CTA pulsante (si leggono, con link inline dove già presenti);
chiusura con una primaria sola (account gratuito) e le altre azioni già presenti degradate a
link testuali secondari, senza inventarne di nuove e senza rimuoverne gli href esistenti.
Niente più cinque bottoni concorrenti in coda (finding F-07).

## Gerarchia e contenuti reali per blocco (con provenienza)

1. **Hero (`app/compare/page.tsx:94-119`):** eyebrow «Compare / build vs buy», H1 «Compare
   FluxyChat.», lede con i fatti già scritti (stanza su Durable Object, guest widget in minuti,
   Member JWT, MIT sul proprio account Cloudflare, link docs e guida Pusher alternative già
   presenti). Meta laterale esistente: Room not transport, MIT self-host, Hosted beta.
2. **Costi di parità (`page.tsx:121-173`, dati `lib/compare-parity-costs.ts`):** H2 con ancora
   `parity-costs`, scenario letto da `PARITY_SCENARIO` (messaggi persistiti per MAU, fan-out
   Pusher, minuti Liveblocks, cursori gratuiti), tre tabelle `PARITY_SCENARIOS` valorizzate da
   `parityCostsForMau` (vendor, stima USD/mese, base). Nota con link per vendor
   (`/compare/pusher`, `/compare/stream`, `/compare/ably`, `/compare/liveblocks`,
   `/compare/partykit`, `/compare/centrifugo`) e link al pilot hosted, già presenti.
3. **Risposte puntuali (`page.tsx:175-263`, testi `lib/compare-providers.ts`):** risposta
   Pusher alternative, bill shock Pusher, posizionamento self-host, chat di prodotto vs support
   desk (con link alla guida `MARKETING_GUIDE_PATHS.inAppChatVsSupportDesk`), walkthrough Dev.to
   (`DEVTO_SOCKET_FLEET_ARTICLE` in `lib/marketing-links.ts`), «una piattaforma sola»,
   «chat layer, non full BaaS» (link `/why#not`), build vs buy (`BUILD_VS_BUY`).
4. **Chat API gestite (`page.tsx:265-296`):** tabella `COMPARE_ROWS` con header
   `COMPARE_HOSTED_CHAT_HEADER` (colonne Stream, Ably, Pusher, FluxyChat), nota labs
   `COMPARE_LABS_NOTE`, link già presenti a `/compare/sendbird` e `/compare/cometchat`
   (`HOSTED_PATHS` in `lib/hosted-product.ts`).
5. **Bundle SDK e readiness (`page.tsx:298-341`):** tabella `SDK_BUNDLE_BENCHMARKS` (gzip,
   budget, nota, link alla checklist di parità docs già presente) e nota platform readiness con
   link alla overview docs già presente.
6. **Guide e DIY (`page.tsx:343-424`):** sezioni Vercel (`ABLY_ON_VERCEL`, `PUSHER_ON_VERCEL`,
   link guide già presenti), tabella `DIY_DO_COMPARISON` contro i repo Durable Objects con link
   alla guida reconnect/hibernation, box PartyKit vs FluxyChat già scritto.
7. **Costi Cloudflare e approcci alternativi (`page.tsx:426-479`):** intro già scritta e
   componente montato `CloudflareCostTable variant="light"`
   (`components/marketing/cloudflare-cost-table.tsx:47`), valori invariati; tabella
   `ALTERNATIVE_APPROACHES` (approccio, best for, tradeoff, angolo FluxyChat).
8. **FAQ, Room OS, decision flow (`page.tsx:481-540`):** `BUYING_FAQ` in lista definizioni (già
   esistente, non `<details>`), link `/why#cost` già presente; `HACKATHON_ROOM_OS_LINKS` con
   link Docs e Console già presenti; `DECISION_FLOW` in lista numerata. Contenuti invariati.
9. **Chiusura (`page.tsx:542-560`):** le cinque azioni esistenti (Get started, Open
   Playground, Why FluxyChat, All guides, articolo Dev.to) con gli stessi href: la prima resta
   primaria, le altre diventano link testuali secondari.

Montati davvero dalla pagina, oltre alla pagina stessa: `MarketingShell`
(`app/components/marketing-shell.tsx`, fuori perimetro di modifica), `CloudflareCostTable`
(components/marketing, valori e struttura invariati; eventuali ritocchi solo via override
scoped della pagina), `Button` shadcn in chiusura. Le sotto-rotte `/compare/*` (ably, centrifugo,
cometchat, liveblocks, partykit, pusher, sendbird, stream) non sono montate da questa pagina e
restano fuori da questo contract: sono superfici separate, non si toccano in questa fase.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Unico sistema visivo, scoped solo compare:** oggi l'hero usa le classi C (`pageHero`,
  `pageTitle`, `pageLede`) e il corpo usa Tailwind generico (`font-heading text-xl`,
  `rounded-2xl`, `border-primary/20`, `text-brand`). Come per pricing si aggiunge un wrapper
  `.comparePage` nel modulo CSS (solo `app/compare/page.tsx` lo monta) e si mappano titolo, H2,
  lead, label e tabelle sui token Fase 3 (`--type-h1/h2/lead/label`); le classi condivise
  `.page*` restano intatte altrove. I link perdono la classe Tailwind `text-brand` (in
  `globals.css` `--brand` è il verde console, ruolo ambiguo qui): resta il trattamento link
  token della pagina.
- **Tabella confronto leggibile:** header a 12px da token label, cifre tabulari nelle colonne
  prezzo e limiti, testo a sinistra e valori numerici a destra dove ha senso, separazione a
  hairline invece di card con bordo pieno, hover di riga dichiarato. Su mobile niente scroll
  orizzontale interno: tabelle con `min-width` azzerata e righe impilate con label da
  `data-label` dove la tabella lo consente (pattern già usato dalla tabella costi Cloudflare),
  mai testo sotto 12px.
- **Una sola CTA primaria finale:** in coda resta primaria solo «Get started»; Open Playground,
  Why FluxyChat, All guides e articolo Dev.to diventano link testuali secondari con gli href
  esistenti. In hero la primaria resta la demo e la secondaria diventa testuale.
- **Stati completi:** hover e focus-visible su link e controlli (focus già globale sotto
  `.root` in `--brand-text`); target da almeno 44px su `pointer: coarse` per i controlli
  standalone (link delle card Room OS), con eccezione per i link inline nel testo corrente.
  FAQ, decision flow e box informativi perdono la forma a card identiche ripetute e diventano
  righe separate da hairline, senza cambiare testi né ordine.
- **Dark:** verifica da screenshot che la pagina resti leggibile in `.themeable`/dark come la
  home e pricing, in particolare tabelle e colonna FluxyChat (oggi evidenziata con classi
  primary generiche: si usa solo `--brand-text` AA).

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a fine lavoro):
desktop 1440 e mobile 390, light e dark, fold e pagina intera, salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-compare\` e letti prima del report.
`typecheck` dashboard verde, lint mirato sui file toccati a 0 errori, `build` verde, grep em dash
sulle righe aggiunte pari a 0. Nessun commit (committa il coordinatore).
