# Notte 72 · Ripresa della lettura e capacità cloud

Status: review
Owner: docs/reviews/

Rilievi del **26 dicembre 2026**, ora italiana CET. Il nome segue la
sequenza dei rapporti. Una prova **eseguita** usa l'host reale. Una
prova **simulata** usa fixture o sostituti. Le prove mancanti sono
indicate come **non eseguite**.

**Eseguiti** su Windows x64, Node 26.13.1, `git fetch origin main` e
tre controlli `git merge-base --is-ancestor`. La base `efe2cb1e0e`
contiene #700 (`35a8faf801`), #701 (`95eb9a3478`) e #702 (`efe2cb1e0e`).

**Raccomandazione per [#279](https://github.com/Edo771977/Atomic-Agent/issues/279)**

Mantenere **393.216 caratteri**. Il valore sperimentale di 1.572.864
è compatibile con le tre finestre simulate usando B. Restano fuori
27.136 caratteri del campione da 1.600.000. L'offset raggiunge solo il
testo che l'estrattore ha prodotto. Prima di aumentare il limite servono
una prova di fine reale oltre il nuovo limite e misure dei gruppi HTML
larghi o annidati della issue. Limite invariato e nessun candidato avviato.

## A · Una sola posizione

`os.fs.read_document` accetta il solo campo aggiuntivo `offset`, intero
sicuro non negativo. Conta da zero i punti di codice Unicode del testo
estratto e mascherato, incluse le righe vuote, nella selezione di pagine
e fogli richiesta. Senza posizione si riparte dall'inizio. Oltre la fine
si ricevono la conferma e la lunghezza. Una posizione interna a un
marcatore torna alla sua apertura. Un taglio evita marcatori e coppie
surrogate, preferendo a parità di spazio una riga o una parola completa.

In locale il minore fra la quota del batch e 8.000 unità UTF-16 comprende
il testo, l'avviso, la chiamata JSON completa e il suffisso di trasporto.
Rimangono i limiti di estrazione, incluso `maxBytes`. Esaurita la selezione
si può passare alla successiva quando l'estrattore indica altre pagine.
Un percorso mascherato o una chiamata troppo lunga per la quota rimandano
alla persona. Il documento breve conserva la presentazione storica.

Il registro e i controlli di accesso rimangono nel percorso di ogni
chiamata. Il lettore riapre il file, confronta l'identità dell'handle
e ricalcola SHA-256 sui byte. Tiene conto anche di nascita del file,
opzioni e insieme di credenziali da mascherare. Se qualcosa cambia
si deve ripartire senza posizione. Senza memoria consegna il testo con
un avviso di continuità non verificata. Un riferimento volatile separa
sessioni e worker Fusion. Al massimo 16 coppie di impronte e l'ultima
estrazione mascherata, entro 2.097.152 unità UTF-16 e 64 KiB di metadati
per sessione. Nessuna copia della cache su disco. Gli stessi primi 200
caratteri a posizioni diverse non bastano a segnalare un ciclo.

**Simulata** la misura del catalogo con lo stimatore del runtime.
Con app spente il prefisso passa da 9.389 a 9.414 token, con app accese
da 9.466 a 9.491 (**+25**). Il singolo schema JSON passa da 142 a 168
(**+26**). Sono misure distinte. Togliendo solo le novità di questo
descrittore si riottengono le quattro impronte precedenti. Il prefisso
resta stabile durante la sessione. La grammatica stretta applica il
minimo zero. Lo schema nativo dichiara intero e descrive il minimo,
verificato dal runtime. La parola chiave numerica `minimum` farebbe
rifiutare l'intero schema al convertitore stretto.

### Ricostruzione e costo

**Simulate** le letture con file sintetici e fornitore sostitutivo.
**Eseguiti** registro, worker, commit, creazione del prompt e confronto
del contenuto dei messaggi nativi. Tempi a parete di una lettura completa
sull'host, inclusi i controlli della fixture e della cronologia, senza
inferenza. Cache attiva dopo la prima estrazione. Misura senza cache
**non eseguita**.

| Campione | Testo ottenuto | Parti | Tempo | Confronto |
| --- | ---: | ---: | ---: | --- |
| HTML da 7.600 paragrafi della Notte 71 | 393.216 | 51 | 1.131 ms | Identico |
| DOCX da un paragrafo | 1.600.000 | 204 | 23.963 ms | Identico |
| PDF da 200 pagine, richiesta di tutte le pagine | 42.474 | 6 | 423 ms | Identico |

**Simulati** anche PDF con due pagine da oltre 30.000 caratteri e gli
altri estrattori DOCX, DOC, RTF, ODT e XLSX con testo non latino, CRLF,
righe vuote e opzioni esplicite. Una riga plain con emoji e credenziali
ripetute si ricostruisce con i soli marcatori interi. Il breve conserva
`First\nLast` in locale e `First\r\n\r\nLast\n` in cloud. Verificati
posizioni arbitrarie, argomenti non validi, sostituzione a byte identici,
modifica, cancellazione, cambio di regole, perdita del riferimento
volatile, tre sessioni Fusion sullo stesso file e ripetizione senza
avanzamento. Su main sei fallimenti iniziali fra consegna e grammatica.
Sul ramo 951 test mirati verdi. **Eseguite** 20 serie da sette casi
con `ATOMIC_AGENT_WEB_WORKER_TEST=1` in `src/agent/document-context.test.ts`.

**Eseguiti** salvataggio su main di 20 sessioni SQLite e riapertura con
A in un processo nuovo. **Simulati** documento plain e fornitore. In
20 casi su 20 la cronologia precedente è leggibile e la richiesta da
8.998 restituisce gli ultimi cinque caratteri con l'avviso previsto.

**Eseguite** 20 letture e riprese per percorso in cartella con spazi,
nome breve 8.3, Q temporanea con `subst` poi rimossa e symlink reale
nel contenitore Linux senza rete. Seconda unità fisica **non eseguita**.

**Eseguite** 20 prove iniziali e altre 20 con sentinel della SEA in ConPTY su Windows con fornitore locale
**simulato**. Un HTML in sottocartella con spazi produce quattro parti.
Stop alla richiesta dopo la seconda parte, nuovo messaggio nella stessa
sessione, ripresa dall'ultima chiamata suggerita e confronto fino alla
fine. **Eseguiti** altri 20 cicli sul sidecar con file plain e una
credenziale nota al taglio. Nessun riscontro del sentinel o dei due
frammenti cercati in frame, richieste, trace, stderr e stato controllati.

**Eseguita** inferenza locale offline, formato HTML, su una prima parte
catturata dalla SEA. Con grammatica stretta limitata a lettura e risposta,
la chiamata prodotta riporta correttamente percorso con spazi, formato
e posizione 7.862. Senza grammatica la risposta ripete testo fino al
limite di 180 token. **Non eseguita** una lettura autonoma completa
con modello reale. La prova misura un passaggio.

## B · Quantità in cloud

Con finestra nota si proietta il batch completo prima di fissare la
cronologia. Si confrontano la stima dello step e quella del corpo nativo,
inclusi cronologia, schemi, altri risultati, riserva di risposta e 1.024
token di sicurezza. Se entra resta intero. Se la finestra è ignota si
conserva il comportamento di main. Solo in caso di eccesso i documenti
condividono **l'80% del residuo**. Le quote inutilizzate dai documenti
brevi vanno agli altri. Si ricontrolla il corpo con i suggerimenti,
riducendo la quota se necessario. I risultati già registrati restano
immutati.

**Simulate** le stesse 12 sessioni della [Notte 71](upstream-import-2027-02-13.md)
su main e sul ramo impilato. File sintetici, fornitore e sintesi simulati.
**Eseguiti** `AgentLoop.runTurn`, compattazione predefinita, serializzazione
nativa, controlli di capacità, salvataggio e ripresa SQLite in memoria.
Ogni parte è stata confrontata nella posizione attesa con l'estrazione
di riferimento. Il fornitore di prova segue la chiamata nel messaggio
e risponde solo dopo l'ultima parte. Su main il confronto usa il primo
turno della prova originale. La ripresa del dialogo al secondo turno
riesce 12 volte su 12 sia prima sia dopo.

| Documento | Finestra | Main | Parti al 60% | Parti all'80% | Compattazioni all'80% | Caratteri ricevuti all'80% |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| HTML attuale | 128.000 | Errore | 7 | 3 | 1 | 393.216 |
| HTML attuale | 200.000 | Intero | 1 | 1 | 0 | 393.216 |
| HTML attuale | 1.000.000 | Intero | 1 | 1 | 0 | 393.216 |
| HTML ×4 | 128.000 | Errore | 31 | 15 | 7 | 1.572.864 |
| HTML ×4 | 200.000 | Errore | 13 | 7 | 3 | 1.572.864 |
| HTML ×4 | 1.000.000 | Intero | 1 | 1 | 0 | 1.572.864 |
| DOCX | 128.000 | Errore | 31 | 15 | 7 | 1.600.000 |
| DOCX | 200.000 | Errore | 15 | 7 | 3 | 1.600.000 |
| DOCX | 1.000.000 | Intero | 1 | 1 | 0 | 1.600.000 |
| PDF | 128.000 | Errore | 31 | 15 | 7 | 1.600.889 |
| PDF | 200.000 | Errore | 15 | 7 | 3 | 1.600.889 |
| PDF | 1.000.000 | Intero | 1 | 1 | 0 | 1.600.889 |

Cinque risultati conservati interi e sette recuperi completi. A 128.000
token il DOCX parte con 193.242 caratteri e a 200.000 con 400.602.
Il 20% lasciato libero permette la richiesta seguente. Per replicare
usare il testo ASCII e il PDF da 50 pagine della Notte 71, catalogo
predefinito, riserva 16.384 e limite sperimentale di 90 step. Il caso
×4 inietta solo il limite nel convertitore di prova.

**Simulati** anche finestra ignota, cronologia con 220.000 caratteri,
tre HTML nello stesso batch e collegamento effettivo da 128.000 dopo
un primario da 1.000.000. Su main il batch supera la capacità con
344.509 token stimati nel corpo di prova. **Simulato** il passaggio a
128.000 dopo aver già fissato l'HTML intero a 200.000. La richiesta
ridotta omette le coppie documento e dichiara la perdita di evidenza,
chiedendo di proporre alla persona una finestra maggiore o una selezione
ridotta. Il ritorno alla finestra iniziale conserva il prompt originale.
Questa via d'uscita richiede l'intervento della persona. Sul ramo sono
verdi 333 test mirati.

## Limiti e controlli

**Non eseguiti** suite locale integrale, fornitori cloud reali, misura
con i loro tokenizzatori, tutte le varianti di trasformazione finali dei
fornitori, verifica esaustiva di ogni canale incognito e di ogni vecchio
formato persistito. Una credenziale già spezzata a monte nell'estrattore
può essere irriconoscibile. Il controllo finale del fornitore resta
attivo. Se lo spazio manca anche per un avviso, la quota da sola non
può risolvere l'eccesso.

**Eseguito** il controllo del [job senza canvas di #703](https://github.com/Edo771977/Atomic-Agent/actions/runs/51977588771/job/160706402421).
Il mock di Stop intercettava la vecchia lettura per percorso. Corretta
la simulazione dell'handle nella testa `83c4277e22`, senza cambiare timeout
o assert. Con `ATOMIC_AGENT_WEB_WORKER_TEST=1` i 21 test di
`document-worker.test.ts` sono verdi. Nell'area lettori su Windows
resta un timeout. **Eseguita** la riproduzione identica sul ramo e sulla
base `efe2cb1e0e`, anche fuori sandbox, con
`node node_modules/vitest/vitest.mjs run src/tools/os/read-document/extractors/docx-extractor.test.ts`.
Sul DOCX sintetico con stile non terminato si ottiene
`DOCX conversion stalled` a 5 s. Gli altri cinque test passano su entrambi.
Il [nuovo job senza canvas](https://github.com/Edo771977/Atomic-Agent/actions/runs/51978472000/job/160709316876) è verde.
Nessuna quarantena o modifica delle soglie.

## C · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`. Nessun import.

## PR e GitHub Actions

**Eseguiti** lint, imports:check, typecheck:tests e docs:check su ogni
ramo. Nessun nuovo errore rispetto ai 659 diagnostici ammessi.
**Eseguito** `git merge-tree --write-tree` con main e fra tutte le
coppie della notte senza conflitti. Nessun ramo di prova da eliminare.
Nessuna PR unita. Su B, con base diversa da main, GitHub espone solo
cinque job. Il loro esito non copre la matrice completa di main.

**Eseguita** la lettura delle PR aperte e dei job GitHub alle 18:00 CET.
Prima A, poi B solo dopo revisione e cambio della base. D è indipendente.
La [verifica Windows di #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493)
rimane rossa. Ramo lasciato invariato.

| Ordine e livello | PR | Base | Testa | Verdi | In corso | In coda | Saltati | Errori |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 · sicurezza | [#703](https://github.com/Edo771977/Atomic-Agent/pull/703) | main | `83c4277e22` | 12 | 11 | 0 | 1 | 0 |
| 2 · sicurezza, bozza | [#704](https://github.com/Edo771977/Atomic-Agent/pull/704) | ramo di #703 | `2b701bc6ca` | 5 | 0 | 0 | 0 | 0 |
| 3 · doc/test | [#705](https://github.com/Edo771977/Atomic-Agent/pull/705) | main | `4b0f900ec1` | 0 | 0 | 18 | 0 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | main | `56ab053911` | 14 | 0 | 0 | 0 | 1 |

La riga D fotografa il primo push. Il commit che registra questa lettura
riavvia i controlli della sola PR del rapporto.
