# 04b - Vista Settings (/settings, sottopagine, /privacy, /security): design contract (Fase 4B, redesign-web)

Subagent: Fase 4B vista Settings - Direzione 1 "Alluminio e hairline"
(`02-direzioni.md`), modalita dashboard VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9.
Token Fase 3 (`03-tokens.md`), finding Settings di `01-audit-dashboard.md`
(catalogo in box identici prima delle azioni account, falso vuoto su errore
caricamento stato, filtro senza EmptyState, strip senza affordance),
contract chrome di `04b-layout.md` (skip-link unico, H1 console da token,
focus `--brand-text`) e pattern adottati in `04b-rooms.md`,
`04b-moderation.md`, `04b-agents.md` (righe hairline, skeleton con
`aria-busy`, empty vero distinto da errore con retry sulla stessa fetch,
valori mancanti espliciti mai "None", target 44px su coarse).
Skill: `anti-ui-slop` e `design-taste-frontend` (modalita dashboard) caricate;
`web-design-guidelines` non installata, principi applicati (una azione
primaria per vista, stati completi e distinguibili, label visibili, hint sui
controlli disabilitati, nessun contenuto inventato, niente em dash nel copy
nuovo o toccato).

Perimetro: `apps/dashboard/app/settings/**` (hub + 22 sottopagine),
`apps/dashboard/app/privacy/page.tsx`, `apps/dashboard/app/security/page.tsx`
(console autenticate, verificate: entrambe montano `ConsoleShell` con JWT da
sessione, non sono pagine pubbliche) e i componenti montati solo da queste
viste: `settings-nav` (unico uso in `settings/layout.tsx`, verificato con
grep, gia a target 44px e con `aria-current`). `RoomPicker` e condiviso con
altre viste: si aggiunge solo la prop additiva opzionale `label`
(documentata qui), senza default visuale per gli altri call site.
`ConsoleFeedback`, `Section`/`Panel`/`Button`/`Input` legacy,
`EmptyState`/`SkeletonCard`/`Banner`/`ConfirmDialog` sono condivisi: non si
toccano, si usano classi token locali dove il markup e della pagina.
Nessuna logica di business, routing, data fetching, auth, API, metadata,
nome pubblico di componente o prop esistente: save/delete/revoke/DLP/
retention/identity handler restano semanticamente identici. I pannelli
preview-only dell'hub (Composable UI Kit, Translation Preferences) restano
etichettati "not saved" come oggi: nessun salvataggio finto introdotto.
Stato attuale verificato e non regredito: banner preview gia presenti,
catalogo prima delle azioni account gia vero, `settings-nav` sulle
sottopagine gia presente da P1.

## Inventario reale delle sottopagine

Hub `/settings`: catalogo filtrato delle sezioni + azioni account
(Profile, Custom Status, API keys & project, Notifications) + Danger zone +
due pannelli preview-only. Azione primaria: aprire la sezione cercata
(link di catalogo), poi le azioni account esistenti.

| Path | Scopo (1 riga) | Azione primaria esistente |
|---|---|---|
| /settings/agent-tools | Policy JSON allow/deny/require_approval per i tool agente | Save policy |
| /settings/chat-tools | Keyword alert, gruppi menzionabili, emoji custom | Add keyword / Create group / Add emoji |
| /settings/commands | Comandi slash built-in e custom tenant | Add command |
| /settings/consent | Banner consenso EU e versione DPA | Save policy |
| /settings/crm | Connessioni CRM/helpdesk, lookup, ticket, handoff agente | Save connection |
| /settings/dlp | Regole DLP custom, scan contenuti, chiavi CMK | Add rule |
| /settings/e2e | Chiave E2E di stanza e registry MLS | Enable E2E / Create MLS group registry |
| /settings/ephemeral | TTL messaggi per stanza (standard/ephemeral/custom) | Save mode / Apply TTL |
| /settings/firmware | Hook sincroni pre fan-out (PII veto, rate limit, denylist) | Save firmware |
| /settings/hipaa | BAA, metriche PHI, checklist readiness | Create BAA record |
| /settings/identity | SAML SSO, token SCIM, passkey WebAuthn | Save SAML config |
| /settings/integrations | Studio Activepieces esterno via env URL | Open automation studio (se configurato) |
| /settings/mcp | Registry identita MCP, provenienza tool, audit log | Register server |
| /settings/media | Limiti upload, scan AV, job thumbnail | Save settings |
| /settings/push | Config FCM/APNs/Web Push per ambiente | Save push config |
| /settings/residency | Regioni dati e inference consentite | Save policy |
| /settings/retention | Policy retention, legal hold, snapshot, label classificazione | Add policy |
| /settings/search | Toggle ricerca semantica e backfill embedding | Save (toggle) / Run backfill |
| /settings/status | Pagina stato pubblica Upptime (solo informativa) | Link esterno status page |
| /settings/support | Risposte canned, business hours, statistiche ticket | Add macro / Save business hours |
| /settings/telephony | Handoff telco in stanza, trigger manuale | Trigger handoff |
| /settings/translation | Auto-translate per stanza e lingua viewer | Save settings |
| /settings/usage | Volumi, MAU, storage e costo indicativo progetto | Solo lettura (link a Billing) |
| /privacy | Controller, categorie dati, retention, diritti GDPR | Download GDPR export (JSON) |
| /security | Checklist sicurezza, stato cifratura token, error tree adapter | Refresh (token info) |

## Cosa deve capire l'utente in 5 secondi

1. **Hub:** "Sono nelle impostazioni del progetto attivo" (chip progetto
   della chrome + H1 "Settings"). Il catalogo delle sezioni viene prima,
   come righe hairline con la descrizione gia in pagina per ogni voce dal
   `SETTINGS_CATALOG` esistente (nessun testo inventato). Le azioni account
   (Profile, Custom Status, API keys & project, Notifications) seguono.
   La Danger zone e distinta in fondo, dopo i pannelli preview-only,
   con le stesse azioni e gli stessi link esistenti (Projects, DLP & CMK,
   Identity, Admin).
2. **Sottopagina:** la strip `settings-nav` (label "Settings sections",
   voce attiva con `aria-current`) dice quale sezione sto guardando e
   porta indietro a "All settings". Ogni sezione ha titolo, descrizione
   esistente e una sola azione primaria visibile.
3. **Privacy/Security:** stessa grammatica di console: sezioni etichettate,
   elenchi e righe hairline, stato come testo piu colore. Export/delete
   GDPR e refresh token conservano semantica e handler esistenti.

## Gerarchia

1. Hub: header pagina, filtro catalogo con label visibile, catalogo a
   righe hairline raggruppate (label gruppo in sans 12px uppercase da
   token, non mono 10px), stato account con link "Sign in" se assente,
   azioni account, i due pannelli preview-only etichettati come oggi,
   Danger zone distinta in fondo (bordo e wash destructive da token,
   titolo destructive), poi il rimando docs/palette esistente.
2. Sottopagine: strip `settings-nav` del layout condiviso, header pagina,
   feedback globale, stato senza permesso (testo con link a Projects dove
   gia presente), sezioni etichettate con form o liste hairline.
   Ordine funzionale invariato per pagina.
3. Privacy: sezioni esistenti in ordine invariato; liste con `strong` su
   token foreground (niente `text-slate-800` hardcoded), azioni GDPR con
   target coarse, modale di conferma erasure e banner cookie su superfici
   token (niente hex hardcoded, niente `bg-white/95`).
4. Security: banner riepilogo su wash da token destructive/warning/success
   misurati in Fase 3 (testo resta foreground/muted), checklist come righe
   con stato testuale, pannello token con errore distinto e retry sulla
   stessa fetch esistente, dettagli token con valori mancanti espliciti.

## Stati completi richiesti (per sezione)

- **Loading:** skeleton esistente (`SkeletonCard`/`Skeleton` con
  `aria-busy` dove gia usato) distinto da empty. Dove oggi il caricamento
  principale e solo spinner o testo (security token info), skeleton al suo
  posto. Nessun falso vuoto al primo paint oltre il comportamento
  esistente.
- **Empty vero:** `EmptyState` compatto esistente per liste vuote con token
  presente. Sul filtro catalogo dell'hub, nessun risultato mostra
  `EmptyState` compatto con la query esistente, non un paragrafo nudo.
- **Errore:** `ConsoleFeedback`/`Banner` in testa (invariati) piu, dove
  esiste una fetch di caricamento iniziale, bottone Retry visibile che
  chiama la stessa funzione esistente (`load`/`loadAll`/`loadRoom`/
  `fetchTokenInfo`). Nell'hub, il fallimento del caricamento stato custom
  non e piu un `catch` silenzioso che mostra "No status set": errore
  visibile nel banner esistente, testo "not loaded" nella card e Retry
  sulla stessa `loadStatus` esistente. "No status set" resta solo a
  caricamento riuscito e stato vuoto.
- **Senza permesso:** il testo esistente "Admin JWT required" con link a
  Projects (o banner equivalente gia presente) resta il motivo visibile;
  i controlli disabilitati per assenza di token, stanza o configurazione
  hanno l'hint accanto o sotto di essi, collegato quando serve con
  `aria-describedby` (es. SP metadata senza SAML salvato, trigger handoff
  senza stanza o token).
- **Preview-only dichiarato:** i due pannelli hub restano con banner
  "Preview only ... not saved" invariato; i controlli interni ricevono
  label visibili senza introdurre salvataggi.
- **Valori mancanti:** testo esplicito ("Not configured" per la
  configurazione assente come algoritmo/chiave/provider token,
  "Not recorded" per data o dimensione assente), mai "None" e mai stringa
  vuota spacciata per dato. Vale per fingerprint chiave E2E, modulo audit
  firmware, dimensione job media e dettagli token security.
- **Focus:** outline `--brand-text` globale `.fc-console` (Fase 3) su tutti
  i controlli; le label visibili sono associate con wrapping `<label>`
  o `htmlFor`/`id`, mai solo placeholder o solo `title`.
- **Target coarse:** controlli standalone principali (azioni primarie,
  select, input di form) con `[@media(pointer:coarse)]:min-h-11` come nei
  contract Rooms/Moderation/Agents.
- **Dark reale:** via token esistenti soltanto (`border-border`,
  `bg-card`/`bg-surface-card`, wash AA di Fase 3, `--destructive` misurato).
  Rimossi localmente a queste viste: `text-slate-800`, superfici modale e
  banner cookie hardcoded in privacy, wash rossi/ambra/emerald hardcoded
  in security, `rounded-2xl` + ombra sulle card hub, liste
  `rounded-lg shadow-[var(--shadow-2)]` in identity/retention sostituite
  da pannelli hairline. Nessun nuovo rescue globale.

## Interventi previsti per blocco

1. **Hub:** catalogo a righe hairline (divisori, link min-height 44px,
   descrizione reale da catalogo), label gruppo su token sans, filtro con
   label visibile ed empty via `EmptyState`; azioni account su card
   hairline senza ombra; Danger zone spostata in fondo con resa distinta
   destructive e stessi link; stato custom con errore onesto e retry;
   label visibili nei pannelli preview-only (campi Composer, source/target
   glossario) senza cambiare semantica preview; icone `SettingsCard`
   invariate come contenuto.
2. **settings-nav:** voce attiva distinguibile senza solo colore (peso
   semibold, sottolineatura brand-text, `aria-current` gia presente);
   target 44px gia presenti verificati, invariati.
3. **Sottopagine form (identity, dlp e le altre con input):** label
   visibile associata a ogni input/select/textarea oggi placeholder-only
   (identity ha gia label wrapping: si aggiungono hint, `aria-label` sui
   bottoni icona copia e target coarse); hint sotto i controlli
   disabilitati senza motivo visibile; retry sulla fetch di caricamento
   esistente quando `error` e presente; liste token/scim/passkey e regole
   DLP su hairline, pattern DLP non troncato, badge a 12px.
4. **Sottopagine dati/lettura (retention, telephony, usage, search,
   status, integrations, e2e, media, firmware):** stesse regole (label
   anche per `RoomPicker` tramite la prop additiva sopra, retry, valori
   mancanti espliciti, superfici hairline).
5. **Privacy:** `text-slate-800` su token, modale erasure e banner cookie
   su superfici token con focus-visible ereditato, bottoni GDPR e cookie a
   target coarse. Semantica export/delete/compliance invariata.
6. **Security:** banner riepilogo e righe checklist su wash token, errore
   token con `ConsoleFeedback` equivalente locale piu Retry sulla stessa
   fetch, loading token a skeleton, dettagli token "Not configured",
   raggi a token.

## Residui dichiarati (fuori perimetro o invariati per vincolo)

- `Section`/`Panel`/`Button`/`Input` legacy di `app/components/ui.tsx`
  (raggi e ombre propri) e primitive condivise: non si toccano. Le
  superfici locali usano classi token dove il markup e della pagina.
- `RoomPicker`: gli altri call site fuori da settings/privacy/security non
  passano la nuova prop e restano invariati; il suo `aria-label="Room"`
  resta il nome accessibile interno, la label visibile si aggiunge solo
  dove la pagina la richiede.
- Le sottopagine gia complete su stati (skeleton, empty, feedback,
  confirm) ricevono solo gli interventi puntuali sopra (label, hint,
  retry, coarse, valori mancanti): nessuna riscrittura di handler o
  endpoint.
- Screenshot popolati solo via intercettazione locale delle risposte API
  nello script di cattura (dichiarato nel report): nessun dato inventato
  nel codice, nessun JWT vero.
