# Notte 73 · Lettura di codice, archivi e documenti

Status: review
Owner: docs/reviews/

Rilievi del **27 dicembre 2026**. Il nome del rapporto segue la serie.
Base verificata con `git fetch origin main` e controllo degli antenati.
`a4afc329e3` comprende i merge di #703 (`b7dd19816f`) e #704.
Nessun candidato avviato, nessun import e nessuna modifica alle esclusioni,
al consenso persona, alle regole dei percorsi o ai preferiti cloud.

**Eseguita** indica una prova sull'host reale, **simulata** una prova
con dati costruiti o fornitore sostitutivo. Nei test misti distinguo
le due parti. **Non eseguita** indica una verifica ancora aperta.

## A · os.fs.read

### Righe consegnate al modello

**Eseguita dall'autore della segnalazione** su main, Linux e Node 25.7.0,
la misura nelle due colonne «prima». **Simulata** su Windows con Node
26.13.1 la ricostruzione dopo la modifica. `executeStep`, registro, strumenti,
prompt e serializzazione nativa reali, fornitore simulato. Il test confronta
ogni riga del messaggio dello strumento con il file e segue solo il JSON
finale. Quota locale di 8.000 caratteri. Gli offset dopo la modifica sono
stati rilevati anche direttamente nel registro con lo stesso percorso
`nested folder/file name.ts`.

| File e modalità | Non vuote perse prima | Offset prima | Perse dopo | Offset dopo |
| --- | ---: | --- | ---: | --- |
| agent-loop.ts locale | 992/1.395 | 155 | 0/1.395 | 130, 276, 431, 594, 745, 899, 1065, 1247, 1384 |
| Con lineNumbers | 910/1.395 | 135, 262 | 0/1.395 | 115, 241, 378, 516, 650, 788, 923, 1067, 1232, 1352 |
| 3.000 brevi locali | 2.035/3.000 | 484 | 0/3.000 | 494, 987, 1480, 1973, 2466, 2959 |
| 1.200, una vuota ogni tre | 423/800 | 235 | 0/800 | 364, 727, 1090 |
| 400 lunghe locali | 331/400 | 36 | 0/400 | 37, 73, 109, 145, 181, 217, 253, 289, 325, 361, 397 |
| agent-loop.ts cloud | 105/1.395 | nessuno | 0/1.395 | 1288 |
| 400 lunghe cloud | 102/400 | nessuno | 0/400 | 304 |

Il sorgente su disco ha 72.669 byte, 1.421 righe e un LF finale. Separando
su LF si ottengono 1.422 campi. Nel test del prompt si toglie il terminatore
finale del sorgente, nella misura del registro si conserva. I tre file
sintetici ricostruiti hanno 47.999, 25.999 e 86.399 byte. La lunghezza del
percorso nel suggerimento può cambiare l'ultima riga che entra.

**Simulata** la regressione su main prima della correzione con
`ATOMIC_AGENT_READ_TEST=1` e `vitest run src/agent/file-pages.test.ts`.
18 fallimenti su 20. Dopo la correzione 20/20 per 20 esecuzioni. Coperti
file vuoto, una riga, Python e YAML indentati, CRLF, con e senza LF finale,
emoji al cambio di blocco, limite di 10 byte, tre letture da 2.666 caratteri
nello stesso passo, modifica, rilettura e file di 3.500 righe salvato da
`ToolOutputSpill` con output simulato di `os.shell.run`.

**Simulata** anche la modifica che prima falliva. In
`alpha\n\nbeta\n---\nalpha\n\n\nbeta` il primo blocco copiato dal messaggio
era `alpha\nbeta`. La ricerca tollerante di `os.fs.edit` trovava due blocchi
e rifiutava la modifica. Ora sostituisce esattamente il primo. Verificato
su disco `done\n---\nalpha\n\n\nbeta`. In un secondo caso la rilettura
Python conserva la riga vuota e cambia solo 17 in 18.

### Tagli, copertura e protezioni

**Eseguita** la verifica del codice. Il lettore riserva la quota prima
di registrare il risultato, conserva l'inizio e conta le righe originali
incluse quelle vuote. In locale normalizza CRLF a LF e omette il solo
terminatore finale. Un file breve ordinario senza vuoti mantiene il testo.
Il limite locale è il minore tra 8.000 e la quota per chiamata del batch
con minimo 600. Una lettura breve può lasciare spazio inutilizzato.
La chiamata proposta conserva numerazione, budget esplicito e limite residuo.
Un intervallo completato riceve solo un avviso se il file continua.
Oltre la fine si legge il totale, se noto. Nessun cambio a descrizione,
schema o prefisso stabile.

- Il rilevatore di cicli usa copertura, identità canonica e contenuto.
  Il nuovo intervallo rappresenta le righe intere mostrate. Una lettura
  successiva che avanza passa, ripetere la stessa zona viene segnalato.
  Con 400 byte nel test entrano le righe 1–51 su 200. Anche gli offset
  150 e 170 oltre il vecchio prefisso sono distinti.
- La verifica prima di scrivere usa la versione del contenuto e tiene
  conto delle scritture proprie. L'avviso di cambiamento resta consultivo.
  La sessione conserva fino a 256 impronte per confrontare due parti
  anche dopo Stop. Con dimensione cambiata o impronta diversa nella stessa
  zona suggerisce di ripartire. In Fusion il rilevatore usa lo stesso
  registro. I controlli sulle modifiche e sui manifesti restano indipendenti
  dal conteggio delle righe. Nessun nuovo veto alle modifiche.
- Mascheramento prima di dividere il testo. Un segreto su più righe può
  comportare l'oscuramento dell'intero intervallo ambiguo. Se il percorso
  contiene un segreto o il suggerimento non entra si chiede aiuto alla persona.
  Ambito, approvazioni e protezione degli input restano quelli di main.
- **Simulata** la ripresa di una riga troppo lunga sia su `.json` sia su
  `.js`. Dopo l'anteprima si ricomincia con `os.fs.read_document` e
  `format: "plain"`. Le parti successive ricostruiscono anche emoji e
  accenti. Non si aggiunge l'anteprima al risultato. Valgono i limiti
  del lettore di documenti.

### Costo e limiti della scansione

**Eseguita** la misura Windows sul registro con file di prova, cinque
letture per caso, mediana. Unità binarie. Ogni richiesta legge al massimo
**16 MiB**, in blocchi da 256 KiB, dalla testa o dalla vera fine per
offset negativo. `maxBytes` limita la selezione a partire dalla riga
richiesta. Dimensione, identità e tempi del file vengono ricontrollati
sul descrittore. Se cambiano durante la lettura si chiede di ricominciare.

| File | Richiesta | Millisecondi | Esito |
| --- | --- | ---: | --- |
| 1 MiB | offset 8050 | 23 | 61 righe |
| 16 MiB | offset 130950 | 298 | 61 righe |
| 20 MiB | offset -5 | 288 | ultime 5, totale ignoto |
| 20 MiB | offset 150000 | 60 | limite dichiarato |
| 20 MiB | riga unica | 25 | limite dichiarato |

**Eseguita** anche in Linux in contenitore senza rete la lettura di un
file sparso di 4 GiB. Con offset -1 restituisce `last` in 58,94 ms dopo
16.777.216 byte. Le righe parziali sul bordo della scansione vengono
scartate. Per file più grandi della soglia si possono raggiungere le due
estremità, con una zona centrale irraggiungibile se le finestre non si
sovrappongono. La coda senza riferimento assoluto non attribuisce numeri
o copertura inventati. Il limite vale anche con `maxBytes` maggiore.
Il buffer, il testo decodificato e il mascheramento hanno costi distinti.
16 MiB indica byte letti, non un tetto alla memoria del processo.

### Righe vuote e token

**Eseguita** su dieci sorgenti di main la differenza tra testo integro
e testo senza righe vuote, a parità di terminazione, prima di paginazione
e avvisi. T1 e T2 sono i due tokenizer offline dello studio C. Su questi
file incorporano gli a capo aggiuntivi senza aumentare il conteggio.
La stima del budget aumenta comunque di 59 token sommando i singoli file.

| File sotto src | Vuote | Stima aggiuntiva | T1 | T2 |
| --- | ---: | ---: | ---: | ---: |
| agent/agent-loop.ts | 26 | 7 | 0 | 0 |
| agent/step-executor.ts | 14 | 4 | 0 | 0 |
| agent/batch-summary-cap.ts | 4 | 1 | 0 | 0 |
| agent/loop-detector.ts | 34 | 9 | 0 | 0 |
| agent/document-summary.ts | 5 | 1 | 0 | 0 |
| agent/cloud-document.ts | 10 | 3 | 0 | 0 |
| session/conversation-turn.ts | 64 | 18 | 0 | 0 |
| prompt/build-prompt.ts | 26 | 8 | 0 | 0 |
| compressor/result-compressor.ts | 12 | 3 | 0 | 0 |
| tools/tool-registry.ts | 19 | 5 | 0 | 0 |

### Windows, segreti e contesto cloud

**Eseguita** la SEA Windows in ConPTY per 20 sessioni, con risposta del
fornitore **simulata** su loopback. Sorgente TypeScript da 1.400 righe
CRLF, una vuota ogni 15, sottocartella e nome con spazi. Dopo oltre 650
righe, Stop con Esc e conferma, nuovo messaggio di continuazione, ripresa
dalla chiamata salvata dal fornitore. 20/20 fino alla riga 1.400, nove
letture per sessione. Confrontato il contenuto atteso, compresa la
sostituzione del segreto sulla riga 1.371.

**Eseguita** la prova sidecar con 20 riprese e fornitore **simulato**.
Il primo risultato rinvia alla riga 2, il successivo contiene il segnaposto
e la fine. Nessuna occorrenza dei frammenti di controllo cercati in
risposte, richieste, eventi, cronologia, trace e log raccolti. La prova
**simulata** del registro verifica anche un valore a cavallo dei 65.536
byte sia in locale sia in cloud.

**Eseguita** una singola inferenza offline con grammatica limitata a
lettura e risposta. Al primo risultato reale il modello ha ricopiato
percorso e offset 169. La lettura autonoma completa con quel modello
è **non eseguita**.

**Eseguita** la lettura da sottoprogetto, percorso con spazi, nome
Windows 8.3 e unità D, oltre al confronto tra symlink e bersaglio su
Linux. **Eseguita** su Windows anche una scrittura concorrente ogni
millisecondo su un file di 16 MiB. In 20/20 letture è arrivato l'avviso
di cambiamento durante la scansione. A scrittura ferma la ripresa dalla
fine è riuscita ogni volta.

**Simulata** la finestra cloud da 80.000 token con tre richieste sul
file da 400 righe lunghe, offset 1, 2 e 3. Tre risultati da 65.553
unità UTF-16 inclusi gli avvisi, sette messaggi in cronologia. Alla
richiesta seguente il controllo locale ha fermato l'invio con
`TransportError` prima del secondo accesso al fornitore. Stima di
98.000 token in ingresso più 16.384 per la risposta e 1.024 di margine.
Il singolo file completo resta invariato nel caso cloud senza selezione.
Il taglio per byte propone ora la prima riga intera mancante.
`fitCloudDocuments` resta limitato ai documenti.

## B · Archivi e testo mancante

**Simulata** su main la lettura di ZIP con 3.000 e 9.000 righe. Nel primo
caso mancava una via di ripresa e nel secondo si perdeva l'inizio.
Con la modifica entrambe le letture locali iniziano da `Line 1`. Il
suggerimento sopravvive anche con due letture in 4.000 caratteri.
Nel caso UTF-8 tagliato per byte si conserva solo il prefisso comune
dopo il mascheramento della voce intera e della parte.

La via scelta è `os.fs.archive.extract` in una cartella nuova, poi
`os.fs.read`. Riusa gli offset di A senza duplicare la paginazione.
Leggere la voce resta un'operazione di sola lettura. Estrarre scrive
su disco, richiede l'approvazione prevista e può occupare spazio.
L'avviso propone questa scelta senza eseguirla. Se manca il consenso
si chiede alla persona una copia della voce.

**Simulata** la lettura cloud di HTML con 7.600 paragrafi. Il limite
rimane 393.216 caratteri. Con `textOmitted` il messaggio al termine
dell'estratto è lo stesso del locale, anche se si richiede un offset
oltre l'estratto. Una parte intermedia conserva il suggerimento per
proseguire. Nessun avviso per sola formattazione omessa o per documenti
completi. Verificati anche ODS e ODP.

**Simulata** la prova prima del codice con
`ATOMIC_AGENT_WEB_WORKER_TEST=1` in `src/agent/document-context.test.ts`.
Sei casi rossi su main, tutti verdi per 20 esecuzioni dopo la modifica.
Nell'insieme più ampio 13 file, 131 test superati e 10 condizionali
non eseguiti.

### Altri strumenti lasciati invariati

**Simulata** su main la consegna locale con `executeStep`, registro e
messaggi nativi, 8.000 caratteri, senza salvataggio esterno. Git e
appunti simulati, sorgente e foglio costruiti per la prova. Sei mila
righe marcate per Git e appunti, seimila funzioni per la mappa con
`maxTokens` di 100.000, richiesta A1:A600 per il foglio. Le lunghezze
includono l'eventuale suffisso di trasporto ` (truncated)`.

| Strumento | Inizio effettivo | Marcatori visibili | Caratteri |
| --- | --- | --- | ---: |
| os.git.diff | `… [omitted 2004 lines]` | +ROW2001–2871 | 8.012 |
| os.git.show | `… [omitted 2010 lines]` | +ROW2001–2871 | 8.012 |
| os.git.blame | `… [omitted 2000 lines]` | riga 2001 ROW2001–2126 | 8.012 |
| os.fs.code_map | `x.ts (6000 lines, 6000 symbols)` | L1 export function ROW0001()–0240 | 8.012 |
| os.fs.xlsx | `## Sheet: Sample (A1:A200)` | ROW0001–0200, avviso di restringere l'intervallo | 2.824 |
| os.clipboard.read | `… [omitted 5800 lines]` | ROW5801–6000 | 1.634 |

Git perde anche le intestazioni prima del taglio del batch. Gli appunti
mostrano le ultime 200 righe. Mappa e foglio in questi casi mantengono
l'inizio.

## C · Stima del contesto, solo studio

**Eseguita** la tokenizzazione offline con due vocabolari locali diversi
e `llama-tokenize --offline --stdin --ids --no-bos --no-parse-special`.
Campioni di 4.096 punti di codice ciascuno. Frase ripetuta sull'apertura
di un file e sulla conservazione delle righe vuote, inizio di agent-loop.ts,
package.json compatto, sequenza ripetuta di emoji con modificatori e
combinazioni. Nessun involucro della chat. La stima prende il massimo
tra unità UTF-16 divise per 3,6 e parole per 1,4, arrotondando in alto.
Prevale il primo termine. Le emoji occupano 6.554 unità UTF-16.
Errore percentuale pari a 100 × (stima / misura − 1).

| Campione | Stima | T1 | Errore T1 | T2 | Errore T2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Italiano | 1.138 | 1.110 | +2,5% | 1.110 | +2,5% |
| Inglese | 1.138 | 811 | +40,3% | 811 | +40,3% |
| Codice | 1.138 | 1.085 | +4,9% | 997 | +14,1% |
| JSON | 1.138 | 1.402 | −18,8% | 1.194 | −4,7% |
| Cinese | 1.138 | 2.642 | −56,9% | 2.378 | −52,1% |
| Giapponese | 1.138 | 1.971 | −42,3% | 1.971 | −42,3% |
| Arabo | 1.138 | 1.333 | −14,6% | 1.288 | −11,6% |
| Emoji | 1.821 | 3.891 | −53,2% | 8.807 | −79,3% |

### Rifiuto e recupero

**Simulata** la risposta HTTP 400 per superamento della finestra.
Le prove del ciclo e della compattazione insieme alla misura dedicata
hanno superato 153 test in quattro file. Il ciclo tenta una compattazione
di emergenza per turno. Con un nuovo punto di ripresa reinvia lo stesso
passo, per due chiamate principali totali. Se anche la seconda fallisce
si ferma. Se manca spazio, la compattazione fallisce o è già stato emesso
testo definitivo, resta una sola chiamata. Il trasporto nativo può inoltre
ricalcolare una volta il budget dopo un 400 con finestra riconosciuta o
un 413. È un percorso distinto, quindi due non è un limite universale
alle richieste HTTP.

**Simulata** per 20 ripetizioni la compattazione di una cronologia cloud
da 16.000 token di finestra, un messaggio e 22 coppie chiamata/risultato
con 150 ripetizioni di una frase cinese di 12 caratteri per risultato.
Il servizio reale mantiene tutte le 45 voci nello stato di sessione
e riassume le prime 17 nella proiezione. Restano 14 risultati integrali
nel prompt. Da 3.300 ripetizioni a 2.100, quindi 14.400 caratteri cinesi
smettono di comparire alla lettera. La perdita semantica dipende dal
riassunto. La persistenza e l'inferenza di sintesi erano simulate.

| Modalità | Chiamate di sintesi aggiuntive | Caratteri prompt prima | Dopo | Caratteri sintesi |
| --- | ---: | ---: | ---: | ---: |
| Riassunto fornito dal test | 1 | 44.444 | 29.727 | 144 |
| Estrattiva | 0 | 44.444 | 30.347 | 764 |

Con più blocchi la sintesi può richiedere più chiamate. Un rifiuto
di un fornitore remoto reale è **non eseguito**.

### Proposta da decidere

Mantenere la stima attuale come minimo. Per contenuti con molte scritture
dense o emoji, usare il conteggio effettivo quando già disponibile,
altrimenti provare un correttivo sul solo contributo di quei caratteri.
Misurare separatamente i caratteri ideografici, arabi e le sequenze di
emoji e calibrare per vocabolario prima di attivarlo. Evitare di applicare
a tutto il testo il caso peggiore delle emoji. Sul JSON rimane un errore
anche con soli caratteri ASCII. Budget residuo minore implica parti più
brevi, più chiamate e compattazione anticipata. Sulle finestre locali
piccole una sovrastima può provocare rifiuti inutili. Conservare il
prefisso stabile e confrontare i token dichiarati dal fornitore senza
registrare il testo. Nessuna modifica di prodotto per questo studio.

## D · Upstream

**Eseguiti** fetch reale e `npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit rispetto al rapporto precedente, punta `50b410e4e6`.
Nel lettore upstream restano la coda da 500 righe e il limite sul prefisso.
Nessuna PR di correzione individuata. Nessun import.

## Lacune e riproduzione

- **Eseguita** la prova comparativa Windows con
  `ATOMIC_AGENT_READ_TEST=1` e
  `node node_modules/vitest/vitest.mjs run src/agent/progress/read-coverage.test.ts src/tools/os/os-tools.test.ts src/tools/os/fs/fs-read-coverage.test.ts --maxWorkers=2`.
  Su main e su A, 100 verdi, un caso condizionale non eseguito e lo
  stesso errore `EPERM` creando il symlink in
  `sees a symlink and its target as one file`. La prova non supera
  la creazione del collegamento su questo host. Le anomalie dei processi
  shell osservate nella sandbox non si sono riprodotte fuori dalla sandbox.
  Nessun test disattivato.
- La copertura riguarda la prima consegna prevista per il batch.
  Una riduzione successiva della cronologia o il rifiuto dell'intera
  richiesta cloud non ricalcolano retroattivamente il registro.
  Il confronto tra parti non sopravvive al riavvio o all'espulsione
  dell'impronta. Una modifica a parità di dimensioni fuori dalla zona
  confrontata può sfuggire.
- **Non eseguite** la suite integrale su tutti gli host e la verifica
  esaustiva delle combinazioni di formati, segreti e confini di scansione.
  Il controllo con sentinella riguarda i casi e i canali raccolti.
  Una riga unica che supera la scansione richiede un file più piccolo.

## PR e GitHub Actions

Ordine consigliato A, B, rapporto. Tre rami separati da main. A e B
toccano porzioni diverse del limite di batch. Nessun ramo di prova.
Nessuna PR unita. La [verifica Windows di #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493)
rimane rossa. Ramo lasciato invariato.

**Eseguiti** su tutti i rami `lint`, `imports:check`, `typecheck:tests`
e `docs:check`. Nessun errore di tipo nuovo rispetto ai 659 diagnostici
già registrati. Il primo controllo del rapporto ha richiesto i metadati
Status e Owner, aggiunti prima di aprire la PR. **Eseguito** anche
`git merge-tree --write-tree` con main e fra tutte le coppie della notte,
senza conflitti.

**Eseguita** la lettura delle PR aperte alle 09:45 CET dopo l'apertura
della PR del rapporto. Tutte le PR della notte hanno base main. Il commit
che registra questa fotografia riavvia i controlli del solo rapporto.

| Ordine e livello | PR | Testa | Verdi | In corso | In coda | Saltati | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 · sicurezza | [#706](https://github.com/Edo771977/Atomic-Agent/pull/706) | `52ae0df558` | 12 | 11 | 0 | 0 | 0 |
| 2 · sicurezza | [#707](https://github.com/Edo771977/Atomic-Agent/pull/707) | `3e5da71070` | 12 | 11 | 0 | 0 | 0 |
| 3 · doc/test | [#708](https://github.com/Edo771977/Atomic-Agent/pull/708) | `86315522d0` | 0 | 0 | 18 | 0 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | `56ab053911` | 14 | 0 | 0 | 0 | 1 |
