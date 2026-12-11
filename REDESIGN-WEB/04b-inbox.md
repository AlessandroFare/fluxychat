# 04b - Vista Inbox (/inbox): design contract (Fase 4B, redesign-web)

Subagent: Fase 4B vista Inbox - Direzione 1 "Alluminio e hairline"
(`02-direzioni.md`), modalita dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding Inbox di `01-audit-dashboard.md`
(pannelli Approvals/Ops sopra il feed personale, tab senza semantica,
conteggio tab All sempre 0, input follow-up placeholder-only, stati
incoerenti tra sezioni), pattern adottati in `04b-layout.md` (chrome),
`04b-rooms.md` (tab con `role=tablist/tab` e `aria-selected`, skeleton,
empty vero, errore con retry sulla fetch esistente) e `04b-moderation.md`
(guard `hasHydrated`/`hasLoaded` anti falso-empty, `ConsoleFeedback` in
testa, blocco errore in sezione con Retry, metadati in `<time>`).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard)
caricate; `web-design-guidelines` non installata, principi applicati
(una azione primaria per vista, stati completi e distinguibili, label
visibili, target 44px su coarse per i controlli standalone, nessun
contenuto inventato, niente em dash nel copy nuovo o toccato).

Perimetro: `apps/dashboard/app/inbox/**` (`page.tsx`; `layout.tsx` metadata
invariato) e i componenti montati solo da questa vista. Grep verificato:
`ApprovalsInboxPanel` e `OpsInboxPanel` (`app/components/`) sono importati
solo da `inbox/page.tsx`, nessun altro uso nel repo, quindi le loro classi
interne sono nel perimetro a nomi pubblici e props invariati
(`memberJwt`, `adminJwt` restano gli unici props). Nessun tocco a
chrome/sidebar/layout, altre viste, worker, docs. Nessuna logica di
business, routing, data fetching, auth, API, metadata, nome pubblico di
componente o prop: le azioni esistenti (approve/reject ed export HITL,
approve/complete processi Ops, mark read, snooze/unsnooze, follow-up,
apertura stanze) restano semanticamente identiche, cambiano solo
presentazione, gerarchia e stati visivi. Conteggi e stati derivano solo
dai dati gia caricati dalla pagina o dai payload gia letti dai pannelli.

## Cosa deve capire l'utente in 5 secondi

1. **Il suo feed personale, per primo.** Dopo header e feedback, il primo
   blocco operativo e il feed personale: tab All/Mentions/Unread/Snoozed/
   Follow-ups con conteggi reali in testo (All = lunghezza del feed items
   gia caricato, non piu 0 fisso), poi Items feed, menzioni, stanze non
   lette, snoozed e follow-up. Ogni riga mostra solo metadati reali del
   payload: tipo, stanza, mittente, conteggio non letti, anteprima, date
   (`<time dateTime>`, numeri e date con `tabular-nums`), stato come testo
   (es. "unread"), mai solo colore.
2. **Code azionabili senza coprire il feed.** Approvals e Ops non stanno
   piu sopra il feed: sono dopo il feed personale, chiuse di default,
   con riga di intestazione sempre visibile che dice quanti item sono in
   attesa ("N pending" per Approvals, "N waiting" per Ops, testo
   "Loading ..." durante il primo caricamento, mai un falso 0). Si
   espandono in loco con un bottone `aria-expanded` senza perdere il
   contesto del feed; le azioni interne restano le stesse.
3. **Stato sessione onesto.** Senza token (sessione idratata) il blocco
   principale e "Connect a session" con azione esistente verso
   l'onboarding: non e un vuoto finto e non si vedono tab inerti.

## Gerarchia (dall'alto in basso)

1. Header pagina (`ConsolePageHeader`, invariato) e feedback globale
   `ConsoleFeedback` (error `role=alert`, pattern Moderation) al posto
   del `Banner` nudo.
2. Feed personale: riga Refresh esistente + tab. Tab con semantica del
   pattern Rooms gia committato (`app/rooms/page.tsx:934`): contenitore
   `role=tablist` con `aria-label`, bottoni `role=tab` con
   `aria-selected`, selezione leggibile senza solo colore (fondo, peso,
   bordo), conteggio in testo quando maggiore di 0 (All incluso, dal
   feed gia caricato). Nessun handler freccia tastiera esiste nel repo
   per questo pattern (verificato con grep in rooms) e nessun
   `role=tabpanel` nel pattern Rooms: si adotta il pattern cosi com'e
   per coerenza di campagna, gap dichiarato sotto.
3. Items feed (solo tab All, come oggi, primi 12) e indicatori live,
   conteggio "N items in feed" invariato.
4. Sezioni filtrate per tab: Mentions of you, Unread rooms, Snoozed,
   Follow-ups, nello stesso ordine attuale. Stato vuoto Unread reso con
   `EmptyState` come le altre sezioni (oggi e un `<p>` nudo). Form
   follow-up con label visibili per Room id e Note (oggi placeholder-only).
5. Code operative dopo il feed, sotto `token` come oggi:
   `ApprovalsInboxPanel` poi `OpsInboxPanel`, ciascuno su superficie
   `Section` esistente (condivisa, non toccata) con intestazione
   collassabile interna: bottone di espansione `aria-expanded` +
   `aria-controls`, conteggio pending in testo con `tabular-nums`,
   corpo nascosto quando chiuso (`hidden`). Polling esistente dei
   pannelli invariato: i conteggi si aggiornano anche da chiusi.

## Stati completi richiesti

- **Loading:** skeleton `SkeletonCard` con contenitore `aria-busy` e
  label per il feed personale (prima dell'idratazione e al primo fetch,
  pattern Moderation; mai il copy empty al primo paint). Nota di
  implementazione verificata a probe: lo store SDK azzera `isLoading`
  subito dopo averlo impostato (`setError(null)` in `reload`), quindi
  durante il fetch il flag non e osservabile; il primo caricamento e
  derivato in pagina da token presente, summary assente, errore assente.
  Ogni pannello (Approvals, Ops) mostra il suo skeleton al primo
  caricamento con `aria-busy`, dentro il corpo espanso e, da chiuso,
  come riga di caricamento visibile sotto l'intestazione collassabile:
  i refresh periodici non riproducono lo skeleton su contenuto presente.
  Guard `hasLoaded` interna ai pannelli: finche il primo caricamento non
  finisce, nessun conteggio 0 e nessun empty.
- **Empty veri:** per sezione con `EmptyState` compatto esistente
  (mentions, snoozed, follow-up) e, per Unread, `EmptyState` con titolo
  "You are caught up" (testo esistente). Nei pannelli chiusi l'empty e
  il conteggio 0 in intestazione; espansi restano i testi esistenti
  ("No pending approvals for your user id.", "No process work waiting."
  con link esistente a /ops).
- **Errore:** `ConsoleFeedback` in testa (alert) e, con feed vuoto,
  blocco di errore nella sezione feed con bottone Retry che chiama la
  stessa `reload` esistente (pattern Moderation). Il caso `!data` senza
  errore ne' loading non mostra piu il falso empty "No inbox data":
  mostra lo stesso blocco di errore con Retry. Nei pannelli l'errore e
  visibile anche da chiusi, con `role="alert"` e Retry sulla `load`
  esistente del pannello; gli errori di singole azioni restano li.
- **Senza sessione:** guard `hasHydrated` da `useDashboardSession`
  (pattern Moderation): prima dell'idratazione skeleton, dopo senza
  token solo `EmptyState` "Connect a session" esistente. Approvals e
  Ops restano montati solo con token, come oggi.
- **Disabilitati con motivo visibile:** Refresh feed disabilitato senza
  client o in loading (invariato), Add follow-up disabilitato senza
  Room id (invariato), export HITL con hint esistente "Owner or admin
  token required." invariato.
- **Focus:** outline `--brand-text` globale `.fc-console` (Fase 3) su
  tutti i controlli della vista; nessun override locale. Target minimi
  44px su `pointer: coarse` per i controlli standalone (tab, Refresh,
  azioni riga, bottoni dei pannelli, input e bottoni form follow-up ed
  export) con la classe coarse gia usata in Rooms/Moderation.
- **Hover:** solo cambio fondo 80-120ms sulle righe (budget MOTION 1-2);
  nessuna riga intera cliccabile: si entra nelle stanze solo dai link
  esistenti, le azioni restano i bottoni esistenti.
- **Dark:** superfici locali migrate a token esistenti dove il markup e
  locale (raggi `rounded-sm` da token Fase 3 al posto di pill e `lg`
  locali, tabule `tabular-nums`, wash esistenti). Nessun hex hardcoded
  nuovo; nessuna modifica a `Section`/`Panel`/`Button` condivisi.

## Interventi previsti per blocco

1. **Riordino gerarchia in `inbox/page.tsx`:** tab e feed personale
   prima; Approvals/Ops dopo le sezioni personali, chiusi di default
   dentro i pannelli (stato interno, props invariate).
2. **Tab semantiche:** pattern Rooms (`tablist`/`tab`/`aria-selected`),
   selezione non solo colore, conteggi in testo, conteggio All reale
   dal feed gia caricato.
3. **Stati:** `hasHydrated` + skeleton con `aria-busy`, `ConsoleFeedback`
   + blocco errore con Retry su `reload`, rimozione del falso empty
   `!data`, Unread empty via `EmptyState`.
4. **Righe:** metadati reali con `tabular-nums` e `<time dateTime>`,
   meta a 12px (niente piu 10-11px locali), anteprime a capo senza
   troncamento (`break-words`, nessun `truncate` aggiunto), label
   visibili e id per gli input follow-up, target coarse 44px.
5. **Pannelli:** intestazione collassabile con conteggio in testo,
   skeleton primo caricamento, errore visibile da chiuso con Retry,
   reply HITL con `aria-label`, timestamp HITL in `<time>`, raggi da
   token. Azioni e polling invariati.
6. **Dark reale:** verifica a screenshot light/dark desktop e mobile;
   token esistenti soltanto.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- Pattern tab senza `role=tabpanel` e senza navigazione a frecce:
  e il pattern Rooms committato; introdurre frecce e tabpanel completi
  sarebbe un nuovo pattern non presente nel repo.
- `Section`/`Banner`/`Button` legacy in `app/components/ui.tsx`
  (raggi e ombre propri): componenti condivisi con altre viste, non si
  toccano in questo step. Il box di conferma HITL in `ApprovalsInboxPanel`
  mantiene le classi amber esistenti con varianti dark gia presenti.
- Items feed limitato a 12 e alla sola tab All: comportamento esistente
  dal payload, invariato.
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice.
