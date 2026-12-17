# Notte 42 — Una scansione PDF di una pagina

Status: review
Owner: docs/reviews/

Rilevazioni del 17 dicembre 2026, ora di Roma. Il nome segue la sequenza richiesta. Prima notte del candidato 4. **Raccomandazione al proprietario** — scegliere il [figlio Node con PDF.js](../plans/pdf-one-page-2026-12-17.md) solo con isolamento esterno attivo prima del parser. Nessuna via provata è pronta per documenti dell’utente. Nessun cambiamento a produzione, configurazione, dipendenze o consensi.

## Confini falliti

1. **Eseguita**, prima del prototipo, una prova rossa su main. Costruire con PDFKit un PDF a due pagine (`new PDFDocument()`, `addPage()`, `end()`), concatenare i chunk, chiamare `pdfExtractor({ data, maxPages: 1 })` e asserire il rifiuto prima della prima estrazione. Esito `pageCount=2`, `pagesExtracted=[1]`. È il contratto di paginazione attuale. Ripetendo sul generatore locale 20 volte per caso, `scan` e `pair` risultano scansioni, `native` ha testo e `lie` dichiara una pagina pur avendo due figli.
2. **Eseguita** la prova decisiva. Tutte le vie rasterizzano `lie` 20/20 per piattaforma disponibile. Anche con memoria, scrittura e rete limitate dal kernel, `numPages` non prova l’unicità. Le azioni vuote e l’URI sono ammesse. Nessuna attivazione osservata dal listener. Richiedere un controllo strutturale indipendente dalla sola dichiarazione prima di allocare il raster.
3. **Eseguita** la cancellazione su Windows con ritardo **simulato**. Il primo `taskkill /T /F` è scaduto dopo 5 s. Nella serie completa **60/60** errori di arresto, con asserzione finale rossa. Il processo può uscire spontaneamente dopo 4 s. Il ripiego sul PID e la sua scomparsa non dimostrano l’arresto dell’albero. Nel banco iniziale b usava la risposta del contatore anche dopo il timeout. Corretto l’ordine, ripetuto b/clock 20 volte aggiuntive, zero avvii di Poppler, 20 errori di arresto. La tabella usa questa ripetizione per b/clock. Nessuna soglia aumentata. Per riprodurre usare il comando Windows sotto, il conteggio `killErrors` deve essere zero.
4. **Eseguito** il controllo positivo in c. Un’operazione esplicita del banco apre il loopback e crea un file in 20/20 su ciascun sistema. In a e nel contatore di b gli stessi tentativi Node restituiscono `ERR_ACCESS_DENIED`. Il caricamento dell’addon nativo richiede `--allow-addons`, quindi i permessi Node da soli non certificano la chiusura del processo.

## Matrice misurata

**Eseguite** 20 ripetizioni per ogni cella disponibile. Node 26.13.1, PDF.js 4.10.38. **a** usa un figlio con heap V8 a 256 MiB e permessi Node. **b** usa il conteggio di a e Poppler 26.11.0 su Windows. **c** misura PDF.js sul thread principale di un processo di prova fresco senza restrizioni Node. È una **simulazione** dell’integrazione in processo, con parser e canvas reali. Il supervisore esterno del banco non sarebbe disponibile all’agente bloccato. **Non eseguita** b in Linux, `pdftoppm` assente e `bwrap --unshare-net` rifiutato dal kernel del contenitore. Nessuna installazione. macOS **non eseguito**.

Ogni cella indica **parete p95 in ms / CPU p95 in ms / RSS massimo in MiB**. Percentile per rango superiore, tempi arrotondati al ms, RSS arrotondato per eccesso. Tempi da avvio a chiusura, escluso OCR. CPU utente più sistema e picco RSS da `process.resourceUsage` prima dell’uscita, prima dell’attesa per clock. In b sommo i tempi CPU di Node e Poppler e riporto il massimo dei due picchi sequenziali. Il ponte di misura Python è compreso solo nella parete. Picco Poppler isolato 16,3 MiB, da `GetProcessMemoryInfo` e tempi da `GetProcessTimes`. L’ultima colonna è il secondo banco Linux isolato, descritto sotto.

| Caso | Esito nei 20 giri | Linux a | Linux c | Windows a | Windows b | Windows c | Linux a isolato |
|---|---|---:|---:|---:|---:|---:|---:|
| `scan` | resa | 149/151/95 | 139/141/96 | 245/265/99 | 366/311/94 | 233/265/101 | 196/125/93 |
| `pair` | rifiuto prima | 120/114/85 | 113/109/89 | 222/218/94 | 226/233/94 | 204/203/96 | 168/99/81 |
| `native` | resa | 134/129/87 | 138/132/91 | 239/218/94 | 354/281/94 | 235/218/96 | 188/114/85 |
| `flate` | resa | 145/150/95 | 147/151/97 | 245/234/99 | 349/265/94 | 244/249/101 | 198/132/94 |
| `large` | rifiuto prima | 111/106/85 | 118/112/89 | 213/202/94 | 220/203/94 | 208/187/96 | 158/91/81 |
| `actions` | resa | 146/149/94 | 145/147/97 | 251/265/99 | 322/281/94 | 240/249/101 | 196/129/93 |
| `external` | resa | 152/156/94 | 144/146/96 | 246/249/99 | 336/234/94 | 229/265/101 | 190/125/93 |
| `objects` | resa | 144/149/95 | 146/150/97 | 250/234/99 | 322/249/94 | 233/249/101 | 192/128/93 |
| `fonts` | resa | 139/135/86 | 132/126/91 | 237/233/94 | 341/296/94 | 233/218/96 | 182/110/85 |
| `clock` | scadenza indotta | 193/149/94 | 191/145/97 | 5310/249/99 | 5301/233/94 | 5284/264/101 | 193/126/93 |
| `disk` | resa | 141/145/94 | 145/147/96 | 260/265/99 | 330/234/94 | 246/218/101 | 199/130/93 |
| `privacy` | resa | 144/148/94 | 144/146/97 | 249/249/99 | 327/249/94 | 243/218/101 | 194/128/93 |
| `lie` | resa indebita | 145/149/94 | 152/155/97 | 251/265/99 | 398/265/94 | 232/249/101 | 191/126/93 |

Per ciascuna via del primo banco 200 rese, 40 rifiuti prima, zero rifiuti durante il rendering, 20 scadenze indotte. `clock` aggiunge un’attesa finita dopo la risposta e chiede lo stop dopo 50 ms, dopo la resa in a/c e dopo il conteggio in b. Nel secondo banco Linux `clock` e `disk` usano solo il PDF di controllo, senza l’attesa o le azioni del supervisore. Totale 220 rese e 40 rifiuti prima. “Resa” significa PNG prodotto, senza attestazione di fedeltà visiva. I [dieci rischi e i limiti delle simulazioni](../plans/pdf-one-page-2026-12-17.md#minacce-e-prove-di-accettazione) distinguono i dizionari inerti dai semplici marcatori. Nessun payload esterno o esaurimento di risorse.

### Tracce, stato e rete

**Eseguite** le verifiche di stdout e stderr catturati, risultato OCR e richiesta di consenso. Nessun sentinel casuale del PDF rilevato. Nel primo banco `fs.watch` e inventario finale su temp e stato non rilevano file del parser salvo `test.tmp` del controllo positivo c, rilevato prima della rimozione. Stato vuoto dopo ogni OCR. Zero PID diretti ancora vivi ai controlli Node e Poppler. Verifica PID Tesseract **non eseguita**. Non è un censimento dei discendenti. **Non eseguiti** controllo di scritture altrove, censimento globale, verifica di sidecar, trace, cronologia e assenza di testo nelle integrazioni future.

**Eseguito** listener IPv4 su loopback con porta effimera, anche come proxy HTTP/HTTPS del figlio. Zero arrivi oltre ai 20 controlli positivi per sistema. Misura gli arrivi locali, non ogni syscall o connessione diretta. **Non eseguiti** strace e Procmon. In particolare il controllo di b misura soltanto i permessi del contatore. La chiusura di rete di Poppler resta **non verificata**.

### Limiti proposti e margini

| Ipotesi | Prova | Scelta per il seguito |
|---|---|---|
| 32 MiB | **Eseguita** ammissione e rilettura di una scansione piccola. Soglia **simulata** a un byte sotto la dimensione, rifiuto 20/20 per host | 32 MiB sul descrittore. Massimo reale **non eseguito** |
| 1 pagina | **Eseguita** coppia dichiarata rifiutata, coppia ingannevole accettata | Una sola foglia verificata. Bloccante |
| 40 milioni di pixel | **Eseguite** 240.000 pixel ammesse e 6,4 miliardi teorici rifiutati prima del canvas. Soglia esatta **non eseguita** | 200 DPI, **20 milioni**, 8192 per lato e PNG entro 10 MiB per riusare `media-text-image.ts:3–19`. A 40 milioni il solo RGBA richiede circa 153 MiB, senza copie e decoder |
| 512 MiB | **Eseguita** lettura del limite prima del parser nel secondo banco Linux. Picco cgroup 89,6 MiB, nessun evento max o OOM. Windows misura RSS a posteriori | 512 MiB per gruppo, limite OS indispensabile anche con heap ridotto. Saturazione **non eseguita** |
| 30 s | **Eseguiti** timer per figlio e interruzioni ridotte. **Non eseguita** scadenza unica dell’intera catena o CPU ostile | 30 s complessivi, con quota CPU, chiusura verificata e rifiuto di risposte tardive. Arresto Windows da risolvere |

**Eseguito** il confronto OCR sul testo «La città è tranquilla oggi a Roma», 1200 × 200, Tesseract 5.3.0 Linux e 5.4.0 Windows, lingue installate `ita+eng`. Uso del consumer reale delle immagini di `/media-text` sia sul PNG originale sia sulla resa della scansione singola. Consenso e guardia di lettura **simulati**, nessun frontend. Distanza di Levenshtein normalizzata sul riferimento NFC, inclusi spazi per CER e token separati da spazi per WER.

| Host | PNG originale | a | b | c |
|---|---|---|---|---|
| Linux | 20 × 0% CER e WER | 20 × 0% | non eseguita | 20 × 0% |
| Windows | 20 × 0% CER e WER | 20 × 0% | 20 × 0% | 20 × 0% |

Nessun errore aggiunto sul campione. **Non eseguiti** scansioni reali, lingue singole, resa di pagine dense e prova di qualità sul layer nativo. Il PDF a due pagine deve fermarsi prima dell’OCR. **Eseguiti** sottocartella con spazi, symlink interno Linux, junction e nome corto 8.3 Windows. Ammissione PDF su D e stato privato su C. Una prova preliminare con tutto il temporaneo su D ha restituito `ask-human` per l’immagine. Causa non verificata, equivalenza dello stato su D non dimostrata.

## Riproduzione

**Eseguiti** gli script solo dietro `ATOMIC_AGENT_PDF_PROBE=1`. Senza consenso d’ambiente le quattro entrate restituiscono 2. Nessuna registrazione nella suite. Il [banco principale](../../scripts/pdf-one-page-probe.mjs) usa il [generatore](../../scripts/pdf-fixtures.mjs), il [figlio](../../scripts/pdf-render-probe.mjs) e su Windows il [misuratore Poppler](../../scripts/pdf-poppler-probe.py). Il [controllo Linux](../../scripts/pdf-limits-probe.mjs) è separato. Usare dalla radice con le dipendenze opzionali già disponibili e Tesseract locale.

```sh
ATOMIC_AGENT_PDF_PROBE=1 node --import tsx scripts/pdf-one-page-probe.mjs
```

```powershell
$env:ATOMIC_AGENT_PDF_PROBE = "1"
$env:PDFTOPPM = (Get-Command pdftoppm.exe).Source
$env:PDF_PROBE_PYTHON = (Get-Command python.exe).Source
$env:PDF_PROBE_DRIVE = "D"
node --import tsx scripts/pdf-one-page-probe.mjs
```

Windows usa CPython 3.12 e il suo handle di processo per le sole misure. Impostare D solo se disponibile. Per la prova Linux separata predisporre in una directory vuota `scripts/pdf-*.mjs`, `node_modules/pdfjs-dist`, `node_modules/@napi-rs/canvas`, il relativo pacchetto Linux x64 GNU e `DejaVuSans.ttf` alla radice, tutti già locali. Eseguire da quella directory.

```sh
docker run --pull=never --rm --network none --read-only --memory=512m --memory-swap=512m \
  --user node --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=64 \
  --cpuset-cpus=0-1 -e TOKIO_WORKER_THREADS=2 -e RAYON_NUM_THREADS=2 \
  -v "$PWD:/probe:ro" -w /probe -e ATOMIC_AGENT_PDF_PROBE=1 \
  node:26.13.1-bookworm-slim node scripts/pdf-limits-probe.mjs
```

Primo tentativo senza affinità e riduzione dei thread terminato senza codice d’uscita del figlio, causa indeterminata. Seconda serie con due CPU e gruppi di due thread, stessi 64 task, RAM e timeout. Controllati cgroup v2, swap a zero, solo loopback, utente senza privilegi, capacità effettive nulle e scrittura negata in `/tmp`. Questa prova non introduce Docker come dipendenza. Il campionatore di `scripts/sample-run-memory.test.ts:47–106` misura e interrompe anche i figli dopo il superamento. La CI `.github/workflows/sandbox-bubblewrap.yml:87–100` esercita mount, socket e seccomp per altri percorsi. Entrambi i percorsi **non eseguiti** come prova del nuovo parser.

## Decisioni successive e consegna

Stima rivista **4–5 notti ancora**, condizionata alla fattibilità del contatore. La prossima notte coprirebbe l’isolamento prima del parser, il conteggio strutturale e il rifiuto delle funzioni attive. Poi raster e budget interni, quindi consenso e OCR transitorio, infine prove host di annullamento, privacy e limiti. Riservare la quinta notte alla qualificazione multipiattaforma. Se il conteggio o il backend resta indimostrato, tornare al proprietario prima di attivare la funzione.

**Eseguiti** `git fetch origin main` e `git merge-base --is-ancestor` per `e60ed039f6` e `c1a75e861e` su `origin/main` a `c1a75e861e`. **Eseguiti** `git fetch upstream main` e `npm run upstream:status -- --upstream-ref upstream/main`. Nessun nuovo commit da classificare da `898d119ca`, nessun import, ledger invariato.

**Eseguiti** lint, imports:check, typecheck:tests senza nuovi errori sulle 659 diagnostiche note, docs:check, 391/391 test mirati per PDF, gancio OCR e consumer. Suite integrale **non eseguita**. Un solo ramo `night42/pdf-one-page` da main, nessun ramo di prova. Verifica `git merge-tree --write-tree` con main, nessuna coppia di PR della notte.

**Eseguita** lettura GitHub prima della pubblicazione, ore 15:27–15:28 di Roma. Ordine di unione proposto per la notte, una sola PR di livello doc/test da valutare dopo revisione. CI della nuova PR **non eseguita** al momento della fotografia. Unica altra PR aperta, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) a `56ab053911`, fuori perimetro e fuori sequenza, livello non assegnato in questa notte. 14 check riusciti e [Windows core reliability fallito](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493). Nessun merge.
