# Ricerca round 5 — set self-hosted, genere bill-shock, presenza mancante

2026-12-05 (quinto giro) · Metodo: DuckDuckGo Lite via fetch diretto (canale sbloccato; la ricerca generica resta HTTP 402). Query: "pusher channels too expensive alternative", "ably ai transport alternative self hosted", "durable objects alarm loop $34k bill shock cloudflare", "soketi mercure tako channels self hosted pusher alternative 2026", "liveblocks pricing too expensive alternative comments collaboration minutes". Implementazioni collegate in questo giro: alert budget 80% in /billing, menzione del set self-hosted in /compare/centrifugo, regola anti-alarm-loop in entrambe le SKILL.md, guida /guides/agent-safe-durable-objects, pitch listicle in marketing/listings-drafts-2026-12-05.md, verifica live dell'endpoint /mcp di produzione (api.fluxychat.com/mcp → 405 su GET, da specifica).

## 1. Il set self-hosted, nominato

- **Soketi**: drop-in Pusher-protocol ("aggiungi host e porta, cambia credenziali"), 5 minuti di deploy nelle testimonianze. È il competitor "migrazione zero-code" per chi lascia Pusher.
- **Mercure**: hub SSE/WS in Go, entra nei roundup come alternativa seria (faun.dev lo mette davanti a Soketi 73/100 su criteri 2026).
- **Tako Channels**: "durable WS/SSE nel tuo server, via lo stesso proxy che già gira" — pitch esplicito anti-Pusher-per-connessione e anti-Ably-per-minuto (apr 2026). Form-factor interessante: niente server separato.
- **Centrifugo**: il re del set (già in /compare/centrifugo).
Lettura: il self-hosted vincente è "sostituisci il vendor senza riscrivere il client" (Soketi) o "gira dentro ciò che hai già" (Tako). FluxyChat non è nessuna delle due: è sostituire il *prodotto* (stanze tenant finite) invece del trasporto. Va detto con una riga chiara nelle pagine compare (fatto in Centrifugo: il set è nominato; Soketi va aggiunto come riga quando la domanda per-marca emerge).

## 2. Il genere bill-shock è un media, non un aneddoto

DDG per "alarm loop $34k" restituisce un ecosistema editoriale completo: case tracker (billflare.dev), roundup "8 bill spikes from 2026" (guushu, howpremium), repo GitHub di regole anti-loop per agenti (`cdvfgit/cloudflare-bill-rules` con CF001: mai riarms incondizionati; caso $10.811 scritto da un agente), thread HN (31pt, apr 2026), community ufficiale CF ($3.800+ da difetto applicativo, set 2026).

Implicazioni:
- La domanda "come non farmi esplodere la bolletta DO" è **continua e cercata**, non un picco: la guida bill-shock + la card guardrails in console + la regola nella skill sono tre superfici sulla stessa ricerca.
- Il sotto-tema "l'agente di coding scrive il loop" ($10.811) è la fusione perfetta dei nostri due temi (agenti + DO): la guida agent-safe-durable-objects lo presidia, la skill lo previene a monte.
- Ogni nuovo caso pubblico alimenta il genere: chi ha già la guida, il tracker di limiti in console e il messaggio "hibernation = 7×" è citabile. Monitorare billflare.dev per nuovi casi da citare (con link, non screenshots).

## 3. Dove compaiono gli altri e noi no

- Listicle "best alternatives priced": devshot (bollette a 1.000/10.000 connessioni — il nostro formato parity), budgetforge (Liveblocks: "il meter che fattura il tuo copilot AI come partecipante; la leva che porta $480 → $16"), toolradar, appstackbuilder, saasworthy, stitchdb, pushfire, cloudpicker. FluxyChat assente ovunque in questo giro.
- AlternativeTo: pagina Ably alternatives crowd-sourced senza di noi (submission libera, bozza pronta).
- MCP registry (92,5k★): non listati; endpoint verificato live, server.json draft pronto.
- Review sites Liveblocks (devshot review, toolradar, softwr) confermano il punto di prezzo: minuti di collaborazione + copilot come partecipante. Il nostro messaggio simmetrico ("invokes meterati, presenza gratuita") è già in parity table: va solo fatto leggere.

## 4. Piani round 5 (stato)

1. **Presenza nei confronti** (founder, S): submit AlternativeTo + MCP registry + pitch listicle (template pronto). KPI: referral in ingresso su /compare.
2. **Agent-safe come campagna di contenuto** (S): guida live; prossimo asset: post-mortem style "abbiamo fatto scrivere una room a un agente: ecco i guardrail" con demo. Non esiste ancora: è il candidato lancio.
3. **Budget UI → prodotto** (M): card guardrails live; prossimo: alert 80% (fatto questo giro lato billing), poi stima consumo CF per progetto se il plumbing lo consente senza nuove superfici d'attacco.
4. **Set self-hosted presidiato** (S): pagina Centrifugo aggiornata con Soketi/Mercure/Tako; pagine dedicate solo se DDG mostrerà domanda per-marca.
5. **Lettura settimanale** (K): baseline npm invariata (sdk ~192/mese a ottobre, picco release escluso); ogni submit sopra è misurabile contro questo numero.

## 5. Non determinato

Volumi di ricerca veri (DDG non li espone), se Soketi/Tako abbiano trazione reale oltre le testimonianze dei rispettivi siti, referral attuali da AlternativeTo/listicle (zero perché assenti — non è una misura di domanda), e dettagli G2/Capterra (pagine non lette nel dettaglio in questo giro).

---
*Fonti: lite.duckduckgo.com (query sopra, 2026-12-05), centrifugal.dev, soketi.app/docs.soketi.app, tako.sh, ably.com/docs/ai-transport/pricing, developers.cloudflare.com/durable-objects/platform/pricing + spend-management. Nessun numero inventato.*
