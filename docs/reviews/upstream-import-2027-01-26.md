# Notte 53 · Cartelle Linux e foto da telefono

Status: review
Owner: docs/reviews/

**Eseguiti** il 20 dicembre 2026, ora di Roma, `git fetch origin main` e
`git merge-base --is-ancestor 51a8591f28 origin/main`. La base è il merge
della #649. Il nome del rapporto continua la [sequenza](upstream-import-2027-01-25.md).
Aggiornati con main i due rami esistenti prima delle correzioni.
Nessun import, nuova dipendenza di produzione o modifica dei valori predefiniti.

## A · Installazioni ammesse e rifiuti spiegati

La [#647](https://github.com/Edo771977/Atomic-Agent/pull/647) verifica la catena
canonica di server, pesi e proiettore fino alla prima directory di root senza
scrittura di gruppo o altrui. Una directory dell’utente può essere 0775 se
il gruppo primario è omonimo e privato. Verifica locale in `/etc/group` e
`/etc/passwd`, compresa l’appartenenza primaria implicita. Se i registri
locali non bastano, resta la possibilità di togliere la scrittura di gruppo.
Non si autorizzano cartelle scrivibili da tutti, neppure con sticky bit.

**Simulati** percorsi esterni, link del server risolto fuori dalla radice,
proprietà estranea, gruppo errato, condiviso o non dimostrabile, root con
scrittura di gruppo, /tmp e volume 0777. Verificati dettagli fissi senza
percorsi per permessi, proprietario, file estranei e librerie. Controllati
nomi, impronte e destinazioni degli alias. Resta ammessa l’installazione
ridotta della notte precedente. I dettagli sono mostrati dal comando solo
se corrispondono all’elenco chiuso.

### Prove del backend

**Eseguite** con `ATOMIC_AGENT_VISION_E2E=1`, Node 26.13.1 e RTX 4070 Ti SUPER.
Windows nativo e Linux x64 in Docker senza rete, utente ubuntu UID/GID 1000,
umask 002, pesi in `~/llm`, directory 0775 e archivi completi. Una sessione
per sistema, venti terne di inferenze. Mediane in ms della singola inferenza.

| Ingresso | Linux | Windows |
|---|---|---|
| p01 | 20/20 esatti · 901 | 20/20 esatti · 844 |
| two | 20/20 esatti · 220 | 20/20 esatti · 220 |
| Bianco | 20/20 vuoti · 121 | 20/20 vuoti · 116 |

Un’unica impronta della risposta per ingresso sui due sistemi. Stessi esiti
della [notte 51](upstream-import-2027-01-24.md). **Eseguiti** su Linux
20/20 rifiuti prima delle impronte dopo `chmod o+w` su llm, con dettaglio
`cartella non protetta: scrivibile da altri utenti (chmod go-w)` e ripristino
dei permessi. **Non eseguita** questa variante POSIX su Windows.
Il primo avvio Windows ha rifiutato il manifesto del corpus preliminare.
Usata la copia validata con SHA-256 di refs.json
`beedbbb2587dd81e06f795d899b74f9ee423487ad59e38a9701b1b77654fa8bf`.

### Impronte

**Eseguite** cinque misure per riga in processi nuovi tramite `digest`.
Tempi in ms, mediana / massimo. La seconda colonna di tempi include
librerie, alias e tutti gli altri membri verificati oltre al server. Totali
per giro, con arrotondamento al ms per gruppo.

| Sistema | Server | Altri file | Pesi | Proiettore | Totale |
|---|---:|---:|---:|---:|---:|
| Linux | 5 / 5 | 1198 / 1947 | 2430 / 3190 | 586 / 634 | 4234 / 5776 |
| Windows, copie nuove | 5 / 7 | 954 / 1076 | 1415 / 1771 | 342 / 360 | 2707 / 3196 |
| Windows, cache ordinaria | 5 / 6 | 884 / 913 | 1379 / 1810 | 232 / 405 | 2500 / 3060 |

Linux con sincronizzazione, `POSIX_FADV_DONTNEED` sui file di prova e zero
pagine residenti verificate con `mincore` prima di ogni giro. Su Windows
copie nuove per ogni misura con scritture allineate, `FILE_FLAG_NO_BUFFERING`
e `FILE_FLAG_WRITE_THROUGH`, quindi prima lettura. **Non eseguiti** lo
svuotamento globale di Windows e la verifica di residenza delle singole
pagine Windows. Le copie nuove approssimano una lettura a freddo.
Le cache del dispositivo e dell’host Docker restano fuori misura. Nessun
totale supera 10 s. Non è stata introdotta una cache di impronte.

## B · Comando esplicito

La [#648](https://github.com/Edo771977/Atomic-Agent/pull/648) verifica il
codec prima di chiedere il consenso. Dopo la conferma legge e controlla
il file, decodifica l’immagine principale e produce il PNG dei pixel.
Solo a quel punto avvia il server. Il confronto OCR esclude la coda e
ordina le sequenze decimali, mantenendo duplicati e zeri iniziali.
Scadenza unica di 60 s. Il consenso indica 10 MiB complessivi, 8 MiB
per l’immagine principale, 12 582 912 pixel e lato massimo 8192.

**Simulati** 4032 × 3024, 4080 × 3072, 4096 × 3072, 2191 × 5743
(un pixel oltre soglia), dimensioni in byte ai limiti e oltre, animazione,
errore di decodifica e codec assente. Contati gli avvii, zero sui rifiuti
di ingresso, e le letture, zero senza codec. Il decodificatore riceve solo
la parte primaria, senza sentinel. Verificati sottocartella, spazi, link,
unità D ed E, alias 8.3, riordino, duplicati e cifra cambiata senza eco.
Il self-test vieta l’import del comando fuori dal consumer.

La decodifica Skia resta nel processo dell’agente. Un errore nativo può
terminarlo o superare la scadenza. L’OCR ordinario usa il processo
Tesseract. **Non eseguita** la variante con figlio dedicato. Richiederebbe
un ingresso separato nel pacchetto SEA e un processo anche sui rifiuti
di decodifica, incompatibile con la verifica di zero avvii.

### Prove del comando

**Eseguite** sulla composizione A+B `788280e180` con lo stesso opt-in,
utenti e GPU. Dal dispatcher di `/media-text --engine vision` al consumer
runtime e ai processi reali, una conferma automatizzata per file.
**Simulati** gli ingressi telefonici partendo dalla foto p01 della notte 48,
ricampionata da 1600 × 1200 a 4032 × 3024 e codificata JPEG qualità 94.
Per la seconda foto aggiunti XMP, indice MPF e una seconda JPEG 1008 × 756
con mappa di guadagno sintetica e sentinel nel commento. **Non eseguita**
una cattura diretta da telefono o una convalida fotometrica HDR.

**Eseguito** il controllo delle impronte prima di ogni comando nelle prove
telefoniche. I due file sono stati preparati una volta con il codec locale
e copiati sul secondo sistema. L’immagine principale si ottiene disegnando
p01 sull’intera superficie senza ritaglio. La mappa usa un gradiente diagonale
da 32 a 224 nei tre canali, JPEG qualità 90, guadagno logaritmico tra 0 e 1.

| File di prova | Byte | SHA-256 |
|---|---:|---|
| Foto | 2 296 637 | `be15a9c221a2f71fedb6b5dec2db8c239662d5c929c12cb73f998a1a97d2a4f9` |
| Foto con mappa | 2 316 177 | `c516d2a3f18682fd4591a0a16f7e883ec5bfc683df0090fad72e08cbb91483fd` |

Il banco locale estende i casi di `scripts/vision-probe/command-smoke.mts`
della #648 con le due foto e usa Core di prova per la pressione di memoria.
Stato e temporanei dedicati, cache di tsx disabilitata. Per i casi ordinari
si esegue un nuovo comando per ogni immagine.

| Caso | Linux non root | Windows |
|---|---:|---:|
| JPEG 4032 × 3024 | 5/5 · 7372 / 9977 | 5/5 · 11965 / 13882 |
| JPEG MPF con gain map | 5/5 · 7432 / 7443 | 5/5 · 11915 / 12872 |
| p01 | 5/5 · 6355 / 6397 | 5/5 · 9397 / 10421 |
| two | 5/5 · 4799 / 5250 | 5/5 · 8106 / 8691 |
| Bianco | 5/5 · 4474 / 4569 | 5/5 · 5456 / 6162 |
| Annullamento su scan1 | 5/5 · 4794 / 5001 | 5/5 · 6064 / 6153 |
| Chat con VRAM occupata | 5/5 · 2777 / 2852 | 5/5 · 3133 / 3334 |

Esiti conformi / prove, poi mediana / massimo in ms del comando. Per i
positivi confronto dopo normalizzazione di lettere e cifre. Sul bianco
si richiede riesame senza testo. Annullamento 500 ms dopo POST, senza
testo. Con chat di prova attiva a contesto 262144 si richiede rifiuto
per memoria GPU e zero POST di visione.

Entrambe le JPEG hanno dato testo esatto in tutti i giri. Tesseract ha
prodotto sequenze decimali discordanti su entrambe le versioni in 10/10
confronti per sistema. La vista invita al controllo senza riportare le cifre.
Nessun sentinel della coda nei risultati controllati. **Simulate** le prove
sui canali persistenti nella suite. **Non eseguita** una verifica completa
dell’assenza di residui dopo riavvio.

**Eseguito** il controllo della chat prima e dopo ciascun rifiuto con lo
stesso PID, 2111 su Linux e 1279372 su Windows. Su Windows la prima prova
di pressione non è partita per un lock Core preesistente nella copia.
Separato lo stato copiato dai binari e ripetuta la prova in uno stato nuovo.
Nessun intervento sulla chat personale.

## Verifiche e mutazioni

**Simulati** prima delle correzioni su main, copiando i test di manifesto e
consumer, 55 rossi e 349 verdi. Main non espone ancora tutte le funzioni.
Sulle PR aggiornate 15 rossi e 7 verdi su A, 24 rossi e 358 verdi su B,
più il nuovo caso di import rosso. Nella verifica successiva il test di
riordino aveva omesso dal riferimento le cifre del sentinel. Ripristinato
lo stesso sentinel sui due lati. La fixture del link esterno è stata
completata con il metodo di ispezione dei link.

**Simulati** su Windows 90 verdi di area A e 600 di area B. Rispettivamente
41 e 324 casi con opt-in non attivati in quelle esecuzioni. Su Linux 410
verdi della composizione per manifesto, link esterno, consumer e codec.
Su Windows 579 verdi della composizione, 41 prove opzionali non attivate.
Ripetendo i test definitivi di A contro `eea18af84b` in una copia, anche
quello del server risolto esternamente fallisce, 16 rossi e 7 verdi.
**Eseguito** il self-test degli import con 253 fixture.

**Simulate** dieci mutazioni separate su copia della composizione, tutte rilevate.

| Mutazione | Fallimenti |
|---|---:|
| Salita fino alla radice del filesystem | 2 |
| Gruppo privato non verificato | 5 |
| Scrittura altrui ammessa | 1 |
| Percorso assoluto nel dettaglio | 1 |
| Licenza ammessa senza impronta | 1 |
| Limite di 12 000 000 pixel | 3 |
| Coda inviata al codec | 3 |
| Apertura anticipata del server | 15 |
| Vincolo di import rimosso | 1 self-test |
| Sequenze decimali senza ordinamento | 1 |

**Eseguito** il confronto Windows dopo un filtro espanso per errore
dalla shell. Il primo lancio più ampio è stato interrotto. Riproduzione
sulla base e su A con lo stesso comando mirato.

~~~sh
node node_modules/vitest/vitest.mjs run src/runtime/composition/runtime-tool-catalog.test.ts src/runtime/bootstrap.test.ts src/tools/app/app-writer.test.ts
~~~

Nel sandbox entrambi danno 140 verdi, 12 fallimenti e un errore asincrono
EPERM su symlink. Un timeout nel catalogo runtime, due nei consensi di
sessione e nove casi del writer di app, con link, permessi e timeout.
Fuori sandbox entrambi passano 152/152. Nessuna esclusione, modifica dei
tempi o quarantena.

## C · Upstream

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit
rispetto a `50b410e4e6`. Nessun import.

## D · Consegna e notte 54

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sulle tre
PR. 659 diagnostiche note, zero nuove. **Eseguito** il controllo
`git merge-tree --write-tree` con main e fra ogni coppia. Nessun conflitto.
Rami `n52-host`, `n52-command` e `n53-report` con base main. Nessun ramo di
prova. Nessuna PR unita.

**Eseguita** la lettura GitHub alle 13:56:23 di Roma il 20 dicembre 2026.
Attesa comprende coda ed esecuzione. La fotografia riguarda i commit indicati.

| Ordine | PR e livello | CI |
|---|---|---|
| 1 | [#647](https://github.com/Edo771977/Atomic-Agent/pull/647) [sicurezza] `d0def58eb9` | 1 SKIPPED, 10 SUCCESS, 11 attesa  |
| 2 | [#648](https://github.com/Edo771977/Atomic-Agent/pull/648) [sicurezza] `04890cd949` | 1 SKIPPED, 12 SUCCESS, 11 attesa  |
| 3 | [#650](https://github.com/Edo771977/Atomic-Agent/pull/650) [doc/test] `d00dd708fd` | 16 attesa  |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) preesistente `56ab053911` | 1 FAILURE, 14 SUCCESS [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |

**Non eseguite** la suite locale integrale, la matrice manuale della TUI e
le verifiche di persistenza dopo riavvio. Notte 54 per prove end-to-end
complete, più lingue, input ostili, installazione senza codec, privacy
di cronologia, log, trace, sidecar e residui dopo riavvio, oltre alla
documentazione utente. Chat ordinaria, OCR predefinito e `vision.describe`
mantengono i loro percorsi.

## Inventario verificato degli archivi b13494

**Eseguito** il confronto SHA-256 dei quattro archivi con le impronte
ufficiali registrate nella [notte 52](upstream-import-2027-01-25.md).
Elenchi completi dei membri, rimossa la sola directory contenitore dei tar.
Le frecce indicano le destinazioni ammesse. Impronte per file nel
[manifesto di A](https://github.com/Edo771977/Atomic-Agent/blob/d0def58eb9/src/tools/os/media-text/vision/release.ts)
e per i server nel
[controllo di avvio](https://github.com/Edo771977/Atomic-Agent/blob/d0def58eb9/src/tools/os/media-text/vision/host.ts).

### Ubuntu x64 CUDA 12.8

**llama-b13494-bin-ubuntu-cuda-12.8-x64.tar.gz** · 62 voci · SHA-256 `61188948e25ae88fb22334c82de41ef35598121f562ccccae15a93f0f92a5b4f`

~~~text
LICENSE
ggml-rpc-server
libggml-base.so -> libggml-base.so.1
libggml-base.so.1 -> libggml-base.so.1.3.0
libggml-base.so.1.3.0
libggml-cpu-alderlake.so
libggml-cpu-cannonlake.so
libggml-cpu-cascadelake.so
libggml-cpu-cooperlake.so
libggml-cpu-haswell.so
libggml-cpu-icelake.so
libggml-cpu-ivybridge.so
libggml-cpu-piledriver.so
libggml-cpu-sandybridge.so
libggml-cpu-sapphirerapids.so
libggml-cpu-skylakex.so
libggml-cpu-sse42.so
libggml-cpu-x64.so
libggml-cpu-zen4.so
libggml-cuda.so
libggml-rpc.so
libggml.so -> libggml.so.1
libggml.so.1 -> libggml.so.1.3.0
libggml.so.1.3.0
libllama-batched-bench-impl.so
libllama-bench-impl.so
libllama-cli-impl.so
libllama-common.so -> libllama-common.so.1
libllama-common.so.1 -> libllama-common.so.1.2.0
libllama-common.so.1.2.0
libllama-completion-impl.so
libllama-fit-params-impl.so
libllama-perplexity-impl.so
libllama-quantize-impl.so
libllama-server-impl.so
libllama.so -> libllama.so.1
libllama.so.1 -> libllama.so.1.2.0
libllama.so.1.2.0
libmtmd.so -> libmtmd.so.1
libmtmd.so.1 -> libmtmd.so.1.2.0
libmtmd.so.1.2.0
llama
llama-batched-bench
llama-bench
llama-cli
llama-completion
llama-connect
llama-fit-params
llama-gemma3-cli
llama-gguf-split
llama-imatrix
llama-llava-cli
llama-minicpmv-cli
llama-mtmd-cli
llama-mtmd-debug
llama-perplexity
llama-quantize
llama-qwen2vl-cli
llama-results
llama-server
llama-tokenize
llama-tts
~~~

**cudart-llama-b13494-bin-ubuntu-cuda-12.8-x64.tar.gz** · 3 voci · SHA-256 `c772979a0a63b34178b93a1b073ac85d5fd0679f27d05b3a33c021dd42080908`

~~~text
libcublas.so.12
libcublasLt.so.12
libcudart.so.12
~~~

### Windows x64 CUDA 12.4

**llama-b13494-bin-win-cuda-12.4-x64.zip** · 53 voci · SHA-256 `cd37e242e9178fedc64b9f8adf44efa64ff1ff1d6956834aa794ef4afc8d99c8`

~~~text
LICENSE-LLVM-OpenMP
ggml-base.dll
ggml-cpu-alderlake.dll
ggml-cpu-cannonlake.dll
ggml-cpu-cascadelake.dll
ggml-cpu-cooperlake.dll
ggml-cpu-haswell.dll
ggml-cpu-icelake.dll
ggml-cpu-ivybridge.dll
ggml-cpu-piledriver.dll
ggml-cpu-sandybridge.dll
ggml-cpu-sapphirerapids.dll
ggml-cpu-skylakex.dll
ggml-cpu-sse42.dll
ggml-cpu-x64.dll
ggml-cpu-zen4.dll
ggml-cuda.dll
ggml-rpc-server.exe
ggml-rpc.dll
ggml.dll
libomp.dll
llama-batched-bench-impl.dll
llama-batched-bench.exe
llama-bench-impl.dll
llama-bench.exe
llama-cli-impl.dll
llama-cli.exe
llama-common.dll
llama-completion-impl.dll
llama-completion.exe
llama-connect.exe
llama-fit-params-impl.dll
llama-fit-params.exe
llama-gemma3-cli.exe
llama-gguf-split.exe
llama-imatrix.exe
llama-llava-cli.exe
llama-minicpmv-cli.exe
llama-mtmd-cli.exe
llama-mtmd-debug.exe
llama-perplexity-impl.dll
llama-perplexity.exe
llama-quantize-impl.dll
llama-quantize.exe
llama-qwen2vl-cli.exe
llama-results.exe
llama-server-impl.dll
llama-server.exe
llama-tokenize.exe
llama-tts.exe
llama.dll
llama.exe
mtmd.dll
~~~

**cudart-llama-bin-win-cuda-12.4-x64.zip** · 3 voci · SHA-256 `8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6`

~~~text
cublas64_12.dll
cublasLt64_12.dll
cudart64_12.dll
~~~
