# W4.3a: quarta revisione

Status: current
Owner: docs/reviews/

**Snapshot della quarta revisione.** La [sesta revisione](w43a-sixth-review.md) aggiorna il reclaim provvisorio, il budget delle letture Windows e la conservazione dei record dopo uno stop fallito.


La quarta revisione recupera in sicurezza i record Windows incompleti quando l’identità torna leggibile, evita il falso stop-failed per record estranei scartati e riusa il figlio vivo durante il reclaim. TUI e fit-test mostrano gli stop rifiutati; Windows termina l’albero del figlio posseduto con taskkill.

Upstream [#1953](https://github.com/AtomicBot-ai/atomic-agent/pull/1953), sorgente `26b27a38338ed779d32ead31964fe83c9041a76d`, conserva il trailer `cherry-pick -x`. Main con #333 è stata unita prima del lavoro (`9f64efa1f`). Prima della pubblicazione è stata unita anche la main aggiornata `a84c93fad` (`3415d7642`) e ripetuta la selezione completa. Autore/committer del fork con indirizzo noreply; un commit di codice per problema.

## Correzioni e fail-before

### Importante: identità Windows incompleta e test CI instabile — `ad3380c44`

La lettura Windows usa un solo comando CIM per PID, start e percorso completo, con stdin chiuso. Allo stop il limite è 10 s. Un record incompleto della propria installazione può essere recuperato con due snapshot coerenti, percorso canonico del proprio binario, versione presente, start non successivo alla registrazione e file PID/identità ancora invariati. Ci sono al massimo due tentativi con backoff di 250 ms; nessun kill senza verifica. Il test di pulizia possiede esplicitamente il ChildProcess della fixture e non dipende dall’esito di PowerShell; i rami di recupero e rifiuto sono testati con risposte deterministiche. Una prova Windows separata con processo HTTP reale senza handle nel lifecycle fallisce sul codice precedente e passa sul nuovo, verificando processo morto, porta libera e rimozione di entrambi i file.

Fail-before: `daemon-lifecycle-windows-stop.test.ts`: stopDaemon on Windows recovers a provisional Windows record with a stable own image and no spawn handle; `windows-engine-identity.test.ts`: reads PID, start and full image in one stdin-closed CIM snapshot with the requested stop timeout; `windows-engine-identity.test.ts`: refuses a CIM row for a different PID. Le stesse regressioni passano dopo la modifica.

### Medio: record di PID riusato scartato deve completare lo stop — `37b242f0e`

Il controllo distingue un rifiuto da un record effettivamente eliminato perché not-engine/different. Nel secondo caso stop restituisce undefined, come per un PID morto: models stop termina con exit 0 e può proseguire retireIdleCore, pull --run e aggiornamento backend. La prova usa la CLI reale e un processo estraneo vivo su porta configurata libera; il processo non riceve segnali. La frase still holds port viene emessa solo se il port holder letto corrisponde al PID; altrimenti il testo dichiara che non c’è un listener confermato per quel PID.

Fail-before: `models-stop-reused-pid.test.ts`: real models stop forgets a reused PID on a free port and exits zero without signalling the foreign process; `engine-registered-identity-native.test.ts`: native registered PID safety, real OS and subprocesses warns to free or change a foreign app's port without recommending a kill. Le stesse regressioni passano dopo la modifica.

### Medio: reclaim del figlio vivo senza start leggibile — `af9472dc0`

Il reclaim consulta l’handle process-local della propria data dir prima di esigere lo start persistito. Adotta con alias/adapter uguali; con alias diverso ferma il figlio attraverso il percorso owned condiviso. Holder e handle vengono ricontrollati subito prima dell’azione. I due test costruiscono un vero eseguibile SEA, lo avviano col vero startDaemon e forzano il lettore a {}: prima risultavano moved, dopo risultano adopted/stopped. Non viene sovrascritto il primo handle per avviare un secondo server.

Fail-before: `engine-owned-reclaim.test.ts`: reclaims the actual startDaemon child with unreadable start by adopting the matching alias; `engine-owned-reclaim.test.ts`: reclaims the actual startDaemon child through its handle when the alias differs. Le stesse regressioni passano dopo la modifica.

### Minori: testi su immagini precedenti, relocation e figlio che non termina — `8fa19705d`

Un’immagine (deleted)/backend.old riconoscibile nella propria data dir senza record è descritta come immagine precedente non verificata, senza affermare che appartenga a un’altra app e senza segnali. Reclaim e notStopped condividono il finder che verifica le relocation registrate. Un figlio posseduto che sopravvive ai tentativi di terminazione produce un errore di stop, invece di un falso errore di identità. Le quattro regressioni coprono entrambe le immagini e i due percorsi diagnostici.

Fail-before: `daemon-lifecycle-windows-stop.test.ts`: stopDaemon on Windows uses the registered relocation finder for a blocked stop diagnostic; `daemon-lifecycle-windows-stop.test.ts`: stopDaemon on Windows reports an owned child that survived termination as a stop failure, not an identity failure; `port-reclaim.test.ts`: reclaimManagedPort describes an unregistered previous managed image truthfully: deleted; `port-reclaim.test.ts`: reclaimManagedPort describes an unregistered previous managed image truthfully: old. Le stesse regressioni passano dopo la modifica.

### Minore: avvisi DaemonNotStopped ignorati da TUI e fit-test — `c21a69b10`

Le tre chiamate dirette della TUI mostrano il messaggio di stop rifiutato. Un hot-swap rifiutato non avvia il daemon successivo; la rimozione conserva la precedente modalità best-effort dopo l’avviso. Il ripristino embedding del fit-test propaga il messaggio al gestore che lo stampa e conserva la richiesta di recupero. I quattro fail-before coprono disable, swap, remove e restore.

Fail-before: `models-fit-test-run.test.ts`: models fit-test and the embedding daemon propagates DaemonNotStopped from embedding restore for the command warning; `local-models-orchestrator-pairing.test.ts`: LocalModelsOrchestrator embedding pairing displays DaemonNotStopped when embedding disable is refused; `local-models-orchestrator-pairing.test.ts`: LocalModelsOrchestrator embedding pairing displays DaemonNotStopped when embedding swap is refused; `local-models-orchestrator-pairing.test.ts`: LocalModelsOrchestrator embedding pairing displays DaemonNotStopped when embedding remove is refused. Le stesse regressioni passano dopo la modifica.

### Minore: stop dell’albero Windows tramite taskkill — `842168254`

Il percorso owned Windows usa un solo taskkill /PID <pid> /T /F, coerente col percorso normale. Dopo il comando attende anche l’evento exit del ChildProcess: PID e porta possono sparire prima che libuv aggiorni exitCode. Solo dopo rimuove i record; se il figlio resta vivo conserva il tracking e mostra il rifiuto. Sugli altri sistemi usa child.kill(). Il test deterministico controlla comando, numero di invocazioni e assenza di child.kill su Windows; le prove con processi reali verificano pulizia e reclaim.

Fail-before: `daemon-lifecycle-windows-stop.test.ts`: stopDaemon on Windows stops the owned Windows child tree with one taskkill instead of child.kill. Le stesse regressioni passano dopo la modifica.

## Verifica finale

Lint, imports:check, typecheck:tests e docs:check passano; restano 666 diagnostiche preesistenti, senza nuove allowance. Selezione completa richiesta: Linux **2,986 passati, 0 falliti, 6 skip**, 245 file; Windows **2,928 passati, 11 fallimenti con gli stessi nomi su main, 53 skip**, 245 file. Con Node 25.7 (versione CI), un worker e i limiti del gate: **77 passati, 0 falliti, 5 skip**. La selezione contiene il test nativo che falliva sulla CI. I nuovi file e le regressioni dei consumer sono nel gate critico Windows. Nessuna esclusione o riclassificazione per nascondere errori. I report intermedi restano conservati.

## Comportamento prudente e limiti

PowerShell assente o persistentemente bloccato non concede autorità su un PID senza handle: stop può restare not-stopped/exit 1 e il reclaim resta prudente. Un record certamente estraneo eliminato è invece un completamento con exit 0. I test reali usano Node/SEA e HTTP locale, senza modelli o GPU. Le prove di unlink/rinomina di un eseguibile in esecuzione restano Linux. Il fixture SEA usa il supporto integrato disponibile dalla versione 25.5, precedente al pin CI 25.7 ([documentazione Node](https://nodejs.org/download/release/v25.8.0/docs/api/single-executable-applications.html)).

[Risultati e nomi dei test in JSON](w43a-fourth-review.json).
