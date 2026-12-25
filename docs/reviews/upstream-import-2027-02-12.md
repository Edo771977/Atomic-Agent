# Notte 70 · Lettura PDF interrompibile e limiti dei documenti HTML

Status: review
Owner: docs/reviews/

Rilievi del **25 dicembre 2026**, ora italiana CET. La data del nome segue
la sequenza dei rapporti. **Eseguiti** su Windows x64 del proprietario,
Node 26.13.1, `git fetch origin main` e i due controlli con
`git merge-base --is-ancestor`. La base `18b44ccc24` contiene #696
(`18b44ccc24`) e #697 (`b3412daec6`).

**Eseguita** indica una prova sull'host reale. **Simulata** identifica
fixture, mock e varianti di laboratorio. **Non eseguita** segnala una
lacuna. Le misure di processo riportate sotto sono eseguite anche quando
l'ingresso è simulato. Nessun documento personale è incluso nel repository.

## A · PDF nel pool dei documenti

### Prova preliminare

**Eseguita prima del cambio di prodotto** con il banco della notte 69.
**Simulata** la sostituzione in fase di bundle, togliendo solo il ritorno
anticipato in presenza di canvas. Ogni processo breve ha letto XLSX, PDF,
XLSX, PDF in quattro worker successivi. Per ogni configurazione un altro
processo ha ripetuto 20 volte la coppia. Ambiente del worker vuoto,
vecchia generazione 384 MiB, giovane 32 MiB, stack 4 MiB.

| Configurazione | Processi brevi riusciti | Coppie nello stesso processo | Letture | Picco RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| Node con canvas | 100/100 | 20/20 | 440 | 88 |
| SEA con canvas accanto | 100/100 | 20/20 | 440 | 93 |
| SEA senza canvas | 100/100 | 20/20 | 440 | 92 |

**Eseguiti** il controllo della risoluzione del pacchetto al lancio, della
mappa `process.report.getReport().sharedObjects` ai messaggi dei worker,
della cache nativa, del ripristino di `Module._load` e dei due flussi di
uscita. Nessuna caduta, Skia o avviso. Un solo digest per formato su tutti
i risultati completi.

### Fedeltà, cause e memoria

**Eseguito** il confronto completo di 43 PDF con main sia nativo sia
senza pacchetto. Per ciascuno, fino a 1.000 pagine e poi intervallo 2–3
con massimo una pagina, senza separatori né tabelle. **86/86** risultati
del worker identici a entrambi i riferimenti, inclusi avvisi, pagine
estratte e `textLayer`. Skia presente solo nel riferimento nativo.

**Eseguite** esportazioni da Word, Excel, Chrome e LibreOffice Writer e
Calc (contenitore locale). **Simulati** i contenuti. Completano il corpus
i campioni del progetto e fixture locali con Type3, CID e CJK con font
incorporato, arabo, ebraico, greco, cirillico, devanagari, rotazione di
testo e pagina, moduli compilati, annotazioni, link, tabelle, colonne,
raster puro e misto, cifratura con apertura senza password, 250 pagine
con 623.890 caratteri e 1.000 pagine. **Simulati** i tre costruttori
con proxy su tutti i 43 PDF. Nessuna istanza né accesso a proprietà di
`DOMMatrix`, `Path2D` o `ImageData`. **Non eseguito** rendering grafico.

**Eseguita** la lettura delle seguenti fixture **simulate**. Il worker
lascia passare messaggi fissi. Gli altri diventano una diagnosi generica
senza contesto del parser. Nessuna opzione password aggiunta.

| Caso | Esito |
| --- | --- |
| Vuoto | `The PDF file is empty, i.e. its size is zero bytes.` |
| Testo rinominato e PDF troncato | `Invalid PDF structure.` come su main |
| Riferimento alla radice errato | `Invalid Root reference.` |
| File protetto | `No password given` |
| Password errata | `Incorrect Password` eseguita direttamente in PDF.js e verificata nel filtro. Simulata nel test unitario, non eseguibile via comando |
| Seconda pagina irrecuperabile | Prima pagina conservata e avviso `page 2: failed to extract (Page dictionary kid reference points to wrong type of object.)` |

**Eseguita** una prova aggiuntiva su una pagina sintetica con 1.080.000
frammenti sovrapposti. A 384 MiB il worker esaurisce l'heap, a 1.024 MiB
completa la lettura (circa 715 MiB RSS nel banco). Con lo stack Office
da 8 MiB il layout di righe enormi poteva riuscire dove main ripiegava
sull'ordine del flusso, producendo 540.024 caratteri contro 3.240.012.
Con 1.176 KiB per il solo PDF, approssimazione dello stack principale
più la riserva del worker, il secondo tentativo ha restituito 3.240.012
caratteri dopo un solo esaurimento. I limiti di heap 384/1.024 MiB sono
**simulati** tramite il punto di iniezione del pool. In produzione valgono
i due limiti dinamici di Office. Non è garantita la stessa soglia di
overflow su altre versioni di V8.

**Eseguita** la scadenza reale su 4.000 pagine sintetiche. Pagina 2 da
sola in 439 ms, picco 134 MiB. Lettura estesa interrotta a 120.011 ms,
picco 179 MiB, prefisso di 16.384 caratteri dalla pagina 1,
`truncated` e suggerimento `pagesFrom, pagesTo or maxPages`. In caso
di Stop l'estratto viene scartato.

**Eseguite** 14 verifiche per versione nei processi figli, due tipi
(document e research) per sette casi. Identici esiti completi su main e
sul ramo per citazioni, testo, scansione, file protetto, oltre 200 pagine,
oltre 8 MiB e timeout richiesto di 1 ms. Invariati vecchia generazione
256 MiB e massimo 15 s. **Simulato** il motore OCR iniettato nei test
esistenti. **Non eseguito** OCR con motore esterno.

### SEA e interruzioni

**Eseguita** la build locale senza pubblicazione. Solo il worker dei
documenti definisce `import.meta.url` dal percorso dell'eseguibile.
Il suo sorgente incorporato, estratto dal bundle finale ed eseguito
in una SEA isolata, restituisce lo stesso risultato da un'altra
cartella senza dipendenze adiacenti. La TUI completa, se si toglie anche
`better-sqlite3`, non parte su main né sul ramo. **Eseguiti** 20 avvii
di lettura nella stessa TUI senza cartelle `node_modules` con SQLite
esterno via `NODE_PATH` (mediana 303 ms), dopo un primo timeout del banco
in attesa dell'interfaccia. Altre 20 letture con il solo pacchetto SQLite
nel layout dell'installazione, senza canvas, mediana 302 ms.

**Eseguite** le prove Windows in ConPTY, da un progetto con spazi.
**Simulati** il fornitore locale e i documenti. Le latenze per il PDF
piccolo includono il percorso fra due chiamate al fornitore locale.
Misure indicative con altri controlli attivi.

| 20 letture con canvas installato | Main | #698 |
| --- | ---: | ---: |
| Mediana PDF piccolo | 58,83 ms | 320,36 ms |
| RSS iniziale | 248,41 MiB | 253,56 MiB |
| Picco residente del processo | 417,17 MiB | 459,86 MiB |
| Dimensione SEA | 120.445.256 byte | 122.205.512 byte |

Costo mediano osservato +261,53 ms e +1.760.256 byte sulla SEA.
**Eseguiti** 20 Stop con Esc e 1 dopo aver osservato un nuovo thread
attivo sul PDF grande. Tra conferma e fine del thread mediana 14,13 ms,
massimo 28,61 ms. Riscontro sul terminale in mediana 97,62 ms. Tutte le
letture normali successive riuscite. Venti uscite con doppio Ctrl+C durante
la lettura, codice zero, mediana 202,77 ms e massimo 645,71 ms. Nessuna
caduta né processo residuo identificato per PID e istante di creazione.

**Eseguita** una sessione Fusion in ConPTY con tre incarichi PDF, XLSX e
DOCX in ordine ruotato. Due slot di lettura e un posto in coda, almeno
due thread attivi osservati. Dieci Stop, 30 registrazioni di una chiamata
ciascuna e 30 esiti annullati, mediana 22,15 ms fino alla scomparsa dei
thread attivi. Nessun sentinel di configurazione o ambiente nelle richieste
registrate, nel terminale, nella cronologia o nei trace controllati.
**Eseguite** inoltre 20 letture via sidecar di PDF malformati **simulati**,
con un sentinel distinto per file. Diagnosi presente, nessuna traccia
dei sentinel nei frame, nei risultati, negli avvisi, nei log e nello
stato persistente controllato.

**Eseguite** 20 serie di letture da sottocartella con spazi, nome breve
Windows 8.3, junction e V: temporanea con `subst`. Il symlink Windows
richiede un privilegio assente (1314). **Eseguite** altre 20 letture
su symlink reali in un contenitore Linux senza rete.

## B · Documenti lunghi, [#279](https://github.com/Edo771977/Atomic-Agent/issues/279)

**Propongo di aumentare soltanto il tetto del ripiego in testo semplice
dell'HTML autonomo**, da 393.216 a 1.572.864 caratteri. Conservare i limiti
Markdown e quelli condivisi da posta ed EPUB. Il ripiego più lungo salva
la fine della pagina da 1.156.014 caratteri senza impegnare Turndown.
Resta necessario avvisare del taglio oltre la soglia e rispettare
`maxBytes`. Nessun cambio di prodotto o PR per questa diagnosi.

**Eseguite** su main le letture con `buildOsFsReadDocumentTool` e
`DocumentExtraction` reali. **Simulati** i contenuti e le varianti ×2 e
×4. Un hook di caricamento nel solo worker cambia le costanti indicate
nel JS compilato, lasciando intatti i sorgenti. A ×1 il worker usa il
percorso ordinario. Un processo nuovo per cella, fino a tre prove parallele,
nessun limite V8 in `NODE_OPTIONS`. Valori indicativi per una singola
esecuzione, non percentili. Ogni coppia riporta **ms fino alla risposta
del worker / picco RSS del processo in MiB** campionato ogni 3 ms.
La colonna perdita misura il contenuto, al netto dei marcatori Markdown.
Una frase campione contiene una sola occorrenza di «giorno».

| Documento simulato e limite variato | Main | ×2 | ×4 | Perdita su main e risultato |
| --- | ---: | ---: | ---: | --- |
| Pagina, 1.100 paragrafi, output 589.824 | 609 / 171 | 659 / 174 | 656 / 176 | Mancano 4.197 frasi su 11.000 e tutti i grassetti. A ×2 testo intero e 1.100 grassetti |
| Pagina salvata, 1.000 paragrafi con sezioni, sorgente 786.432 | 280 / 93 | 758 / 205 | 738 / 207 | Mancano 2.207 frasi su 9.000. Alzare solo la sorgente sposta il blocco all'output |
| Stessa pagina, sorgente e output insieme | 256 / 92 | 607 / 213 | 593 / 211 | A ×2 tornano tutte le frasi e la formattazione |
| 7.600 paragrafi, 30.000 nodi | 245 / 95 | 1.851 / 261 | 1.868 / 251 | Perse 1.550 frasi su 7.600. A ×2 tornano 7.600 grassetti e il finale |
| Manuale, 2.000 paragrafi, solo ripiego 393.216 | 238 / 92 | 245 / 93 | 251 / 93 | Delle 20.000 frasi restano 6.803, 13.606 e 20.000. Sempre testo semplice |
| Manuale, sorgente e output insieme | 275 / 92 | 1.373 / 210 | 1.371 / 202 | A ×2 torna anche Markdown, 1.164.017 caratteri |
| Libro HTML, 3.000 paragrafi, solo ripiego | 216 / 94 | 223 / 93 | 223 / 94 | Restano 6.803, 13.606 e 27.212 frasi su 30.000. Anche ×4 ha un limite |
| EML, 52 citazioni annidate, profondità 32 | 207 / 88 | 205 / 88 | 209 / 87 | Nessuna delle 624 frasi persa. Venti livelli appiattiti, a ×2 recuperati |
| EML, 480 citazioni, output | 358 / 157 | 341 / 156 | 345 / 169 | Nessuna delle 11.040 frasi persa. A ×2 tornano 480 grassetti |
| EML, 20 parti da 1.200 paragrafi, lavoro condiviso | 1.048 / 189 | 1.270 / 188 | 1.268 / 189 | Tutte le 24.000 frasi presenti, da 14 a 20 parti formattate |
| EPUB, 4 capitoli da 1.500 paragrafi, lavoro condiviso | 714 / 195 | 712 / 194 | 699 / 193 | Tutti e quattro formattati in ogni variante |
| EPUB, 12 capitoli da 1.500 paragrafi, lavoro condiviso | 1.238 / 228 | 1.280 / 226 | 1.265 / 229 | Tutte le 18.000 frasi presenti. Solo l'ultimo capitolo perde la formattazione su main |
| EPUB, 12 capitoli da 11.000 frasi, output | 3.219 / 251 | 3.822 / 279 | 3.216 / 275 | Sempre 8 capitoli su 12, 44.000 frasi da riprendere con `pagesFrom=9`. A ×2 tornano 8.800 grassetti |

Il lavoro condiviso ordinario è il 30% di `maxBytes`, con minimo 128 Ki
e massimo 3 Mi unità. Nella variante si moltiplica il risultato di questo
calcolo. L'HTML autonomo usa il tetto separato di testo semplice.
Mail ed EPUB usano la finestra del contenitore. Il libro di quattro
capitoli è un controllo di fedeltà ispirato alla #690.

### Costo dei gruppi larghi

**Eseguite** letture dei tre campioni **simulati** della notte 67.
`wide6k` usa 260.000 caratteri e 6.000 coppie strong/testo,
`wide6kb` ne usa 500.000 e 6.000 coppie b/i, `nest4i` quattro livelli
con 2.950 coppie em/testo ciascuno dopo 260.000 caratteri. Per le righe
HTML si varia solo la causa del ripiego. Per le righe EML con 20 ripetizioni
si moltiplicano insieme soglia dei fratelli (6.000), lavoro di unione
(3.145.728), nodi e lavoro condiviso.

| Caso | Main | ×2 | ×4 |
| --- | ---: | ---: | ---: |
| wide6k, lavoro di unione | 190 / 88 | 2.615 / 203 | 2.634 / 194 |
| wide6kb, lavoro di unione | 195 / 89 | 4.402 / 229 | 4.544 / 251 |
| nest4i, nodi | 204 / 91 | 5.230 / 229 | 5.450 / 231 |
| wide6k, EML | 377 / 124 | 30.996 / 275 | 56.940 / 276 |
| wide6kb, EML | 393 / 146 | 41.404 / 325 | 45.730 / 334 |
| nest4i, EML | 485 / 134 | 21.329 / 295 | 39.406 / 307 |

Se si varia **solo il ripiego**, wide6k conserva 272.004 caratteri,
nest4i 283.603 e wide6kb passa da 393.216 a 512.004 già a ×2,
recuperando gli ultimi 118.788 caratteri. Le tre serie main / ×2 / ×4
in ms e MiB sono rispettivamente 263/87, 265/88, 244/88 per wide6k,
275/88, 250/91, 247/91 per wide6kb e 263/89, 258/90, 266/89 per nest4i. Il vantaggio di rendere
interrompibile il worker non riduce il lavoro cumulativo di conversione.

### Cosa vede l'agente

**Eseguito** il controllo separato di testo estratto, `fullOutput`,
`summary` e segnalazioni. Con `maxBytes=65536` la pagina da 11.000 frasi
si ferma a 65.536 byte sia su main sia con output ×2. I marcatori Markdown
riducono da 1.134 a 1.126 le occorrenze rimaste. Con `maxBytes=524288`
il manuale recuperato a ×4 conserva 9.071 frasi, perde il finale e segnala
il taglio. Sul ripiego autonomo di main il taglio interno a 393.216 è
segnalato da un avviso anche quando `details.truncated` resta falso.

Il compressore tiene le ultime 5.000 righe non vuote. Per i 7.600 paragrafi
a ×2 il testo completo ha 524.417 caratteri, il riassunto 339.959 e 4.999
occorrenze. I dodici capitoli ordinari a ×2 passano da 1.242.445 caratteri
a 339.456 e 4.990 occorrenze. Nel libro più lungo il tetto predefinito
di 5 MiB rinvia il nono capitolo e il riassunto mostra 49.870 delle
88.000 frasi lette. Alzare i limiti di conversione da solo non rende
disponibile l'intero libro in un turno.

## C · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`. Nessun import o candidato avviato.

## Controlli, lacune e PR

**Eseguiti** otto test nuovi prima rossi su main e poi verdi per 20
esecuzioni consecutive della versione finale. Le prove con thread reali
richiedono `ATOMIC_AGENT_WEB_WORKER_TEST=1`, senza `NODE_OPTIONS`.
**Simulati** il timeout del pool nel test unitario, l'import fallito e il
punto di attesa dopo la prima pagina per rendere deterministico lo Stop.
**Eseguiti** 493 test mirati verdi nei 70 file di `read-document`,
`document-check.test.ts`, `delivery-check.test.ts` e `artifact-run.test.ts`.

**Eseguito** anche il confronto più ampio. In PowerShell, con la stessa
variabile opt-in e `NODE_OPTIONS` vuota, si riproduce con
`node node_modules/vitest/vitest.mjs run src/tools/os/read-document src/tools/verify --maxWorkers=3`.
Nel sandbox 66 fallimenti sul ramo, tutti presenti fra i 74 di main,
inclusi errori di autorizzazione dei link e timeout dei comandi. Sul PC
fuori sandbox il ramo ha registrato 8.840 successi, 15 fallimenti e 15
test esclusi dalle condizioni esistenti. Ripetendo il comando sui soli
quattro file interessati, `src/tools/verify/{check-script-syntax,impeccable-check,run-verify,verify-isolation}.test.ts`
(elencare i quattro percorsi separatamente), 9 fallimenti sul ramo,
tutti riprodotti fra i 14 su main. Riguardano l'arresto dei processi,
il rilevatore, i servizi di prova e l'isolamento delle copie.
Nessuna modifica a questi test, alle attese o alle quarantene.

**Non eseguite** la suite locale integrale, le prove su macOS o Windows
ARM64, la lettura da un secondo disco fisico e una sessione con un
fornitore esterno. **Eseguiti** lint, imports:check, typecheck:tests
e docs:check per i due rami. Nessun errore di tipo nuovo. Per A anche
build e controllo TypeScript degli script. **Eseguito** il controllo
`git merge-tree --write-tree` con main e fra i rami. Nessun conflitto.
Nessun ramo di prova da eliminare. Nessuna unione effettuata.

**Eseguita** la lettura di GitHub Actions alle 17:34 CET. I conteggi
si riferiscono alle teste indicate. Il push che registra questa lettura
riavvia la CI della #699. Entrambe le PR partono da main. L'ordine è
consigliato dopo revisione e la #698 resta in bozza fino a CI verde.
La [prima esecuzione bubblewrap root](https://github.com/Edo771977/Atomic-Agent/actions/runs/51813395467/job/160183382191)
ha segnalato `Premature close` in `sandbox-git-integration.test.ts`
su Linux x64. Il [nuovo tentativo](https://github.com/Edo771977/Atomic-Agent/actions/runs/51813395467/job/160185653839)
è verde. La [verifica Windows di #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493)
rimane rossa sul ramo preesistente, lasciato invariato.

| Ordine e livello | PR | Testa | Verdi | In corso | In coda | Saltati | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 · sicurezza, bozza | [#698](https://github.com/Edo771977/Atomic-Agent/pull/698) | 6c31403255 | 12 | 11 | 0 | 0 | 0 |
| 2 · doc/test | [#699](https://github.com/Edo771977/Atomic-Agent/pull/699) | abcbcbe0a5 | 0 | 3 | 15 | 0 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | 56ab053911 | 14 | 0 | 0 | 0 | 1 |
