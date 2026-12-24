# Notte 67 · Memoria di Fusion, opzioni Node e documenti HTML

Status: review
Owner: docs/reviews/

Rilievi del **24 dicembre 2026**, Windows x64 del proprietario, Node 26.13.1
salvo le prove di arità. Il nome del rapporto segue la sequenza concordata.
**Eseguiti** `git fetch origin main` e tre `git merge-base --is-ancestor`.
La base `8eec0bbdca` contiene #685 (`0ca642fc97`), #687 (`92e4d995b4`)
e #688 (`8eec0bbdca`). Nessun import, candidato nuovo o modifica alle issue.

| Issue | Risultato da revisionare | Resta aperto |
| --- | --- | --- |
| [#106](https://github.com/Edo771977/Atomic-Agent/issues/106) | 60 uscite attese su 60, massimo 710 ms nelle tre serie di base | Causa dei 126,62 GiB ignota. Prova originale riservata al proprietario |
| [#266](https://github.com/Edo771977/Atomic-Agent/issues/266) | #689 copre 30 opzioni e documenta il limite di `source` | Opzioni con semantica speciale e altri limiti della issue |
| [#279](https://github.com/Edo771977/Atomic-Agent/issues/279) | #690 riduce il costo dei gruppi ripetuti. Mediana EML da 3.422 a 738 ms per 20 × 3.000 coppie | Stop, costo del gruppo singolo e possibile taglio della coda |

## A · #106, non riprodotta

**Eseguiti** sul PC la build di main, i processi padre e figlio, il campionamento
Windows e le letture di stato. **Simulati** i servizi su loopback, il portachiavi
in memoria e il lavoro di progetto. Ogni avvio usa `scripts/sample-run-memory.mjs`,
`dist/cli/index.js run`, stato e progetto isolati, traccia su file tramite
`ATOMIC_AGENT_RUN_MEMORY_TRACE`, un prompt seguito da EOF e intercettazione
delle connessioni esterne. Gli scenari partono da `run-fusion-document.test.ts`.
Nessuna chiamata a pagamento.

### Verifica della protezione

**Eseguita** prima della CLI con un allocatore limitato a 15 blocchi da 16 MiB
e una scadenza propria. Soglia di prova 128 MiB. Nella sandbox, il campionatore
ha segnalato lo stop a 131 MiB e restituito 4, ma il figlio ha raggiunto la
sua scadenza di 6 s con codice 9. Sul PC fuori sandbox una prima prova breve
è finita prima del primo campione. Con scadenza di 45 s il primo campione è
arrivato a 20.561 ms, con 259 MiB. Arresto effettivo a 39.355 ms, codice
del figlio 1 e del campionatore 4. **Il solo codice 4 non dimostra l'arresto.**
Il ciclo Windows interroga CIM prima di campionare e usa `taskkill /T` al
superamento. Non è stato isolato il contributo di ciascuna operazione al ritardo.

RAM libera iniziale 9,6 GiB, sotto 12. Per tutta la serie ho mantenuto
**4.096 MiB** anziché 8.192. Nella sandbox, oltre al campionatore con intervallo
richiesto di 50 ms, un osservatore esterno ha aperto il processo indicato
dal record iniziale, verificato il PID del padre e tenuto l'handle Windows.
`GetProcessMemoryInfo` dopo attese di 5 ms, arresto del solo figlio a 4.096 MiB
o alla scadenza della prova. **Eseguito** il controllo separato di questa
protezione a 128 MiB, uscita forzata 81 in 1.167 ms. Nessuna protezione è
scattata durante le serie di Fusion. Nessun processo del proprietario terminato.

### Misure

**Eseguite** le misure nelle condizioni **simulate** della tabella. Il tempo va
dalla fine di `result-print` alla segnalazione di terminazione dell'handle da
Windows, anche dove il padre non legge la pipe. Picco campionato del solo PID
CLI. Per l'uscita uso l'ultimo campione precedente al record `exit` della
traccia, distante al massimo 16 ms. Dopo quel record Windows può già liberare
le pagine. Nessuna pretesa di lettura simultanea all'ultima istruzione.
Memoria in MiB. Le coppie sono mediana / massimo, RSS è la mediana del working set.

| Condizione | Avvii | Codice | Uscita ms | Picco privato | Privata all'uscita | RSS all'uscita |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Piano approvato | 20 | 0 | 375 / 593 | 315,3 | 308,7 / 313,7 | 289,3 |
| Milestone pronta, attesa | 20 | 3 | 369 / 567 | 310,5 | 302,0 / 308,1 | 281,9 |
| Milestone fallita dopo 9 revisioni | 20 | 3 | 384 / 710 | 325,7 | 319,4 / 323,4 | 299,6 |
| Preparazione della sessione di attesa | 20 | 0 | 373 / 530 | 311,2 | 302,2 / 311,2 | 282,7 |
| Padre senza lettura stdout | 3 | 0 | 593 / 892 | 312,6 | 309,6 / 310,3 | 290,1 |
| Padre senza lettura stderr | 3 | 0 | 422 / 436 | 313,8 | 309,2 / 311,3 | 289,8 |
| Padre sospende stdout nel turno | 3 | 0 | 380 / 400 | 315,4 | 314,4 / 314,5 | 294,1 |
| Padre sospende stderr nel turno | 3 | 0 | 364 / 367 | 312,2 | 308,0 / 310,0 | 289,0 |
| Provider SSE continuo | 3 | 0 | 497 / 652 | 309,2 | 306,6 / 307,1 | 287,4 |
| Provider lascia aperto lo stream | 3 | 0 | 398 / 401 | 308,5 | 302,9 / 306,8 | 283,5 |
| Riga SSE oltre 2 MiB | 3 | 0 | 400 / 515 | 346,6 | 341,1 / 342,6 | 321,6 |
| Worker HTTP locale lento | 3 | 0 | 486 / 708 | 309,1 | 306,1 / 306,7 | 286,4 |
| Revisore CLI scrive ancora | 3 | 0 | 427 / 790 | 309,7 | 306,1 / 308,5 | 286,7 |
| Revisore CLI resta aperto | 3 | 0 | 463 / 476 | 313,0 | 308,1 / 311,3 | 288,9 |
| 15 revisioni con TAP grande | 3 | 3 | 366 / 522 | 337,0 | 320,2 / 337,0 | 300,6 |
| Progetto in crescita | 3 | 0 | 389 / 443 | 314,9 | 308,8 / 311,9 | 289,4 |
| Stesso gate dopo l’approvazione | 3 | 3 | 403 / 617 | 308,5 | 298,4 / 306,8 | 279,5 |

Le prime tre righe sono i 60 avvii richiesti. Per l'attesa, 20 preparazioni
separate hanno approvato brief e piano. Il turno con `--session` senza
auto-approvazione ha completato il lavoro e stampato la richiesta di decisione.
Per il fallimento, tre deleghe con tre revisioni negative ciascuna, milestone
`failed` e sessione `pending`. Controllati messaggio del gate, codici e traccia.
Anche un piano approvato può stampare `pending` come stato della chat.

**Simulazioni di carico** con una condizione alla volta, tre avvii per riga.

- Pipe non lette o sospese durante il turno. Per stdout sospeso, tre risposte
  di 16.000 caratteri e 32.002 caratteri letti prima della pausa. Non è provata
  la saturazione di ogni buffer del sistema.
- SSE senza fine fino allo Stop, oppure una risposta senza chiusura, oppure una
  singola riga di oltre 2 MiB. Per gli stream aperti e il worker lento, Stop
  simulato con evento SIGINT dopo 1,8 s di risposta. Il worker tenta ulteriori
  scritture ogni 80 ms anche dopo la disconnessione. Nessuna prova che la CLI
  riceva byte su un socket già chiuso.
- Revisore CLI finto avviato dall'adattatore reale. Dopo il verdetto scrive
  4 KiB ogni 10 ms oppure rimane aperto. Stop dopo 1,2 s, scadenza propria del
  finto revisore a 9,5 s. Lo 0 dopo cancellazione è l'esito del processo.
- Cinque deleghe, 15 revisioni. Inserito alla costruzione del record di verifica
  un TAP sintetico da 4.000 righe `ok`. Verificata la presenza di evidenze
  nelle 15 richieste al revisore in ciascun avvio. Il runtime può tagliarle.
- Creati 1.200 file da 8 KiB mentre il worker operava. Per il mancato progresso
  una vista simulata ripresenta lo stesso gate alla stessa versione dopo
  l'approvazione. La guardia reale scrive `made no progress` e si ferma.

**Eseguita** la ricerca del sentinel in UTF-8 e UTF-16LE in 13.081 file delle
serie, inclusi output raccolti, tracce, log, stato e cronologia, escluso il
file di configurazione che contiene la credenziale finta. Zero corrispondenze
e nessuna uscita di rete intercettata. **Non eseguita** una prova sidecar.
Escluse dai conteggi le messe a punto, tra cui due avvii con configurazione
del revisore non valida, un tentativo di riportare `done` con revisione aperta
e un TAP nella risposta del worker che non arrivava al revisore.

**Non riprodotta** la crescita osservata nella #106. Nessuna serie ha mostrato
crescita incontrollata o chiusura oltre 15 s. **Non eseguiti** snapshot heap,
prova originale con servizi reali, doppio verdetto sul CSV e ripetizione del
caso prezzo zero. Nessuna causa attribuita e nessuna correzione Fusion.

### Comando per il proprietario

**Non eseguito** con i servizi reali. **Eseguita** la sola verifica sintattica
PowerShell. Dalla radice del checkout già compilato, con la squadra originale
configurata e il worker locale pronto, immettere i tre membri della #106.
Il comando crea una cartella nuova. Mantiene il watchdog RSS oltre al
campionatore. Controllare che compaiano record `sample`, dato il ritardo
osservato su Windows. L'osservatore aggiuntivo della prova locale non è
incluso nel repository. Conservare localmente gli eventuali snapshot,
che possono contenere dati sensibili.

```powershell
$ErrorActionPreference = 'Stop'
$cli = (Resolve-Path .\dist\cli\index.js).Path
$prompt = (Resolve-Path .\docs\testing\fixtures\csv-sales\prompt.txt).Path
$sampler = (Resolve-Path .\scripts\sample-run-memory.mjs).Path
$node = (Get-Command node.exe).Source
$director = Read-Host 'Direttore della prova 106, membro provider:modello'
$worker = Read-Host 'Worker locale della prova 106, membro provider:modello'
$reviewer = Read-Host 'Revisore CLI della prova 106, membro provider:default'
if (!$director -or !$worker -or !$reviewer) { throw 'Servono i tre membri della squadra' }
$free = [double](& $node -p "require('node:os').freemem()")
if ($free -lt 8GB) { throw 'Poca memoria libera. Rimandare la prova.' }
$cap = if ($free -lt 12GB) { 4096 } else { 8192 }
$dir = Join-Path $env:LOCALAPPDATA ("fusion-106-" + [guid]::NewGuid().ToString('N'))
$run = (New-Item -ItemType Directory -Path (Join-Path $dir 'project') -Force).FullName
$oldTrace = $env:ATOMIC_AGENT_RUN_MEMORY_TRACE
$oldRss = $env:ATOMIC_AGENT_RUN_RSS_LIMIT_MB
try {
  $env:ATOMIC_AGENT_RUN_MEMORY_TRACE = Join-Path $dir 'trace.ndjson'
  $env:ATOMIC_AGENT_RUN_RSS_LIMIT_MB = '4096'
  $samples = Join-Path $dir 'samples.ndjson'
  $stdout = Join-Path $dir 'stdout.txt'
  $stderr = Join-Path $dir 'stderr.txt'
  Get-Content -LiteralPath $prompt -Encoding utf8 | & $node $sampler `
    --output $samples --interval-ms 100 --stop-private-mb $cap -- `
    $node --heapsnapshot-near-heap-limit=1 "--diagnostic-dir=$dir" $cli run `
    --cwd $run --max-steps 12 --director $director --worker $worker `
    --reviewer $reviewer --auto-approve-project `
    --allow-command 'node --test sales.test.cjs' 1> $stdout 2> $stderr
  $code = $LASTEXITCODE
  [pscustomobject]@{ ExitCode=$code; LimitMiB=$cap; Diagnostics=$dir }
} finally {
  $env:ATOMIC_AGENT_RUN_MEMORY_TRACE = $oldTrace
  $env:ATOMIC_AGENT_RUN_RSS_LIMIT_MB = $oldRss
}
```

## B · #266, tabella organizzativa

**Eseguito** l'inventario su Windows x64 con `node --help` delle due versioni,
le rispettive API ufficiali della riga di comando
([25.7.0](https://nodejs.org/download/release/v25.7.0/docs/api/cli.md),
[26.15.1](https://nodejs.org/download/release/v26.15.1/docs/api/cli.md)),
i metadati di `getCLIOptionsInfo()` e processi separati. La tabella raggruppa
242 nomi e alias delle superfici esaminate, incluse voci di confronto già nel
lettore. `-` è stdin e `--` termina le opzioni. Fuori dall'inventario i flag
interni elencati solo da `--v8-options` e le permutazioni con underscore.

| Simbolo | Comportamento |
| --- | --- |
| V | Valore separato o con uguale |
| S | Valore separato nella forma breve, la grafia con uguale dà errore |
| B | Nessuna parola successiva consumata come valore. Include flag di controllo, uscite immediate e opzioni inattive |
| B/= | Senza valore separato, valore facoltativo con uguale |
| = | Valore con uguale. La forma separata provata dà errore |
| P | Selettore di stampa con espressione facoltativa, trattato come codice |
| X | Opzione non riconosciuta, errore prima dello script |

| 25.7.0 | 26.15.1 | Tabella | Opzioni |
| --- | --- | --- | --- |
| V | V | aggiunta | `--cpu-prof-interval`, `--debug-port`, `--disable-proto`, `--experimental-test-isolation`, `--heap-prof-interval`, `--heapsnapshot-near-heap-limit` |
| V | V | aggiunta | `--inspect-publish-uid`, `--max-old-space-size-percentage`, `--network-family-autoselection-attempt-timeout`, `--secure-heap-min`, `--test-coverage-branches`, `--test-coverage-exclude` |
| V | V | aggiunta | `--test-coverage-functions`, `--test-coverage-include`, `--test-coverage-lines`, `--test-global-setup`, `--test-rerun-failures`, `--trace-require-module` |
| V | V | aggiunta | `--use-largepages`, `--v8-pool-size` |
| X | V | aggiunta | `--bench-isolation`, `--bench-name-pattern`, `--bench-reporter`, `--bench-reporter-destination`, `--bench-samples`, `--bench-warmup` |
| X | V | aggiunta | `--experimental-package-map`, `--experimental-test-tag-filter`, `--process-timeout`, `--test-random-seed` |
| B | B | invariata | `--abort-on-uncaught-exception`, `--allow-addons`, `--allow-child-process`, `--allow-inspector`, `--allow-net`, `--allow-wasi` |
| B | B | invariata | `--allow-worker`, `--build-snapshot`, `--check`, `--completion-bash`, `--cpu-prof`, `--disable-sigusr1` |
| B | B | invariata | `--disable-wasm-trap-handler`, `--disallow-code-generation-from-strings`, `--enable-etw-stack-walking`, `--enable-fips`, `--enable-network-family-autoselection`, `--enable-source-maps` |
| B | B | invariata | `--entry-url`, `--experimental-addon-modules`, `--experimental-default-config-file`, `--experimental-eventsource`, `--experimental-import-meta-resolve`, `--experimental-inspector-network-resource` |
| B | B | invariata | `--experimental-network-inspection`, `--experimental-print-required-tla`, `--experimental-quic`, `--experimental-shadow-realm`, `--experimental-storage-inspection`, `--experimental-strip-types` |
| B | B | invariata | `--experimental-test-coverage`, `--experimental-test-module-mocks`, `--experimental-vm-modules`, `--experimental-wasi-unstable-preview1`, `--experimental-worker-inspection`, `--expose-gc` |
| B | B | invariata | `--force-context-aware`, `--force-node-api-uncaught-exceptions-policy`, `--frozen-intrinsics`, `--harmony-shadow-realm`, `--heap-prof`, `--heap-snapshot-on-oom` |
| B | B | invariata | `--help`, `--insecure-http-parser`, `--interactive`, `--interpreted-frames-native-stack`, `--jitless`, `--napi-modules` |
| B | B | invariata | `--no-addons`, `--no-async-context-frame`, `--no-deprecation`, `--no-experimental-detect-module`, `--no-experimental-global-navigator`, `--no-experimental-repl-await` |
| B | B | invariata | `--no-experimental-require-module`, `--no-experimental-sqlite`, `--no-experimental-websocket`, `--no-experimental-webstorage`, `--no-extra-info-on-fatal-exception`, `--no-force-async-hooks-checks` |
| B | B | invariata | `--no-global-search-paths`, `--no-network-family-autoselection`, `--no-require-module`, `--no-strip-types`, `--no-warnings`, `--node-memory-debug` |
| B | B | invariata | `--openssl-legacy-provider`, `--openssl-shared-config`, `--pending-deprecation`, `--perf-basic-prof`, `--perf-basic-prof-only-functions`, `--perf-prof` |
| B | B | invariata | `--perf-prof-unwinding-info`, `--permission`, `--preserve-symlinks`, `--preserve-symlinks-main`, `--prof`, `--prof-process` |
| B | B | invariata | `--report-compact`, `--report-exclude-env`, `--report-exclude-network`, `--report-on-fatalerror`, `--report-on-signal`, `--report-uncaught-exception` |
| B | B | invariata | `--test`, `--test-force-exit`, `--test-only`, `--test-update-snapshots`, `--throw-deprecation`, `--tls-max-v1.2` |
| B | B | invariata | `--tls-max-v1.3`, `--tls-min-v1.0`, `--tls-min-v1.1`, `--tls-min-v1.2`, `--tls-min-v1.3`, `--trace-deprecation` |
| B | B | invariata | `--trace-env`, `--trace-env-js-stack`, `--trace-env-native-stack`, `--trace-events-enabled`, `--trace-exit`, `--trace-promises` |
| B | B | invariata | `--trace-sigint`, `--trace-sync-io`, `--trace-tls`, `--trace-uncaught`, `--trace-warnings`, `--track-heap-objects` |
| B | B | invariata | `--use-bundled-ca`, `--use-env-proxy`, `--use-openssl-ca`, `--use-system-ca`, `--v8-options`, `--version` |
| B | B | invariata | `--watch`, `--watch-preserve-output`, `--webstorage`, `--zero-fill-buffers`, `-c`, `-h` |
| B | B | invariata | `-i`, `-v` |
| V | V | invariata | `--allow-fs-read`, `--allow-fs-write`, `--build-sea`, `--build-snapshot-config`, `--conditions`, `--cpu-prof-dir` |
| V | V | invariata | `--cpu-prof-name`, `--diagnostic-dir`, `--disable-warning`, `--dns-result-order`, `--env-file`, `--env-file-if-exists` |
| V | V | invariata | `--eval`, `--experimental-loader`, `--experimental-sea-config`, `--heap-prof-dir`, `--heap-prof-name`, `--heapsnapshot-signal` |
| V | V | invariata | `--icu-data-dir`, `--import`, `--input-type`, `--inspect-port`, `--loader`, `--localstorage-file` |
| V | V | invariata | `--max-http-header-size`, `--openssl-config`, `--redirect-warnings`, `--report-dir`, `--report-directory`, `--report-filename` |
| V | V | invariata | `--report-signal`, `--require`, `--run`, `--secure-heap`, `--security-revert`, `--snapshot-blob` |
| V | V | invariata | `--test-concurrency`, `--test-isolation`, `--test-name-pattern`, `--test-reporter`, `--test-reporter-destination`, `--test-shard` |
| V | V | invariata | `--test-skip-pattern`, `--test-timeout`, `--title`, `--tls-cipher-list`, `--tls-keylog`, `--trace-event-categories` |
| V | V | invariata | `--trace-event-file-pattern`, `--unhandled-rejections`, `--watch-kill-signal`, `--watch-path` |
| X | B | invariata | `--allow-ffi`, `--allow-fs-vfs`, `--allow-openssl-store`, `--bench`, `--enable-fips-indicator-events`, `--experimental-bench` |
| X | B | invariata | `--experimental-dtls`, `--experimental-import-text`, `--experimental-stream-iter`, `--experimental-strip-private-modules`, `--experimental-vfs`, `--experimental-web-worker` |
| X | B | invariata | `--no-experimental-ffi`, `--no-worker-snapshot`, `--permission-audit`, `--report-on-process-timeout`, `--test-coverage-include-all`, `--test-forbid-only` |
| X | B | invariata | `--test-randomize` |
| = | = | invariata | `--max-heap-size`, `--max-old-space-size`, `--max-semi-space-size`, `--stack-size`, `--stack-trace-limit` |
| B/= | B/= | invariata | `--inspect`, `--inspect-brk`, `--inspect-wait` |
| S | S | invariata | `-C`, `-e`, `-r` |
| P | P | invariata | `--print`, `-p` |
| X | B/= | invariata | `--config-file` |
| V | B/= | invariata | `--experimental-config-file` |
| X | X | invariata | `--experimental-default-type` |
| B | X | invariata | `--experimental-transform-types` |
| B | B/= | invariata | `--force-fips` |
| X | V | invariata | `--vfs-load` |

**Eseguiti** i processi con un primo file innocuo e un secondo marcatore,
o con un valore valido seguito dallo script marcatore. I casi speciali usano
il prerequisito dell'opzione, per esempio profiler attivo o runner benchmark.
Per le 30 aggiunte ho ripetuto 20 volte la matrice con input sulla pipe,
due forme e due versioni. Per giro, 100 esecuzioni del marcatore con codice
0 e 20 errori di opzione sconosciuta con codice 9 e nessun marcatore.
Totale 2.400 processi. I valori sono in
[policy-node-value-options.test.ts](https://github.com/Edo771977/Atomic-Agent/blob/1e70b57604/src/policy/policy-node-value-options.test.ts).
Nessun processo reale aggiunto alla suite.

**Limiti delle prove eseguite**. Help, versione, debugger in attesa, FIPS,
generazione SEA e snapshot possono uscire, attendere o fallire prima dello
script. Per questi casi l'arità usa anche la diagnostica, la documentazione
e i metadati. Non ho generato applicazioni o riattivato vulnerabilità.
Il test di `--security-revert` ha usato un identificatore inesistente.
I selettori di avvio e configurazione non dimostrati come opzioni ordinarie
restano fuori dalle aggiunte. `--vfs-load` esegue l'ingresso del volume
montato, come confermato da un marcatore diverso. In 26, con configurazione
predefinita presente, `--experimental-config-file first.cjs ok.cjs` avvia
il primo file. In 25 lo interpreta come configurazione. Il nome resta fuori.

**Simulata** la policy con la pipe di `os.shell.run` e il campo stdin di
`verify.run`, regole ask e deny, livelli 1 e 5. Con il solo nuovo test su
main, 136 fallimenti e 360 successi. Le forme unite di uso normale erano
già verdi su main. Sul ramo, 3.544 successi nei nove file `policy-node-*`.
Verificati codice da stdin esplicito e implicito, eval, print, import di
codice o di file vietato, script vietato anche dopo `--`, moduli leciti,
sottocartelle, spazi, nome di link e percorso 8.3 su D. Sono operandi
lessicali. **Non eseguita** la risoluzione fisica di alias o unità diverse
per questi test della policy. La tabella personale resta invariata.

**Confronto simulato** con [il corpus W5.1a](w51a-corpus/README.md).
347 comandi × 3 livelli × 7 insiemi di regole, esecuzione sostituita da
stub. **0 differenze su 7.287**. In una seconda matrice, nuova e separata,
2.928 combinazioni per ingresso, stessi esiti sui due ingressi.

| Differenze nella nuova matrice, per ingresso | Numero | Decisione organizzativa |
| --- | ---: | --- |
| Tutte le 30 opzioni aggiunte, valore separato e uno dei tre percorsi ordinari | 360 | 180 ask e 180 deny diventano nessuna regola applicabile |
| Setup e reporter separati, modulo ordinario esplicito | 8 | 4 ask e 4 deny diventano nessuna regola applicabile |
| `--test-global-setup=data:…` e `--bench-reporter=data:…`, entrambi i livelli | 8 | Da nessuna regola a 4 ask e 4 deny |

L'ultima riga è un irrigidimento sulle nuove fixture. Ho applicato ai due
moduli il trattamento di `--import` e `--require` richiesto per i selettori
di codice. Un file ordinario rimane negli argomenti visibili alla regola.
I casi con modulo lecito passano in entrambe le forme. La documentazione
esplicita che le redirezioni di `exec` in un file letto con `source` o `.`
non vengono seguite. Nessuna modifica al lettore di queste redirezioni.

**Aperto** il limite preesistente del prefisso generico `--allow-fs-`.
La prova ha mostrato che `--allow-fs-vfs` è booleano in 26.15.1. Il
prefisso nel lettore può ancora consumare la parola successiva. È fuori
dalla tabella richiesta. Anche le voci V8 già presenti con comportamento
diverso dalla forma separata sono rimaste intatte. Restano aperti gli altri
selettori e i limiti di analisi statica della #266.

## C · #279, lavoro sui prefissi HTML

**Eseguito** il tool compilato `os.fs.read_document` sul PC con file
**simulati**, generati per la prova. Nessun documento personale. Su ogni
revisione, tre letture per riga, tre con timer di Stop a 20 ms e tre con
Stop all'avvio dell'I/O. Stesso limite predefinito di 5 MiB e `maxPages=500`.
Il blocco è l'intervallo più lungo fra battiti con timer da 5 ms, inclusi
inizio e fine. È una misura del ritardo osservabile, influenzata dal carico
concorrente. Le prove sono seriali nello stesso processo per serie. La prima
lettura include il caricamento del formato.

| File | Main ms | #690 ms | Da Stop al risultato ms | Timer non scattato |
| --- | ---: | ---: | ---: | ---: |
| HTML 6.000 | 15 / 15 / 17 | 17 / 17 / 26 | 17 / 14 | 3 / 3 |
| HTML 3.900 | 823 / 823 / 839 | 1031 / 1031 / 1320 | 957 / 796 | 3 / 3 |
| wide6k | 13 / 13 / 18 | 15 / 15 / 16 | 12 / 12 | 3 / 3 |
| wide6kb | 15 / 15 / 15 | 15 / 15 / 17 | 13 / 13 | 3 / 3 |
| nest4i | 19 / 19 / 27 | 18 / 18 / 27 | 18 / 16 | 3 / 3 |
| EML 20 × 900 | 2803 / 2803 / 3244 | 1396 / 1396 / 1471 | 2615 / 1167 | 3 / 3 |
| EML 20 × 3.000 | 3422 / 3422 / 4386 | 738 / 738 / 940 | 3914 / 991 | 3 / 3 |
| EML 20 × 2.999 | 4082 / 4075 / 4082 | 979 / 979 / 1012 | 3795 / 888 | 3 / 3 |
| MBOX 20 × 2.999 | 4459 / 4459 / 5598 | 989 / 989 / 1066 | 4137 / 859 | 3 / 3 |
| MSG 20 × 2.999 | 4574 / 4574 / 5108 | 943 / 943 / 949 | 4427 / 805 | 3 / 3 |
| EPUB 20 × 2.999 | 5046 / 896 / 1192 | 1418 / 1260 / 1355 | 3734 / 898 | 0 / 0 |
| PDF | 183 / 183 / 571 | 227 / 227 / 486 | 166 / 163 | 3 / 3 |
| DOCX | 797 / 358 / 380 | 733 / 302 / 302 | 692 / 748 | 0 / 0 |
| XLSX | 1125 / 508 / 705 | 1159 / 476 / 519 | 1136 / 1147 | 0 / 0 |
| PPTX | 252 / 7 / 9 | 300 / 7 / 14 | 247 / 238 | 0 / 0 |
| ODT | 149 / 127 / 127 | 153 / 118 / 134 | 125 / 134 | 0 / 0 |
| RTF | 90 / 90 / 93 | 117 / 117 / 118 | 97 / 87 | 3 / 3 |

Le terne sono durata mediana / blocco mediano / blocco massimo. Le ultime due
colonne riportano main / #690. Il tempo da Stop è la mediana dal segnale al
ritorno. L'ultima colonna conta, su tre, le volte in cui la chiamata è
terminata prima che il timer potesse intervenire, anche per file sotto 20 ms.

**Stop simulato, consegna eseguita**. Una sonda chiama `abort()` sul
controller del contesto appena avviata la vera `readFile` o `open` per il
file. Tutte le 51 chiamate per revisione hanno ricevuto il segnale prima
del completamento. Tutte hanno restituito `ok` con lo stesso digest del
risultato completo sulla stessa revisione. Il tool non consulta il segnale
durante l'estrazione. **Non eseguita** la pressione di un pulsante nella TUI.

### Campioni e fedeltà

- HTML da 6.000 e 3.900 coppie di elementi in linea dopo 300.000 caratteri.
  **Simulate** tre ricostruzioni della #279, priva dei file originali.
  wide6k usa 260.000 caratteri e 6.000 coppie di strong e testo, wide6kb
  500.000 e 6.000 coppie b/i, nest4i quattro livelli con 2.950 coppie
  em/testo ciascuno dopo 260.000 caratteri. I primi due attivano il limite
  dei fratelli, il terzo quello dei nodi. La coda di wide6kb è ancora tagliata.
- Nei contenitori ogni corpo ha un prefisso da 297.000 caratteri, coppie
  b/i e un link finale. 20 corpi, messaggi o capitoli. MSG sintetico con
  corpo e 19 messaggi incorporati usando lo scrittore CFB dei test. EML
  da 3.000 coppie di 6.901.821 byte. Si applicano i limiti di testo del
  lettore, quindi non tutti i corpi entrano nella prima risposta.
- PDF di 250 pagine con 50 righe ciascuna, DOCX e ODT di 60.000 paragrafi,
  XLSX di 50.000 righe per 10 colonne, PPTX di 400 slide con 20 caselle
  ciascuna e RTF di 70.000 paragrafi. Generatori locali, nessuna nuova
  dipendenza del progetto.

**Simulato** il test rosso su main in `html-prefix-work.test.ts`. Dopo un
prefisso di 280.000 caratteri e 2.900 coppie, la seconda parte ripeteva
l'intera conversione. Mancava l'avviso atteso. Il controllo di un gruppo
diverso o del testo in coda passava già. Due test verdi sul ramo, senza
asserzioni sul tempo.

La #690 somma il testo già accumulato nello stesso gruppo per i figli oltre
il 1.024° con almeno 128 Ki caratteri di prefisso, nelle stesse unità di
512 caratteri del conteggio precedente. Il budget separato del contenitore
conserva il primo corpo costoso e limita i successivi. Non esaurisce la
formattazione dei gruppi ordinari. Nessuna modifica alla soglia autonoma.

**Eseguite** le suite con fixture **simulate**, stesso comando
`node node_modules/vitest/vitest.mjs run src/tools/os/read-document src/tools/os/web src/tools/web --maxWorkers=2`.
Main 912 successi in 108 file, ramo 914 in 109 file. Identici 11 skip
preesistenti, nessuna attesa modificata. Confronto diretto del risultato
completo su HTML, EML, MBOX, MSG ed EPUB ordinari, tutti identici, link
presenti e zero avvisi. Identici anche i digest dei cinque HTML autonomi
e dei sei altri formati grandi. Cambiano i sei contenitori sintetici
costosi, con ripiego anticipato su testo semplice. Non è una garanzia su
ogni impaginazione possibile.

**Aperto** il costo del gruppo singolo. Per EPUB la durata scende ma il
blocco mediano sale da 896 a 1.260 ms in queste serie. Non attribuisco
la differenza a una causa isolata. Rimangono il taglio della coda e Stop.

### Proposta da decidere, senza codice

In queste prove nessun formato grande senza HTML supera 2 s di blocco.
Su main EML, MBOX e MSG superano la soglia. Se si decide di rendere Stop
effettivo, partirei da questi tre e da HTML ed EPUB, con lo schema
interrompibile della #685. Valuterei poi PDF e formati da ufficio con lo
stesso protocollo. Nel processo principale restano autorizzazione, risoluzione
del percorso e limiti. Passare al worker un buffer di proprietà esclusiva
trasferibile, evitando doppie copie, con coda e concorrenza limitate. Su Stop
terminare il worker e scartare risultati tardivi. Misurare anche RSS e memoria
esterna, perché il tetto dell'heap da solo non copre buffer e librerie native.

Verificare il caricamento di PDF.js e del canvas nativo opzionale, anche senza
canvas, la risoluzione dei moduli per gli archivi e l'avvio del worker dalla
SEA senza assumere la presenza dei sorgenti sul disco. Confrontare avvio a
freddo, riuso, memoria a riposo e latenza sui file piccoli prima di decidere
se tenere un worker caldo. **Non eseguita** questa migrazione.

## D · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`.

## E · Ordine di unione e CI GitHub

**Eseguiti** lint, imports:check, typecheck:tests senza errori nuovi e
docs:check prima delle PR. **Eseguito** `git merge-tree --write-tree` fra
main e ciascun ramo e fra tutte le coppie della notte, senza conflitti.
Rami indipendenti `night67/node-values`, `night67/html-prefix` e
`night67/review`. Base di misura in worktree con HEAD scollegata.
Nessun ramo di prova aggiuntivo. **Non eseguita** l'intera suite locale
del repository. Nessuna PR unita.

**Eseguita** la lettura dei job GitHub alle 15:14 CET. I conteggi sono
una fotografia delle teste indicate. Sulle prime due PR il secondo commit
uniforma il solo fine riga del test nuovo. **Eseguito** il controllo
`git diff --ignore-space-at-eol` e **simulate** di nuovo le 496 prove di
policy e le 2 sui documenti, tutte verdi.

| Ordine e livello | PR | Testa | Verdi | In corso | In coda | Errori | Saltati |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 · sicurezza | [#689](https://github.com/Edo771977/Atomic-Agent/pull/689) | 1e70b57604 | 12 | 11 | 0 | 0 | 1 |
| 2 · documenti | [#690](https://github.com/Edo771977/Atomic-Agent/pull/690) | 36241f9c11 | 12 | 11 | 0 | 0 | 1 |
| 3 · doc/test | [#691](https://github.com/Edo771977/Atomic-Agent/pull/691) | ec76036f7d | 6 | 12 | 0 | 0 | 1 |
| Fuori sequenza · percorsi e preferiti cloud | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | 56ab053911 | 14 | 0 | 0 | 1 | 0 |

GitHub ha saltato `promptfoo` su tutte e tre le PR. Le teste precedenti di #689 e #690
avevano entrambe 12 verdi e 11 in corso alle 15:07. Resta rosso
Windows core reliability della #437, estranea alla notte.
L'aggiornamento della tabella avvia una nuova CI della #691.

**Eseguito** il controllo del [primo errore della #689](https://github.com/Edo771977/Atomic-Agent/actions/runs/51601541748/job/159491273604).
Il job Renderer network namespace ha superato 27 prove su 28. Timeout
di 15.000 ms in `src/tools/app/app-renderer.test.ts:79` per l'alias
dell'eseguibile con spazi. Per riprodurre su Ubuntu con Chrome, Bubblewrap,
Node 25.9 e dipendenze del lockfile, il workflow usa

```bash
ATOMIC_AGENT_REQUIRE_BWRAP=1 ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH=/opt/google/chrome/chrome \
  npx vitest run src/tools/app/app-renderer.test.ts
```

Stessa firma [osservata nella #610](upstream-import-2027-01-04.md).
Il [job sulla revisione precedente della #689](https://github.com/Edo771977/Atomic-Agent/actions/runs/51598661039/job/159481653600)
era verde. **Non eseguita** una riproduzione identica sul merge di main.
Nessun run di questo workflow per quello SHA. **Eseguito** il controllo
preliminare nel contenitore Linux locale con Chromium e Bubblewrap,
che non consente la creazione del namespace. Nessuna modifica al renderer,
alle soglie o alla configurazione della CI. Causa non attribuita.

**Eseguita** la [ripetizione del solo job](https://github.com/Edo771977/Atomic-Agent/actions/runs/51601541748/job/159493189809)
sulla stessa testa della #689. Tutti i 28 test sono passati, compreso
il caso dell'alias in 1.023 ms. La tabella riporta la ripetizione.
