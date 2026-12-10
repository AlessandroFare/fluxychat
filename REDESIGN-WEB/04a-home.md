# 04a : Home pubblica: design contract (Fase 4A, redesign-web)

Subagent: Fase 4A · Direzione 1 «Alluminio e hairline» (`02-direzioni.md` §Direzione 1),
token Fase 3 (`03-tokens.md`), finding F-02/F-03/F-04/F-05/F-06/F-08/F-09 (`01-audit-landing.md`).
Skill: `design-taste-frontend`, `anti-ui-slop` caricate. Modalità landing: VARIANCE 7–8 /
MOTION 4–6 / DENSITY 2–4. Nessun font/lib nuovo, nessuna logica/routing/auth/API/SEO toccata,
nessun nome pubblico di componente cambiato, nessun fatto/prezzo/claim inventato, nessun
em dash nel copy nuovo o toccato.

## Obiettivo di pagina e azione primaria

La home deve provare il prodotto prima di spiegarlo: un visitatore a 1440×900 vede titolo,
prezzo vero e azione, **e la console simulata chiusa nel primo viewport** (con la sua nota
«Simulated preview: illustrative rooms, not live telemetry»), senza scroll orizzontale.
**Una sola azione primaria per schermo hero:** «Open the live room, no signup» (`/demo`),
secondaria solo testuale («Read the 2-minute quickstart», `/get-started`). Header/footer,
skip-link e CTA Fase 3 restano invariati.

## Gerarchia sezioni e contenuti reali (nessun fatto nuovo)

1. **Hero compatto asimmetrico (F-02):** copy a sinistra (label, H1, lead accorciato ma con
   gli stessi fatti: WebSocket unico, replay D1, approvazione di una persona nominata,
   prezzo per messaggio persistito, hosted da $20/mo, self-host MIT), azioni, nota con
   limite Free, beta, MIT e link alla tabella di parità. A destra, incorniciata come
   pannello unico hairline, la console esistente (`LandingConsole`, 4 canali) in griglia
   2×2 compatta: è l'evidenza sopra la piega. Su ≤900px la console impila sotto la copy
   in 2 colonne (non più 4 canali a piena altezza).
2. **Striscia stack (unico pattern «spec» compatto):** Runtime / History / Client /
   Licence subito sotto l'hero, senza triade label→h2→lead. È la sola griglia `specsGrid`
   rimasta in forma di griglia (F-05).
3. **Live room simulata:** triade canonica label→h2→lead (unica rimasta integra), pannello
   interattivo esistente, CTA primaria `/demo`, nota missioni. Titolo statico ink (F-04).
4. **Atlas moduli:** invariato (fuori da questa fase salvo posizionamento, nessuno).
5. **Kernel statico (F-03):** titolo, lead e i tre step Wake/Replay/Invoke **sempre
   visibili** in righe statiche; niente sticky, niente fade a opacity 0, niente rail di
   progresso. Pannello codice a destra con `pre-wrap` e mono a 12px minimo anche su
   mobile (niente scroll orizzontale interno).
6. **Quickstart:** niente label, titolo a sinistra e lead nella colonna destra (testata
   divisa), comandi esistenti con copia. Titolo statico ink.
7. **Use cases:** niente più stack-card enormi sticky; tre righe linkate (indice/settore,
   titolo, una frase, freccia) con hairline, altezza pari al contenuto. La frase che
   descriveva le card diventa la nota sotto le righe, senza «cards stack».
8. **Operations (HITL):** azioni invariate; le quattro spec diventano **righe** a tre
   colonne (label, valore, testo) su un'unica lista hairline, non una griglia.
9. **Connect:** niente label; nel titolo la parola «room.» è accento statico
   `var(--brand-text)` (#8f3600, 6,34:1 su ground, Fase 3); le tre spec diventano righe
   a due colonne (label+valore a sinistra, testo a destra).
10. **Compare-mini:** niente label; titolo statico, lead con i tre prezzi veri e link
    alla parity table; i quattro fatti diventano una riga-tabella compatta a quattro
    colonne senza bordo superiore (trattamento diverso da stack/Operations/Connect).
11. **Pricing home:** piani e prezzi invariati (fase successiva). Rimossa solo la nota
    interna di runbook (`STRIPE_SECRET_KEY`, `/health.paymentsEnabled`): restano i fatti
    utente (piani self-serve, beta, MIT, costo Cloudflare a carico dell'utente, link
    «Full pricing») (F-06). Stessa rimozione, solo frase finale, dalla nota della tabella
    costi Cloudflare montata in home («Run pnpm run check:pricing…»): resta «trattala
    come stima lato richieste» + link ai prezzi live Cloudflare.
12. **Costo Cloudflare, FAQ, CTA finale, footer:** invariati (FAQ ha già testata laterale).

## Decisioni di motion (budget landing 120–280ms, una entrata hero)

- **Niente scrub arancione sui titoli (F-04):** sulla home spariscono `ScrubText` e
  `SplitText` dagli h2 (titoli statici ink; unico accento testuale statico: «room.» in
  Connect, in `--brand-text`). Mai stati intermedi a metà parola. `landing-text.tsx`
  non viene toccato: lo scrub resta disponibile alle fasi successive, qui è solo
  inutilizzato sulla home.
- **Capitoli Kernel:** rimosso il blocco scroll-linked in `landing-motion.tsx` (niente
  `data-motion`, niente opacity/transform guidati dallo scroll); restano le righe statiche.
- **Curtain intro (F-09):** resta, ma **una sola volta per sessione** (`sessionStorage`),
  tetto invariato ≤800ms (660ms + 140ms). Scelta contro la rimozione: è il momento di
  marca della prima visita; il difetto F-09 era la ripetizione a ogni reload/ritorno,
  non la cortina in sé. Con `prefers-reduced-motion` resta spenta (stato finale immediato).
- **Cursore (F-08):** `LandingMotion` non passa più `hideNative`: il cursore nativo non è
  mai nascosto da questa pagina; dot/anello restano alone supplementare.
- Restano: entrata sezioni una tantum (`data-fx`, solo `translateY` 14px→0, portata a
  280ms), hover/press esistenti (già ≤150ms, Fase 3), animazioni meter della console e
  live room perché simulano il prodotto. `prefers-reduced-motion`: stato finale visibile
  ovunque (blocchi CSS esistenti + JS esistente).

## Verifiche previste

Screenshot prima (baseline Fase 1 in `design/redesign-shots-landing`, riusata) e dopo
(stessa cartella, suffisso `fase4a`: desktop 1440 light/dark + mobile 390 light/dark,
home intera a fette), aperti prima del report. `typecheck` dashboard verde, lint mirato
sui file toccati 0 errori, `build` verde (dev server porta libera 3115, mai 3109),
grep em dash sulle righe toccate = 0 nel copy visibile.
