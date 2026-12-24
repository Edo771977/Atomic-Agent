# Notte 68 · Stop durante la lettura, permessi Node e memoria su Windows

Status: review
Owner: docs/reviews/

Rilievi del **24 dicembre 2026**, Windows x64 del proprietario, Node 26.13.1.
Il nome del rapporto continua la sequenza concordata. **Eseguiti** il fetch
di main e tre controlli di ascendenza. La base `c33afe7767` contiene
#685 (`0ca642fc97`), #689 (`c40aaf1e8a`) e #691 (`c33afe7767`).
Ogni ramo parte da quella base. Nessun candidato avviato, import o merge.

## A · Lettura interrompibile

La [#690](https://github.com/Edo771977/Atomic-Agent/pull/690) è stata chiusa
senza unione. **Simulata in revisione** una lettura con i valori predefiniti
di quattro capitoli da 3.500 paragrafi. La proposta perdeva la formattazione
in tre capitoli, main in nessuno. La #692 riparte da main e conserva i budget
di rendering.

Il dispatcher mantiene percorso, lettura, limite di ingresso MSG, taglio
UTF-8 e compressione finale. Le regole di ambito, approvazione e mascheramento
restano nel percorso di chiamata del runtime. HTML, EML, MBOX, MSG ed EPUB
passano sempre in un nuovo thread, anche se piccoli. I lettori iniettati
dai test restano locali. Il thread riceve i byte e le opzioni pertinenti.
Il dispatcher aggiunge il nome del file agli errori di apertura MSG. I buffer
esclusivi si trasferiscono, le viste parziali e i buffer del pool si copiano
in memoria esclusiva. Nessun percorso, configurazione o canale di lettura
viene passato all'estrattore. Un thread Node condivide i permessi del processo.
Questo isolamento riguarda l'esecuzione dei parser, senza sandbox del sistema
operativo.

### Fedeltà e scadenza

**Eseguito** il confronto dei risultati serializzati del tool compilato su
**32 file simulati**, stessi percorsi assoluti. Identici tutti i digest,
inclusi testo restituito, avvisi, conteggi, pagine e troncamento. Comprende
i 17 file grandi della [Notte 67](upstream-import-2027-02-09.md), i cinque
ordinari, sei libri, due file minuscoli, una mail con data e un MSG portato
a 32 MiB. Per i campioni della Notte 67 si usa `maxPages=500`, per i sei
nuovi libri i valori predefiniti.

**Simulata** anche la parità prima della compressione del risultato. Confronto
profondo fra estrattore di main e risposta del worker, inclusi i capitoli
che il riassunto finale non mostra.

| EPUB, capitoli × paragrafi | Capitoli estratti | Link conservati su entrambi | Avvisi su entrambi |
| --- | ---: | ---: | ---: |
| 1 × 1 | 1 | 1 | 0 |
| 3 × 15 | 3 | 3 | 0 |
| 4 × 3.500 | 4 | 4 | 0 |
| 6 × 500 | 6 | 6 | 0 |
| 12 × 2.000 | 12 | 10 | 2 |
| 50 × 50 | 50 | 50 | 0 |

Ogni capitolo contiene titolo, corsivi e un collegamento. Il caso da 12
capitoli incontra già il limite di main. **Simulati** anche un secondo MSG
CFB di esattamente 33.554.432 byte con data MAPI, testo Unicode e allegato,
una EML ISO-8859-1 con oggetto codificato e data +0530, e input di circa
32 MiB per HTML, EML e MBOX. Risultati identici. I confronti sono stati
eseguiti con `TZ=Asia/Kolkata` e lingua italiana nella prima serie,
`TZ=America/Los_Angeles` e lingua inglese nella seconda. L'ambiente del
worker resta vuoto. Nessun valore locale da inoltrare nei casi misurati.

**Eseguite** letture seriali dei medesimi file **simulati** su Windows.
Una lettura completa per cella, in millisecondi. Il ritardo è il massimo
intervallo osservato fra battiti richiesti ogni 5 ms, inclusi inizio e fine.
Le serie hanno carichi concorrenti diversi.

| Campione | Tempo main | Tempo #692 | Ritardo main | Ritardo #692 |
| --- | ---: | ---: | ---: | ---: |
| HTML 3.900 | 814 | 1.883 | 814 | 17 |
| EML 20 × 900 | 2.546 | 4.744 | 2.534 | 85 |
| EML 20 × 3.000 | 3.479 | 6.449 | 3.474 | 82 |
| EML 20 × 2.999 | 3.993 | 6.853 | 3.989 | 81 |
| MBOX 20 × 2.999 | 3.324 | 6.897 | 3.319 | 86 |
| MSG 20 × 2.999 | 3.136 | 6.841 | 3.130 | 90 |
| EPUB 20 × 2.999 | 3.726 | 7.253 | 874 | 80 |
| MSG da 32 MiB con corpi ripetuti | 3.347 | 7.424 | 3.338 | 90 |

La lettura completa ha richiesto più tempo. Il thread principale ha potuto
ricevere Stop. La scadenza di **120 secondi** parte dopo l'I/O, oltre 16
volte i 7,424 s del caso più lento della serie finale. Alla scadenza il primo
frammento già ricevuto, fino a 16.384 unità UTF-16, può tornare con avviso e
troncamento. Senza estratto viene comunicata l'interruzione. Il consiglio
di restringere l'intervallo riguarda EML, MBOX ed EPUB, con `maxPages` solo
per gli ultimi due. Stop scarta anche i frammenti. **Simulata** la scadenza
con timer controllato. **Non eseguita** un'attesa reale di due minuti.

### Memoria e costo

**Eseguita** la lettura contemporanea di due copie del MSG da 32 MiB con
corpi ripetuti. Due risultati completi, RSS del processo da 181,9 a 488,1
MiB campionata ogni 5 ms. Il limite di 384 MiB per la vecchia generazione
di V8, con 32 MiB per la giovane e stack da 4 MiB, è bastato nei casi
misurati. Buffer esterni, codice e memoria nativa concorrono alla RSS.
**Eseguito** anche un EPUB **simulato** al limite dell'archivio, 256 MiB
decompressi con parti fino a 64 MiB. Stesso digest e due avvisi su entrambe
le versioni. Tempo main / ramo di 2.590 / 2.713 ms, picco RSS campionato
di 404 / 769 MiB. Il campionamento dal thread principale può perdere picchi
durante il lavoro sincrono di main.

Due letture MSG comportano già circa 306 MiB di incremento in questa prova.
Per questo ogni runtime ammette due letture in parallelo e tiene in attesa
fino a 32 richieste prima di leggere i byte. Il limite di 32 è una scelta
operativa per assorbire più turni contemporanei. Oltre tale limite si può
riprovare. La coda web è indipendente. Nessun worker resta caldo.

**Eseguito** il confronto sui piccoli file **simulati**. Prima chiamata
di ciascun formato nello stesso processo, poi mediana delle dieci successive.
HTML precede EML. Il primo caricamento di librerie comuni incide su HTML.

| Formato | Prima main / #692, ms | Aumento, ms | Successive main / #692, ms | Aumento, ms |
| --- | ---: | ---: | ---: | ---: |
| HTML | 99,17 / 156,07 | 56,90 | 1,04 / 144,02 | 142,99 |
| EML | 5,58 / 136,84 | 131,26 | 0,70 / 140,09 | 139,39 |

**Eseguiti** build, bundle e produzione locale di entrambe le SEA senza
firma. Eseguibile da 118.975.304 a 119.214.408 byte (+239.104). Tre avvii
per versione in ConPTY, ordine alternato. Mediana fino alla comparsa di
`[ctrl+c]` da 4.346 a 4.207 ms. A riposo dopo due secondi, RSS mediana da
233,57 a 244,13 MiB, memoria privata da 234,34 a 244,26 MiB. Diciotto thread
in entrambi i casi. La dispersione degli avvii non consente di concludere
che la nuova versione sia più veloce.

### Stop, chiusura e isolamento

- **Eseguita** la SEA in ConPTY con provider locale e messaggi **simulati**.
  Lettura normale iniziale e dopo ogni Stop. Venti mail ostili, Esc e 1
  venti volte. Dalla conferma alla scomparsa del thread attivo, minimo /
  mediana / massimo di 14,58 / 28,77 / 37,05 ms. Fino al messaggio a schermo
  28,69 / 48,97 / 249,79 ms. Nessun carattere 1 inserito. Venti uscite
  con doppio Ctrl+C durante la lettura, 152,04 / 170,46 / 573,90 ms.
  Nessun processo residuo identificato per PID e nascita.
- **Eseguita** una sessione Fusion tramite sidecar compilato con provider
  **simulato**. Tre incarichi di lettura per turno, due parser attivi e una
  richiesta in coda. Dieci Stop, tutti e tre gli incarichi annullati ogni
  volta, poi lettura ordinaria. Minimo / mediana / massimo 59,97 / 84,00 /
  426,36 ms. Una serie intermedia si è fermata all'osservazione della CPU
  dopo otto iterazioni, senza rilevare due thread nel campione. La serie
  completa successiva ha superato la stessa verifica. Una prima sonda
  ConPTY includeva anche thread preesistenti. La serie finale identifica
  quelli nuovi prima di misurarne la scomparsa.
- **Eseguita** la ricerca dei sentinel di ambiente, configurazione e
  credenziali fittizie nelle richieste raccolte, escluso l'header di
  autenticazione atteso, nei frame del sidecar, nel terminale, negli errori
  e nello stato isolato, inclusi trace e cronologia, esclusa la configurazione
  di origine. Nessuna corrispondenza nelle serie finali.
- **Simulato** su main lo Stop durante I/O pendente. Nessuna risposta entro
  500 ms. Altri otto test inizialmente rossi per l'assenza del gestore.
  Il test di saturazione aggiunto durante lo sviluppo ha riprodotto l'attesa
  senza limite prima della correzione. **Eseguiti** i worker reali con
  `ATOMIC_AGENT_WEB_WORKER_TEST=1`, ciclo controllato, esaurimento heap,
  stack, errore, uscita, web occupato e recupero. Suite documenti, web e
  lifecycle, **948 successi su 110 file**. Venti ripetizioni del nuovo file,
  tutte verdi. Nessuna attesa esistente modificata.

### PDF e Office, solo fattibilità

**Eseguito** un banco locale con thread Node, ambiente vuoto, medesimi limiti
e documenti **simulati**. Sorgente con risoluzione .ts, moduli compilati da
`npm run build` e SEA di prova che incorpora bundle CommonJS separati. La
memoria è heap usato a fine estrazione nella SEA, in MiB. I byte sono la
dimensione minificata di ciascun worker autonomo, non sommabili per via delle
dipendenze condivise. Nessuna di queste migrazioni è nella #692.

| Formato | Sorgente | Build | SEA di prova | Heap MiB | Byte worker |
| --- | --- | --- | --- | ---: | ---: |
| PDF, canvas disponibile | OK | OK | testo con avviso | 16,6 | 1.752.428 |
| PDF, assenza simulata | OK | OK | testo con avviso | 20,8 | 1.752.428 |
| DOCX, 60.000 paragrafi | OK | OK | OK | 134,0 | 550.057 |
| DOC attuale | errore temp | errore temp | errore temp | n.d. | 74.560 |
| DOC, prova su byte | OK | OK | OK | 5,3 | 73.468 |
| XLSX, 50.000 × 10 | OK | OK | OK | 205,4 | 997.311 |
| PPTX, 400 slide | OK | OK | OK | 12,6 | 196.663 |
| RTF, 70.000 paragrafi | OK | OK | OK | 66,4 | 3.080 |
| ODT, 60.000 paragrafi | OK | OK | OK | 47,7 | 196.954 |
| ODS, foglio minimo | OK | OK | OK | 5,6 | 198.715 |
| ODP, slide minima | OK | OK | OK | 5,6 | 197.762 |

- **Eseguito** PDF di 250 pagine. Il primo banco cumulativo si è chiuso con
  codice Windows 3221225477 al passaggio al PDF. Causa non isolata. In processi
  separati tutte e sei le combinazioni hanno restituito 623.890 caratteri.
  In sorgente e build si distinguono DOMMatrix e il sostituto ottenuto
  simulando il modulo assente. Nella SEA entrambe segnalano un valore
  `undefined` a `createRequire` e non risulta caricata DOMMatrix nativa.
  Occorre risolvere la base CommonJS, provare il canvas nativo realmente
  caricato e ricontrollare il ripristino di `Module._load` e il globale di
  PDF.js prima di migrare.
- **Eseguito** DOC OLE2 sintetico. Con ambiente vuoto il percorso temporaneo
  di Windows finisce in `undefined\temp`. Anche disponendo di una cartella
  valida, la terminazione forzata perderebbe il `finally`. La libreria
  installata accetta il Buffer e ha restituito lo stesso testo atteso nelle
  tre prove dirette. XLSX ha usato anche 42,2 MiB esterni nella SEA, RSS
  di processo campionata fino a 426 MiB nel banco cumulativo.
- **Verifica statica**, migrazione **non eseguita**. `runArtifactCheck` in
  `artifact-process.ts` collega già Stop e scadenza al processo figlio
  che chiama `evaluateDocument` tramite `artifact-reader.ts`. Il genitore
  chiude il figlio e risponde `uncheckable`. Se si riusa il worker, inoltrare
  lo stesso segnale e il tempo residuo fino a `extractDocument`, includendo
  il chiamante di ricerca. Mantenere i limiti di verifica, le opzioni DOCX
  senza file esterni e il limite specifico di pagine PDF.

## B · Opzioni Node

**Eseguito** su Windows con Node 26.13.1 `node --permission --allow-fs-vfs script.cjs`,
prima senza dati e poi con una pipe di otto byte. Lo script di prova è
partito in entrambi i casi. **Simulata** su main la decisione organizzativa
con e senza stdin. Il selettore restituiva `stdin` al posto di `file`.
Il divieto `node *script.cjs` restava efficace sulla riga intera in entrambi
i casi. Nessun aggiramento dimostrato.

Ora `--allow-fs-vfs` lascia visibile il file. Solo read e write consumano un
valore nel gruppo `--allow-fs-`. Un nome imprevisto dà `unknown`, quindi
richiesta umana con regola ask. Un deny organizzativo obbligatorio conserva
la precedenza sui comandi opachi. L'analisi personale conserva la vecchia
lettura del prefisso.

**Simulati** 12 casi rossi su main e verdi sul ramo, inclusi nomi futuri,
argomenti uniti, separati, ripetuti e quotati. Suite Node organizzativa,
3.556 successi. [Corpus W5.1a](w51a-corpus/README.md) con lancio sostituito
da stub, **0 differenze su 7.287**. **Non eseguita** una nuova prova Linux
26.15.1.

## C · Campionatore Windows

**Eseguita** sul PC la misura separata di avvio PowerShell (2.544 ms),
CIM (24.781 ms interni, 27.244 ms compreso l'avvio) e `taskkill /T /F`
su un processo di prova (21.782 ms). Nella sandbox PowerShell partiva in
239 ms ma CIM e taskkill fallivano. Le misure precedenti di 20,6 s al primo
campione e 39,4 s all'arresto provengono dalla Notte 67.

**Eseguito** il test rosso di main, con processo figlio e carico
**simulato**. Il comando è partito senza campione e il lanciatore ha
restituito 0. Un primo prototipo con contatori di sistema ha superato i tre
secondi e una verifica esterna ha trovato ancora il PID visibile. Il
campione scritto su stderr dal processo terminato mancava in una ripetizione.
La prova finale scrive il riferimento temporale su file prima di allocare.

Il compilatore .NET Framework di sistema produce un helper temporaneo.
Il comando sospeso entra in un Job Object privato prima del primo campione
e della ripresa. Le letture usano gli handle e registrano PID e istante
di creazione. L'arresto colpisce il job, inclusi i discendenti nati dopo
l'enumerazione. Codice 4 solo dopo handle terminati e gruppo vuoto. Codice
5 se il monitoraggio o l'arresto non sono verificabili. Su Windows
`--pid` osserva soltanto e segnala 5 oltre soglia. Un comando che esce
da solo con 4 viene riportato come 1. [Istruzioni](../testing/csv-sales-e2e.md).

**Eseguite** dieci prove finali sull'host, intervallo 1 s e limite 140 MiB.
Carico **simulato** da 192 MiB. Il tempo di arresto include l'allocazione,
dall'istante prima della crescita fino al ritorno del campionatore.
Controllo esterno del PID e verifica del record finale in ogni prova.

| Misura | Minimo ms | Mediana ms | Massimo ms | Entro obiettivo |
| --- | ---: | ---: | ---: | ---: |
| Primo campione prima della ripresa | 155 | 174,5 | 194 | 10/10 |
| Arresto verificato | 793 | 809,5 | 825 | 10/10 |

**Eseguiti** i sette test Windows, poi venti ripetizioni dei due nuovi casi
con `ATOMIC_AGENT_MEMORY_TEST=1`, tutte verdi. Incluse uscita del lanciatore,
sopravvivenza del figlio fino alla soglia, osservazione di un processo esterno
e uscita spontanea 4. **Non eseguita** la sessione reale della #106.

## D · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`.

## Lacune e controlli trasversali

**Eseguite** venti iterazioni su progetto in sottocartella con spazi,
percorso Windows 8.3, junction e unità temporanea V:. Letture EML sulle
quattro forme e comando normale campionato su una forma a rotazione.
**Non eseguito** il symlink nativo, Windows ha negato il privilegio 1314.
Il percorso via symlink nella matrice B è **simulato**. **Non eseguiti**
test locali Linux, macOS, Windows ARM64 o una prova con il compilatore
bloccato da criteri aziendali. Nessun ramo di prova da eliminare. Banco
locale fuori dai checkout e main di confronto in detached HEAD.

La memoria misurata copre i campioni indicati. HTML, EML e MBOX non hanno
un tetto generale di ingresso su main, quindi non è dimostrata l'equivalenza
per ogni dimensione. Resta il costo di creazione per i file piccoli. La
#692 rimane in bozza fino al completamento delle verifiche e della CI.
Le prove con provider simulato non sono sessioni con fornitori reali.

## PR e CI GitHub

**Eseguiti** lint, imports:check, typecheck:tests e docs:check su A, B, C ed E,
senza nuovi errori. Su A anche il controllo TypeScript degli script.
`git merge-tree --write-tree` pulito per i quattro rami con main e per
tutte le sei coppie della notte. Il rapporto
è indipendente. Ordine consigliato dopo revisione, con B e C indipendenti
dalla bozza A.

**Eseguita** la lettura GitHub alle 22:53 CET. Stato dei controlli sulle
teste indicate. L'aggiornamento del rapporto riavvia la CI della #695.
Nessuno dei controlli elencati risultava saltato a questa rilevazione.

| Ordine e livello | PR | Testa | Verdi | In corso | In coda | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 · sicurezza | [#693](https://github.com/Edo771977/Atomic-Agent/pull/693) | 482811b6ef | 12 | 11 | 0 | 0 |
| 2 · strumenti | [#694](https://github.com/Edo771977/Atomic-Agent/pull/694) | df71d99812 | 7 | 11 | 0 | 0 |
| 3 · sicurezza, bozza | [#692](https://github.com/Edo771977/Atomic-Agent/pull/692) | e211551bb0 | 12 | 11 | 0 | 0 |
| 4 · doc/test | [#695](https://github.com/Edo771977/Atomic-Agent/pull/695) | 6992fa04fc | 0 | 6 | 12 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | 56ab053911 | 14 | 0 | 0 | 1 |

La [verifica Windows della #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493)
è rossa sul ramo preesistente, lasciato invariato. Nessuna modifica alle
soglie, alle esclusioni dei test o a W10.2.
