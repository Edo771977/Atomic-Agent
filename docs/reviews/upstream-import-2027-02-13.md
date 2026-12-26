# Notte 71 · Campionatore Windows e lettura dei documenti lunghi

Status: review
Owner: docs/reviews/

Rilievi del **26 dicembre 2026**, ora italiana CET. La data nel nome segue
la sequenza dei rapporti. **Eseguiti** su Windows x64, Node 26.13.1,
`git fetch origin main` e i due `git merge-base --is-ancestor`.
La base `2a4a8d7148` comprende #698 (`2a4a8d7148`) e #699 (`b3df0407d4`).
Una prova **eseguita** usa l'host reale, una prova **simulata** usa dati
sintetici o sostituti. Le verifiche mancanti sono indicate come **non eseguite**.

**Raccomandazione per [#279](https://github.com/Edo771977/Atomic-Agent/issues/279)**

Conservare il ripiego HTML a 393.216 caratteri finché il lettore non potrà
riprendere dentro il testo e dimensionare ogni risposta sullo spazio
residuo. A 200.000 token l'aumento proposto ieri trasforma una lettura
riuscita in un errore. Lo stesso errore esiste già con DOCX e PDF grandi.

## A · Campionatore Windows

**Eseguita** la lettura del [log di #698](https://github.com/Edo771977/Atomic-Agent/actions/runs/51813395407/job/160183382625).
Uscita 5 dopo 163 ms, attesa 0. Mancano stderr e campioni del caso
fallito. **La causa storica resta indeterminata.** La durata è compatibile
con più percorsi. Il bersaglio normale resta attivo per 4 secondi.

| Prova su main | Risultato |
| --- | --- |
| **Simulata** una riga di parentela obsoleta nella copia del guard, apertura con Win32 5 | Uscita 5 in 301 ms. L'apertura precede il confronto delle nascite. Nessun riuso reale dimostrato |
| **Eseguita** compilazione senza sorgente nella copia temporanea | 5 in 93 ms, nessun NDJSON |
| **Eseguito** avvio del guard da un percorso inesistente nella copia | 5 in 177 ms, nessun NDJSON |
| **Eseguito** aggancio dopo la chiusura del processo Node | 0 in 257 ms, solo start ed end. L'oggetto processo era ancora apribile |
| **Eseguita** apertura del PID non valido 2147483647 | 5. Con la correzione la diagnosi è OpenProcess, Win32 87 |

**Simulata** la prima condizione in `sample-run-memory-windows.test.ts`
senza modificare i permessi di processi reali. Con la stessa fixture il
campione ora riporta `unreadableProcesses: 1`, la sola radice e le sue
misure. Il conteggio vale per i candidati incontrati nel singolo campione.
Non stima discendenti invisibili o memoria mancante. Un processo già
scomparso durante l'enumerazione non aggiunge una riga. Un errore di
lettura della radice resta fatale. In osservazione anche il superamento
del limite restituisce 5 senza tentare un arresto. La modalità comando
mantiene Job Object, limite, verifica e codici.

Lo stderr identifica il passo senza stampare gli argomenti. Quando
l'API restituisce un errore Win32 viene catturato prima della pulizia.
Quando manca, `win32=n/a` distingue il motivo logico, l'uscita del
compilatore o il codice di Node (per esempio `ENOENT`). Il test ora
mostra stderr se il codice differisce dall'atteso.

**Eseguite** 100 osservazioni aggiuntive, quattro alla volta, sullo stesso
bersaglio del test (un nuovo Node di 4 s per prova, intervallo 200 ms).
100 uscite 0, da 18 a 19 campioni ciascuna, nessun candidato illeggibile.
**Eseguite** inoltre 20 serie consecutive dei due file con
`ATOMIC_AGENT_MEMORY_TEST=1` e
`node node_modules/vitest/vitest.mjs run scripts/sample-run-memory.test.ts scripts/sample-run-memory-windows.test.ts`.
Tre test rossi su main, poi 180/180 verdi, incluse le simulazioni.
Tempi a parete in millisecondi, per singola esecuzione. Per Vitest si
usano le durate dei test in ms interi.

| Prova eseguita | Esito | Minimo | Mediana | Massimo |
| --- | --- | ---: | ---: | ---: |
| 100 osservazioni aggiuntive | 100/100, codice 0 | 4.116 | 4.184 | 4.337 |
| Aggancio originale | 20/20, codice 0 | 4.094 | 4.226 | 4.404 |
| Comando normale | 20/20, codice 7 atteso | 4.325 | 4.416,5 | 4.642 |
| Comando oltre il limite | 20/20, codice 4 | 1.836 | 1.944,5 | 2.936 |
| Comando con figlio | 20/20, codice 4 | 1.700 | 1.762,5 | 1.924 |
| Figlio dopo la chiusura del launcher | 20/20, arresto verificato | 1.179 | 1.236 | 1.302 |

## B · Testo ricevuto dal modello

**Eseguiti** registro, estrazione, commit dello step, costruzione del
prompt e serializzazione del messaggio nativo. **Simulati** i file e
le risposte del fornitore. Confrontato il contenuto del messaggio
`tool`, compresa l'eventuale dicitura finale `(truncated)`.
I tre test di integrazione e sette casi di taglio erano rossi su main.

| Documento locale | Main | #701 |
| --- | --- | --- |
| 7.600 paragrafi HTML, numerati da 1, con grassetto e 54 x ciascuno | 8.008 caratteri, `… [omitted 975 lines]`, da P976 a parte di P1096 | 7.889, inizia con `P1 text`. Termina con `Only a prefix is shown. No page continuation for this format.` e il taglio dichiarato |
| PDF da 200 pagine, richiesta iniziale predefinita | 7.995, dalla pagina 1 fino a `End38`, poi `--- pag` e l'avviso generico | 7.828, da pagina 1 a `End37`, poi `pagesFrom: 38, pagesTo: 200` |
| Breve con CRLF e riga vuota, estrattore DOCX simulato | `First\nLast`, 10 caratteri | Identico |

**Eseguita** la lettura del PDF seguendo solo le istruzioni ricevute.
Le sei risposte coprono 1–37, 38–74, 75–110, 111–146, 147–182 e
183–200. I marcatori di fine di tutte le pagine compaiono una volta,
in ordine. La prima chiamata estrae fino a 50 pagine. Riprendere da
51 avrebbe perso 13 pagine.

La lettura locale disabilita la selezione delle ultime righe per i
documenti. Il commit usa il minore fra la quota del batch e 8.000
caratteri, riservandone 200 all'indicazione di ripresa. I separatori
vengono verificati contro la sequenza estratta. **Simulati** PDF, EPUB,
MBOX, PPTX, ODP, delimitatori falsi o assenti, numerazione discontinua,
MIME e formati privi di pagine. Se una pagina da sola eccede lo spazio,
il messaggio dichiara che è incompleta. Nei casi ambigui si può isolare
la prima unità senza avanzare alla cieca. Per EML si usa il rinvio
dell'estrattore solo se il testo che lo precede è visibile. Nessun
`pagesFrom` per HTML, DOCX, RTF, ODT, DOC o fogli di calcolo.

**Eseguito** il confronto cloud su main e sul ramo. Stesso testo
atteso byte per byte, con le seguenti impronte SHA-256 abbreviate.

| Contenuto simulato | Caratteri | Impronta comune |
| --- | ---: | --- |
| HTML | 393.216 | `c6923faeabe60690` |
| PDF con maxPages 200 | 42.474 | `df52b3b4dd9e9248` |
| Breve, CRLF e riga vuota conservati | 14 | `12662faee5792638` |
| Testo con credenziale mascherata | 8.503 | `edd0a7025b2db35c` |

I due avvisi HTML sono rimasti nei dettagli, identici su entrambe le
versioni (limite di 30.000 nodi e ripiego tagliato a 393.216). La fixture
differisce da quella della revisione. Il titolo e il testo del documento
influiscono sulla lunghezza del messaggio. **Simulata** una credenziale
nota a cavallo dei tagli. Su main `maxBytes` poteva lasciare un prefisso
irriconoscibile. In locale si confrontano il prefisso mascherato e
l'intero testo mascherato prima di pubblicare il prefisso sicuro.
Controllati messaggi e stato della sessione, incluso il limite sui byte
di origine. Schema, grammatica e prefisso stabile invariati.

### Altri strumenti lasciati invariati

**Eseguito** lo stesso percorso su main con file e ZIP **simulati**.
Generare 7.600 righe `L1` … `L7600`, ciascuna seguita da spazio e
20 x, unite con LF senza LF finale. Salvare come `long.txt` anche
dentro `long.zip`. Con i valori predefiniti e il modello locale si ottengono questi risultati.

- `os.fs.archive.read_entry` perde 2.600 righe e mostra da L2601 a
  parte di L2895. Nessun intervallo di righe per tornare all'inizio.
- `os.fs.read` omette 1.969 righe e mostra L1970–L2254, e suggerisce
  `offset: 287, limit: 286`. Ripetendo con `offset: 1, limit: 500`
  si vedono L1–L301 e la ripresa corretta a 302.

## C · Progetto per leggere fino alla fine

### Capacità cloud

**Simulate** dodici sessioni indipendenti e il fornitore, inclusa la
risposta di sintesi. **Eseguiti** su main `AgentLoop.runTurn`, registro,
`createContextCompaction` con configurazione predefinita, controlli
`assertContextCapacity`, serializzazione nativa, salvataggio e
ricaricamento da `SessionStore` SQLite in memoria. Dopo il primo turno
è stato inviato un nuovo messaggio nella stessa sessione e finestra.

Per riprodurre i dati ripetere 50.000 volte la stringa ASCII di 32
caratteri `Questo lungo testo ha piu parole`, in un paragrafo HTML e
in un paragrafo DOCX. Nel PDF usare 50 pagine di 32.000 caratteri
ciascuna a corpo 1,5. Il caso ×4 usa `boundedHtmlToMarkdown` con
`plainLimit=1572864` in un estrattore iniettato. Gli altri casi passano
per i worker normali. Catalogo predefinito, trasporto nativo, sessione
inizialmente vuota. Nessuna API esterna.

| Documento | Caratteri | Token del testo | Input step | Input serializzato | 128.000 | 200.000 | 1.000.000 |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| HTML attuale | 393.216 | 109.227 | 152.233 | 152.598 | Errore | Risposta | Risposta |
| HTML ×4 | 1.572.864 | 436.907 | 479.913 | 480.278 | Errore | Errore | Risposta |
| DOCX | 1.600.000 | 444.445 | 487.451 | 487.816 | Errore | Errore | Risposta |
| PDF | 1.600.889 | 444.692 | 487.698 | 488.742 | Errore | Errore | Risposta |

Sono stime del runtime. L'input step comprende prompt e strumenti.
L'input serializzato è misurato dove il controllo precedente consente
di costruirlo, a un milione di token per tutti i casi. La prima
richiesta senza documento occupava 42.978 token allo step e 43.307
nel corpo serializzato. Alle stime si aggiungono 16.384 token per la
risposta e 1.024 di sicurezza. L'HTML attuale richiede quindi circa
170.006 token complessivi, la variante ×4 circa 497.686.

**Simulato** il comportamento su due turni. Cinque prime letture
arrivano al fornitore con il documento intero, senza compattazione.
Nelle altre sette lo step successivo alla lettura fallisce prima di
inviare il documento. La compattazione per overflow non trova un taglio
utile che conservi la coppia appena prodotta. **Il messaggio successivo
riceve risposta in 12 casi su 12.** Nei sette casi falliti avviene
prima una compattazione automatica riuscita. Dopo la compattazione il nuovo messaggio al
fornitore non contiene più il testo integrale del documento. La ripresa del dialogo non
dimostra che il modello abbia letto le parti mancanti.

### Una sola strategia proposta

Adottare **una posizione nel testo estratto con verifica della versione
della sorgente**, dopo il mascheramento e prima del taglio di presentazione.
Restituire in modo esplicito la posizione successiva e una versione
opaca legata a sessione, identità del contenuto e opzioni di estrazione.
Usare unità definite (punti di codice Unicode), senza dividere marcatori
di segreti. Invalidare la posizione se cambiano file, opzioni o regole di
mascheramento. Ricontrollare accesso, identità e contenuto alla rilettura.
Se non è possibile verificare, chiedere alla persona se ripartire.
I numeri seguenti sono **simulati** o parametri proposti, senza modifica
del prodotto.

| Opzione | Costo e conseguenze |
| --- | --- |
| Posizione e versione | Due proprietà facoltative di esempio, `offset` e `version`, aggiungono 231 caratteri JSON, circa 65 token stimati prima della grammatica. Riestrarre costa CPU e I/O ma evita una seconda copia persistente. Per i modelli piccoli offrire un esempio di chiamata da ricopiare, entro la quota locale. In incognito mantenere solo lo stato volatile |
| File di sessione e `os.fs.read` | Zero nuovi campi. Una sola estrazione, poi letture economiche di un'istantanea che può diventare obsoleta. Serve proteggere il testo su disco e segnalare se l'originale cambia. Lo spill attuale ha 2 MiB per file, 50 MiB per sessione e pulizia dei residui dopo 7 giorni. È disattivato in incognito, non include questo strumento e non risolve righe enormi o le 500 righe di B |
| Stato attuale | Zero nuovi campi o copie. Ogni ripetizione rilegge il file corrente e può mostrare un'altra versione. Una pagina lunga o un HTML tagliato non hanno una ripresa interna. Il rischio cloud rimane |

Calcolare la quota sul **collegamento che eseguirà la richiesta**.
Usare `buildCloudPrompt().contextBudget` e ricalcolarlo per ciascun
fallback con `prepareForLink`. Sottrarre da `window` il prompt già
occupato, cronologia, schemi, altri risultati, `replyReserve` e 1.024.
Proposta iniziale per l'intero batch di documenti pari a un quarto del residuo
positivo, fino a 131.072 token. Nella prima richiesta misurata equivale
a 16.821, 34.821 e 131.072 token. Dividere la quota tra i documenti.
Con finestra ignota partire da 4.096 token e dichiarare l'incertezza.
Stimare il testo effettivo con `estimateTokens` e riverificare il corpo
serializzato, avviso e posizione inclusi, prima di fissare la cronologia.
Se lo spazio è esaurito, compattare lo storico quando possibile o
chiedere alla persona come proseguire. Conservare il limite locale di
8.000 caratteri con ripresa anche dentro la pagina.

**Non eseguita** l'implementazione della proposta. Alzare 393.216 solo
dopo prove di ricostruzione senza salti, gestione di file mutati, segreti,
incognito, finestre ignote, fallback e batch in cronologie già piene.
Verificare anche la fine reale oltre 1.572.864 e il costo delle riletture
nel worker. Il limite di conversione non deve impedire di raggiungere
una posizione successiva. Nessun candidato o import avviato.

## D · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`.

## Verifiche e lacune

**Eseguiti** in B 556 test mirati verdi in 78 file, inclusi estrattori,
compressore, sessione, registro, ruoli e classe di risorsa. Con
`ATOMIC_AGENT_WEB_WORKER_TEST=1`, 20 serie consecutive verdi di
`node node_modules/vitest/vitest.mjs run src/agent/document-context.test.ts src/agent/batch-summary-cap.test.ts`.
**Eseguite** 20 letture per percorso Windows in sottocartella con spazi,
con nome 8.3 e su Q: (alias temporaneo con `subst`, rimosso).
**Simulato** l'estrattore HTML per queste prove di percorso.
Windows ha negato la creazione del symlink. **Eseguite** 20 letture
tramite symlink reale nel contenitore Linux senza rete con il lettore
plain compilato dal ramo.

**Eseguiti** anche i tre file di regressione per trace e segreti in cronologia
(`trace-sink`, `trace-recorder`, `conversation-history-secrets`). 91 test
verdi, tre controlli dei permessi POSIX esclusi su Windows dalle condizioni
preesistenti. **Non eseguiti** la suite locale integrale, una prova su un secondo
disco fisico, l'inferenza su un modello reale, il riuso reale di PID
protetti e una verifica dedicata di ogni payload sidecar, trace e log.
Il mascheramento al taglio di presentazione non garantisce quello di
una credenziale già spezzata dentro un estrattore. Nessun nuovo rifiuto
di percorso. Nessuna attesa, soglia o quarantena modificata.
Nessun ramo di prova da eliminare. Nessuna PR unita.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check su ogni
ramo. Nessun nuovo errore rispetto ai 659 diagnostici ammessi.
Per A anche il controllo TypeScript degli script. **Eseguito**
`git merge-tree --write-tree` con main e fra i rami, senza conflitti.

## PR e GitHub Actions

**Eseguita** la lettura dei job GitHub alle 14:30 CET del 26 dicembre.
Le PR sono indipendenti su main. Ordine consigliato dopo revisione.
Il [primo job renderer di #701](https://github.com/Edo771977/Atomic-Agent/actions/runs/51953487198/job/160630386638)
ha superato 15 s nel caso dell'alias nativo con spazi, in
`src/tools/app/app-renderer.test.ts` su Ubuntu. Il
[secondo tentativo sulla stessa testa](https://github.com/Edo771977/Atomic-Agent/actions/runs/51953487198/job/160631696211)
è verde. Riproduzione del job con `ATOMIC_AGENT_REQUIRE_BWRAP=1`, Chromium in
`/opt/google/chrome/chrome` indicato da `ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH`
e `npx vitest run src/tools/app/app-renderer.test.ts` su Ubuntu 26.04.
**Non eseguita** la riproduzione sul runner di main.
Il [job Windows di #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493)
rimane rosso. Ramo lasciato invariato.

| Ordine e livello | PR | Testa | Verdi | In corso | In coda | Saltati | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 · doc/test | [#700](https://github.com/Edo771977/Atomic-Agent/pull/700) | `131438a68a` | 7 | 11 | 0 | 0 | 0 |
| 2 · prodotto | [#701](https://github.com/Edo771977/Atomic-Agent/pull/701) | `73ce195e30` | 12 | 11 | 0 | 0 | 0 |
| 3 · doc/test | [#702](https://github.com/Edo771977/Atomic-Agent/pull/702) | `f9009b2b4c` | 0 | 14 | 4 | 0 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | `56ab053911` | 14 | 0 | 0 | 0 | 1 |

La riga del rapporto fotografa il primo push. Il commit che registra
questa lettura riavvia le verifiche di questa sola PR.
