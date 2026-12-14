# Notte 26 — OCR locale per immagini di progetto

Status: review
Owner: docs/reviews/

Verifiche del **14 dicembre 2026**, Europe/Rome. Il nome del rapporto segue
la data di consegna richiesta. Il [ledger](upstream-import-2026-12-14-night26-ledger.json)
deriva da quello della Notte 25. Il confronto strutturale **eseguito** consente
una sola differenza nella voce `#590 / media-text`. Metadati storici invariati.

**Eseguite** la verifica GitHub dei merge in main e quella locale di ascendenza
per #596 (`1d967f9d00`) e #597 (`ae745b8b3d`). Entrambi i branch partono da
`ae745b8b3d59b7fcfb9763cdf8ab48c4f08f1f0d`. Nessun merge effettuato.

## A. OCR locale

La [PR #598](https://github.com/Edo771977/Atomic-Agent/pull/598) aggiunge
PNG e JPEG statici al comando umano `/media-text`. Restano il consenso
singolo, l’opzione spenta di default e l’allegato esplicito. Tesseract
riceve una copia privata con nome fisso nella cartella della richiesta.
L’elaborazione non usa rete, download, visione o provider. I dati mascherati
restano transitori fino all’invio. [Guida all’uso](../user/local-opt-in-tools.md#estrarre-il-testo-di-unimmagine).

**Scelta sul consenso.** La risoluzione esatta richiede la lettura del file
e la scelta effettiva delle lingue richiede l’inventario di Tesseract.
Per garantire zero letture dei contenuti e zero processi a chi nega,
il prompt indica percorso, byte, limiti, regola di scelta delle lingue
e destinazione locale. Il risultato mostra risoluzione e lingue effettive.
Nessuna nuova impostazione linguistica.

### Correzione in `20fb715ed3`

Il limite di 10 MiB si applica al file intero. La copia privata usa lo stesso buffer verificato e termina al primo EOI di livello superiore dopo l’inizio della scansione JPEG o al CRC di IEND per PNG. Il segmento APP2 MPF resta nella copia. Restano fuori il trailer Samsung, la seconda immagine Ultra HDR, il video di una Motion Photo e il riempimento. Il buffer viene azzerato anche al rifiuto.

**Aspettative esistenti.** Per JPEG cambia solo `jpeg multi`. Il test ora confronta la copia con la prima immagine, byte per byte. Sul commit di partenza esisteva anche `multi` per due PNG concatenati. La stessa regola di arresto a IEND richiede di verificare la prima immagine anche lì. SOF duplicato, CRC errato, troncamento e APNG restano esclusi.

La ricerca di Tesseract consulta solo i metadati del PATH prima del consenso ed esclude progetto e stato dell’agente, anche nei percorsi risolti. Se il binario manca, la richiesta torna alla persona senza conferme. I test sui file invalidi distinguono ora questa ricerca dall’avvio del motore. Lettura, inventario delle lingue e riconoscimento restano successivi al consenso.

**Prove simulate e con fixture.** Su `1de0eae03a` con i soli test aggiornati, 26 fallimenti e 40 successi nella selezione OCR dei due file interessati. Dopo la correzione, 66/66. I due file completi hanno superato 20 giri consecutivi da 174 casi (3.480 esecuzioni). La prova sul PATH usa directory temporanee ed eseguibili fittizi, senza avviarli.

**Mutazioni simulate.** Rilevate 13 su 13 in una copia isolata. I test intercettano la copia integrale, il vincolo di fine file su JPEG e PNG, il rifiuto di APP2, il taglio su un EOI interno ad APP2, l’accettazione di SOF duplicato, APNG o CRC errato, il limite aumentato di un byte, l’omesso azzeramento, la ricerca nella cartella di stato, la conferma con motore assente e il messaggio senza audio.

**Controlli eseguiti.** Passati lint, imports:check, typecheck:tests (659 diagnostici censiti, nessun nuovo errore), docs:check e git diff --check. Altri controlli su impostazioni, configurazione, grammatica e catalogo hanno dato 396 successi in 7 file. Inventari e pin invariati.

**Suite Windows.** `npx vitest run src/tools/os/media-text src/runtime src/tui src/mentions src/prompt` ha dato 8.287 successi, 7 fallimenti e 74 casi non eseguiti per condizioni già presenti (63 nel file host di media-text, di cui 20 OCR eseguiti a parte con opt-in). Su un archivio di `1de0eae03a` ho riprodotto i tre errori `EPERM` su symlink in `project-instructions` e `project-trust`, oltre all’asserzione di `runtime-egress-guard`. La prima esecuzione di `tui-command.mouse` ha dato tre timeout. Alla ripetizione del file completo passano 15 test su 16. Il caso sulle opzioni di rendering di Ink supera i 15 s anche nell’archivio iniziale, dove gli altri due casi passano. Nessuna modifica a timeout, esclusioni o quarantena.

### Prove simulate iniziali su `1de0eae03a`

- Prima del codice, 51 fallimenti attesi e 5 successi su main nella selezione
  iniziale. Ripetendo la selezione definitiva `-t OCR` su un archivio di main
  con i soli quattro file di test aggiornati si ottengono 52 fallimenti e
  6 successi. Sulla candidata 58/58 verdi per 20 giri consecutivi su Windows e 58/58 in una prova
  aggiuntiva su Linux in Docker senza rete.
- Selezione Windows con fixture e mock per media-text, confini di turno,
  menzioni, nomi, allegati, origini, parità e catalogo. 615 verdi,
  134 non eseguiti nella selezione predefinita (63 opt-in media-text,
  63 di parità e 8 POSIX). Le aspettative audio sono rimaste invariate.
  Il precedente rinvio delle immagini è sostituito dal caso senza capacità OCR.
- `npx vitest run src/prompt` ha dato 467 successi in 47 file. Inventari e
  pin invariati.

**Simulate** 19 mutazioni distinte, 19 uccise. Soglia compressa, pixel, larghezza, altezza, animazione, fine JPEG, corrispondenza firma, percorso audio, scelta lingue, input privato, durata, maschera del testo, maschera del file, limite UTF-8, ambiente, shell, errore di lingua, fonte e allegato. La prima esecuzione sulla firma ha dato un errore I/O del runner. La ripetizione ha fallito le due asserzioni di formato attese.

### Copertura aggiornata di #598

| Vincolo → test simulato | Evidenza |
|---|---|
| PNG/JPEG, sottocartelle, spazi, Unicode, metacaratteri, consenso singolo e zero rete → `accepts %s using private argv and one local consent` | 4 percorsi. I controlli comuni verificano zero fetch, modelli audio, download o richieste di download. |
| Formati esclusi → `unsupported %s` | PDF, TIFF/TIF, GIF, WebP, SVG, HEIC e MPO. |
| Integrità e dimensioni → `rejects %s before engine execution` | Rifiuto prima della copia e dei processi, con azzeramento del buffer. Include APNG con coda, CRC di IEND, SOF duplicato, EOI anticipato o mancante e limiti di risoluzione. |
| Fine dell’immagine → `copies only the primary image for %s` | Confronto byte per byte su Samsung, Ultra HDR con EOI interno ad APP2, Motion Photo, riempimento, JPEG concatenati, PNG con coda e PNG concatenati. |
| Ricerca → `OCR ignores a fake Tesseract`, `missing Tesseract` | Esclusa la cartella di stato. Senza motore valido, zero conferme, aperture del file e processi. |
| Dimensione su disco → `over 10 MiB` e `accepts exact 10 MiB` | Rifiuto prima dell’apertura anche per una foto piccola con coda oltre la soglia. Soglia inclusa. |
| Motore e lingue → `missing Tesseract`, `missing languages`, `uses available %s only`, `OCR refuses a silent language fallback` | ita+eng, singola lingua disponibile, inventario senza corrispondenze, caricamento parziale con exit zero e diagnostica ordinaria. |
| Scope, protezione, sostituzione, guardia, diniego, scadenza, annullamento → `zero reads and processes for %s` | Controlli positivi in `internal symlink accepted` e `Windows 8.3 on D drive`, con temporanei su E. |
| Shell, ambiente, processi e pulizia → `OCR spawn forwards only the minimal environment`, `cancellation during %s`, `30 seconds includes inventory` | Nessun comando interpretato. Annullamento in lettura, copia, inventario e OCR, risposta tardiva scartata. |
| Output → `16 KiB UTF-8 keeps whole masked lines` | Maschera prima del taglio, cornice inclusa. |
| Segreti → `masks filename, OCR, approval, sidecar, ledger, warnings and failures` | Sentinel nel percorso e nel testo, payload di approvazione e log simulati. |
| Allegato → `OCR shows actual dimensions and languages` | Delimitatore ostile, salvataggio, trace, sidecar e memoria prima dell’invio, testo digitato per nomi, radici e richiesta Fusion. |
| Esposizione → `OCR marks only the owning session` | Provenienza distinta e menzione fotografata inerte. |
| Audio e catalogo → suite `media-text`, parità di step, conformità dei tool, `src/prompt` | Aspettative audio invariate. Sostituito il solo caso immagini che annunciava una fase futura. |

### Prove eseguite su Windows

Con `ATOMIC_AGENT_MEDIA_TEXT_E2E=1` e Tesseract già installato, il test
`OCR native` genera per ogni giro un PNG e un JPEG di 1200 × 320 pixel,
con due righe sintetiche in italiano e inglese. I dati visibili nell’ambiente minimo comprendono
eng e osd, quindi l’OCR usa eng. Il confronto esige corrispondenza esatta
dopo conversione in minuscolo e normalizzazione degli spazi. I percentili
sono i ranghi 20 e 38 su 40 durate di chiamata al runtime, inclusa la
pulizia ed esclusa la generazione delle immagini.

| Serie | Giri | Corrispondenze | p50 | p95 | Residui rilevati |
|---|---:|---:|---:|---:|---:|
| Prima serie completa | 20 | 40/40 | 2556 ms | 2777 ms | 0 |
| Prima della correzione | 20 | 40/40 | 2701 ms | 2942 ms | 0 |
| Con le tre code JPEG | 20 | 40/40 | 2801 ms | 3151 ms | 0 |

Nell’ultima serie con Tesseract 5.4.0 i primi tre JPEG simulano un trailer
Samsung, un segmento APP2 MPF con un secondo JPEG e un video MP4 fittizio.
Il runtime usa solo eng. Il percorso dell’utente con altri dati linguistici
resta escluso dall’ambiente del processo.

Il primo tentativo cumulativo era scaduto dopo 120 s. Ogni coppia ha ora
una prova indipendente con limite di 30 s. La verifica controlla la cartella
dopo ogni immagine e cerca processi con il percorso della cartella di prova dopo ogni
coppia. Nessun fetch osservato. Consenso e salvataggio sono simulati,
il motore OCR, i file e i controlli ACL sono reali.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sulla PR A.
Nessun nuovo errore sui 659 diagnostici già censiti. **Non eseguite** prove
native con dati ita, su altri sistemi, con interazione manuale TUI o con
i motori audio. La lingua ita insieme a eng è coperta da simulazione.

## B. Upstream

**Eseguito** `npm run upstream:status -- --upstream-ref upstream/main`
prima del fetch. La seconda esecuzione, `npm run upstream:status`, ha
eseguito il fetch reale integrato di upstream/main prima del confronto.
Entrambi gli snapshot indicano `898d119cafc5a4fb3c793fa15f67524debc98ea8`.
I JSON hanno la stessa impronta SHA-256. Risultano 119 patch identiche,
21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da
classificare o suddividere in sotto-wave. Nessun import, modifica alle
esclusioni #475, attivazione di consumer persona o costruzione del broker.

## C. Ordine di revisione e CI

**Eseguito** il controllo su GitHub il 14 dicembre 2026 alle 12:47, ora di Roma.
L’ordine indicato riguarda le sole PR della notte. Entrambe hanno base main.

| Ordine | PR e livello | Stato osservato |
|---|---|---|
| 1 | [#598](https://github.com/Edo771977/Atomic-Agent/pull/598) **[sicurezza]** | Head `20fb715ed33e`, 14 dicembre alle 14:16 (Roma). 11 job riusciti, 5 in corso, ARM64 fallito al secondo tentativo. `promptfoo` non attivato. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49293829340) e [Bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/49293829236). |
| 2 | [#599](https://github.com/Edo771977/Atomic-Agent/pull/599) **[doc/test]** | Head iniziale `345f22a54ee5`. 10 job in corso. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49279102906) e [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/49279102989). |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non dichiarato | Head `56ab053911ca`. 14 job riusciti e [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) fallito. Branch intatto. |

Su `20fb715ed33e` il [primo job ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49293829236/job/151667893248) è fallito in `os-sandbox-runtime.test.ts:202`. La prova sugli strumenti Debian e gli header C ha restituito codice nullo e output vuoto. [Rilancio sullo stesso commit](https://github.com/Edo771977/Atomic-Agent/actions/runs/49293829236/job/151670059771) fallito in `sandbox-git-integration.test.ts` con `Premature close`.

Nel primo tentativo su #598, sul precedente commit `1de0eae03ac3`, sono falliti
[Bubblewrap ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49277925965/job/151612885753)
con `Premature close` in sandbox-git-integration e il
[renderer](https://github.com/Edo771977/Atomic-Agent/actions/runs/49277925965/job/151612886151)
con timeout di 15 s nel caso dell’alias eseguibile con spazi.
Entrambi sono riusciti al rilancio sullo stesso commit. Nessuna modifica ai test
o ai workflow interessati. **Non eseguita** la riproduzione nativa
equivalente su main. Il Docker locale non consente i namespace di Bubblewrap.
Su Linux con Chrome il comando di verifica del renderer è
`ATOMIC_AGENT_REQUIRE_BWRAP=1 ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH=/opt/google/chrome/chrome npx vitest run src/tools/app/app-renderer.test.ts`.
Non si attribuisce il timeout a main.

**Eseguiti** anche sulla PR C lint, imports:check, typecheck:tests e docs:check.
La verifica con `git merge-tree --write-tree` contro main e tra i due branch
è pulita. Lo stato sopra si riferisce ai commit osservati. La pubblicazione
di questo aggiornamento avvia nuovi controlli sulla PR del rapporto.
