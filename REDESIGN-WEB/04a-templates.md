# 04a : Templates console (indice e code): design contract (Fase 4A, redesign-web)

Subagent: Fase 4A (sezione templates) · Direzione 1 "Alluminio e hairline" (`02-direzioni.md` Direzione 1),
token Fase 3 (`03-tokens.md`), pattern contract e wrapper scoped di `04a-home.md`, `04a-pricing.md`,
`04a-compare.md`, `04a-trust.md`, `04a-features.md`, `04a-why.md`; audit landing (`01-audit-landing.md`:
le rotte templates sono superfici console autenticate, escluse dal perimetro pubblico) e audit struttura
(`01-audit-struttura.md` sezione 1.2: `templates/` ha 2 pagine console).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate; principi applicati (niente gradienti di default,
niente card identiche ripetute, copy specifico senza "seamless/unleash/revolutionize", stati completi,
accessibilita, niente em dash nel copy nuovo o toccato).
Modalita console: VARIANCE 2-3 / MOTION 1-2 / DENSITY 7-9. Nessun font/lib nuovo, nessuna logica,
routing, data fetching, auth, API o metadata SEO toccati; nomi pubblici dei componenti invariati.
I dati template restano quelli reali gia in pagina o nelle lib che li alimentano: nessun template
inventato, nessun conteggio nuovo. Performance invariata.

## Obiettivo di pagina e azione primaria (una sola per pagina, gia presente)

**Indice `/templates`:** scegliere in una scansione il template messaggio giusto dal elenco, oppure
partire da uno nuovo. La scansione e la riga selezionabile gia presente; l'azione primaria gia
presente nel pannello editor e "Save" (Button default) per creare o aggiornare il template scelto.
"New" (reset del form, gia presente) e "Refresh" nell'header restano secondarie con lo stesso href
e la stessa logica. Nessun href nuovo.

**Pagina code `/templates/code`:** arrivare al codice pronto da copiare. L'azione primaria gia
presente e "Open in StackBlitz" (apre il template selezionato nel browser, gia presente); "Copy code"
(gia presente, copia il file principale negli appunti) resta l'azione secondaria accanto, con lo
stesso handler. La selezione del template (lista laterale su desktop, select su mobile) e gia
presente e resta l'unico modo di cambiare codice mostrato.

## Gerarchia e contenuti reali per blocco (con provenienza)

Entrambe le pagine sono superfici console: montano `ConsoleShell` e `ConsolePageHeader`
(breadcrumb Console, titolo, descrizione, azioni opzionali), fuori perimetro di modifica.
Non esiste un H1 con classe `pageTitle` su queste pagine: il pattern scoped delle pagine marketing
si applica per analogia al wrapper locale, con selettore ad alta specificita sull'H1 renderizzato
da `ConsolePageHeader` (vedi Interventi). Le classi condivise `.page*` del modulo landing restano
intatte e non vengono usate qui.

### Indice (`app/templates/page.tsx`, "Message templates")

1. **Header:** titolo "Message templates", descrizione gia scritta (corpi riutilizzabili con
   placeholder `{{var}}`, nome progetto attivo da `useDashboardSession`), azione esistente
   "Refresh" con icona.
2. **Feedback gia presente:** `Banner` success per notice, `Banner` error per errori di caricamento,
   salvataggio, preview e cancellazione. Stati invariati.
3. **Pannello elenco (sinistra):** titolo "Templates", bottone esistente "New", poi tre stati gia
   presenti e distinti: caricamento (`SkeletonCard`), vuoto (`EmptyState` "No templates yet" con la
   frase gia scritta su `POST /messages` con `templateId`), elenco di righe selezionabili con nome
   e metadato reale (id template e data di aggiornamento formattata da `formatDateTime`, o assenza
   data). Dati da `FluxyChatClient.listMessageTemplates` via Worker; nessun dato nuovo in pagina.
4. **Pannello editor (destra):** titolo dinamico gia presente ("Edit template" / "New template"),
   campi Name e Body (textarea mono) con placeholder gia scritti, azioni esistenti "Save" (primaria)
   e "Delete" (solo se un template e selezionato, apre `ConfirmDialog` gia presente), separatore,
   sezione preview gia presente (campo JSON "Preview vars", bottone "Render preview", output in
   `pre` con wrap). Logica di save, preview, delete e reset invariata.
5. **Dialog di conferma delete:** `ConfirmDialog` gia presente, testi invariati.

### Code (`app/templates/code/page.tsx`, "Code Templates")

1. **Header:** titolo "Code Templates", descrizione gia scritta (snippet eseguibili via StackBlitz,
   nessun setup). Nessun conteggio nuovo in header.
2. **Elenco template (dati locali gia in pagina, `TEMPLATES`):** le quattro definizioni gia presenti,
   con titolo, descrizione, difficolta (`beginner` / `intermediate` / `advanced`), tag, file,
   dipendenze e file principale gia scritti per ciascuna: "Basic Chat Connection",
   "Discord Clone (Channels + Roles)", "Support Widget Embed", "Real-Time Location Tracker".
   Nessun template aggiunto o tolto. Su desktop l'elenco e una colonna laterale di bottoni
   (icona, titolo, estratto descrizione gia tagliato in codice, chip difficolta); il conteggio
   mostrato e `TEMPLATES.length` calcolato in pagina, invariato. Su mobile l'elenco laterale e
   nascosto (`max-lg:hidden`) e resta il `select` gia presente.
3. **Dettaglio template selezionato:** titolo, chip difficolta, descrizione completa, tag gia
   presenti per il template. Azioni gia presenti: "Open in StackBlitz" (import dinamico di
   `@stackblitz/sdk`, file e dipendenze del template selezionato) e "Copy code" (clipboard del
   file principale). Handler e stato di caricamento invariati.
4. **Blocco codice:** nome del file principale gia presente, conteggio righe calcolato dal contenuto
   (`split("\n").length`, invariato), contenuto del file in `pre` mono con scroll solo interno al
   blocco (massimo altezza gia presente). Fondo scuro hardcoded gia presente: si conserva il
   contrasto testo/fondo, si correggono solo taglia del carattere (mai sotto 12px), definizione dei
   bordi e assenza di overflow di pagina.
5. **Dipendenze:** elenco gia presente `pacchetto@versione` per il template selezionato, invariato.

Montati davvero dalle due pagine, oltre alle pagine stesse: `ConsoleShell`, `ConsolePageHeader`,
`Banner`, `Button`, `Input`, `Textarea`, `Panel`, `EmptyState`, `SkeletonCard`, `ConfirmDialog`
(indice); `ConsoleShell`, `ConsolePageHeader`, utility `cn`, icone lucide gia importate (code).
Nessun'altra superficie viene toccata.

## Interventi previsti (da validare con screenshot prima/dopo)

- **Wrapper scoped per pagina:** un CSS module locale nella cartella `templates/` (perimetro di
  sezione) con due wrapper, uno per pagina, montati dentro `ConsoleShell`. Tipografia dai token
  Fase 3 gia presenti in `globals.css` per la console (`--type-console-h1`, `--type-console-h2`,
  `--type-console-body`, ruolo label e mono dati): l'H1 di `ConsolePageHeader` (oggi clamp
  marketing 32-44px ereditato dal componente condiviso, non toccato) viene riportato alla scala
  console 24/30 solo dentro questi due wrapper, con selettore `main .<wrapper> h1` ad alta
  specificita, per analogia con `main.<wrapper> h1.pageTitle` delle pagine marketing.
  Le classi condivise `.page*` e `ConsolePageHeader` restano intatte altrove.
- **Indice senza card identiche:** le righe elenco gia presenti perdono la sagoma da card
  (bordo pieno, raggio grande, fondo tinta per lo stato attivo) e diventano righe hairline
  separate (pattern features index e trust rows delle fasi precedenti): nome in inchiostro
  primario, metadati veri gia presenti (id e data) in mono secondario a 12px minimo, stato
  selezionato leggibile anche senza colore (peso e indicatore testuale gia derivabile dalla
  selezione). L'assenza di data, oggi mostrata come "None", diventa testo esplicito
  ("No date recorded"): e l'unico testo toccato, nessun dato cambia. I pannelli laterali
  perdono il raggio 2xl e l'ombra implicita e usano hairline e raggio controllo dei token.
  Hover di riga dichiarato; focus-visible in `--brand-text` dichiarato scoped per righe,
  bottoni, input e textarea; target dei controlli standalone a 44px minimo (righe, "New",
  "Refresh", "Save", "Delete", "Render preview") tramite classi gia presenti sui controlli,
  senza cambiare altezze dei componenti condivisi.
- **Code senza card identiche e senza testo sotto 12px:** la colonna elenco diventa righe
  hairline come l'indice (icona esistente, titolo, estratto gia presente, chip difficolta con
  testo a 12px e ruolo di colore AA da token: `--accent-text` per beginner, `--brand-text` per
  intermediate, `--destructive` per advanced; la parola resta sempre visibile, mai colore da
  solo). Tag, nome file, conteggio righe e dipendenze passano tutti a 12px minimo. Il `select`
  mobile riceve label accessibile (`aria-label` con testo gia coerente con la sezione) e target
  44px. Le azioni "Open in StackBlitz" e "Copy code" restano le stesse, con target 44px, raggio
  controllo e focus-visible scoped in `--brand-text`.
- **Blocco codice:** `pre` con carattere mono esplicitamente a 12px minimo e interlinea di lettura,
  `overflow: auto` solo dentro il blocco, contenitore `min-w-0`, nessun overflow orizzontale di
  pagina a 390px. Il bottone copia esistente resta nella riga azioni sopra il blocco (nessun
  bottone nuovo viene duplicato dentro l'header del blocco). Testo del blocco con contrasto AA
  sul fondo scuro gia presente, verificato da screenshot.
- **Mobile e dark:** griglia indice a una colonna su mobile gia presente e conservata; elenco
  code nascosto sotto `lg` gia presente e conservato, con select a piena larghezza. Nessun testo
  sotto 12px. Dark verificato da screenshot reali su entrambe le pagine, solo token esistenti,
  rescue console invariati.

## Verifiche previste

Screenshot prima e dopo (dev server dashboard su porta libera 3115, mai 3109; spento a fine lavoro
e porta verificata libera): desktop 1440 e mobile 390, light e dark, per entrambe le pagine,
fold e pagina intera dove serve, salvati in
`%TEMP%\opencode\swarm-audit-2026-12-08\design\redesign-shots-templates\` e aperti e letti prima
del report. `typecheck` dashboard verde (heap 8192), lint mirato sui file toccati a 0 errori,
`build` dashboard verde, grep em dash sulle righe aggiunte pari a 0. Nessun commit (committa il
coordinatore).
