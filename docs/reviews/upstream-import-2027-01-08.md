# Notte 35 — Collegamento a Chromium e parametri tipizzati

Status: review
Owner: docs/reviews/

Rilevazioni del 16 dicembre 2026, ora di Roma. Il nome del rapporto continua la sequenza richiesta. Nel [ledger della notte 35](upstream-import-2026-12-16-night35-ledger.json) cambia solo lo stato di #1691 replay browser rispetto alla [notte 34](upstream-import-2026-12-16-night34-ledger.json). I metadati storici rimangono quelli ereditati.

**Eseguiti** nel checkout isolato `git fetch origin main`, controllo di ascendenza per #618 `554534d445` e ricerca di “Merge pull request #619” in `git log origin/main`. Base comune `b7838026d9ab9aaf47199d3a757eb47103cdfb6c`. Nessun merge, ramo di prova o import. Restano invariati le esclusioni #475, il congelamento dei consumer del consenso persona, le opzioni predefinite, i percorsi progetto e i preferiti cloud.

## A. Collegamento a Playwright

La [#620](https://github.com/Edo771977/Atomic-Agent/pull/620) fissa playwright-core a 1.59.1. **Eseguito** `npm ci` prima e dopo in due directory Windows. In entrambi i casi 546 pacchetti installati e 547 controllati, un avviso di gravità bassa e quattro moderati. Nel lock cambia solo il range radice, da `^1.59.1` a `1.59.1`. Versione risolta, integrità e dipendenze invariate. Verificata anche l’identità del lock dopo l’installazione.

**Simulate** su main le letture di scenario-frames, 35 verdi e due rosse per il messaggio indistinto quando manca toImpl o l’accesso fallisce. Sul ramo 37/37. Una lettura incompleta per collegamento mancante ora identifica il problema e chiede all’umano, senza ripetere l’errore interno.

**Eseguito** il canarino finale 20/20 su Windows e 20/20 su Linux con `ATAG_VERIFY_REQUIRE_BROWSER=1`. Usa il rilevamento di verify. Senza la variabile il test è escluso esplicitamente, con 0 può saltare se il browser manca, con 1 è obbligatorio. Verifica ID, proprietà di navigazione e casella selezionata prima sulla sola pagina e poi con un iframe tra localhost e 127.0.0.1. Chiude browser e server in finally. La prova dell’isolamento del renderer è separata. **Simulata** l’assenza del browser su Linux con percorsi inesistenti. Con 0 un salto esplicito, con 1 un errore. **Eseguita** anche la selezione locale del job, 14 prove browser verdi.

**Eseguito in CI GitHub** sulla #620, [job test (default install)](https://github.com/Edo771977/Atomic-Agent/actions/runs/49802439423/job/153437851045) concluso con successo. Il passo 15 [Run tests](https://github.com/Edo771977/Atomic-Agent/actions/runs/49802439423/job/153437851045#step:15:1) registra scenario-browser-link.test.ts in 1345 ms. Il passo 16 [Report real browser test results](https://github.com/Edo771977/Atomic-Agent/actions/runs/49802439423/job/153437851045#step:16:1) elenca come superato il controllo della casella con e senza iframe cross-site e conferma 14/14 prove browser superate, zero saltate.

**Eseguiti** su Windows con il codice di main dopo la correzione del timeout, `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, selezione `live check oopif` in scenario-consumer-e2e. Assensi simulati. Risultati per 20 giri, tempi in millisecondi ai ranghi 10 e 19 inclusa la chiusura.

| Widget esterno | Esito | Target iframe separato | p50 | p95 |
|---|---|---:|---:|---:|
| Pulsante | 20/20 superate | 20 | 13227 | 14131 |
| Casella omonima | 20/20 ambigue | 20 | 13196 | 13841 |

In tutti i giri due richieste iniziali, un click osservato anche dalla pagina, zero richieste durante il controllo, chiusura confermata e zero processi di proprietà residui. **Non eseguita** una scadenza forzata con OOPIF reale.

## B. Parametri v1

La [#621](https://github.com/Edo771977/Atomic-Agent/pull/621) mantiene il comando umano opt-in. Ogni occorrenza tipizzata viene chiesta prima di creare la sessione browser, anche se navigate precede il campo. Il replay verifica i valori anche quando li fornisce un adattatore diverso dalla TUI. Dopo tre tentativi sul campo chiede una revisione umana. Esc annulla. Un parametro senza tipo rimane testo richiesto al passo. Nessuna interpolazione. L’unico riferimento previsto è param in un passo type.

Gli interi sono sicuri, con estremi inclusivi. Per decimal serve separator punto o virgola, con al massimo sei cifre frazionarie. Spazi e zeri iniziali rimangono nei valori ammessi. Le lunghezze seguono il limite esistente in unità UTF-16. Text ed enum accettano lettere accentate. Code richiede un alfabeto ASCII chiuso e rifiuta le lettere accentate senza convertirle. La TUI mostra una lista scorrevole per enum. Le opzioni sono pubbliche nella definizione, nella verifica di fiducia e nell’export, perciò un enum segreto è vietato. Le versioni precedenti rifiutano una definizione con type nei parametri perché il loro schema chiuso ammette solo name e secret.

**Simulate** prima del codice su main 43 rosse e 136 verdi nei test scenario-contract, scenario-export, scenario-replay-consumer e scenario-private-input. Sul ramo 179/179 verdi prima delle prove aggiuntive. Con i cinque file di test finali, incluso scenario-consumer, ripetuto il confronto. Su main 46 rosse e 169 verdi, sul ramo 215/215 verdi. Coperti i cinque tipi, i confini, le combinazioni errate, i campi sconosciuti, gli usi fuori da type, l’elenco, la correzione al terzo tentativo, Esc, il nuovo consenso dopo save e la conservazione dei valori per singola occorrenza. I test della TUI e del replay controllano che i sentinel segreto e non valido restino fuori da cronologia, eventi, proiezioni di approvazione, payload del sidecar e risultati. Restano attive le approvazioni vive, incluso browser_secret. Un valore ordinario valido può comparire nella pagina e nelle anteprime come in precedenza.

**Simulate** otto mutazioni singole in una copia Linux, tutte rilevate. Limite minimo esclusivo, sette decimali, enum segreto ammesso, appartenenza enum ignorata, alfabeto ignorato, quarto tentativo ammesso, validazione aggirata e raccolta preventiva rimossa. Rispettivamente 1, 1, 1, 2, 4, 1, 2 e 4 test rossi.

**Simulati** i confronti SHA-256 prima e dopo sui JSON canonici privi di tipo. Ogni riga riporta il digest identico rilevato nelle due versioni.

| Fixture | SHA-256 su main e #621 |
|---|---|
| local_flow con password | `c8c66964e799c4d9559073d05c116f7995e3a62f6601347ae6128bceac220d54` |
| local_flow vuota | `b7b63d9b46f9605c164caf85ef39e9eddf8bd2d7452cc775f1e01c1bc1545299` |
| ordinary di scenario-export | `a76649bf9100ac1880a7231b1f8fdde4d212d4c1f20379392a553cf7906bf1f1` |

**Eseguita** su Linux la prima prova della nuova fixture su main. Save ha rifiutato la definizione tipizzata prima dell’apertura del browser. **Eseguiti** sulla #621 con Chromium e loopback, assensi e risposte della persona simulati, `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, selezione `live typed parameters`.

| Sistema | Intero rifiutato | Enum rifiutato | Due campi esatti | Export → save |
|---|---:|---:|---:|---:|
| Windows | 20/20 | 20/20 | 20/20 | 20/20 |
| Linux Debian in Docker | 20/20 | 20/20 | 20/20 | 20/20 |

Per ogni rifiuto tre tentativi e zero sessioni browser o richieste HTTP. Per ogni successo una richiesta, intero segreto con zeri iniziali e unità kg letti dai due campi reali. Digest uguale tra salvataggio, export e nuovo save nello stesso giro. La porta dinamica cambia il digest fra giri. Fiducia azzerata e nessun sentinel nei risultati, nelle tracce, negli eventi, nei log raccolti, nell’archivio o nel file esportato. **Eseguiti** anche 20/20 giri tipizzati sull’albero congiunto Linux. **Eseguito** il controllo processi nel contenitore Linux dopo le serie. Il primo contenitore con sleep come PID 1 aveva 378 processi chromium e 212 chrome_crashpad già terminati in stato Z, nessuno attivo. Ripetuti in un contenitore con `docker --init` sullo stesso albero congiunto 20/20 canarini e 20/20 replay tipizzati. Nessuna voce Chromium o Crashpad residua dopo ciascuna serie. Rimossi entrambi i contenitori di prova. **Non eseguite** prove manuali della TUI o prove native su macOS.

## C. Upstream

**Eseguiti** `npm run --silent upstream:status -- --upstream-ref upstream/main`, `git fetch upstream main` e di nuovo lo stesso status con riferimento esplicito per isolare il fetch. SHA-256 identico per i due output completi, `578cdece974fac8d1636163ab3d544245ac62a1fedb3d833bc1968e46ac6e835`. Punta invariata `898d119cafc5a4fb3c793fa15f67524debc98ea8`. Su 1034 patch storiche, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare con il [filtro del fork](../user/fork-scope.md). Nessuna sotto-ondata da proporre.

## D. Controlli e consegna

**Eseguita** su Windows la selezione dell’area scenari con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1`, 437 verdi, inclusi test simulati, Chromium, progetto annidato, spazi, collegamenti, nomi 8.3 e unità diversa da C. Il primo tentativo nella sandbox Windows ha prodotto 36 errori. **Eseguita** la riproduzione su main nella stessa sandbox con Vitest su scenario-replay.test.ts, scenario-replay-approval.test.ts e scenario-store.test.ts. Stessi 36 nomi in errore (24, 10 e 2), con uscita di Chrome prima della disponibilità CDP e limitazioni sui link e su subst. Tutti verdi sull’host.

**Eseguita** la selezione congiunta Linux sul tree di A e B da /work, 326 verdi, inclusi canarino, 20 cicli di export con symlink e test simulati. Da /tmp, 325 verdi e una rossa. **Riprodotta su main** da /tmp/main35 con `node node_modules/vitest/vitest.mjs run src/runtime/scenario-store-admission.test.ts`, riga 24, controllo di lettura esterna nullo invece del rifiuto atteso, 3 verdi e 1 rossa. **Non eseguita** la suite integrale locale. Nessuna modifica alle prove instabili, alle soglie o ai timeout.

**Eseguita** la ricerca di “Premature close” nei log dei tre job Bubblewrap per ciascuna PR. Zero sulla [#620](https://github.com/Edo771977/Atomic-Agent/actions/runs/49802439195). Sulla #621 sono verdi [root](https://github.com/Edo771977/Atomic-Agent/actions/runs/49804283168/job/153444170354) e [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49804283168/job/153444170257). Un “Premature close” nel [job normale](https://github.com/Edo771977/Atomic-Agent/actions/runs/49804283168/job/153444170323), `sandbox-git-integration.test.ts:32:60`, caso “Git and Fusion keep working inside Bubblewrap with late nested and separate metadata”. La diagnostica del job registra index-pack uscito con codice 0 a 6595,25 ms, poi ERR_STREAM_PREMATURE_CLOSE su stdout di pack-objects a 6597,35 ms. Pack-objects termina con SIGKILL. L’ordine osservato non stabilisce la causa.

**Eseguito** il [rilancio del solo job fallito](https://github.com/Edo771977/Atomic-Agent/actions/runs/49804283168/job/153446192909) sullo stesso commit. Sei prove verdi nel file in 30883 ms, nessun “Premature close”. **Non eseguita** la riproduzione sul merge di main. Il workflow Bubblewrap si attiva sulle PR per i percorsi indicati nella [configurazione](../../.github/workflows/sandbox-bubblewrap.yml). Per la riproduzione usare il job normale ubuntu-latest con le fixture del workflow e `ATOMIC_AGENT_REQUIRE_BWRAP=1`. Il test e il workflow sono identici a main.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check per tutti e tre i rami. Nessun errore nuovo sulle 659 diagnostiche censite. Il primo typecheck del canarino segnalava la configurazione incompleta della fixture, corretta prima del push. **Eseguiti** il controllo UTF-8, la verifica del delta del ledger e `git merge-tree --write-tree` fra ogni coppia e per ciascun ramo con main. Nessun conflitto. Le tre PR sono indipendenti.

**Eseguita** la lettura delle PR aperte alle 14:26:49 del 16 dicembre, ora di Roma, dopo il push dei tre rami. W10.2 usa la mediana di tre misure ed è ancora in corso. Il push di questa fotografia riavvia i controlli sulla #622, aperta inizialmente in bozza per attendere il canarino.

| Ordine | PR e livello | Head osservato | CI GitHub |
|---|---|---|---|
| 1 | [#620](https://github.com/Edo771977/Atomic-Agent/pull/620) [sicurezza] | `e8b840790a` | 18 SUCCESS, 6 IN_PROGRESS |
| 2 | [#621](https://github.com/Edo771977/Atomic-Agent/pull/621) [sicurezza] | `cabcd59d76` | 12 SUCCESS, 11 IN_PROGRESS |
| 3 | [#622](https://github.com/Edo771977/Atomic-Agent/pull/622) [doc/test] | `b3619aeed7` | 5 SUCCESS, 11 IN_PROGRESS |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab053911` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
