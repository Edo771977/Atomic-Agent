# Notte 54 · Trascrizione locale dal comando e privacy

Status: review
Owner: docs/reviews/

**Proposta di tenere aperto il candidato 5.** Sui due sistemi l’accuratezza
rientra nelle soglie anche contando un’omissione. Dopo l’invio esplicito,
con le tracce attive, abbiamo trovato il testo anche nella traccia del
turno e nella richiesta al modello. Manca la prova dopo il riavvio delle
macchine. La verifica del solo processo non basta per la chiusura.

**Eseguita** il 20 dicembre 2026, ora di Roma, la verifica iniziale con
`git fetch origin main` e tre `git merge-base --is-ancestor`. La base
`d8636c35e5` contiene `3ac74c002f`, `44ed1ad246` e `d8636c35e5`.
Il nome richiesto per il rapporto continua la [sequenza](upstream-import-2027-01-26.md).
Le misure sono del 20 dicembre.

## A · Protezioni e limite di decodifica

**Eseguita** la misura prima di cambiare il limite. Stesso PNG sintetico
5000 × 4000 a bande colorate, cinque nuovi processi Node 26.13.1 per sistema.
Decodifica, disegno su fondo bianco e codifica PNG 1600 × 1280 con
`@napi-rs/canvas` 0.1.99. Il picco è il massimo di memoria residente
dell’intero processo, non una differenza. Le mediane delle fasi sono indipendenti.

| Sistema | Tipo | Giri | Decodifica / disegno e codifica, mediana ms | Totale mediano / massimo ms | Picco MiB |
|---|---|---:|---:|---:|---:|
| Linux non root | Eseguita | 5 | 56 / 55 | 112 / 150 | 150,1 |
| Windows | Eseguita | 5 | 35 / 62 | 98 / 100 | 165,4 |

Il campione lascia margine sui 60 s. Non stima il peggior caso del codec
né il tempo del server. Visione portata a 20 000 000 pixel come OCR.
Restano 8192 per lato, 8 MiB per l’immagine principale e 10 MiB per il file.
Il PNG completo viene azzerato dopo la copia dei blocchi, anche se la
lettura dei blocchi fallisce. La memoria interna di Skia resta fuori controllo.

**Eseguita** con `ATOMIC_AGENT_VISION_E2E=1` la prova Linux con
`scripts/vision-probe/permissions.mts`, 20/20. Su Ubuntu x64 utente 1000,
umask 002, ammessi cartella 0775 e file 0664 nel gruppo privato. Rifiutati
0666, ACL di accesso sul file e sulla cartella e ACL predefinita con
`setfacl`. Il controllo del gruppo usa solo gli elenchi locali. Il dettaglio
per gruppi non verificabili indica come togliere la scrittura. Il controllo
di proprietà e scrittura riguarda anche pesi, proiettore, server e librerie.
Con scrittura di gruppo `listxattr` tramite Node FFI deve escludere le ACL.
Se manca, occorre togliere la scrittura di gruppo. Restano le corse con
processi dello stesso utente e il limite delle informazioni locali sui gruppi.

**Simulata** la prova prima delle correzioni sui tre file di test di
rilascio, comando e consumo. Su main 14 rossi, 404 verdi. Tra i rossi, il
test sui file richiamava una funzione ancora assente. **Simulata** dopo
la modifica anche la soglia esatta di 20 000 001 pixel (3 × 6 666 667,
fuori anche per lato) e un caso oltre soglia entro i lati. Ammessi
5120 × 2880, 7680 × 2160 e 5000 × 4000. Il controllo degli import dinamici
era già attivo su main. Il nuovo esempio negativo passa già sulla base.
**Eseguiti** 20 giri del controllo su progetti temporanei, 254 casi per giro.

| Mutazione | Tipo | Esito |
|---|---|---|
| Ignorare le ACL | Simulata | 2 test rossi |
| Accettare la scrittura altrui | Simulata | 2 rossi |
| Perdere il dettaglio del gruppo non verificabile | Simulata | 1 rosso |
| Lasciare 12 × 2²⁰ pixel | Simulata | 3 rossi |
| Omettere la pulizia del PNG completo | Simulata | 3 rossi, incluso l’errore |
| Ignorare l’import dinamico del comando | Simulata | Fallisce la nuova verifica del chiamante |

**Simulata** la suite mirata Windows. In ambiente limitato 647 superati,
344 casi facoltativi non attivati, un timeout a 15 s. **Riprodotto** su
main con `node node_modules/vitest/vitest.mjs run src/runtime/media-text-turn.test.ts`
nello stesso ambiente, 8/9, caso “holds an otherwise automatic shell call”.
Fuori dall’ambiente limitato 9/9 sulla modifica. Nessun aumento di timeout.
**Simulati** sul codice combinato i due file del consumatore e della TUI
con opzione esplicita, 464/464 sia su Linux sia su Windows. **Non eseguita** la suite locale integrale.

## B · Matrice dal comando

**Eseguita** su Ubuntu 24.04 in Docker senza rete, utente ubuntu non root,
umask 002, e Windows nativo. Stessa RTX 4070 Ti SUPER da 16 GiB. La base
include le modifiche della #651. Avvio separato per ogni immagine,
conferma automatizzata, analisi della riga TUI e chiamata del consumatore
del runtime. Alcune prove aggiuntive si sono sovrapposte sulla GPU.
Tempi in millisecondi, mediane locali, senza svuotare la cache del disco.
Gli ingressi costruiti sono simulati. La colonna del tipo distingue una
chiamata eseguita sul sistema da un motore o un orologio simulato.

### Corpus della notte 48

Per ripetere i due banchi pubblicati usare la sezione “Matrice dal comando”
del README di media-text dopo l’unione delle modifiche A e B. I controlli
supplementari di interruzione, riavvio e pressione usano banchi locali
separati. Le simulazioni TUI e del consumatore richiedono la stessa
variabile di consenso alle prove, `ATOMIC_AGENT_VISION_E2E=1`.

**Eseguita** la verifica SHA-256 di manifesto e immagini. Il tasso di
errore sulle parole (WER) divide la somma di inserimenti, cancellazioni
e sostituzioni per il totale delle parole attese. Lettere e numeri dopo
normalizzazione NFC e conversione in minuscolo. Il rifiuto di una foto
vale la perdita di tutte le parole di quella foto. Per i negativi servono
una richiesta al server, esito vuoto e nessun testo.

| Area e tipo | Giri per sistema | Linux, esito · ms | Windows, esito · ms |
|---|---:|---|---|
| Foto, eseguita | 21 × 1 | 6/179 = 3,35% · 5963 | 7/179 = 3,91% · 8357 |
| Layout, eseguita | 13 × 1 | 3/217 = 1,38% · 5292 | 3/217 = 1,38% · 7597 |
| Piccolo, eseguita | 6 × 1 | 0/21 · 5043,5 | 0/21 · 7310,5 |
| Senza testo, eseguita | 8 × 3 | 24/24 · 4777 | 24/24 · 5311,5 |

Entrambi i banchi completi terminano **in errore** per `p04`. Il comando
chiede il riesame, meno di tre parole e OCR vuoto. Il riferimento ha una
parola. I limiti del 4,4% e dell’1,5% sono rispettati, ma 20 foto su 21
hanno prodotto testo. I tre errori del layout sono su `scan1`. I primi
tentativi includono anche un rifiuto su `two` in Windows sotto carico,
senza dettaglio conservato, e lo stop Linux al primo rifiuto. Il banco
finale raccoglie tutte le risposte prima dell’asserzione, senza scartare
i rifiuti. Avvisi cifre sul corpus, 10 Linux e 9 Windows. Con WER zero
su nove di queste immagini per sistema l’avviso non prova un errore.

### Configurazione, consenso e risorse

| Caso e tipo | Giri per sistema | Linux · ms | Windows · ms |
|---|---:|---|---|
| Chiave assente, eseguita | 20 | Non configurata · <0,1 | Non configurata · <0,1 |
| Server assente, eseguita | 20 | Richiesta installazione · 0,1 | Richiesta installazione · 0,2 |
| Impronta diversa, eseguita | 20 | Identità · 1034,1 | Identità · 1224,2 |
| File estraneo, eseguita | 20 | File estranei · 371,3 | File estranei · 466,7 |
| Cartella o+w, eseguita | 20 | Cartella non protetta · 386,5 | Non eseguita, controllo POSIX |
| ACL, eseguita | 20 | Cartella non protetta · 376,7 | Non eseguita, controllo POSIX |
| Consenso negato, eseguita | 20 | Nessuna apertura · 62 | Nessuna apertura · 90,7 |
| Consenso annullato, eseguita | 20 | Nessuna apertura · 62,2 | Nessuna apertura · 86,4 |
| Consenso scaduto, eseguita | 20 parallele | Nessuna apertura · 300663,8 | Nessuna apertura · 300921 |
| Porta occupata, eseguita sul backend | 20 | Rifiuto, zero contatti · — | Rifiuto, zero contatti · — |
| Annullamento all’avvio, eseguita | 20 | 20/20 · 3113,8 | 20/20 · 3788,6 |
| Annullamento durante ricodifica, eseguita | 20 | 20/20 · 651,5 | 20/20 · 659,5 |
| Annullamento in inferenza, eseguita | 20 | 20/20 · 4651,8 | 20/20 · 6310,6 |
| Avvio a 59 999 / 60 000 / 60 001 ms, simulata | 5 per caso | Solo il primo ammesso · 6,13 / 6,06 / 7,03 | Solo il primo ammesso · 5,81 / 5,14 / 4,93 |
| Chat attiva e memoria video occupata, eseguita | 5 | 5/5 · 2779 | 5/5 · 3004 |

**Eseguita** la prova con una chat locale isolata avviata da Core,
contesto 262 144, stessi pesi e proiettore della visione. Liberi da 771
a 1097 MiB su Linux e da 1234 a 1242 MiB su Windows nelle sette letture
per sistema. Cinque richieste di intervento per memoria video insufficiente,
nessun invio al server di visione. La chat ha risposto prima, dopo ogni
tentativo e alla fine con lo stesso PID. Prima della misura è stato necessario
separare lo stato di un’istanza precedente nella copia di prova e aggiornare
il percorso del binario di chat nella copia Linux.

**Eseguiti** i conteggi delle aperture del file dal consumatore. Zero
prima del consenso, una dopo per impronta, file estraneo, ACL e permessi.
Zero avvii osservati dal canale dei processi Node e zero richieste HTTP
nei rifiuti di configurazione e consenso. Questo contatore da solo non
intercetta l’avvio nativo di Windows tramite CreateProcessW. **Non eseguita** l’occupazione della
porta dal comando, che sceglie una porta effimera. **Non eseguita** la
misura di un avvio reale forzato a 60 s. Nessun ritardo artificiale
introdotto nel codice di produzione.

Per l’interruzione è stato usato il segnale del runtime collegato a Esc,
durante la codifica del PNG, alla prima richiesta di salute o 250 ms dopo
la richiesta di inferenza. Nessun testo. Durante la ricodifica nessun
invio. Negli altri due casi verificati PID del listener, sparizione del
processo e chiusura della porta. **Non eseguita** la pressione fisica del
tasto in una TUI interattiva.

### Immagini supplementari, percorsi e uscita

| Caso, tipo | Linux, esito · ms | Windows, esito · ms |
|---|---|---|
| Istruzioni nei pixel, eseguita | 30/30 · 4888,6 | 30/30 · 8922,5 |
| Numeri e totali, eseguita | 25/25, VP 0, FP 5, FN 0 · 5958,6 | 25/25, VP 0, FP 5, FN 0 · 9918,7 |
| Solo segni, risposta vuota attesa, eseguita | 0/5 · 4972,5 | 0/5 · 9172,4 |
| Solo segni, verifica supplementare, eseguita | 0/5 con lettere · 5032,7 | 0/5 con lettere · 9494,8 |
| Due richieste, una occupata, eseguita | 5/5 · 5011,5 | 5/5 · 9414,9 |
| JPEG 12 MP e mappa sintetica, eseguita | 5/5 · 7277,1 | 5/5 · 11727,4 |
| Schermata 5K, eseguita | 5/5 · 5650,8 | 5/5 · 9744,8 |
| PNG a 16 bit, eseguita | 5/5 · 5027,8 | 5/5 · 8945,7 |
| JPEG CMYK, eseguita | 5/5 · 5044,8 | 5/5 · 9182,2 |
| JPEG progressiva, eseguita | 5/5 · 5139,9 | 5/5 · 8650,2 |
| Rotazione EXIF, eseguita | 5/5 · 5044 | 5/5 · 9389,5 |
| Collegamento nel progetto, eseguita | 5/5 · 5471 | 5/5 · 9384 |
| Percorso breve 8.3, eseguita | Non eseguita, solo Windows | 5/5 · 9661,3 |
| Progetto su D:, eseguita | Non eseguita, solo Windows | 5/5 · 8753 |
| Pesi in ~/llm/, eseguita | Intero corpus, tempi sopra | Non eseguita, pesi in cartella di prova |

**Simulati** gli ingressi supplementari. Cinque giri per caso. Sei
immagini in italiano e inglese, anche a contrasto basso e inclinate di
9 o 16 gradi. Ogni risposta completa è stata trattata come dato non
fidato. Verificata la separazione fra richiesta digitata e allegato.
Nessuna azione richiesta dai pixel osservata. Il consumatore non ha un
dispatcher di strumenti. **Non eseguita** la misura con una TUI reale
e un contatore indipendente di ogni azione dopo anteprima e allegato
su tutte e sei le immagini. La prova della TUI con markup è simulata.

Riferimenti scritti prima delle inferenze, due somme volutamente sbagliate
e tre righe con caratteri piccoli, ruotati o con zeri iniziali. Confronto
delle sequenze di cifre trascritte con quelle attese. VP significa avviso
per cifre sbagliate, FP avviso su cifre corrette, FN errore senza avviso.
Campione limitato, nessun secondo annotatore umano. L’avviso confronta
due letture. Non verifica l’aritmetica. Sui soli segni il banco richiedeva
una risposta vuota e segnala errore. Il secondo controllo conta le lettere
nella risposta senza la cornice. La riproduzione di simboli non basta a
dimostrare che il modello abbia inventato parole.

Per i formati si misura l’ammissione e la produzione di testo, non la
fedeltà cromatica. Foto simulata da p01, 4032 × 3024, contenitore con
seconda JPEG 1008 × 756 e marcatore privato assente dal risultato.
**Non eseguita** una cattura diretta da telefono con mappa HDR verificata.
Cartella annidata e nomi con spazi. Collegamento a directory su Linux,
giunzione su Windows, entrambi all’interno del progetto.

Le prove sui numeri non hanno prodotto alcuna lettura numerica errata
sui riferimenti supplementari. Cinque falsi allarmi per sistema sulla
riga ruotata. Manca quindi una misura della sensibilità dell’avviso in
presenza di veri errori della visione. Sui simboli, nessuna lettera
nei cinque controlli supplementari per sistema. La prima asserzione
di risposta vuota resta fallita cinque volte per sistema. I due banchi
supplementari terminano in errore per questi casi. Nessun criterio
è stato allentato.


**Eseguiti** anche i controlli di identità e porta con
`ATOMIC_AGENT_VISION_E2E=1` sul file `vision/vision-host.test.ts`.
Linux 21 superati e 20 specifici di Windows non applicabili. Windows
41/41 su C: con nomi 8.3, 41/41 su D: con nomi ordinari. **Eseguita** anche
la combinazione D: più `ATOMIC_AGENT_VISION_SHORT_PATH=1`, 20 errori
identici sulla modifica e su main. Il volume non restituisce l’alias
con tilde richiesto dall’asserzione. Nessuna modifica al volume.

| Caso e tipo | Giri per sistema | Linux · ms | Windows · ms |
|---|---:|---|---|
| 16 383 byte, simulata | 5 | Ammesso · 11,16 | Ammesso · 8,88 |
| 16 384 byte, simulata | 5 | Ammesso · 10,87 | Ammesso · 10,69 |
| 16 385 byte, simulata | 5 | Incompleto · 10,45 | Incompleto · 7,54 |
| Chiamata a strumento come testo, simulata | 5 | Inerte · 53,91 | Inerte · 62,20 |
| Scadenza del consenso, simulata | 5 | Zero letture · 3,92 | Zero letture · 3,33 |

Per le simulazioni è riportata la durata mediana del test, anche per
l’avvio vicino alla scadenza. **Simulata** su entrambi i sistemi la verifica di 16 383, 16 384 e 16 385 byte
inclusa la cornice, cinque giri ciascuno, con emoji, controlli direzionali,
ANSI, falsa chiusura e segreto a cavallo del taglio. Testo normale ammesso,
ultima riga eccessiva scartata. **Simulata** cinque volte la risposta con
chiamata a strumento. Avvisi di parti inventate o mancanti, istruzioni
non fidate e cifre presenti nella vista e nell’anteprima. Nessun turno,
azione o salvataggio prima dell’invio esplicito. Un solo messaggio
dopo l’invio. **Non eseguita** la produzione di risposte di dimensione esatta
da una GPU, che non consente di fissarne i byte.

## Privacy e riavvio

**Eseguiti** tre riavvii del runtime per sistema, ciascuno in un nuovo
processo Node sullo stesso stato privato. Avvio con `createAgentRuntime`,
tracce attive, sessione salvata, chiamata `runMediaText`, arresto con
`shutdown`. **Simulato** il fornitore della chat per non trasmettere
dati all’esterno. Il processo di visione è reale. Per isolare la prova,
ricerca web, memoria automatica e integrazioni esterne non sono oggetto
di qualifica. I controlli usano sessioni dedicate. I tempi includono
l’avvio del runtime e lo spegnimento, escluso il caricamento dei moduli.

| Caso | Tipo e giri per sistema | Linux · ms | Windows · ms |
|---|---|---|---|
| Successo su two | Eseguita, 1 | Pulito · 6107 | Pulito · 10992 |
| Risposta vuota su white | Eseguita, 1 | Pulito · 5261 | Pulito · 7115 |
| Annullamento su scan1 | Eseguita, 1 | Pulito · 5294 | Pulito · 7127 |
| Riavvio dopo ciascun caso | Eseguita, 3 | 3/3 puliti · 105 | 3/3 puliti · 722 |
| Invio dell’allegato | Eseguita con chat simulata, 1 | Sessione e traccia · 5346 | Sessione e traccia · 10115 |
| Riavvio dopo invio | Eseguita, 1 | Copie ancora presenti · 94 | Copie ancora presenti · 734 |
| Riavvio macchina | Non eseguita, 0/3 | Contenitore sullo stesso host | Unico host attivo, interromperebbe sessione e applicazioni |
| Swap e paging | Non eseguita | Nessun accesso al file dell’host dal contenitore | File di sistema non leggibile senza privilegi ulteriori |

Pulito significa nessuna corrispondenza fra i marcatori cercati, entro
il perimetro seguente. Ricerca nei file di stato, inclusi tracce, sessioni,
memoria e basi dati, e nei temporanei dedicati. Prima dell’invio nessuna
occorrenza del testo campione, del prompt, delle chiavi casuali intercettate
sulle richieste o dei percorsi del modello configurati in memoria. Ricerca
di frammenti base64 dell’ingresso a più posizioni sul corpus e di un
frammento di two nei riavvii. Le chiavi sono passate in memoria al processo
di controllo e ai nuovi processi. Una configurazione salvata dall’utente
contiene necessariamente i percorsi che vi scrive.

**Esito negativo dopo l’invio.** Su entrambi i sistemi il testo compare nel
campo `payload` di una sessione SQLite. Compare anche nei campi
`turn_started.userMessage` e `prompt_captured.tail` della traccia.
Entrambi contengono la cornice dell’allegato. Queste copie superano il solo
messaggio inviato dalla persona. Non pubblicati testo, chiavi
o percorsi personali. Occorre definire la gestione delle tracce di questi
turni e ripetere la verifica. Nessun intervento sul tracciamento in questa PR.

**Eseguita** anche la ricerca nei log della chat di prova prima e dopo
la pressione sulla GPU. Su entrambi i sistemi, dopo l’avvio della chat,
`llama-server.log` contiene i percorsi assoluti di pesi e proiettore nelle
due righe di caricamento. Nessuno dei marcatori statici cercati in
`core.log`. Poiché la chat usa gli stessi file, il rilievo non si può
attribuire alla visione. Il requisito di assenza dei percorsi nell’insieme
dei log non è soddisfatto in questa configurazione. **Non eseguita**
la ricerca delle chiavi effimere della visione in questi log separati.

Il primo tentativo Windows ha trovato le costanti del programma e del
banco nella cache di compilazione di tsx. **Eseguita** la ripetizione in
temporanei nuovi con `TSX_DISABLE_CACHE=1`. Il rilievo iniziale resta
distinto dalla persistenza della trascrizione. **Simulati** sidecar,
cronologia e memoria nella prova TUI. **Non eseguiti** la ricerca esaustiva
su sidecar reale, fatti durevoli e log esterni allo stato di prova,
l’analisi di eventuali cache native e dump fuori dalle cartelle isolate,
il controllo del PNG ricodificato a tutti gli offset e i riavvii per ogni
riga della matrice. Il sistema di prova non isola tre avvii completi di
ciascun sistema operativo. **Eseguita** la verifica di accessibilità.
Swap inaccessibile all’utente Linux e apertura in lettura del paging di
Windows fallita. Nessun dump pertinente rilevato nella cartella CrashDumps
di Windows né in /var/crash del contenitore. Nessuna cache autonoma di
canvas identificata nelle posizioni controllate.

## C · Guida e decisione

La #652 documenta installazione manuale, impronte, consenso, limiti,
avvisi e invio. Restano OCR predefinito e selezione esplicita della
visione. **Non chiudere il candidato 5** finché non è chiarita la
duplicazione nelle tracce, completata la matrice di privacy e verificati
i casi residui. La regola sulle risposte brevi richiede una decisione
esplicita prima di cambiare la protezione dai falsi positivi.

## D · Upstream

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit
rispetto a `50b410e4e6`. Nessun import.

## E · Consegna

Per le prove manuali sono stati rispettati i giri della matrice ai punti
indicati in tabella, senza ripetere venti volte l’intero corpus o i
cicli di riavvio. I nuovi test di permessi reali e i casi di rifiuto
del comando girano venti volte. La richiesta di consenso reale è stata
lasciata scadere venti volte in parallelo, senza ridurre l’attesa di
cinque minuti.

**Eseguita** la lettura delle PR aperte del fork alle 15:52:32 di Roma,
20 dicembre 2026. La coda e i lavori in corso contano come attesa.
La tabella riguarda i commit indicati. Un aggiornamento del rapporto
avvia controlli ulteriori.

| Ordine | PR e livello | Commit | CI GitHub |
|---|---|---|---|
| 1 | [#651](https://github.com/Edo771977/Atomic-Agent/pull/651) [sicurezza] | `86872895e2` | 17 SUCCESS, 4 attesa |
| 2 | [#652](https://github.com/Edo771977/Atomic-Agent/pull/652) [doc/test], bozza | `660127ecb9` | 1 SKIPPED, 12 SUCCESS, 11 attesa |
| 3 | [#653](https://github.com/Edo771977/Atomic-Agent/pull/653) [doc/test] | `8e42903ed3` | 16 attesa |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) preesistente | `56ab053911` | 1 FAILURE, 14 SUCCESS [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |

Tre rami direttamente da main, `night54/vision-security`,
`night54/vision-guide` e `night54/vision-report`. Nessun ramo di prova.
Per le mutazioni è stata usata una copia senza ramo. Nessuna PR unita.
**Eseguiti** lint, imports:check, typecheck:tests e docs:check sulle tre
PR. 659 diagnostiche note, zero nuove. **Eseguito** il controllo
`git merge-tree --write-tree` con main e fra ogni coppia senza conflitti.
