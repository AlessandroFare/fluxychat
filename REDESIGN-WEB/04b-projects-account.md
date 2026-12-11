# 04b - Viste Projects, Overview, account, Threads, Saved, Activities: design contract (Fase 4B, redesign-web)

Subagent: Fase 4B blocco viste Projects/Overview/account/Threads/Saved/Activities.
Direzione 1 «Alluminio e hairline» (`02-direzioni.md`), modalita dashboard
VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding di `01-audit-dashboard.md` sulle viste di
questo blocco (home: card identiche senza stato, dark fuori token, flash di sessione;
settings/account: falso empty su errore, label placeholder-only) e i pattern gia
adottati in `04b-layout.md`, `04b-rooms.md`, `04b-billing.md` (skeleton anti
falso-empty con guard di idratazione, ConsoleFeedback + Retry sulle stesse fetch
esistenti, label associate, tabular-nums, target coarse 44px, valori mancanti come
testo esplicito, mai «None» o stringhe vuote spacciate per dato).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione primaria per
sezione, stati completi e distinguibili, testo oltre al colore, nessun contenuto
inventato, niente em dash nel copy nuovo o toccato).

Perimetro: solo le viste sotto e i componenti montati solo da loro (verificato con
grep). Nessun tocco a chrome/layout (step 1), Rooms/Inbox/Agents/Settings/Billing
gia committate, worker, docs. Nessuna logica di business, routing, data fetching
oltre Refresh/Retry sulle stesse fetch esistenti, auth, API, metadata, nome pubblico
di componente o prop: create/switch project, rename, piano, preferenze notifiche,
digest, quiet hours, follow/unfollow salvate e mark-read restano semanticamente
identici, cambiano solo presentazione, gerarchia e stati visivi.
Componenti condivisi con viste gia rifatte NON toccati nel loro interno:
`RoomOfflineNotifySettings` (montato anche da Rooms e dalla chat) si tocca solo al
mount point di Notifications; `RoomPicker` (gia esteso in Fase 4B Settings con la
prop `label`) si usa solo tramite la prop esistente al mount point;
`ConsoleShell`, `ConsolePageHeader`, `ConsoleFeedback`, `Banner`, `Button`,
`Input`, `Panel`, `Section`, `EmptyState`, `SkeletonCard`, `FormField` e i client
SDK in `lib/` restano invariati.

## Inventario reale delle viste (mount dal codice)

| Vista | Path reale | Scopo in 1 riga | Azione primaria esistente |
|---|---|---|---|
| Overview | `/dashboard` (`HOSTED_PATHS.console`) | Dove sono: sessione e setup, stato Worker/SLO, scorciatoie operative | «Open rooms» oppure «Continue quickstart» secondo `consoleReady` |
| Projects | `/projects` | Elenco progetti del tenant, dettaglio, piano e quote | «New project» (se `canCreateProjects`), «Use in dashboard» per attivare |
| Profile | `/profile` -> redirect a `/users/[id]` | Reindirizza all'identita corrente (Clerk o subject JWT) | nessuna (redirect), la vista reale e `/users/[id]` |
| User profile | `/users/[id]` | Profilo utente e modifica nome/bio del profilo proprio | «Edit profile» / «Save» |
| Notifications | `/notifications` | Notifiche in-app (menzioni, DM) e preferenze digest, quiet hours, SMS per stanza | «Mark all read» / «Refresh», salvataggi preferenze |
| My activity | `/user-activity` | Feed cross-stanza di menzioni e notifiche dell'account | «Mark all read» / «Refresh» |
| Threads | `/threads` | Thread di risposta a cui si partecipa, con non letti | tab All/Unread e «Open thread» per riga |
| Saved | `/saved` | Messaggi salvati per dopo, con link alla stanza | «Refresh» |
| Activities | `/activities` | Eventi recenti webhook, agent run, automazioni del progetto | «Refresh», filtri per tipo e ricerca |

Componenti montati solo da queste viste (grep verificato, unico uso):
`WorkerHealthCard`, `SloOverviewCard`, `NotificationsOverviewCard`,
`InboxOverviewCard` (solo `/dashboard`); `DigestPreferencesCard`,
`QuietHoursCard` (solo `/notifications`).
`RoomOfflineNotifySettings` e' condiviso con Rooms/chat: fuori dal perimetro
interno, si interviene solo sul mount di Notifications (nessuna classe nuova
inventata sul componente).

## Cosa deve capire l'utente in 5 secondi

1. **Overview: dove sono i progetti e qual e' attivo.** La sezione Sessione dice
   in testo lo stato («Connected · {nome progetto}» gia esistente) e la checklist
   di setup mostra i passi fatti e quelli mancanti con icona e testo, non solo
   colore. Le sezioni Operate e Quick links sono righe hairline con label e
   descrizione reali dal modello di navigazione, non card identiche: nessuna KPI
   decorativa in prima impressione, i numeri veri gia in pagina (Worker, SLO,
   notifiche/inbox non letti) restano nelle loro card con `tabular-nums` e label
   complete.
2. **Projects: creare o aprire il progetto giusto senza ambiguita'.** La lista
   mostra per progetto nome, id, piano e stato di fatturazione dal payload
   (`plan.planName`, `plan.billingStatus`) o «No plan configured» esplicito.
   Il progetto attivo in dashboard ha il badge testuale «Active» gia esistente;
   la riga selezionata si legge anche senza colore (`aria-current`, peso).
   Il dettaglio mostra piano, versione pricing e quote mensili reali; quote e
   data di creazione assenti sono testo esplicito, mai stringa vuota.
3. **Account (profilo, notifiche, attivita'): le mie preferenze e il mio stato.**
   Profile mostra nome, email, bio e «Member since» reali del payload utente, con
   form di modifica etichettato. Notifications mostra le preferenze esistenti
   (digest, quiet hours, SMS per stanza) con i checkbox nativi gia in uso come
   pattern del repo (nessuna semantica switch nuova inventata), stati di
   caricamento dichiarati e non letti in testo. My activity mostra il feed con
   conteggio non letti in `tabular-nums`.
4. **Threads / Saved / Activities: righe leggibili.** Ogni riga mostra metadati
   reali dal payload (stanza, autore, tempo in `<time>`), empty ed errore sono
   distinti, i controlli standalone hanno target 44px su `pointer: coarse`.

## Stati completi richiesti per ciascuna vista

- **Loading (≠ empty):** prima dell'idratazione della sessione
  (`hasHydrated` da `useDashboardSession`, pattern Billing/Moderation) e durante
  il primo caricamento, skeleton o testo di stato con `aria-busy`. Mai il copy di
  empty, di «Connect a session» o di quickstart da completare al primo paint.
- **Empty vero:** sessione presente e zero elementi: `EmptyState` esistente con
  copy gia in pagina e azione esistente dove presente.
- **Errore con retry:** `ConsoleFeedback` in testa (pattern 04b) e, a lista vuota,
  blocco di errore nella sezione con Retry/Refresh che richiama la stessa fetch
  esistente (`load`, `loadThreads`, `reload`, `loadActivities`). Con dati gia
  presenti l'errore di refresh resta nel feedback e il contenuto resta visibile.
- **Senza sessione (≠ empty):** dopo idratazione senza JWT, stato «Connect a
  session» esistente con azione verso Quickstart dove gia presente. In
  `/user-activity` e `/activities` lo stato senza token non deve mostrare
  «No activity yet» come fosse un vuoto vero.
- **Nessun progetto:** in Overview la copy di sessione esistente resta distinta
  dallo stato connesso; in Projects l'empty distingue «Connect a session» da
  «No projects» come gia fa il codice; in Notifications e Activities il nome del
  progetto mancante e' testo esplicito («no active project selected» e simili),
  mai «none» in codice o stringa vuota spacciata per dato.
- **Dato mancante in riga:** piano assente, quote assenti, data di creazione
  assente sono testo esplicito gia presente o equivalente; mai «None».
- **Focus:** outline globale `.fc-console` (Fase 3) su tutti i controlli; nessun
  override locale che la rimuova.
- **Dark reale:** via token esistenti soltanto. Rimossi localmente alle viste:
  `bg-white/80`, `bg-slate-50`, `text-slate-*`, `bg-brand text-white
  hover:#e8614d` (in dark `bg-brand` console e' paper, testo bianco illeggibile),
  box errore/notice rosso/emerald hardcoded, ombre `shadow-[var(--shadow-2)]` e
  raggi `rounded-2xl/xl` sulle superfici toccate. Nessun nuovo rescue globale.

## Interventi previsti per vista

1. **Overview (`/dashboard` + 4 card sole-vista):** sezione Sessione su token
   (hairline, niente ombra) con guard `hasHydrated` anti flash quickstart;
   checklist su token (accent-text per i fatti, muted per gli opzionali);
   Operate e Quick links da griglia di card a righe hairline `divide-y` con le
   stesse voci, label e descrizioni del modello di navigazione; card Worker,
   SLO, Notifications, Inbox con superficie da token, numeri `tabular-nums`,
   stati testuali oltre al colore (gia presenti, conservati), target coarse sui
   controlli standalone. Nessuna voce, link o fetch nuova.
2. **Projects:** feedback via `ConsoleFeedback` al posto dei box hardcoded;
   avviso hosted via `Banner` warning esistente; lista a righe hairline su token,
   selezionato con `aria-current` e peso oltre al colore, attivo con badge
   testuale esistente; guard idratazione anti falso-empty e retry a lista vuota
   su `load`; label associate con `htmlFor`/`id` per nome progetto (crea e
   rename), piano, billing status e textarea sessione (label visibile nuova,
   descrizione esistente); bottoni crea/rename senza override hardcoded;
   «Created» e quote senza piano come testo esplicito; pannelli senza
   `rounded-2xl`; target coarse su Refresh e New project.
3. **Account:** `/profile` resta un redirect (solo `role="status"` sul testo di
   caricamento esistente); `/users/[id]` con label visibili e associate per nome
   e bio, `aria-busy` sul pannello di caricamento esistente, «Member since» in
   `<time>`; `/notifications` con guard idratazione, `ConsoleFeedback` + retry a
   lista vuota su `reload`, progetto mancante esplicito, tempi in `<time>`,
   conteggi `tabular-nums`, target coarse su Open room e Mark read;
   `DigestPreferencesCard` e `QuietHoursCard` con stato di caricamento visibile
   e motivo testuale quando i campi sono disabilitati perche' la preferenza
   principale e' spenta, checkbox nativi invariati come semantica;
   `/user-activity` con stati distinti (senza token ≠ vuoto ≠ errore con retry su
   `load`), tempi in `<time>`, conteggi `tabular-nums`, link «Open room» con
   target coarse (href esistente invariato).
4. **Threads:** tab con `role="tablist"`/`role="tab"` e `aria-selected` (pattern
   Rooms), guard idratazione, `ConsoleFeedback` + retry a lista vuota su
   `loadThreads`, autore radice etichettato, tempi in `<time>`, conteggi
   `tabular-nums`, «Open thread» con target coarse.
5. **Saved:** guard idratazione, `ConsoleFeedback` + retry a lista vuota su
   `load`, autore e stanza reali gia presenti in riga, `savedAt` in `<time>`,
   target coarse su Refresh.
6. **Activities:** stato senza token distinto dal vuoto (copy dell'errore
   esistente «Connect a project session first.»), guard idratazione,
   `ConsoleFeedback` + retry a lista vuota su `loadActivities`, label associate
   per ricerca (`htmlFor`/`id`) e per stanza tramite la prop `label` esistente di
   `RoomPicker` al mount point, filtri con `aria-pressed`, conteggi e pagina con
   `tabular-nums`, tempi in `<time>`, target coarse su Refresh, filtri e
   paginazione; progetto mancante come testo esplicito.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- `Section`/`Button`/`Input`/`Banner` legacy in `app/components/ui.tsx` (raggi e
  ombre propri) e primitive condivise: non si toccano in questo step. Le
  superfici locali usano classi token dove il markup e' della pagina.
- `/profile` resta un redirect senza vista propria: la progettazione del profilo
  vive in `/users/[id]`, che qui riceve solo label, stati e `<time>`.
- `RoomOfflineNotifySettings` interno invariato (condiviso con Rooms/chat): i
  suoi checkbox e il suo «Member {userId}» restano come sono; a Notifications si
  tocca solo il contenitore del mount point.
- Link «Open room» di `/user-activity` punta a `/rooms/{id}` mentre le altre
  viste usano `/rooms?room=...`: routing invariato per vincolo, segnalato qui.
- Conteggio membri, ultimo accesso e simili assenti dai payload di queste viste:
  non si inventano.
- Screenshot popolati solo via intercettazione locale delle risposte API nello
  script di cattura (dichiarato nel report): nessun dato inventato nel codice,
  nessun JWT vero.
