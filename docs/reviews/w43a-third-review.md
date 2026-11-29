# W4.3a: terza revisione

Status: current
Owner: docs/reviews/

**Snapshot della terza revisione.** La [quarta revisione](w43a-fourth-review.md) aggiorna i contratti Windows, gli esiti CLI/TUI e il reclaim tramite handle, con nuovi fail-before e risultati finali.


La registrazione temporaneamente priva di start non rende più orfano un figlio posseduto dal processo corrente: l’identità viene ritentata, lo stop usa l’handle disponibile e il record resta finché quel figlio vive. Un PID letto dal disco continua a richiedere uno start verificato per ricevere segnali.

Upstream [#1953](https://github.com/AtomicBot-ai/atomic-agent/pull/1953) resta importata con `cherry-pick -x` da `26b27a38338ed779d32ead31964fe83c9041a76d`. Main aggiornata, comprendente #338 e #340, è stata unita prima delle correzioni (`cd93f5398`); la main finale `de4b40a0d`, con #332, è stata unita in `85def427a` e i controlli completi sono stati ripetuti. Tutti i commit del fork usano l’indirizzo noreply. Nessuna PR viene unita.

## Correzioni e prove prima del codice

### Importante: start illeggibile durante la registrazione — `c26e82e3d`

Il processo che ha avviato il server conserva il vero ChildProcess fino all’uscita. Dopo waitForOwnDaemon rileggiamo l’identità; continuano retry con backoff da 100 ms a 30 s, al massimo nove tentativi in background. I timer sono unref. La lettura in corso viene condivisa con il retry per non sovrapporre probe. Il figlio ancora vivo si ferma con child.kill(), senza affidarsi al record incompleto; il suo record PID/identità non scade dopo dieci minuti. All’uscita l’handle e i timer vengono rimossi. Dopo il riavvio del client non viene inventata un’autorità da PID o nome.

Fail-before: `engine-owned-child.test.ts` — a managed child with an unreadable start identity retries registration when the start reader recovers after readiness, then stops the server; `engine-owned-child.test.ts` — a managed child with an unreadable start identity stops through its live ChildProcess handle even if every start read fails; `engine-owned-child.test.ts` — a managed child with an unreadable start identity retains an eleven-minute incomplete record while its own child is alive. Le stesse regressioni passano dopo la correzione.

### Medio: stop dichiarato riuscito senza aver fermato il server — `3e2d420ac`

Lo stop rifiutato restituisce lo stato esplicito not-stopped con PID, porta e avviso. models stop, --chat-only e stop-embedding restituiscono exit 1 e non stampano stopped; il comando completo raccoglie gli errori delle due parti dopo aver tentato entrambe. Exit 0 significa che non c’è stato un rifiuto dello stop. La desktop app che invoca la CLI riceve lo stesso output e codice. Il README CLI documenta il contratto; gli avvisi seguono anche il criterio prudente del punto minore sui processi estranei.

Fail-before: `models-handlers.test.ts` — runLocalModelsStop --chat-only exits 1 and displays not-stopped details instead of claiming success; `engine-registered-identity-native.test.ts` — native registered PID safety, real OS and subprocesses reports not-stopped with PID, port and manual command for an unknown legacy stop. Le stesse regressioni passano dopo la correzione.

### Medio: adozione di un server sano senza file PID — `79c2927ee`

Un PID file assente non impedisce l’adozione senza segnali. Sono necessari eseguibile reale nel proprio backend, file di versione, listener OS sulla porta, health, alias atteso, adapter compatibile e start leggibile. Un PID file presente ma differente o illeggibile continua a rifiutare il recupero. Dopo il controllo finale di holder/start vengono scritti identità e PID; lo stop successivo termina il server.

Fail-before: `engine-registered-identity-native.test.ts` — native registered PID safety, real OS and subprocesses adopts a healthy engine in its own backend without a PID file, then records and stops it. Le stesse regressioni passano dopo la correzione.

### Minore: start illeggibile con immagine cancellata o spostata — `6f498e130`

Con start illeggibile, il suffisso (deleted) o lo spostamento del proprio percorso in backend.old danno unknown, non different. Nessun segnale e nessuna rimozione immediata del record. Un altro percorso o uno start certamente cambiato continuano a essere rifiutati; il tetto preesistente vale quando non c’è un handle proprio vivo.

Fail-before: `engine-registered-identity.test.ts` — registered engine identity, beyond its process name retains unknown start identity for a relocated image: /owned/backend/llama-server (deleted); `engine-registered-identity.test.ts` — registered engine identity, beyond its process name retains unknown start identity for a relocated image: /owned/backend.old/llama-server. Le stesse regressioni passano dopo la correzione.

### Minore: reclaim dopo sostituzione o rinomina del backend — `55052d949`

Il port holder considera (deleted) e backend.old solo come candidati. Il reclaim promuove la data dir soltanto dopo il confronto asincrono con lo start registrato; una versione spostata insieme a backend.old è ammessa sotto la stessa verifica. Questa dipendenza viene passata esplicitamente, senza cicli fra il lettore OS e il giudizio dell’identità. Le due regressioni native Linux rinominano/cancellano davvero l’eseguibile e verificano adozione e stop.

Fail-before: `port-holder.test.ts` — findPortHolder recognizes a previous backend image only with verified start identity: backend/llama-server (deleted); `port-holder.test.ts` — findPortHolder recognizes a previous backend image only with verified start identity: backend.old/llama-server; `engine-registered-identity-native.test.ts` — native registered PID safety, real OS and subprocesses reclaims its registered server after a backend replace; `engine-registered-identity-native.test.ts` — native registered PID safety, real OS and subprocesses reclaims its registered server after a backend rename. Le stesse regressioni passano dopo la correzione.

### Minore: comando kill suggerito per un processo estraneo — `42b1b2d80`

Per un’app estranea o di provenienza ignota, l’avviso mostra PID e porta e propone di liberarla dall’app proprietaria o cambiare porta. Non suggerisce kill -TERM né taskkill. Il comando manuale resta riservato a un candidato identificabile nella propria data dir o al proprio handle vivo; non autorizza mai segnali automatici. La stessa politica vale per reclaim e stop esplicito.

Fail-before: `engine-registered-identity-native.test.ts` — native registered PID safety, real OS and subprocesses warns to free or change a foreign app's port without recommending a kill; `port-reclaim.test.ts` — reclaimManagedPort never stops a server that is not atomic-agent's; moves past the embedding port. Le stesse regressioni passano dopo la correzione.

## Verifica finale

Lint, imports:check, typecheck:tests e docs:check passano; 666 diagnostiche dei tipi preesistenti, nessuna nuova allowance. Comando completo richiesto, senza esclusioni: `npx vitest run src/local-llm src/cli scripts/run-windows-core-tests.test.ts`. Linux: **2,944 passati, 0 falliti, 6 skip**, 240 file. Windows completo: **2,880 passati, 17 fallimenti, 53 skip**, 240 file. 17 fallimenti coincidono con main pulita. I timeout di avvio Composio, skill CLI e Core dell’esecuzione precedente passano tutti nella selezione finale; i report completi precedenti restano conservati con i loro fallimenti. Il nuovo engine-owned-child.test.ts è nel gate critico Windows. Nessun test escluso o riclassificato.

## Limiti

I test nativi usano processi reali Node copiati col nome llama-server, listener HTTP reali e letture OS asincrone. Non avviano modelli/GPU. Windows verifica realmente gli handle, i retry, la junction, l’adozione e gli avvisi. Unlink/rinomina di un eseguibile in esecuzione sono prove Linux e restano esplicitamente saltate su Windows. L’handle è un’autorità locale alla vita del processo che ha fatto spawn; non viene ricostruito da nome, PID file o immagine. Dopo la perdita dell’handle un’identità sconosciuta non autorizza kill.

[Conteggi e nomi dei test in JSON](w43a-third-review.json).
