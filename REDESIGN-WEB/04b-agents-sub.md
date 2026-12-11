# 04b - Sotto-viste Agents (platform, observability, eval, a2a, cross-org, debate, rehearsal, ambient, llm-keys, new): design contract (Fase 4B, redesign-web)

Subagent: Fase 4B sotto-viste Agents - Direzione 1 "Alluminio e hairline"
(`02-direzioni.md`), modalita dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding Agents di `01-audit-dashboard.md`,
contract hub/dettaglio in `04b-agents.md` (stessi pattern, non ridefiniti),
pattern di `04b-layout.md`, `04b-rooms.md`, `04b-moderation.md`,
`04b-inbox.md` (stati completi, skeleton con `aria-busy`, `ConsoleFeedback`
come unica live-region, retry sulla fetch esistente, `<time>` e
`tabular-nums` per date e numeri).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione
primaria per vista, label visibili e associate, target 44px su coarse per i
controlli standalone, nessun contenuto inventato, niente em dash nel copy
nuovo o toccato).

Perimetro: `apps/dashboard/app/agents/{platform,observability,eval,a2a,cross-org,debate,rehearsal,ambient,llm-keys,new}/**`
e i componenti montati solo da queste sotto-viste, verificato con grep:
`LlmProviderRegistryOverview` e `LlmProviderCredentials` (unico uso:
`llm-keys/page.tsx`). `AgentProfileEditor`/`AgentProfileForm` sono montati
da `new/page.tsx` e da `[id]/edit/page.tsx` (dettaglio gia committato):
per essi solo micro-fix di coerenza dichiarati qui (raggio da token Fase 3,
`id`+`htmlFor` sui campi diretti del form, prop opzionale additiva
`primaryHint` per il motivo del bottone primario disabilitato, impostata
solo dalla pagina `new`); nessuna modifica semantica, l'edit riceve gli
stessi token senza cambiare comportamento. `LlmCredentialStatus` e
`LlmProviderModelPicker` sono condivisi anche con dettaglio e onboarding:
non si toccano (residuo dichiarato). Layout condiviso
`agents/layout.tsx` e sidebar agenti: gia allineati nelle fasi precedenti,
si toccano solo se serve un token o una classe, senza cambiare la
struttura di navigazione (in questo giro: nessun tocco).

Nessuna logica di business, routing, data fetching, auth, API, metadata,
nome pubblico di componente o prop esistente: create/clone/deploy, eval run,
debate, rehearsal, ambient config, llm-keys save, sandbox, versioning,
memory, A/B test restano semanticamente identici (stessi handler, stesse
chiamate, stessi guard). Cambiano solo presentazione, gerarchia e stati
visivi. Valori mancanti sempre come testo esplicito ("Not available",
"Not recorded", "No message"), mai stringhe vuote e mai "None".

## Inventario reale delle sotto-viste

| Vista | Path | Scopo (1 riga) | Azioni primarie esistenti |
|---|---|---|---|
| Platform | `agents/platform/page.tsx` | Builder, versioning, deploy, sandbox, tenancy, costi, rate limit, A/B, personality, emotion e memory degli agenti in 12 tab | Create agent, Commit version, Commit + deploy, Run sandbox test, Record sample spend, Create style test, Run test iteration, Store memory |
| Observability | `agents/observability/page.tsx` | Inspector dei run agente (tools, token, costo, latenza) con fallback sul feed attivita | Refresh, Create Langfuse OTel export |
| Eval | `agents/eval/page.tsx` | Dataset di regressione sui run agente e loro esecuzione | Add smoke dataset, Export OTel spans, Capture as eval case, Run eval |
| A2A | `agents/a2a/page.tsx` | Agent card, task ed envelope del protocollo A2A sul Worker | Register card, Health, Join room, Create task, Envelope |
| Cross-org | `agents/cross-org/page.tsx` | Stanze di negoziazione tra due organizzazioni con approvazione umana | Create cross-org room, Register Org A/B agent + card, Propose commitment, Counter-offer, Human approve (Org A/B) |
| Debate | `agents/debate/page.tsx` | Ruoli di prospettiva e run di dibattito multi-agente in una stanza | Seed defaults, Add role, Delete role (con conferma), Run debate (1 round) |
| Rehearsal | `agents/rehearsal/page.tsx` | Clone effimero di una stanza autorizzata per simulare una controparte | Create rehearsal room, Open, Delete |
| Ambient | `agents/ambient/page.tsx` | Policy event-driven (keyword, webhook, room event) con livelli di autonomia | Create policy, Test webhook dispatch, Test, Delete |
| LLM keys | `agents/llm-keys/page.tsx` + `llm-provider-registry-overview.tsx` + `llm-provider-credentials.tsx` | Stato credenziali per provider e salvataggio chiavi per progetto | Save (per provider), Back/Close, toggle "Load live OpenRouter models" |
| New | `agents/new/page.tsx` + editor condiviso | Creazione profilo agente nel progetto | Create agent, Cancel, Configure keys (nel picker modello) |

Componenti montati solo da queste viste (grep verificato): i due componenti
LLM keys sopra. Nessun altro file fuori da `app/agents/<vista>/` e dai due
componenti LLM keys viene toccato, salvo il micro-fix dichiarato per
`agent-profile-editor.tsx` / `agent-profile-form.tsx` /
`console-form-actions.tsx` (quest'ultimo usato solo dall'editor).

## Obiettivo comune (5 secondi, ogni sotto-vista)

In ogni sotto-vista, leggendo solo la prima schermata, l'utente deve capire:
1. **Cosa fa questa sotto-vista** (titolo specifico della vista gia presente
   nel suo header, azione primaria esistente in testa al primo blocco
   operativo).
2. **Qual e lo stato** (dati caricati con conteggi e date reali, oppure
   loading con skeleton, oppure vuoto vero, oppure errore con retry,
   oppure "Admin JWT required" senza sessione: mai due stati confusi).
3. **Qual e l'azione successiva** (un bottone primario esistente per blocco;
   se e disabilitato, il motivo e scritto accanto al controllo).

## Stati completi per vista (pattern condiviso, senza cambiare i fetch)

- **Loading:** skeleton `SkeletonCard` con `aria-busy` al posto del solo
  spinner testuale, dove la vista carica all'apertura (debate, eval, a2a,
  cross-org, ambient, rehearsal, llm-keys credentials). Dove lo skeleton
  esiste gia (observability), resta. Guard anti falso-empty al primo paint:
  `loading` parte da `true` nelle viste con fetch all'apertura, quindi lo
  skeleton copre il primo paint senza nuovi flag.
- **Empty vero:** `EmptyState` compatto esistente al posto dei `<p>` nudi
  dove il pattern esiste gia nella vista o nelle viste sorelle (eval runs,
  a2a cards/tasks, cross-org rooms, ambient policies, rehearsal list,
  llm-keys nessun provider). Copy esistente conservata dove presente.
- **Errore:** `ConsoleFeedback` in testa (pattern hub/dettaglio, gia usato
  da debate, eval, a2a, cross-org, rehearsal, ambient; observability
  migra da `Banner` nudo, llm-keys credentials da `<p>` colorati senza
  `role`). Con lista vuota, blocco di errore in sezione con Retry che
  chiama la stessa funzione di caricamento esistente (observability:
  `load` esistente). Platform: `workerError` esistente resta l'unico
  canale, reso con `ConsoleFeedback` invece del `<p>` rosso senza `role`;
  gli handler dei pannelli non cambiano.
- **Senza sessione:** pannello "Admin JWT required" esistente invariato
  (debate, eval, a2a, cross-org, ambient hanno gia il branch; llm-keys
  passa dal `<p>` nudo a `Panel` come le sorelle). Nessun skeleton infinito.
- **Popolato:** righe hairline con divisori in un unico pannello
  (`divide-y`, `border-border`, raggio 2px da token Fase 3), numeri e date
  con `tabular-nums` e date in `<time dateTime>`, stato come testo in chip
  (mai solo colore), selezione leggibile senza solo colore dove esiste una
  selezione (tab Platform con `aria-pressed` e peso, preset Personality
  con `aria-pressed`, stanza Cross-org selezionata con `aria-pressed` e
  testo "Selected").
- **Form:** label visibile e associata (`htmlFor`+`id` o wrapping) su ogni
  input oggi placeholder-only (observability Langfuse, eval, a2a, cross-org,
  debate, ambient, platform builder e selettori pannello, llm-keys search
  e campi provider, campi diretti del form new agent). Hint del motivo del
  bottone disabilitato accanto al controllo dove il disabilitato esiste gia
  (observability Langfuse, eval capture, rehearsal source room, platform
  builder create e memory store senza nome/chiave, llm-keys invariato perche
  Save non e disabilitato). Target minimi 44px su `pointer: coarse` per i
  controlli standalone con la classe gia usata in hub/dettaglio
  (`[@media(pointer:coarse)]:min-h-11`).
- **Dark reale:** via da classi fuori token nel markup locale delle viste
  (ombre `shadow-[var(--shadow-2)]` sulle card platform, chip colorate
  `blue/purple/pink/slate-600` su wash nei pannelli platform, icona viola
  debate, `text-red-600` ambient, `bg-red-500/10 text-red-600` platform)
  verso token esistenti misurati in Fase 3 (`border-border`, `bg-card`,
  `bg-muted`, `text-destructive`, `text-[var(--accent-text)]` dove il
  primitive lo usa gia). Nessun nuovo rescue globale.

## Interventi previsti per vista

Condivisi (stesso pattern in tutte le viste elenco/form):
1. Loading spinner testuale -> skeleton con `aria-busy`.
2. `<p>` empty nudi -> `EmptyState` compatto con copy esistente.
3. Liste a card singole con ombra -> righe hairline in pannello unico.
4. Label visibili associate, hint disabled, target coarse 44px.
5. `tabular-nums` su conteggi, costi, token, latenze; date in `<time>`.
6. Feedback solo via `ConsoleFeedback` (nessun toast inventato).

Singoli:
1. **Platform:** tab con `aria-pressed`; "None" messaggio versione ->
   "No message"; descrizione A/B assente -> testo esplicito; chip di stato
   (step, stage, tier, preset, emotion) su token neutri con testo (il testo
   resta l'informazione, il colore non e piu necessario); card con ombra ->
   pannello hairline; label associate nei pannelli builder, versioning,
   deploy, sandbox, memory; hint accanto a Create agent (senza nome) e
   Store memory (senza chiave/valore) dove i bottoni sono gia disabilitati;
   date versioni/deploy/memory in `<time>` con `tabular-nums`.
2. **Observability:** `Banner` -> `ConsoleFeedback`; "None" (latency media,
   room id) -> testo esplicito; blocco errore con Retry su `load` quando la
   lista e vuota (prima: falso "No agent runs" anche in errore); label
   Langfuse; hint tasti mancanti accanto al bottone disabilitato.
3. **Debate:** niente piu `line-clamp-2` su prompt di ruolo e prompt di
   sessione (il moderatore del dibattito deve leggere il testo per intero,
   come in moderation); righe ruolo/sessione hairline; icona viola -> tinta
   muted.
4. **Cross-org:** label associata alle counter terms; stanza selezionata
   con `aria-pressed` + testo "Selected" (prima solo bordo/colore); conteggi
   audit/round con `tabular-nums`. Residuo: il link chat resta annidato nel
   bottone stanza come oggi (interattivo in interattivo preesistente:
   separarlo cambierebbe la struttura, dichiarato).
5. **LLM keys:** feedback credenziali via `ConsoleFeedback`; skeleton al
   primo caricamento credenziali; label visibili su search e su API key /
   Base URL di ogni provider; card provider a raggio token; overview:
   `apiStyle` assente -> testo esplicito, microtesti a 12px.
6. **New agent:** solo il micro-fix dichiarato sopra (token + id form +
   hint "Add a display name..." accanto a Create agent quando il nome e
   vuoto, tramite prop opzionale nuova impostata solo da `new/page.tsx`).

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- Doppio header ("Agents" del layout + titolo specifico della sotto-vista):
  struttura preesistente del layout condiviso, fuori perimetro (gia
  dichiarato in `04b-agents.md`).
- `LlmProviderModelPicker`, `SearchableSelect`, `ModelParamsPanel`,
  `FormField` e primitive legacy `Section`/`Button`/`Input` in
  `app/components/ui.tsx`: condivisi con altre viste, non si toccano.
  Le label del picker restano non associate come oggi (serve un giro sul
  componente condiviso).
- Link chat annidato nel bottone stanza cross-org: invariato (vedi sopra).
- Nel platform, i pannelli senza worker mostrano gia il testo "Sign in..."
  esistente: resta, allineato a token dove il markup e locale.
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice.
