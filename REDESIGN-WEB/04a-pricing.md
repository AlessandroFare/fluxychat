# 04a : Pricing pubblica: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (pagina pricing) · Direzione 1 «Alluminio e hairline» (`02-direzioni.md` §Direzione 1),
token Fase 3 (`03-tokens.md`), finding F-01/F-13 (`01-audit-landing.md`).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti di default,
niente badge inventati, copy specifica, stati completi, niente em dash nel copy nuovo o toccato).
Modalità landing: VARIANCE 7–8 / MOTION 4–6 / DENSITY 2–4. Nessun font/lib nuovo, nessuna logica
(checkout/billing, Stripe), routing, data fetching, auth, API o metadata SEO toccati; nomi pubblici
dei componenti invariati. Prezzi, nomi piani, limiti e link esistenti restano quelli veri già in pagina.

## Obiettivo di pagina e azione primaria

La pagina deve far confrontare Free, Starter e Pro in una scansione sola e portare alla creazione
dell'account gratuito. **Una sola azione primaria per sezione:** «Create free account»
(`HOSTED_COPY.startFree`, href esistente `startHref`: sign-up se Clerk è configurato, altrimenti
get-started) in hero, nelle card piano e nella CTA finale. **Azioni secondarie solo se già presenti:**
«Talk to sales» (mailto esistente) in hero, link «Full parity table» nella nota piani, «Read the
quickstart» (docs) nella CTA finale. La tabella di confronto e le FAQ non hanno CTA: si leggono.

Verifica F-01: la CTA header (pill ink/paper sotto `.chrome`, fix Fase 3) è fuori dal perimetro di
modifica; va controllata da screenshot e corretta solo se regredisce qui.

## Gerarchia e contenuti reali per blocco (con provenienza)

1. **Hero prezzi (`app/pricing/page.tsx:137-167`):** eyebrow «Pricing / open beta», H1 «Pay for the
   room, not the seats.», lede con i fatti veri già scritti (Free weekend plan con `pk_` nel browser
   e nessuna carta; Starter $20/mo oltre 200k messaggi persistiti; Pro $50/mo; stesso volume a
   $399/mo su Stream Start; cursori e presence non contano come messaggi; gli invoke non sono seat).
   Meta laterale: Hosted beta, SDK pin versions, Self-host MIT.
2. **Piani (`page.tsx:169-201`, dati `lib/plan-catalog.ts` via `landingPlanEntries`):** Free $0/mo,
   Starter $20/mo, Pro $50/mo con limiti generati da `formatNumber` (200k/500k/5M messaggi, invoke e
   webhook) e bullet del catalogo. Starter ha già il pin «Most teams start here» e fondo featured:
   si riusa, non se ne inventa un altro. Sopra la griglia, due note esistenti: quote e cosa non conta
   come messaggio (messaggi persistiti e `client_event`; non `presence_patch`; beta, pin SDK), e il
   confronto esterno a 10K MAU (Stream Start $399/mo, Ably Pro da $290/mo, FluxyChat Pro $50/mo) con
   link alla parity table di `/compare`. Sotto la griglia: limiti più alti via email, niente SAML su
   hosted, self-host MIT sullo stesso SDK.
3. **Confronto e limiti (`page.tsx:203-232`):** tabella «Every feature, every plan» con righe derivate
   dal catalogo (messaggi, invoke, webhook, room ids illimitati, progetti e seat a 1, SDK, moduli,
   webhook firmati, GDPR export, supporto, SSO non disponibile su hosted, audit logs).
4. **Incluso nel kernel (`page.tsx:234-274`):** sei voci già scritte (Workers, cifratura, agenti sulla
   timeline, adapter, console operatore, sync real-time). Contenuto invariato.
5. **FAQ (`page.tsx:276-291`, testi `PRICING_FAQ` in `lib/marketing-landing.ts:73-114`):** dieci
   `<details>` nativi esistenti (cifratura, seat vs invoke, quote, cosa conta come messaggio, piano
   maker, beta, self-host). Testi invariati.
6. **CTA finale (`page.tsx:293-310`):** «Build for free this weekend.», nessuna carta, beta con pin
   SDK, docs come specifica. Primaria account gratuito, secondaria quickstart.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Gerarchia tipografica da token Fase 3, scoped solo pricing:** oggi `pageTitle`/`pageH2`/`pageLede`
  usano clamp propri (fino a 6.4rem / 3.1rem) e le label mono sono a 11.2–11.5px. Le classi `page*`
  sono condivise con molte pagine pubbliche: non si toccano globalmente. Si aggiunge un wrapper
  `.pricingPage` nel modulo CSS (solo `app/pricing/page.tsx` lo monta) e si mappano titolo, H2, lead
  e label sui token `--type-h1/h2/lead/label` già definiti in `.root`, con ogni testo a 12px minimo.
- **Piano consigliato:** si tiene il pin esistente; differenziazione solo con token (fondo featured
  esistente, eventuale hairline più ferma, CTA primaria già presente solo su Starter).
- **Tabella leggibile:** numeri a cifre tabulari e colonne piano allineate a destra; su mobile niente
  scroll orizzontale interno (via `min-width`, wrap pulito, padding ridotto, minimo 12px).
- **Stati completi:** hover/focus-visible su controlli e summary FAQ (focus già globale sotto
  `.root`); target già a 48px sui bottoni (`.btn`), da verificare a screenshot; CTA delle card piano
  allineate in basso. Il link alla parity perde la classe Tailwind `text-brand` (in `globals.css`
  `--brand` è il verde console, ruolo ambiguo qui): resta il trattamento link di `.pageBody`.
- **Dark:** verifica da screenshot che la pagina resti leggibile in `.themeable`/dark come la home.
- **Non si tocca** il catalogo piani: i bullet che ripetono i limiti (finding F-13) sono condivisi con
  la home; la duplicazione resta documentata come residuo, non si filtra per stringa.

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a fine lavoro):
desktop 1440 e mobile 390, light e dark, fold e pagina intera, salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-pricing\` e letti prima del report.
`typecheck` dashboard verde, lint mirato sui file toccati a 0 errori, `build` verde, grep em dash
sulle righe aggiunte pari a 0. Nessun commit (committa il coordinatore).
