# W27.2 Taskboard passiva

Status: current
Owner: docs/reviews/

## Provenienza e perimetro

[Upstream #1884](https://github.com/AtomicBot-ai/atomic-agent/pull/1884) comprende un solo S, `c3f8bf6238e4610e1fb22cc70da9f79680f57765`, nel merge `6a626a917bc7533044bd4750c9eb12695738e29f`. Il fork lo porta con `cherry-pick -x` in `2c3a4a3a4800d885c9102f561e4428052907e021`, dalla base `98f6cfbae25831269b088932870265531ab61ca4` che contiene #423. L’integrazione iniziale conserva scope admin di drain e wake, migrazioni transazionali, file-trigger e cancellazione privata del fork. La ricognizione di serie è in [#233](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7311583861).

La vista globale richiede l’owner autentico. Una patch richiede owner o un admin nominativo ancora autorizzato, con il task e la sessione visibili. Il tabellone verifica il folder egress e la nascita ordinaria della sessione prima di leggere la riga di metadati. I record senza sessione, senza nascita attestabile o incognito vengono omessi anche per l’owner. La patch verifica la stessa identità dopo il body. La coda non ha un proprietario per token durevole. Il confine nominativo è quello dell’accesso admin al task e alla sessione, mentre la vista globale resta riservata all’owner.

Corsia, note e assignee sono metadati. Le note sono testo piano limitato, si validano anche in lettura e non alimentano il prompt. Le quote si applicano alla selezione e alle righe persistite. La scrittura consulta solo il task autorizzato, applica una patch immediata e conserva il controllo della coda esistente. Trigger SQL eliminano i metadati se il task viene cancellato o cambia sessione. Una nuova nascita nello stesso ID non eredita la nota precedente. Il port non registra tool o nuove rotte launch.

## Seguito W27.2a #2063

Le quattro S di #2063 restano fuori da questa candidata. Il prerequisito implementabile è un binding host fra claim durevole, tentativo del task e turno effettivo. Il punto di emissione è `TaskStore.claimPending` o il suo punto di commit, con un identificatore di tentativo creato nella stessa transazione. Lo storico `TaskRunLog` best effort non dà autorità. `TaskRunner.runOne` trasferisce una capability host al runtime solo dopo che risolve la sessione reale. `runtime-turn-service` la attiva dopo aver acquisito la FIFO e verificato task, run, sessione e nascita. La revoca avviene a fine turno, abort, sostituzione del claim o cambio di nascita. Gli eventi e il checkpoint del modello non conferiscono questa capability.

Nella PR successiva della serie, rendere atomici verifica del claim, patch della card e commento bounded in `TaskStore`. Coprire con fixture sovrapposizione di due claim nella stessa sessione, turno ordinario accodato, riuso, abort e rollback del commento. L'eventuale hold richiede prove con pause, retry, recurring e recupero prima di attivarsi. Conservare intersezioni di policy e ruolo, approvazione umana dei gate e rinvio C1e.

## Seguito W27.2b #2109

Le quattro S di #2109 e il suo INT restano fuori da questa candidata. Prima di attivare assignee o dipendenze, la migrazione deve verificare in transazione che non esistano claim precedenti in volo per i task interessati. Serve una barriera durevole al claim nelle tabelle coinvolte, oltre alla compatibilità di versione all'apertura. La barriera deve respingere anche un writer precedente già aperto che ignora profili e dipendenze. I claim automatici e manuali devono condividere l'attestazione transazionale del writer nuovo. Una tabella o un profilo non verificabile comporta rifiuto del claim. Provare su un database temporaneo con il TaskStore precedente effettivo, aperto prima e dopo l'attivazione, e con un writer nuovo che rispetta profilo, scope, spesa e archi atomici. Una riga di assignee passiva non è un grant.

## Verifiche iniziali

Su main, i sei scenari di storage upstream falliscono prima del port. Sul primo pick, nove scenari fork falliscono prima delle correzioni di scope, identità e limiti. Le regressioni hanno anche rilevato un trigger incompatibile con la fixture pre-incognito e una riapertura che attendeva il lock. Il riferimento alla sola colonna stabile session_id e la preparazione in sola lettura dello schema già presente hanno riportato verdi entrambe le suite senza modificare la fixture legacy. La selezione finale comprende 183 test locali e tre prove HTTP su loopback. Le prove usano database temporanei, handler diretti, dati innocui e una chiave sintetica per il loopback. Nessun servizio esterno è stato contattato.
