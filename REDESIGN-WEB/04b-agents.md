# 04b - Vista Agents (/agents e /agents/[id]): design contract (Fase 4B, redesign-web)

Subagent: Fase 4B vista Agents - Direzione 1 "Alluminio e hairline"
(`02-direzioni.md`), modalita dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding Agents di `01-audit-dashboard.md`
(marketplace con catch silenzioso che mostra gli starter come catalogo,
feedback senza live-region, install disabilitato senza spiegazione),
pattern adottati in `04b-layout.md` (chrome), `04b-rooms.md` (righe hairline,
skeleton, empty vero, errore con retry sulla fetch esistente) e
`04b-moderation.md` / `04b-inbox.md` (guard anti falso-empty,
`ConsoleFeedback` in testa, metadati in `<time>`).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione
primaria per vista, stati completi e distinguibili, label visibili, target
44px su coarse per i controlli standalone, nessun contenuto inventato,
niente em dash nel copy nuovo o toccato).

Perimetro: `apps/dashboard/app/agents/page.tsx` (hub),
`apps/dashboard/app/agents/[id]/page.tsx` (dettaglio),
`apps/dashboard/app/agents/[id]/agent-safety-panel.tsx` (montato solo dal
dettaglio, verificato con grep: unico uso in `[id]/page.tsx`) e le classi
della lista agenti in `apps/dashboard/app/agents/agents-sidebar.tsx` (montata
dal layout condiviso: si toccano solo token e classi chrome gia usati dalla
hub, senza cambiare le singole sotto-viste agents/*).
Nessun tocco al layout condiviso `agents/layout.tsx` oltre il gia presente,
alle sotto-viste agents/* (platform, observability, eval, a2a, cross-org,
debate, rehearsal, ambient, llm-keys, new), ad altre viste, worker, docs.
Nessuna logica di business, routing, data fetching, auth, API, metadata,
nome pubblico di componente o prop: create, clone/deploy da template,
install da catalogo, edit, chat, invoke, delete e kill-switch restano
semanticamente identici, cambiano solo presentazione, gerarchia e stati
visivi. Il pannello Agent safety (kill-switch) conserva semantica e handler:
solo allineamento visivo e feedback con live-region.

## Cosa deve capire l'utente in 5 secondi

1. **Hub - quali agenti ho e quale sto vedendo.** La colonna laterale della
   vista Agents e una lista di righe hairline con solo metadati reali del
   payload lista (`AgentRecord`: nome, handle quando presente, provider e
   modello quando presenti, data di creazione quando presente). L'agente
   selezionato dal percorso corrente si legge senza solo colore: barra
   laterale, peso maggiore, testo "Selected" e `aria-current="page"`.
   Il payload lista non porta stato ne versione: non si inventano.
2. **Hub - come crearne uno.** Una sola azione primaria per vista: il
   bottone "New agent" in testa alla lista (link esistente, invariato).
   Sotto, i template installabili sono righe con metadati reali del payload
   catalogo (`MarketplaceAgent`: nome, slug come handle, descrizione,
   categoria, tag, versione). Quando la fetch del catalogo fallisce, lo
   stato e un errore distinto con retry verso la stessa fetch esistente:
   gli starter built-in restano installabili ma sono etichettati come
   starter, mai mostrati come risultati del catalogo.
3. **Dettaglio - stato, modello e kill-switch dell'agente.** Identita in
   testa (nome, handle, id, data di creazione quando presente), poi modello
   e integrazioni con valori mancanti detti esplicitamente ("Not
   configured", mai vuoto e mai "None"), poi il pannello Agent safety con
   lo stato del kill-switch come testo e l'azione esistente, poi il prompt
   di sistema quando presente. Le azioni (Edit profile, Chat in room, Test
   invoke, Delete) restano con lo stesso ordine e gli stessi handler. Il
   payload dettaglio non porta versioni ne storico deploy: non si inventano
   sezioni.

## Gerarchia (dall'alto in basso, ordine funzionale invariato)

### Hub (/agents)

1. Header pagina dal layout condiviso (`ConsolePageHeader`, invariato) con
   feedback globale del context gia presente (`ConsoleFeedback` nel layout)
   e colonna laterale agenti a sinistra su desktop, sopra al contenuto su
   mobile.
2. Colonna laterale: etichetta "Agents", azione primaria "New agent",
   eventuale hint primo avvio esistente (testo invariato, superficie su
   token warning con varianti dark gia presenti), poi la lista agenti come
   righe hairline in un unico pannello con divisori.
3. Pannello introduttivo esistente (testo e link esistenti invariati:
   AI Agent Platform, Automations, Chatbot builder), allineato a token.
4. Feedback locale della pagina (install da template): `ConsoleFeedback`
   con live-region al posto del paragrafo colorato senza `role`.
5. Sezione template: intestazione con link esistente al marketplace
   completo, poi righe hairline una per template (icona, nome, handle da
   slug, descrizione a capo senza troncamento forzato su mobile, categoria
   e tag in chip da token a 12px, versione in mono quando presente nel
   payload, bottone Install esistente). Senza sessione, il motivo del
   bottone disabilitato e visibile accanto al controllo (pattern hint di
   Onboarding gia usato nel repo), collegato con `aria-describedby`.

### Dettaglio (/agents/[id])

1. Identita: nome agente come titolo pannello (scala pannello da token,
   18px), handle, id in mono 12px, data di creazione in `<time>` quando il
   payload la porta.
2. Barra azioni esistente, stesso ordine: Edit profile, Chat in room,
   Test invoke, Delete, con target minimi 44px su `pointer: coarse`.
3. Sezioni etichettate con `aria-labelledby`: Model (provider/modello con
   capability badge esistenti, stato chiavi LLM esistente con bottone
   Configure keys, rate limit, capabilities), Integrations (context fetch,
   tool execute, tools schema), Agent safety, System prompt quando presente.
   Superfici su token (`border-border`, `bg-card` o `bg-surface-card`,
   raggio 2px da token Fase 3), valori mancanti con testo esplicito.
4. Nessun input di testo esiste in questa vista: ogni controllo e un
   bottone o un link con testo visibile, quindi nessuna label mancante e
   da aggiungere; il pannello safety non ha input.

## Stati completi richiesti

### Hub

- **Loading catalogo:** skeleton con `aria-busy` nella sezione template
  mentre la prima fetch del marketplace e in corso. Gli starter non sono
  mostrati come catalogo durante il caricamento.
- **Catalogo popolato:** righe dai payload remoti, stato attivo non
  applicabile ai template (non sono agenti del progetto).
- **Errore catalogo:** blocco di errore distinto in sezione con retry che
  chiama la stessa `listMarketplaceAgents` esistente (stessi parametri).
  Sotto il blocco, gli starter built-in restano installabili in una
  sottosezione etichettata come starter, separata dal catalogo.
- **Catalogo vuoto (fetch riuscita, zero risultati):** `EmptyState`
  compatto con testo che dice che nessun template e pubblicato, distinto
  dall'errore. Gli starter built-in restano nella sottosezione starter
  etichettata, come nel caso errore.
- **Lista agenti vuota (sidebar):** `EmptyState` esistente invariato
  ("No agents"), con la descrizione esistente per progetto presente o
  assente. Con errore di caricamento dal context e lista vuota, testo
  distinto "Could not load agents. Use Reload above to try again." al
  posto del falso vuoto (il dettaglio dell'errore resta nel feedback del
  layout). Residuo dichiarato sotto per il primo paint.
- **Senza sessione:** la colonna mostra l'avviso esistente del layout
  ("Admin JWT required...") e i bottoni Install restano disabilitati con
  il motivo visibile accanto al controllo. Il ramo di errore esistente in
  `installTemplate` resta invariato come semantica.
- **Install in corso:** spinner e disabilitato esistenti sul bottone della
  riga, esito in `ConsoleFeedback` (notice `role=status` con il nome del
  template gia presente nel testo esistente, errore `role=alert`).

### Dettaglio

- **Loading agente:** skeleton con `aria-busy` al posto del solo testo con
  spinner, distinto dal non trovato (semantica esistente conservata).
- **Non trovato:** pannello esistente con bottone "Reload agents" che
  chiama la stessa `loadAgents` esistente.
- **Popolato:** sezioni sopra; valori assenti nel payload mostrati come
  "Not configured" (mai stringa vuota, mai "None").
- **Safety:** caricamento con testo esistente e spinner; errore di
  caricamento con `ConsoleFeedback` (`role=alert`) e bottone Retry che
  chiama la stessa `load` esistente del pannello (prima il bottone azione
  era solo disabilitato senza via di uscita visibile); esito del salvataggio
  con `ConsoleFeedback` (notice al successo, errore all'insuccesso).
  Handler, endpoint e `ConfirmDialog` esistenti invariati.
- **Delete:** `ConfirmDialog` esistente invariato; esito nel feedback
  globale del context reso dal layout.
- **Focus:** outline `--brand-text` globale `.fc-console` (Fase 3) su tutti
  i controlli della vista; nessun override locale che la rimuova.
- **Dark reale:** righe lista e pannelli migrati da classi fuori token
  (`bg-white/80`, `rounded-xl/2xl`, gradiente icona, `text-[9px]`) a token
  esistenti misurati in Fase 3. Nessun nuovo rescue globale.

## Interventi previsti per blocco

1. **Hub template:** stati loading, catalogo, errore con retry ed empty
   distinti; starter mai spacciati per catalogo; righe hairline con
   versione, categoria e tag da payload; feedback con `ConsoleFeedback`;
   motivo visibile del bottone Install disabilitato senza sessione;
   target coarse 44px su Install e Retry.
2. **Sidebar agenti (solo classi chrome):** righe hairline in pannello
   unico, selezione con barra, peso, testo "Selected" e `aria-current`,
   mono a 12px, hint primo avvio su token warning con dark, "New agent"
   con `aria-current` quando attivo e target coarse.
3. **Dettaglio:** gerarchia identita, azioni, Model, Integrations, safety,
   prompt; sezioni con `aria-labelledby`; valori mancanti espliciti;
   `<time>` per la data di creazione quando presente; superfici e raggi
   da token; target coarse sulle azioni standalone.
4. **Safety panel:** stesso componente e stessi prop; errore e esito via
   `ConsoleFeedback`; Retry sul primo caricamento fallito; superficie da
   token. Nessun cambio a fetch, PUT, stati o conferma.
5. **Dark reale:** verifica a screenshot light/dark desktop e mobile;
   token esistenti soltanto.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- Il payload lista e dettaglio (`AgentRecord`, `FluxyChatAgent`) non porta
  stato ne versione dell'agente: nessuna riga li mostra e nessuna sezione
  versioni o deploy viene inventata sul dettaglio. Lo stato operativo
  resta quello del kill-switch, gia leggibile come testo nel pannello
  safety.
- Il `hasLoaded` anti falso-empty della lista agenti vive nel context
  condiviso con le sotto-viste: non si tocca in questo step. Il primo
  paint puo mostrare per un istante lo stato vuoto della sidebar prima
  che l'effetto di caricamento parta (pattern identico a prima del restyle).
- `Section`/`Banner`/`Button` legacy in `app/components/ui.tsx` (raggi e
  ombre propri) e primitive condivise: non si toccano. Le superfici locali
  alle due pagine usano classi token dove il markup e locale.
- Il titolo visibile "Agents" del layout per tutte le sotto-viste e il
  pannello introduttivo della hub con i link esistenti: invariati (fuori
  perimetro singolo giro, sotto-viste successive).
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice.
