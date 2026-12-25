# Notte 69 · Office e DOC interrompibili, fattibilità PDF

Status: review
Owner: docs/reviews/

Rilievi del **25 dicembre 2026**, ora italiana CET. La data del nome segue la
sequenza dei rapporti. **Eseguiti** su Windows 11 Pro x64 del proprietario,
Node 26.13.1, il fetch di origin/main e tre controlli con
`git merge-base --is-ancestor`. La base `5a0f3388d1` contiene #692,
#694 (`52733e804c`) e #695 (`47b34e9b3a`).

**Eseguita** indica una prova sull'host, **simulata** una prova con
fixture o mock, **non eseguita** un riscontro mancante. Per una prova
mista distinguo il meccanismo reale dai dati simulati.

## A · Lettura Office e DOC

**Eseguita** la migrazione in [#696](https://github.com/Edo771977/Atomic-Agent/pull/696).
DOCX, XLSX, PPTX, RTF, ODT, ODS, ODP e DOC usano il pool della #692.
Nessuno degli otto è stato escluso. Restano due letture attive, 32 in
attesa prima del caricamento e un thread nuovo per lettura. HTML, EML,
MBOX, MSG ed EPUB mantengono i propri limiti. Testo semplice e PDF
restano sul thread principale. Nessuna dipendenza aggiunta. Per la SEA
il bundle CommonJS esclude lo stesso peer S3 opzionale di unzipper già
escluso dalla CLI. Il primo bundle senza questa esclusione falliva.

**Eseguita** la verifica dei percorsi di chiamata. I controlli documentali
e di ricerca continuano a usare gli estrattori diretti nel processo di
verifica, con annullamento e scadenza massima di 15 secondi. Nessun
cambiamento in verify. **Simulate** le verifiche di DOCX e PDF nel
processo figlio, inclusi i casi di errore e i limiti della suite mirata.

### Fedeltà e opzioni

- **Simulata** la parità dell'intero risultato con confronto strutturale
  per tre input per formato. XLSX e ODS ricevono nomi e indici a base 1,
  selezione ordinata, indice assente e separatori. Provati date con
  offset, celle con formula con e senza risultato salvato, slide iniziali
  e finali, maxPages, separatori, tabelle DOCX attive e disattive, RTF
  CP1252, Unicode ed escape malformato. Anche con testo troncato a 22
  byte il confronto del risultato del tool include metadati e avvisi.
  **Simulati** anche immagine DOCX con dimensione nota, due DOC binari
  OLE e un DOCX con estensione DOC. ODT, ODS e ODP con 80 contenitori
  annidati hanno dato risultati identici.
- **Eseguita** la creazione con Word di DOC, DOCX, RTF e ODT e con Excel
  di XLSX e ODS. Confronto completo con main riuscito sui sei file,
  sul DOCX rinominato DOC e sui due insiemi di opzioni. Il DOC ha
  accenti, tabella, nota, intestazione e due pagine. Rimane il solo
  corpo restituito da `getBody()`, inclusi i limiti della libreria.
  Il DOCX mantiene la nota e l'avviso su `w:tblPrEx`. **Simulate**
  le presentazioni con il campione PPTX del repository e un ODP generato.
  **Non eseguita** la creazione con PowerPoint o LibreOffice.

### Errori rispetto a main

**Simulata** una matrice di 8 formati per 7 ingressi. I file protetti
DOC, DOCX e XLSX sono stati anche **creati e letti su host** con Word
ed Excel. Per gli altri archivi il flag ZIP cifrato è **simulato**.
Per RTF e DOC le prove ZIP descrivono cosa succede agli stessi byte
rinominati. Non esiste un limite ZIP del parser RTF.

| Ingresso | DOCX, XLSX, PPTX | ODT, ODS, ODP | DOC | RTF |
| --- | --- | --- | --- | --- |
| Vuoto | Fine dati con lunghezza e indice | Come OOXML | Tipo non leggibile | Testo vuoto |
| Testo rinominato | Directory centrale assente | Come OOXML | Tipo non leggibile | Testo conservato |
| ZIP troncato | Fine dati con indici | Come OOXML | Firma della directory assente | Come main |
| Parte principale assente | DOCX identifica la parte, XLSX vuoto, PPTX avvisa che mancano slide | Avviso content.xml assente | Mancano i tipi di contenuto | Come main |
| XML o controllo non valido | DOCX segnala XML, XLSX riga e colonna, PPTX avviso con slide e posizione | Posizione XML | Riga e colonna | Code point non valido |
| Protezione | DOCX e XLSX riconoscono OLE cifrato, PPTX segnala ZIP cifrato | ZIP cifrato | Errore di accesso fuori buffer di main | Come main |
| Dimensione dichiarata eccessiva | Limite per parte e byte | Come OOXML | Discrepanza delle dimensioni | Come main |

**Simulata** anche la distinzione tra un comune OLE e gli stream
`EncryptionInfo` e `EncryptedPackage` alla radice. Il riconoscimento
avviene solo dopo un errore OOXML. Il messaggio sui file protetti
sostituisce quello fuorviante sulla directory ZIP assente. Nessun
nuovo rifiuto. Un DOC protetto può ancora dare l'errore poco esplicativo
di main. **Non eseguita** la cifratura nativa dei formati OpenDocument.

Le riduzioni di dettaglio **osservate nella matrice** sono le seguenti.

- Nei sei formati ZIP il messaggio sulla directory centrale assente perde
  il rimando web di JSZip. Il limite per parte conserva motivo e numero
  di byte, omette il nome della parte. Anche la discrepanza di dimensione
  di una parte evita di riportare il nome interno.
- DOCX trasforma il dettaglio xmldom con tag e contesto in `Invalid XML.`.
  ODT, ODS e ODP conservano la posizione al posto del frammento di XML.
  PPTX conserva anche il numero di slide. Nella prima versione della PR
  la mancanza di slide era erroneamente descritta come un avviso DOCX.
  Riprodotta in rosso sulla prima testa e corretta in `35c3b14c48`.
- **Verifica eseguita sul codice** per le altre classi di messaggi.
  Le varianti libere di ZIP corrotto si riducono a `Corrupted ZIP archive.`.
  I dettagli XML sconosciuti diventano `Invalid XML.` se il parser è
  riconosciuto. Altri errori non riconosciuti indicano struttura non
  valida del formato, documento Word o documento RTF non valido.
  Gli avvisi Mammoth non riconosciuti omettono nomi di elementi e stili
  liberi, mantenendo la categoria quando nota. Il resto diventa avviso
  o errore di conversione DOCX. La parità dei messaggi arbitrari di
  libreria è quindi esclusa. **Non eseguita** un'enumerazione esaustiva
  di tutte le possibili stringhe di terze parti.

**Eseguito** il sidecar compilato con stato isolato, provider locale e
20 documenti malformati **simulati**. Nessun marcatore di prova in
frame, stderr, richieste al provider, tracce, cronologia o altri file di
stato esaminati. Configurazione di ingresso esclusa dalla scansione.
Il risultato di PPTX senza testo è un successo con avviso nel tool.
Il sidecar riporta il riepilogo vuoto e lo stato di successo.

### Tempi e memoria

**Simulati** i dati, **eseguite** le misure con Node sull'host in processi
separati. Tempi in secondi dal caricamento all'esito, picco residente
di processo in MiB da `process.resourceUsage().maxRSS`. Un campione per
riga. I digest dell'intero risultato serializzato coincidono per tutte
le coppie completate, anche quando il testo supera il limite di uscita
del tool.

| Documento | main s | Worker s | main MiB | Worker MiB |
| --- | ---: | ---: | ---: | ---: |
| XLSX 100.000 × 10 numeri | 2,266 | 2,345 | 832 | 776 |
| XLSX 200.000 × 10 numeri | 4,314 | 4,271 | 1.230 | 1.392 |
| XLSX 100.000 × 10 testi | 3,093 | 3,104 | 852 | 858 |
| XLSX 100.000 × 10 misti e altri 99 fogli, date, stili e formule | 2,660 | 2,779 | 877 | 904 |
| Stesso file, solo il foglio 100 | 2,273 | 2,471 | 824 | 819 |
| ODS 100.000 × 6 | 1,877 | 1,972 | 592 | 602 |
| PPTX 5.000 slide | 1,650 | 1,902 | 215 | 256 |
| Stesso file, una slide | 0,219 | 0,453 | 154 | 188 |
| RTF 400.000 paragrafi | 0,376 | 0,535 | 613 | 488 |
| DOCX 500.000 paragrafi | 5,526 | 6,416 | 2.960 | 3.749 |
| DOCX 1.300.000 paragrafi, main con heap esteso | 15,248 | 17,607 | 5.411 | 4.995 |

**Eseguita** la riproduzione del limite. Con 384 MiB di old space
falliscono XLSX 100.000 × 10 numeri e DOCX 500.000. Con il limite
predefinito di Node, main termina con codice 134 per heap esaurito sul
DOCX da 1.300.000. Per la sola misura di riferimento della tabella ho
rilanciato main con `--max-old-space-size=8192`. Il worker usa 6 GiB
di old space per DOCX e 4 GiB per gli altri sette, allineati all'ordine di
grandezza del limite desktop di Node, 32 MiB di young generation e
8 MiB di stack per le strutture annidate. Sono massimi V8 per lettura.
Allocazioni esterne e memoria residente del processo possono superarli.

**Eseguite** due letture simultanee dello stesso file **simulato**.
XLSX 200.000 × 10 ha richiesto 4,848 s e 2.780 MiB di picco.
DOCX 500.000 ha richiesto 8,377 s e 7.454 MiB. Entrambi gli esiti
coincidono con il riferimento per ciascuna coppia. **Non eseguita**
la coppia di DOCX da 1.300.000. I campioni non danno una garanzia per
ogni dimensione, macchina o grado di annidamento.

La scadenza di 120 secondi è 6,8 volte il massimo misurato.
PPTX suggerisce `pagesFrom`, `pagesTo` o `maxPages` perché evita il
parsing delle slide fuori intervallo. ODP e ODS costruiscono prima
l'albero intero. XLSX carica comunque tutta la cartella, anche per 297
caratteri del solo centesimo foglio. Per questi formati il suggerimento
resta un documento più piccolo.

### Windows e SEA

**Eseguite** in ConPTY con SEA locale da `scripts/bundle-sea.ts` e
`node --build-sea` le otto letture normali. **Simulati** provider
su loopback e input grandi. Su ogni file normale il successivo payload
al provider contiene il testo previsto. Stato isolato in un progetto
annidato con spazi. L'interruzione è stata inviata solo dopo avere
misurato lavoro CPU su un nuovo thread e verificato che il turno non
fosse già terminato.

- **Eseguiti** 20 Stop con Esc e 1, alternando XLSX 200.000 e DOCX 500.000.
  Dalla conferma alla scomparsa del thread attivo, minimo, mediana e
  massimo di 7,95 / 14,18 / 51,75 ms. Fino alla conferma a schermo
  27,08 / 85,61 / 254,94 ms. Nessun 1 nella riga di comando e 20 letture
  successive riuscite.
- **Eseguite** 20 uscite durante la lettura degli stessi due file,
  doppio Ctrl+C. Uscita 0 in tutti i casi, 140,63 / 165,69 / 372,16 ms.
  Nessun residuo tra i PID controllati con ora di creazione e discendenti.
- **Eseguiti** 20 Stop aggiuntivi sull'estrattore DOC con strumentazione
  locale all'ingresso di `word-extractor`, alternando DOC Word e DOCX
  grande **simulato**. Il client riceve un Buffer, nessun residuo temporaneo
  rilevato. **Simulate** la saturazione degli slot e la cancellazione
  in coda prima del caricamento per DOC, DOCX e XLSX.
- **Eseguite** 20 serie di letture DOC su sottocartella con spazi,
  percorso 8.3, junction e V: temporanea. **Non eseguito** il symlink
  nativo, negato da Windows con privilegio 1314. **Eseguite** inoltre 20 letture DOC su
  symlink di file reali in una sottocartella con spazi in un contenitore
  Linux locale senza rete, Node 26.15.1, bundle con worker incorporato.
  Questa prova non stabilisce il comportamento dei symlink Windows.

**Eseguite** misure di lettura in ConPTY su file reali piccoli con
provider **simulato**. Intervallo tra richiesta del tool e successiva
chiamata al provider, incluso il lavoro del turno. Tre avvii per
combinazione e quattro letture successive per avvio, ordine alternato.
Le mediane in ms risentono del carico concorrente.

| Formato | Prima main | Prima A | Aggiunta | Successive main | Successive A | Aggiunta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DOCX, 20.742 byte | 110,99 | 192,97 | 81,98 | 54,58 | 194,99 | 140,41 |
| XLSX, 9.225 byte | 126,53 | 195,40 | 68,87 | 60,31 | 185,85 | 125,54 |

La SEA passa da 119.215.944 a 120.443.720 byte (+1.227.776). Dopo due
secondi a riposo nella TUI, sei campioni per eseguibile, mediana
residente 244,63 → 243,08 MiB e privata 244,36 → 242,29 MiB.
La variazione è piccola rispetto alla dispersione tra avvii.

### Test e riproduzione

**Simulati** su main con
`ATOMIC_AGENT_WEB_WORKER_TEST=1` e
`node node_modules/vitest/vitest.mjs run src/tools/os/read-document/office-worker.test.ts`
i nuovi casi. Prima serie 26 rossi su 27, poi 29 su 30 con i casi OLE.
La regressione della prima testa sull'avviso PPTX è stata riprodotta
separatamente prima di correggerla. **Eseguiti** 20 giri verdi della serie
di 30 test, altri 20 sui tre Stop definitivi e 20 sul caso aggiuntivo
di parti mancanti. **Simulata** la suite finale, 425/425 in 68 file
con worker abilitati. Selezione riproducibile con la stessa variabile
e `node node_modules/vitest/vitest.mjs run --maxWorkers=3 src/tools/os/read-document src/tools/verify/document-check.test.ts src/tools/verify/artifact-run.test.ts scripts/windows-sea.test.ts`.

**Eseguite** le riproduzioni locali seguenti.

- La sandbox impediva la creazione dell'hard link di artifact-run.test.ts
  con EPERM, anche su main. Test riuscito su host. Nella directory
  sincronizzata tre fixture Markdown avevano un secondo hard link
  di caricamento. Riprodotti gli stessi tre errori su copia di main
  creando un hard link per ciascuno di reference.md, missing-section.md
  e placeholder.md sotto docs/testing/fixtures/document e lanciando
  document-check.test.ts. Senza link aggiunti, i 39 test dei due file
  passano su main. La suite finale del ramo è stata eseguita fuori dalla
  directory sincronizzata.
- Un primo test di Stop DOC è scaduto dopo 15 secondi nella copia isolata.
  Ora usa una cartella dedicata e attende l'ingresso nel parser senza
  enumerare la cartella temporanea globale. Soglia e verifiche mantenute.
  Nessuna quarantena o modifica a W10.2.

## B · PDF, solo banco locale

**Raccomando un processo dedicato.** Un worker con canvas nativo
ha fatto terminare l'intera SEA di prova. Il processo dedicato consente
al chiamante di mantenere il controllo anche quando il lettore termina
in modo anomalo. Nessuna modifica al prodotto per PDF.

1. **Eseguiti** tre avvii della SEA di main in ConPTY con il pacchetto
   canvas disponibile. **Simulati** provider e PDF campione. Testo presente,
   nessun avviso di caricamento, nessun `createRequire` o `undefined` a
   terminale. La mappa dei moduli del processo passa da nessuna libreria
   Skia a `skia.win32-x64-msvc.node` dopo la lettura.
2. **Eseguito** il confronto tra bundle CommonJS in worker con ambiente
   vuoto. Il bundle senza correzione riproduce il valore undefined
   ricevuto da createRequire. Nel solo banco esbuild definisce
   `import.meta.url` come identificatore inizializzato dal banner con
   `require("node:url").pathToFileURL(process.execPath).href`.
   Il riferimento è quindi l'eseguibile SEA, indipendente dalla cartella
   di lavoro. Si risolvono sia il controllo del pacchetto sia il require
   interno a PDF.js. Verificati il ripristino di `Module._load` e la
   presenza del gestore globale di PDF.js nei worker completati.
3. **Eseguita** la riproduzione del codice 3221225477
   (`0xC0000005`, anche -1073741819). Con canvas nativo il banco
   cumulativo si è chiuso dopo il primo XLSX e prima del risultato PDF.
   È caduta anche una serie solo PDF dopo quattro cicli completati.
   Su 20 processi nuovi, ciascuno con due sequenze XLSX/PDF in worker
   successivi, tre hanno avuto lo stesso arresto. Il supervisore esterno
   è sopravvissuto e ha completato la lettura di controllo dopo ciascuna
   caduta. Senza canvas, 20 sequenze e 20 cicli PDF completi riusciti.
   **Non eseguita** l'attribuzione a una specifica istruzione nativa.
4. **Simulati** testo, pagina priva di testo e documento misto, più un
   PDF da 250 pagine. **Eseguito** anche il banco con eseguibile collocato
   fuori dalla risoluzione di canvas. Nei cicli riusciti i digest dei
   risultati completi coincidono con e senza modulo e con il bundle
   iniziale. Stato ok/scanned/partial/ok, rispettivamente 0/1/1/0 avvisi
   nel risultato. La mancata risoluzione del bundle iniziale produceva
   un avviso di avvio aggiuntivo. Con base corretta e canvas assente
   interviene il sostituto già previsto, senza quell'avviso. Nessun OCR
   né rendering provato.
5. **Eseguite** le misure sul PDF **simulato** da 250 pagine e 623.890
   caratteri, tutte le pagine richieste. In 20 processi dedicati con
   canvas nativo, mediana 370 ms di lettura, 464 ms avvio incluso,
   picco residente mediano 98,8 MiB e massimo 99,3 MiB. Venti arresti
   a 150 ms dalla disponibilità del gestore PDF.js, 12,65 ms mediani
   dalla richiesta all'uscita e massimo 14,8 ms. In worker, 20 Stop per
   configurazione, mediane 5 ms con canvas e 4 ms senza. Nessun risultato
   completato prima dello Stop. Picco RSS campionato del processo
   cumulativo fino a 456 MiB con canvas e 106 MiB senza. Il dato include
   il processo ospite. La rapidità dello Stop non isola i guasti nativi.

## C · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`. Nessun import o candidato avviato.

## Lacune e PR

**Non eseguite** prove locali su macOS o Windows ARM64, con un fornitore reale o con l'intera suite del repository.
Le prove Office coprono i campioni indicati e i casi di protezione
descritti. Le stringhe libere di libreria non sono un contratto di
equivalenza. Nessun ramo di prova da eliminare. Banco locale separato,
main di confronto in detached HEAD. Le due PR partono separatamente da
main aggiornato. Nessuna unione effettuata.

**Eseguite** le verifiche di lint, imports:check, typecheck:tests e
docs:check prima delle rispettive PR. Nessun errore di tipo nuovo.
Su A anche build e controllo TypeScript degli script. `git merge-tree --write-tree`
ha dato esito pulito per A e D con main e fra i due rami.

**Eseguita** la lettura di GitHub Actions alle 13:25 CET. I dati si
riferiscono alle teste indicate. Il push di questo aggiornamento della
#697 riavvia le sue verifiche. L'ordine indica la sequenza suggerita dopo
revisione, senza dipendenze di codice.

| Ordine e livello | PR | Testa | Verdi | In corso | In coda | Saltati | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 · sicurezza, bozza | [#696](https://github.com/Edo771977/Atomic-Agent/pull/696) | 35c3b14c48 | 12 | 11 | 0 | 1 | 0 |
| 2 · doc/test | [#697](https://github.com/Edo771977/Atomic-Agent/pull/697) | 8a1ee477d2 | 3 | 15 | 0 | 0 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | 56ab053911 | 14 | 0 | 0 | 0 | 1 |

GitHub ha saltato promptfoo sulla #696. Il [controllo Windows core
reliability della #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) resta rosso sul ramo preesistente, lasciato
invariato.
