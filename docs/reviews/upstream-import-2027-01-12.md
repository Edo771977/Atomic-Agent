# Notte 39 — Testo visibile nei contenitori comuni

Status: review
Owner: docs/reviews/

Rilevazioni del 16 dicembre 2026, ora di Roma. Il nome del rapporto segue la sequenza richiesta. **Eseguiti** `git fetch origin main` e i due controlli di ascendenza per #628 (`9ad947de42`) e #629 (`dc6873924a`). Entrambi presenti. I due rami partono da `dc6873924a`. Il [ledger della notte 39](upstream-import-2026-12-16-night39-ledger.json) deriva da [quello della notte 38](upstream-import-2026-12-16-night38-ledger.json). Cambia solo la voce #1691 replay browser.

## A. [#630](https://github.com/Edo771977/Atomic-Agent/pull/630) · sicurezza

Il proprietario ha scelto di proseguire il candidato 3 del [bilancio](../plans/phase-balance-2026-12-16.md). Il passo `text` conserva la versione 1, i limiti, il digest e la fiducia della sessione. **Eseguito** `git tag --contains 9ad947de42`, nessun risultato. Nessun tag pubblicato su origin secondo `git ls-remote --tags origin`. La #628 è entrata su main il 16 dicembre alle 22:39, meno di un giorno prima. Non si richiede nuovo trust per questa correzione.

Un passo salvato e già approvato può passare da “testo atteso non trovato” a “verifica superata”. Una seconda copia ora riconosciuta nel principale o in qualsiasi iframe può cambiare “verifica superata” in “testo ambiguo o presente in un frame”. Una conferma disponibile solo ai lettori di schermo può risultare assente.

### Regola e limiti

Nel frame principale occorre esattamente un nodo AX StaticText non ignorato con origine contents attiva, corrispondente all’intero testo dopo NFC e normalizzazione degli spazi. Le maiuscole contano e i nodi non si concatenano. Il veto di ogni iframe usa la stessa funzione, anche con una sessione CDP separata. Il testo diretto del body, div, span, liste, link, pulsanti, dialoghi, log, note, didascalie, citazioni e testo formattato sono ammessi. Anche menuitem, tab e tooltip possono contenere testo statico visibile.

L’ascendenza AX esclude regioni nascoste o modificabili e i ruoli textbox, searchbox, combobox, listbox, option e spinbutton. Questi ruoli possono rappresentare dati inseriti o selezionati. Restano esclusi input anche password, textarea, select, option, contenteditable e discendenti. Nomi da aria-label, title o alt da soli non generano candidati.

DOMSnapshot può solo scartare o rendere incerto un candidato AX. Si leggono temporaneamente i seguenti dati.

- ID del frame, backendNodeId, tipo, nome, genitori e attributi per confermare il nodo di testo e risalire agli antenati, inclusi hidden e aria-hidden. Il contenuto generato è escluso. Se manca l’ID di una foglia AX, quello del genitore serve solo a riconoscere ::before e ::after. Altrimenti la verifica è incerta.
- layout.text e bounds per confermare il testo reso e la sua area. Opacity e visibility lungo la catena escludono trasparenza totale e contenuto invisibile. Display none non fornisce testo statico reso. Font-size sulla riga del testo esclude il corpo zero anche se l’antenato ha altre dimensioni.
- Position stabilisce se applicare clip rect agli elementi assoluti o fissi. Clip-path inset usa distanze in px o percentuali del rettangolo dell’elemento. Si intersecano i ritagli degli antenati con i limiti del testo. La riga del testo ripete gli stili del genitore, ma ha un rettangolo diverso e non deve applicare il ritaglio una seconda volta.
- Dopo il ritaglio devono restare almeno 2 × 2 px CSS con intersezione del documento, misurato da contentWidth e contentHeight. È quindi ammesso il testo raggiungibile scorrendo. Ritagli non interpretabili e divergenze tra testo AX e testo reso richiedono la persona. **Non eseguite** analisi dei pixel, del contrasto o delle sovrapposizioni.

Restano invariati i controlli di identità di pagina, frame e documenti, la scadenza, i controlli del trust, l’annullamento e la lettura autorizzata dei soli metadati nel registro. Nessuno script di pagina per verificare il testo. Nessuna vista finale né nuovi campi o messaggi. Opzione spenta per impostazione predefinita. Restano fuori valori, confronti approssimati, parametri del testo, selezione di un frame, URL e replay a schermo.

### Prove simulate

Prima del codice, su main con i soli test, 36 rossi e 34 verdi. Ripetizione con le prove aggiuntive e l’implementazione di main in una copia locale, 43 rossi e 34 verdi. Sul ramo 77/77 verdi nei due file scenario-text.test.ts e scenario-visible-text.test.ts. Con scenario-contract.test.ts, scenario-consumer.test.ts, scenario-replay-consumer.test.ts e scenario-export.test.ts, 319/319 verdi, incluse le 276 prove della #628.

Le fixture simulano anche iframe dello stesso sito e isolati, duplicati in contenitori diversi, input accanto a una conferma, aria-hidden, contenuto generato, font nullo, posizione negativa, ritagli e casi ordinari accettati. Nove mutazioni indipendenti rilevate in una copia locale, senza rami di prova.

| Mutazione | Prove rosse su 77 |
|---|---:|
| Ripristino dell’elenco chiuso sui contenitori delle fixture | 43 |
| Rimozione del controllo clip | 1 |
| Elenco chiuso solo nel frame figlio | 3 |
| Ammissione di option | 1 |
| Attributo aria-hidden ignorato | 1 |
| Candidato ricavato dal layout in assenza di testo AX | 12 |
| Rimozione del controllo clip-path | 2 |
| Ammissione del testo a sinistra del documento | 1 |
| Font-size zero ammesso | 1 |

### Prove eseguite su host

Node 26.13.1 e Playwright 1.59.1. Linux Debian 12 in Docker con Chromium 156 sotto `tini -s` e Windows con Chrome 158. Assensi della persona **simulati**. Con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` eseguire `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check text-"` su loopback.

| Caso | Linux | Windows | Esito atteso |
|---|---|---|---|
| Click che mostra un div senza ruolo | 20/20 | 20/20 | Verifica superata |
| Solo span sr-only da 1 × 1 px con clip | 20/20 | 20/20 | Testo atteso non trovato |
| Div principale e button in iframe tra localhost e 127.0.0.1 | 20/20 | 20/20 | Testo ambiguo o presente in un frame |

**Eseguiti** 120/120 giri per sistema sulla revisione finale, 240/240 in totale, inclusi i tre casi della #628. Ogni giro ha registrato un click invocato e osservato, zero richieste aggiuntive durante la verifica, chiusura e zero processi residui con lo stesso PID e data di nascita. I 40 casi cross-site per sistema confermano il target iframe separato. Nessun sentinel della pagina negli esiti, negli eventi raccolti, nelle proiezioni di approvazione, in trace, nei log o nei file dello stato. Nessuna sessione salvata. Contenitore tornato allo stato iniziale arrestato, PID 0.

**Eseguite** anche 20 prove aggiuntive locali su Chromium Linux con HTML sintetico. Confermati i contenitori, tab, menuitem e tooltip, le esclusioni, il ritaglio parziale accettato, il testo sotto la prima schermata, il doppione e ::first-letter non verificabile in caso di divergenza.

**Eseguiti** 20 giri del canarino per sistema con `ATAG_VERIFY_REQUIRE_BROWSER=1`, ciascuno con e senza iframe cross-site. Il primo tentativo Windows aveva restituito “non verificabile”. Chrome ripete foglie InlineTextBox del testo generato. Riprodotto con una prova **simulata** rossa, poi verde. Sono ammesse ripetizioni solo di InlineTextBox senza ID DOM e con lo stesso genitore. Queste foglie non possono identificare un candidato né un antenato. Il canarino esistente usa un div senza ruolo, una copia sr-only e copie generate. I 60 nuovi giri E2E sono separati dal conteggio dei 15 test browser nel workflow.

**Eseguiti** su host e **simulati** nell’area scenari Windows 556 test verdi con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` prima degli ultimi sette casi simulati. E2E e canarino richiedono variabili separate. Su Linux 86 verdi tra scenario-consumer-files e scenario-store, un caso Windows **non eseguito**. Inclusi percorsi annidati con spazi, symlink Linux, junction, nomi brevi 8.3 e unità diversa da C su Windows. **Non eseguite** localmente la suite integrale, l’interazione manuale TUI e le prove native macOS.

## B. Upstream

**Eseguiti** `npm run upstream:status -- --upstream-ref 898d119cafc5a4fb3c793fa15f67524debc98ea8`, `git fetch upstream main` e `npm run upstream:status -- --upstream-ref upstream/main`. I JSON coincidono anche con le due esecuzioni che includono il fetch automatico. Upstream invariato a `898d119caf`. Su 1034 patch, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare con il [filtro del fork](../user/fork-scope.md). Nessuna sotto-ondata proposta e nessun import.

## C. Consegna e CI

**Eseguiti** sui due rami lint, imports:check, typecheck:tests e docs:check. Nessuna nuova diagnostica sulle 659 censite. Il primo docs:check del ramo A ha rilevato la conversione automatica CRLF degli originali archiviati nel checkout Windows. Ripristinati localmente i byte LF di main. Nessun file dell’archivio nel diff. Nessuna modifica ai workflow o alle prove instabili indicate dal proprietario. **Eseguiti** controllo UTF-8, confronto del ledger e `git merge-tree --write-tree` su entrambe le PR con main e fra loro, senza conflitti. Nessuna PR unita.

**Eseguita** la lettura dei log dei 25 job conclusi delle due PR della notte al momento del rilevamento. Nessun “Premature close”, inclusi i tre job Bubblewrap con [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49919769398/job/153854950850). [Image-smoke](https://github.com/Edo771977/Atomic-Agent/actions/runs/49919769330/job/153854949825) verde, senza il problema Docker Hub della notte precedente. W10.2 usa la mediana di tre misure. **Non eseguita** la verifica dei log non ancora disponibili.

**Eseguito** il [canarino GitHub della #630](https://github.com/Edo771977/Atomic-Agent/actions/runs/49919769297/job/153854950848). Il log conferma casella e testo statico in Chromium con e senza iframe cross-site. Tutti i 15 test browser reali sono passati, nessuno saltato.

**Eseguita** la lettura delle PR aperte alle 23:50:03 di Roma. Il commit del rapporto che registra questa fotografia riavvia le verifiche della #631.

| Ordine | PR e livello | Head osservato | CI GitHub |
|---|---|---|---|
| 1 | [#630](https://github.com/Edo771977/Atomic-Agent/pull/630) [sicurezza] | `8f9c88e5d8` | 16 SUCCESS, 5 IN_PROGRESS |
| 2 | [#631](https://github.com/Edo771977/Atomic-Agent/pull/631) [doc/test] | `137f54ccd8` | 9 SUCCESS, 7 IN_PROGRESS |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab053911` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
