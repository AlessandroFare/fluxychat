# 04b - Vista Billing (/billing): design contract (Fase 4B, redesign-web)

Subagent: Fase 4B vista Billing - Direzione 1 "Alluminio e hairline"
(`02-direzioni.md`), modalita dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding Billing di `01-audit-dashboard.md`
(caricamento manuale obbligatorio senza stato di freshness dichiarato, barre
quota senza `progressbar` e comunicate solo a colore, skeleton custom, CTA
upgrade duplicate fuori dalle varianti Button), pattern adottati in
`04b-layout.md` (chrome), `04b-rooms.md` (skeleton anti falso-empty,
`ConsoleFeedback` + Retry, `tabular-nums`, label associate, target coarse
44px), `04b-moderation.md`, `04b-inbox.md` e `04b-settings.md` (contratto
stati, valori mancanti espliciti, dark da token).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione
primaria per sezione, stati completi e distinguibili, valori in testo oltre
al colore, target 44px su coarse per i controlli standalone, nessun
contenuto inventato, niente em dash nel copy nuovo o toccato).

Perimetro: `apps/dashboard/app/billing/**` (`page.tsx`; `layout.tsx`
metadata invariato) e i componenti montati solo da questa vista (nessuno:
`ConsoleShell`, `ConsolePageHeader`, `ConsoleFeedback`, `Section`/`Button`/
`Panel` legacy in `app/components/ui.tsx`, `Skeleton`, `formatNumber`,
`fetchWorkerJson` sono condivisi con altre viste, verificato con grep, e non
vengono toccati). I dati piani vengono da `lib/plan-catalog.ts`
(`PUBLIC_PLAN_CATALOG`, condiviso con home e pricing gia rifatte): non si
modificano i dati, solo come la pagina Billing li presenta. Prezzi, piani,
quote, soglie gia presenti nei dati e link esistenti restano invariati:
nessun claim o numero nuovo.
Nessun tocco a chrome/sidebar/layout, altre viste, worker, docs. Nessuna
logica di business, routing, data fetching, auth, API, metadata, nome
pubblico di componente o prop: `loadPlan` (GET `/billing/plan`),
`handleUpgrade` (POST `/billing/checkout` con validazione redirect esistente)
e `handlePortal` (POST `/billing/portal`) restano semanticamente identici.
Nessuna nuova API Next viene usata: solo presentazione in un client
component esistente (verificato in `node_modules/next/dist/docs`) e riuso
dei pattern 04b gia committati.

Decisione freshness (dal codice, motivata): la pagina oggi carica solo su
click esplicito ("Load plan and usage", poi "Refresh" in fondo) e non ha
nessun polling ne' auto-load. Questo step non introduce ne' auto-load ne'
polling (cambierebbe la semantica di data fetching): il finding si risolve
esplicitando lo stato. Il payload di `/billing/plan` non contiene nessun
timestamp del server (solo `plan`, `usage`, `monthKey`,
`paymentsEnabled`), quindi non si mostra un "ultimo aggiornamento server"
che non esiste. Si mostra invece, solo dopo un caricamento riuscito,
"Last loaded ..." con data e ora locali del browser nel momento in cui la
fetch esistente e' completata (dato gia disponibile al client, nessuna
nuova fetch), e il bottone Refresh esistente viene reso evidente in testa
alla sezione piano corrente, con stato "Refreshing..." mentre la stessa
fetch e' in corso. Senza caricamento riuscito, nessun timestamp viene
mostrato.

## Cosa deve capire l'utente in 5 secondi

1. **Piano corrente e stato pagamento.** La sezione "Current Plan" dice
   subito nome piano (chip con etichetta testuale, prezzo da
   `PUBLIC_PLAN_CATALOG` invariato), `billingStatus` in testo nella
   descrizione esistente e periodo di utilizzo `monthKey` quando presente.
   Nella griglia "Plan Comparison" il piano corrente e' distinto con testo
   ("Current Plan" gia in pagina, tenuto invariato) oltre al bordo: mai
   solo colore.
2. **Uso contro limiti, in testo.** La sezione "Monthly Usage" mostra per
   ogni metrica "X of Y" con `tabular-nums`, percentuale in testo quando il
   limite e' finito, e stato testuale oltre al colore solo dalle soglie gia
   presenti nel codice (avviso a 80% gia in pagina, riempimento rosso a 90%
   gia descritto in pagina, limite raggiunto quando usato >= limite).
   "Unlimited" resta il testo gia esistente quando il limite e' -1. Nessuna
   soglia nuova viene inventata.
3. **Prossima azione.** Una sola famiglia di azioni primarie per sezione,
   tutte gia esistenti: checkout upgrade (`handleUpgrade`) nella sezione
   piano corrente e nelle card piano, "Manage Subscription" (portal) quando
   `billingStatus` e' "active", "Load plan and usage" quando il piano non e'
   ancora caricato, "Refresh" come azione secondaria evidente per ricaricare
   gli stessi dati. Senza pagamenti abilitati resta in testo il motivo
   esistente (host beta senza Stripe, piano Free, override operatore in
   Projects).

## Gerarchia (dall'alto in basso, ordine funzionale invariato)

1. Header pagina (`ConsolePageHeader`, invariato) e feedback globale
   `ConsoleFeedback` (error `role=alert`, pattern 04b) invariati.
2. Stato iniziale quando nessun piano e' caricato: sezione "Load plan and
   usage" con bottone primario esistente (`billing-load-btn` invariato per
   i test esistenti). Senza sessione completa (admin JWT o progetto attivo
   assenti dopo idratazione) il bottone resta disabilitato e l'elenco
   esistente con link a `/onboarding`, `/projects` resta il motivo visibile,
   invariato nel testo logico.
3. Piano corrente: titolo, descrizione con stato e periodo esistenti piu'
   "Last loaded ..." solo a caricamento riuscito; azioni in testa:
   "Refresh" esistente (secondario, evidente) e "Manage Subscription"
   esistente quando attiva. Chip piano con nome e prezzo in testo.
4. "Monthly Usage": avviso soglia esistente a 80% invariato, poi le tre
   barre con semantica corretta e valori testuali. La prosa tecnica su
   `402 quota_exceeded` resta, senza spingere altro contenuto.
5. "Budget guardrails": testi e link Cloudflare esistenti invariati (solo
   superficie: target coarse sui link/bottoni standalone della vista).
6. "Plan Comparison": card da `PUBLIC_PLAN_CATALOG` senza modifiche ai dati;
   piano corrente distinto con testo, bottoni upgrade esistenti con stessa
   semantica per chiave piano. Il bottone Refresh in fondo alla pagina viene
   rimosso perche' spostato in testa (stessa azione, stessa `loadPlan`).

## Stati completi richiesti

- **Loading primo caricamento:** prima dell'idratazione della sessione
  (`hasHydrated` da `useDashboardSession`, pattern Moderation/Inbox) e
  durante la prima `loadPlan`, skeleton con `aria-busy` e testo di stato
  "Loading plan and usage". Mai il copy di empty o il bottone disabilitato
  spacciato per stato senza sessione al primo paint.
- **Empty vero / non ancora caricato:** nessun piano caricato con sessione
  completa non e' un vuoto: e' la guida "Load plan and usage" esistente.
  Non esiste uno stato "nessun piano" distinto nel payload (il piano libero
  arriva come `planName` free dal Worker): non se ne inventa uno.
- **Senza sessione:** dopo idratazione, senza admin JWT e/o senza progetto
  attivo, sezione guida esistente con elenco puntato e link reali, bottone
  disabilitato con motivo visibile. Nessuno skeleton infinito.
- **Errore:** `ConsoleFeedback` in testa (alert) invariato e, con nessun
  piano caricato, blocco di errore nella sezione iniziale con bottone Retry
  che chiama la stessa `loadPlan` esistente (pattern Rooms/Moderation).
  Con piano gia' caricato, un errore di Refresh resta nel feedback in testa
  e il contenuto precedente resta visibile con `aria-busy` sul contenitore.
- **Refresh in corso con dati presenti:** il contenuto resta visibile, il
  bottone mostra "Refreshing..." ed e' disabilitato, nessun skeleton sopra
  i dati gia' presenti, nessuno spinner infinito.
- **Errori checkout/portal:** invariati nel `ConsoleFeedback` in testa con
  gli stessi testi esistenti (incluso `billing_not_configured`).
- **Focus:** outline globale `.fc-console` (Fase 3) su tutti i controlli;
  nessun override locale che la rimuova. Target minimi 44px su
  `pointer: coarse` per i controlli standalone (Load, Refresh, Manage
  Subscription, Upgrade, link guida) con la classe coarse gia usata nelle
  viste 04b precedenti.
- **Hover:** solo cambio fondo 80-120ms (budget MOTION 1-2) ereditato dalle
  varianti Button esistenti; rimossi gli override locali con ombra e hover
  hardcoded fuori token sulle CTA upgrade.
- **Dark reale:** via token esistenti soltanto. Rimossi localmente a questa
  vista: override `bg-brand text-white shadow-md hover:#e8614d` sulle CTA
  upgrade (in dark `bg-brand` console e' paper, testo bianco illeggibile),
  chip piano paid `emerald-100/900` hardcoded, stili inline per il layout
  azioni e per il Refresh. Le CTA upgrade della sezione corrente usano la
  variante `primary` esistente del Button legacy e quelle delle card la
  variante `outline` esistente (stessi handler, stessi disabled, stessa
  semantica). Nessun nuovo rescue globale.

## Interventi previsti per blocco

1. **Quote leggibili:** su ogni barra finita, `role="progressbar"` con
   `aria-valuemin=0`, `aria-valuemax` = limite, `aria-valuenow` = usato
   limitato al massimo (mai oltre il max per ARIA), `aria-valuetext` =
   "X of Y (P%)" con numeri formattati da `formatNumber` esistente. Testo
   visibile "X of Y" oltre al colore, percentuale in testo, `tabular-nums`
   su valori e percentuali. Stato testuale solo dalle soglie gia' presenti:
   "Limit reached" se usato >= limite, "90% or more used" se P >= 90,
   "80% or more used" se P >= 80. Per limite illimitato (-1) o assente la
   barra non dichiara un progresso finito: resta decorativa `aria-hidden`
   e il testo dice "Unlimited" come oggi.
2. **Freshness onesta:** stato `lastLoadedAt` locale impostato solo al
   successo di `loadPlan`, mostrato come "Last loaded ..." con
   `formatDateTime` esistente in un `<time>`; Refresh promosso in testa
   alla sezione piano corrente con stato loading; rimosso il Refresh in
   fondo. Nessun polling, nessun auto-load, nessun timestamp server
   inventato (il payload non ne contiene).
3. **Gerarchia piani e azioni:** chip piano corrente su token con nome in
   testo; nella sezione corrente le due CTA upgrade esistenti (Starter,
   Pro) usano la variante `primary` in un contenitore `flex flex-wrap` al
   posto dello stile inline; nelle card la CTA upgrade resta per chiave
   piano con la stessa semantica ma resa secondaria outline su token
   (niente ombra, niente hex hover locale): la primaria visiva della vista
   resta quella della sezione piano corrente. Piano corrente distinto con
   testo invariato
   "Current Plan" oltre al bordo, prezzi e quote con `tabular-nums`.
4. **Stati:** guard `hasHydrated` anti falso-senza-sessione, skeleton primo
   caricamento con `aria-busy`, blocco errore con Retry su `loadPlan`
   quando nessun piano e' caricato, contenuto visibile durante Refresh.
5. **Accessibilita' e mobile:** barre come sopra, target coarse 44px sui
   controlli standalone, nessun contenuto a `truncate` aggiunto, griglia
   piani esistente invariata (gia' a colonna singola su mobile), nessun
   overflow orizzontale di pagina introdotto.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- `Section`/`Button`/`Panel` legacy in `app/components/ui.tsx` (raggi e
  ombre propri) e primitive condivise: non si toccano in questo step. Le
  superfici locali usano classi token dove il markup e' della pagina.
- Caricamento manuale: resta manuale per vincolo (nessun cambio di data
  fetching). Lo stato e' esplicito (guida iniziale distinta da empty e da
  errore, "Last loaded", Refresh evidente), ma l'auto-load all'apertura
  richiederebbe una decisione di comportamento dedicata.
- Prossima scadenza/renewal: il payload `/billing/plan` non porta date di
  scadenza o rinnovo (`billingStatus` e `monthKey` sono gli unici dati
  temporali): non si inventa nessuna data. "Last loaded" e' l'ora locale
  dell'ultimo caricamento riuscito in questa sessione browser, non una
  data del server.
- Doppia CTA upgrade nella sezione corrente (Starter e Pro) e CTA upgrade
  per card in confronto: sono le azioni checkout esistenti per chiave
  piano e restano entrambe raggiungibili con la stessa semantica; cambia
  solo la resa visiva su token, nessuna azione rimossa o aggiunta.
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice, nessun JWT vero.
