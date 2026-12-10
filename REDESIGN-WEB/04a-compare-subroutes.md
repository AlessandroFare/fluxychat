# 04a : Sotto-pagine di /compare: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (sotto-pagine compare) - Direzione 1 «Alluminio e hairline»
(`02-direzioni.md` sezione Direzione 1), token Fase 3 (`03-tokens.md`), finding F-07
(`01-audit-landing.md`), contract della pagina madre (`04a-compare.md`: wrapper
`.comparePage` e pattern esistenti riusati, non ridefiniti), pattern per sezioni con
layout condiviso (`04a-guides.md`: intervento una sola volta nel componente condiviso,
wrapper scoped nel modulo landing).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente
gradienti viola o blu di default, niente card identiche ripetute, copy specifico,
stati completi, accessibilita, niente em dash nel copy nuovo o toccato).
Modalita landing: VARIANCE 7-8 / MOTION 4-6 / DENSITY 2-4. Nessuna logica, routing,
data fetching, auth, API o metadata SEO toccati; nomi pubblici dei componenti e delle
props invariati. Dati di confronto (prezzi, feature, vendor, date di verifica) intatti:
solo presentazione. Nessun claim nuovo, nessuna metrica nuova.
La pagina madre `app/compare/page.tsx` (gia rifatta e committata) e fuori perimetro:
letta solo come riferimento di pattern, non modificata.

## Obiettivo comune e azione primaria

Il visitatore arriva da un link della pagina madre (nota per-vendor, tabella chat
gestite) o da ricerca esterna, confronta una alternativa specifica (prezzi pubblici
del vendor, cosa si compra davvero, quando restare sul vendor, schizzo di migrazione)
e deve arrivare a una sola strada successiva, coerente con la pagina madre:

- primaria gia presente sulla madre in chiusura: «Get started»
  (`HOSTED_PATHS.getStarted`), un solo pulsante;
- secondaria testuale gia presente sulla madre in hero: demo
  («Open the playground», `/demo`), link testuale accanto alla primaria.

Oggi le sotto-pagine non hanno nessuna chiusura verso demo o account: finiscono con
liste e (solo per le 6 pagine vendor) la frase con link alla tabella di parita sulla
madre, che resta al suo posto con lo stesso href. La chiusura aggiunta riusa etichette
e href gia presenti sulla madre e nelle guide: nessuna azione nuova, nessun href nuovo.

## Inventario reale delle sotto-rotte (verificato nel codice, 8 route)

Nessun indice di sezione proprio: `app/compare/page.tsx` e l'indice, gia rifatto.
Le 8 rotte figlie sotto `apps/dashboard/app/compare/` sono:

| Rotta | Montaggio reale | Contenuto vero |
|---|---|---|
| `/compare/pusher` | guscio dati (44 righe) su `VendorComparePage` | intro, prezzi `PUSHER_PRICES` (5 righe), note, buying (3), stayWith (3), migration (4) |
| `/compare/stream` | guscio dati (44 righe) su `VendorComparePage` | intro, prezzi `STREAM_CHAT_PRICES`, note, buying (3), stayWith (3), migration (4) |
| `/compare/ably` | guscio dati (43 righe) su `VendorComparePage` | intro, prezzi `ABLY_PRICES`, note, buying (3), stayWith (3), migration (3) |
| `/compare/liveblocks` | guscio dati (43 righe) su `VendorComparePage` | intro, prezzi `LIVEBLOCKS_PRICES`, note, buying (3), stayWith (3), migration (3) |
| `/compare/partykit` | guscio dati (57 righe) su `VendorComparePage` | intro, stato shutdown `PARTYKIT_STATUS` come priceRows (3), fatti come note, buying (3), stayWith (3), migration (4) |
| `/compare/centrifugo` | guscio dati (58 righe) su `VendorComparePage` | intro, priceRows inline OSS/PRO/FluxyChat (3), note (2), buying (3), stayWith (3), migration (3) |
| `/compare/sendbird` | pagina singola autonoma (63 righe), niente componente condiviso | breadcrumb, intro, fonte, prezzi `SENDBIRD_CHAT_PRICES.rows` in lista (4), `mauNote`, `agentNote`, «What you are actually buying» (3 voci). La piu corta, nessun `<table>`, nessuna chiusura |
| `/compare/cometchat` | pagina singola autonoma (81 righe), niente componente condiviso | breadcrumb, intro, fonte, **tabella vera** Chat yearly (MAU, Basic, Advanced, Enterprise; 3 righe da `COMETCHAT_PRICES.chatYearlyRows`), nota chat, prezzi AI Agent in lista (3), `extraCredits`, paragrafo «Where FluxyChat is a different product» |

Punti strutturali verificati:

- **Componente condiviso per 6/8 route**: `VendorComparePage`
  (`components/marketing/vendor-compare-page.tsx`, usato solo da queste 6 pagine:
  verificato con grep) rende breadcrumb singolo «Compare», H1, intro, fonte, prezzi
  come `<ul>` (non tabella), note, e tre sezioni in liste. Le 6 pagine guscio non
  richiedono fix individuali: un solo intervento nel componente copre 6 route.
- **Nessuna tabella nelle 6 vendor**: `priceRows` e coppie piano + frase in prosa
  (prezzi dentro la frase, es. «$49/month per 1,000 MAU...»). Convertirle in colonne
  numeriche sarebbe forzatura dei dati; la lezione della madre (commento CSS sulle
  tabelle numeriche) dice che il tabulari sulle celle in prosa spezza virgole e punti.
  Restano righe in prosa separate da hairline; il tabulari a destra si applica solo
  alla tabella numerica vera (CometChat, colonne prezzo).
- **Le 2 pagine singole** montano lo stesso `MarketingShell` con markup Tailwind
  generico identico nella struttura al componente condiviso, ma non lo riusano:
  serve lo stesso trattamento presentazionale applicato una volta per pagina
  (wrapper, classi scoped, chiusura), senza fonderle nel componente condiviso
  (cambiare il montaggio sarebbe struttura oltre la presentazione; i loro contenuti
  hanno campi diversi: tabella MAU e note specifiche CometChat, `mauNote`/`agentNote`
  Sendbird).
- **Difetti comuni oggi** (tutte e 8): H1 e H2 dominati dalla legacy
  `.page :global(h1/h2)` (clamp fino a 6,4rem / 3,1rem) perche le utility Tailwind
  `text-3xl`/`text-xl` perdono contro il selettore globale; corpo a 14px
  (`text-sm text-muted-foreground`); link e breadcrumb in `text-brand` (in
  `globals.css` e il verde console, non il ruolo arancio testuale Fase 3: 3,48:1 su
  ground light, sotto AA per testo piccolo); breadcrumb a target inline sotto 44px;
  CometChat con `min-w-[480px]` in contenitore `overflow-x-auto rounded-2xl`
  (scroll orizzontale interno su mobile, raggio fuori scala); nessuna azione
  primaria di chiusura; dark affidato alle utility console invece che ai token
  landing, da verificare da screenshot e non da assumere.
- **Breadcrumb pubblico**: singolo link «Compare» a `/compare` in tutte e 8 le
  route, pubblico e coerente con l'indice madre. Nessun rimando guest a sign-in
  a sorpresa (verificato nel codice: nessun href a sign-in nelle sotto-pagine).
  Va solo portato a target 44px con hover e focus completi, senza aggiungere
  percorsi nuovi.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Wrapper riusato, non ridefinito**: le 3 superfici toccate (`VendorComparePage`,
  `/compare/sendbird`, `/compare/cometchat`) montano il wrapper madre
  `comparePage` gia definito nel modulo landing (solo la madre lo montava), piu la
  classe aggiuntiva `compareSubPage` per gli elementi propri delle sotto-pagine.
  Il selettore H1 rafforzato `main.comparePage h1.pageTitle` della madre vince gia
  contro la legacy `.page :global(h1:not(...))`: le sotto-pagine adottano
  `pageTitle` e lede `pageLede` della madre invece di ridefinire la scala. Le classi
  condivise `.page*` restano intatte altrove; la madre non viene modificata.
- **Tipografia dai token Fase 3**: H1 a `--type-h1` 44px/48px via `pageTitle`,
  intro a `--type-lead` 18px via `pageLede`, H2 alla scala `--type-h2` gia impostata
  dalla madre per `.comparePage`, corpo e liste a `--type-body` 16px/26px con
  paragrafi in `--ink-2` e marker in `--brand-text` (pattern `guideList` delle guide,
  nuova classe scoped `compareSub*`), fonte e note a corpo 16px nella stessa misura.
  Codice inline invariato (regola `.page :global(code)` esistente, mai sotto 11px e
  a 16px di corpo sopra 12px).
- **Prezzi e tabelle**: le righe prezzo vendor e Sendbird restano liste di righe
  hairline (piano in `--ink`, frase in `--ink-2`), senza conversione in tabella e
  senza tabulari in prosa. La tabella CometChat diventa tabella del sistema madre:
  contenitore `compareTableWrap` (hairline sopra, niente card `rounded-2xl`),
  `min-width` azzerata, numeri tabulari e allineamento a destra per le colonne
  prezzo (Basic, Advanced, Enterprise), testo a sinistra per MAU. Su mobile (sotto
  640px) la tabella madre gia esistente impila ogni riga con label per cella da
  `data-label`: si aggiungono i `data-label` alle celle CometChat (attributo di
  presentazione, nessun dato nuovo), prima cella come titolo di riga, allineamenti
  azzerati a sinistra. Nessuno scroll orizzontale di pagina, mai testo sotto 12px.
- **Breadcrumb e link**: breadcrumb singolo esistente reso nav pubblica con link
  standalone a `min-height: 44px`, testo `--brand-text` AA (light 6,34:1, dark
  10,33:1 da Fase 3) con underline, hover a `--ink`, focus-visible 2px in
  `--brand-text`. Sparisce `text-brand` dalle superfici toccate; i link inline in
  paragrafo e lista seguono la regola madre `.comparePage` gia presente.
- **Chiusura con una sola primaria**: in coda a tutte e 8 le route, blocco hairline
  con primaria «Get started» (Button esistente, `HOSTED_PATHS.getStarted`, come la
  chiusura della madre) e secondaria testuale «Open the playground» (`/demo`, href
  gia presente in hero sulla madre) a target 44px. Per le 6 vendor resta prima del
  blocco la frase esistente con link alla tabella di parita su `/compare`, invariata.
  Nessuna inversione di priorita tra le due azioni: demo e account sono le due
  strade gia dichiarate dalla madre, account e il pulsante, demo il testo.
- **Dark reale**: token landing via `.themeable` (`html.dark`), verificato da
  screenshot light/dark a 1440 e 390, non assunto dal codice. Su mobile 390 nessun
  overflow di pagina (tabella impilata, breadcrumb e chiusura a target interi).

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a
fine lavoro e porta verificata libera): desktop 1440 e mobile 390, light e dark,
su tre sotto-pagine campione rappresentative: `/compare/cometchat` (unica con
tabella vera), `/compare/sendbird` (la piu corta, pagina singola senza tabella) e
`/compare/pusher` (campione delle 6 pagine sul componente condiviso), salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-compare-sub\` e aperti
e letti prima del report. `typecheck` dashboard con heap 8192 verde, lint mirato sui
file toccati a 0 errori, `build` dashboard verde, grep em dash sulle righe aggiunte
pari a 0. Nessun commit (committa il coordinatore).
