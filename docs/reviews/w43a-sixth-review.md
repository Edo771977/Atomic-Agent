# W4.3a: sesta revisione

Status: current
Owner: docs/reviews/

**Snapshot della sesta revisione.** La [settima revisione](w43a-seventh-review.md) aggiorna il default dello stop senza timeoutMs, i budget non positivi, il limite del reclaim e la documentazione del lettore per i test.

La sesta revisione recupera il record provvisorio anche nel reclaim da un processo nuovo, limita le letture Windows al budget del chiamante, prova lo stop nativo senza handle e conserva i record quando taskkill non ferma il processo.

Upstream #1953 resta importata con `cherry-pick -x` da `26b27a38338ed779d32ead31964fe83c9041a76d`. Main con #326/#343 è stata unita prima del lavoro (`4683bbe93`); prima della pubblicazione è stata unita anche `7c8d56e0f` (#346, documentazione/test memoria). Le aree di test richieste non cambiano in questo ultimo aggiornamento. I quattro problemi hanno quattro commit del fork con indirizzo noreply.

## Importante: reclaim del record Windows provvisorio — `ed383d7d1`

Il verifyHolder del reclaim completa un record provvisorio della propria data dir con engineStopIdentity, anche da un processo nuovo. Alias uguale: adopted; alias diverso: stopped, con un solo taskkill /T /F. CIM illeggibile: moved con avviso e nessun segnale. Holder e identità vengono ricontrollati prima dello stop. Il recupero mantiene percorso canonico, versione presente, due snapshot coerenti, limite sulla data di registrazione e confronto dei file invariati.

Fail-before: `Windows reclaim of a provisional record from another process recovers or refuses the provisional holder: m2`. Le stesse regressioni passano dopo la modifica.

## Minore: budget totale delle letture Windows — `fa4c31835`

Chat ed embedding condividono una scadenza assoluta per lettura CIM, conferma, retry/backoff e diagnostica del port holder. Ogni comando riceve solo il tempo rimanente; dopo la scadenza non parte una nuova lettura. Un lettore appeso restituisce unknown entro timeoutMs, default 3 s (4 s per il chiamante TUI embedding). I test con orologio controllato usano 100 ms e coprono anche una diagnostica appesa. Il percorso POSIX conserva il controllo di identità prima di SIGKILL dopo la grazia SIGTERM; ha una regressione dedicata.

Fail-before: `stopDaemon on Windows bounds all stalled Windows identity and diagnostic reads by the caller budget: stopDaemon`; `stopDaemon on Windows bounds all stalled Windows identity and diagnostic reads by the caller budget: stopEmbeddingDaemon`; `stopDaemon on Windows preserves the POSIX identity recheck before escalation after the SIGTERM grace`. Le stesse regressioni passano dopo la modifica.

## Minore: prove native senza handle — `a3dcc6081`

I due stop accettano un lettore opzionale come dipendenza esplicita. Il test Windows crea un server reale esterno al lifecycle, verifica che ownedEngineChild sia assente e inietta uno snapshot stabile oppure una lettura vuota. Successo: processo/porta chiusi e entrambi i record rimossi. Rifiuto: avviso, server vivo e record conservati. I test preesistenti che interrogano davvero Windows usano un budget esplicito di 10 s; i nuovi rami deterministici non dipendono da PowerShell.

Fail-before: `native registered PID safety, real OS and subprocesses stops or refuses a real provisional child without a lifecycle handle using an injected identity reader: readable=true`; `native registered PID safety, real OS and subprocesses stops or refuses a real provisional child without a lifecycle handle using an injected identity reader: readable=false`. Le stesse regressioni passano dopo la modifica.

## Minore: taskkill fallito con processo ancora vivo — `56cbb66b4`

Lo stop Windows conserva PID e identità e restituisce DaemonNotStopped quando la verifica di rilascio vede il processo ancora vivo, anche se taskkill ha fallito. Il testo indica che il processo verificato non è uscito, senza inventare un problema di identità. Se taskkill dà errore ma il processo è già morto, la pulizia resta riuscita. Chat ed embedding sono entrambi coperti.

Fail-before: `stopDaemon on Windows retains both records and reports not-stopped when taskkill fails and the process lives: stopDaemon`; `stopDaemon on Windows retains both records and reports not-stopped when taskkill fails and the process lives: stopEmbeddingDaemon`; `stopDaemon on Windows gives up after the bound, notes it in the server log and retains the live process record`. Le stesse regressioni passano dopo la modifica.

## Verifica finale e limiti

Lint e imports:check passano. Il controllo typecheck:tests fallisce per due segnalazioni TS2345 preesistenti in step-executor.test.ts:6493, riprodotte con lo stesso messaggio su main pulita; nessuna allowance e nessuna modifica nell’area step. docs:check passa sui documenti finali.

Windows, selezione completa richiesta: **2942 passati, 11 falliti, 53 skip**, 246 file. Linux, selezione completa richiesta: **2998 passati, 0 falliti, 8 skip**, 246 file. 

Con Node 25.7 (versione CI), un worker e limiti del gate: **76 passati, 0 falliti, 4 skip** negli otto file critici selezionati. La selezione nativa finale ha **40 passati, 0 falliti, 4 skip**.

I fallimenti Windows noti vengono confrontati per nome col report main-windows-baseline.json. Il nuovo file port-reclaim-provisional.test.ts è critico nel gate Windows; nessuna esclusione o quarantena aggiunta. Le prove native finali e i report intermedi restano nel fascicolo locale w43a-sixth-review.

PowerShell assente o bloccato non autorizza segnali: il rifiuto di stop rispetta il budget delle letture e conserva la prudenza. Il limite riguarda le letture di identità e diagnostica Windows; terminazione/rilascio, prompt cache e operazioni Core hanno i propri limiti. Nessun processo estraneo viene segnalato.

[Risultati e nomi dei test in JSON](w43a-sixth-review.json).

## Verifica remota del gate completo

Sulla testa `34af1a1e1`, tutti gli altri job Test e TUI passano, compresi entrambi i controlli dei tipi. Il gate Windows [141466362084](https://github.com/Edo771977/Atomic-Agent/actions/runs/46301215425/job/141466362084) viene interrotto esattamente dopo 20 minuti, con 194 file passati e nessun test fallito nel log disponibile. I test nativi senza handle, del budget, del reclaim provvisorio e della CLI risultano passati. Un commit CI separato porta a 30 minuti il solo limite dell’intero job: limiti per-test/hook a 60 secondi, scope e deadline dello stop restano invariati.

La differenza locale del registro tipi è solamente la sostituzione testuale `CompletionResult` con `...` in due occorrenze dello stesso diagnostico, riprodotta su main. I controlli remoti Windows/Linux passano; il registro non è stato modificato.
