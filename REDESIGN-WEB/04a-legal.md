# 04a : Pagine legali pubbliche: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (legali pubbliche) · Direzione 1 «Alluminio e hairline» (`02-direzioni.md`
§Direzione 1), token Fase 3 (`03-tokens.md`), audit legali in `01-audit-landing.md` (F-06, F-15)
e classificazione route in `01-audit-struttura.md` §1.1, precedente `04a-trust.md` (wrapper
scoped, righe hairline, nessuna dichiarazione di conformità nuova).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti
viola/blu di default, niente card identiche ripetute, copy specifico, stati completi,
accessibilità, niente em dash nel copy nuovo o toccato).
Modalità landing: VARIANCE 7-8 / MOTION 4-6 / DENSITY 2-4. Nessuna logica, routing, data
fetching, auth, API o metadata SEO toccati; nomi pubblici dei componenti invariati.
**Testi legali: solo presentazione.** Nessuna sostanza, data, clausola o elenco di
subprocessors viene riscritto come fatto: cambiano tipografia, colonne, tabella, ancore,
spaziature. Nessun claim nuovo (niente certificazioni, pen test o BAA dichiarati come
posseduti). Le intestazioni di colonna della tabella subprocessors usano i nomi dati già
presenti nel codice (`name`/`role` in `@/lib/privacy-legal-copy`), nessun testo legale nuovo.

## Scope verificato nel codice (correzione rispetto al brief)

Il brief elenca `/subprocessors`, `/dpa`, `/privacy`, `/security`, `/terms` come legali
pubbliche. La verifica dei mount reali dice altro, e governa questo contract:

- **Pubbliche vere** (`lib/public-site-paths.ts:19-22`, test in
  `lib/public-site-paths.test.ts` e `lib/is-marketing-route.test.ts`): `/subprocessors`,
  `/dpa`, `/terms`, `/privacy-policy`. Tutte e quattro montano `MarketingShell`
  (`app/components/marketing-shell.tsx:16-27`: `.root` + `.themeable` + `main.page` +
  footer), sistema Direction C con token Fase 3. Sono il perimetro di questa fase.
  La `/privacy` del brief corrisponde alla pubblica `/privacy-policy`
  (`HOSTED_PATHS.privacyPolicy`, `lib/hosted-product.ts:88`): titolo, meta e H1 sono
  «Privacy policy», e il suo link inline `/privacy` punta allo strumento console.
- **Non pubbliche, escluse dalla Fase 4A**: `app/privacy/page.tsx` e
  `app/security/page.tsx` montano `ConsoleShell` con `ConsolePageHeader`, sono
  `"use client"`, usano JWT di sessione e data fetching (`/privacy`: export/erasure GDPR;
  `/security`: checklist token encryption con fetch al Worker). `isPublicSitePath("/privacy")`
  e `isPublicSitePath("/security")` sono `false` (commento esplicito in
  `public-site-paths.ts:4`: «Console tools stay off this list»). Il modulo CSS landing
  (`.root`/`.themeable`) non governa la console (`.fc-console`), quindi un wrapper
  `.legalPage` del modulo landing non si applica lì per costruzione. Ritinteggiarle qui
  mescolerebbe la Fase 4B console nella 4A pubblica e richiederebbe auth per gli screenshot.
  Residuo per il coordinatore (§Residui): se servono, sono un incarico 4B separato.
- L'obiettivo «sicurezza dichiarata senza claim» per una eventuale pagina security pubblica
  è coperto dove oggi vive davvero in pubblico: clausola Security del DPA («This is not a
  SOC 2 report», `app/dpa/page.tsx:45-51`), link `security.txt` in subprocessors e DPA, e la
  pagina `/trust` già rifatta in Fase 4A. Nessuna nuova pagina o certificazione viene creata.

## Obiettivo per pagina e azione primaria

Tutte e quattro le pagine sono **solo consultive**: un revisore (legale, DPO, buyer security)
trova in una scansione cosa raccogliamo, chi tratta i dati, quali diritti esistono, e legge
termini e DPA senza attrito. **Nessuna azione primaria nuova su nessuna pagina**, perché
nessuna pagina ne ha una standalone oggi: solo link inline nel testo corrente (DPA, privacy,
subprocessors, terms, pricing, email, security.txt). Quei link esistenti vengono presentati
in `--brand-text` AA con underline, focus-visible completo; l'eccezione target ≥44px vale
solo per controlli standalone (precedente `04a-trust.md`), qui assenti. Nessun bottone
inventato su documenti legali.

1. **`/subprocessors`**: in una scansione, chi sono i subprocessors e quando entrano
   (Clerk/Stripe/LLM opzionali, self-host come uscita). Azione primaria: nessuna, consultiva.
2. **`/dpa`**: in una scansione, ruoli controller/processor, materia, istruzioni, retention,
   trasferimenti, durata, responsabilità, e il limite scritto «not a SOC 2 report».
   Azione primaria: nessuna, consultiva.
3. **`/privacy-policy`**: in una scansione, cosa viene conservato, retention di default,
   elenco sommario dei processors, e dove stanno export/delete (console `/privacy`, JWT).
   Azione primaria: nessuna, consultiva.
4. **`/terms`**: in una scansione, beta aperta, promozioni dei piani come quote e non SLA,
   usi vietati, sospensione, rinvii a DPA e privacy. Azione primaria: nessuna, consultiva.

## Gerarchia e contenuti reali per blocco (con provenienza)

1. **Subprocessors (`app/subprocessors/page.tsx:16-47`)**: H1 «Subprocessors»; paragrafo
   introduttivo esistente (processors hosted; self-host su Cloudflare per evitare Clerk,
   Stripe o il percorso LLM; DPA standard linkato `/dpa`; PDF firmato con clausole custom
   solo con MSA scritto). Elenco: righe da `SUB_PROCESSORS`
   (`lib/privacy-legal-copy.ts:16-37`: Cloudflare, Clerk, Stripe,
   OpenAI / Anthropic (or your gateway), OpenCode Zen) più riga hardcoded Vercel
   (`page.tsx:33-38`). Chiusura: contatto security via `security.txt` linkato.
2. **DPA (`app/dpa/page.tsx:15-89`)**: H1 «Data processing addendum»; paragrafo iniziale con
   data efficace esistente «Effective 7 September 2026», standard DPA, stampa/salvataggio,
   PDF solo con MSA, beta aperta e self-host. Dieci clausole numerate esistenti (Roles,
   Subject matter, Instructions, Subprocessors, Security, Assistance, Retention,
   International transfers, Term, Liability) con i link inline già presenti
   (`/subprocessors`, `security.txt`, `terms`). Chiusura: email supporto e link
   `/privacy-policy`.
3. **Privacy policy (`app/privacy-policy/page.tsx:16-60`)**: H1 «Privacy policy»; riga meta
   esistente «Last updated {PRIVACY_UPDATED}. Public policy for hosted cloud.»
   (`PRIVACY_UPDATED` = «September 2026», `privacy-legal-copy.ts:6`). Due paragrafi esistenti
   (controller dei contenuti chat dell'app; export/delete in console `/privacy` con JWT;
   link DPA e subprocessors). H2 «Default retention» con elenco da `RETENTION_DEFAULTS`
   (`lib/privacy-legal-copy.ts:8-14`). H2 «Processors (summary)» con elenco da
   `SUB_PROCESSORS`. Nessuna data nuova.
4. **Terms (`app/terms/page.tsx:15-56`)**: H1 «Terms of service»; riga iniziale esistente
   «Effective 7 September 2026. Hosted FluxyChat only.» Cinque paragrafi esistenti (definizione
   room layer e beta, usi vietati e diritti sui contenuti, piani self-serve con link
   `/pricing` e righe piano come quote non SLA, modifiche/sospensione con link DPA e
   `/privacy-policy`, contatto email).

Montati davvero dalle quattro pagine, oltre alle pagine stesse: `MarketingShell` e, tramite
lei, header/footer/skip-link/motion del sistema landing (fuori perimetro di modifica; la CTA
header sotto `.chrome` è il fix Fase 3 e va solo verificata da screenshot).

## Interventi previsti (da validare con screenshot prima/dopo, desktop 1440 e mobile 390, light e dark)

- **Colonna di lettura e scala Fase 3, wrapper scoped `.legalPage`**: oggi le quattro pagine
  usano utility Tailwind generiche (`text-sm`, `text-muted-foreground`, card con ombra) e
  l'H1 è governato dal clamp globale `.page h1` del modulo (audit F-15). Fix stile trust:
  `MarketingShell` riceve `pageNarrow` + nuovo wrapper `.legalPage` (solo queste pagine lo
  montano); gli H1 esistenti ricevono la classe `pageTitle` e sono mappati con
  `main.legalPage h1.pageTitle` su `--type-h1`, prima verifica nel codice fatta: nessuna
  delle quattro aveva `h1.pageTitle`, la classe viene aggiunta come presentazione.
  Colonna interna a 68ch; meta esistente (Effective / Last updated) in riga sobria mono 12px
  senza date inventate e senza duplicare la data; corpo a `--type-body` 16px (non più 14px
  grigio), paragrafo introduttivo a `--type-lead`; H2 privacy su scala
  `--type-h2`. Gli spezzamenti di paragrafo sono solo separazioni dopo la frase data già
  presente (DPA), testo invariato.
- **Subprocessors come tabella**: l'elenco a card diventa tabella hairline (header 12px da
  `--type-label`, allineamento sinistro sensato: nome in ink 500, ruolo in ink-2), righe da
  `SUB_PROCESSORS` più Vercel invariata. Su mobile ≤640px la tabella si impila per riga con
  etichetta per cella (`data-label` Name/Role), `thead` nascosto, nessuna `min-width`,
  nessun scroll orizzontale di pagina.
- **Righe hairline altrove**: retention e processors summary della privacy diventano righe
  `dt/dd` hairline (etichetta esistente con punto, dettaglio esistente); clausole DPA restano
  lista numerata semantica con marker in `--brand-text`, righe separate da hairline, lead-in
  in ink; paragrafi Terms in prosa a 16px con ritmo costante, nessuna intestazione inventata.
- **Ancore senza copy nuovo**: `id` slug derivati dalle etichette esistenti sulle clausole
  DPA e sugli H2 privacy (deep link riusabili, nessun indice visibile perché richiederebbe
  testo nuovo su documento legale).
- **Link, focus, target**: link inline esistenti senza classi utility, resi da
  `.legalPage a` in `--brand-text` AA (light 6,34:1, dark 10,33:1 da Fase 3) con underline;
  focus-visible scoped in `--brand-text` (oltre al globale `.root` Fase 3); nessun controllo
  standalone presente, quindi nessuna deroga target da introdurre. Skip-link già in
  `MarketingShell`.
- **Dark reale**: solo token esistenti (`--ink`, `--ink-2`, `--rule`, `--brand-text`, `--panel`)
  via `.themeable`; verifica da screenshot su tutte e quattro le pagine in dark, non assunta
  dal codice.

## Residui segnalati, non corretti (da far rivedere a utente/legale)

Nessuno di questi è un refuso di formattazione correggibile in silenzio: toccarli cambierebbe
fatti legali o sostanza, quindi restano identici e vengono segnalati.

1. **Nome variabile ambiente in copy pubblica**: la riga Clerk di `SUB_PROCESSORS`
   (`lib/privacy-legal-copy.ts:23`) mostra la parentetica con il nome della variabile
   pubblica Clerk su `/subprocessors` e nel sommario privacy. È il finding F-06 dell'audit:
   credibilità e manutenzione peggiorano, ma è anche il qualificatore fattuale dell'opzionalità
   Clerk. Decisione utente/legale, non di presentazione.
2. **Riga OpenCode Zen**: «Optional demo model in the docs curl. Not an SLA. Production should
   set llmBaseUrl and a key you control.» (`privacy-legal-copy.ts:34-36`) usa lessico da docs
   interni dentro un elenco legale pubblico. Segnalata a prodotto/legale, invariata.
3. **Elenchi subprocessors divergenti tra pagine**: `/subprocessors` aggiunge Vercel hardcoded
   (`page.tsx:33-38`); il sommario processors di `/privacy-policy` e la sezione console
   derivano solo `SUB_PROCESSORS` (senza Vercel). Unificare significherebbe aggiungere o
   togliere un processor da un documento legale come fatto: non fatto qui.
4. **Rotte GDPR nominate in modo incoerente**: il DPA cita `GET /gdpr/export`
   (`app/dpa/page.tsx:54`); la console privacy chiama `/api/gdpr/export` per l'export e
   `/gdpr/delete` per l'erasure. Solo segnalazione a prodotto, nessuna correzione testuale.
5. **Link privacy verso console**: in `/privacy-policy` il testo link `/privacy` porta alla
   console con JWT (la stessa frase lo dichiara). Comportamento esistente conservato.
6. **Scope console**: `app/privacy/page.tsx` e `app/security/page.tsx` sono console autenticate
   e client, non legali pubbliche. Se il coordinatore le voleva incluse, serve incarico Fase
   4B separato con screenshot autenticati; qui non sono toccate.

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a fine
lavoro): desktop 1440 e mobile 390, light e dark, per ciascuna pagina pubblica toccata,
salvati in `%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-legal\` e letti
prima del report. `typecheck` dashboard con heap 8192 verde, lint mirato sui file toccati a
0 errori, `build` dashboard verde, grep em dash sulle righe aggiunte pari a 0. Nessun commit
(committa il coordinatore).
