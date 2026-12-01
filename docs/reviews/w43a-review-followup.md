# W4.3a: correzioni di revisione

Status: current
Owner: docs/reviews/

**Snapshot della seconda revisione.** Le correzioni successive, i commit e le verifiche correnti sono nella [terza revisione](w43a-third-review.md). I contratti seguenti descrivono lo stato precedente a quella tornata.


Un PID registrato non autorizza segnali senza una start identity verificata. Le correzioni recuperano i figli propri attraverso percorsi canonici e aggiornamenti del backend, e consentono l’adozione senza segnali dei daemon legacy verificati.

Import upstream #1953 con `cherry-pick -x`: `26b27a38338ed779d32ead31964fe83c9041a76d`. Restano il reader asincrono W4.1/#327, stdin chiuso della #323, Core autenticato e il tetto di dieci minuti.

## Correzioni e prove prima del codice

Main `0fc735848` è stata unita nel commit `692218f9a` prima della pubblicazione. I commit di correzione seguenti sono distinti per problema; autore del fork con indirizzo noreply.

### 1 + 6: percorsi canonici e registrazione prima dei probe — `5b8becb1c`

realpath.native risolve symlink/junction/nomi brevi; Windows confronta senza differenze di maiuscole o separatori. Il record iniziale viene scritto prima dei probe e non dipende dall’immagine o dal tempo di avvio di PowerShell. Una start identity leggibile viene conservata anche se manca l’immagine. Se manca anche lo start, il record resta provvisorio e non autorizza kill; il README descrive il recupero prudente.

Fail-before: `engine-child-registration.test.ts`: registration of a child we just spawned records its start identity even when the image cannot be read; `engine-child-registration.test.ts`: registration of a child we just spawned keeps tracking when a bounded PowerShell probe times out, without permitting a kill; `engine-registered-identity-native.test.ts`: native registered PID safety, real OS and subprocesses registers and stops its child through a real data-directory symlink or junction. Le stesse regressioni passano dopo la correzione.

### 2: backend sostituito o rinominato — `16d7a1537`

PID e start verificati identificano la stessa istanza anche con immagine (deleted) o backend.old. L’immagine resta una prova aggiuntiva: un eseguibile non motore o uno start cambiato non ricevono segnali. La fixture Windows distingue lo start verificato dall’identità ignota; con start verificato e immagine illeggibile avviene un solo taskkill. Le due prove reali unlink/rename sono Linux, esplicitamente saltate su Windows.

Fail-before: `engine-registered-identity.test.ts`: registered engine identity, beyond its process name keeps the same start identity after the executable is deleted or moved; `engine-registered-identity-native.test.ts`: native registered PID safety, real OS and subprocesses stops the same registered process after a backend replace; `engine-registered-identity-native.test.ts`: native registered PID safety, real OS and subprocesses stops the same registered process after a backend rename. Le stesse regressioni passano dopo la correzione.

### 3: recupero legacy senza segnali e avviso visibile — `bcc8eaefa`

Adozione solo con PID file proprio, listener OS sulla porta, eseguibile del motore nella propria data dir, health e alias atteso, adapter compatibile e start leggibile. Holder e start vengono riletti prima della registrazione; un’identità già diversa non viene ricatturata come legacy. Le richieste sono senza credenziali. Se non verificabile, il messaggio di avvio mostra PID, porta e comando manuale; nessun segnale al processo estraneo.

Fail-before: `engine-registered-identity-native.test.ts`: native registered PID safety, real OS and subprocesses adopts a healthy legacy server on its recorded port, registers it, then stops it. Le stesse regressioni passano dopo la correzione.

### 4: rimozione dei due record dopo lo stop — `8341b9bde`

La pulizia elimina PID e identity.json solo per l’istanza corrispondente, anche nei percorsi di abbandono del figlio.

Fail-before: `engine-registered-identity-native.test.ts`: native registered PID safety, real OS and subprocesses removes both PID and identity records after a verified stop. Le stesse regressioni passano dopo la correzione.

### 5: errore durante la registrazione — `1b98162af`

Registrazione e scrittura PID sono nel try che abbandona il figlio appena creato. ENOSPC non lascia attivo un processo privo di tracking, per chat ed embedding.

Fail-before: `daemon-lifecycle.test.ts`: managed launch requires an api key (#582) abandons the chat child if identity registration fails with ENOSPC; `daemon-lifecycle.test.ts`: managed launch requires an api key (#582) abandons the embedding child if identity registration fails with ENOSPC. Le stesse regressioni passano dopo la correzione.

## Verifica finale

`npm run lint`, `npm run imports:check`, `npm run typecheck:tests` e `npm run docs:check`: passati. Il controllo dei tipi conserva 666 diagnostiche preesistenti, senza nuove allowance.

Comando completo richiesto: `npx vitest run src/local-llm scripts/run-windows-core-tests.test.ts`. Linux: **1,455 passati, 0 falliti, 3 skip**, 111 file. Windows: **1,436 passati, 2 fallimenti preesistenti, 20 skip**, 111 file. Tutti i nomi dei fallimenti Windows coincidono con main pulita nello stesso ambiente. Nessuna esclusione o riclassificazione aggiunta; i nuovi file di test sono nel gate critico Windows.

## Limiti documentati

Le prove native usano processi Node copiati col nome llama-server e listener reali; non richiedono modelli o GPU. Windows esegue realmente la junction, l’adozione legacy, lo stop e la rimozione dei record. Solo unlink/rename di un eseguibile in esecuzione sono prove Linux. Un nome da solo non concede mai proprietà.

[Risultati e nomi dei test, in JSON](w43a-review-followup.json). Le prove iniziali di import restano nel precedente resoconto, esplicitamente marcato come snapshot iniziale.
