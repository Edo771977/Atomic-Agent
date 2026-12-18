# Notte 44 · Verifica esatta del valore di un campo

Status: review
Owner: docs/reviews/

Rilevazioni del 17 dicembre 2026, ora di Roma. Il nome del rapporto prosegue la sequenza richiesta. **Eseguiti** `git fetch origin main` e `git log origin/main --oneline --grep="Merge pull request #635 "`. Base comune `a9a75c76ae`, merge della #635. Nel [ledger della notte 44](upstream-import-2026-12-17-night44-ledger.json) cambia solo la riga #1691 replay browser rispetto alla [notte 39](upstream-import-2026-12-16-night39-ledger.json).

## A. [#636](https://github.com/Edo771977/Atomic-Agent/pull/636) · sicurezza

Prima notte del seguito del [candidato 3](../plans/phase-balance-2026-12-16.md). Il passo `value` v1 resta dietro l’opzione scenari, spenta di default. La definizione conserva un letterale di 0–200 caratteri o il riferimento a un parametro tipizzato pubblico. Se precede un `type` con quel parametro si usa la sua ultima risposta, altrimenti si chiede il dato in privato prima del browser. La risposta abbinata viene mascherata anche nel dispatch di `type`. Un letterale riservato ferma il flusso prima del browser. Cambiare i passi richiede nuovo trust. Le versioni precedenti rifiutano `value`.

### Lettura e limiti

Il registro privato autorizza una lettura dei soli metadati. `boundedRead` limita le letture con `verify()` prima e dopo, a intervalli crescenti fra 100 e 500 ms. La pagina, i frame e i documenti devono mantenere la stessa identità. Il confronto richiede un solo ruolo e nome esatti nel frame principale. Prima di accedere alla proprietà del campo si controllano gli altri alberi AX, comprese le sessioni separate per gli iframe cross-site. Un omonimo ferma la verifica. Un frame illeggibile, un collegamento assente o un’identità incerta richiedono la persona.

Chromium trasmette snapshot completi al processo locale. **Non è garantita l’assenza di dati sensibili dal trasporto CDP.** La funzione di confronto evita di consultare il valore del campo escluso. Abbina `backendDOMNodeId` al singolo `backendNodeId` dello stesso documento in `DOMSnapshot.captureSnapshot`. A ogni tentativo legge tag, tipo e attributi correnti prima di accedere ad AX.value e al valore DOM. Nessun codice in pagina, focus, click o navigazione per la verifica. Sono esclusi password, hidden, file, credenziali e pagamenti indicati da autocomplete, HTML modificabile, controlli personalizzati e select multiple. Il controllo riguarda il tipo presente al momento della lettura. Uno snapshot non ricostruisce cambiamenti precedenti fra due letture.

Il valore DOM deriva da `inputValue`, `textValue` o dall’etichetta dell’unica opzione selezionata. **Eseguita** una sonda Chrome su dati sintetici. Per un campo vuoto manca AX.value, ammesso solo con voce DOM esplicitamente vuota. Per `3.50` in un input numerico AX restituisce il numero `3.5`. Grafie discordanti richiedono la persona. Il confronto con l’atteso applica soltanto NFC. Maiuscole, spazi e separatore decimale contano. Nessuna vista finale. Gli esiti fissi riportano il passo e, se necessario, l’avviso di azione parziale.

### Prove simulate

Prima del codice, 71 fallimenti e 243 successi su main. Mancavano il contratto, il confronto e il rifiuto del letterale riservato. Con i test definitivi ripetuti su main, 74 fallimenti e 244 successi. Sulla proposta 318/318 verdi. Riprodurre con Vitest sui file `scenario-contract.test.ts` e `scenario-value.test.ts` in `src/tools/browser` e `scenario-consumer.test.ts`, `scenario-replay-consumer.test.ts`, `scenario-export.test.ts` in `src/runtime`.

Verificati i cinque digest e i byte delle definizioni preesistenti, il nuovo digest, export → save senza trust, il comportamento normale dopo type con testo, intero, decimale e codice, i casi vuoti, ritardati e oltre scadenza, NFC, revoca e annullamento. Getter sentinella rilevano accessi vietati anche se l’errore viene intercettato. Una prova aggiunta ha trovato un falso rifiuto con una listbox omonima di una combobox. Corretto imponendo il ruolo esatto. Un ruolo diverso può solo aiutare a spiegare un rifiuto quando manca il bersaglio.

Undici mutazioni isolate rilevate in una copia senza ramo Git.

| Mutazione simulata | Test rossi |
|---|---:|
| Trim prima del confronto | 2 |
| Lettura AX prima del veto password | 8 |
| Nessun controllo del tipo al momento della lettura, incluso cambio a password | 4 |
| Valore atteso nel messaggio di scadenza | 7 |
| Valore letto nel messaggio di un’eccezione | 10 |
| Omonimo in iframe ignorato | 2 |
| Discordanza AX/DOM accettata | 2 |
| Parametro segreto ammesso | 1 |
| ID DOM mancante accettato | 1 |
| Autocomplete ignorato | 4 |
| Campo di testo ordinario rifiutato | 22 |

### Prove eseguite su host

Node 26.13.1. Chromium 156 su Debian 12 in Docker sotto `tini -s` e Chrome 158.0.8127.108 su Windows. Assensi della persona **simulati**. Con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` eseguire `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check value-"`. Le pagine loopback usano localhost e 127.0.0.1. Ogni giro verifica una sola azione invocata e osservata, zero richieste aggiuntive, chiusura del contesto, identità dei processi, assenza della sentinella negli esiti, eventi, anteprime, payload di approvazione, trace, log, cronologia e file dello stato. Il quinto caso mette la sentinella nel campo confrontato.

| Caso | Azione | Esito |
|---|---|---|
| Quantità | type 3 | Verifica superata |
| Riscrittura della pagina | type 3, la pagina imposta 4 | Valore diverso |
| Password omonima in iframe isolato | click | Ambiguo |
| Password diretta | click | Campo non verificabile |
| Valore sentinella nel campo ordinario | click | Valore diverso |

**Eseguiti** 20 giri per caso su ogni sistema. Linux 100/100 verdi sulla revisione finale. Windows con cinque serie contemporanee, 83/100 verdi e 17 timeout Vitest di 30 secondi. Tutti i 100 giri hanno comunque prodotto la metrica dopo le asserzioni, con una sola azione, nessuna richiesta aggiuntiva, contesto chiuso e zero residui all’inventario standard. I timeout restano fallimenti. Sono scaduti due giri positivi, sei di riscrittura, due cross-site, due password e cinque con sentinella. La serie Windows è partita prima della correzione per listbox e selettori file. **Eseguita** la ripetizione mirata sulla revisione pubblicata con tre serie contemporanee e identici timeout e asserzioni. Tutti i 17 giri sono passati, massimo 24,35 secondi. Verificata la corrispondenza esatta fra le coppie caso/giro dei 17 timeout e le 17 ripetizioni. Questo porta a 20 giri riusciti per caso contando le ripetizioni, senza dimostrare la stabilità di cinque serie contemporanee.

**Eseguite e simulate** su Windows 741/741 prove dell’area scenari con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` e canarino. Il file E2E ha un’opzione separata. Su Linux 90 verdi e un caso Windows non applicabile nei tre file del canarino, dello store e dei percorsi. Inclusi progetti annidati con spazi, link, nomi brevi Windows 8.3 e unità distinta da C. Il ciclo export → save con `value` è simulato, i percorsi e l’esportazione ordinaria sono verificati anche su host.

**Eseguito** il controllo dell’inventario Windows. Una prima misura con `Win32_Process` ha contato due processi nati il 15 dicembre alle 21:49 come figli del browser appena creato. Il PID del padre era stato riutilizzato. La prova ora scarta la parentela impossibile solo se il presunto figlio è nato prima del padre. Il confronto finale resta su PID e nascita. Nessuna modifica ai limiti o all’arresto di produzione.

**Eseguita e fallita** anche una misura diagnostica più rapida. In una copia di prova sostituire nel solo inventario `powershell.exe` e `Get-CimInstance Win32_Process` con PowerShell 7 e `Get-Process`, proiettando `Id`, `Parent.Id` e `StartTime.ToFileTimeUtc()`. Conservare i 100 ms dopo lo shutdown e ripetere con il filtro `live check value-ok round 1$`. Osservati 11 processi ancora presenti. Riprodotto su `a9a75c76ae` con lo stesso inventario e `live check true round 1$`, ancora 11. Il controllo standard, più lento, non dimostra l’arresto entro 100 ms. La chiusura del contesto di replay e l’uscita del browser di proprietà dell’host sono eventi distinti. Nessuna qualificazione di un tempo massimo di arresto Windows. Il problema è riproducibile anche senza il nuovo passo. La serie preliminare con il vecchio inventario è stata interrotta e sostituita da quella completa con controllo della nascita.

**Eseguiti** 20 giri per sistema dei due nuovi casi di `scenario-browser-link.test.ts` con `ATAG_VERIFY_REQUIRE_BROWSER=1`. Ogni caso gira con e senza iframe cross-site. Il [job GitHub del canarino](https://github.com/Edo771977/Atomic-Agent/actions/runs/50170781081/job/154717923702) richiede 17 test reali. Alle 23:25 il passo che pubblica il conteggio era ancora in attesa della suite principale. Il risultato locale non sostituisce quello del job.

## B. Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Zero nuovi commit da classificare rispetto a `898d119caf`. Nessun import.

## C. Consegna

Nessun lavoro sui PDF oltre allo stato sospeso nei due piani. Nessun ramo di prova pubblicato. I rami `night44/value` e `night44/report` partono direttamente da main. Nessun merge. Suite integrale locale **non eseguita**.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check per le due proposte. Nessun errore nuovo sulle 659 diagnostiche note. **Eseguito** `git merge-tree --write-tree` per ciascun ramo con main e fra i due rami, senza conflitti.

### PR aperte e ordine proposto dopo revisione

1. [#636](https://github.com/Edo771977/Atomic-Agent/pull/636) · sicurezza, `5d54f1d281`. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50170781081) ancora in corso alle 23:25, compresi installazione predefinita, Windows core reliability e campioni W10.2. PR pronta per la revisione. [image-smoke](https://github.com/Edo771977/Atomic-Agent/actions/runs/50170780755/job/154717920505) verde. [Bubblewrap ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50170781000/job/154717922555) verde, senza “Premature close” nel log. LSP read isolation verde.
2. [#637](https://github.com/Edo771977/Atomic-Agent/pull/637) · doc/test, indipendente. **Eseguita** la lettura della [prima CI](https://github.com/Edo771977/Atomic-Agent/actions/runs/50171593533) su `ceb8b3157a` alle 23:22. LSP read isolation, installazione senza canvas, diagnosi Windows, macOS e smoke offline verdi. Installazione predefinita e Windows core reliability ancora in corso. Il nuovo push per aggiornare il rapporto avvia una CI distinta. [Stato della revisione corrente](https://github.com/Edo771977/Atomic-Agent/pull/637/checks).

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) · livello non assegnato, `56ab053911`. **Eseguita** la lettura di GitHub. Test rosso per [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493), gli altri otto job di Test verdi. TUI, Self-host e Bubblewrap verdi. Ramo non toccato.
