# 04a : Trust pubblica: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (pagina trust) · Direzione 1 «Alluminio e hairline» (`02-direzioni.md` §Direzione 1),
token Fase 3 (`03-tokens.md`), finding trust in `01-audit-landing.md` (CTA chrome già fissata in Fase 3,
copy onesta «What we do not claim» da preservare).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti di default,
niente card identiche ripetute, copy specifico senza «seamless/unleash/revolutionize», stati completi,
accessibilità, niente em dash nel copy nuovo o toccato).
Modalità landing: VARIANCE 7–8 / MOTION 4–6 / DENSITY 2–4. Nessun font/lib nuovo, nessuna logica,
routing, data fetching, auth, API o metadata SEO toccati; nomi pubblici dei componenti invariati.
Fatti intoccabili: «no SLA di default» senza MSA firmato, target scritto 99.9% solo per piani hosted a
pagamento con crediti solo secondo tabella MSA, «No SOC 2 letter, no pen-test PDF, no HIPAA BAA»,
envelope opzionali leggibili dall'operatore, modello che vede plaintext nel turno `invokeAgent`.
Nessun claim ammorbidito o rafforzato, nessun contenuto inventato (niente loghi, metriche, certificazioni).

## Obiettivo di pagina e azione primaria

Un buyer o security reviewer capisce in una scansione cosa FluxyChat hosted garantisce oggi e cosa no,
e dove andare per DPA, subprocessors, status e docs. **Una sola azione primaria per sezione, coerente
con quelle già presenti:** hero senza pulsante (meta onesta già presente), sezione documenti con link
testuali standalone a ≥44px (DPA resta il primo), chiusura con primaria «Read the DPA» già presente e
secondarie già presenti («For teams», «Pricing») degradate allo stesso trattamento secondario usato in
compare/pricing. Docs entra solo come riga secondaria con href esistente `HOSTED_PATHS.docs`, senza
nuova primaria. Verifica F-01: la CTA header (pill ink/paper sotto `.chrome`, fix Fase 3) è fuori dal
perimetro; va controllata da screenshot e corretta solo se regredisce qui.

## Gerarchia e contenuti reali per blocco (con provenienza)

1. **Hero (`app/trust/page.tsx:56-78`):** eyebrow «Trust / hosted beta», H1 «The honest version.»,
   lede con i fatti già scritti (open beta; nessun SLA azionabile senza MSA firmato; target scritto
   99.9% per piani hosted a pagamento, crediti solo per tabella MSA; nessuna lettera SOC 2, nessun
   PDF pen-test, nessun HIPAA BAA; SAML SSO hosted attivo di default per piani a pagamento, spento per
   progetti free; SSO/SCIM self-host invariato). Meta esistente: Hosted beta, No SOC 2, No BAA.
2. **Documenti, non badge (`page.tsx:80-98`, dati `LEGAL_LINKS`):** le sette voci già presenti con
   href da `HOSTED_PATHS` e nota esistente (DPA controller/processor; subprocessors Cloudflare, Vercel,
   Clerk, Stripe e LLM vendor attivati dall'utente; privacy policy and terms; status Worker `/health`,
   non SLO multi-regione; `security.txt`; incident rooms come scaffold war-room, non feed pubblico di
   postmortem; report illegal content DSA per share URL pubblici, non VLOP). Chiusura esistente:
   contatto `support@fluxychat.com`, «Not legal advice».
3. **Cifratura (`page.tsx:100-112`):** paragrafo esistente invariato nei fatti (TLS on the wire;
   envelope stanza opzionali con chiave avvolta dal Worker; chi può leggere i secret del Worker può
   scartare; `invokeAgent` vede plaintext in quel turno; non KMS del cliente, non zero-access stile
   Proton). Diventa tabella hairline a righe con gli stessi enunciati, senza nuove affermazioni.
4. **Cosa non dichiariamo (`page.tsx:114-128`):** le cinque voci esistenti invarianti (non helpdesk,
   CRM o social graph; non end-to-end encrypted, envelope opzionali e leggibili dall'operatore; non
   servizio HIPAA, demo sanitarie non sono HIPAA; non SLO multi-regione, numeri PoP/RTT sono di
   Cloudflare; non suite omnichannel finita, Bridges richiedono app vendor dell'utente). Diventano
   righe hairline «Claim / Stato» con gli stessi testi, senza ammorbidire.
5. **Chiusura (`page.tsx:130-147`):** eyebrow «Next», titolo «Read the contract before the brochure.»,
   frase esistente (parti da DPA e subprocessors, porta la tua review). Azioni esistenti: primaria
   «Read the DPA», secondarie «For teams» e «Pricing».

Montati davvero dalla pagina, oltre alla pagina stessa: `MarketingShell`
(`app/components/marketing-shell.tsx`, fuori perimetro di modifica). Nessun altro componente è montato
da `/trust`; le pagine linkate (`/dpa`, `/subprocessors`, `/status`, `/privacy-policy`, `/incident`,
`/report`) sono superfici separate e non si toccano in questa fase.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Gerarchia tipografica da token Fase 3, scoped solo trust:** oggi `pageTitle`/`pageH2`/`pageLede`
  usano clamp propri (fino a 6.4rem / 3.1rem) e eyebrow/meta sono a 11.2px. Le classi `page*` sono
  condivise con molte pagine pubbliche: non si toccano globalmente. Si aggiunge un wrapper
  `.trustPage` nel modulo CSS (solo `app/trust/page.tsx` lo monta, insieme a `pageNarrow` invariato) e
  si mappano titolo, H2, lead, label e meta sui token `--type-h1/h2/lead/label`, con minimo 12px.
- **Righe e tabelle hairline invece di prosa uniforme:** documenti come righe link e nota con link
  standalone a ≥44px (allineato a destra su desktop, stack su mobile); cifratura e «what we do not
  claim» come liste a righe hairline con label a sinistra e testo a destra, una riga per fatto già
  scritto. Nessun numero nuovo: 99.9% resta solo dove è già scritto.
- **Stati completi:** hover e focus-visible su link e summary (focus già globale sotto `.root` in
  `--brand-text` da Fase 3); target ≥44px per i controlli standalone (link documenti, azioni finali),
  eccezione solo per link inline nel testo corrente (email di contatto). Nel CTA finale resta una sola
  primaria («Read the DPA»); le altre due azioni già presenti diventano link testuali secondari.
- **Mobile senza overflow:** niente tabelle a scroll interno, niente `min-width` forzati; le righe
  impilano label sopra testo a ≤640px, testi a ≥12px, wrap pulito. La colonna resta `pageNarrow`.
- **Dark:** verifica da screenshot che la pagina resti leggibile in `.themeable`/dark come home,
  pricing e compare; nessun colore nuovo, solo token esistenti (`--brand-text` per gli accenti testuali).

## Verifiche previste

Screenshot prima e dopo (dev server dashboard porta libera 3115, mai 3109; spento a fine lavoro):
desktop 1440 e mobile 390, light e dark, fold e pagina intera, salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-trust\` e letti prima del report.
`typecheck` dashboard verde, lint mirato sui file toccati a 0 errori, `build` verde, grep em dash
sulle righe aggiunte pari a 0. Nessun commit (committa il coordinatore).
