# OCR locale di una scansione PDF di una pagina

Status: sospeso
Owner: docs/plans/

**Sospeso il 17 dicembre 2026 per decisione del proprietario.** Per riprendere servono una prova della pagina singola senza riparazioni e un arresto qualificato su Windows. Nel frattempo esportare manualmente la pagina come immagine e usare `/media-text`.

17 dicembre 2026 · candidato 4. **Il proprietario ha scelto (a)**, un figlio Node con PDF.js e isolamento del sistema operativo prima della prima lettura del parser. Nessun ripiego su Poppler o sul processo dell’agente. PDF resta spento e scollegato da `/media-text`.

## Condizioni per riprendere dopo la notte 43

1. **Conteggio bloccato.** Prova simulata con fixture locali sulla versione 4.10.38. Anche con `stopAtErrors`, due figli con `/Count 1` appaiono come una pagina e un xref errato viene ricostruito. Il worker distribuito tiene privati manager e XRef. Serve una decisione del proprietario su una build verificabile che esponga l’albero originale, impedisca il recupero e consenta di limitare l’espansione prima della lettura. Nessuna modifica al parser.
2. **Arresto ancora da dimostrare.** Prova eseguita su Windows con figli di prova. Anche senza discendenti `taskkill` supera i 5 s. Al riavvio del lavoro riusare il [Job Object esistente](../../src/sandbox/tool-windows-job-api.ts) fin dalla creazione e verificare zero processi attivi. Prove del figlio PDF confinato non eseguite su alcuna piattaforma. Nessun backend abilitato.

Il [rapporto della notte 43](../reviews/upstream-import-2027-01-16.md) contiene la riproduzione e i criteri di riapertura. Le misure e le alternative sotto documentano lo studio della [notte 42](../reviews/upstream-import-2027-01-15.md).

## Stato verificato sul fork

**Eseguita** la lettura del codice a `c1a75e861e`. I riferimenti seguenti sono relativi a `src/tools/os/` salvo diversa indicazione.

- `read-document/read-document.ts:14,46–69,128–145,167–192,395–396` verifica un file regolare e risolve il formato. Per un PDF ordinario legge tutto con `readFile`. Il limite d’ingresso di 32 MiB delle righe 52–54 e 91–117 riguarda MSG. `maxBytes` tronca il risultato dopo l’estrazione, con 5 MiB predefiniti (`read-document/extractors/extractor-types.ts:35`). `maxPages` vale 50 per default, è sostituibile e limita le pagine elaborate. Nessun tetto PDF dedicato a byte in ingresso, RSS, CPU o tempo in questo percorso.
- In `read-document/extractors/pdf-extractor.ts:32–80,111–134,138–177,275–281` la build legacy di `pdfjs-dist` riceve una copia `Uint8Array`. Il worker caricato sul thread principale usa lo stesso processo e i suoi privilegi. `disableFontFace: true`, `useSystemFonts: false`, `isEvalSupported: false` e `verbosity: 0` limitano i comportamenti della libreria. Non revocano al processo accesso a filesystem, rete o generazione di codice. Il chiamante passa dati locali senza URL, non apre un visualizzatore né invoca azioni PDF. I font incorporati restano input del parser. Il canvas nativo è opzionale e assente dal pacchetto SEA descritto alle righe 180–195.
- `numPages` e intervallo selezionano le pagine. `getTextContent` alimenta la ricostruzione dell’ordine e delle tabelle, con ripiego sull’ordine del flusso. Il codice raccoglie anche messaggi di errore per pagina e tenta `destroy()`. `extractors/scan-detection.ts:18,47–78,90–103,117–132` sotto `read-document/` conta i caratteri senza spaziature. Sotto 16 considera il testo insufficiente. Gli stati `ok`, `partial` e `scanned` riguardano il campione letto. `renderPdfPages` unisce stringhe e separatori. Per una scansione antepone l’avviso che suggerisce anche `pdftoppm -png -r 150`. Non rasterizza.
- `read-document/extractors/ocr-engine.ts:65–101` prevede un motore iniettato e le lingue predefinite rus ed eng. `pdfExtractor` viene creato senza motore. Il gancio riceverebbe anche il percorso e restituirebbe testo nel risultato del tool. Per l’OCR privato serve il percorso transitorio di `/media-text`.

## Contratto proposto per la v1

**Non eseguita** l’integrazione. Il comando è `/media-text [--lang X] <file.pdf>`. Si applicano il [perimetro del fork](../user/fork-scope.md) e le [regole delle immagini](../user/local-opt-in-tools.md#trascrivere-un-file-audio). Nessun indice, recupero esterno, invio automatico o installazione.

1. Prima di leggere i byte, controllare nome relativo, caratteri ingannevoli, radici lessicali e reali, input protetti, file regolare a collegamento unico e identità dei genitori. Verificare disponibilità di backend, canvas e binario da percorsi fidati. `media-text/media-text-admission.ts:42–116`, `media-text/media-text-consumer.ts:73–85,99–162` e `src/runtime/media-text-consumer.ts:22–39`. Mostrare file, byte, lingua, elaborazione isolata e limiti. Un solo consenso, valido una volta per quel file e quell’OCR. Rifiuto o scadenza chiudono la richiesta senza parser.
2. Ricontrollare dopo l’assenso e sul descrittore prima e dopo la lettura, con tetto di 32 MiB e controllo di crescita. Passare soltanto quei byte su pipe. Preparare prima del parser un processo senza rete, senza scritture persistenti e senza lettura del progetto, dello stato o della home. Rendere leggibili solo runtime e risorse fissate. Ambiente minimo, niente preload, debug, core dump o credenziali. Il supervisore esterno applica limiti di memoria, CPU, tempo e discendenti. Interrompere tutto su annullamento, EOF, errore o superamento.
3. Dentro il confine, prima di decodificare immagini o creare il canvas, risolvere catalogo, xref e albero delle pagine con budget di byte espansi, oggetti e profondità. Anche la lettura di questi metadati può richiedere decompressione. Visitare tutti i figli raggiungibili fino alla seconda foglia, verificare tipi, riferimenti, genitori e conteggi a ogni livello. Rifiutare cicli, ambiguità, recupero permissivo e discrepanze. `numPages`, `getPage(1)` e la ricerca testuale di `/Count` non bastano. Se la versione bloccata non espone prove sufficienti, fermare la v1 e riportare la lacuna al proprietario. Con più pagine il messaggio fisso è **«Scegli un PDF di una sola pagina.»**
4. Accettare una sola pagina statica. Escludere cifratura anche senza richiesta di password, moduli, XFA, allegati, azioni, riferimenti esterni, selezione di pagina e pagine ulteriori. Convalidare box ereditati, rotazione e `UserUnit` finiti e positivi, poi arrotondare per eccesso le dimensioni a 200 DPI. Applicare limite per lato, prodotto e immagini interne prima di allocare. Nessuna riduzione silenziosa della risoluzione. Un solo PNG, lunghezza e dimensioni ricontrollate dal padre. Niente JSON arbitrario dal parser.
5. Riutilizzare Tesseract locale con lingua esplicita verificata o ita+eng secondo inventario. `media-text/media-text-admission.ts:121–165` convalida `TESSDATA_PREFIX` e i file lingua fuori dalle aree protette. `media-text/media-text-consumer.ts:207–258,286–312` usa directory privata, inventario, ambiente ridotto e pulizia. `media-text/media-text-process.ts:7–55` limita la cattura a 1 MiB e arresta gruppo POSIX o albero Windows. Un unico budget di 30 s dopo il consenso comprende parser, raster e OCR. Nessun testo parziale per timeout.
6. Mascherare segreti, controlli e marcatori, incorniciare il testo come non fidato entro 16 KiB (`src/runtime/media-text-consumer.ts:74–83` e `media-text/media-text-consumer.ts:51,86–97`). Solo vista transitoria. `/media-text attach` separato, revocabile, invio soltanto con il messaggio esplicito. Nessuna copia in sidecar, cronologia tecnica, trace o log. Errori fissi e `ask-human` permettono di scegliere un altro file, esportare un’immagine statica o riprovare con un backend verificato.

**Opzione successiva, non eseguita.** Il layer nativo evita alcuni errori OCR e preserva caratteri esatti, ma può contenere testo invisibile o diverso dai pixel. In v1 rasterizzare sempre la pagina ammessa. In seguito proporre una scelta esplicita «Mostra testo incorporato» con provenienza distinta, stesso isolamento e nessuna sostituzione o fusione automatica.

## Alternative

| Via | Confine e rischio residuo | Linux | Windows | macOS | Dipendenze, peso e manutenzione |
|---|---|---|---|---|---|
| **a** PDF.js in figlio | Heap V8 limitato, permessi Node, timer e arresto esterni. Addon e memoria nativa richiedono anche isolamento OS | Namespace, seccomp e cgroup da provare insieme | Job per limiti e discendenti, AppContainer senza capacità da qualificare | Profilo dedicato da provare anche sul loopback | Parser già presente, canvas opzionale per ABI e piattaforma. Servono distribuzione del figlio, risorse fidate e aggiornamento coordinato |
| **b** Poppler opzionale | Binario nativo come Tesseract, ingresso e uscita su pipe. Serve un contatore affidabile prima di `pdftoppm`. Due parser possono interpretare diversamente il file | Bubblewrap dove attestato | Eseguibile locale, stesso requisito Job e isolamento | Eseguibile locale, profilo dedicato | Nuovo binario e librerie di sistema, scoperta e versioni da verificare. Nessun download. Nell’ibrido si sommano due avvii |
| **c** PDF.js nel processo | Condivide autorità, heap, blocchi sincroni e possibili crash dell’agente. Un timer JS nello stesso processo non prevarica un blocco | Stesso rischio | Stesso rischio | Stesso rischio | Avvio più leggero, ancora necessario canvas, nessuna cancellazione forte indipendente |

La scelta **a** mantiene lo stesso interprete nel conteggio e nella resa, con possibilità di terminare l’intera operazione dall’esterno. Il [precedente Windows](windows-appcontainer-runtime-2026-12-12.md) riguarda un altro carico. Il [runner](../../src/sandbox/README.md) distingue gestione dei processi e isolamento. Se manca il confinamento, il comando resta indisponibile per i PDF su quell’host.

## Minacce e prove di accettazione

Le etichette descrivono le prove di questa notte. Le difese sono requisiti ancora da implementare. Il [generatore](../../scripts/pdf-fixtures.mjs) usa solo dati locali controllati.

| Minaccia | Difesa necessaria | Evidenza e lacuna |
|---|---|---|
| Espansione Flate, JBIG2, JPX, CCITT | Budget cumulativo di decodifica, profondità filtri, dimensioni interne, codec non verificabili esclusi, memoria imposta dal kernel | **Eseguita** doppia Flate piccola. **Simulati** gli altri codec tramite etichette. **Non eseguito** esaurimento |
| MediaBox o UserUnit enormi | Verifica aritmetica prima del canvas anche sui box ereditati | **Eseguita** pagina 14400 × 14400 pt, unità 2, rifiuto prima del raster |
| JavaScript, OpenAction, AA, Launch | Escludere azioni anche indirette e annotazioni attive. Niente viewer o esecuzione | **Eseguiti** dizionario con script vuoto e AA vuoto, accettati. Launch **simulato** |
| URI, GoToR, font esterni, XFA | Vietare risorse esterne, caricamento font di sistema, accesso a rete e file arbitrari | **Eseguita** URI di loopback accettata. GoToR e XFA **simulati**, accesso a font esterni **non eseguito** |
| Troppi oggetti, cicli xref e Pages | Contatori indipendenti e insieme di riferimenti visitati, niente riparazioni | **Eseguiti** 64 oggetti nulli aggiuntivi. Cicli **simulati** con marcatori |
| Type3 ricorsivo, CFF malformato | Escludere font non verificati, budget per glifi e ricorsione | **Simulati** con marcatori su font ordinario. Parser di font malformati **non eseguito** |
| CPU illimitata | Timer esterno, quota CPU, terminazione di albero e verifica d’uscita | Attesa **simulata**, arresto **eseguito**. Blocco reale CPU **non eseguito** |
| Disco e temporanei | Radice in sola lettura, pipe, spazio privato solo per OCR, pulizia su ogni uscita | **Eseguiti** controllo di scrittura ed esame di temp e stato. Crash durante OCR **non eseguito** |
| Byte o testo in log, trace, sidecar, cronologia | Protocollo chiuso, diagnostica scartata, nessuna persistenza fino all’invio | **Eseguito** controllo sentinel su canali del banco. Frontend e persistenza end-to-end **non eseguiti** |
| Due figli con `/Count 1` | Enumerazione limitata indipendente e confronto con tutti i conteggi | **Eseguito**, confine fallito. Controlli positivi con scansione singola e pagina nativa, negativo con due pagine dichiarate |
