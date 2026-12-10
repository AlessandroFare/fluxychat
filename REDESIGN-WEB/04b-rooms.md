# 04b - Vista Rooms (/rooms): design contract (Fase 4B, redesign-web)

Subagent: Fase 4B vista principale · Direzione 1 «Alluminio e hairline»
(`02-direzioni.md`), modalita dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding Rooms P1 e trasversali di
`01-audit-dashboard.md`, contract chrome di `04b-layout.md` (skip-link unico nel
root layout, H1 console da token via `ConsolePageHeader`, pattern feedback
`ConsoleFeedback`/`Banner`, `EmptyState`/`SkeletonCard` esistenti).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione primaria
per vista, stati completi e distinguibili, label visibili, target 44px su
coarse, nessun contenuto inventato, niente em dash nel copy nuovo o toccato).

Perimetro: `apps/dashboard/app/rooms/**` e componenti montati solo da questa
vista (`RoomTypeSelect`, verificato con grep: unico uso in `rooms/page.tsx`).
Nessun tocco a chrome/sidebar/layout, altre viste, worker, docs. Nessuna logica
di business, routing, data fetching, auth, API, metadata, nome pubblico di
componente o prop: handler di creazione, rename, delete, membri e toggle
Confidential (wave E2EE) restano semanticamente identici, cambiano solo
presentazione, gerarchia e stati visivi. Testi esistenti riordinati o
etichettati meglio, nessuna feature inventata.

## Cosa deve capire l'utente in 5 secondi

1. **Aprire una stanza esistente.** La lista «Your rooms» e il primo blocco
   operativo dopo la creazione: righe hairline con nome, tipo e data di
   creazione reali dal payload lista (`FluxyChatRoom`: `id`, `type`, `name`,
   `created_at`, `unreadCount`, `encryptionMode`). Conteggio membri e ultimo
   accesso non sono nel tipo lista: non si inventano, le righe non li mostrano.
   La riga selezionata si legge senza solo colore: barra laterale, peso
   maggiore e `aria-current`.
2. **Creare una stanza.** Una sola azione primaria visibile: il form nominato
   (nome + tipo) con bottone «Create» primario. Le due vie preset (Decision
   Room, Enterprise Agent Room) sono secondarie outline con hint testuale
   visibile accanto al bottone che dice quando usarle (contenuto ripreso dai
   tooltip e dal paragrafo esplicativo esistenti, link esistenti conservati).
3. **Stato sessione onesto.** Senza JWT la lista dice «Connect a session»
   (copy esistente da `roomsListEmptyCopy`, test invariati): non e un vuoto
   finto, e lo stato senza progetto resta semanticamente invariato.

## Gerarchia (dall'alto in basso, invariata come ordine funzionale)

1. Header pagina (`ConsolePageHeader` da contract layout: breadcrumb, H1
   console 24px da token, progetto attivo nella descrizione esistente).
2. Feedback globale: `ConsoleFeedback` (error `role=alert`, notice
   `role=status`, pattern Fase 3) al posto dei due `Banner` condizionali;
   il `Banner` warn per il seed Confidential resta com'e.
3. Pannello assistente (`AssistantRoomPanel`, invariato) e sezione Sessione
   con «Load rooms» (fetch esistente, riusata anche dal retry della lista).
4. Creazione: form primario (nome con label visibile, tipo con hint visibile
   da `RoomTypeSelect`, «Create» primario), toggle Confidential con
   descrizione quando attivo, import JSON secondario, poi blocco preset
   secondario con hint visibili per ciascuna via.
5. Lista e dettaglio affiancati su desktop, impilati su mobile: pannello
   lista su token (`border-border`, `bg-surface-card`, raggio 2px), pannello
   dettaglio con rename etichettato, folder con label associata, tab
   Chat/Members/Advanced con semantica tab e selezione non solo colore.

## Stati completi richiesti

- **Loading lista:** skeleton rows con `aria-busy` (`SkeletonCard` esistente,
  pattern Automations). Mai lo stato vuoto durante il load: il guard usa
  `loading` e un flag «primo caricamento completato» cosi il primo paint con
  token non mostra il falso vuoto prima che l'effetto parta.
- **Empty vero (token presente, zero stanze):** `EmptyState` compatto con
  titolo e descrizione esistenti da `roomsListEmptyCopy` e azione «Create a
  room» che porta al form (stesso scroll handler esistente).
- **Senza sessione (nessun JWT):** stesso `EmptyState` con copy «Connect a
  session» esistente, nessuna azione di creazione (semantica invariata,
  verificata da `e2e/rooms.kernel.smoke.spec.ts`).
- **Errore di caricamento:** `ConsoleFeedback` in testa (alert) e, nel
  pannello lista con lista vuota, blocco di errore con retry che chiama la
  stessa `loadRooms` esistente. Errori di altre azioni (crea, rename) con
  lista popolata restano visibili solo nel feedback in testa.
- **Folder vuote:** riga «Empty» esistente invariata; folder senza stanze non
  nascondono il gruppo «No folder».
- **Dettaglio senza selezione:** «Select a room.» invariato.
- **Membri:** loading testuale esistente con `role=status`; empty membri e
  rimozione con `ConfirmDialog` invariati.
- **Disabilitati con motivo visibile:** i controlli che richiedono admin JWT
  o token mantengono gli handler e i disabled esistenti; le spiegazioni gia
  presenti in pagina (hint admin sopra la sezione dettaglio, copy empty senza
  sessione) restano il motivo visibile.
- **Focus:** outline `--brand-text` globale `.fc-console` (Fase 3) su tutti i
  controlli della vista; nessun override locale che la rimuova.
- **Dark:** superfici lista/dettaglio e bottone rimozione membri migrati da
  `bg-white/90` e rosso hardcoded a token esistenti (`bg-surface-card`,
  `border-border`, wash destructive AA misurato in Fase 3). Nessun nuovo
  rescue globale.

## Interventi previsti per blocco

1. **Creazione:** «Create» unico primario; Decision Room ed Enterprise Agent
   Room fuori dalla griglia primaria, outline, ciascuna con hint visibile
   (riuso del testo di tooltip e paragrafo esistenti, href conservati);
   rimozione dei `title` come sola spiegazione.
2. **Stati lista:** skeleton con `aria-busy`, empty vero via `EmptyState`,
   errore con `ConsoleFeedback` + retry su `loadRooms`, guard anti
   falso-empty in ogni fase del primo caricamento.
3. **Form:** label visibile per nome stanza in modifica (oggi placeholder
   only), label associata per folder (oggi span), label visibili per nuovo
   nome folder e userId membro, hint tipo stanza collegato con
   `aria-describedby` (in `RoomTypeSelect`, solo vista rooms), descrizione
   Confidential collegata al checkbox, target minimi 44px su
   `pointer: coarse` per i controlli standalone principali (Create, preset,
   Load, Save, Add folder, Add member, Move to folder, elimina folder).
4. **Lista e dettaglio:** pannelli da token, righe hairline con metadati reali
   (tipo, data di creazione, non letti con `tabular-nums`), hover e focus
   completi, selezione leggibile senza solo colore (`aria-current`, barra,
   peso), tab con `role=tablist/tab` e `aria-selected`.
5. **Dark reale:** verifica a screenshot light/dark desktop e mobile;
   token esistenti soltanto.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- `Section`/`Banner`/`Button` legacy in `app/components/ui.tsx` (raggi e
  ombre propri): componente condiviso con altre viste, non si tocca.
- `AssistantRoomPanel`, `RoomHealthCard`, `RoomScheduledCompose`: montati solo
  da rooms ma fuori dai finding di questo step; invariati.
- Eliminazione folder immediata senza conferma (finding P3 audit): aggiungere
  conferma sarebbe un cambio di comportamento, rinviato a decisione dedicata.
- Conteggio membri e ultimo accesso in lista: assenti dal payload
  `FluxyChatRoom`, non inventati.
- Screenshot popolati solo via intercettazione locale delle risposte API nello
  script di cattura (dichiarato nel report): nessun dato inventato nel codice.
