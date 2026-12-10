# Ricerca mercato e forum · 2026-12-10

Quattro piste in parallelo (forum/dev, direzione aziende, requisiti enterprise, segnali
jobs/mercato). Dettagli completi con tutti gli URL nei report di ricerca della campagna
(`design/research-forums.md`, `research-companies.md`, `research-enterprise.md`,
`research-market-jobs.md` nel working dir della campagna).

**Limiti delle fonti:** Reddit non accessibile (403/captcha), niente citazioni da lì.
Claim dei vendor (es. “maggioranza Fortune 500”) marchiati come tali, non verificati.
I download npm 2026 sono gonfiati da CI/bot: usati solo come direzione, mai come misura.

## Segnali convergenti (compaiono in più piste)

1. **Il dolore vero degli agenti in chat è il trasporto, non il modello.**
   Staff engineer Ably dopo 40+ aziende: scaling WS/SSE, buffering+replay per chi si
   riconnette, tracking per-dispositivo, continuità storico→live, routing all’istanza
   giusta (HN 2026-01-21). Ably AI Transport 1.0 (2026-11-20) ed Electric Durable
   Sessions vendono esattamente questo: resume via serial+rewind dopo reload/tab/
   reconnect. Noi: resume con `lastSeq`, replay su reconnect, outbox offline RN ci sono;
   manca da rendere esplicito e garantito il routing alla giusta istanza agente.

2. **Bill shock da Durable Objects/alarm loop è il rischio n.1 percepito.**
   HN 2026-04-16: un DO con alarm loop ha generato $34.895 in 8 giorni con zero utenti
   e nessuna warning. Trappole citate: niente hibernation = migliaia di connessioni
   idle pagate; D1 non indicizzato = paghi row-reads. Supabase ha dovuto ripensare il
   pricing gaming dopo lamentele pubbliche. Noi: hibernation testata e conto Cloudflare
   del cliente, ma **nessun guardrail pubblico anti-runaway** (budget kill-switch per
   alarm/row-reads, controllo `getAlarm()` prima di schedulare).

3. **L’agente come partecipante della stanza diventa primitiva attesa.**
   Liveblocks vende “agentic users”: editing da qualsiasi linguaggio via JSON Patch
   HTTP, AI presence, status persistente separato dal transcript. I pattern emergenti
   nei forum (Pepper, CTP Room) aggiungono routing al modello economico giusto,
   file-claim anti-sovrascrittura, memoria “chi ha fatto cosa e perché”, presence a
   zero token LLM. Noi abbiamo agenti nelle stanze e i lock; mancano routing mirato,
   memoria operativa esportabile e primitivi di presence/stato agente come API di
   prima classe.

4. **Distribuzione per coding agent: SKILL.md + MCP remoto + CLI.**
   PubNub, Stream, Sendbird, Supabase, Liveblocks convergono: MCP per i fatti correnti,
   Skills per il giudizio architetturale. MCP è lo standard tool/data (repo servers
   92,7k★, SDK TS 13,9k★). Noi siamo nel registry ufficiale (1.0.1) e abbiamo
   `for-coding-agents`, ma la superficie va completata: SKILL.md nel repo, MCP con
   auth/token-scope documentati, guida duale embedded vs MCP.

5. **Governance degli agenti come gate enterprise (“Trust OS-lite”).**
   Sendbird Trust OS (audit log azioni/API, versioning prompt/config con rollback,
   scorecard umane, kill-switch, ISO 42001) e Stream Moderation con LLM-as-judge e
   benchmark pubblici. Il nostro HITL è forte sull’atto (approvazioni, maker-checker),
   debole sulla prova a posteriori: mancano log decisioni esportabile, versioning e
   hook di eval.

6. **Il pricing si sposta sulla prevedibilità.**
   Ably è passata a MAU con feature illimitate in fair-use (2026-11-05); Electric fa
   pagare writes+retention e dà reads/fan-out gratis; Liveblocks conta crediti e
   minuti-room. Il mercato fugge i bill a sorpresa da engagement. Il nostro
   per-messaggio-persistito va venduto come audit-friendly, con tetti opzionali —
   non come unico metro.

7. **Hosted standalone che chiudono: la finestra BYO-Cloudflare.**
   PartyKit hosted chiude (resta PartyServer open sul tuo account Cloudflare);
   Electric Cloud chiude entrando in Databricks (OSS salvo). Dire “kernel sul tuo
   account Cloudflare + control-plane opzionale” è esattamente il posizionamento
   ibrido che il mercato premia (anche Stream si è ricostruita il data layer
   self-hosted pur vendendo SaaS).

## Gap ordinati per impatto

| # | Gap | Evidenza | Noi oggi | Mossa |
|---|-----|----------|----------|-------|
| G1 | Guardrail anti-runaway + pagina limiti/costi | HN bill shock $34.895; trappole hibernation/D1; limiti DO citati come sorpresa | Hibernation ok; nessun budget kill-switch pubblico; limiti DO non documentati in una pagina | Budget per-room/alarm con kill-switch, controllo alarm prima di schedulare, pagina “Limiti e costi DO” con numeri onesti, calcolatore costi Cloudflare in docs |
| G2 | Trust OS-lite (audit HITL esportabile) | Sendbird Trust OS + ISO 42001; hiring su eval/osservabilità/compliance | Approvazioni e maker-checker funzionano; log decisioni non esportato come evidenza | Export audit trail decisioni (chi/cosa/quando/policy version), versioning prompt/config con rollback, kill-switch agente per room |
| G3 | Superficie coding-agent completa | PubNub/Sendbird/Stream/Supabase convergono su SKILL.md+MCP+CLI; MCP 92,7k★ | MCP server listato 1.0.1; mancano SKILL.md nel repo e storia auth MCP documentata | `SKILL.md` nel repo + pagina docs dedicata, MCP remoto con token scope per-stanza documentati, checklist duale embedded/MCP |
| G4 | Gate enterprise: SAML on, SLA-lite, pen test, status page | SAML è il feature-gate n.1 dei piani alti; Ably/Stream SLA 99,999% con rebate | SAML in codice ma spento su hosted; nessun SLA scritto; security.txt sì, pen test/status storica no | SAML acceso di default nei piani a pagamento, SLA-lite 99,9% con crediti + tempi di risposta, pen test indipendente + summary pubblico, status page con storico |
| G5 | Avvio SOC 2 (Type I → Type II) | Type II è lo standard (6–15 mesi, $12–100k+); Ably/Liveblocks già coperti | “Checklists are not attestations” | Avviare l’orologio ora; nel frattempo vendere self-host BYOC come percorso di compliance (è il wedge) |
| G6 | Pagina “AI data use” + residenza onesta | Standard 2026: no-train dichiarato, sub-processor LLM, retention; DPO rigidi vogliono regione singola | No-train in DPA §3 sparso; residency solo EU opt-in DO, D1 invariata, hosted anche fuori EEA | Pagina unica AI data use; dichiarare per iscritto cosa è EU e cosa no (niente claim residency generici) |
| G7 | Primitivi agente-partecipante + routing | Liveblocks agentic users; forum CTP Room/Pepper; Ably routing | Agenti in stanza sì; routing alla giusta istanza e presence/stato persistenti non sono API esplicite | API presenza/status agente persistente separata dal transcript; routing per mention/topic con modello economico; watchdog “chi ha fatto cosa” |
| G8 | Exit/migrazione da Pusher e broker morti | Apinator migra da Pusher (Soketi fermo dal 2025-03); Centrifugo/Mercure attivi | BYO-Cloudflare è la risposta strutturale; nessuna guida migrazione | Guida migrazione Pusher-compatibile + export story documentata (abbattere lo switching cost) |
| G9 | SLO per verticale nelle docs | Telehealth/CX/live sports comprano su ordinamento, reconnect, latenza <500ms, audit | Docs tecniche ci sono; mancano pagine SLO per verticale con garanzie numerate | Una pagina per verticale chiave (supporto, live/giochi, operazioni) con semantica reconnect, ordinamento, budget latenza/costo |
| G10 | Threat model a livelli per E2EE | Domanda persistente ma attrito chiavi enorme; tensione con agenti che leggono in chiaro | Envelope server-wrapped; E2EE “Not claimed” | Pagina threat-model: stanze con agenti (operatore può unwrap) vs confidenziali client-side (future) — niente claim “encrypted” generici |

## Cosa NON fare (per ora)

- **Voice/video SFU proprietario**: Stream/Sendbird/Vonage spingono agenti vocali e
  telefonia, ma è lontano dal core testuale HITL. Energy: signalling nostro + SFU a
  scelta del cliente (LiveKit/Pipecat), documentato in una guida.
- **PQC come feature marketing**: PubNub dichiara hybrid X25519MLKEM768 già sugli
  origin. Per noi basta una riga nella scheda security-questionnaire (“TLS negoziato
  dal runtime Cloudflare”), non un lancio.
- **Moderazione keyword-only**: i forum segnalano falsi positivi sul banter gaming;
  se moderazione, contestuale (agente moderatore con HITL), mai filtro lessicale.
- **Certificazioni dichiarate senza averle** (SOC 2/HIPAA/E2EE/PyPI/pub.dev): la
  trasparenza attuale di `/trust` e `status-and-limits` è un asset, non va erosa.

## Priorità suggerita

**Settimane**: G1 (guardrail+pagina limiti), G3 (SKILL.md+MCP auth docs),
G4 parte codice (SAML on nei piani a pagamento è config, non sviluppo), pagina
AI data use (G6, solo scrittura), claim BYOC ibrido in pricing/trust.
**Mesi**: G2 Trust OS-lite, G5 avvio SOC 2, G8 guida migrazione, G9 pagine SLO.
**Da progettare con calma**: G7 primitivi/routing agenti, G10 E2EE a livelli.
