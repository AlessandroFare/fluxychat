# 04b - Vista Moderation (/moderation): design contract (Fase 4B, redesign-web)

Subagent: Fase 4B vista Moderation - Direzione 1 "Alluminio e hairline"
(`02-direzioni.md`), modalita dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding Moderation P1 di
`01-audit-dashboard.md` (contenuto segnalato troncato a una riga, barra bulk
non sticky, StatTile "None" ambiguo; positivi: ConfirmDialog gia presente),
pattern adottati in `04b-layout.md` (chrome) e `04b-rooms.md` (lista con
skeleton, empty vero, errore con retry sulla fetch esistente).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione
primaria per vista, stati completi e distinguibili, label visibili, target
44px su coarse per i controlli standalone, nessun contenuto inventato,
niente em dash nel copy nuovo o toccato).

Perimetro: `apps/dashboard/app/moderation/**` (solo `page.tsx`) e componenti
montati solo da questa vista (nessuno: RoomPicker, ConsoleFeedback,
ConfirmDialog, Section/Button/Input/Textarea/EmptyState/SkeletonCard e Badge
sono condivisi con altre viste, verificato con grep, e non vengono toccati).
Nessun tocco a chrome/sidebar/layout, altre viste, worker, docs. Nessuna
logica di business, routing, data fetching, auth, API, metadata, nome
pubblico di componente o prop: azioni approve/dismiss/ban/mute/delete,
blocco per-progetto (blocklist), invariati semanticamente. Le sezioni
blocklist create in una wave precedente (CRUD, import/export, refresh da
URL, toggle) restano funzionanti e con la stessa semantica: cambiano solo
presentazione, gerarchia e stati visivi.

## Cosa deve capire l'utente in 5 secondi

1. **Trovare le segnalazioni urgenti.** La coda "Escalation queue (HITL)" e il
   primo blocco operativo dopo header e filtri: contatore "Pending review"
   nelle StatTile, severita di ogni riga come testo piu colore (badge
   destructive/warning/outline da token, mai solo colore), stanza, autore
   quando il payload lo porta (`userId`), motivo o azione suggerita e
   timestamp assoluto gia presente (`formatDateTime`). Nessun metadato
   inventato: se `userId` manca, la riga non lo mostra.
2. **Leggere il contenuto per intero.** Il testo segnalato non e piu troncato
   a una riga: va a capo su piu righe (`whitespace-pre-wrap`, `break-words`),
   in coda e in cronologia. Un moderatore giudica il messaggio completo,
   senza dover aprire altrove.
3. **Agire in blocco con conferma.** Selezionando almeno un item compare in
   testa alla coda (sticky nel flusso della pagina, mai fixed) la barra bulk
   con conteggio selezione visibile ("N selected"), note di revisione e le
   azioni esistenti (Confirm suggested, Override warn/mute/delete, Dismiss),
   ciascuna con la sua ConfirmDialog gia presente. Senza selezione la barra
   non esiste e non occupa spazio.

## Gerarchia (dall'alto in basso, ordine funzionale invariato)

1. Header pagina (`ConsolePageHeader` da contract layout) e feedback globale
   `ConsoleFeedback` (error `role=alert`, notice `role=status`, invariati).
2. Filtri coda: label visibile "Room filter", `RoomPicker` invariato, bottone
   Refresh esistente (riusa `loadData`).
3. StatTile su token (hairline, raggio 2px, niente ombra): Pending review,
   Queue total, Top category, False positive rate. Valore mancante =
   "Unavailable" (mai "None", mai confondibile con zero vero); prima del
   primo caricamento = "Loading".
4. Coda segnalazioni: righe hairline con checkbox associata a label
   semantica (id + label, area cliccabile 44px su coarse), badge severita
   testo+colore, stanza e autore in mono, confidenza, contenuto completo,
   riga meta (motivo/azione suggerita, timestamp). Barra bulk sticky in
   testa alla lista quando `selected.size > 0`.
5. Manual mute/ban: label visibili per User ID e Mute seconds (oggi
   placeholder-only), bottoni e ConfirmDialog invariati, hint esistente
   come motivo visibile dei disabled.
6. Project blocklists: stessa superficie token della vista (righe hairline,
   chip di stato Active/Inactive con testo, metadati fonte/ultimo check
   reali), label visibili su crea/modifica/import, azioni esistenti con
   target minimi 44px su `pointer: coarse`. Nessun endpoint o semantica
   cambiati.
7. Review history: righe hairline, contenuto completo a capo, azioni e
   severita come badge testo+colore, autore/dt reali; timestamp assente =
   "Not recorded" (mai "None").

## Stati completi richiesti

- **Loading:** skeleton rows nella coda con `aria-busy` mentre `loading` e
  la coda e vuota, e anche prima che il primo effetto parta (guard
  `hasLoaded`, pattern Rooms: mai falso vuoto al primo paint). Con coda
  popolata e refresh in corso, la lista resta visibile con `aria-busy` sul
  contenitore.
- **Empty vero (token presente, zero eventi):** `EmptyState` compatto
  esistente, invariato ("No pending moderation events" con suggerimento di
  pulire il filtro stanza).
- **Senza sessione (nessun token):** testo guida esistente ("Select a
  session from Projects or Onboarding.") al posto del falso empty; nessun
  skeleton infinito. Il gate blocklist senza admin JWT resta com'e.
- **Errore:** `ConsoleFeedback` in testa (alert) e, con coda vuota, blocco
  di errore nella sezione coda con bottone Retry che chiama la stessa
  `loadData` esistente. Gli errori delle singole azioni restano nel
  feedback in testa.
- **Bulk senza selezione:** nessuna barra renderizzata.
- **Blocklist vuote:** `EmptyState` compatto esistente; senza admin JWT il
  testo guida esistente. Stati busy esistenti (`blBusy`) invariati.
- **Focus:** outline `--brand-text` globale `.fc-console` (Fase 3) su tutti
  i controlli della vista; ordine tab naturale: filtro, Refresh, checkbox
  della coda, azioni bulk (in testa alla lista quando presenti), form
  mute/ban, blocklist, cronologia.
- **Dark:** righe coda/blocklist e StatTile migrati da ombre e superfici
  legacy a token esistenti (`border-border`, `bg-card`, wash AA misurati in
  Fase 3 per badge destructive/warning/success). Nessun nuovo rescue
  globale.

## Interventi previsti per blocco

1. **Contenuto leggibile:** rimozione di `truncate` in coda e cronologia,
   wrap completo con `break-words`; metadati veri aggiunti solo dove il
   payload li porta gia (`userId` in coda e cronologia).
2. **Barra bulk sticky:** spostata in testa alla coda, `sticky top-14 z-10`
   nel flusso della pagina (non fixed; offset sotto l'header console sticky
   h-14, verificato con probe Playwright a scroll avvenuto), fondo opaco su
   token, conteggio
   "N selected", note con `aria-label`, classi coarse 44px sulle azioni.
   La riga coda non e piu un `<label>` che copre tutto: solo il controllo
   checkbox con la sua label attiva la selezione (finding P1 audit).
3. **Stati:** guard `hasLoaded` + `hasHydrated` anti falso-empty, skeleton
   invariato, errore in sezione con retry su `loadData`, "None" sostituito
   da stati espliciti nelle StatTile e in cronologia.
4. **Blocklists:** righe hairline al posto delle card con ombra, chip stato
   con testo invariata, label visibili su tutti gli input (crea, modifica,
   import) con id associati, target coarse sulle azioni standalone.
5. **Accessibilita:** checkbox con id/label semantica e testo "Select ..."
   per screen reader, severita come testo nel badge (colore come rinforzo),
   timestamp in `<time dateTime>`, label visibili per mute/ban e bulk.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- `Section`/`Button`/`Input`/`Textarea` legacy in `app/components/ui.tsx`
  (raggi/ombre propri) e `RoomPicker`: componenti condivisi con altre
  viste, non si toccano in questo step. Le superfici della vista usano
  classi token dove il markup e locale alla pagina. Unica eccezione di
  classe via prop esistente: sulla shell di questa sola vista
  `overflow-x-hidden` diventa `overflow-x-clip` (stessa resa di clipping,
  ma non crea uno scroll container che romperebbe lo sticky della barra
  bulk; verificato a probe: senza, la barra scorreva via).
- Conferma mute/ban condizionata alla completezza dei campi (finding P3
  audit): comportamento esistente, non si cambia semantica in un restyle.
- Orari relativi ("x minutes ago"): il payload porta `createdAt` assoluto e
  il formato esistente e assoluto; nessun nuovo formato inventato.
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice.
