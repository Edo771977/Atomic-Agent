# W2.3: correzioni di revisione

Status: current
Owner: docs/reviews/


Un evento già ricevuto dal vecchio leader durante il debounce viene ora affidato al claim atomico prima del controllo della leadership. Lo stesso evento consegnato a entrambe le istanze crea un solo task.

Import upstream #1928 con due `cherry-pick -x`, uno per fonte: `ab33407346fca8a40597a00d22af2f044c4d1d11`, `3b5f8ccfeb7a0f633a920b6ab97b53c36288ee34`. Restano owner/Telegram, cancellazione dei sidecar del vecchio leader, taint e coda/lock dei turni W2.1.

## Correzioni e prove prima del codice

Main `0fc735848` è stata unita nel commit `0ad7af9f5` prima della pubblicazione. I commit di correzione seguenti sono distinti per problema; autore del fork con indirizzo noreply.

### 1: evento durante il debounce al passaggio di leadership — `f4d7c60ba`

Il manager consegna il task al claim prima di confirmLeader, poi usa la conferma per chiudere i watcher del vecchio leader. La prova riproduce A in debounce, B che acquisisce leadership e scansiona il file come esistente, infine il flush di A: un task. Rimangono le prove di consegna doppia e crash transazionale.

Fail-before: `file-trigger-handover.test.ts`: file triggers across a leadership hand-over (ATO-2508) keeps the old leader's debounced event when the new leader scans it as pre-existing. Le stesse regressioni passano dopo la correzione.

### 2 + 3: TTL, pruning e cancellazione delle ricevute hash — `52ce1a235`

TTL documentato di 24 ore; pruning all’apertura, nelle transazioni evento e nei tick dello scheduler. Unlink elimina firme in memoria e ricevute del file; cancellazione/purge/cancel del task elimina la ricevuta collegata. La tabella conserva hash SHA-256, timestamp e identificativo task, senza percorsi in chiaro. La migrazione rimuove le vecchie ricevute non associabili. Claim, task e collegamento restano in un’unica transazione immediata.

Fail-before: `file-trigger-watcher.test.ts`: FileTriggerWatcher delivers a restored file with identical mtime and size after its unlink; `task-file-trigger-claims.test.ts`: atomic durable file-trigger tasks expires and prunes receipts after 24 hours; `task-file-trigger-claims.test.ts`: atomic durable file-trigger tasks removes the receipt when its task is purged or cancelled. Le stesse regressioni passano dopo la correzione.

### 4: limite di riconsegna e contenimento degli errori di storage — `cf2b4947a`

Il README esplicita la scelta consentita dalla revisione: dopo un errore di inserimento il watcher registra l’errore ma non riconsegna automaticamente l’evento; occorre modificare o rimuovere e riaggiungere il file dopo il ripristino dello storage. Anche gli errori di invalidazione delle ricevute passano per la coda con logging e non sfuggono dal callback del watcher. La regressione test-first copre questa propagazione.

Fail-before: `file-trigger-watcher.test.ts`: FileTriggerWatcher logs an invalidation storage failure without throwing out of the watcher callback. Le stesse regressioni passano dopo la correzione.

## Verifica finale

`npm run lint`, `npm run imports:check`, `npm run typecheck:tests` e `npm run docs:check`: passati. Il controllo dei tipi conserva 666 diagnostiche preesistenti, senza nuove allowance.

Comando completo richiesto: `npx vitest run src/scheduler src/runtime src/tasks scripts/run-windows-core-tests.test.ts`. Linux: **1,854 passati, 0 falliti, 1 skip**, 170 file. Windows: **1,850 passati, 4 fallimenti preesistenti, 1 skip**, 170 file. Tutti i nomi dei fallimenti Windows coincidono con main pulita nello stesso ambiente. Nessuna esclusione o riclassificazione aggiunta; i nuovi file di test sono nel gate critico Windows.

## Limiti documentati

Il TTL deduplica consegne entro la finestra documentata. I file già presenti alla scansione iniziale e gli eventi avvenuti mentre tutti i watcher erano offline non vengono riprodotti. Una transazione fallita non consuma il claim, ma da sola non riconsegna il callback. I test reali di crash prima/dopo l’inserimento restano nella selezione completa.

[Risultati e nomi dei test, in JSON](w23-review-followup.json). Le prove iniziali di import restano nel precedente resoconto, esplicitamente marcato come snapshot iniziale.
