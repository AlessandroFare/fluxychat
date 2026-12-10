# 02 — Direzioni visive (Fase 2, redesign-web)

Subagent: `art-direction` · Branch: `redesign-web` · Data: 2026-12-10
Skill applicate: `design-taste-frontend`, `anti-ui-slop` (caricate). `frontend-design` /
`web-design-guidelines` non disponibili: applicati i loro principi — niente
Inter/Roboto/Arial, niente gradienti viola/blu di default, niente sezioni centrate ripetute
né card identiche, copy specifico senza «unleash/seamless/revolutionize», stati completi,
accessibilità.
Fonti (fatti, non reinventati): `01-audit-landing.md`, `01-audit-dashboard.md`,
`01-audit-struttura.md`.

**Perimetro di questa fase.** Solo direzione scritta. Nessun codice, nessun componente,
routing, auth, API, SEO o dato viene toccato o proposto come modifica: le proposte sotto
sono vincoli per le Fasi 3–4. Nessun contenuto inventato: gli esempi di tono usano solo
fatti già in pagina (prezzo «per persisted message, not per seat», hosted da $20/mo,
self-host MIT sul proprio account Cloudflare, HITL, stanze). I contrasti citati sono
calcolati con la formula WCAG 2.x dai valori hex dichiarati in questo documento (exec
verificata in sede di scrittura); dove un token esistente non è stato misurato qui, è
dichiarato «da misurare in Fase 3».

---

## 0. Base verificata e regole comuni alle tre direzioni

### 0.1 Sistema attuale (punto di partenza)

| Elemento | Valore attuale | Fonte |
|---|---|---|
| Sans / mono | Schibsted Grotesk `--fx-sans` + Martian Mono `--fx-mono`, `next/font/google`, `latin`, `display: "swap"`, caricati una volta in `app/layout.tsx` per landing e console | audit struttura §2.3 |
| Ground / panel / ink (light) | `#e8e8e4` / `#f3f3f0` / `#1b1d1b` | Direction C |
| Muted (light) | `#595b57` — 5,59:1 su ground, 6,18:1 su panel ✅ AA testo piccolo | audit landing, tabella a11y |
| Arancio brand | `#ff6a1a` — come **testo** su ground = **2,33:1 ❌** (sotto anche la soglia 3:1 del testo grande) | audit landing F-04 |
| Arancio testo (light) | `--brand-text #8f3600` = 6,34:1 su ground ✅ | audit landing F-04 |
| Verde segnale | `#1e8c4e` = 3,48:1 su ground (solo non-testo/icona decorativa); hover `#166b3c` | audit landing |
| Dark | ground `#101210`, ink-2 `#a3a59f` (7,56:1 ✅), brand `#ff7a2f`, brand-text `#ffad7d` (10,33:1 ✅), accent `#4fd486` | audit landing |
| Console | token shadcn + `--am-*` / `--fluxy-*` in `globals.css`, doppio blocco `:root`, rescue dark `.fc-console`, **Button ×3**, raggi incoerenti (`0.125rem` dichiarato vs `rounded-2xl`/`xl`/`lg` sparsi) | audit dashboard, audit struttura §2.1/§4 |

Problemi che **ogni** direzione deve risolvere come sistema (non come ritocco pagina):

1. **CTA primaria nuda fuori da `.root` su 6 pagine pubbliche** (audit landing F-01):
   il sistema deve definire token e stato della CTA in modo identico sotto `.root` e
   sotto `.chrome` — nessuna regola visiva può dipendere da un antenato che l'header
   pubblico non ha.
2. **Arancio come testo a 2,33:1** (F-04): `#ff6a1a` è un riempitivo/marchio, mai testo.
   Il testo arancione usa solo la variante `-text` (AA). Mai stati intermedi a metà
   scroll visibili a riposo.
3. **Capitoli sticky che svaniscono** (F-03): contenuto informativo mai a `opacity`
   tendente a 0; tre step leggibili statici valgono più di un fade.
4. **Griglia `spec` ripetuta ×4** (F-05): un pattern «specifica» per pagina, non quattro.
5. **Button ×3 e raggi senza scala in console** (audit dashboard ##1–2): una sola
   grammatica visiva di controllo (altezza, raggio, hover, focus, loading), qualunque
   sia l'implementazione scelta in Fase 3 — i nomi pubblici non cambiano in questa fase.
6. **Stati incompleti / falsi vuoti** (rooms, settings, agents): loading ≠ empty ≠
   errore ≠ dato mancante («None» è vietato come valore mostrato).

### 0.2 Due modalità d'uso, un solo sistema di marca

| | Landing (68 pagine pubbliche) | Dashboard (112 pagine console) |
|---|---|---|
| **VARIANCE** | **7–8** — asimmetria voluta, una sezione «eroe» per pagina, evidenza di prodotto sopra la piega | **2–3** — griglie regolari, gerarchia prevedibile, nessun gesto decorativo |
| **MOTION** | **4–6** — entrata hero una volta, hover/press, la live room reale | **1–2** — solo risposta a hover/focus/stato; nessun orpello |
| **DENSITY** | **2–4** — aria tra le sezioni (96–128px desktop), 60–80 parole per schermo fuori dai mock | **7–9** — righe 36–44px, padding pannello 16–20px, scansione rapida, riduzione del rumore |

Stessi token di colore/font/stato in entrambe le modalità; cambiano **scala
tipografica, spaziature, frequenza del mono, durata del motion**. La dashboard non è
«la landing più piccola»: riduce H1 (24px, non il clamp marketing da 44px segnalato
dall'audit dashboard §3), ingrandisce il corpo operativo (14px) e vieta il mono come
etichetta di navigazione ovunque. La landing non è «la dashboard più grande»: può
rompere la griglia, usare display grande e una sezione-spec invece di quattro.

### 0.3 Regole di accessibilità trasversali (valgono per tutte le direzioni)

- Testo normale ≥ 4,5:1, testo grande (≥ 24px, o ≥ 18,66px bold) ≥ 3:1, elementi
  non-testo (focus, icone funzionali, bordi di controllo) ≥ 3:1 sul fondo adiacente.
- `#ff6a1a` ammesso solo come: riempitivo, marker, dot, metà di un gradiente vietato
  (quindi: mai). Testo **sopra** un fondo arancio: solo ink `#1b1d1b` (5,92:1 misurato);
  bianco su arancio = 2,87:1 ❌ anche per testo grande, vietato.
- CTA primaria: fondo **ink** con testo paper in light (15,26:1) e fondo paper con
  testo ink in dark — l'arancio non porta mai testo. L'arancio resta il segno del
  marchio (logo, marker, stato «live» puntuale), non il colore del bottone.
- Focus-visible dichiarato anche sotto `.chrome` e come **primo** elemento tabbable
  della console (skip-link prima della navigazione, non dopo decine di voci).
- Target: ≥ 44px per i controlli standalone su `pointer: coarse`; in console desktop
  densa il minimo è 32px (WCAG 2.5.8 AA = 24px, con margine), mai sotto.
- Codice/testo mono mai sotto 12px; commenti nel codice con token AA sul fondo
  (l'attuale `#6f716b` a 4,44:1 è sotto soglia: in Fase 3 il commento usa il token
  muted della direzione).
- `prefers-reduced-motion`: ogni animazione arriva istantaneamente allo stato finale
  **visibile**; `forced-colors` gestito come oggi; nessun contenuto nascosto in
  attesa di scroll/mouse. Il cursore nativo non si nasconde mai (audit F-08).
- Stati sempre presenti e distinguibili: skeleton (con `aria-busy`) ≠ empty (con
  azione) ≠ errore (`role="alert"`/`ConsoleFeedback` + retry) ≠ disabled (con motivo
  visibile accanto al controllo, pattern onboarding) ≠ dato mancante (testo esplicito,
  mai «None»).

---

## Direzione 1 — «Alluminio e hairline» (Direction C consolidata)

**Concept:** la Direction C esistente, corretta nei punti rotti — stesso alluminio,
stessa grafite, stesso arancio, ma con ruoli di contrasto onesti e una sola grammatica
di controllo; la distintività viene dal ritmo (evidenza sopra la piega, una sola
griglia spec, mono razionato), non da una palette nuova.
*(È la proposta di evoluzione coerente con l'identità attuale: arancio/hairline/mono.)*

### Palette

Light — token esistenti, nessun hex nuovo per i ruoli principali:

| Ruolo | Hex | Uso | Contrasto misurato |
|---|---|---|---|
| `--ground` | `#e8e8e4` | fondo pagina | — |
| `--panel` | `#f3f3f0` | pannelli, card console | — |
| `--ink` | `#1b1d1b` | testo primario, fondo CTA primaria | 13,81:1 su ground ✅ |
| `--ink-2` (muted) | `#595b57` | testo secondario, meta con senso compiuto | 5,59:1 su ground ✅ · 6,18:1 su panel ✅ |
| `--brand` (arancio) | `#ff6a1a` | **solo** logo, marker, dot, riempitivo decorativo, testo su fondo ink | 2,33:1 su ground ❌ come testo — vietato; 5,92:1 con ink sopra ✅ |
| `--brand-text` | `#8f3600` | link, accento testuale arancio, focus ring | 6,34:1 su ground ✅ |
| `--accent` (verde segnale) | `#1e8c4e` | status live/ok, icone funzionali, riempitivi di stato | 3,48:1 su ground ✅ non-testo |
| `--accent-text` | `#166b3c` | eventuale testo verde (stato letto come testo) | 5,34:1 su ground ✅ |

Dark — override esistenti in `.themeable` / `.dark`, invariati:

| Ruolo | Hex | Contrasto su ground `#101210` |
|---|---|---|
| `--ink` | `#f0f0eb` | 16,46:1 ✅ |
| `--ink-2` | `#a3a59f` | 7,56:1 ✅ (7,05:1 su panel `#171a17` ✅) |
| `--brand-text` | `#ffad7d` | 10,33:1 ✅ |
| `--accent` | `#4fd486` | 9,94:1 ✅ |
| `--brand` | `#ff7a2f` | 7,24:1 ✅ (in dark l'arancio può portare anche testo grande) |

Destructive/warning: nome token invariato (`--destructive` esistente); il valore va
misurato in Fase 3 su entrambi i fondi prima di qualsiasi uso — non se ne inventa uno qui.

### Font pairing

**Schibsted Grotesk + Martian Mono, invariati** (`--fx-sans` / `--fx-mono`, già caricati
in `app/layout.tsx` con `display: "swap"`, subset `latin`). Costo aggiuntivo: **zero** —
nessuna famiglia nuova, nessun peso nuovo da scaricare oltre l'asse già servito dal
loader; la verifica dei pesi effettivamente usati è un controllo di Fase 3, non un
acquisto. Fallback `system-ui` / `ui-monospace` già dichiarati. Motivazione: sono i
font distintivi già in produzione (niente Inter/Roboto/Arial), sono il contratto
`--fx-*` letto da `globals.css` e da 6 superfici, e il problema tipografico attuale non
è la scelta dei caratteri ma la scala (vedi sotto).

### Scala tipografica

Landing:

| Elemento | Valore |
|---|---|
| Hero display | `clamp(56px, 7vw, 88px)` / 1,0, tracking −0,02em, peso 500 |
| H1 pagina | 44px / 48px |
| H2 sezione | 36px / 40px, massimo **un** trattamento speciale per pagina (mai lo scrub arancione) |
| Lead | 18px / 27px, muted |
| Body | 16px / 26px |
| Label | Martian Mono 12px / 16px uppercase, tracking 0,12em — **al massimo una per sezione** |
| Codice / dati | Martian Mono 12px / 18px (mai 11px) |

Dashboard (stessi caratteri, scala compressa):

| Elemento | Valore |
|---|---|
| H1 console | 24px / 30px, peso 600 (niente più clamp marketing) |
| H2 / titolo pannello | 18px / 24px |
| Body operativo / liste | 14px / 20px |
| Messaggi room | 14px / 21px |
| Meta secondaria | 12px / 16px muted — mai come unica label di un campo |
| Label nav/gruppi | sans 12px / 16px peso 600 uppercase tracking 0,06em (il mono in nav è rumore) |
| Mono (ID, timestamp, conteggi, codice) | Martian Mono 11px / 16px minimo, 12px per valori operativi |

### Forma dei componenti

- **Raggio unico: 2px** per controlli, input, pannelli console (allinea il token
  esistente `--radius: 0.125rem`); 4px solo per dialog/menu overlay; **pill (999px)
  solo** per la CTA primaria e il theme toggle dell'header landing, come oggi.
- Bordi: hairline 1px `rgba(27,29,27,.14)` (light) / token rule dark; la separazione
  tra sezioni è una hairline, mai una card ombreggiata.
- Ombre: **nessuna** su liste/card piatte (rimuove il «hover-lift» del Button shadcn
  come comportamento visivo); ombra solo su overlay (dialog, menu, palette):
  `0 8px 24px rgba(27,29,27,.12)`.
- CTA primaria: pill ink/paper (light) o paper/ink (dark), identica sotto `.root` e
  `.chrome`; secondaria outline hairline con testo ink; ghost testuale con underline
  che si disegna all'hover. Un solo Button visivo in Fase 3–4 (nome pubblico invariato).
- Pannelli: superficie piatta su panel, bordo hairline, padding 16–20px in console,
  24–32px in landing. Le card-link identiche senza stato (home console) sono vietate:
  una card o porta stato/conteggio/azione, o è una riga.

### Motion

- **Landing (4–6):** entrata hero una sola volta (rise 16px + fade, 280ms ease-out);
  hover: underline 120ms, bottone che «scatta» di un gradino di fondo e si preme a
  120ms; la live room si muove perché il prodotto si muove (typing, log `aria-live`).
- **Mai:** scrub del colore dei titoli allo scroll, fade incrociato dei capitoli,
  cortina intro a ogni reload (al massimo al primo ingresso per sessione — decisione
  di Fase 3, qui dichiarata come comportamento massimo ammesso), cursore custom che
  nasconde il nativo, walker decorativi, parallasse sul testo.
- **Dashboard (1–2):** solo cambio di fondo all'hover (80–120ms) e spinner/skeleton
  per stati reali. Nessuna transizione di pagina, nessuna card che si solleva.
- **Reduced motion:** stato finale immediato e visibile ovunque; skeleton statico;
  typing indicator ridotto a testo («…sta scrivendo» già nel log).

### Tono dei testi (solo fatti già in pagina)

- Hero, già vera: «Humans and agents in the same room.» + lead «Pay per persisted
  message, not per seat. Hosted beta, or self-host MIT on your Cloudflare account.»
- Sezione HITL: «HITL on the timeline» — l'approvazione resta dove è successo il
  messaggio, non in un pannello separato.
- Microcopy dashboard (stati onesti): empty room — «No rooms yet. Create a room:
  people and agents share the same timeline.»; loading distinto —
  «Loading rooms…» (mai il copy di empty durante il caricamento).

### Landing ↔ dashboard

Stessi hex, stessi ruoli (arancio mai testo piccolo, verde = segnale di stato,
ink = CTA). Cambiano: scala (tabella sopra), aria (sezioni landing 96–128px vs righe
console 36–44px), mono (protagonista nelle sezioni landing, solo dati in console),
motion (budgetati sopra). La console eredita hairline e alluminio ma **non** la
sagoma marketing: niente display, niente pill ovunque, niente mega-parole.

### Pro / contro

- **Pro:** zero costo font; palette già misurata AA nei ruoli corretti; continuità
  totale col brand (anche per l'eventuale traduzione Flutter dei token `--fluxy-*`,
  già tabellata nei preset); risolve F-01/F-04/F-05 come regole di sistema; rischio
  minimo in dark (i rescue esistenti restano validi).
- **Contro:** distintività «da lontano» minore — chi guarda solo il colore vede la
  stessa landing; richiede disciplina (mono razionato, una sola griglia spec) che è
  una regola editoriale, non un token. Se la Fase 3 non unifica il comportamento del
  Button, il difetto principale resta anche con la palette giusta.

### Costo di migrazione (Fasi 3+4): **M**

Palette **S** (hex già in repo; lavoro = assegnare i ruoli `-text` e vietare l'uso
testuale di `--brand`). Scala tipografica e raggi **M** (H1 console, mono 11→12px nel
codice landing, scala raggi unica). Layout landing **M** (live room sopra la piega o
console chiusa sopra la piega; fusione Operations/Connect/Compare-mini in un'unica
sezione; capitoli Kernel statici). Resta fuori da questa direzione, invariato come
costo, il sotto-problema strutturale Button ×3 (**L**, audit struttura #1): la
direzione è **M** perché non lo aggrava né lo nasconde — lo dichiara prerequisito
trasversale della Fase 4B (audit dashboard, priorità 2).

---

## Direzione 2 — «Registro della stanza»

**Concept:** la room come registro contabile — carta calda, righe tracciate, timestamp
in mono, un display serif editoriale solo per l'apertura delle pagine pubbliche; la
console diventa un libro mastro leggibile riga per riga.

### Palette

Light (carta calda, arancio «inchiostro»):

| Ruolo | Hex | Contrasto |
|---|---|---|
| Ground (paper) | `#f1eee6` | — |
| Panel | `#faf8f2` | — |
| Ink | `#1a1c19` | 14,80:1 su paper ✅ |
| Muted | `#5c5e57` | 5,67:1 su paper ✅ · 6,19:1 su panel ✅ |
| Brand-text (inchiostro arancio) | `#9a3b00` | 6,04:1 su paper ✅ |
| Brand fill | `#ff6a1a` | solo marker/logo; mai testo (2,33:1 sul vecchio ground, analogo qui) |
| Accent-text (verde registro) | `#145c36` | 6,93:1 su paper ✅ |

Dark (grafite calda, non nera fredda):

| Ruolo | Hex | Contrasto su ground `#141210` |
|---|---|---|
| Panel | `#1d1a17` | — |
| Ink | `#f1ede4` | 15,99:1 ✅ |
| Muted | `#aca69b` | 7,73:1 ✅ (7,16:1 su panel ✅) |
| Brand-text | `#ffb37e` | 10,68:1 ✅ |
| Accent | `#5cc98a` | 9,06:1 ✅ |

Ruoli invariati rispetto alla Direzione 1: CTA su ink/paper, arancio mai testo piccolo,
verde = stato. Cambia la temperatura (calda) e il fatto che il dark è un sistema
nuovo da misurare sui token chat `--fluxy-*` (bubble/header/mention), non solo sui
fondi pagina.

### Font pairing

- **UI/body/dati: Schibsted Grotesk + Martian Mono invariati** (stessa motivazione
  della Direzione 1; in console il pairing resta identico, costo zero).
- **Display landing: serif editoriale dedicato** (candidato: Newsreader 400 e
  italic, subset `latin`, `display: "swap"`, fallback `Georgia, serif`), usato
  **solo** per hero/H1/H2 delle pagine pubbliche, mai in console.
  Giustificazione: la pagina `/why` in prima persona è già la più umana del sito
  (audit landing); un serif da apertura dà a landing e pagine editoriali una voce
  diversa dalla console operativa senza toccare la leggibilità dei dati.
  **Costo di caricamento:** una famiglia in più, un peso (+ italic), solo sulle route
  pubbliche che la importano; nessun preload; il fallback serif di sistema tiene il
  layout shift basso. Budget da verificare in Fase 3 sul trasferimento reale in dev
  (come da metodo degli audit): se supera il budget o il CLS misurato, la direzione
  perde la sua giustificazione e il serif va scartato tenendo la palette.
  Questo è l'unico costo font delle tre direzioni.

### Scala tipografica

Landing: hero serif `clamp(48px, 6vw, 80px)` / 1,02 · H1 48px/52px serif · H2 32px/36px
serif · lead sans 18px/27px · body sans 16px/26px · label mono 11px/16px uppercase
(la label è la «voce di registro»: data/numero, es. «§ HITL») · dati/codice mono
12px/18px a cifre tabulari.
Dashboard: identica alla Direzione 1 (H1 24px/30px sans 600, body 14px/20px, mono
dati 11–12px) — **nessun serif in console**, le righe sono schedine da registro:
numero/timestamp mono a sinistra, testo sans, stato a destra.

### Forma dei componenti

- **Raggio 0** ovunque tranne la pill della CTA primaria (contrasto voluto: il
  bottone è l'unico elemento «moderno» sulla carta).
- Bordi: regola superiore di sezione **2px ink**; righe interne hairline 1px;
  tabelle con testata separata da regola 2px (pattern naturale per billing,
  moderation, comparison).
- Ombre: nessuna in superficie piana; dialog con bordo 2px ink + ombra
  `0 8px 24px rgba(26,28,25,.14)` solo per sollevarlo dalla carta.
- Bottoni console squadrati 2px→0, altezza 32px desktop / 44px coarse; le azioni
  distruttive restano in `ConfirmDialog` (pattern esistente).

### Motion

- **Landing (4–6):** nessuna «sfogliatura» finta. Si muove solo ciò che è dati:
  la live room, il log che cresce, l'hover di riga (tinta di fondo 100ms).
  Entrata hero: fade+rise 240ms una volta.
- **Dashboard (1):** zero motion decorativo; skeleton testuale/piatto per gli stati,
  nessun effetto «pagina che si gira».
- **Mai:** scrub arancione sui titoli serif (illeggibile e 2,33:1), sticky a fade,
  cursore custom, animazioni legate allo scroll.
- **Reduced motion:** immediato allo stato finale, come Direzione 1.

### Tono dei testi

- Apertura editoriale (fatti veri): «Every room is one Durable Object — wake, replay,
  invoke.» (titolo di sezione già in pagina) e «Hosted from $20/mo, per persisted
  message, not per seat.»
- Voce da registro: «Self-host MIT on your Cloudflare account. Hosted is beta.» —
  limite dichiarato nella stessa riga del prezzo.
- Microcopy HITL/moderazione: «Flagged message — read the whole text before deciding»
  (risponde al P1 dell'audit dashboard: testo troncato a una riga).

### Landing ↔ dashboard

La calda carta è il filo: landing = pagina aperta del registro (margini ampi,
regole 2px, serif); console = pagine interne (righe fitte, mono per timestamp/ID,
nessun serif). Stessi ruoli di colore e di stato; in dark la «carta» diventa grafite
calda e le bubble chat `--fluxy-*` vanno ritinteggiate in questa temperatura (è il
costo principale). La landing resta a sinistra, mai centrata; le sezioni alternano
apertura editoriale e riga-tabella, mai la stessa triade ripetuta.

### Pro / contro

- **Pro:** la più «umana» — si lega alla pagina `/why` e al tono onesto già presente;
  le tabelle (billing, moderation, compare) diventano native; il registro è una
  metafora vera del prodotto (timeline, replay, log).
- **Contro:** carta+serif è a un passo dal cliché «editoriale considerato» che la
  lente anti-slop segnala; la tinta calda può invecchiare male su monitor scadenti e
  va verificata in dark su tutte le superfici chat; due voci tipografiche (serif
  fuori, sans dentro) rischiano di sembrare due prodotti se la Fase 3 non le governa
  con la regola «serif solo aperture pubbliche».

### Costo di migrazione (Fasi 3+4): **L**

Palette e regole **M**, ma la Fase 4 deve ritinteggiare i token chat `--fluxy-bubble/
header/mention/btn` e i preset in `packages/ui` (161 occorrenze hex motivate in gran
parte da `themes/presets.ts`, audit struttura §4) più l'audit di caricamento/CLS del
serif: totale **L** per il pacchetto 3+4. Il dark caldo è un sistema nuovo, non un
override: va misurato superficie per superficie, con i rescue tenuti attivi finché
ogni superficie non è migrata (vincolo audit struttura §6.2).

---

## Direzione 3 — «Pianta segnaletica»

**Concept:** la landing come planimetria della stanza — griglia fine, coordinate in
mono («01 / WAKE»), segno arancio da rilevatore; la console come segnaletica:
coordinate e ID dove servono, stato a colore+testo, nient'altro che si muove.

### Palette

Light (alluminio freddo, inchiostro verdastro):

| Ruolo | Hex | Contrasto |
|---|---|---|
| Ground | `#e7e8e3` | — |
| Panel | `#f4f4f0` | — |
| Ink | `#111512` | 14,96:1 su ground ✅ |
| Muted | `#535854` | 5,90:1 su ground ✅ · 6,59:1 su panel ✅ |
| Brand-text | `#8f3600` (invariato) | 6,33:1 su ground ✅ |
| Brand fill / segno | `#ff6a1a` | marker, angoli, dot; mai testo su chiaro |
| Accent-text | `#0f6b3a` | 5,35:1 su ground ✅ |

Dark (grafite «plancia», volutamente **non blu** — niente blueprint azzurro):

| Ruolo | Hex | Contrasto su ground `#0d100e` |
|---|---|---|
| Panel | `#151815` | — |
| Ink | `#eef0e9` | 16,65:1 ✅ |
| Muted | `#9aa39b` | 7,37:1 ✅ (6,89:1 su panel ✅) |
| Brand-text | `#ffad7d` (invariato) | 10,50:1 ✅ |
| Accent | `#63d99a` | 10,86:1 ✅ |

Dettaglio di sistema: la griglia di fondo è `rgba(ink,.08)` 1px ogni 32px in landing
(solo decorativa, `aria-hidden`, mai sotto il testo a contrasto ridotto); in console
la griglia **non esiste** — resta solo il segno arancio sugli elementi «di sistema»
(pannello live, marker di coordinata).

### Font pairing

**Schibsted Grotesk + Martian Mono invariati, costo zero** (stesso loader di oggi).
La novità è d'uso, non di caratteri: in landing il mono diventa protagonista con
prefissi di coordinata (`01 / WAKE`, `02 / REPLAY`, `03 / INVOKE` — gli stessi tre
capitoli dell'audit landing F-03, ma statici e sempre leggibili); in console il mono
torna ai soli dati (ID room, timestamp, conteggi, codice) e le label di sezione sono
sans, perché a densità 7–9 una coordinata per riga è rumore, non segnaletica.

### Scala tipografica

Landing: hero sans `clamp(56px, 7vw, 88px)` / 0,98 tracking −0,03em · H1 44px/48px ·
H2 34px/38px · lead 18px/27px · body 16px/26px · **label mono 12px/16px con
coordinata** (`01 — WAKE`) · codice mono 12,5px→12px minimo, `pre-wrap` obbligatorio
su mobile (mai scroll orizzontale interno, audit F-03 mobile).
Dashboard: H1 24px/30px · H2 18px/24px · body/liste 14px/20px · mono dati 12px/18px
(ID e timestamp a larghezza fissa percepita) · meta 12px/16px muted solo con testo
che aggiunge informazione.

### Forma dei componenti

- Raggio **2px** ovunque; la CTA primaria perde la pill e diventa squadrata 2px
  (rottura visiva deliberata col Direction C attuale), sempre ink/paper.
- Pannelli «di sistema» (console simulata, codice, live room): bordo 1px pieno ink
  (non hairline tenue) + **segno arancio 8×8px** in un angolo (elemento decorativo
  `aria-hidden`); in landing un'ombra dura `6px 6px 0 rgba(17,21,18,.9)` solo su
  questi pannelli, in console nessuna ombra.
- Griglia spec: sostituita da **righe coordinate** — una sola riga per fatto
  (coordinata mono, valore, frase), mai la griglia 3–4 colonne ripetuta ×4.
- Card atlas: le plate astratte e il walker escono dal sistema; la card è una
  riga-pannello con titolo, una frase, e il suo segno di coordinata (niente blob
  dietro il testo, niente viola `#6a4fd0`).

### Motion

- **Landing (6, il massimo del budget):** un solo «momento» concesso — la live room
  reale — più affordance da plancia: all'hover su pannelli tecnici compare una guida
  a croce (opacity 120ms, puramente indicativa, mai sotto testo). Le coordinate
  **non si muovono mai** e non svaniscono: sono il sistema di riferimento.
- **Dashboard (1–2):** solo stato: dot «live» con testo di stato affiancato (mai
  colore da solo), skeleton piatto, hover di riga 80ms. Nessun pulse decorativo
  continuo; se un indicatore pulsa oltre i 5s deve avere pausa — qui si preferisce
  non farlo pulsare.
- **Mai:** griglia che scorre, marker che viaggiano allo scroll, scrub dei titoli,
  sticky con fade, cursore nascosto.
- **Reduced motion:** guide/hover istantanei o assenti, stato finale visibile.

### Tono dei testi

- Segnaletica (fatti veri): «01 — Humans. 02 — Agents. Same timeline.» come
  sottotitolo dell'hero, seguita dal prezzo vero: «Per persisted message, not per
  seat. Hosted beta o self-host MIT.»
- Righe coordinate in sostituzione delle spec: «KERNEL — Every room is one Durable
  Object. WAKE / REPLAY / INVOKE.» e «SELF-HOST — MIT on your Cloudflare account.»
- Microcopy room: «Room general — messages not loaded yet» (stato esplicito, mai
  lista vuota travestita).

### Landing ↔ dashboard

È la direzione in cui la separazione è più netta: la landing è la **pianta**
(coordinate, griglia, pannelli a segno), la console è la **segnaletica dentro la
stanza** (stessi colori e stesso segno arancio, ma densità 7–9, niente griglia,
niente coordinate decorative). I token ruoli restano identici; cambiano scala,
frequenza del mono e presenza della griglia/ombra dura (solo landing).

### Pro / contro

- **Pro:** la più riconoscibile e «propria» — si aggancia a qualcosa che il repo ha
  già (room cartography, coordinate, console simulata) e non a un genere generico;
  nessun font nuovo; risolve F-03/F-05/F-11 per costruzione (niente plate, niente
  walker, niente spec ripetute).
- **Contro:** è la più vicina al rischio «dark dev-tool / blueprint» della lente
  anti-slop se la griglia e le coordinate si applicano ovunque — va contenuta con
  la regola «griglia solo landing, coordinate solo dove orientano»; il CTA squadrato
  rompe un segno oggi familiare (pill dell'header); l'ombra dura in landing è un
  secondo linguaggio da governare; la coerenza con l'eventuale Flutter va tenuta sui
  soli token, perché griglia/gesti sono web.

### Costo di migrazione (Fasi 3+4): **L**

Richiede: redesign dell'header/CTA (da pill a squadrato) e del sistema pannelli in
landing, sostituzione delle plate atlas e delle griglie spec, verifica light/dark
su 68 pagine pubbliche più le superfici console con segno di sistema, e un audit
visivo completo (screenshot come in Fase 1). I nomi pubblici e i token esistenti
restano, ma il numero di superfici toccate è il più alto delle tre: **L**.

---

## Confronto sintetico

| | 1 · Alluminio e hairline | 2 · Registro della stanza | 3 · Pianta segnaletica |
|---|---|---|---|
| Distanza dall'identità attuale | Evoluzione (stessi hex) | Laterale (carta calda + serif) | Distintiva (griglia/coordinate) |
| Font nuovi | nessuno | 1 serif solo landing (da validare) | nessuno |
| Rischio principale | Banalità se manca disciplina editoriale | Cliché editoriale; dark caldo da rimisurare ovunque | Cliché blueprint/dev-tool se non contenuta |
| Superfici a rischio | Button ×3 (preesistente, **L**) | token chat `--fluxy-*` + preset `packages/ui` | header/CTA, atlas, griglie in 68 pagine |
| Costo 3+4 | **M** | **L** | **L** |

---

## Direzione consigliata: 1 — «Alluminio e hairline» (Direction C consolidata)

**Perché:** è l'unica che risolve i difetti misurati degli audit (CTA nuda fuori da
`.root`, arancio a 2,33:1, capitoli che svaniscono, spec ×4, Button incoerente) con
valori già in produzione e già misurati AA nei ruoli corretti, a costo font zero e
senza rompere i contratti che reggono il repo (`.root`/`.chrome`/`.themeable`,
nomi token consumati da Tailwind, `data-slot`, rescue dark). La distintività che
manca alla palette «da lontano» si ottiene dalle regole del sistema — evidenza reale
sopra la piega, una sola griglia spec, mono razionato, densità/motion separati tra
landing (7–8/4–6/2–4) e console (2–3/1–2/7–9) — che sono esattamente i punti in cui
gli audit dicono che il sito oggi perde credibilità. Le direzioni 2 e 3 restano
documentate come alternative legittime, ma entrambe pagano il loro carattere con un
costo **L** (rimettere token chat/preset, o ridisegnare header e sistema pannelli su
68 pagine) e con un rischio di genere (editoriale «considerato», blueprint
dev-tool) che il prodotto — infrastruttura per stanze, già con una metafora console
onesta in pagina — non deve comprare.

### Keep-list — cosa NON cambia in nessuna delle tre direzioni

1. **Struttura della console:** `ConsoleChrome` con sidebar (9 gruppi), mobile nav,
   palette ⌘K, breadcrumb con `aria-current`, `ConsoleShell` e page header come
   funzioni — cambiano scala/pattern visivi, non l'architettura informativa. Lo
   skip-link resta, e va solo portato come primo elemento tabbable.
2. **Pattern funzionanti esistenti:** `EmptyState` (adoptarlo dove oggi è custom,
   es. rooms), `SkeletonCard`/`Skeleton` con `aria-busy` (ripulito dai suoi hex
   hardcoded in Fase 3), `ConfirmDialog` per le azioni distruttive (moderation,
   rooms), `ConsoleFeedback`/`Banner` con live-region, il modello stati di
   Automations, l'hint sui controlli disabilitati di Onboarding, i `<details>`
   nativi delle FAQ e il dialog nativo con restore focus della landing.
3. **Contratti tecnici intoccabili in Fase 3:** nomi di classi `.root`/`.chrome`/
   `.themeable` e variabili `--fx-sans`/`--fx-mono`; nomi token consumati dalle
   utility Tailwind (`--background-rgb` ecc.); `data-slot` sulle primitive;
   `#fc-marketing-root` come gate dei rescue; i **rescue dark** restano attivi e si
   rimuovono solo insieme al markup, superficie per superficie — mai big-bang.
4. **Font di sistema:** Schibsted Grotesk + Martian Mono via `next/font` con
   `display: "swap"` ovunque in dashboard+landing; il docs resta Geist/Fumadocs,
   sistema separato (solo link/wordmark condivisi).
5. **Identità di segno:** arancio marchio (logo SVG invariato), verde come segnale
   di stato, allineamento a sinistra della landing, hairline come principio di
   separazione, footer a colonne.
6. **Copy onesta esistente:** etichette «Simulated preview… not live telemetry»,
   prezzi/limiti letti da `@/lib/plan-catalog`, «Hosted beta / self-host MIT»,
   sezione trust «What we do not claim» — nessuna direzione inventa metriche,
   loghi, testimonianze o claim nuovi.
7. **Accessibilità già presente:** blocchi `prefers-reduced-motion` e
   `forced-colors`, focus ring console, skip-link, `aria-live` su log live-room e
   azioni di copia, menu mobile con `aria-expanded`/Esc.
8. **Boundary docs e nomi pubblici:** rotte `/docs`, `/guides`, `/compare` e la
   mappa `GUIDE_TO_FUMADOCS` restano; nessun componente pubblico viene rinominato
   per ragioni visive.

*Fine Fase 2 — nessun file di codice modificato. Questo file è l'unica scrittura.*
