# 01 — Audit landing e pagine pubbliche

Subagent: `audit-landing` · Branch: `redesign-web` (da `fa9bf135`) · Modalità: **read-only** (nessun codice modificato; le modifiche preesistenti non committate nel tree non sono state toccate)
Data: 2026-12-10 · Skill applicate: `design-taste-frontend` (principi), `anti-ui-slop`; `frontend-design`/`web-design-guidelines` non disponibili in questo ambiente (principi applicati a mano: font distintivi, niente gradienti viola/blu di default, niente sezioni centrate ripetute né card identiche, copy specifico, stati completi, accessibilità).

## Metodo e limiti ambientali (da leggere prima dei finding)

- Codice letto: `apps/dashboard/app/page.tsx` → `landing/landing-home.tsx` → `landing/landing-c-home.tsx` e tutti i componenti da esso montati (vedi mappa). CSS: `landing/landing-c.module.css` (83 KB) letto a sezioni/token.
- Screenshot reali via Playwright headless contro dev server locale su porta **3115** (poi spento; la 3109 non è mai stata usata): desktop 1440×900 e mobile 390×844, light e dark, home intera a fette da 1 viewport (scroll preliminare per innescare le animazioni scroll-linked), altre pagine fold+full-page. Tutte le PNG sono state **aperte e lette** prima di scrivere.
- Cartella screenshot: `C:\Users\alefare\AppData\Local\Temp\opencode\swarm-audit-2026-12-08\design\redesign-shots-landing\` (99 file: `home-{1440,390}-{light,dark}-NN-y<px>.png`, `{pricing,compare,trust,features,why,subprocessors,dpa}-{1440-light,1440-dark,390-light}-{fold,full}.png`).
- **Artefatti locali da non confondere con difetti di design**: (a) la striscia "Beta: cannot reach the chat API… Dismiss" in cima agli screenshot è `BetaBanner` del layout root che in locale non raggiunge il Worker (`NEXT_PUBLIC_FLUXYCHAT_WORKER_URL` da `.env.local`); (b) il cerchio nero con "N" e l'anello arancione visibili nelle slice sono il cursore custom headless fermo a (0,0)/ultima posizione — ma il meccanismo che li produce è reale e viene segnalato nel finding F-08; (c) due `ERR_CONNECTION_REFUSED` in console a pagina sono tentativi verso Worker/Clerk irraggiungibili in sandbox.
- Dev server: avviato con `--hostname 127.0.0.1` ogni pagina rispondeva 500 (l'handshake Clerk fa proxy verso `localhost:3115` e va in reset); riavviato con bind default su `localhost` → 200. Fatto ambientale, non un finding sulla landing.
- Performance: misurato solo in dev (niente numeri prod inventati). Contrasto calcolato dai token hex reali del CSS.
- Non verificato: tastiera reale end-to-end (Tab order percorso a mano solo da codice), screen reader, comportamento con Worker raggiungibile (demo reale `/demo` fuori perimetro), pagine `/solutions/*`, `/operations`, `/labs`, `/get-started` (perimetro assegna solo home + pricing/compare/trust/features/templates/why/subprocessors/dpa).

## Mappa — cosa è montato DAVVERO sulla home

`app/page.tsx` riesporta `landing/landing-c-home.tsx` (28 KB, unico file con le sezioni inline). Componenti montati, in ordine di pagina:

| # | Sezione (titolo visibile) | File | Note |
|---|---|---|---|
| 0 | Header pill sticky (nav, Account, Start free, toggle tema, menu mobile) | `landing/landing-chrome.tsx` (`LandingHeader`) | Dentro `.root` solo in home |
| — | Cortina intro "FluxyChat" (~800 ms, una volta per reload) | `landing/landing-intro.tsx` | `aria-hidden`, off con reduced-motion |
| — | Barra di progresso scroll, cursore custom, motion observer | `landing/landing-motion.tsx`, `landing/landing-cursor.tsx` | `hideNative` → `cursor:none` |
| 1 | Hero: "Humans and agents in the same room." + CTA | inline in `landing-c-home.tsx:110-134` | — |
| 2 | Console simulata a 4 canali (meter/fader/readout) | `landing/landing-console.tsx` | Dichiara "Simulated preview: illustrative rooms, not live telemetry" |
| 3 | Specs stack (Runtime/History/Client/Licence) | inline `landing-c-home.tsx:138-163` | Pattern `spec` ripetuto ×4 (§ sotto) |
| 4 | Live room simulata in-browser + CTA reale | `landing/landing-live-room.tsx` | Stage cliccabile, log `aria-live` |
| 5 | Atlas moduli (card + righe, dialog preview, walker animato) | `landing/landing-room-atlas.tsx` + `room-plate.tsx` | `id="rooms"`, dati da `@/lib/room-catalog` |
| 6 | Kernel / mechanism: 3 capitoli sticky (Wake/Replay/Invoke) + pannello codice | inline `landing-c-home.tsx:192-254`, motion in `landing-motion.tsx:39-98` | — |
| 7 | Quickstart (2 comandi + link SKILL.md) | inline `landing-c-home.tsx:256-291` | Bottoni copia `landing-copy.tsx` |
| 8 | Use cases: 3 stack-card enormi | inline `landing-c-home.tsx:293-330` | — |
| 9 | Operations HITL + 4 spec | inline `landing-c-home.tsx:332-386` | — |
| 10 | Connect (webhooks/MCP/agent events) + 3 spec | inline `landing-c-home.tsx:388-428` | — |
| 11 | Compare-mini + 4 spec | inline `landing-c-home.tsx:430-465` | — |
| 12 | Pricing home (3 piani) | inline `landing-c-home.tsx:467-533`, dati `@/lib/plan-catalog` | — |
| 13 | Costo Cloudflare (tabella) | `~/components/marketing/cloudflare-cost-table` | Nota a piè tabella = copy del componente |
| 14 | FAQ (15 `<details>`) | inline `landing-c-home.tsx:552-572`, testi `@/lib/marketing-faq` | — |
| 15 | CTA finale | inline `landing-c-home.tsx:574-594`, testi `@/lib/marketing-landing` | — |
| 16 | Footer + mega-parole "One room. / One machine." + badge esterni | `landing/landing-chrome.tsx` (`LandingFooter`), badge in `landing-shared.ts` | — |

**Non montati sulla home** (esistono in `landing/` ma la home C non li importa): `landing-realtime-section.tsx` (72 KB), `landing-stream-section.tsx`, `landing-build-gallery.tsx`, `landing-features-client.tsx`, `landing-hero-client.tsx`, `landing-mega-nav.tsx`, `landing-shell.tsx`, `landing-platform-section.tsx`, `landing-demo-section.tsx`, `landing-lifecycle-section.tsx`, `landing-pin-bar.tsx`, `landing-media-strip.tsx`, `landing-logo-strip.tsx`, `landing-capability-index.tsx`, `landing-platform-index.tsx`, `landing-stats-section.tsx`, `landing-enterprise-section.tsx`, `landing-compare-section.tsx`, `landing-collab-section.tsx`, `landing-final-cta-section.tsx`, `landing-faq-section.tsx`, `landing-whats-new-section.tsx`, `landing-hero-mode-strip.tsx`, `landing-band.tsx`, `vertical-use-case.tsx`. Le uniche occorrenze di parole-slop cercate (`seamless`) stanno in file **non montati** (`landing-stream-section.tsx:61`, `landing-realtime-section.tsx:1044`, in battute di chat simulate) — la copy montata non ne contiene.

### Pagine pubbliche correlate (perimetro)

Tutte montano `MarketingShell` (`app/components/marketing-shell.tsx`: `.root` + footer + motion, **senza** header proprio — l'header arriva da `ConditionalHeader` nel layout root, fuori da `.root`: vedi F-01) tranne subprocessors/dpa che usano classi Tailwind generiche dentro lo stesso shell.

| Pagina | File | Sistema visivo |
|---|---|---|
| `/pricing` | `app/pricing/page.tsx` | C (`pageHero/pageSection/pageCard/pageTable`) |
| `/compare` | `app/compare/page.tsx` | Hero C, corpo **Tailwind generico** (`border-border`, `font-heading`, `rounded-2xl`) |
| `/trust` | `app/trust/page.tsx` | C, colonna stretta (`pageNarrow`) |
| `/features` | `app/features/page.tsx` | C, 54 card in 5 gruppi |
| `/why` | `app/why/page.tsx` + `@/lib/why-copy` | C, prosa in prima persona |
| `/subprocessors` | `app/subprocessors/page.tsx` | Generico (`bg-card shadow-[var(--shadow-2)]`, testo 14px) |
| `/dpa` | `app/dpa/page.tsx` | Generico, lista numerata 14px |
| `/templates`, `/templates/code`, `/marketplace` | `app/templates/page.tsx` ecc. | **Console autenticata** (`ConsoleShell`, richiedono JWT admin) → **escluse dal perimetro** come da consegna; nessuna pagina pubblica "templates" esiste |

## Sistema trasversale (ciò che si ripete ovunque)

- **Font**: Schibsted Grotesk (sans) + Martian Mono (`landing/c-fonts.ts`) — distintivi, niente Inter/Roboto/Arial. ✅ Punto forte.
- **Palette** (`landing-c.module.css:1-13`): ground `#e8e8e4`, panel `#f3f3f0`, ink `#1b1d1b`, muted `#595b57`, accento verde `#1e8c4e`, brand arancio `#ff6a1a`; dark via `html.dark .themeable`. Niente gradienti viola/blu come impianto. ✅ (eccezione plate violet, F-11).
- **Ritmo di sezione identico ×10+**: `label` mono maiuscola 12px → `h2` clamp(2rem–3.5rem) peso 400 → `sectionLead` muted 16px → contenuto hairline. È coerente ma è anche il principale tell "template": hero escluso, **ogni** sezione home e ogni `pageSection` delle pagine pubbliche usa la stessa triade, spesso seguita dalla stessa griglia `specsGrid` (bordo sopra, label, valore mono, testo).
- **Allineamento**: tutto a sinistra, mai centrato. ✅ Niente sezioni centrate ripetute.
- **Motion**: cortina intro, `SplitText` (lettere una a una), `ScrubText` (riempimento arancione allo scroll), `[data-fx]` fade-up sezioni, capitoli sticky con fade incrociato, walker nell'atlas, cursore custom, footer word hover. Tutto spento sotto `prefers-reduced-motion` (JS + 2 blocchi CSS `landing-c.module.css:3805,4379`) e `forced-colors` gestito (`:196`). ✅ per reduced-motion; ❌ per il resto (F-03, F-08, F-09).
- **Copy**: specifica, con numeri veri e limiti dichiarati ("Simulated preview… not live telemetry", "Hosted beta", FAQ "what it is not"). ✅ Niente "unleash/seamless/revolutionize" nel montato. Eccezione: dettagli interni trapelati (F-06).

---

## Finding per superficie

Severità: **Alta** = rompe/oscura azione primaria o contenuto; **Media** = degrada lettura/credibilità su molte superfici; **Bassa** = polish/localizzato.

### F-01 · CTA primaria senza stile su tutte le pagine marketing — **ALTA**
`evidence: pricing-1440-light-fold.png, compare-1440-light-fold.png, trust-1440-light-fold.png, pricing-1440-dark-fold.png`
Il pill nero "Start free" della home (`home-1440-light-00`) diventa **testo nudo** nell'header di pricing/compare/trust/features/why/subprocessors/dpa, in light e dark. Causa da codice: `.root .btnPrimary { background: var(--ink) }` (`landing-c.module.css:509`) richiede un antenato `.root`; in home l'header è dentro il div `.root` di `landing-c-home.tsx`, ma sulle pagine pubbliche `MarketingShell` avvolge solo `<main>` e l'header (da `ConditionalHeader`, layout root) sta fuori → la regola non applica. Stesso per `:focus-visible` dichiarato solo come `.root :focus-visible` (`:90`): header/footer delle pagine marketing non hanno un anello di focus dichiarato nel modulo C (alcuni link footer misurano 24px, vedi F-10). Fix di design-only: duplicare le regole sotto `.chrome` (i token `.chrome` esistono già a `:55-66` proprio per questo). È il difetto più economico da correggere e più visibile: l'azione primaria del sito su 6 pagine sembra un link di navigazione.

### F-02 · Hero: evidenza tagliata a metà piega, metafora oscura — **MEDIA**
`evidence: home-1440-light-00-y0.png, home-390-light-00-y0.png, home-390-light-01-y844.png`
L'hero è tipograficamente forte (display 52–88px, sinistra, lead specifica con prezzo e modello). Ma a 1440×900 la piega cade **in mezzo** alla console simulata: si vedono meter e readout ma i fader sono tagliati e la nota "Simulated preview…" è sotto la piega — il visitatore vede per primo un pannello tecnico ambiguo (metafora da mixer audio: canali, fader, "msg 214 · since 09:14") senza ancora il contesto onesto. Su mobile la console impila i 4 canali occupando >1 schermo prima di qualsiasi prova interattiva. La prova vera (live room cliccabile, sezione #4) arriva dopo ~2.800px desktop / ~3.400px mobile. Proposta (solo design): spostare la live room subito sotto le azioni hero (è già costruita e onesta), o ridurre la console a un canale e chiuderla sopra la piega su entrambe le larghezze.

### F-03 · Capitoli sticky del Kernel: contenuto che sparisce scrollando — **ALTA**
`evidence: home-1440-light-04-y3600.png, -05-y4500.png, -06-y5400.png`
La sezione "Every room is one Durable Object" resta sticky per ~3 viewport con titolo+codice ripetuti; i tre capitoli Wake/Replay/Invoke si incrociano con `opacity = 1 - |delta|` fino a **0** (`landing-motion.tsx:71-75`): nelle slice "Replay" è quasi invisibile e "Invoke" è un fantasma (`-05`). Chi scrolla veloce (o legge mentre scorre) perde contenuto; chi è lento guarda due schermate quasi identiche. Su mobile (motion off <901px) il pannello codice 11px mono esce dal bordo destro e richiede scroll orizzontale interno (`home-390-light-09-y7596.png`: `roomId: "general",` tagliato). Proposta: tre righe statiche leggibili accanto al codice, niente fade a zero; su mobile, codice con `white-space: pre-wrap` o font ≥12px.

### F-04 · `ScrubText`: titoli arancioni a metà scroll, contrasto insufficiente — **ALTA**
`evidence: home-1440-light-07-y6300.png ("Chat in two commands" arancione tagliata), -09-y8100 ("Wire/and" metà lettere arancioni), home-390-light-09 ("Chat in two commands" bicolore)`
Quattro `h2` della home si riempiono di arancio brand allo scroll (`landing-text.tsx:70-106`, `--brand #ff6a1a`). Misurato: `#ff6a1a` su ground `#e8e8e4` = **2,33:1** → sotto anche la soglia 3:1 per testo grande (WCAG AA large). A metà scroll il titolo è letteralmente bicolore a metà parola ("Wir|e", "an|d"): sembra un glitch, non un effetto. `SplitText` (nero, lettere che salgono) non ha questo problema. Proposta: togliere lo scrub arancione o riempire verso ink/brand-text (`#8f3600` = 6,34:1 misurato); in ogni caso mai stati intermedi visibili a riposo.

### F-05 · Griglia `spec` identica ripetuta ×4 + stack-card vuote (ritmo template) — **MEDIA**
`evidence: home-1440-light-01 (specs stack), -09 (Operations), -10 (Connect/Compare), -08 (stack card 02/03)`
Operations, Connect, Compare-mini e le specs sotto console usano la **stessa** griglia 3–4 colonne hairline (label mono → valore mono → testo muted). Da sola è coerente; ripetuta 4 volte in 14.000px diventa il tell dominante "generato": nessun contenuto merita più spazio di un altro. Stesso per le 3 use-case card: ~1,5 viewport di pannelli quasi vuoti (titolo grande, una riga, numero fantasma 02/03 tagliato in basso a destra) per dire una frase ciascuna (`-08`). Proposta: un'unica sezione "nella stanza" compatta che fonde Operations+Connect+Compare-mini con layout diverso (es. timeline reale ripresa dalla live room), e use-case come 3 righe linkate invece di 3 pannelli.

### F-06 · Dettagli di implementazione interna nella copy pubblica — **MEDIA**
`evidence: home-1440-light-11 (nota pricing), -12 (nota tabella Cloudflare)`
- Sotto i piani home: "Self-serve Stripe checkout runs when the Worker has `STRIPE_SECRET_KEY`; if `/health.paymentsEnabled` is false, cards will not charge." (`landing-c-home.tsx:525-532`) — nota da runbook, non da pagina di vendita.
- Nota tabella Cloudflare: "Run `pnpm run check:pricing` to verify your env assumptions…" (componente `cloudflare-cost-table`, montato in home e `/compare`).
- `/subprocessors`: riga Clerk spiega "(only if NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY is set)".
Per un pubblico developer la trasparenza è un valore, ma variabili d'ambiente e comandi pnpm interni abbassano la credibilità e invecchiano male. Proposta: spostare queste frasi in docs/console, lasciare in pagina solo l'effetto per l'utente ("i pagamenti richiedono verifica"/"stima, non fattura").

### F-07 · `/compare`: cambio di sistema a metà pagina + parete di 12.254px + 5 CTA concorrenti — **MEDIA**
`evidence: compare-1440-light-fold.png, compare-1440-light-full.png`
Dopo l'hero C, il corpo usa classi Tailwind generiche (`font-heading text-xl`, `rounded-2xl border-border bg-muted/50`, `text-brand`) invece dei token C: tabelle e card sembrano un altro sito, titoli di sezione crollano da 88px a 20px. La pagina è un muro continuo di ~15 blocchi (tabelle parity ×3 scenari, bill-shock, bundle size, DIY, decision flow) senza navigazione interna. In coda, **cinque** bottoni outline concorrenti (`compare/page.tsx:542-560`: Get started, Open Playground, Why, All guides, Dev.to article) più i due dell'hero. Proposta: ricondurre corpo e tabelle ai token C (`pageTable` esiste già), indice ancorato in testa, una CTA primaria + una secondaria.

### F-08 · Cursore custom che nasconde il cursore nativo — **MEDIA**
`evidence: codice `landing-cursor.tsx:47` + CSS `landing-c.module.css:184-186` (`html.fx-cursor * { cursor: none !important }`), artefatti in tutte le slice`
Dopo il primo movimento mouse, il puntatore nativo sparisce ovunque nella home e nelle pagine marketing (via `LandingMotion` in `MarketingShell`); resta un dot + anello inseguiti a lerp 0,2 (rallentato, percepito come lag). Nessun affordance nativa su link/bottoni se non l'ingrandimento dell'anello. Per un prodotto developer è un ornamento che rischia di leggere come insicurezza: il prodotto vero non lo userà. Proposta: non nascondere il nativo (anello come alone supplementare) o rimuoverlo del tutto.

### F-09 · Cortina intro a ogni reload completo — **MEDIA-BASSA**
`evidence: landing-intro.tsx:7-16` (commento: "a full reload replays the curtain"), fallback 800ms
Logo+wordmark animati coprono l'hero per ~0,8s a ogni caricamento completo (link esterno, refresh, condivisione). `aria-hidden` e reduced-motion gestiti, ma il primo schermo — il più importante — è sistematicamente ritardato per mostrare il marchio che è già nell'header. Proposta: mostrarla solo al primo ingresso per sessione (sessionStorage) o rimuoverla.

### F-10 · Target touch sotto i 44px (misurato nel DOM) — **MEDIA-BASSA**
`evidence: misurazioni Playwright (sezioni "Performance" sotto); CSS `landing-c.module.css:292` (nav 32px), `:311/:527/:570` (toggle/Account/btnSmall 36px, copyBtn 26px)`
Misurati a 1440: link nav 32px, `themeToggle`/`Account`/`btnSmall` 36px, bottoni Copy 26px, link footer 24px, "Dismiss" banner 25px. Sopra la soglia WCAG 2.5.8 AA (24px) ma sotto la guideline 44px (Apple HIG/Google) — su mobile i nav link sono nascosti (menu a 44px ✅) ma Copy resta 26px e i link inline in nota sono ~16–20px di altezza riga. Il menu mobile è corretto (44px, `aria-expanded`, chiude con Esc/click-out ✅).

### F-11 · Atlas: plate astratte, forme decorative dietro il testo, walker — **BASSA**
`evidence: home-1440-light-02-y1800.png (sole a raggi dietro il lead), -03 (altezze card sfasate), home-390-light-04 (blobs occupano la card)`
Le "plate" SVG (`room-plate.tsx`) sono blob geometrici colorati: identità visiva coerente ma **zero evidenza di prodotto** — un visitatore non capisce cosa sia FluxyStream da un triangolo. Le 5 card featured hanno altezze sfasate che spezzano la linea di base; sagome wall (sole/arc/checker) passano dietro i paragrafi. Il walker animato che cammina sulle card è simpatico ma è motion decorativa senza informazione. Due plate usano `.plateViolet #6a4fd0` (`landing-c.module.css:2180`, Voice AI e FluxyEdu): l'unico viola d'impianto, ininfluente ma è il default-AI che il brief chiede di evitare. Dialog preview nativo con restore focus ✅.
Dettaglio: ogni card featured stampa **due** `<p class="atlasSummary">` (summary + surfaces[0], `landing-room-atlas.tsx:260-261`) — due frasi senza gerarchia tra loro.

### F-12 · Live room: stage solo-mouse, hint da desktop — **BASSA**
`evidence: home-390-light-03 (stage + bottoni su mobile)`
Lo stage è un `<div onClick onPointerMove>` (`landing-live-room.tsx:127-151`): da tastiera non si può "droppare" una nota sullo stage; mitigazione esistente = bottone "Drop a note" ✅, log con `aria-live="polite"` ✅, stati typing/disabled presenti ✅. L'hint dice "click anywhere in the room" anche su touch. Le note sono `<span>` non `aria-hidden` nel flusso SR. Da sistemare con un vero bottone sullo stage (`aria-label` "Drop a note here") e `aria-hidden` sulle note decorative.

### F-13 · Pricing: due implementazioni, meta orfana, duplicazioni — **BASSA**
`evidence: pricing-1440-light-fold.png, home-1440-light-11`
La pagina `/pricing` usa `planCard` (con tag "Most teams start here"/"Plan") mentre la home usa `plan` — stessa triade prezzi, due componenti CSS diversi da mantenere. La colonna meta a destra dell'hero ("HOSTED BETA · SDK PIN VERSIONS · SELF-HOST MIT") galleggia scollegata dal testo. Nei piani home il primo bullet di Pro ripete i limiti già mostrati sopra ("5M messages, 100k agent invokes, 1M webhook deliveries per month"); in pagina i bullet Free ripetono i limiti come frase. In hero pagina la clausola "$399/mo on Stream Start" è un claim forte senza link inline alla parity (il link arriva dopo, nella nota).

### F-14 · `/features`: 54 card identiche, link verso console da pagina pubblica — **MEDIA-BASSA**
`evidence: features-1440-light-fold.png`
Griglia unica ripetuta per 5 gruppi (54 item totali, contati nel DOM della pagina). La legenda 7 voci su desktop va a capo in modo irregolare (5+2). Molte card linkano rotte console (`/settings/mcp`, `/agents/platform`, `/settings/identity`…): da codice sono superfici `ConsoleShell`/autenticate — per il visitatore anonimo l'esperienza attesa è un muro auth, non verificato end-to-end in questo audit (fuori perimetro demo/console). La pagina si dichiara onestamente ("Preview — static overview") ma il percorso pubblico → console non è segnalato nei label dei link. Proposta: label con stato (es. "Console — richiede account") o linkare docs/demo pubbliche dove esistono.

### F-15 · `/subprocessors` e `/dpa`: sistema generico diverso, corpi 14px — **BASSA**
`evidence: subprocessors-1440-light-fold.png, dpa-1440-light-fold.png`
Titolo display enorme da `font-heading` globale, corpo 14px `text-muted-foreground`, card bianche con ombra (`bg-card shadow-[var(--shadow-2)]`): terzo sistema visivo rispetto a C e a compare. Su pagine legali la leggibilità conta più del brand: corpo 14px grigio e nessun indice/ancore (DPA: 10 clausole). Il contenuto è buono e onesto; uniformare almeno corpo a 16px ink e rimuovere il nome della variabile d'ambiente (F-06).

### F-16 · Footer: banda tipografica decorativa + badge hotlinked — **BASSA**
`evidence: home-1440-light-15-y12947.png`
"One room. / One machine." in caratteri giganti occupa ~0,8 viewport di puro ornamento prima delle colonne link (che sono ben fatte: Product/Developers/Company + riga legale). I badge Product Hunt/SaaSHub sono immagini esterne hotlinked (`landing-shared.ts`): un third-party script/img in più e un rischio di rottura visiva se il CDN cambia. Le mega-parole sono `aria-hidden` ✅.

### F-17 · Dettagli tipografici e codice — **BASSA**
- Codice hero/mechanism a 11px mono (`.codeBody` 0,6875rem): sotto i pills dell'header. Token commento `#6f716b` su panel = 4,44:1 (sotto 4,5:1 per testo piccolo, misurato). Gli altri token passano (key 5,94:1, tag 11,8:1).
- `label` mono 12px uppercase ovunque: coerente, ma è il grido "sistema C" ripetuto ~15 volte; a un certo punto smette di guidare.
- FAQ: 15 `<details>` nativi tutti chiusi (`home-1440-light-13`): accessibili ✅ ma la sezione è un muro di ~1,5 viewport senza raggruppamento; le risposte più decisive per un buyer (prezzo vs Stream, "cos'è Bridges") sono sepolte a metà lista.

### Cosa è già buono (non toccare)
Font distintivi veri; hero non centrato, niente gradiente; copy specifica con prezzi/limiti e confini dichiarati ("not live telemetry", "What we do not claim" in trust, FAQ oneste); reduced-motion e forced-colors trattati; skip-link; focus ring in root; `aria-live` su log live-room e copy; dialog nativo con restore focus; menu mobile corretto; nessun overflow orizzontale misurato a 1440 e 390 (il codice in `<pre>` scorre dentro se stesso); pagina `/why` in prima persona è la più umana del sito.

## Accessibilità — misure e verifiche puntuali

| Controllo | Esito |
|---|---|
| Contrasto ink-2 `#595b57` su ground `#e8e8e4` | 5,59:1 ✅ (testo piccolo ≥4,5) |
| Contrasto ink-2 su panel `#f3f3f0` | 6,18:1 ✅ |
| Contrasto brand arancio `#ff6a1a` su ground (ScrubText) | **2,33:1 ❌** (F-04) |
| Contrasto accento verde focus `#1e8c4e` su ground | 3,48:1 ✅ per outline (≥3:1 non-testo), al limite |
| Dark: ink-2 `#a3a59f`/ground `#101210` | 7,56:1 ✅ |
| Dark: brand `#ff7a2f`, brand-text `#ffad7d` | 7,24:1 / 10,33:1 ✅ |
| Focus-visible | Presente solo `.root :focus-visible` + `.copyBtn`; **assente per `.chrome`** (header/footer pagine marketing, F-01) ⚠️ |
| Skip link | Presente in home (`#main`, `tabIndex={-1}`) ✅; assente in `MarketingShell` per le pagine pubbliche ⚠️ |
| Target touch | Nav 32px, toggle/account/small 36px, copy 26px, footer 24px (misurati) — AA 24px ✅, guideline 44px ❌ (F-10) |
| Stage live-room da tastiera | Non operabile, mitigato da bottoni (F-12) ⚠️ |
| Reduced motion | JS + CSS: cortina, scrub (testo resta ink), split, rise disattivati ✅ |
| Cursore | Nativo nascosto via CSS dopo primo move (F-08) ⚠️ |

## Performance (solo misurato, dev server locale)

| Pagina | Altezza (px @1440) | Elementi DOM | Richieste | Transfer (somma content-length, dev) |
|---|---|---|---|---|
| `/` | 13.847 | 1.319 | 51 | ~344 KB |
| `/pricing` | 5.124 | 445 | 50 | ~344 KB |
| `/compare` | 12.254 | 844 | 50 | ~344 KB |
| `/features` | 8.799 | 609 | 50 | ~344 KB |

Su mobile la home è 19.178px (~23 viewport da 844px). Nessun overflow orizzontale rilevato a 1440/390. Le uniche `<img>` della home sono i due badge footer esterni. Non sono stati misurati LCP/CLS in produzione: l'altezza stessa (sezioni che si animano allo scroll) è il rischio osservato, non un numero.

## Le 3 modifiche a più alto impatto (design-only, nessun cambio a logica/routing/copy-fatti)

1. **Chiudere il buco `.chrome`** (F-01): aggiungere a `landing-c.module.css` le regole `.chrome .btnPrimary`, `.chrome :focus-visible` (e skip-link in `MarketingShell`). Una manciata di righe CSS rimette la CTA primaria correttamente visibile e focalizzabile su pricing/compare/trust/features/why/subprocessors/dpa. Costo minimo, effetto su 6 pagine.
2. **Spegnere lo scrub arancione e il fade dei capitoli** (F-03+F-04): titoli che restano ink (o brand-text `#8f3600`, 6,34:1) in ogni stato di scroll; i 3 step del Kernel come righe statiche sempre leggibili. Elimina due stati "rotti" visibili a metà scroll e un fallimento di contrasto misurato.
3. **Evidenza sopra la piega + dieta delle ripetizioni** (F-02+F-05+F-06): portare la live room interattiva subito dopo l'hero (o chiudere la console sopra la piega in entrambe le larghezze), fondere le 3 griglie `spec` di Operations/Connect/Compare-mini in un'unica sezione con layout proprio, e spostare fuori dalla copy pubblica le note di runbook (`STRIPE_SECRET_KEY`, `pnpm run check:pricing`, nomi di variabili d'ambiente). Risultato: la home scende di diverse migliaia di px, la prima prova del prodotto è reale e cliccabile, e il ritmo smette di dire "template" quattro volte di fila.

## Indice screenshot

Base: `C:\Users\alefare\AppData\Local\Temp\opencode\swarm-audit-2026-12-08\design\redesign-shots-landing\`

- Home desktop light intera (16 slice): `home-1440-light-00-y0.png` → `home-1440-light-15-y12947.png`
- Home desktop dark intera (16): `home-1440-dark-00-y0.png` → `home-1440-dark-15-y12947.png`
- Home mobile light intera (23): `home-390-light-00-y0.png` → `home-390-light-22-y18334.png`
- Home mobile dark intera (23): `home-390-dark-00-y0.png` → `home-390-dark-22-y18334.png`
- Pagine pubbliche (fold+full light desktop, fold+full light mobile, fold+full dark desktop):
  `pricing-1440-light-fold.png`, `pricing-1440-light-full.png` (+ `-dark-`, `-390-light-`), idem per
  `compare-*`, `trust-*`, `features-*`, `why-*`, `subprocessors-*`, `dpa-*` (42 file).

Slice chiave citate nei finding: hero `home-1440-light-00-y0.png`; specs `home-1440-light-01-y900.png`; atlas `home-1440-light-02-y1800.png`; kernel `-04/-05/-06`; scrub use-cases `-07-y6300.png`; stack card `-08-y7200.png`; scrub connect `-09-y8100.png`; pricing `-11-y9900.png`; costo Cloudflare `-12-y10800.png`; FAQ `-13-y11700.png`; footer `-15-y12947.png`; mobile codice `home-390-light-09-y7596.png`; mobile live room `home-390-light-03-y2532.png`.
