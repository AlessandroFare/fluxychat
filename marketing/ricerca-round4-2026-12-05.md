# Ricerca round 4 — DuckDuckGo sbloccato, bill-shock genre, listing gaps

2026-12-05 (quarto giro) · Metodo nuovo: DuckDuckGo HTML/Lite via fetch diretto (la ricerca web generica resta HTTP 402; DDG HTML restituisce risultati leggibili). Query eseguite: "pusher channels too expensive alternative", "ably ai transport alternative self hosted", "durable objects alarm loop $34k bill shock cloudflare", più gli incroci dai risultati. Implementazioni collegate: card Budget guardrails in /billing, regola anti-alarm-loop nelle SKILL.md (entrambe le copie), bozze listing in marketing/listings-drafts-2026-12-05.md.

## 1. Cosa cerca la gente (DDG, oggi)

- **"Best Pusher Alternatives 2026" è un genere editoriale**: almeno 6 listicle recenti (devshot.co con bolletta calcolata a 1.000 e 10.000 connessioni concorrenti, buildmvpfast, appstackbuilder, saasworthy, stitchdb, pushfire, cloudpicker) + la pagina ufficiale "Pusher alternatives" di Ably. Il formato che ranka: alternative nominate + prezzo a concorrenza fissata. La nostra parity table (/compare#parity-costs: 1K/10K/50K MAU) è esattamente quel formato — va distribuita/segnata a queste redazioni (form di submit dove esistono), non solo pubblicata.
- **Self-hosted è la keyword ricorrente** in ogni query: AlternativeTo (Ably alternatives crowd-sourced: Supabase, Firebase, Socket.io in testa — FluxyChat assente), Brinolo (Centrifugo/Soketi/Mercure), canireplaceit (11 alternative self-hosted ad Ably), Tako Channels ("self-hosted version of that shape… served by the same proxy already running your app"). Il set competitivo self-hosted reale: Centrifugo, Soketi, Mercure, Tako, DIY DO. Nessuno dei cinque è un prodotto room tenant con agenti — è il nostro spazio.
- **AI Transport ha già concorrenti self-hosted** (Tako lo cita come forma da replicare self-hosted): la sessione agente durabile è una feature checklist del 2026, non un moat. Il moat resta: room+ownership D1+prezzo.

## 2. Il genere "bill shock" (domanda esplosa)

What's ranking per "durable objects alarm loop $34k":

- Il caso è diventato **letteratura di genere**: PromptZone, guushu.com ("8 D1 and Durable Objects cases from 2026"), howpremium, pookietech, billflare.dev (case tracker dedicato, con il caso Will Moss: 20.213.871.155.804 reads, fattura stimata >$30k, thread HN 31pt), community.cloudflare.com ($3.800+ DO storage rows written da un difetto applicativo, set 2026).
- Repo GitHub `cdvfgit/cloudflare-bill-rules`: regole anti-loop per coding agent — include il caso **$10.811 per un loop scritto da un agente AI**. Questo è il punto di contatto perfetto con il nostro posizionamento: gli agenti di coding scrivono codice DO; le rooms productizzate con quote e hibernation sono il modo sicuro di dare loro stanze.
- Implicazione implementata: regola anti-alarm-loop aggiunta alla skill pubblica (backoff esponenziale + condizione terminale + cap iterazioni + spend limit). Implicazione ancora aperta: la card Budget guardrails in console (fatta round 4: quota piano enforced Worker-side + guida spend-limit CF + link alla guida bill-shock).

## 3. Gap di presenza (dove non esistiamo)

- **AlternativeTo**: assenti dalla pagina Ably alternatives (crowd-sourced, submission libera). Bozza pronta in listings-drafts.
- **Listicle "best alternatives"**: assenti dai pezzi ranked sopra. Azione: submit dove esiste un form; altrimenti pitch con i nostri numeri parity (formato già pronto).
- **MCP registry** (modelcontextprotocol/servers, 92,5k★): non listati. server.json draft pronto in listings-drafts (da verificare URL /mcp di produzione prima dell'invio).
- **Marketplace Cloudflare/Vercel**: non listati (richiedono account partner/revisione). Copy pronta in listings-drafts.

## 4. Piani round 4

1. **Fatti vedere dove la gente confronta** (sforzo S, founder): submit AlternativeTo + MCP registry + pitch alle redazioni listicle con la parity table. KPI: referral da alternativeto/listicle → signup.
2. **"Agent-safe Durable Objects" come messaggio**: skill già aggiornata (no alarm loop incontrollati); prossimo passo: la demo "il tuo agente di coding costruisce la room in 3 minuti, con quote che si auto-limitano" come asset di lancio. È la fusione dei due temi più caldi (agenti che scrivono DO + bill shock).
3. **Budget guardrails → prodotto**: la card in /billing è il primo step; il prossimo è mostrare consumo stimato CF (duration inclusa) accanto alle quote piano, e alert a 80% (il worker ha già i limiti: manca solo la superficie).
4. **Set self-hosted presidiato**: /compare/centrifugo c'è; aggiungere nel tempo Soketi/Mercure/Tako come righe nella stessa pagina (non pagine separate finché non ci sono segnali di ricerca specifici per marca).
5. **Continuare la lettura settimanale** (Piano K): npm sdk baseline da battere resta 192/mese; ogni submit sopra è misurabile contro quel numero.

## 5. Non determinato

Volumi di ricerca veri (DDG non li espone; servono Ahrefs/Semrush o Trends da browser), recensioni G2/Capterra nel dettaglio (pagine presumibilmente JS/bloccate: non fetched, dichiaro il gap invece di inventare), traffico referral reale verso pagine compare competitor, e l'URL di produzione esatto dell'endpoint /mcp (env-driven: da verificare prima del submit MCP registry).

---
*Fonti: html/lite.duckduckgo.com (query sopra, 2026-12-05), centrifugal.dev, ably.com/docs/ai-transport/pricing, developers.cloudflare.com/durable-objects. Nessun numero inventato.*
