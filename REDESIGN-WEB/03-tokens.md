# 03 — Token del sistema visivo (Fase 3, redesign-web)

Subagent: `design-system` · Direzione: **1 — «Alluminio e hairline»** (`02-direzioni.md`)
· Base: vincoli di `01-audit-struttura.md` §6 (nessun rename di `.themeable`/`.root`/`.chrome`,
`#fc-marketing-root`, token `--fx-*` / `--am-*` / `--fluxy-*` / `--*-rgb` consumati da Tailwind,
`data-slot`/`data-testid`; rescue dark **non** rimossi in questa fase).

**Perimetro di questa fase (solo livello globale):** token colore/tipo/spacing in
`apps/dashboard/app/globals.css` e `app/landing/landing-c.module.css`, scala raggi in
`tailwind.config.js`, allineamento visivo via token delle primitive in
`apps/dashboard/components/ui/`, fix CTA/focus fuori da `.root` (F-01), skip-link.
Nessuna logica, routing, data fetching, auth, API, metadata SEO, nome pubblico di componente
o sua prop è stato toccato. Nessun font/lib nuovo (Schibsted Grotesk + Martian Mono invariati).

**Metodo contrasti:** formula WCAG 2.x calcolata da codice sui valori hex di questa fase
(ground light `#e8e8e4`, panel `#f3f3f0`; dark ground `#101210`, panel `#171a17`).
Le miscele alpha (wash `*/10`, `*/20`) sono state composte in sRGB prima del calcolo e
dichiarate come tali.

---

## 1. Token colore — ruoli assegnati (nomi pubblici invariati)

### 1.1 Ruoli landing (`landing-c.module.css`, `.root`/`.chrome`/`.themeable`) e console (`globals.css`)

| Ruolo | Light | Dark | Uso ammesso | Contrasto misurato |
|---|---|---|---|---|
| `--ground` / `--background` | `#e8e8e4` | `#101210` | fondo pagina | — |
| `--panel` / `--surface-card`, `--card` | `#f3f3f0` | `#171a17` | pannelli, card | — |
| `--ink` / `--foreground` | `#1b1d1b` | `#f0f0eb` | testo primario; fondo CTA primaria (light) | 13,81:1 su ground light · 16,46:1 su ground dark |
| `--ink-2` / `--text-muted`, `--muted-foreground` | `#595b57` | `#a3a59f` | testo secondario/meta con informazione | 5,59:1 su ground · 6,18:1 su panel (light) · 7,56:1 su ground · 7,05:1 su panel (dark) |
| `--brand-text` (landing `.root`/`.chrome`; **nuovo in `globals.css`**) | `#8f3600` | `#ffad7d` | **unico arancio testuale ammesso**: link/accento arancio, focus ring | light 6,34:1 su ground · 7,01:1 su panel · 5,77:1 su `--surface-muted #deded9` · dark 10,33:1 su ground · 9,63:1 su panel · 9,16:1 su `#1b1f1b` |
| `--brand` (landing, scoped al modulo) | `#ff6a1a` | `#ff7a2f` | **solo** riempitivo/marker/logo/dot; testo solo su fondo ink (light) o su ground dark | come testo su ground light **2,33:1 ❌ vietato** · ink su brand 5,92:1 ✅ · bianco su brand 2,87:1 ❌ vietato · dark brand su ground 7,24:1 ✅ |
| `--accent` (landing) / `--brand` in `globals.css` ⚠️ | `#1e8c4e` | `#4fd486` | segnale di stato (live/ok), icone funzionali, riempitivi di stato | 3,48:1 su ground light (non-testo ✅ ≥3:1) · 9,94:1 dark |
| `--accent-text` (**nuovo in `globals.css`**) | `#166b3c` | `#4fd486` | testo di stato verde di piccolo taglio (success), link verde | light 5,34:1 su ground · 5,26:1 su wash success/10 · dark = `--accent` (7,65:1 su wash) |
| CTA primaria | ink/paper (light) · paper/ink (dark) | — | **mai** arancio con testo bianco | light `#f3f3f0` su `#1b1d1b` = 15,26:1 · dark `#101210` su `#f0f0eb` = 16,46:1 |

> ⚠️ **Doppio significato storico di `--brand` (non rinominato in Fase 3):**
> nel modulo landing `--brand` è l'arancio riempitivo (`#ff6a1a`/`#ff7a2f`);
> in `globals.css`/Tailwind console `--brand` è il verde segnale (`#1e8c4e`/`#4fd486`,
> e `brand.DEFAULT` in config è `rgb(var(--fluxy-cta-rgb))`). Lo scope CSS li tiene separati
> oggi; la Fase 4 deve decidere se introdurre un alias esplicito (es. `--brand-fill`)
> **senza** rompere i consumatori esistenti. In Fase 3 il ruolo arancio-testuale è reso
> non ambiguo da `--brand-text` in entrambi i sistemi.

### 1.2 Destructive / warning / success — misurati, corretti solo sotto AA

| Token/uso reale | Light | Dark | Esito |
|---|---|---|---|
| `--destructive` come testo su ground/panel | `#b42318`: 5,35:1 / 5,91:1 | `#ff6b5e`: 6,74:1 / 6,28:1 | ✅ AA testo piccolo — **valore invariato** |
| `--destructive` come testo su wash (`bg-destructive/10` light, `/20` dark in Badge/Button destructive) | 5,03:1 (wash `#eddeda` su panel) | 4,67:1 (wash `#452a25` su panel) | ✅ AA — invariato |
| Warning (scala amber Tailwind in `badge.tsx`/`alert.tsx`, nessun token `--warning` esistente) testo su wash | `amber-800 #92400e` su `amber-100 #fef3c7` = 6,37:1 | `amber-300 #fcd34d` su `amber-950 #451a03` = 10,39:1 | ✅ AA — invariati |
| Warning Alert: descrizione `amber-700` / `amber-400` | 4,51:1 | 8,97:1 | ✅ AA (light al limite) — invariata |
| Warning Alert: **icona** `amber-600 #d97706` su wash light | **2,86:1 ❌** sotto 3:1 non-testo | — | **Corretto in questa fase:** icona a `amber-700` (4,51:1) in `alert.tsx`; dark già `amber-400` |
| Success come testo piccolo (`text-success` in Badge `success`, Alert `success`) | `#1e8c4e` su wash success/10 = **3,42:1 ❌**; descrizione Alert (`/80`) = **2,68:1 ❌** | `#4fd486` = 7,65:1 ✅ | **Corretto in questa fase:** testo/descrizione/icona success → `var(--accent-text)` (light 5,26:1 / 5,38:1; dark invariato di fatto). `--success` resta per bordi/riempitivi/wash |
| `--text-tertiary` (meta piccolo in console) | `#6f716c` = **4,02:1 su ground ❌** (4,44:1 su panel) | `#8b8e88` = 5,67:1 / 5,28:1 ✅ | **Corretto in questa fase (solo light):** `#6f716c → #595b57` (= muted, 5,59:1 su ground). Dark invariato |
| `--clerk-primary` come link testuale (footerActionLink) | `#c2410c` su panel = 4,66:1 ✅ | `#ff7a2f` su panel dark = 6,75:1 ✅ | invariato (fuori perimetro landing, misurato per completezza) |
| Focus ring storico `--ring` verde | 3,48:1 non-testo ✅ ma non è il ruolo assegnato | 9,94:1 | sostituito da `--brand-text` dove dichiarato in Fase 3 (vedi §5); `--ring` resta consumato altrove (Fase 4) |

Nessun nuovo token `--warning` introdotto: la scala amber esistente è già AA nei suoi ruoli
testuali (unica eccezione corretta sopra). Se la Fase 4 tokenizza warning/destructive,
deve riusare questi valori misurati.

---

## 2. Scala tipografica (token + classi globali esistenti; pagine non riscritte)

Font invariati: Schibsted Grotesk (`--fx-sans`) + Martian Mono (`--fx-mono`), `display: swap`.

### 2.1 Landing — token in `.root` di `landing-c.module.css`, consumati dalle classi esistenti

| Ruolo | Token | Valore | Classe globale allineata |
|---|---|---|---|
| Hero display | `--display` | `clamp(56px, 7vw, 88px)` (era `clamp(3.25rem, 6vw, 5.5rem)`), 500, lh 1, tracking −0,02em | `.display` |
| H1 pagina | `--type-h1` | 44px (lh 48px nei token doc; le superfici lo adottano in Fase 4) | — (nessuna classe H1 landing globale) |
| H2 sezione | `--type-h2` | 36px / 40px → `clamp(28px, 3.5vw, 36px)`, lh 1.11, 500 | `.h2` (era clamp fino a 56px, 400) |
| Lead | `--type-lead` | 18px / 27px, muted | `.lead` (era 17px/1.56) |
| Body | `--type-body` | 16px / 26px | `.sectionLead` (lh 1.625; era 1.6) |
| Label mono | `--type-label` | Martian Mono 12px/16px uppercase, tracking 0,12em | `.label` (era tracking 0,08em, lh ereditata) |
| Codice/dati | — (invariato) | Martian Mono, mai sotto 12px in landing | `.root code/pre` invariati |

**Regola editoriale (documentata, non forzabile in CSS):** label mono **al massimo una per
sezione**; il mono landing è per label/dati/codice, in console solo per dati.

Nota scope: `.root` mantiene la sua base ereditata storica (18px); i ruoli sopra sono
allineati nelle classi che già li esprimono. La migrazione sezione-per-sezione
ai token `--type-*` è Fase 4A.

### 2.2 Console — token in `:root, .light` di `globals.css` (ereditati da `.dark`)

| Ruolo | Token | Valore | Classe globale allineata |
|---|---|---|---|
| H1 console | `--type-console-h1` | 24px / 30px, 600 | `.heading-h1` (era `text-5xl/6xl bold` marketing) |
| H2 / titolo pannello | `--type-console-h2` | 18px / 24px, 600 | `.heading-h2`; titolo di `Panel` (`text-lg leading-6`) |
| Body operativo / liste | `--type-console-body` | 14px / 20px | `.heading-h3` (14px/20px, 600) |
| Messaggi room | (doc) | 14px / 21px | nessun cambio in Fase 3 (token size = `--type-console-body`, lh in Fase 4 chat) |
| Meta secondaria | `--type-meta` | 12px / 16px muted | `.heading-h4` (sans 600 uppercase tracking 0,06em, muted; era `text-sm` tracking 0,1em) |
| Mono dati | `--type-mono-data` | 12px (11px minimo console) | rescue `text-[10px]/[9px]/[8px] → 11px` invariato; `thead` console 10px → **11px** |
| Label nav/gruppi | (doc) | sans 12px/16px 600 uppercase tracking 0,06em — **non** mono | `.heading-h4` allineato come sopra |

`.font-heading` **non** è stato cambiato: è una classe di sola famiglia font usata ovunque
con taglie esplicite (`text-lg`, `text-2xl`, clamp…) — aggiungere una taglia romperebbe
le superfici. I clamp marketing scritti pagina-per-pagina restano tali e sono Fase 4B;
in Fase 3 sono stati corretti solo i valori definiti globalmente (`.heading-*`, `--display`, `.h2`).

---

## 3. Raggi, hairline, ombre, spacing

| Token | Valore Fase 3 | Note |
|---|---|---|
| `--radius` (globals, invariato) | `0.125rem` = **2px** | controlli/input/pannelli console |
| Tailwind radius (`tailwind.config.js`) | `sm/DEFAULT/md/lg/xl` = 2px · `2xl` = **4px** · `3xl` 6px → **2px** · `full` = pill | `3xl` allineato in questa fase; `2xl` resta il solo passo overlay |
| `--radius-control` / `--radius-overlay` (landing `.root`; `--radius-overlay` anche globals light) | 2px / 4px | 4px **solo** overlay (dialog/menu/palette); pill (`999px`/`full`/cerchio) **solo** CTA primaria landing + theme toggle |
| Hairline | `1px var(--rule)` landing (`rgba(27,29,27,.14)` light) / `var(--border)` console | separazione tra sezioni/pannelli; mai card ombreggiata |
| `--shadow-card` | `var(--shadow-1)` → **`none`** (light e dark) | token base: nessuna ombra su card/liste piatte. `.card` legacy allineata (`bg-surface-card rounded-sm p-4 border`, niente `shadow-sm`, niente `rounded-3xl`) |
| `--shadow-dropdown` | → `0 8px 24px rgba(27,29,27,.12)` light · `rgba(0,0,0,.45)` dark | ombra **solo overlay** (menu/dropdown/palette) |
| `--shadow-modal` | invariato (`var(--shadow-5)`) | overlay massimo (dialog); `DialogContent` ora `rounded-2xl` (4px) |
| `--shadow-1..5`, `--shadow-subtle*` | invariati (legacy) | il blocco `.fc-console` continua ad azzerare ombre/lift su `[data-slot=card/button]` e classi `shadow-[var(--shadow-1..3)]`; rimozione/sweep delle utility `shadow-*` nelle pagine = Fase 4 |
| `--section-y` (landing `.root`) | `clamp(96px, 10vw, 128px)` | token documentato, **non** applicato a cascata in Fase 3 |
| `--console-panel-pad` / `--console-row-h` (globals) | 16px / 36px | pannelli console 16–20px, righe dense 36–44px (token = minimo; adozione Fase 4) |
| `--mx` landing | invariato `clamp(20px, 5vw, 120px)` | gutter pagina esistente |

---

## 4. Motion (budget 80–280ms)

| Superficie | Regola Fase 3 |
|---|---|
| Landing | budget 120–280ms: hover CTA = cambio fondo (step `color-mix` ink 88%), press `translateY(1px)` 150ms (transizione `.btn` esistente); entrata hero esistente invariata. **Rimosso il lift** `translateY(-2px/-1px)` da `.btnPrimary:hover`/`.btnGhost:hover` |
| Console | budget 80–120ms: solo hover/focus/stato. `Button` shadcn: transizione senza `transform/box-shadow`, `duration-100`; varianti senza `hover:-translate-y-px` né ombra; `Card`: `duration-100`. Press attivo (`active:translate-y-px`) invariato |
| Reduced motion | blocchi esistenti invariati e funzionanti: landing (`prefers-reduced-motion` nel modulo, incl. `.btnPrimary/.btnGhost:hover { transform:none }` e skip-link sotto `.root`/`.chrome`), globals (marquee/blob/shimmer/cursor). Stato finale sempre visibile; nessuno stato nascosto in attesa di scroll/mouse (regola doc Fase 4) |
| Non toccato (volutamente) | regola globale `* { transition: …150ms }` in globals: interagisce con le utility Tailwind layered in modo non banale — rivalutazione Fase 4 con verifica visiva, non in Fase 3 |

---

## 5. Fix F-01 (CTA/focus fuori da `.root`) + focus ring + skip-link

**Difetto:** `LandingChrome` (header pubblico) renderizza sotto `.chrome`, non sotto `.root`;
`.root .btnPrimary` e `.root :focus-visible` quindi non si applicavano alla CTA header
su 6+ pagine pubbliche (MarketingShell incluse).

**Fix (`landing-c.module.css`):**
- `.root .btnPrimary, .chrome .btnPrimary` — regole identiche (ink/paper; dark via
  `.themeable`: paper/ink). Hover/active identici per costruzione (classi del modulo).
  Override `.root .roomDialog .btnPrimary` (panel/ink su dialogo scuro) conservato, con
  hover dedicato `color-mix(panel 88%, ink)`.
- `.root :focus-visible, .chrome :focus-visible` — `outline: 2px solid var(--brand-text)`,
  offset 3px (era `--accent` verde; brand-text è ≥3:1 non-testo su entrambi i fondi: 6,34:1/10,33:1).
- Idem per `.skipLink` base/focus/reduced-motion sotto `.root` **e** `.chrome`; outline
  skip-link e `.copyBtn:focus-visible` da `--brand` (2,33:1 ❌ non-testo) a `--brand-text`.
- `.page` input/select/textarea `:focus-visible` e `accent-color` checkbox/radio:
  `--accent`/`--brand` → `--brand-text`.

**Focus nelle primitive console** (`components/ui/`): `Button`/`Input`/`Badge`/`EmptyState`
usano ora outline `--brand-text` (coerente anche fuori da `.fc-console`, es. portali Radix);
`.fc-console :focus-visible` globale e `.am-focus:focus-visible` allineati a `--brand-text`.
Contrasto non-testo: 6,34:1 (light su ground), 5,77:1 (su surface-muted), 10,33:1/9,16:1 (dark) ✅.

**Skip-link come primo elemento tabbable della propria shell:**
- `MarketingShell`: `<a class="skipLink" href="#main-content">Skip to content</a>` come primo
  figlio; `<main id="main-content" tabIndex={-1}>` (prima non aveva id). Visibile al focus
  (pattern esistente `.skipLink` landing). La home `landing-c-home` aveva già skip-link → `#main`.
- `ConsoleChrome`: skip-link **spostato** da dopo la sidebar a **primo figlio** di `.fc-console`
  (prima di `ConsoleSidebar`), target esistente `#console-main`; stesso trattamento nel ramo
  `/onboarding` (wrapper ora `id="console-main"`).
- Residuo noto (Fase 4, non Fase 3): nel root layout `BetaBanner` e `ConditionalHeader`
  precedono entrambi gli shell, quindi lo skip-link è primo **dentro la shell**, non primo
  elemento tabbable assoluto della pagina. Spostarlo nel layout richiede un target
  route-aware (console `#console-main` vs marketing `#main-content`/`#main`) — decisione Fase 4C.

---

## 6. Primitive in `components/ui/` — allineamento visivo via token (API/props invariate, `data-slot` intatti)

| Primitive | Allineamento Fase 3 |
|---|---|
| `button.tsx` | `rounded-lg`/min-radius → `rounded-sm` (2px); focus outline `--ring` → `--brand-text`; transizione senza transform/box-shadow, 100ms; rimosse ombra `shadow-[var(--shadow-1)]` e `hover:-translate-y-px` da tutte le varianti; destructive: rimosso ring focus (resta outline brand-text + border destructive). Altezze invariate (`h-8` default = 32px min console, `h-9` lg, `size-8` icon) |
| `input.tsx` | `rounded-lg` → `rounded-sm`; focus da `ring-ring/50` a outline `--brand-text`. Altezza `h-8` invariata |
| `card.tsx` | `ring-1 ring-foreground/10` → hairline `border border-border`; header/footer `rounded-t/b-xl` → `rounded-sm`; transizione 100ms |
| `badge.tsx` | `rounded-4xl` (pill) → `rounded-sm`; focus outline brand-text; `success` testo → `--accent-text` (vedi §1.2) |
| `skeleton.tsx` / `SkeletonCard.tsx` | `rounded-md/lg` → `rounded-sm`; rimossi hex dark hardcoded di SkeletonCard (`#1f2937/#020617`) → token `border-border bg-surface-card` (dark segue i token) |
| `Panel.tsx` | già `rounded-sm border`; titolo `text-sm` → 18px/24px (`text-lg leading-6`, ruolo H2/pannello) |
| `EmptyState.tsx` | `rounded-xl/md` → `rounded-sm`; azione: focus ring → outline brand-text. Contenuti invariati |
| `alert.tsx` | `rounded-lg` → `rounded-sm`; success → `--accent-text` solido (titolo/descrizione/icona); icona warning light `amber-600` → `amber-700`. (Alert resta inutilizzata dal prodotto: feedback reale = `Banner`/`ConsoleFeedback`, vedi §7) |
| `dialog.tsx` | `DialogContent`: `rounded-xl`(2px via config) → `rounded-2xl` (**4px overlay**), `bg-white/text-slate-900/border-slate-200` → token `bg-card/text-card-foreground/border-border`, `shadow-[var(--shadow-modal)]` invariata; footer `rounded-b-2xl` |
| Non toccate in Fase 3 | primitive chat forkate (`bubble/message/composer/...` in `components/ui` e `packages/ui`): superfici Fase 4 con i loro token `--fluxy-*`; `ThemeToggle` shadcn locale non modificato |

### Grammatica unica target dei controlli + strategia di migrazione (Fase 4)

Il sistema target è **uno solo Visivamente** (altezza 32px default console / 36px `lg` /
44px coarse e CTA landing `min-height:48px`; raggio 2px, pill solo CTA primaria landing +
theme toggle; hairline 1px; hover = cambio fondo 80–120ms senza lift/ombra; press 1px;
focus outline `--brand-text` 2px offset 2px; disabled con motivo visibile; loading con
spinner/`aria-busy` esistenti), anche se le **tre implementazioni Button restano** in Fase 3
per costo L dichiarato (audit struttura #1):

| Implementazione | Stato Fase 3 | Strategia Fase 4 |
|---|---|---|
| `components/ui/button.tsx` (shadcn, `data-slot="button"`) | **Implementazione di riferimento**: già allineata sopra; la variante `default` è ink/paper via `--fluxy-btn-primary-*` (hover verde segnale esistente, invariato in Fase 3) | Diventa l'unica primitiva console: gli altri due wrapper vengono migrati/delegati qui mantenendo nomi pubblici/props dei call site |
| `app/components/ui.tsx` (`Button`/`Input` wrapper legacy, size sm/md/lg) | **Non toccata** (fuori perimetro `components/ui` in Fase 3) | Adapter che delega allo shadcn mappando `sm/md/lg` → `sm/default/lg`, oppure migrazione import pagina-per-pagina (Fase 4B, con screenshot) |
| `packages/ui/src/primitives/button.tsx` (SDK, token `--am-*`) | **Non toccata** (boundary package) | Decisione di ownership SDK separata: allineare solo via token `--am-*`↔ruoli di questo doc, senza fondere le API |

Stesso trattamento per `Input/Textarea ×2` e `Card/Panel/Section/.card` (audit #2/#3):
Fase 3 allinea token e classi base (`.card`, `Panel`, `Card`); la scelta dell'unica
superficie-sezione e la migrazione degli import sono Fase 4.

**Toast:** nessuno creato. Il feedback resta `ConsoleFeedback`/`Banner` esistenti
(persistente, con live-region) — un eventuale toast effimero è decisione Fase 4, non un token.
**Empty/Error/Skeleton:** solo token sopra; nessun restyle di contenuti/stati.

---

## 7. Mapping vecchio → nuovo (solo valori cambiati in Fase 3)

| Token/classe | Prima | Ora | File |
|---|---|---|---|
| `--display` | `clamp(3.25rem, 6vw, 5.5rem)` | `clamp(56px, 7vw, 88px)` | landing-c.module.css `.root` |
| `.display` | 400 / lh .96 / −0.035em | 500 / lh 1 / −0.02em | landing-c.module.css |
| `.h2` | `clamp(2rem,4vw,3.5rem)` 400 lh 1.02 | `clamp(28px,3.5vw,36px)` 500 lh 1.11 | landing-c.module.css |
| `.lead` | 17px / 1.56 | 18px / 1.5 (`--type-lead`) | landing-c.module.css |
| `.label` | tracking 0.08em | tracking 0.12em, lh 16px (`--type-label`) | landing-c.module.css |
| `.sectionLead` | lh 1.6 | lh 1.625 (`--type-body`) | landing-c.module.css |
| `:focus-visible` landing | `var(--accent)` solo sotto `.root` | `var(--brand-text)` sotto `.root` **e** `.chrome` | landing-c.module.css |
| `.btnPrimary` | solo `.root` (nuda sotto `.chrome` ❌ F-01), hover lift | `.root`+`.chrome`, hover fondo-step, active press | landing-c.module.css |
| `.menuPanel` | raggio 16px, ombra custom | raggio `--radius-overlay` 4px, `--shadow-overlay`; link interni `--radius-control` | landing-c.module.css |
| `--brand-text`, `--accent-text` (`globals.css`) | assenti (focus/testo usavano `--ring`/`--success`) | `#8f3600/#ffad7d`, `#166b3c/#4fd486` | globals.css light+dark |
| `--type-console-*`, `--type-meta`, `--type-mono-data`, `--console-panel-pad`, `--console-row-h`, `--radius-overlay` (globals) | assenti | vedi §2.2/§3 | globals.css `:root,.light` (ereditati da `.dark`) |
| `--type-h1/h2/lead/body/label`, `--section-y`, `--radius-control/overlay`, `--shadow-overlay` (dark in `.themeable`) | assenti | vedi §2.1/§3 | landing-c.module.css |
| `--text-tertiary` light | `#6f716c` (4,02:1 ❌) | `#595b57` (5,59:1 su ground) | globals.css |
| `--shadow-card` | `var(--shadow-1)` | `none` | globals.css light+dark |
| `--shadow-dropdown` | `var(--shadow-2)` | `0 8px 24px rgba(27,29,27,.12)` / dark `rgba(0,0,0,.45)` | globals.css light+dark |
| `.heading-h1..h4` | marketing `text-5xl/6xl`…`text-sm` | scala console 24/30 · 18/24 · 14/20 · 12/16 uppercase | globals.css |
| `.card` | `bg-white rounded-3xl p-6 shadow-sm` | `bg-surface-card rounded-sm p-4 border` (niente ombra) | globals.css |
| `.am-focus:focus-visible` | box-shadow indigo 25%, raggio 10px | outline `--brand-text` 2px | globals.css |
| `.fc-console :focus-visible` | outline `var(--ring)` | outline `var(--brand-text)` | globals.css |
| `.fc-console table thead` | 10px | 11px | globals.css |
| Tailwind `borderRadius.3xl` | `6px` | `2px` | tailwind.config.js (`2xl` resta 4px overlay) |
| Badge `success` testo / Alert `success` | `text-success` (3,42:1 / 2,68:1 ❌ light) | `text-[var(--accent-text)]` | components/ui/{badge,alert}.tsx |
| Alert icona warning light | `amber-600` (2,86:1 ❌) | `amber-700` (4,51:1) | components/ui/alert.tsx |
| SkeletonCard dark | hex `#1f2937/#020617` hardcoded | token `border-border bg-surface-card` | components/ui/SkeletonCard.tsx |
| Panel titolo | `text-sm` | `text-lg leading-6` (18/24) | components/ui/Panel.tsx |

**Invariati per misura (non toccati):** `--destructive` light `#b42318` e dark `#ff6b5e`
(5,35–6,74:1 testo, 5,03/4,67:1 su wash); warning amber in Badge/Alert (6,37:1 light,
10,39:1 dark); `--background/--foreground/--surface*` e i triplet `-rgb`; `--radius: 0.125rem`;
`--ring` (resta consumato da selection/accent-color e da utility esistenti — sweep Fase 4);
tutti i token `--am-*`/`--fluxy-*`/`--mkt-*`, i rescue dark e `#fc-marketing-root`.

---

## 8. Vincoli Fase 4 (da questo doc)

1. **Per-superficie, mai big-bang:** adottare i token `--type-*`/`--section-y`/`--console-*`
   e rimuovere rescue dark/classi legacy (`bg-white`, `text-slate-*`, `shadow-*`, raggi
   arbitrari) **insieme** al markup della singola superficie (audit struttura §6.2).
2. **Button ×3 / Input ×2 / Card-Panel-Section:** migrare secondo §6 — grammatica visiva
   unica già definita; nomi pubblici e props dei call site invariati o adattati con delega.
3. **Clamp marketing in console e pattern editoriali** (mono-label ≤1/sezione, una sola
   griglia spec, capitoli statici leggibili): Fase 4A/4B pagina per pagina, con screenshot.
4. **Skip-link primo in assoluto** (prima di BetaBanner/header nel root layout) richiede
   target route-aware (vedi §5 residuo).
5. **Regola `* { transition: 150ms }`** in globals: rivalutare con verifica visiva globale.
6. **Doppio significato di `--brand`** (arancio landing vs verde console): eventuale alias esplicito
   senza rompere Tailwind/`--fluxy-*`; prima di qualsiasi rinomina, aggiornare i 6 punti
   d'uso di `.root/.chrome/.themeable` e i consumatori dei token `-rgb`.
7. **Chat `--fluxy-*` e primitive `packages/ui`:** ritinteggiare solo sui ruoli di §1
   (bubble sent arancio = riempitivo, testo sopra solo ink/paper AA — oggi
   `--fluxy-bubble-sent-text: #fff` su `#ff6a1a` è 2,87:1: da correggere in Fase 4 chat,
   fuori perimetro Fase 3).
8. Verifiche Fase 3 eseguite: typecheck + lint mirato + build del dashboard e screenshot
   spot-check home/pricing light/dark con CTA header sotto `.chrome` e focus da tastiera
   (esiti nel report del subagent `design-system`).
