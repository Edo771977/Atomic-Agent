# Notte 34 — Iframe isolati, esportazione e bilancio della fase

Status: review
Owner: docs/reviews/

Rilevazioni del 16 dicembre 2026, ora di Roma. Il nome del rapporto prosegue la sequenza richiesta. Nel [ledger](upstream-import-2026-12-16-night34-ledger.json) cambia solo lo stato di #1691 replay browser rispetto alla [notte 33](upstream-import-2026-12-16-night33-ledger.json).

**Eseguiti** in entrambi i checkout `git fetch origin main` e tre controlli `git merge-base --is-ancestor`, tutti con esito 0 per #615 `2982ec7bcf`, #616 `94c025d1df` e #617 `76422e9a60`. Base comune `2982ec7bcfc304a5ec4ca4163abf6fb7576c8752`. Nessun merge, import o ramo di prova. Restano invariati le esclusioni #475, il congelamento del consenso persona, le opzioni predefinite e i rami preesistenti.

## A. Unicità nei frame isolati

La [#618](https://github.com/Edo771977/Atomic-Agent/pull/618) usa il ponte interno di Playwright in-process per ottenere l’ID Chromium di ogni frame. Se il ponte manca, la verifica chiede l’intervento umano. Il confronto copre gli ID, la radice e il documento, fino a 32 frame in tutto. Prima della lettura ARIA e durante il controllo vengono verificati gli alberi della pagina e dei sottoalberi isolati. Ogni sessione dedicata deve essere radicata nell’ID atteso. I figli locali di un OOPIF usano la sessione del loro sottoalbero. Solo il documento principale fornisce lo stato. Un omonimo blocca il passo come ambiguo.

**Comandi CDP del controllo.** Le uniche chiamate dirette a `send` sono `Page.getFrameTree` per frame, loader e URL e `Accessibility.getFullAXTree` con frameId per l’unicità e lo stato. Per gestire le sessioni Playwright usa `Target.attachToBrowserTarget` quando deve creare la sessione radice, `Target.attachToTarget` e `Target.detachFromTarget`. Solo la fixture usa `Target.getTargets` per misurare l’isolamento. L’elenco riguarda la lettura CDP del passo e il ciclo delle sue sessioni. La vista ARIA autorizzata, il mascheramento di Playwright e le guardie ordinarie del browser preesistono. Nessuno script, input, consenso o spostamento aggiunto per interrogare i frame.

Le aperture e le letture restano in `boundedRead` con la scadenza del passo. Il distacco è richiesto in finally e all’annullamento, anche per un’apertura che termina in ritardo. Frame ancora in caricamento, sessione rifiutata, loader vuoto, identità incoerente o albero illeggibile impediscono di provare l’unicità. Se una lettura OOPIF scade dopo un primo stato contrario, l’esito torna alla persona.

**Simulate** prima del codice su main Windows 16 rosse e 54 verdi in scenario-frames e scenario-export. Una successiva prova rossa ha mostrato il riuso dello stato contrario alla scadenza. Con le fixture finali e scenario-replay-consumer aggiunto, su main Linux 27 rosse e 100 verdi. Sul ramo 127/127 verdi su entrambi i sistemi. Il rifiuto a 33 frame era già presente su main. Verificati anche 32 ammessi tra due sessioni, conteggi uguali con ID diversi, sostituzione durante la lettura, figlio annidato, abort, timeout e stato contrario.

**Eseguite** con Chromium e assensi simulati, `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, selezione `live check oopif`. Pagina su localhost e widget su 127.0.0.1, due server loopback su porte dinamiche. Su main Windows il primo giro senza duplicato ha dato “non verificabile” con OOPIF confermato. Nella tabella il target separato corrisponde a un target di tipo iframe con l’URL esatto del widget. È la prova CDP dell’isolamento, senza attribuzione del PID del singolo renderer. Tempi completi in ms inclusi inventario dei processi e chiusura, ranghi 10 e 19.

| Sistema | Widget | Esito | Target separato | p50 | p95 |
|---|---|---|---:|---:|---:|
| Linux Debian in Docker | Pulsante | 20/20 superate | 20 | 1448 | 2897 |
| Linux Debian in Docker | Casella omonima | 20/20 ambigue | 20 | 1370 | 1724 |
| Windows | Pulsante | 20/20 superate | 20 | 14693 | 15209 |
| Windows | Casella omonima | 20/20 ambigue | 20 | 13636 | 14713 |

In ogni giro due richieste iniziali, un click verificato anche dal titolo e dall’evento della pagina, zero richieste HTTP durante la verifica, contesto e browser chiusi, zero processi di proprietà residui. La serie Windows è partita prima della correzione del timeout al secondo tentativo e della riduzione del log di prova. Entrambi i casi reali terminano al primo tentativo. La serie Linux è stata ripetuta dopo queste modifiche. **Non eseguita** una scadenza forzata con OOPIF reale.

## B. Esportazione

Nella stessa PR, spazi esterni ammessi senza alterare il nome tra virgolette. Solo Windows rifiuta componenti in forma breve con tilde e cifre entro otto caratteri di base e tre di estensione. `flow~1.json` ha estensione di quattro caratteri. L’avviso per i letterali ora è in inglese come guida, esiti ed errori di save, trust ed export. Il gate di scrittura resta invariato. Il livello può consentire la creazione senza domanda dopo l’anteprima. Una sostituzione del padre tra verifica e creazione esclusiva può lasciare al massimo un file vuoto fuori progetto in quella finestra. Il controllo prima dei byte segnala l’errore. Nessuna cancellazione automatica.

**Simulati** percorsi su E: con spazi, cartella interna collegata, uscite e percorsi assoluti su D:, alias di directory `PROGRA~1.JSO`, limiti di base ed estensione, avviso e assenza del sentinel dai risultati e dalle proiezioni. **Eseguiti** con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` 20 cicli su Windows con junction e 20 su Linux con symlink. Progetto annidato, Unicode, spazi, `flow~1.json`, `report~final.json`, byte identici, collisione, link esterno rifiutato, reimportazione con digest invariato e nuova fiducia necessaria. **Non eseguite** gara reale fra processi e prove su macOS.

## C. Fine della fase

Il [bilancio](../plans/phase-balance-2026-12-16.md) ricostruisce i tre candidati e le prove macOS mancanti. Lo scambio v1 è completo grazie a save già presente. L’anteprima prima del salvataggio all’importazione resta un miglioramento facoltativo stimato in una notte. Propongo nell’ordine parametri tipizzati, lingua audio e verifiche su testo o valori. PDF e visione locale restano più costosi. Decide il proprietario. Nessuna implementazione avviata.

## D. Upstream e consegna

**Eseguito** `npm run upstream:status` prima e dopo `git fetch upstream main`. Punta invariata `898d119cafc5a4fb3c793fa15f67524debc98ea8`, SHA-256 dei due output completi `9c9393a2886c3841e1b0f73b7c1202b0b03b455e44c9036a0a5b9e69b2db4dda`. Su 1034 patch storiche, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare con il [filtro del fork](../user/fork-scope.md), nessuna sotto-ondata.

**Eseguita** la selezione Windows runtime, TUI, contratto e approvazioni con 287 prove attive verdi, comprese fixture simulate. Le prove native opt-in sono conteggiate a parte. **Non eseguita** la suite integrale locale. **Eseguiti** per i due rami lint, imports:check, typecheck:tests e docs:check, zero nuove diagnostiche sulle 659 censite. Verificati UTF-8, delta strutturale del ledger e compatibilità tramite `git merge-tree --write-tree` di ciascun ramo con main e fra loro.

**Eseguita** la ricerca di “Premature close” nei log Bubblewrap della #618. Zero occorrenze. Sei test verdi di sandbox-git-integration in ciascun job, [normale](https://github.com/Edo771977/Atomic-Agent/actions/runs/49791533077/job/153400113598) 42253 ms, [root](https://github.com/Edo771977/Atomic-Agent/actions/runs/49791533077/job/153400113807) 26823 ms e [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49791533077/job/153400113646) 32295 ms. Nessuna modifica ai test instabili o alle soglie.

**Eseguita** la lettura delle PR aperte alle 13:05:31 del 16 dicembre, ora di Roma, dopo il push e l’apertura delle due PR. Le misure W10.2 sono ancora in corso, la valutazione usa la mediana di tre campioni. Il push di questa fotografia riavvia i controlli sulla #619. Le due PR della notte sono indipendenti.

| Ordine | PR e livello | Head | CI GitHub |
|---|---|---|---|
| 1 | [#618](https://github.com/Edo771977/Atomic-Agent/pull/618) [sicurezza] | `d90952c59b` | 10 SUCCESS, 11 IN_PROGRESS |
| 2 | [#619](https://github.com/Edo771977/Atomic-Agent/pull/619) [doc/test] | `d8a64c154` | 14 IN_PROGRESS, 2 QUEUED |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab05391` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
