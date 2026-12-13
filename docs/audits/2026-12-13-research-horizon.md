# Ricerca orizzonte 2026-12-13: pricing, demand, enterprise, prodotto

Quattro piste in parallelo (pricing e posizionamento competitor, demand signal da GitHub
issue e forum dev, requisiti enterprise e compliance 2027-2029, orizzonte prodotto e
tecnologia mesi/anni). Questo documento sintetizza le quattro piste e aggiorna lo stato
della ricerca del 2026-12-10 (`2026-12-10-market-research.md`, gap G1-G10) alla luce del
codice verificato il 2026-12-13. La roadmap (`2026-12-08-roadmap.md`) riceve in coda le
voci per orizzonte; questo documento ne e la base di evidenza.

**Limiti delle fonti, comuni:** Reddit non accessibile (HTTP 403 in probe, zero citazioni
da li in entrambe le piste che lo hanno tentato). La ricerca web generica ha restituito
errore HTTP 402 in due piste: le citazioni vengono da fetch diretti su URL ufficiali e da
API pubbliche (GitHub REST senza token, HN Algolia). I numeri dei vendor (SLA, MAU,
quote citate in home) sono claim dei vendor, etichettati come tali, mai misure
indipendenti. I prezzi sono quelli visibili ai fetch di dicembre 2026; fasce dietro
selettori dinamici (Ably 10K MAU, Stream 27K/50K MAU) sono registrate come non viste,
mai stimate. Per le norme si cita la fonte ufficiale fetchata; dove il fetch e fallito
(EUR-Lex integrale, pagina AICPA SOC 2, pagina Commissione specifica EAA) il limite e
dichiarato nella pista enterprise e va richiuso con lettura integrale prima di trattative
reali.

## 1. Stato dei gap G1-G10 al 2026-12-13 (verificato nel repo)

La colonna "noi oggi" della ricerca del 2026-12-10 e indietro rispetto al codice su
diversi punti. Stato ricontrollato file per file in questa fase:

- **G1 guardrail costi: parzialmente chiuso.** Esistono pagina pubblica
  `apps/docs/content/docs/learn/limits-and-costs.mdx` (limiti in codice, limiti
  piattaforma Cloudflare, sezione budget e kill-switch agenti, checklist anti-runaway),
  budget invoke anti-runaway per stanza con test (`agent-budget.js`, `agent-budget.test.js`)
  e kill-switch per agente (`agent-kill-switch.js`, migrazione `0266_agent_disabled.sql`).
  Resta aperto: nessun budget pubblico su alarm loop e row-reads D1 equivalente al budget
  invoke; `getAlarm()` prima di schedulare non e una guardia generale in produzione.
- **G2 Trust OS-lite: parzialmente chiuso.** Kill-switch per agente in codice e testato;
  audit export a livello route con verificatore offline esiste (`verify-audit-export.mjs`).
  Resta aperto: prova che l'export copra le decisioni HITL come evidenza (chi, modello,
  policy version, esito, motivazione), retention configurabile oltre i 90 giorni attuali
  degli audit events, versioning prompt/config con rollback come prodotto documentato.
- **G3 superficie coding-agent: chiuso sul perimetro dichiarato, aperto il dettaglio.**
  `SKILL.md` esiste in root, in `skills/fluxychat/` e pubblicato in
  `apps/dashboard/public/SKILL.md`. Resta aperto il dettaglio di sessione viva (sezione 3).
- **G4 gate enterprise: aperto.** SAML e in codice ma hosted resta spento: la pagina
  pricing dice "Unavailable on hosted" su Free, Starter e Pro
  (`apps/dashboard/app/pricing/page.tsx:82`). Nessuno SLA scritto con numeri (solo MSA).
  Status page: configurazione Upptime e componente storico presenti
  (`app/status/status-history.tsx`, snapshot health della migrazione `0268`), ma la DNS
  pubblica e un passo manuale dichiarato incompleto nelle docs operative. Nessun pen test
  summary pubblicato, coerentemente con la checklist in roadmap.
- **G5 SOC 2: solo piano.** Nessuna attestazione; il piano in roadmap resta la base.
  Range ereditato 6-15 mesi e 12-100k USD piu piattaforma, non ri-verificato con fonte
  primaria in questa fase (pagine AICPA e guide tentate: 404/403).
- **G6 AI data use e residenza: aperto, con aggravante documentale.** DPA hosted esiste
  (efficace 7 settembre 2026, dichiara "Cloudflare and Vercel may process outside the
  EEA"), ma non esiste una pagina unica AI data use. Lista subprocessor in due fonti
  (array in `privacy-legal-copy.ts` piu riga Vercel hardcoded in
  `app/subprocessors/page.tsx`), nome di variabile ambiente esposto nella riga Clerk
  (`privacy-legal-copy.ts:23`, verificato), OpenCode Zen in lista produzione ma descritto
  come demo (riga 34, verificato). Residenza: jurisdiction EU solo Durable Objects e solo
  self-host; D1 la imposta solo alla creazione e oggi non e pinnata; R2, dashboard, auth,
  billing e LLM non sono mappati per componente in una scheda pubblica.
- **G7 primitivi agente-partecipante: parziale.** Agenti in stanza, presence e HITL ci
  sono; routing alla giusta istanza come garanzia pubblica e `spawn`/`observe` come API
  di prodotto no. A2A esiste nel worker (`a2a-worker.js`, route `/a2a/*`) come spike da
  qualificare, non come compatibilita dichiarata.
- **G8 migrazione da Pusher: chiuso in ingresso, aperto in uscita.** La guida
  `guides/migrate-from-pusher.mdx` esiste ed e completa in ingresso; manca la sezione
  simmetrica di exit da FluxyChat (export, formati, cosa si perde).
- **G9 SLO per verticale: aperto.** Status history e semantica di replay esistono in
  codice e test; le pagine SLO numerate per verticale (ordinamento, reconnect, budget
  latenza e costo) non esistono.
- **G10 threat model E2EE: scritto, ma incoerente con il codice.** La pagina
  `guides/security/threat-model.mdx` dice "does not claim client-side E2EE" e a un punto
  "Client-side confidential rooms are not available today", mentre descrive subito dopo
  un flusso confidenziale client-side sperimentale presente in codice (6 moduli in
  `packages/core/src/confidential-*.ts`, pairing, rotazione epoche, allegati cifrati,
  rifiuto agenti e MCP con test). Va preso una decisione di claim-level e allineata la
  pagina prima di qualsiasi altra frase pubblica sulle stanze confidenziali.

Residui interni ereditati dal gate di redesign (`REDESIGN-WEB/05-gate.md`), ancora aperti
e da registrare come debito, non come nuove scoperte: primitive legacy in
`app/components/ui.tsx`, voci nav locked non focalizzabili, mobile nav senza focus trap,
interno palette slate, bubble sent bianco su arancio a 2,87:1, demo con bottoni inerti,
motori canvas/mappe/player intatti per contratto, pulizia globale del modulo landing.

## 2. Pricing e posizionamento (pista 1)

Baseline FluxyChat da `apps/dashboard/lib/plan-catalog.ts`: Free 0 dollari (200k messaggi
persistiti/mese, 5k invokes), Starter 20 (500k, 10k), Pro 50 (5M, 100k), Team 99 (20M,
200k), Growth da 199, Business da 699, Enterprise Custom. Meter separati per agent invoke
e webhook deliveries; nessun meter MAU.

Fatti fetchati sulle pagine pricing ufficiali a dicembre 2026:

- Ably: MAU con feature illimitate per piano. Free 0 (500 MAU), Pro 29 dollari/mese
  billed annually (1K MAU), Business 349 billed annually (1K MAU, con SOC 2 report,
  HIPAA BAA e audit log 90 giorni gia a questo tier), Enterprise Custom. SAML/SCIM solo
  Enterprise. Fair Usage Policy senza numeri pubblici e senza charge retroattivi.
- Pusher Channels: messaggi/giorno piu concorrenti. Startup 49 (1M messaggi/giorno,
  500 concorrenti), Pro 99, Business 299, Growth 699, Growth Plus 1.199. Support Priority
  da 3.000/mese.
- Liveblocks: crediti mensili con reset senza rollover. Pro 30 (o 25 annuale), Team da
  600, Enterprise Custom. Meter per minuti-room (solo con 2+ partecipanti), commenti,
  storage. SAML incluso da Team; SOC 2 report su Team solo annuale.
- Stream Chat: MAU piu concorrenti con overage per cinque dimensioni. Start 399 annuale
  (499 mensile) a 10K MAU, Elevate 599 annuale, Enterprise Contact Sales con 99,999% SLA.
- Sendbird Chat: MAU con tetto concorrenti al 5% della MAU, messaggi illimitati,
  retention 6 mesi. Starter 5K 349 annuale, Pro 5K 499 annuale, Enterprise Custom.
- PubNub: MAU piu transactions incluse (3.000 per MAU), concorrenti illimitati, nessun
  fee per messaggio. Intro 25 (500 MAU), Growth 98 (1.000 MAU, rinominato da Starter con
  prezzo invariato dichiarato), Pro Custom con 99,999% SLA e SAML.
- Supabase Realtime dentro il piano piattaforma: Pro da 25, Team da 599; 500 concorrenti
  inclusi poi 10 dollari per mille, 5M messaggi inclusi poi 2,50 per milione. Spend cap
  attivi di default su Pro (testo FAQ fetchato).
- Convex: 25 per developer Professional; Business ed Enterprise da 2.500/mese minimum,
  prezzi risorsa regionali con moltiplicatore 1.3x fuori US East (claim fetchato).
  BYOC "Soon" solo al tier alto.
- PartyKit: home con banner di shutdown hosted (date 16 e 23 ottobre 2026 stampate in
  pagina) e piano Commercial "Free* se deploy sul tuo account Cloudflare". Cloudflare DO
  (docs fetchate): 1M richieste incluse poi 0,15 per milione, duration e storage SQLite
  con quote e overage pubblici, spending limit nativo per account; fatturazione storage
  partita a gennaio 2026.

Lettura derivabile solo dalla tabella:

1. Nessun competitor fetchato prezza il messaggio persistito come metrica primaria.
   Dominano MAU (Ably, Stream, Sendbird, PubNub), messaggi/giorno piu concorrenti
   (Pusher), crediti piu minuti-room (Liveblocks), risorse (Convex, Supabase).
2. Il cluster entry self-serve osservato sta tra 20 e 49 dollari (noi 20, PubNub 25,
   Ably 29, Liveblocks 30, Pusher 49). Nessun vantaggio da corsa al ribasso: il prezzo
   non e oggi il problema, lo e la completezza del gate enterprise sulla stessa pagina.
3. Il quadrante "superficie agenti alta, entry basso" e vuoto nelle pagine lette: nessun
   fetchato vende un meter separato per agent invoke. Liveblocks conta gli agenti nei
   minuti-room insieme agli umani.
4. La prevedibilita e il prodotto: Ably senza numeri fair-use, PubNub con concorrenti
   illimitati, Supabase con spend cap default-on, Liveblocks con crediti come tetto,
   Cloudflare con spending limit nativo. Quattro meccanismi fetchati per la stessa
   promessa.
5. Enterprise e ovunque Custom o Contact Sales senza stime, con tre ancoraggi numerici:
   Convex 2.500/mese minimum, Pusher Growth Plus 1.199/mese, Liveblocks Team da 600.

Due correzioni puntuali verificate nel repo: la riga compare "Ably Pro from $290/mo" a
10K MAU in `pricing/page.tsx:183` non e verificabile dal fetch odierno (il prezzo 10K e
dietro calcolatore dinamico) e va corretta o resa verificabile; `chat-pricing-per-mau-vs-messages.ts:23`
riporta la stessa riga. Gate che i competitor vendono e noi oggi non vendiamo come
self-serve: SAML/SCIM accendibile, SLA pubblico con numeri, audit log con retention per
piano, report SOC 2 scaricabile, BAA come add-on, spend cap di default con proiezione
fine mese, retention messaggi venduta per piano, vincoli regionali come gate, supporto a
livelli con tempi numerici.

## 3. Demand signal: cosa e nuovo rispetto al 2026-12-10 (pista 2)

Metodo: GitHub REST API senza token su 8 repo (1.171 elementi grezzi, 328 filtrati con
segnale, 126 negli ultimi 365 giorni; criterio: reazioni +1 per 2 piu commenti per 0,5),
HN Algolia 9 query, Reddit 403 quindi nessuna citazione. Repo sotto soglia di affidabilita
della skill (liveblocks 1 filtrata, pusher-js 4) citati solo come aneddoti. Titoli issue
citati verbatim con URL nella pista; qui si riportano i cluster e le issue determinanti.

- **C1 Replay completo dopo recovery (tema noto, dettaglio nuovo).** Ignored demand:
  "Extending state recovery into full message replay" (socket.io #4697, +1=11).
  Correlati: connessioni lunghe che perdono lo state recovery (#5282), SSE catch-up che
  perde chunk (Electric #4835), RN in background che si ferma (Electric #4116). Noi:
  `lastSeq` e replay su reconnect esistono, manca la garanzia pubblica di replay completo
  con finestra dichiarata e un crash-test pubblico (kill a meta stream, background RN,
  lunga pausa). Orizzonte mesi.
- **C2 Auth della sessione viva (nuovo come cluster).** "Periodic reauthentication"
  ignorata da anni (hocuspocus #752, +1=12), `clientId mismatch` su upgrade/signed-out
  (Ably #1600, #1458), credenziali cross-origin rotte nel Go runtime (CopilotKit #8682),
  flaw di auth MCP raccontata su HN il 2026-12-03 ("A common flaw in MCP server
  authentication may allow account takeovers"). Noi: refresh documentato (access 1 ora,
  refresh 30 giorni con rotazione) ma l'esempio CopilotKit del repo dichiara "No token
  refresh. When the JWT expires, runs start failing" (README righe 131-132, verificato
  dalla pista). Resta da nominare in docs: upgrade anonimo-autenticato, sign-out e
  revoca a meta run. Orizzonte settimane.
- **C3 Lifecycle Next.js/SSR (nuovo, specifico).** Connessioni duplicate in dev
  (Ably #1779), connect dal server nonostante `use client` (#1742), detach mancato su
  unmount (#1594, #1795). Noi: nessun guard anti-doppia-connessione documentato a livello
  provider nella verifica rapida. Solo se i pilot Next segnalano duplicati: prima test
  StrictMode/SSR e nota docs, poi eventuale guard. Orizzonte mesi a evidenza.
- **C4 Portabilita fuori da Durable Objects hosted (segnala domanda, non requisito).**
  HN 2026-07-09 "Why we're moving off Cloudflare Durable Objects" (59 punti), HN
  2026-08-05 "Celld: Self-hosted, distributed Durable Objects" (286 punti), piu Durable
  Actors e DO open source per Postgres (ottobre e settembre 2026). Lettura della pista:
  interesse per alternative self-hosted come segnale di posizionamento, non prova che i
  nostri utenti la chiedano. Mossa: pagina exit/portabilita onesta. Orizzonte mesi.
- **C5 Dettaglio eventi AG-UI (nuovo nel dettaglio operativo).** Bug nominali su
  TOOL_CALL_ARGS senza TOOL_CALL_START su resume con id riusato (AG-UI #3599), tally che
  si resetta (AG-UI #3504), prompt caching rotto da context transitorio (#3506), run
  fallito riportato come `stream_ended` invece di `stream_errored` (CopilotKit #8257).
  Noi: replay run-addressed e finalizzazione dei run ripresi esistono; non e emerso un
  test di conformance sugli eventi per questi quattro casi. Checklist settimane, ricetta
  human-handoff mesi a evidenza dai pilot.
- **C6 Standard Schema e tipi payload (piccolo).** socket.io #5512, Ably #1030. Bassa
  priorita, mesi, solo per payload custom e argomenti tool se arriva domanda.
- **C7 Futuro del vendor e costo di uscita.** "[Discussion] Future of Electric after
  Databricks?" (+1=8, zero commenti: ansia, non prova di mercato). Guida in ingresso
  presente, uscita simmetrica assente. Settimane per la sezione exit.
- **C8 Bill shock DO (noto, stessa storia HN 2026-04-16 ritrovata, nessuna storia nuova
  in questa run).** Il rafforzamento e solo lato portabilita (C4). Budget invoke esiste;
  budget su alarm e row-reads no.
- **C9 E2EE con agenti AI (noto, aperto come prodotto).** Tre storie HN su chat AI
  cifrata; la tensione agenti-in-chiaro contro E2EE non risulta risolta dal mercato.
  Posizione corretta gia scritta: threat model a livelli, nessuna feature senza disegno
  chiavi approvato. Anni o design partner.

## 4. Enterprise e compliance: cosa cambia davvero (pista 3)

Stato di partenza onesto, invariato: nessuna attestazione SOC 2, nessun BAA firmabile,
nessun pen test pubblicato. La novita con data che sposta il piano e la timeline AI Act.

**EU AI Act, tempistiche verificate su Commissione e AI Act Service Desk.** Regolamento
2024/1689 in vigore dal 1 agosto 2024. Il Digital Omnibus on AI (Regolamento 2026/1744,
in vigore 27 luglio 2026) sposta i sistemi ad alto rischio Annex III al 2 dicembre 2027 e
quelli Annex I al 2 agosto 2028. La trasparenza dell'articolo 50 si applica dal 2 agosto
2026 e la transizione sulla marcatura machine-readable dei contenuti sintetici e scaduta
il 2 dicembre 2026: chi cita "alto rischio dal 2 agosto 2026" usa il testo 2024 senza
Omnibus. Tre ruoli da non confondere: provider GPAI (modello proprio: oggi FluxyChat usa
provider LLM esterni configurabili e non si presenta come provider GPAI), provider di
sistema (chi mette il sistema sul mercato col proprio nome: rischi piu articolo 25),
deployer (il cliente che usa gli agenti per scopo proprio: articolo 26, con conservazione
dei log almeno sei mesi quando rilevante). Annex III copre aree specifiche (impiego e
monitoraggio dei lavoratori, biometria, istruzione, servizi essenziali, credit scoring,
triage di emergenza): una stanza di supporto o code review con HITL resta in genere fuori
Annex III ma resta sotto articolo 50 e GDPR. Divieto assoluto da escludere dal perimetro
vendibile UE: riconoscimento delle emozioni sul lavoro o a scuola (articolo 5), quindi
nessuna feature di sentiment dei dipendenti in stanza.

Delta immediato articolo 50 per noi (gia applicabile, non 2027): identificazione
dell'agente AI a prima interazione con indicazione visibile, provenienza machine-readable
dei messaggi agente nell'export (attore, run id, modello/provider, policy version,
decisione HITL), pagina deployer che spiega cosa deve fare il cliente. HITL copre l'atto;
per AI Act e per i buyer manca la prova a posteriori: log articolo 12 e retention audit
configurabile oltre i 90 giorni attuali, per consentire al deployer i sei mesi minimi nei
casi Annex III.

**GDPR e trasferimenti.** DPA hosted esiste; il gap e la scheda per componente: ruolo,
regione e meccanismo di trasferimento (DPF solo per aziende certificate e registrate,
altrimenti SCC piu transfer impact assessment) per subprocessor USA (Cloudflare, Vercel,
Clerk, Stripe, OpenAI, Anthropic), da verificare scheda per scheda a ogni MSA, non
assumibile qui. Retention attuali dichiarate: messaggi 365 giorni, audit events 90,
agent runs 180, usage 730, webhook deliveries 30. Permanenze da aggiungere: una sola
fonte subprocessor con data di modifica e canale di opposizione, separazione demo/produzione
(OpenCode Zen), finestra di cancellazione da backup, frase su cosa e cancellabile dal
server nelle stanze confidenziali.

**Certificazioni, sequenza per un vendor piccolo.** SOC 2 Type I poi Type II restano il
percorso USA (osservazione continua, report CPA firmato, costi da preventivo auditor; il
range ereditato non e ri-verificato). ISO/IEC 27001 ha senso se pipeline EU o PA la chiede
in gara. ISO/IEC 42001 e NIST AI RMF sono il framework di preparazione AI: "aligned" solo
se implementato, "certified" solo con organismo accreditato, mai come sigillo "AI Act
compliant". Molti buyer mid-market chiudono intanto con pacchetto intermedio: inventario,
policy versionate, pen test annuale con summary, DPA, subprocessor list, piano SOC 2 con
date. Il wedge BYOC self-host sposta parte del perimetro operativo ed e parte della risposta.

**HIPAA.** Finche non esiste un programma operativo (risk analysis Security Rule, controlli
per ePHI, BAA a cascata con subprocessor che lo accettano, breach notification, formazione),
la frase pubblica corretta e: nessun BAA offerto, non inserire PHI in hosted. Firmare un
BAA prima dei controlli e piu pericoloso che rifiutare il deal.

**Accessibilita.** L'EAA (Direttiva 2019/882) non si applica automaticamente a ogni console
B2B, ma Direttiva 2016/2102 per il settore pubblico, clausole di gara EN 301 549/WCAG e
aspettativa buyer su marketing e componenti embed rendono il tema un requisito enterprise
2026-2028. Stato nostro: axe in CI e gate pubblici verdi; nessuna accessibility statement
pubblica, nessun audit manuale WCAG 2.2 AA dichiarato, componenti realtime (live regions,
focus dopo invio, allegati, stati HITL) da testare a mano, perimetro per binding nativi da
dichiarare. Posizione onesta: "axe in CI; conformita WCAG non dichiarata finche non esiste
audit manuale".

**Procurement moderno, in una riga ciascuno:** SAML acceso sui paid piu stato SCIM detto;
audit log esportabile con retention configurabile e niente purge silenziosa; pen test
annuale come requisito contrattuale (non obbligo legale generale) con retest; status page
storica con postmortem e distinzione dei tempi di notifica (GDPR articolo 33 lato titolare
72 ore, lato responsabile senza ingiustificato ritardo; HIPAA 164.410 per i BA); SLA-lite
con misura, esclusioni, crediti e severita, senza copiare il 99,999% altrui senza
architettura che lo provi; exit documentata (formati, tempi delete, backup, cosa succede a
file R2, Yjs, audit e agent runs); pagina unica AI data use (no-train pubblico, provider
per scheda con retention del provider, usi eval/sicurezza per categoria, modalita senza
LLM esterni documentata, regola `no_train` generalizzata dalle integrazioni al contratto).

## 5. Orizzonte prodotto e tecnologia (pista 4)

- **Trasporto agenti durevole.** Spedito dai competitor (fetchato): Ably AI Transport 1.0
  (20 novembre 2026, serial piu rewind al reconnect, DB applicativo come fonte di verita),
  Electric Agents (entita con append-only stream come memoria e audit, replay al wake,
  claim e roadmap etichettate), Cloudflare Agents SDK (routing alla istanza dichiarata nel
  runtime). Nostro stato: replay `lastSeq`, hibernation testata, parziale agente durevole
  in D1. Gap = contratto, non meccanismo: semantica di resume pubblica, continuita
  storico-live scritta, routing invoke alla istanza come garanzia con test nominati.
  Rischio da evitare: reimplementare serial/rewind dentro il DO invece di esporre il
  contratto che gia esiste.
- **Runtime agenti componibili.** Electric dichiara `spawn`, `send`, `observe`, fork,
  shared state. A2A e specifica pubblica 1.0.0 (fetchata), adozione in chat di stanza non
  provata dalla fonte. Nostro stato: AG-UI interattivo spedito; A2A nel worker come spike
  con route e task D1 reali ma conformita 1.0.0 non verificata e uso clienti ignoto. Mossa:
  qualificare A2A (spike sperimentale dichiarato o compatibilita testata), non estenderlo
  alla cieca. Runtime generale stile Electric: scommessa da anni su domanda di design partner.
- **Voce e video.** LiveKit Agents e Pipecat sono spediti come framework (fetchati, open
  source dichiarati). Nostro stato coerente: token verso SFU esterno, signalling e budget
  nostri, fail-closed senza segreti (`realtime_sfu_not_configured`). Manca la guida di
  confine scritta (SFU a scelta del cliente, transcript come messaggi in timeline,
  retention e consenso), poi un esempio end-to-end a mesi. Mai: SFU proprietario, pipeline
  vocale proprietaria, telefonia PSTN.
- **Multi-regione e residenza.** Fatti Cloudflare fetchati: jurisdiction D1 solo alla
  creazione (eu, fedramp, us), read replication con scritture solo sul primario e
  consistenza sequenziale solo con Sessions API, limite 10 GB per D1 a pagamento. Nostro
  stato: EU solo DO self-host, D1 invariata, nessun `withSession` nel worker, cluster
  workerd multi-macchina non verificato (fermo al bucket S3/R2 con conditional writes).
  EU-only onesto = quattro fatti contemporanei (DO eu, D1 creata eu, R2 dichiarato a
  parte, subprocessor mappati): oggi due su quattro e solo in self-host. Vendere read
  replication come multi-regione sarebbe falso.
- **E2EE fase 2+.** PubNub dichiara E2EE dei payload in home (claim vendor, specifica non
  fetchata); nessuna primitiva E2EE di stanza nelle docs Cloudflare fetchate. Nostro stato:
  stanze confidenziali sperimentali in codice con pairing, rotazione epoche e allegati
  cifrati; agenti e MCP rifiutati per costruzione con test. Gap fase 2+: MLS maturo,
  forward secrecy per messaggio dentro l'epoca, revoca per-device (impossibile nel modello
  a seed derivato: va dichiarato), directory trasparente anti key-substitution, recovery
  oltre seed e pairing. PQC applicativo: osservare, non lanciare. Criterio invariato:
  nessuna claim pubblica finche un revisore esterno non firma.
- **Osservabilita e costi.** OpenTelemetry esiste lato SDK e worker con export best-effort
  (non backend hosted obbligatorio: romperebbe BYO). Budget invoke e kill-switch in codice;
  spending limit nativo Cloudflare da esporre come cintura esterna documentata. Status page:
  Upptime configurata, DNS passo manuale incompleto. SLO per verticale assenti come pagine.
- **Ecosistemi SDK.** Conteggio reale: 24 directory in `packages/`, 16 con canale npm,
  8 fuori npm con sorgente presente (python 0.1.0 senza metadati PyPI, dotnet dichiarato
  "skeleton", swift con Package.swift valido, flutter pubspec 1.0.0 senza evidenza di
  pubblicazione, kotlin/KMP senza plugin Maven verificato, unity solo Runtime e README,
  go con go.mod da git). Priorita distribuzione: PyPI e NuGet per il backend, pub.dev con
  publisher verificato, SwiftPM/Go da git gia funzionanti come sorgente versionato; Maven
  e Unity solo su domanda esplicita. Prima di qualsiasi annuncio: verifica registry per
  registry (questa pista prova solo il repo).
- **Local-first e CRDT.** Decisione argomentata della pista: non e la nostra categoria.
  Liveblocks ed Electric vendono documenti e stato condiviso come centro; noi vendiamo
  stanze ordinate con HITL firmate, dove il server che ordina e una feature (replay,
  exactly-once, budget, audit). Yjs resta capacita collaterale documentata per documenti
  in stanza; timeline chat in CRDT e posizionamento local-first: da non fare. Shared state
  tipo StreamDB sopra Yjs solo se il prodotto si sposta dai messaggi alle decisioni su
  documenti vivi: scommessa da anni.

## 6. Voci per la roadmap, per orizzonte

Le voci sono registrate anche in `docs/audits/2026-12-08-roadmap.md` in coda. Qui si
tiene l'evidenza; li si tiene l'ordine di lavoro. "Decisione utente" = scelta non
delegabile a engineering (budget, firma, scope commerciale, claim).

### Settimane (scrittura, config, checklist; quasi zero codice nuovo)

1. Correggere o rendere verificabile la riga compare Ably 290 in `pricing/page.tsx` e in
   `chat-pricing-per-mau-vs-messages.ts`. Evidenza: fetch pista 1, prezzo 10K dietro
   calcolatore.
2. Sessione viva verificabile: refresh token nell'esempio CopilotKit (rimuovere il caveat
   "No token refresh"), checklist docs auth (refresh prima di exp, upgrade
   anonimo-autenticato, sign-out/revoca, credenziali cross-origin), verifica del nostro MCP
   contro la flaw HN 2026-12-03 prima di qualsiasi claim. Evidenza: skill C2.
3. Chiudere il perimetro costi dichiarato: sezione alarm loop e row-reads D1 in
   `limits-and-costs` (la pagina esiste), metrica coperta dal budget invoke esistente
   dichiarata, checklist spending limit Cloudflare come cintura esterna. Evidenza: G1, C8.
4. Pagina AI data use unica (no-train, provider per scheda, modalita senza LLM,
   regola `no_train` generalizzata) e scheda residenza per componente con meccanismo di
   trasferimento per subprocessor. Evidenza: G6, AI Act articolo 50, DPF/SCC.
5. Unificare la lista subprocessor in una sola fonte, rimuovere il nome della variabile
   ambiente dalla pagina pubblica, separare OpenCode Zen demo dalla produzione, aggiungere
   data di modifica e canale di opposizione. Evidenza: verifica repo in questa fase.
6. Identificazione agente AI a prima interazione e provenienza nel transcript ed export
   (attore agente, run id, modello/provider, policy version, decisione HITL); pagina
   deployer con matrice intento d'uso, Annex III e divieto emotion recognition sul lavoro.
   Evidenza: AI Act articoli 5, 26, 50; transizione scaduta il 2 dicembre 2026.
7. Dichiarazione HIPAA onesta finche non esiste BAA: nessun BAA offerto, niente PHI in
   hosted. Decisione utente sulle verticali da rifiutare.
8. Allineare la pagina threat model allo stato reale delle stanze confidenziali
   sperimentali (claim-level unico in tutta la pagina) e qualificare A2A nelle docs come
   spike sperimentale con livello di conformita verificato, oppure declassarlo.
9. Guida voce in stanza: signalling nostro, SFU del cliente, confine agenti vocali,
   transcript in timeline, retention e consenso. Evidenza: pista 4 sezione 3.
10. Sezione exit nella guida migrazione (export, formati, cosa si perde) e pagina
    portabilita: cosa richiede Cloudflare e cosa no, senza claim di compatibilita con
    alternative DO self-hosted. Evidenza: C4, C7.

### Mesi (codice mirato su domanda o processo con dipendenza esterna)

1. Accendere SAML hosted sui piani a pagamento con test IdP pilota e pen test dopo il
   cambio auth; dire lo stato SCIM senza inventarlo. Config settimane, SCIM mesi.
   Decisione utente su quali piani lo sbloccano.
2. SLA-lite scritto (misura, esclusioni, crediti, severita e tempi di risposta) agganciato
   a misura status reale; accendere la DNS della status page con storico pubblicato.
   Decisione utente su percentuali e crediti.
3. Audit trail HITL esportabile completo come evidenza (chi, cosa, modello, policy version,
   esito, motivazione, timestamp) con retention configurabile oltre 90 giorni e avviso
   pre-purge, per consentire al deployer i sei mesi dell'articolo 26 paragrafo 6.
4. Budget su alarm e row-reads D1 come guardrail pubblico per stanza, oltre al budget
   invoke gia in codice.
5. Trasporto agenti provato: test di conformance AG-UI sui quattro casi nominati (resume
   con tool-call id riusato, tally non resettato, errore distinto da fine stream, prompt
   caching), crash-test reconnect/replay pubblico, poi pagina SLO reconnect per verticale.
6. Pen test indipendente annuale con remediation, retest dei critici e summary pubblico;
   security questionnaire pack versionato senza claim di attestazione.
7. Accessibilita: accessibility statement, audit manuale WCAG 2.2 AA su marketing, console
   e componenti chat critici (live regions, focus, tastiera, allegati, stati HITL e agente),
   perimetro dichiarato per binding. Audit esterno consigliato per uno statement difendibile.
8. Pubblicazione SDK: PyPI e NuGet con pipeline e versionamento allineato al core, pub.dev
   con publisher verificato; verifica registry prima di ogni annuncio. Adapter sottile A2A
   testato solo se un design partner lo costruisce davvero.
9. Piano hosted EU: D1 creata con jurisdiction eu alla nascita (non uno switch dopo),
   provisioning replicabile, verifica che repliche e subprocessor non escano dal perimetro
   dichiarato. Prima di qualunque promessa EU-only hosted.
10. Esempio agenti vocali Pipecat o LiveKit end-to-end con transcript in timeline sotto
    kill-switch, budget e audit nostri. Recovery confidenziale guidata (verifica seed a
    tappe, export client-side, stati di rotazione leggibili).

### Anni (scommesse da registrare comunque, senza finanziarle ora)

1. SOC 2 Type I poi Type II con finestra di osservazione e report CPA firmato (scope gia
   fissato in roadmap: Worker hosted, dashboard, docs; fuori scope il self-host cliente).
   Dipendenza: auditor, piattaforma, budget, disciplina di evidenze continua.
2. ISO/IEC 27001 certificata se la pipeline EU o PA la chiede in gara; ISO/IEC 42001
   certificata solo dopo un sistema di gestione AI operativo per almeno un ciclo, con
   allineamento documentato (anche NIST AI RMF) nel frattempo.
3. BAA HIPAA operativo con Security Rule per ePHI, solo se viene attivata una strategia
   salute USA: risk analysis, controlli per PHI, BAA a cascata, breach notification.
4. Primitive stile Electric (spawn, observe, fork, shared state) come API di stanza, se i
   design partner costruiscono workflow multi-agente sopra FluxyChat. Non come prodotto
   autonomo anticipato.
5. MLS maturo, revoca per-device e directory trasparente nelle stanze confidenziali, dopo
   audit crittografico esterno e domanda enterprise scritta. PQC applicativo solo se un
   requisito lo chiede per iscritto.
6. Shared state e documenti tipo StreamDB sopra Yjs, solo se il centro del prodotto si
   sposta dai messaggi alle decisioni su documenti vivi.
7. Multi-regione attiva con failover dichiarato: le repliche D1 sono read-only e il
   primario resta unico; serve architettura e test prima della promessa, non il nome.
8. Preparazione Annex III lato deployer enterprise (documentazione articoli 11 e 13,
   sistema qualita articolo 17, registrazione quando applicabile) a supporto dei clienti,
   con timeline Omnibus: Annex III dal 2 dicembre 2027, Annex I dal 2 agosto 2028.
9. Eventuale riposizionamento pricing su pacchetti MAU con fair-use scritto (scenario anni
   della pista 1): invalida la pagina pricing intera e cancella il vantaggio "niente MAU"
   della FAQ attuale; da decidere solo con evidenza di scelta d'acquisto persa sul meter.

## 7. Cosa NON fare (confermato da questa fase)

- SFU proprietario, pipeline vocale proprietaria, telefonia PSTN.
- Timeline chat in CRDT o posizionamento local-first.
- PQC applicativo come marketing; backup server del seed senza KDF e cancellazione
  verificabile; agenti server o chiavi a MCP dentro stanze confidenziali.
- Promesse EU-only, multi-regione, SLO o conformita (SOC 2, HIPAA, WCAG, AI Act) prima
  che provisioning, audit o test le provino. Read replication D1 venduta come multi-regione.
- Otto SDK sorgente pubblicizzati come otto prodotti finche i registry non li provano;
  Unity/UPM senza domanda gaming esplicita.
- Backend di osservabilita hosted obbligatorio che rompa BYO-Cloudflare e self-host.
- Feature di riconoscimento emozioni dei lavoratori in stanza: pratica vietata in UE,
  da escludere dal perimetro vendibile salvo valutazione legale specifica.
- Simbolo "compliant" generico AI Act: si forniscono istruzioni, log e supervisione umana
  che rendono possibile il ruolo del deployer; la conformita del caso d'uso resta del cliente.

## 8. Priorita suggerita dopo questa ricerca

Settimane: correzione riga compare Ably, sessione viva nell'esempio CopilotKit, sezione
alarm/row-reads in limits-and-costs, pagina AI data use e scheda residenza, unificazione
subprocessor, identificazione agente e pagina deployer, dichiarazione HIPAA, allineamento
threat model e stato A2A. Sono quasi tutte scrittura e config con evidenza gia raccolta
in questa fase.

Mesi, in ordine di sblocco commerciale: SAML hosted sui paid, SLA-lite con status reale,
audit HITL esportabile con retention lunga, budget alarm/row-reads, conformance AG-UI e
crash-test replay, pen test con summary, audit di accessibilita, PyPI/NuGet/pub.dev, piano
hosted EU con D1 pinnata alla nascita.

Anni, da tenere in roadmap senza finanziarli ora: SOC 2 Type II, ISO 27001 e 42001
certificate, BAA HIPAA, runtime agenti componibili, MLS e revoca per-device, shared state
su documenti vivi, multi-regione vera, preparazione Annex III per i deployer enterprise.

Nessuna implementazione parte da questo documento senza ok esplicito dell'utente. Questo
documento e la registrazione della ricerca; il codice resta invariato finche non dice lui.

## 9. Addendum 2026-12-13 (richiesta utente): video demo per feature

Oltre ai punti sopra, l'utente richiede video demo stile Liveblocks per ogni feature:
interfacce demo dedicate generate automaticamente, video registrati da quelle interfacce
e mostrati nelle pagine prodotto. La specifica operativa (mappa di 22 scene: 12 room piu
10 feature core, pipeline locale Playwright piu ffmpeg, MP4 e poster in
`apps/dashboard/public/demos/`, componente condiviso `DemoVideo` con rispetto di
`prefers-reduced-motion`, rigenerazione con un comando unico) e registrata in
`docs/audits/2026-12-08-roadmap.md` sezione "Video demo per feature". L'implementazione
procede nello stesso giro, dopo i blocchi settimane e mesi implementabili.

## 10. Addendum giro 3 (2026-12-13): protocolli, DX, qualita frontend

Terzo giro di ricerca su richiesta utente prima del push. Esiti sintetici (dettaglio nelle
tre piste research3 nella cartella di campagna):

- **MCP 2026-07-28 e gia supportata nel server** (`mcp-protocol.js`); il gap vero e
  l'auth lato server: il PRM dichiara `resource` e scope ma nessun
  `authorization_servers`, e il JWT progetto non porta un claim `aud`. Un authorization
  server vero con Workers OAuth Provider e Client ID Metadata Documents e lavoro da mesi
  condizionato a un cliente OAuth; il resource indicator RFC 8707 lo inviano client e AS,
  non e una scorciatoia lato server. `subscriptions/listen` e la Tasks extension restano
  mesi/anni a segnale cliente. Sampling e Roots sono deprecati in 2026 con rimozione non
  prima del 2027-07-28: FluxyChat non li annuncia mai.
- **AG-UI 1.0 e normativa**: il mapper e stato corretto su `protocolVersion` obbligatorio
  su RUN_STARTED (costante propria 1.0, mai eco del client), omissioni dei null di
  protocollo (latencyMs, estimatedCost, error snapshot), outcome `cancelled` esplicito e
  `pendingToolCallIds` con outcome success quando un run si ferma su un frontend tool.
  CopilotKit 1.92.1 (release del 13 dicembre 2026) aggiunge resume `/connect` con
  `lastSeenEventId`: l'esempio e aggiornato ai pin 1.92.1; `connect()` resta mesi con
  crash test nominato prima di dichiararlo.
- **Cloudflare**: PITR SQLite e gia prodotto nostro (`room-pitr.js`), con runbook export
  `.sqlite` aggiunto; location hints sono best-effort e mai residenza (URL corretto da
  indice docs); il binding Workflows resta spento, rilevante solo per pipeline durevoli con
  approvazioni lunghe.
- **Ably AI Transport 1.3.0 (`AblyAgent`)** convalida il pattern resume AG-UI su canale:
  rafforza conformance e `connect()` nostri, non giustifica adottare Ably. LiveKit e
  Pipecat aggiungono telephony e turn prediction nei framework: confine invariato, con
  esclusione esplicita dei decision model audio su frustrazione/tono dalla guida voce per
  il divieto UE gia stabilito.
- **DX 67/100**: i cinque fix principali sono implementati (quickstart homepage, pin
  versione con check esteso, SAML nel README, rami setup hosted nel quickstart, install
  ridondante), piu prerequisiti in README, prova visiva in testa al README, pagina SLO
  reconnect/replay, `CODE_OF_CONDUCT.md` ed env di esempio per `examples/agent-bot`. Resta
  mesi il fix strutturale self-host (`setup:local` che rileva il monorepo adiacente).
- **Frontend misurato**: su `/features` gli 8 video partivano tutti fuori viewport
  (848 KB) anche con reduced motion, perche la prima render montava autoplay prima
  dell'effetto. `DemoVideo` ora rende il poster lato server, monta il video solo in
  viewport con un solo pulsante play/pause e cornice theme-aware; axe ha trovato un
  landmark complementary annidato in solutions (corretto aside-to-div, route aggiunta
  all harness); responsive a 390px senza overflow su 7 route misurate. Bundle JS: nessuna
  regressione da DemoVideo (delta 0,12 per cento).

## 11. Addendum giro 4 (2026-12-13): sicurezza, SEO, tastiera, X bloccata

- **Sicurezza endpoint pubblici (finding alto corretto):** `POST /tokens/anonymous`
  non aveva gate ne rate limit e accettava TTL client fino a 86400 secondi. Ora il mint
  richiede `PUBLIC_GUEST_ENABLED` (stessa semantica del guest session pubblico, 404
  `public_guest_disabled`), il TTL e cappato a 3600 secondi, la route consuma un rate
  limit IP (30/min, configurabile) e le risposte token portano `Cache-Control: no-store`.
  `GET /public/demo-credentials` ha rate limit 60/min e no-store. Header: HSTS e
  Permissions-Policy aggiunti al worker (API origin, microfono negato) e Permissions-Policy
  in dashboard con microfono self-only per le note vocali in console. Il JWT demo resta
  member scrivibile per disegno (playground guidato, identita per-device, guard origine e
  rate limit su /demo/session, TTL massimo 1h): la scelta operativa e documentata in
  wrangler.toml, con `DEMO_READ_ONLY=true` consigliato per demo pubbliche che non servono
  scritture guidate. Configurazione live (env in produzione) non verificabile dal repo.
  `pnpm audit` e audit dev: zero advisory al momento della misura.
- **SEO/GEO:** sitemap dashboard completata dalle sorgenti di verita
  (`MARKETING_GUIDE_PATHS`, route compare statiche, pagine pubbliche mancanti): prima
  ometteva 40 URL indicizzabili. Le sei guide security (jwt-auth, webhook-signing,
  api-key-management, session-security, oauth-encryption, gdpr-compliance) entrano in
  `ALL_GUIDES`. JSON-LD FAQPage aggiunto a pricing, why e compare riusando le FAQ gia
  renderizzate (mai copy diversa da quella visibile). `/sign-up` allineato a `/sign-in` con
  noindex. `docs/llms.txt` e `docs/llms-full.txt` statici ridotti a puntatori canonici:
  la fonte unica resta la costante generata in `apps/docs/lib/llms-txt.ts`, con le due
  skill (`fluxychat` generale, `fluxy-chat-room` gold-room) disambiguate in entrambe le
  copie.
- **Tastiera console:** le voci locked ora sono focalizzabili (tabIndex 0, motivo in
  sr-only, tooltip visibile solo su focus con la palette ambra del banner esistente, classe
  `chrome-focus` gia definita). La mobile nav ha `aria-expanded`/`aria-controls`
  sincronizzati via onToggle, chiusura su cambio route, trap Tab minima nel pannello
  incluso il summary e ritorno di focus su Escape (gia presente). Focus brand applicato a
  ThemeToggle e Clear session fuori da `.fc-console`; target minimi 24px su skip link e
  clear session. Il wrapper `DemoVideo` e focalizzabile finche il video non monta, cosi un
  utente da tastiera raggiunge e attiva le demo anche senza scroll manuale. Escape sulla
  mobile nav e sequenze Tab sono stati misurati dal vivo nella pista (locked a runtime non
  provabile senza Clerk: la prova e statica piu unit test esistenti verdi).
- **X (Twitter): nessun segnale verificabile in questo giro.** Token Apify assente, run a
  pagamento senza conferma esplicita non eseguito, websearch `site:x.com` in errore
  402/429, fetch X vuoti e login wall anche nel browser in-app. Le due vie di sblocco
  sono registrate in roadmap: `APIFY_TOKEN` impostata dall'utente piu conferma di spesa,
  oppure login X manuale nel browser in-app e rilancio in sola lettura.
  Aggiornamento giro 6 (token fornito dall'utente, run su timeline rough__sea/NathanFlurry
  e ricerche workerd cluster/AG-UI connect/italiano): celld e entrato in workerd come primo
  cluster sperimentale (annuncio CloudflareDev del 3 dicembre 2026), con OpenOrange di Rivet
  in contrapposizione commerciale sui costi: le nostre note restano empiriche (cluster mai
  promesso GA, verifica solo con bucket vero). CopilotKit 2.0 RC conferma AG-UI come base;
  la nostra conformance e il percorso connect restano la priorita interoperability, sempre
  a segnale. La ricerca italiana realtime non ha prodotto segnale superiore alle fonti
  inglesi gia acquisite.

## 13. Addendum giro 7 (2026-12-13): connect Phase 1, bug room-info, demo pubbliche

- **connect() Phase 1 implementata nell'esempio CopilotKit.** Evidenza dai tipi locali
  1.92.1: nel path SSE locale `lastSeenEventId` arriva sempre `null` (il proxy browser non
  lo popola e il runner in-memory lo ignora), e `connect()` e del runner, non dell'agente.
  Il punto di aggancio corretto e quindi una sottoclasse di `InMemoryAgentRunner` passata
  come `runner:` al runtime: thread gia visto = replay in-memory invariato; thread mai
  visto = replay dell'ultima run dal Worker (snapshot compatto per run terminali, stream
  live singola per run in corso, mai concatenati), con `RUN_ERROR connect_failed` su errori.
  La pagina aggancia `threadId` esplicito pari alla stanza, senza il quale il runner non
  puo mappare thread browser a stanza Worker. Il formato cursore `fx1.*` resta una
  specifica Phase 2 per client diretti AG-UI, da non costruire finche nessun client lo
  produce. Otto crash test del runner (thread sconosciuto vuoto, 404 coperto, terminale,
  live senza doppio RUN_STARTED, thread visto senza Worker, errore di rete, replay doppio
  senza duplicazione testo, varianti cursore indistinte) e due test Worker di idempotenza
  replay. Resta su 1.92.1 stabile: la linea 2.0 e RC a cadenza settimanale.
- **Bug reale trovato nella verifica live /demo:** `getRoomInfoPanel` selezionava
  `rooms.description`, colonna mai esistita in baseline o migrazioni: il pannello info
  stanza rispondeva 500 su ogni database fedele allo schema. Correzione su due livelli:
  migrazione `0274_room_description.sql` e lettura opzionale in try/catch come per
  encryption_mode, con test pre/post migrazione. La migrazione 0274 va applicata al deploy
  insieme alle precedenti segnalate.
- **Verifica live /demo:** con worker locale e dashboard sulla 3115, sessione demo reale
  (room public-demo-room), composer etichettato "Message", ring brand al focus-within
  (ombra calcolata 2px rgb(143,54,0) sul form), digitazione funzionante. Servono due gate
  origine allineati (`ALLOWED_ORIGINS` e `DEMO_ALLOWED_ORIGINS` devono includere l'origine
  della dashboard): senza, il browser resta nello stato errore onesto gia verificato.
- **Pulse fresco:** nessuna categoria nuova; ricontrollo abort prima di `tool.execute`
  segnalato dal pulse resta da verificare al prossimo tocco di `agent-loop.ts` (il loop ha
  gia gestione abort per step, la verifica puntuale e sul segnale parent dopo le attese).
- **Demo pubbliche:** innesti aggiunti in why (chat-core dopo l'hero), pilot (chat-core con
  caption beta) e for-teams (cli-scaffold). La griglia features resta a 48 poster-first.
  Aggiornamento post-run (token fornito dall'utente, tetto 5 dollari): due run Xquik
  ($0.00015/post, 1.707 + 636 record, circa 0,36 dollari) hanno prodotto segnali veri con
  URL, sintetizzati in roadmap sezione giro 4. I due fatti che cambiano il testo pubblico
  sono la serie di bill shock da Durable Objects in loop (con aggiustamento Cloudflare in un
  caso) e Spend Management in open beta da novembre 2026, ora citati in limits-and-costs;
  i rapporti sul cluster workerd restano claim competitor etichettati come tali. Sul tema
  migrazioni da Pusher/Socket.IO, X non ha prodotto segnale utilizzabile superiore a
  HN/GitHub.

## 12. Addendum giro 5 (2026-12-13): X profili, demand fresco, completezza

- **X via Apify (timeline competitor + ricerche mirate, 1.565 post):** celld e entrato in
  workerd come primo cluster sperimentale di Durable Objects self-hosted (annuncio ufficiale
  del 3 dicembre 2026), con Rivet Actors in contrapposizione commerciale sui costi: la
  nostra posizione documentata non cambia (cluster mai promesso GA, verifica solo con
  bucket vero e load test propri). CopilotKit 2.0 RC dichiara AG-UI come base unica:
  l'esempio resta su 1.92.x finche la 2.0 non e stabile, e `connect()` resta il lavoro mesi
  prioritario lato interoperability. Ably descrive conversazioni ad albero con fork dei turni
  falliti per gli eval: direzione registrata come mesi condizionata, perche la nostra
  timeline resta lineare e autoritativa per disegno. Liveblocks ha lanciato Sync/LiveText e
  il server open source: categoria documenti confermata fuori perimetro.
- **Demand fresco (GitHub/HN):** nessuna categoria nuova. Cinque casi AG-UI/CopilotKit del
  10-13 dicembre su correlazione tool call in resume/approvazione e switch agente sono un
  segnale di pattern a reazioni zero: implementati come test nominati e fix del mapper
  (chiusura testo aperto prima dei tool call), piu nota documentata sullo switch agente.
  HN riporta il clustering workerd e il lancio Rivet gia assorbiti nelle note di portabilita.
- **Completezza:** claim features corretti dove la superficie linkata era piu debole della
  card (middleware da production a preview con banner playground in pagina, ephemeral
  ricondotta a retention per stanza, Web3 senza promesse on-chain proprie, telephony come
  trigger manuale, cross-channel allineata a preview). Sette nuove scene demo production
  portano il totale a 37 video; le pagine compare ora mostrano la demo del lato FluxyChat
  accanto ai listini. Accessibilita `/demo`: live region sul loading, composer etichettato
  con ring focus-within, toggle onesti al posto di tab incompleti, focus brand su rail e
  pulsanti copia.
- **Demo:** otto nuove scene registrate (CLI scaffold, embed widget, ricerca conversazioni,
  automation engine, chatbot builder, export transcript, slash commands, custom domain),
  totale 30 video e 16 nella griglia `/features`, tutti poster-first con mounting in
  viewport.
