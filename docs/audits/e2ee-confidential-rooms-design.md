# Stanze confidenziali con E2EE client-side: design

Data: 2026-12-10. Branch `fluxy`, HEAD `d8beaac0` al momento della scrittura.
Documento di design. Nessun codice in questo documento. Nessuna feature descritta
qui e attiva oggi: finche il lavoro non e spedito, testato e sottoposto ad audit
esterno, la pagina pubblica sul threat model resta la fonte di verita e la
posizione resta "E2EE not claimed" (`apps/docs/content/docs/guides/security/threat-model.mdx`).

## 0. Punto di partenza verificato nel repo

Cose che esistono oggi, lette nel codice, sulle quali questo design si appoggia:

- **Envelope server-wrapped (Layer 3 del threat model).** `packages/core/src/room-e2e.ts`
  cifra il contenuto con AES-GCM, chiave stanza di 32 byte, IV casuale di 12 byte
  per messaggio, envelope JSON `{e2e:1, v:1, c, iv}`. La chiave la genera il Worker
  (`apps/worker/src/lib/room-e2e.js`, `generateRoomContentKeyMaterial`), la wrappa
  con `WEBHOOK_SECRET_ENCRYPTION_KEY` (`apps/worker/src/lib/secrets-crypto.js`,
  AES-GCM in `encryptSecret`) e la conserva in D1 su `rooms.e2e_key_ciphertext` +
  `e2e_key_iv` (`apps/worker/db/0041_room_e2e.sql`). `GET /rooms/:id/e2e-key`
  (`apps/worker/src/routes/rooms-mutations-http.js:849-885`) restituisce la chiave
  in chiaro a chiunque superi `canAccessRoom`. PATCH abilita, ruota o disabilita
  (`rooms-mutations-http.js:1062-1100`): disabilitare azzera la chiave wrappata e
  non ricifra la storia.
- **La rimozione di un membro non ruota nulla.** `DELETE /rooms/:id/members/:userId`
  (`rooms-mutations-http.js:807-847`) cancella la riga in `room_members` e scrive
  un audit event. Nessuna rotazione della chiave envelope. Un membro rimosso che
  ha gia scaricato la chiave la conserva.
- **Membership.** `POST /rooms/:id/members` e `DELETE .../members/:userId`
  richiedono ruolo owner/admin nel JWT (`rooms-mutations-http.js:721`, `:819`).
  `canAccessRoom` (`apps/worker/src/lib/room-access.js:48-83`) accetta: membri
  espliciti in `room_members` (join con `rooms.project_id`, audit P1); stanze
  `type = 'public'` per qualsiasi membro autenticato del progetto, con
  lazy-join in `ensurePublicRoomMembership` (`public-room-access.js:29-55`);
  bypass owner/admin con log `room.access_bypass`. I guest-only token accedono
  solo a stanze public.
- **Client SDK.** `packages/core/src/room-session.ts:207-219` decifra in lettura
  e cifra in scrittura solo se `e2eKeyRef` e impostata; su errore di decifratura
  restituisce il contenuto cosi com e (fail-open silenzioso). `decryptRoomContent`
  restituisce l'input invariato se non e un envelope (`room-e2e.ts:85`). Il
  pacchetto React Native riusa il core (`packages/react-native-sdk/src/room-e2e.ts`
  e solo un alias). In `packages/react-native-sdk/src` non esiste oggi injection
  di `crypto.subtle`: il core dichiara `subtle` come capacita opzionale del
  platform port e commenta che Hermes non ne ha una senza polyfill nativo
  (`packages/core/src/platform.ts:28-29`).
- **Primitive client esistenti e riutilizzabili.** `packages/sdk/src/group-cipher.ts`
  implementa AES-256-GCM con HKDF-SHA256 per epoca, IV casuale per messaggio e
  AAD che lega groupId, epoch e senderId. Il docblock e esplicito: non e MLS,
  non da autenticazione del mittente (chiave condivisa), ed e E2EE solo se la
  base key non raggiunge il server. `packages/sdk/src/mls-encryption.ts` e
  deprecato e lancia errore: la vecchia "MLS" era base64. `packages/sdk/src/agent-identity.ts`
  usa Ed25519 via WebCrypto per firmare payload. `apps/worker/src/lib/room-mls.js`
  e solo un registry di coordinamento (groupId, epoch, roster device in JSON):
  nessuna crittografia lato server, correttamente.
- **Gli agenti leggono chiaro da D1.** Il context builder legge le ultime righe
  da `messages` e passa `content` al modello: routing delle mention
  (`agent-runtime.js:637`) e history del turno (`agent-runtime.js:1353-1360`,
  `SELECT ... content ... LIMIT 30`). Il turno (`executeAgentRun`,
  `agent-runtime.js:881`) riceve lo user message in chiaro e lo manda al provider
  configurato. Le card HITL e i tool record sono messaggi in timeline.
- **MCP legge chiaro da D1.** `read_timeline` (`mcp-room-server.js:550-582`)
  seleziona `content` da `messages` con filtro di visibilita e lo restituisce al
  client MCP. `send_message` pubblica testo in chiaro (`mcp-room-server.js:527-548`).
- **Search server-side su chiaro.** `messages_fts` e una tabella FTS5 su
  `messages.content` (`apps/worker/db/0052_messages_fts.sql`), alimentata da
  trigger AFTER INSERT/UPDATE/DELETE su `content`. `searchMessages`
  (`apps/worker/src/lib/message-search.js:42-124`) interroga l'FTS e restituisce
  snippet dal contenuto. Con ciphertext in `content`, l'FTS indicizza base64:
  la ricerca smette di funzionare in silenzio e gli snippet sarebbero ciphertext.
- **Export e audit.** `exportRoomAuditChain` (`audit-chain.js`) e
  l'attestazione firmata (`conversation-attestation.js`) coprono la catena di
  audit event server-side (metadati), non i corpi dei messaggi. Oggi non esiste
  un export di contenuto che non passi dal server.

Conclusione della sezione 0: il trasporto e lo storage attuali (riga `messages`
con `content TEXT`, DO per il realtime, REST per la history) possono trasportare
ciphertext senza cambi di schema al percorso dei messaggi. Tutto cio che oggi
legge `content` lato server (agenti, MCP, FTS, embeddings, mention routing,
attestazioni di contenuto) va escluso o rifatto per le stanze confidenziali.

## 1. Modello chiavi

### 1.1 Raccomandazione in sintesi

Tre livelli, tutti generati e conservati solo sui device dei membri:

1. **Seed locale dell'utente** (32 byte casuali). Non lascia mai il device se
   non verso un altro device dello stesso utente durante il pairing (§3) o
   nella forma di parole che l'utente scrive (§3). Il server non lo vede mai.
2. **Chiavi di identita derivate dal seed**, una coppia per funzione:
   - chiave di firma Ed25519 (firma gli inviti stanza e ogni messaggio);
   - chiave di wrapping ECDH P-256 (riceve le chiavi stanza wrappate).
   Le chiavi pubbliche si pubblicano sul server. Le private esistono solo in
   forma derivata in memoria sul device, con `CryptoKey` non esportabile dove
   la piattaforma lo consente.
3. **Segreto di stanza a epoche.** Per ogni stanza confidenziale esiste un
   segreto di stanza casuale; da esso si deriva con HKDF-SHA256 la chiave AES
   dell'epoca corrente (pattern gia in `group-cipher.ts:139-151`). La chiave
   di epoca viene distribuita ai membri wrappata con la loro chiave pubblica
   ECDH. Rotazione a ogni uscita di un membro, con nuovo segreto (§1.4).

Alternative scartate per questo livello:

- **Chiave stanza wrappata dal Worker per membro** (come oggi, ma per-membro
  invece che globale): il Worker conosce la chiave in chiaro per wraparla, o
  la conserva in qualche forma unwrappabile. E il difetto esatto del Layer 3:
  compromissione del segreto server uguale lettura di tutto. Scartata.
- **MLS completo (RFC 9420)**: nel repo non esiste un'implementazione reale
  (`room-mls.js` e un registry, `mls-encryption.ts` e deprecato). MLS darebbe
  forward secrecy per messaggio e autenticazione del mittente, ma richiede una
  libreria matura su web e Hermes, gestione di ratchet tree, welcome message e
  commit protocol: e un progetto di mesi da solo, non il primo passo. Scartata
  per l'MVP, resta l'orizzonte dichiarato se il prodotto lo richiede (§4).
- **Double Ratchet**: copre coppie 1:1, non gruppi con chiave condivisa. Per
  gruppi piccoli con segreto condiviso a epoche e la scelta sbagliata.
  Scartata.

### 1.2 Chiavi di identita dal seed

Derivazione deterministica dal seed con HKDF-SHA256, `info` distinto per
funzione e versione (`fluxy-confidential/v1/sign`, `fluxy-confidential/v1/wrap`):

- Ed25519: il pattern esiste gia in `agent-identity.ts:34-45`
  (`subtle.generateKey` Ed25519, export SPKI per la chiave pubblica). Per la
  forma derivata dal seed serve import del materiale grezzo: spike di Fase 0
  per verificare su browser, Node e adattatore Hermes che la derivazione
  (seed JWK `d` per EC, oppure `generateKey` + wrapping locale del blob
  privato con chiave AES derivata dal seed) produca gli stessi vettori ovunque.
  La seconda forma e il fallback raccomandato se la derivazione diretta non e
  portabile: device genera la coppia, esporta la privata, la wrappa con
  AES-GCM sotto chiave derivata dal seed e conserva solo il blob wrappato in
  locale (IndexedDB non esportabile in WebCrypto; storage sicuro di
  piattaforma su mobile). Il seed resta l'unica radice.
- ECDH P-256 per la chiave di wrapping. Scelta motivata dal repo: P-256 e gia
  usata con WebCrypto in `apps/worker/src/lib/vapid.js:257-267`
  (`generateKey` ECDH, `deriveBits`). X25519 in WebCrypto ha supporto piu
  recente e disomogeneo tra browser: per l'MVP si prende P-256. Se lo spike
  Hermes impone una libreria pura, la curva si decide li con vettori di test,
  non per preferenza (§4.3).
- Fingerprint: SHA-256 della chiave pubblica SPKI, mostrata in forma corta
  nell'UI di verifica (§1.3). Il server conserva solo chiavi pubbliche,
  fingerprint, etichetta device e timestamp di registrazione.

Propieta chiave: stessa chiave di identita su tutti i device dello stesso
utente, perche deriva dal seed. Il pairing (§3) trasferisce il seed, quindi
il nuovo device deriva le stesse chiavi e puo aprire le distribuzioni gia
pubblicate dal server. Non esistono chiavi private per-device da revocare
singolarmente: questo e un limite dichiarato (§1.5), non un dettaglio.

### 1.3 Distribuzione della chiave di stanza

Il server e un archivio di blob wrappati e di un contatore di epoca. Non
conosce segreti di stanza, seed o chiavi private.

- **Creazione.** Il device del creatore genera il segreto di stanza (32 byte
  casuali) e la chiave di epoca 0 via HKDF. Per ogni membro invitato wrappa la
  chiave di epoca con ECDH verso la chiave pubblica di wrapping del membro:
  segreto condiviso ECDH, HKDF con `info` che lega roomId, epoca e deviceId,
  AES-GCM sul risultato. Le distribuzioni salgono sul server come record
  opachi `{roomId, epoch, userId, wrappedKey, iv}`.
- **Invite firmati.** Ogni distribuzione e accompagnata da una firma Ed25519
  del device distributore su `{roomId, epoch, recipientUserId, recipientWrapPub,
  createdAt}`. L'invitato verifica la firma contro la chiave pubblica di firma
  pubblicata dal distributore. Questo impedisce a un terzo che abbia solo
  accesso in lettura al server di rietichettare le distribuzioni.
- **Il problema della directory (key substitution).** Un server attivo e
  ostile puo sostituire la chiave pubblica di un membro nella directory e
  ricevere lui la distribuzione della chiave di stanza. Nessun protocollo
  client-side lo impedisce da solo: serve verifica fuori banda. MVP: al join,
  l'UI mostra la fingerprint corta della chiave del membro e dell'invitante e
  richiede conferma esplicita per i gruppi sopra la coppia; i link di invito
  contengono la fingerprint dell'invitante nel frammento URL (mai inviato al
  server). Una directory trasparente (log append-only firmato) e fuori MVP e
  va dichiarata come limite noto (§1.5). Il criterio di accettazione onesto
  (§5.4) copre il server compromesso passivo e il dump; contro sostituzione
  attiva valgono le fingerprint verificate dagli utenti.
- **Join (il "clinch" della consegna).** Un membro gia presente e online
  consegna le chiavi di epoca che detiene (corrente e, per la storia leggibile,
  tutte le epoche precedenti che il suo device conserva) wrappate per il nuovo
  membro. Se nessun membro e online consegnabile, il join resta in attesa
  ("chiave non ancora disponibile") e il nuovo membro vede la stanza vuota,
  mai chiaro parziale. Decisione di prodotto incorporata: entrare significa
  ricevere la storia, non solo il futuro. L'alternativa (join forward-only,
  solo epoca corrente senza storia) e crittograficamente piu semplice ma
  rompe l'attesa "entro in una stanza e vedo la conversazione": scartata per
  l'MVP, resta disponibile come variante di UX se la §3 decide diversamente.

### 1.4 Rotazione a ogni leave e re-key

- Quando un membro esce o viene rimosso, l'epoca avanza: un membro rimasto
  genera un **nuovo segreto di stanza** (non anticipa il vecchio via hash
  chain: la compromissione del segreto vecchio non deve derivare il nuovo),
  deriva la chiave della nuova epoca e la distribuisce solo ai membri rimasti.
- Il server pubblica l'epoca corrente come intero monotono. Il distributore
  firma la dichiarazione di epoca. I client tengono il massimo visto e
  rifiutano epoche inferiori (un server puo tentare rollback: il client lo
  rileva e mostra errore, non decifra in silenzio con chiave vecchia).
- Finche la rotazione non e pubblicata, la stanza e in stato "rotazione in
  corso": i client non inviano nuovi messaggi (o inviano solo con avviso
  esplicito, da decidere in UX). Questo chiude la finestra in cui il membro
  uscito potrebbe ancora leggere messaggi nuovi cifrati con l'epoca vecchia.
- I messaggi storici restano cifrati con le epoche della loro scrittura.
  Chi resta conserva le vecchie chiavi di epoca in locale, wrappate, per
  leggere la storia. Il membro uscito conserva le chiavi che aveva gia
  ricevuto: la rotazione protegge il futuro, non riscrive il passato. Nessun
  sistema puo revocare copie gia scaricate, e il documento lo dice senza
  attenuanti (§2).

### 1.5 Forward secrecy: promessa minima e non-promesse

Cosa l'MVP promette, e cosa un test puo verificare:

- Compromissione del server (dump D1/R2, segreti Worker, codice Worker
  eseguito) non da accesso ai contenuti: sul server ci sono solo ciphertext,
  chiavi pubbliche e blob wrappati per chiavi private assenti.
- Uscita di un membro: dopo rotazione pubblicata, il membro uscito non puo
  leggere messaggi delle epoche successive (non riceve le distribuzioni).
- Compromissione di un device: espone le chiavi di epoca che quel device
  conserva e quindi quei periodi. E il limite strutturale del segreto
  condiviso senza ratchet per messaggio.

Cosa l'MVP **non** promette e va scritto in UI e docs, non nascosto:

- Niente forward secrecy per singolo messaggio dentro un'epoca: rubare la
  chiave di epoca da un device espone tutti i messaggi di quell'epoca,
  passati inclusi (il ciphertext e sul server).
- Niente protezione dei metadati (§2): chi, quando, quanto e in che ordine.
- Niente protezione dal timing: presenza online, orari di invio, pattern di
  lettura restano osservabili dal server e da chiunque controlli la rete
  oltre TLS.
- Niente garanzia contro sostituzione attiva della directory senza verifica
  delle fingerprint (§1.3).
- Niente revoca retroattiva: chi ha letto, ha letto.

### 1.6 Envelope dei messaggi per le stanze confidenziali

Non si riusa l'envelope v1 `{e2e:1, v:1, c, iv}` cosi com e:

- v1 non lega il ciphertext a stanza, epoca, mittente o messaggio: un server
  puo spostare un ciphertext tra messaggi o tra stanze con la stessa chiave
  senza che la decifratura fallisca. Il pattern corretto esiste gia in
  `group-cipher.ts:21-25` (AAD con groupId, epoch, senderId).
- v1 il client lo tratta fail-open (§0): in una stanza confidenziale un
  contenuto non-envelope o non decifrabile deve essere un errore visibile,
  mai testo mostrato ne plaintext accettato.

Envelope v2 proposta (header in chiaro, payload cifrato; il server puo
validare la forma senza leggere il payload):

- Header JSON: `{e2e:2, v:1, roomId, epoch, senderUserId, senderDeviceId,
  clientMessageId, suite:"AES-256-GCM/HKDF-SHA256", iv, c, sig}` dove `sig`
  e la firma Ed25519 del device mittente su header senza `sig` + ciphertext.
  La firma risolve il limite noto del segreto condiviso ("chiunque abbia la
  chiave puo impersonare un membro", `group-cipher.ts:24-26`): senza le
  chiavi di firma degli altri device, un membro non puo fabbricare messaggi
  attribuiti a un altro.
- AAD AES-GCM: `roomId | epoch | senderDeviceId | clientMessageId`.
  Spostare il blob tra messaggi, epoche o mittenti fa fallire il tag.
- IV: 96 bit casuali per messaggio (pattern `room-e2e.ts:46-56`). Con chiave
  di epoca condivisa tra piu mittenti un contatore e inapplicabile: la
  casualita e l'unica scelta sicura. La soglia di rotazione per volume
  (indicativa: 1.000.000 messaggi per epoca) resta un'ulteriore rete, ma con
  IV casuale a 96 bit la probabilita di collisione e trascurabile molto
  prima. Azzerare il RNG o riusare IV renderebbe AES-GCM insicuro: e un
  rischio di implementazione da coprire con test (§4.3), non un'opzione.
- Il server, alla ricezione, puo rifiutare header malformati, epoca diversa
  da quella corrente pubblicata, mittente non membro. Non puo (e non deve)
  validare il payload. L'applicazione di queste regole sul percorso REST e
  sul percorso WebSocket del DO e parte del lavoro (§4.2).

## 2. Cosa resta visibile al server inevitabilmente

La cifratura client-side nasconde i contenuti. Non nasconde il resto, e il
design deve trattare il resto come dato pubblico verso l'operatore:

- **Identita e membership**: chi e membro di quale stanza, quando e entrato e
  uscito (audit event `room.member_add`/`room.member_remove` esistono gia),
  roster device e fingerprint (pubbliche per costruzione).
- **Sequenza e tempi**: `messages.id` crescente, `created_at`, ordine nella
  timeline, replay di riconnessione. Un osservatore ricostruisce il ritmo
  della conversazione.
- **Dimensioni**: la lunghezza del ciphertext approssima la lunghezza del
  plaintext (AES-GCM aggiunge tag e IV; l'envelope JSON aggiunge overhead).
  Per i testi brevi la lunghezza e quasi il contenuto informativo.
- **Campi in chiaro sulla riga messaggio**: `visibility`, `visible_to_json`,
  `kind`, `client_message_id`. Conseguenza per l'MVP: **niente whisper nelle
  stanze confidenziali**. Un messaggio "solo per Tizio" cifrato con la chiave
  di stanza sarebbe leggibile da tutti i membri che hanno la chiave, e il
  campo `visibleTo` direbbe al server chi e il destinatario. Il whisper e
  fuori MVP (§4.1), non un dettaglio rimandato in silenzio.
- **Nome della stanza**: oggi `rooms.name` e chiaro. Per le confidenziali il
  nome va tenuto come blob cifrato lato client (il server mostra un segnaposto)
  oppure generico. Un nome in chiaro ("Deal X con banca Y") vanifica gran
  parte della protezione dei contenuti.
- **Presenza**: chi e online nel DO, typing indicator, read marker. Restano
  metadati di room, non contenuti, ma sono osservabili.
- **Rete e log di piattaforma**: IP, timing TLS, log Cloudflare. Fuori dal
  perimetro dell'app, dentro il perimetro dell'operatore. Dichiararlo.

Conseguenze operative, una per sottosistema:

- **Ricerca server-side: impossibile, e va detto nella UI.** L'FTS oggi
  indicizza `content` (§0): con ciphertext indicizzerebbe base64. Le righe
  confidenziali vanno escluse dall'FTS (guardia sui trigger o sul prefix
  envelope v2, piu esclusione nelle query di `message-search.js`) e la
  ricerca in una stanza confidenziale diventa **client-side**: il client
  scarica la history cifrata a pagine, decifra in locale, cerca su cio che ha
  sincronizzato. Limiti da dichiarare: cerca solo cio che il device ha
  scaricato; stanze grandi costano banda e memoria; niente snippet dal server.
- **Agenti esclusi per costruzione, non per impostazione.** L'agente gira
  lato server, legge `content` da D1 e manda il turno al provider (§0). In una
  stanza confidenziale riceverebbe ciphertext: inutile e pericoloso (il
  ciphertext finirebbe nei log del provider). Regola di prodotto proposta:
  il server rifiuta i turni agente nelle stanze confidenziali alla radice
  (mention routing, `invokeRoomRunAgent`, `executeAgentRun`), rifiuta
  l'assegnazione di agenti alla stanza, e non produce card HITL li. L'agente
  non entra. Punto. Se in futuro si vuole un agente che legge, deve girare
  sul device dell'utente con le sue chiavi: e un altro prodotto (§6, decisione 2).
- **MCP escluso per costruzione.** `read_timeline` restituirebbe ciphertext
  a un client esterno che non ha le chiavi (inutile) o, peggio, lo registrerebbe
  come se fosse testo; `send_message` richiederebbe cifrare lato server, cioe
  dare la chiave a un JWT: contraddizione. Tutti i tool MCP di stanza
  (`read_timeline`, `send_message`, `list_participants`, `subscribe_events`,
  `search_knowledge`) vanno rifiutati nelle stanze confidenziali con errore
  esplicito `confidential_room`, non con ciphertext silenzioso. Anche
  `list_participants`, benche siano solo metadati: la regola e una sola,
  semplice da ricordare e da testare.
- **Export solo lato client, sul device dell'esportatore.** L'export
  confidenziale scarica il range cifrato, lo decifra sul device e produce il
  file li. Il server puo attestare il range di metadati (come gia fa la
  catena di audit) ma non puo firmare contenuti che non legge: l'eventuale
  firma sul contenuto esportato e del membro esportatore (Ed25519), e il
  documento di export deve dire chi l'ha prodotta. Un export "ufficiale"
  server-side di contenuti confidenziali non esiste per costruzione.
- **Audit invariato, e di metadati.** Gli audit event di membership, rotazione
  epoca e registrazione device restano lato server: sono la prova di chi ha
  fatto cosa a livello di stanza, e sono esattamente i metadati che il server
  vede comunque.

Nota sul bypass owner/admin (`room-access.js:62-80`): dare accesso alla
stanza a un owner/admin non-membro resta possibile per i metadati (timeline
cifrata illeggibile), ma **non** deve mai comportare ricezione di chiavi: le
distribuzioni vanno solo a membership esplicite con device registrati. Il
bypass non e un canale di consegna (§5.2). Allo stesso modo, `ensurePublicRoomMembership`
e i guest-only token non devono mai applicarsi a una stanza confidenziale:
tipo `public` e modo confidenziale sono incompatibili (§5.1).

## 3. UX di recovery e multi-device

Perdere il seed con tutti i device persi significa perdere la storia. Non
esiste reset lato account che possa ricostruirlo: e il prezzo della proprieta
delle chiavi, e va comunicato al primo setup, non alla prima perdita.

- **Setup iniziale.** Il primo device genera il seed, deriva le chiavi di
  identita e mostra la seed phrase (24 parole, encoding BIP39 o equivalente
  da verificare nello spike) con verifica di conferma prima di abilitare le
  stanze confidenziali. Saltare la conferma lascia l'utente scoperto: la
  conferma e obbligatoria, la frase e mostrata una sola volta.
- **Cambio telefono con vecchio telefono disponibile: pairing.** Il vecchio
  device mostra un QR/link di pairing con scadenza breve (indicativa: 5
  minuti) e un codice di conferma a 6 cifre mostrato su entrambi i device. Il
  nuovo device genera una coppia effimera ECDH; il vecchio wrappa il seed per
  la chiave effimera e lo consegna via relay server (il server vede un blob
  opaco e un codice di rendezvous in scadenza). Il nuovo device, ricevuta la
  conferma dell'utente su entrambi i lati, importa il seed e deriva le stesse
  chiavi di identita (§1.2). In alternativa al relay, lo stesso QR puo
  contenere il seed wrappato in chiaro scansionabile: piu semplice, ma il QR
  diventa il segreto e una foto lo compromette. Raccomandazione: relay con
  scadenza e conferma, QR solo come rendezvous.
- **Cambio telefono senza vecchio telefono: seed phrase.** Il nuovo device
  deriva le stesse chiavi dal seed inserito, scarica dal server le
  distribuzioni dell'utente e apre la storia. Funziona perche le chiavi sono
  derivate, non generate a caso per device (§1.2). Senza seed phrase e senza
  device vivi: perdita totale, stanza illeggibile per quell'utente. Gli altri
  membri non possono "rispedirgli" la chiave della storia vecchia perche le
  distribuzioni sono wrappate per la sua chiave pubblica: potrebbero creare
  nuove distribuzioni per un nuovo device solo se l'utente si ripresenta con
  una nuova identita approvata dai membri (re-invito come utente nuovo).
  L'account resta, la storia no.
- **Membro che cambia telefono a meta stanza**: rientra con pairing o seed
  phrase e riceve eventuali epoche nuove dai membri online (§1.3). Se il suo
  vecchio device resta in giro con le chiavi, e un rischio dell'utente: la
  revoca di un singolo device non esiste in questo modello (chiavi derivate
  condivise). Mitigazione MVP: nessuna, dichiarata. Rotazione identita
  completa (nuovo seed, re-distribuzione di tutte le epoche) e fuori MVP.
- **Storia quando un membro lascia prima della rotazione.** Tra la rimozione
  e la pubblicazione della nuova epoca c'e una finestra: lo stato "rotazione
  in corso" (§1.4) blocca l'invio per chiudere la finestra dal lato dei
  mittenti onesti. Resta vero che tutto cio che il membro uscito aveva gia
  scaricato (messaggi ed epoche) resta suo per sempre, e che un membro
  disonesto con client modificato ignora il blocco. La garanzia reale parte
  dalla pubblicazione della nuova epoca. Il messaggio in UI deve dirlo in
  una frase, non in un paragrafo legale.

## 4. Piano di implementazione a fasi

Numeri di sezione: file e route citati sono quelli verificati in §0. Ogni fase
chiude con i test della sezione indicata; nessuna fase successiva parte se la
precedente non passa i suoi criteri (§5.4).

### 4.1 Fasi e fuori MVP

- **Fase 0, spike crittografico (prerequisito di tutto).** Vettori di test
  condivisi web/Node/adattatore Hermes per: derivazione chiavi da seed, ECDH
  P-256 + HKDF wrap, AES-GCM, firme Ed25519, encoding seed phrase. Decisione
  sull'adattatore Hermes (§4.3). Esito atteso: un pacchetto `core` con le
  primitive confidenziali dietro il platform port esistente
  (`platform.ts`), nessun endpoint nuovo.
- **Fase 1, MVP stanze confidenziali solo testo.** Stanze dm e gruppi piccoli
  (cap indicativo: 32 membri, coerente con ordini di grandezza del registry
  `room-mls.js` che defaulta `maxDevices: 64`): identita da seed, inviti
  firmati con fingerprint, distribuzioni, epoche con rotazione a ogni leave,
  envelope v2 con AAD e firma, rifiuto fail-closed di contenuto non-envelope,
  ricerca client-side base sulla history sincronizzata, export client-side,
  agenti e MCP rifiutati, FTS escluso. Solo testo: niente allegati, niente
  whisper, niente reazioni/edit speciali (§2).
- **Fase 2, robustezza gruppi e recovery.** Rotazioni con membri offline
  (catch-up alla riconnessione, stanza che resta bloccata in modo chiaro se
  il rotatore sparisce), pairing QR completo, indice di ricerca locale
  persistente, eventuale backup wrappato lato server se la decisione 3 (§6)
  lo approva.
- **Fase 3, allegati.** Per file: chiave casuale per file, blob cifrato su R2,
  chiave del file wrappata con la chiave di epoca e referenziata in un
  messaggio envelope v2. Oggi gli allegati vivono su R2 fuori dall'envelope
  (Layer 1 del threat model): la fase 3 e un sottoprogetto suo, con chunking
  per file grandi e limiti di memoria mobile. Reazioni ed edit su ciphertext:
  tecnicamente possibili (payload cifrati come messaggi speciali; edit come
  nuova versione opaca), ma fuori MVP perche toccano il path WS del DO e la
  semantica di timeline: si valutano dopo.
- **Fuori MVP, esplicito**: ricerca server-side (impossibile per costruzione,
  §2), agenti e MCP in stanza (§2), MLS/Double Ratchet (§1.1), protection dei
  metadati, messaggi effimeri con garanzia di cancellazione (il server puo
  conservare copie dei ciphertext; cancellare una riga non e una prova),
  conversione di stanze esistenti con storia in chiaro (una stanza
  confidenziale nasce vuota; ricifrare la storia richiederebbe un client con
  le chiavi che rilegge e riscrive ogni messaggio: eventuale fase separata,
  non promessa).

### 4.2 File probabili toccati

- `packages/core/src/` (nuovo modulo crittografico confidenziale accanto a
  `room-e2e.ts`, oppure estensione con envelope v2 separata; riuso dei
  pattern di `group-cipher.ts` che oggi vive in `packages/sdk/src/` e va
  allineato al core perche React Native importa da core, §0).
- `packages/core/src/platform.ts`: capacita crypto aggiuntive (firme,
  derivazioni) dietro `FluxyPlatformCrypto`.
- `packages/core/src/room-session.ts`: ramo confidenziale fail-closed (niente
  passthrough su errore, §0 e §1.6); oggi `maybeDecryptContent`/`maybeEncryptContent`
  sono il punto esatto in cui innestarlo.
- `packages/core/src/client.ts` e `packages/react-native-sdk/src/`: client
  per i nuovi endpoint (§5.2), dopo parita col core.
- `apps/worker/src/routes/rooms-mutations-http.js`: creazione in modo
  confidenziale, endpoint device/epoch/distribuzioni, rifiuti su
  `e2eEnabled`/`rotateE2eKey` per stanze confidenziali.
- `apps/worker/src/lib/room-access.js`: membership esplicita come unico
  canale per le distribuzioni; bypass e public/guest esclusi (§2, §5.2).
- `apps/worker/db/`: migrazione per modo di cifratura, epoca e tabelle
  device/distribuzioni (§5.1). Lo schema messaggi non cambia: `content TEXT`
  trasporta l'envelope v2.
- `apps/worker/db/0052_messages_fts.sql` (o migrazione successiva):
  esclusione delle righe confidenziali dai trigger FTS.
- `apps/worker/src/lib/message-search.js`: esclusione query-side + errore
  esplicito per le stanze confidenziali.
- `apps/worker/src/lib/agent-runtime.js`: rifiuti alla radice (§2).
- `apps/worker/src/lib/mcp-room-server.js` e `mcp-server.js`: rifiuti MCP
  espliciti (§2).
- `apps/worker/src/durable-objects/room-do.js`: guardia header alla ricezione
  WS (forma ed epoca, §1.6); il dettaglio del path va verificato in spike,
  oggi il DO tratta contenuto opaco.
- `apps/dashboard/`: UI di setup/recovery e stanza confidenziale, separata
  dalla pagina envelope server-wrapped esistente
  (`apps/dashboard/app/settings/e2e/page.tsx`): le due cose non vanno
  confuse nemmeno visivamente.
- Test accanto ai sorgenti con la convenzione esistente (`room-e2e.test.ts`,
  `worker.test.js`, contract test delle route).

### 4.3 Rischi crittografici e interoperabilita

- **Hermes non ha `crypto.subtle`.** Evidenza nel repo: il commento in
  `platform.ts:28` e l'assenza di injection nel pacchetto RN (§0). Opzioni:
  (a) modulo nativo di crittografia per React Native che esponga un
  sottoinsieme SubtleCrypto; (b) libreria JS pura per AES-GCM/HKDF/ECDH/
  Ed25519 dietro lo stesso platform port. Raccomandazione: spike di Fase 0
  con benchmark su testi reali e decisione su misura dei vettori, non sulla
  fiducia. Per i testi dell'MVP una implementazione JS pura e in genere
  sufficiente; gli allegati della Fase 3 potrebbero richiedere il nativo.
  Qualunque scelta, il contratto e il platform port del core: il codice
  confidenziale non chiama mai globali.
- **Nonce management.** IV casuale 96 bit per messaggio (§1.6). Rischi
  concreti: RNG debole/predicibile nell'adattatore mobile, riuso per bug di
  retry (ricifrare lo stesso plaintext con IV nuova e ok; ricifrare con la
  stessa IV e il disastro). Test: due cifrature dello stesso plaintext danno
  IV diverse; test dei vettori con IV fissi solo nei fixture.
- **Chiavi esportabili.** Su web le `CryptoKey` non esportabili limitano
  l'esfiltrazione via XSS, ma un XSS nel client legge comunque i messaggi
  mentre sono in memoria. Le stanze confidenziali richiedono che il client
  non carichi script di terze parti non necessari sulla pagina della stanza:
  e un requisito di prodotto, non di crittografia.
- **Downgrade e confusione di modo.** Un client deve rifiutare contenuto
  non-envelope in una stanza confidenziale e rifiutare l'envelope v1 come
  se fosse v2. Il server deve rifiutare `e2eEnabled`/`rotateE2eKey` su
  stanze confidenziali e il modo confidenziale su stanze `public` (§5.1).
  Ogni scorciatoia "accetta entrambi" e una falla futura.
- **Non inventare crittografia.** Si riusano AES-GCM, HKDF-SHA256, ECDH
  P-256, Ed25519: tutte gia usate nel repo (room-e2e, group-cipher,
  secrets-crypto, vapid, agent-identity). Nessun scheme custom, nessuna
  firma "simulata" come nella vecchia MLS deprecata.
- **Script gia presente nel repo da tenere verde**: `scripts/check-crypto-claims.mjs`
  esiste perche le claim crittografiche sono gia deragliate in passato
  (§0, `mls-encryption.ts`). Le nuove claim vanno aggiunte a quel controllo.

### 4.4 Test di interoperabilita attesi dalla Fase 0

- Stessi vettori (seed fixture, chiavi derivate, wrap/unwrap, envelope v2)
  decifrabili in browser, Node, React Native con l'adattatore scelto.
- Rotazione: fixture con tre membri, uno rimosso, verifica che il suo client
  non decifri l'epoca nuova e che gli altri si.
- Tamper: modifica di un byte di ciphertext, di header, scambio tra messaggi
  e tra stanze: decifratura rifiutata in tutti i casi (AAD + firma, §1.6).

## 5. Superficie API minima, migrazione, flag, accettazione

### 5.1 Modo di cifratura sulla stanza

Raccomandazione: **colonna enum sulla stanza esistente**, non nuovo tipo e
non nuovo flag booleano accatastato a `e2e_enabled`.

- `rooms.encryption_mode TEXT NOT NULL DEFAULT 'none'`, valori ammessi
  `none` | `server-envelope` | `confidential`. La colonna legacy
  `e2e_enabled` resta il riflesso di `server-envelope` finche il codice
  esistente la legge; invariante imposto dal server: `confidential` implica
  `e2e_enabled = 0`, `server-envelope` implica il contrario, mai entrambi.
- Alternativa scartata: nuovo `type = 'confidential'`. Il campo `type`
  (`dm`/`group`/`public`, validato in `rooms-mutations-http.js:1053`) guida
  gia semantiche di accesso (public auto-join) in `room-access.js` e
  `public-room-access.js`: sovraccaricarlo crea rami impliciti in ogni
  controllo. Il modo di cifratura e ortogonale al tipo, con una sola regola:
  `confidential` + `public` e un errore di validazione.
- Alternativa scartata: booleano `confidential` accanto a `e2e_enabled`.
  Due booleani per tre stati ammettono lo stato illegale `entrambi veri`, che
  qualcuno prima o poi accendera. L'enum lo rende inesprimibile.
- Migrazione dati: le stanze esistenti restano `none` o `server-envelope`
  come oggi. Le stanze confidenziali nascono vuote in quel modo (§4.1).
  Nessuna riscrittura di storia, nessun backfill.

### 5.2 Endpoint proposti (minimi)

Tutti autenticati JWT come gli endpoint esistenti, con membership esplicita
richiesta dove indicato (il bypass owner/admin non basta per le distribuzioni, §2):

- `PUT /me/devices` registra le chiavi pubbliche del device corrente
  (firma + wrapping + fingerprint). `GET /users/:userId/devices` lista le
  pubbliche di un utente per gli inviti. `DELETE /me/devices/:deviceId`
  rimuove una registrazione (non revoca il seed, §3: e solo igiene della
  directory).
- Creazione stanza con `{encryptionMode: "confidential", type: "dm"|"group",
  memberIds: [...]}` sul percorso di creazione esistente: il server crea la
  riga in modo confidenziale a epoca 0 senza chiavi; il client del creatore
  pubblica subito dopo le distribuzioni.
- `POST /rooms/:id/key-epochs` pubblica `{epoch, distributions:
  [{userId, wrappedKey, iv, sig}]}`. Il server verifica: chiamante membro
  esplicito, epoca strettamente maggiore di quella corrente, una
  distribuzione per membro destinatario, nessuna distribuzione per non
  membri. Aggiorna `rooms.confidential_epoch` in modo atomico. La firma e
  verificata dai client; il server la conserva per l'audit.
- `GET /rooms/:id/key-epochs?since=<epoch>` restituisce epoche e solo le
  distribuzioni destinate al chiamante. (Restituire anche quelle altrui
  sarebbe crittograficamente innocuo ma allarga la superficie: no.)
- Rifiuti espliciti, non assenze silenziose: `GET /rooms/:id/e2e-key` su una
  stanza confidenziale risponde errore di modo; PATCH con `e2eEnabled` o
  `rotateE2eKey` su stanza confidenziale e errore; invio agente e tool MCP
  in stanza confidenziale sono errori `confidential_room` (§2); ricerca
  server-side su stanza confidenziale risponde "non disponibile, usa la
  ricerca locale".
- I messaggi viaggiano invariati: `content` contiene l'envelope v2 (§1.6).
  Nessun nuovo endpoint di invio. Il server valida header ed epoca (§1.6)
  su REST e sul path WS.

### 5.3 Feature flag e gating per piano

- Esiste gia un meccanismo flag: `apps/worker/src/lib/feature-flags.js`
  (Flagship con fallback env). Nuova chiave `confidential_rooms`, default
  off, valutabile per progetto. Le stanze confidenziali si creano solo con
  flag attivo; a flag spento la stanza resta leggibile ai membri che hanno
  le chiavi (spegnere un flag non deve distruggere dati), ma non se ne
  creano di nuove.
- Gating per piano: nella lib del Worker non e emerso un layer di
  entitlement per piano riutilizzabile in questa ricognizione. Proposta
  prudente: prima il flag per progetto (allowlist), e il gating per piano
  quando esiste un punto unico in cui valutarlo. Non inventare nomi di
  piani in questo documento.

### 5.4 Criteri di accettazione (verificabili, non dichiarativi)

1. **Server compromesso non legge contenuti.** Con fixture reali: dump di
   D1 (righe `rooms`, `messages`, distribuzioni, device) + tutti i segreti
   Worker noti al processo di test, nessuna decifratura di nessun messaggio
   confidenziale riesce. Test automatizzato in CI, non una promessa nel copy.
2. **Nessun endpoint restituisce segreti.** Contract test: ogni endpoint di
   §5.2 restituisce solo chiavi pubbliche, blob wrappati destinati al
   chiamante, o errori. `GET /e2e-key` su stanza confidenziale fallisce.
3. **Rotazione effettiva.** Test di scenario §4.4: dopo rimozione e
   pubblicazione epoca, il client del membro uscito non decifra i messaggi
   nuovi; i client dei rimasti si.
4. **Fail-closed.** Contenuto non-envelope, envelope v1, tamper di AAD/firma:
   errore lato client, nessun rendering come testo, nessun fallback a chiaro.
5. **Agente e MCP esclusi.** Test: mention e invocazione agente in stanza
   confidenziale non raggiungono il provider (mock che fallisce se chiamato);
   i tool MCP di stanza rispondono `confidential_room`.
6. **FTS pulito.** Dopo invio in stanza confidenziale, termini del plaintext
   non sono presenti in `messages_fts` e la ricerca server-side su quella
   stanza risponde non disponibile.
7. **Interoperabilita.** Vettori §4.4 verdi su web, Node, React Native.
8. **Audit esterno prima della claim.** Revisione crittografica esterna del
   protocollo e dell'implementazione prima di cambiare qualunque claim
   pubblica. Fino ad allora docs e UI dicono "sperimentale" o non dicono
   nulla, e `status-and-limits` resta allineato al threat model.

## 6. Stime e decisioni che spettano all'utente

### 6.1 Stime per fase (ordini di grandezza, settimane)

Assunzioni: un ingegnere senior a tempo pieno, niente attese di design
system gia pronte da inventare, audit esterno in parallelo alla fine. Sono
stime di lavoro di sviluppo, non promesse di calendario.

- Fase 0 (spike + vettori + scelta adattatore Hermes): 1-2 settimane.
- Fase 1 (MVP testo, web + Worker + SDK core): 4-6 settimane. Include
  endpoint, UI minima, rifiuti agente/MCP/FTS, test §5.4 punti 1-6.
- Parita React Native (dipende dall'esito dello spike): +2-3 settimane.
- Fase 2 (gruppi robusti, pairing, ricerca locale persistente): 4-6
  settimane. Con backup lato server approvato: +1-2 per KDF password e
  cancellazione (§6.2 decisione 3).
- Fase 3 (allegati cifrati): 3-5 settimane. Reazioni/edit cifrati: +2-4,
  solo se richiesti da utenti reali.
- Audit crittografico esterno: 2-4 settimane di calendario (revisione +
  fix dei rilievi), in gran parte in parallelo allo sviluppo finale.

Totale indicativo per dichiarare la feature a un cliente: 8-12 settimane di
lavoro ingegneristico piu la finestra di audit. Chiunque prometta meno sta
tagliando o i test o l'audit.

### 6.2 Le tre decisioni da prendere prima di scrivere codice

**Decisione 1: recovery delle chiavi.**
Opzioni: (a) solo seed phrase + pairing tra device (§3): semplice, nessuna
superficie server, perdita totale se seed e device si perdono insieme;
(b) seed phrase + backup facoltativo del seed wrappato con password,
conservato opaco dal server: recuperabile con password, ma il blob diventa
un bersaglio di brute force offline e una responsabilita di cancellazione;
(c) recovery sociale (fidati designati): la piu comoda, la piu complessa,
fuori scala per l'MVP.
Raccomandazione: (a) per l'MVP; (b) solo come Fase 2 esplicita. Se si sceglie
(b) subito, la Fase 1 deve includere KDF password-specificato (PBKDF2 via
WebCrypto o derivazione equivalente), limiti di tentativo e cancellazione
verificabile del blob.

**Decisione 2: agenti esclusi come regola di prodotto, si o no.**
Raccomandazione: si, esclusi sempre e per costruzione (§2), e dichiarato in
UI al momento della creazione ("in questa stanza nessun agente puo
leggere"). L'alternativa (agente lato server con accesso alle chiavi
dell'utente) contraddice la definizione stessa di stanza confidenziale e
trasforma la feature in "Envelope con piu passaggi": se quella e la
richiesta reale, questo documento non e il design giusto e va riscritto
prima di spendere settimane. Un agente on-device con le chiavi dell'utente
e un progetto separato, non una variante.

**Decisione 3: retention di backup cifrati lato server, si o no.**
Diversa dalla decisione 1 perche riguarda anche i blob di stato (chiavi di
epoca wrappate per il recupero multi-device, eventuale indice locale):
conservarli sul server e crittograficamente sicuro (sono opachi senza il
seed) e rende il cambio telefono senza seed phrase piu gestibile, ma crea
obblighi: cancellazione su richiesta e su chiusura stanza/utente, retention
coerente con PITR e backup D1 del threat model, e un perimetro GDPR da
scrivere. Raccomandazione: MVP senza retention oltre le distribuzioni di
epoca gia previste in §5.2 (quelle servono a chiunque intra e non sono un
backup); decidere la retention aggiuntiva solo con i requisiti legali alla
mano.

Default prudenti se l'utente non decide: seed phrase obbligatoria senza
backup server (decisione 1a), agenti esclusi (decisione 2 si), nessuna
retention aggiuntiva (decisione 3 no). Sono i default che mantengono
verificabile il criterio 1 di §5.4.

## Spike implementato (2026-12-10)

Fase 0 (§4.1) realizzata come spike isolato nel core, prima di qualunque
integrazione: `packages/core/src/confidential-crypto.ts`, esportato solo dal
subpath dedicato `./confidential-crypto` in `packages/core/package.json`
(nessuna voce nel barrel `index.ts`, nessun collegamento a `room-session` o
`useChat`, nessuna nuova dipendenza runtime, nessun endpoint). Nessun flusso
esistente e toccato: la crittografia stanza attuale (envelope v1
server-wrapped) resta com'era e nessuna stanza confidenziale esiste ancora.
Le tre decisioni di prodotto sono assunte come default sopra: seed locale
come radice, agenti esclusi dalle stanze confidenziali, nessuna retention
server di backup cifrati in MVP.

### API risultante

WebCrypto iniettabile in ogni operazione tramite
`ConfidentialCryptoOptions { subtle?, platform? }`: `options.subtle` esplicito
vince; altrimenti `platform.crypto.subtle` del platform port esistente
(`platform.ts`); altrimenti `globalThis.crypto.subtle`. Un `subtle: undefined`
esplicitamente presente nell'options e trattato come assente anche se un
globale esiste (fail-closed, nessuna fallback in chiaro).

- `generateIdentityFromSeed(seed32, options?) -> ConfidentialIdentity`.
  Deterministico: HKDF-SHA256 (salt pubblico fisso `fluxy-confidential/v1`) con
  `info` distinte `fluxy-confidential/v1/sign` (seed Ed25519) e
  `fluxy-confidential/v1/wrap` (scalare ECDH P-256 normalizzato in [1, n-1]).
  Restituisce chiavi `CryptoKey` private non esportabili, chiavi pubbliche
  `CryptoKey` esportabili con relativi SPKI base64url
  (`signPublicKeySpki`, `wrapPublicKeySpki`), fingerprint separate
  (`signFingerprint`, `wrapFingerprint`, piu alias `fingerprint` =
  signFingerprint) definite come prime 16 chars base64url di
  SHA-256(SPKI), e i materiali derivati sensibili `signSeed`/`wrapSeed`
  (equivalenti alle private: solo locale/test, mai trasmettere).
  Nota di implementazione: WebCrypto rifiuta l'import di private key da solo
  seed (Ed25519 raw/JWK senza `x`, P-256 JWK senza punto pubblico), quindi il
  punto pubblico e calcolato con moltiplicazione scalare BigInt interna
  (P-256 affine, Ed25519 twisted-Edwards affine, clamp SHA-512 standard).
  Verificata contro il vettore RFC 8032, coppie generate dalla piattaforma e
  vettore pinnato nei test (seed `0..31`: SPKI e fingerprint fissi).
- `generateRoomSecret(options?) -> Uint8Array(32)`. Solo RNG di piattaforma;
  assenza di RNG = errore tipizzato, nessun segreto di ripiego.
- `wrapRoomSecret(secret, recipientPublicKey, signerPrivateKey,
  {roomId, epoch, fromDeviceId}, options?) -> ConfidentialWrapEnvelope`
  (JSON-serializzabile, base64url). ECDH effimero P-256 verso la chiave di
  wrapping del destinatario (accetta `CryptoKey` esportabile o SPKI
  base64url), HKDF-SHA256 con info che lega AAD canonico ed SPKI effimera,
  AES-GCM-256; AAD = JSON canonico (chiavi ordinate) di
  `(v, roomId, epoch, fromDeviceId, recipientFingerprint)`; firma Ed25519 del
  distributore sui byte canonici dell'envelope senza `sig`.
- `unwrapRoomSecret(envelope, recipientPrivateKey, expected {roomId, epoch},
  signerPublicKey?, options?) -> Uint8Array(32)`. Con
  `options.recipientPublicKey` verifica anche la fingerprint del
  destinatario; con `signerPublicKey` verifica la firma prima di decifrare.
- `sealMessage(roomSecret, plaintextUtf8,
  {roomId, epoch, deviceId, clientMessageId, signKey, signPublicKey?}, options?)
  -> ConfidentialMessageEnvelope` (`e2e:2, v:1, suite:"AES-256-GCM/HKDF-SHA256"`).
  AES-GCM-256 con IV casuale 96 bit, AAD = JSON canonico di
  `(v, roomId, epoch, deviceId, clientMessageId)`, firma Ed25519 per messaggio
  sull'header senza `sig` + ciphertext (via forma canonica).
- `openMessage(envelope, roomSecret, expectedAad, signerPublicKey, options?)
  -> string`. `signerPublicKey` e obbligatorio nel tipo (design §1.6): firma
  verificata prima della decifratura, poi tag GCM su AAD.
- Helper esportati: `fingerprintForSpki(spkiB64Url, options?)`,
  `base64UrlEncode`/`base64UrlDecode` (base64url senza padding, validati).

Semplificazione spike rispetto a §1.1: il segreto di stanza (ruotato a ogni
epoca, §1.4) e usato direttamente come chiave AES-256; non c'e un ulteriore
strato HKDF di derivazione chiave-epoca da un segreto master longevo. La
decisione e dell'integrazione, non cambia i formati envelope qui definiti se
non per chiavi con significato diverso.

### Semantica degli errori

Unica classe `ConfidentialCryptoError` con `code` stabile (pattern coerente
con le classi errore del core): `missing_subtle`, `missing_randomness`,
`unsupported_algorithm`, `invalid_seed`, `invalid_room_secret`,
`invalid_envelope`, `invalid_key`, `aad_mismatch`, `epoch_mismatch`,
`bad_signature`, `decrypt_failed`. Controlli in ordine fail-closed: forma e
lunghezze, epoch (`epoch_mismatch`), room/AAD (`aad_mismatch`; per i wrap
anche fingerprint destinatario quando la chiave pubblica propria e fornita),
firma (`bad_signature`; sui messaggi obbligatoria e verificata prima del
decrypt, quindi un ciphertext manomesso di solito fallisce qui), infine
decifratura (`decrypt_failed`: membro sbagliato, segreto sbagliato, tag
invalido). Nessuna operazione restituisce mai plaintext o envelope parziali
su errore.

### Limiti noti dello spike

- **Niente rotazione automatica qui**: nessuna generazione di epoche, nessun
  re-key a leave, nessun contatore monotono lato client (design §1.4 e lavoro
  di integrazione). `epoch` e solo un campo legato da AAD/firma.
- **Niente integrazione stanza**: nessun ramo fail-closed in `room-session`,
  nessun endpoint device/epoche/distribuzioni, nessuna directory, nessun
  rifiuto agente/MCP/FTS, nessuna UI di fingerprint (§5.2 resta da costruire).
- **Hermes senza subtle richiede injection**: senza `crypto.subtle` iniettato
  (`options.subtle` o `platform.crypto.subtle`) ogni operazione lancia
  `missing_subtle`. L'adattatore nativo/puro per React Native e la misura dei
  vettori web/Node/RN (§4.3/§4.4) restano da fare; i vettori qui sono verdi
  solo su Node con WebCrypto reale.
- La moltiplicazione scalare BigInt affine non e constant-time (commento
  `shortcut:` nel sorgente): su mobile va sostituita da un'implementazione
  constant-time o dall'import nativo da seed quando l'adattatore esiste.
  Le `CryptoKey` private sono non esportabili, ma un XSS nel client legge
  comunque i messaggi in memoria (§4.3).
- La chiave effimera ECDH e generata estraibile solo per esportarne la
  pubblica SPKI; la privata effimera non viene mai esportata ed e scartata
  dopo il wrap.
- Niente seed phrase/pairing (§3), niente ricerca client-side, niente export
  client-side: sono interazioni applicative sopra queste primitive.
- Lo spike non abilita nessuna claim pubblica: restano validi "E2EE not
  claimed" e il criterio di audit esterno (§5.4 punto 8) prima di qualunque
  cambio di copy.

### Verifiche dello spike (2026-12-10)

`packages/core/src/confidential-crypto.test.ts` (Node, WebCrypto reale):
identita deterministica da seed + vettore fisso pinnato, seed diverso ->
chiavi diverse, wrap/unwrap roundtrip anche via JSON, membro sbagliato non
decifra, tamper di ciphertext/firma/header -> throw tipizzato, epoca sbagliata
-> `epoch_mismatch`, roomId sbagliato in open -> `aad_mismatch`, firma con
chiave diversa -> `bad_signature`, segreto sbagliato con firma valida ->
`decrypt_failed`, IV sempre diverse, `subtle: undefined` iniettato ->
`missing_subtle` su identita/wrap/seal (mai plaintext). Esiti comandi al
momento della consegna dello spike: test mirato 24/24, typecheck e build del
core verdi (dettaglio nel report di consegna).

### Recovery e pairing (Fase 2, 2026-12-10)

Stato: fatto in `packages/core/src/confidential-crypto.ts` (backup code `fluxy-seed1-...` con checksum, non BIP39), `apps/worker/src/routes/rooms-confidential-pairing-http.js` (append-wrap: solo membri, solo epoca latest, destinatario device registrato di un membro), `packages/core/src/confidential-room.ts` (`createPairingPayload`/`wrapCurrentSecretForDevice`, `joinExisting` invariato con `missing_wrap` senza wrap) e dashboard `RoomInfoPanel` (sezione "Confidential backup").
