# Notte 52 · Visione locale su richiesta

Status: review
Owner: docs/reviews/

**Eseguiti** il 20 dicembre 2026 a Roma `git fetch origin main` e i due `git merge-base --is-ancestor`. La base `5a236251ad` contiene `94375bffba` e `5a236251ad`. Il nome continua la [sequenza dei rapporti](upstream-import-2027-01-24.md). OCR rimane predefinito. Il comando usa un processo separato solo con `--engine vision`. Nessuna modifica a `vision.describe` o alla gestione della chat.

## A · Lancio e identità

**Eseguita** la verifica SHA-256 dei quattro archivi già disponibili sul banco contro i digest dell’[API ufficiale](https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/b13494) della [release b13494](https://github.com/ggml-org/llama.cpp/releases/tag/b13494). Calcolo sui membri regolari degli archivi, poi riscontro con i file di prova.

| Archivio | SHA-256 |
|---|---|
| llama-b13494-bin-ubuntu-cuda-12.8-x64.tar.gz | `61188948e25ae88fb22334c82de41ef35598121f562ccccae15a93f0f92a5b4f` |
| cudart-llama-b13494-bin-ubuntu-cuda-12.8-x64.tar.gz | `c772979a0a63b34178b93a1b073ac85d5fd0679f27d05b3a33c021dd42080908` |
| llama-b13494-bin-win-cuda-12.4-x64.zip | `cd37e242e9178fedc64b9f8adf44efa64ff1ff1d6956834aa794ef4afc8d99c8` |
| cudart-llama-bin-win-cuda-12.4-x64.zip | `8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6` |

Si installano in `vision/b13494` solo i file elencati più il server della notte 51. `llama-server` ha digest `bdfb0e90cc5e2994cbff57e696be571bb6059cc83145e8cc63fdf6ea4f0facf5` e `llama-server.exe` ha digest `b714cd757417b45d1a1f000fdf5846e8a6db426705e8de958c96209d78ceb743`. Elenco conservativo di librerie caricabili, comprese le varianti CPU e RPC. La selezione effettiva dipende dalla macchina. **Non eseguito** un censimento dei moduli mappati su ogni CPU. Escluse le implementazioni di altri comandi. Su Ubuntu copiare i file regolari `libggml{,-base}.so.1.3.0` e `lib{llama,llama-common,mtmd}.so.1.2.0` sotto i nomi `.so.1` della tabella, senza gli alias simbolici. La directory è esclusiva, anche un file di contorno in più la rende non ammessa.

### Ubuntu x64 CUDA 12.8

| File nella cartella dedicata | SHA-256 |
|---|---|
| `libcublas.so.12` | `18a5df540d156e9aff0363776fefab7884b614f122847b51c3eb1da772048e5c` |
| `libcublasLt.so.12` | `974927b9af78cadc0412ea3ab296da791af02c2dd0de5a35b5f0fbb8dc5d0a4d` |
| `libcudart.so.12` | `c3a75b33af334a3486d197dbd1584a2985183ba4688d237a2be5f2f679329920` |
| `libggml-base.so.1` | `2d8f442ae1ef15cc82cbcfef48f2ee93a5c4a3439433a09fb1d721e84042264d` |
| `libggml-cpu-alderlake.so` | `3485723a56291935396bd96cabacdcec25102b2df508c100872b174cebb8bd35` |
| `libggml-cpu-cannonlake.so` | `0b390e3a3c2edce686d86d647e729def21f60bdebe14c1e82cb40ae69be4c153` |
| `libggml-cpu-cascadelake.so` | `b344d85373a14bb1b7e45c13c755c8020353bbdd42891c9d0df15d2b15369159` |
| `libggml-cpu-cooperlake.so` | `9020f3faec8256142cf521a0680f9a616bc030f3965751228417087ec0434755` |
| `libggml-cpu-haswell.so` | `896f7f996290ba6803e848f0986f1760bd3e860ba2a60cb1c0a4861a8e6f8f29` |
| `libggml-cpu-icelake.so` | `cd044450c80acb5dcc9253a0bff0f014ac7ff220ad969f7f009e8d5cf37baecf` |
| `libggml-cpu-ivybridge.so` | `68ad1488dfea271f89acb9fbb975dcd54f367281e66fe7874fa18d99369b3e1c` |
| `libggml-cpu-piledriver.so` | `e4533a22b50b59ff104cb00579675b3f6ed85e1e27a20e35a59bc8e200f07454` |
| `libggml-cpu-sandybridge.so` | `772e51243c4040d6e5fc74fba558750af0555cfccb6ac92fd6672fc76120e7d3` |
| `libggml-cpu-sapphirerapids.so` | `5999487181de639217594ed12e7f95fb506f9c8779cf1546d9bb827bf7de5966` |
| `libggml-cpu-skylakex.so` | `59929862bee80e3e3036eb0483c10e3d6e60567f7b65f6b6e9ffe69ed95b8aa8` |
| `libggml-cpu-sse42.so` | `1d66f36155e1831d7df7691407adb8ec6c581d74727e2d8744b29952de986d4d` |
| `libggml-cpu-x64.so` | `5b8d918b2dabd9b6f44713145d22dfacc64db5207ae48574442d012e193bba88` |
| `libggml-cpu-zen4.so` | `61981095f118fa1b65b30ef71e1321fd83f7e89b75a1ae91da802980e09c39c3` |
| `libggml-cuda.so` | `99bb727a1eea5feb64feb727f9f1b555e3e1d47fbd0d92de0b2af908ab34c115` |
| `libggml-rpc.so` | `f0a20c32f8d88b6636eae34dee618e386223319f1a4001fc319a9f01fdef22b8` |
| `libggml.so.1` | `9793733fafb658222f073e551128f2f5b5862070f063fcb401f4c2e5421cf108` |
| `libllama-common.so.1` | `41872fd007579b2e05a21260bd7434ecc0f43fa3ec3091f45e4e2df39b5e156b` |
| `libllama-server-impl.so` | `b9dba7c4ed20c75484e995973821a75e9d912c75e2d6f75ee532817264f89606` |
| `libllama.so.1` | `6ad647b40951a5bdf47d1bc2b1f2c9f9e767ffe055f4798e1a5d9198cc66126a` |
| `libmtmd.so.1` | `ec93808ee0215f3a15e8aa30a815a9a829e4da5989080b7b431dbb454f5616b5` |

### Windows x64 CUDA 12.4

| File nella cartella dedicata | SHA-256 |
|---|---|
| `cublas64_12.dll` | `e40202fe4223c1cd2d2dce7beec59e1ed61c7801bd827309183be9b50e358f4c` |
| `cublasLt64_12.dll` | `2a896460bef60ed57ef32b0875812f355a6984e671d638bb632f5e8c1d7a831f` |
| `cudart64_12.dll` | `d28e42265da7462162a54da6b7a99ea4fa2caf8139d862bb500db875d0b32dfc` |
| `ggml-base.dll` | `6101e831e01acdc7a85f28fde632290602d1c682fb7b9d407ffc4f32bdd2fefd` |
| `ggml-cpu-alderlake.dll` | `ea07624779eafc5d992b3cc09cc55ce64f545b8b36af862c5be148684e967ace` |
| `ggml-cpu-cannonlake.dll` | `c7210c4d162285d7f1bfb2612f21849ee8136ad286afa8404ad2c3f14c640374` |
| `ggml-cpu-cascadelake.dll` | `5269f1b1661702ccc246b722e2d9849b4991fd10191cae40be34ff800c7e2d68` |
| `ggml-cpu-cooperlake.dll` | `9029c3921f67287d2b191f2ca3fc06f62056b527dae663d6aaa96e960305a1b5` |
| `ggml-cpu-haswell.dll` | `9eb4433412f66d6afc4ccbac7be02b18c9d5b1fc103a69019110511fe500e3a7` |
| `ggml-cpu-icelake.dll` | `4aeeee34caaaa208a57d1235660c37714941cdc1a2c15b122560f5a23a0c85db` |
| `ggml-cpu-ivybridge.dll` | `aa1bbff9f98ac0ba2b78066c4a109922536531511ce1386464ca313b8f402b55` |
| `ggml-cpu-piledriver.dll` | `8eec469039929741d42be562de04430c07f727b28345390950a847b1f3168420` |
| `ggml-cpu-sandybridge.dll` | `f416fa3d0f99b2948e1fe0d0aeb4b94746f69900994c69e04774252786ac0204` |
| `ggml-cpu-sapphirerapids.dll` | `a2a0c23a55a7fa34d14f01e1507d055f506744cd5dfb92e230f9af8275fa76c1` |
| `ggml-cpu-skylakex.dll` | `9606e42ed76d5cf470932bcf6d8a8b857046068be746829e8234cecefb3e2346` |
| `ggml-cpu-sse42.dll` | `f517ce22bce69011f44182133aa00237ca3e9812c8e6700a2a2c6628ddeac2fe` |
| `ggml-cpu-x64.dll` | `3559483e736a19e1b5ace6920041ac24f8a442c89e2239133c9e5d545925bf7a` |
| `ggml-cpu-zen4.dll` | `32387a9d13c3be363238145b73803024e399227da151daaeb519b36c3adc998e` |
| `ggml-cuda.dll` | `6d2cc68447adef5050399ebd3e558349886f4c49778d22b192bac96b33737393` |
| `ggml-rpc.dll` | `f344ac2d41b2e2220b564361ac56651b312f52ae12542cd5969ecb68d770aa0c` |
| `ggml.dll` | `4c5c05f5a6182753fa0758b89b9396cc89877aa7fc5f1cce2322b67ecb91310c` |
| `libomp.dll` | `1e4222f195d84e7355109d778e751dfe3c085e42c947f7fe3d7853181329dd40` |
| `llama-common.dll` | `021c80605d734d359ed1f75b221a4bab62f4ecb0747b7634cd11a60da5a104e1` |
| `llama-server-impl.dll` | `97ad01b2e2a49758edaa405e858d03426d8b3003c11682bb132408018be71b5e` |
| `llama.dll` | `7b9f17d1c4c14f1266b5118bf4f3413c65adff461ffa375599fb2a405dd55bc3` |
| `mtmd.dll` | `0fbdc041237ae070987f9b39a9ca67308f2c040bb058d1116f9414ef0e190314` |

### Limiti e verifiche

Prima del lancio si ripetono inventario e confronto di dispositivo, inode, dimensione, ctime e mtime. Su Windows la sola condivisione di lettura dura fino a `/props` anche per pesi, proiettore e librerie. Su Linux serve `/usr/bin/setpriv` di util-linux. Le directory canoniche fino alla radice dei modelli devono appartenere all’utente e vietare la scrittura a gruppo e altri. Con file esterni alla radice il controllo sale fino alla radice del filesystem. Resta una finestra di sostituzione per lo stesso utente, specie dopo l’ultimo controllo di un antenato. Driver, librerie di sistema e contenuto della VRAM rimangono fuori dall’attestazione.

**Simulati** su main 16 fallimenti e 3 successi nei test di host e manifesto prima del codice. Parte dei rossi riguarda funzioni ancora assenti. Sul ramo 76 verdi del backend. La tabella TCP senza peer restituisce una prova mancante, il secondo controllo riesce entro gli stessi 3 s. PID discordante immediatamente rifiutato. Nel primo test combinato il secondo avvio riutilizzava il figlio simulato già morto. Ripristinata la fixture tra i due casi.

**Simulate** sei mutazioni separate, tutte rilevate. Saltare l’hash di una libreria, permettere un file extra, ereditare la lettura stderr, restituire zero al primo tentativo, segnalare un gruppo già raccolto e scrivere SystemRoot assente hanno provocato rispettivamente 1, 4, 1, 1, 2 e 1 fallimenti.

**Eseguite** 20 prove native Windows con un secondo figlio mentre il primo è attivo. **Eseguiti** con `ATOMIC_AGENT_VISION_E2E=1` su RTX 4070 Ti SUPER, Node 26.13.1, Linux Docker senza rete e Windows nativo, 20 giri per host sul backend. Su ciascuno p01 e two esatti 20/20, bianco vuoto 20/20, hash di risposta invariati. Inizialmente un manifesto diverso ha fermato la prova Windows. Con il manifesto corretto la scansione dei temporanei ha rilevato il prompt nel codice compilato da tsx. Ripetizione con `TSX_DISABLE_CACHE=1` e temporanei nuovi, scansione invariata. Le serie dei due sistemi si sono in parte sovrapposte sulla stessa scheda.

## B · Comando, consenso e allegato

Il [piano](../plans/local-vision-2026-12-19.md) passa a integrazione 2/3. Chiave opzionale `tools.mediaText.vision` con `modelPath` e `mmprojPath`. I percorsi rimangono nel processo ospite. Il riferimento generato delle impostazioni registra i due campi senza valori predefiniti. Nessun download o nuova dipendenza di produzione.

Il consenso precede la lettura e l’avvio. L’avviso sulla possibile riduzione è condizionale e compare sempre, perché le dimensioni in pixel richiedono i byte. Un’unica scadenza assoluta di 60 s include caricamento, riduzione, inferenza, chiusura e controllo. Il decodificatore facoltativo già presente tramite pdfjs-dist ricodifica solo pixel su fondo bianco. Si conservano solo IHDR, IDAT e IEND. Si rifiutano anche i dati dopo la fine dell’immagine primaria. Tesseract riceve l’originale ammesso via stdin, entro 30 s residui al massimo. Le sequenze decimali sono confrontate in ordine senza normalizzare duplicati o zeri iniziali. Nessuna correzione automatica.

Vista e anteprima ripetono le avvertenze. Il comando maschera l’intero testo prima di scegliere le righe complete entro 16 KiB. Ogni riga è marcata come dato. `attach` prepara l’allegato esclusivamente per una trascrizione completa. `detach` ed Esc lo eliminano. Solo un successivo invio esplicito può portarlo al provider.

**Simulati** prima del codice su main 25 test rossi, 436 verdi e una raccolta fallita per modulo assente. I test di regressione che già passavano proteggono il percorso predefinito. Coperti sintassi, configurazione, singolo consenso, letture e processi contati, sottocartella, spazi, link, D e alias 8.3, 8 MiB + 1, 2557 × 4693, animazione, doppio JPEG, EXIF, riduzione, cifre, marcatore, errori, scadenza, avvisi, controlli terminale, segreto e confini UTF-8. **Simulati** trace, sidecar, salvataggio, memoria, cronologia e console, successo, errore e annullamento. Nessuna attestazione di privacy completa su host reale.

**Simulate** undici mutazioni separate, tutte rilevate.

| Modifica | Test falliti |
|---|---:|
| OCR di ripiego su rifiuto | 8 |
| Visione implicita | 1 |
| Lettura anticipata | 11 |
| Lingua accettata con visione | 1 |
| Ritorno dei byte originali con EXIF | 2 |
| Cifre nell’avviso | 1 |
| OCR mancante trattato come rifiuto | 2 |
| Anteprima senza avvertenze | 1 |
| Risultato troncato promosso a completo | 1 |
| Chiusura omessa | 7 |
| Allegato anche su risultato da rivedere | 1 |

### Verifica di fumo eseguita

Banco con opt-in esplicito. Dal dispatcher slash al consumer runtime con guardia di lettura, conferma automatizzata del solo file di prova e processi reali. **Non eseguito** l’uso manuale della TUI. Corpus e riferimenti della [notte 48](upstream-import-2027-01-21.md). Il comando controlla il marcatore, senza confrontare la trascrizione con il riferimento durante l’inferenza. Le prove confrontano dopo la chiusura lettere e cifre normalizzate.

| Caso | Linux GPU | Windows GPU |
|---|---|---|
| p01 | 5/5 esatto | 5/5 esatto |
| two | 5/5 esatto | 5/5 esatto |
| Bianco | 5/5 da rivedere, vuoto | 5/5 da rivedere, vuoto |
| Annullamento 500 ms dopo POST su scan1 | 5/5 senza testo | 5/5 senza testo |
| Chat attiva e VRAM occupata | 5/5 limits, zero POST | 5/5 limits, zero POST |

**Eseguita** prima la prova a contesto 196608, trascrizione riuscita su entrambi. Nel primo allestimento il riuso dello stato Core Windows e il percorso assoluto del vecchio banco Linux hanno fermato l’avvio. Ripetizione su copie isolate. A 262144 su Windows con 1932 MiB liberi la trascrizione è ancora riuscita. Il solo errore di allocazione non garantisce il rifiuto. **Simulato** su main il caso di memoria insufficiente, 1 rosso e 49 verdi prima della correzione. Aggiunto controllo tramite [NVML](https://docs.nvidia.com/deploy/nvml-api/latest/api/structnvmlMemory__t.html) della memoria fisica libera se la scheda è unica e la misura disponibile. Soglia minima pari alla somma delle dimensioni dei due file verificati, 2951255968 byte. Non garantisce lo spazio necessario per l’inferenza. Restano i controlli nativi con più schede o lettura indisponibile. **Eseguiti** poi cinque rifiuti per sistema a 262144, chat di prova interrogata prima e dopo con stesso PID, 59 su Linux e 996424 su Windows.

### Riproduzione e limiti

**Eseguiti** i controlli di area. Nel sandbox Windows il caso `holds an otherwise automatic shell call` in `src/runtime/media-text-turn.test.ts:140` scade a 15000 ms su B e sulla base. Riprodurre con `node node_modules/vitest/vitest.mjs run src/config/media-text-config.test.ts src/config/config-shape.test.ts src/runtime/media-text src/tui/media-text src/tools/os/media-text src/runtime/message-origin-inventory`. Fuori sandbox il file passa 9/9. Serie mirata con riferimento impostazioni 631 verdi e 324 casi nativi non attivati. **Simulati** dopo gli ultimi interventi 50 verdi della trascrizione e 377 verdi di consumer e ricodifica. Nessuna soglia o esclusione modificata.

**Eseguita** la diagnosi della [prima build senza canvas](https://github.com/Edo771977/Atomic-Agent/actions/runs/50597176675/job/156123736907) su `070655a473`. L’import letterale richiedeva i tipi anche nell’installazione ridotta. Corretto il caricamento facoltativo e isolata la sua interfaccia. **Eseguiti** compilazione di produzione e 377 test su copia Linux senza canvas. **Eseguiti** su Windows 20 giri di ricodifica in memoria di JPEG da 13 e 1601 pixel con sentinel EXIF, ridotti rispettivamente a 13 e 1600 senza sentinel. **Eseguita** la serie mirata finale sul ramo B, 634 verdi e 324 casi dietro variabile non attivati.

**Eseguita** anche la composizione A + B con `git merge-tree --write-tree` a `b1d60540ac` e `a0de17c9f1`, prima della correzione del caricamento facoltativo. 546 test verdi, 41 dietro variabile. Cinque giri aggiuntivi su ciascun sistema per foto, layout, bianco e annullamento tramite `node --import tsx scripts/vision-probe/command-smoke.mts` con `ATOMIC_AGENT_VISION_E2E=1`. La variante `limits` richiede una chat di prova già attiva. Le misure di pressione della tabella usano il banco separato che avvia e interroga Core. Dopo la correzione del codec, **eseguita** una nuova composizione di `b1d60540ac` e `2a7e433db1`, albero `f1127e21a7`. Passati 555 test mirati, 41 dietro variabile non attivati. **Eseguiti** altri cinque giri ordinari per sistema su Windows e Linux GPU, tutti superati. Il controllo della memoria con chat attiva rimane quello della tabella, eseguito prima del caricamento del codec.

## C · Upstream

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## D · Consegna

**Non eseguiti** la suite locale integrale, la matrice completa dal terminale e i controlli di persistenza dopo riavvio. Notte 53 per casi multilingue e ostili, installazioni senza codec, più GPU, cronologia, log, trace, sidecar, riavvio, controllo dei residui e documentazione utente.

### PR e CI

**Eseguiti** lint, imports:check, typecheck:tests e docs:check su A, B e D. 659 diagnostiche note e nessuna nuova. Su B anche imports:self-test con 251 fixture. Rami `n52-host`, `n52-command` e `n52-report` direttamente da `origin/main`. Nessun ramo di prova. **Eseguiti** controlli `git merge-tree --write-tree` contro main e a coppie senza conflitti. Nessuna PR unita.

**Eseguita** lettura della CI GitHub alle 08:47:59 del 20 dicembre 2026, ora di Roma, dopo il primo push di D. I controlli senza esito comprendono coda ed esecuzione. La CI è ancora in corso.

| Ordine | PR e livello | Stato al controllo |
|---|---|---|
| 1 | [#647](https://github.com/Edo771977/Atomic-Agent/pull/647) [sicurezza] `b1d60540ac` | 11 successi e 10 senza esito |
| 2 | [#648](https://github.com/Edo771977/Atomic-Agent/pull/648) [sicurezza] `2a7e433db1` | 12 successi, incluso test (no canvas), 11 senza esito e 1 saltato da GitHub |
| 3 | [#649](https://github.com/Edo771977/Atomic-Agent/pull/649) [doc/test] `e94cfb1bab` | 5 successi e 11 senza esito |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) preesistente, invariata | 14 successi, Windows core reliability fallito |
