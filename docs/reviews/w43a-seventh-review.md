# W4.3a: settima revisione

Status: current
Owner: docs/reviews/

Aggiornamento: la [correzione Linux dello start ID](w43a-linux-start-id.md) rende boot UUID/start ticks prioritari rispetto ai tempi derivati dopo un salto del wall clock.

La settima revisione ripristina lo stop con PowerShell freddo senza timeout esplicito: 25 s complessivi per le letture Windows, oppure il limite passato dal chiamante. Corregge inoltre timeout non positivi, il limite del reclaim e la documentazione del lettore riservato ai test.

Main `711271afb` è stata unita prima del lavoro (`77facba06`). Upstream #1953 conserva il `cherry-pick -x` da `26b27a38338ed779d32ead31964fe83c9041a76d`. Ogni punto ha il proprio commit con indirizzo noreply; il quarto è solo documentale.

## Importante: PowerShell freddo senza timeoutMs — `37322768e`

Chat ed embedding usano un budget predefinito di 25 secondi per tutte le letture Windows di identità, conferma e diagnostica. Il singolo comando resta limitato a 10 secondi. Un timeoutMs esplicito prevale sul default. Otto fail-before coprono entrambi i daemon: record provvisorio con letture da 1,6 e 2,5 s, record completo con lettura da 3,5 s e due snapshot da 9,5 s. Due casi aggiuntivi mantengono il tetto esplicito di 4 s, senza segnali dopo la scadenza. Le prove usano un orologio controllato.

Fail-before: `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'chat: provisional 1.6s'`; `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'chat: provisional 2.5s'`; `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'chat: complete 3.5s'`; `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'chat: two nearly ten-second reads'`; `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'embedding: provisional 1.6s'`; `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'embedding: provisional 2.5s'`; `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'embedding: complete 3.5s'`; `daemon-lifecycle-windows-stop.test.ts: stopDaemon on Windows allows cold PowerShell without an explicit caller timeout: 'embedding: two nearly ten-second reads'`. Le stesse regressioni passano dopo la modifica.

## Minore: timeout nullo o negativo — `edbe6a0a7`

readWindowsEngineIdentity restituisce subito {} se timeoutMs è minore o uguale a zero. Non avvia PowerShell e non passa mai a execFile il valore 0 che Node interpreta come assenza di limite. Tre fail-before coprono 0, -1 e -10000.

Fail-before: `windows-engine-identity.test.ts: does not launch PowerShell for an exhausted identity timeout: 0`; `windows-engine-identity.test.ts: does not launch PowerShell for an exhausted identity timeout: -1`; `windows-engine-identity.test.ts: does not launch PowerShell for an exhausted identity timeout: -10000`. Le stesse regressioni passano dopo la modifica.

## Minore: reclaim con CIM appeso — `ec75d173b`

Il recupero di un record provvisorio nel verifyHolder riceve una scadenza esplicita di 3 s. La successiva lettura di adozione senza segnali ha il proprio tetto di 3 s: le letture di identità appese durano al massimo 6 s prima di moved. I due fail-before coprono chat ed embedding, verificando l’avviso e l’assenza di segnali/taskkill.

Fail-before: `port-reclaim-provisional.test.ts: Windows reclaim of a provisional record from another process bounds hung CIM verification to three seconds before the separate adoption probe: chat`; `port-reclaim-provisional.test.ts: Windows reclaim of a provisional record from another process bounds hung CIM verification to three seconds before the separate adoption probe: embedding`. Le stesse regressioni passano dopo la modifica.

## Minore: dipendenza readIdentity riservata ai test — `5b42a0bb9`

Scelta l’alternativa documentale autorizzata dalla revisione. README e JSDoc di entrambi gli stop definiscono il terzo argomento come dipendenza attendibile riservata ai test: i chiamanti di produzione devono ometterlo e non possono popolarlo da configurazione, CLI, HTTP o altro input runtime. Il comportamento resta invariato. Nessun fail-before dichiarato per questa modifica solo documentale; i test nativi senza handle già esistenti verificano la dipendenza.

Modifica solo documentale: nessun test dichiarato come fail-before.

## Verifica finale

Lint, imports:check e docs:check passano. typecheck:tests locale segnala la differenza testuale già riprodotta su main: `CompletionResult` viene troncato a `...` in due occorrenze dello stesso diagnostico TS2345. Il file step-executor e il registro non sono stati modificati; nessuna allowance aggiunta.

Windows, selezione completa richiesta: **2956 passati, 12 falliti, 53 skip**, 246 file. Node 25.7, selezione critica con un worker e limiti CI: **66 passati, 0 falliti, 4 skip**, 7 file. 

Dei 12 fallimenti della selezione Windows, 11 sono riprodotti per nome sulla main `711271afb`. Il dodicesimo è il limite interno di 20 s del test core-detached-handles: lo stesso file, invariato, passa poi isolatamente sia sul branch sia su main (un test per parte, senza modificare il limite). Il report iniziale completo resta conservato; non viene dichiarato verde.

I file modificati di test erano già tutti critici nel gate Windows; nessun nuovo file di test, esclusione o quarantena. La modifica di main nell’area provider è solo un merge: nessuna correzione del fork in quell’area. I limiti della grazia di rilascio, prompt cache e operazioni Core restano separati dal budget delle letture Windows. Il reclaim conserva adozione senza segnali, verifica dell’identità e rifiuto prudente.

[Risultati e nomi dei test in JSON](w43a-seventh-review.json).
