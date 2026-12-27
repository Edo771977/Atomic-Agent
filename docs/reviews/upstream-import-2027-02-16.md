# Notte 74 · Windows, anteprime locali e stima dei token

Status: review
Owner: docs/reviews/

Rilievi del **27 dicembre 2026**. Il nome del rapporto continua la serie. **Eseguiti** `git fetch origin main` e i tre controlli di discendenza su `125c4ac01f`. Presenti #706 (`c13dafd2c2`), #707 (`125c4ac01f`) e #708 (`753660dc8d`). Nessun candidato avviato. Restano invariati le esclusioni, il consenso persona, le regole dei percorsi e i preferiti cloud. I consumer rimangono spenti.

**Eseguita** indica una prova sull'host reale. **Simulata** indica dati costruiti o componenti sostituiti. **Non eseguita** segnala una verifica mancante. L'esecuzione di una suite è reale anche quando usa fixture per parte delle operazioni.

## A. I fallimenti Windows

**Eseguita** la misura su Windows con Node 26.15.1 e poi 25.7.0. In tutti i giri `NODE_OPTIONS` assente. Due worker Vitest e timeout di 15 secondi configurati dal repository. In ciascuna coppia prima si rimuove `ATOMIC_AGENT_WEB_WORKER_TEST` dall'ambiente, poi lo si imposta a `1`. Alcuni lanci di controllo e i blocchi aggiuntivi si sono sovrapposti alla misura. I tempi osservati non sono un benchmark a macchina scarica.

`node node_modules/vitest/vitest.mjs run src/tools/os src/agent src/tools/verify` seleziona per sottostringa anche sette file in `src/agent-profiles` e `sdk/typescript/src/agent.test.ts`. Le tabelle principali isolano le tre cartelle esatte, 551 file e 16.940 test. Gli altri otto file sono conteggiati separatamente.

| Node | Worker web | Giro | Superati | Falliti | Esclusi |
| --- | --- | ---: | ---: | ---: | ---: |
| 26.15.1 | assente | 1 | 15774 | 365 | 801 |
| 26.15.1 | 1 | 1 | 15867 | 366 | 707 |
| 26.15.1 | assente | 2 | 15773 | 366 | 801 |
| 26.15.1 | 1 | 2 | 15868 | 365 | 707 |
| 25.7.0 | assente | 1 | 15773 | 366 | 801 |
| 25.7.0 | 1 | 1 | 15866 | 367 | 707 |
| 25.7.0 | assente | 2 | 15774 | 365 | 801 |
| 25.7.0 | 1 | 2 | 15867 | 366 | 707 |
| 26.15.1 | 1 | A1 + A2 + B | 15872 | 361 | 708 |

**Eseguiti** tutti gli otto giri su main. I 365 casi della misura storica della #706 ricompaiono in tutti i giri completati, con gli stessi nomi e le stesse occorrenze. Due casi ulteriori sono intermittenti.

- `tools/verify/run-page-real-browser.test.ts`, 5 giri su 8. L'annullamento di una partita con Chromium reale ha richiesto per esempio 1.461 ms rispetto alla soglia di 1.000.
- `tools/os/git/git-mutation-approval.test.ts`, 1 su 8. Nella prova di scrittura con configurazione di fiducia esterna, `beforeEach` a riga 80 supera 10.000 ms. Il file passa 18/18 fuori sandbox.

Entrambi passano anche in altri giri nella sandbox. Nessun intervento sul browser, sui limiti o sugli assert.

La colonna «esclusi» riporta i casi condizionali di Vitest. Le condizioni del worker spostano 94 casi. Il nuovo test di regressione LSP è condizionato all'opzione esplicita per i collegamenti reali. Con le tre PR riunite in un archivio locale, 552 file e 16.941 test. Ripetendo il confronto sulla prima combinazione A1 e A2 si trovano le stesse 361 identità. Nessuna unione su GitHub.

### Attribuzione dei 365

Una sola causa primaria per caso, contata alla prima condizione che impedisce la verifica nella riproduzione, con precedenza alle assunzioni della fixture dimostrate anche su un secondo host. I numeri sono test Vitest, non file, tentativi o eccezioni. Il rigetto asincrono in `write-pptx-port` alla riga 108 ripete il caso di symlink già contato.

| Gruppo | Causa | Main | Dopo | Esempio e controprova |
| --- | --- | ---: | ---: | --- |
| H1 | Host, Git per Windows nella sandbox | 235 | 235 | `git clone --bare` oppure `git push` nella fixture. **Eseguita** la sola shell MSYS con `-c "exit 0"`. `NtCreateDirectoryObject … 0xC0000022` e uscita −1073741502 dentro, 0 fuori. |
| H2 | Host, alias e copie di lavoro | 36 | 36 | `EPERM` su junction, hard link e symlink, `ENOENT` su destinazione mancante, alias con `subst` o nomi brevi. **Eseguita** fuori sandbox la prova LSP con alias e unità diversa. La copia di verifica segnala `cannot link … node_modules` anche per i due assert che nascondevano il motivo. |
| H3 | Host, percorso temporaneo della sandbox | 18 | 18 | `impeccable cannot pass this target safely to a Windows command shim`. **Simulato** il rilevatore, **eseguito** il controllo sul percorso reale che contiene `!`. Con TEMP senza quel carattere si supera questo controllo ma la sandbox può far scadere il processo. |
| H4 | Host, esecuzione e chiusura di processi | 62 | 62 | `Test timed out in 15000ms` o `EBUSY` durante la pulizia. **Eseguita** la controprova esterna, `os-tools` da 9 errori a 35/35 verdi e `verify-fail-closed` da 8 a 29/29 verdi. Alcuni arresti lenti persistono anche fuori. |
| H5 | Host, interrogazione dei processi | 5 | 5 | `tasklist` esce con 1, «Nome utente o password non corretta». **Eseguita** fuori sandbox la chiamata diretta, codice 0 dopo 30.218 ms, 29.974 ms filtrando un PID. Supera il tempo della prova anche con il filtro. |
| H6 | Host, dipendenze installate | 4 | 4 | `DOCX conversion stalled` e tre controlli XLSX sull'albero installato. **Eseguita** la ripetizione a parità di TEMP con installazione pulita dal lockfile. Scompaiono tutti e quattro. |
| T | Test non portabili | 3 | 1 | Scrittura in home, aspettativa sul numero di processi, symlink di file. **Eseguite** le controprove in A1. Resta `EPERM` sulla junction solo nella sandbox. |
| P | Difetto del prodotto su Windows | 2 | 0 | `The learned draft directory is not canonical` in due percorsi di revisione. **Eseguita** la prova sulle maiuscole in A2. |
| I | Intermittenti tra i 365 iniziali | 0 | 0 | I casi aggiuntivi della matrice sono separati sotto. |
| **Totale** | **360 host, 3 test, 2 di prodotto** | **365** | **361** | Il divieto degli alias fisici nella sandbox non si risolve intervenendo sui test. |

**Eseguita** la riproduzione della #706 con l'installazione di riferimento già disponibile, compreso il suo scostamento dal lockfile. Esempi di versione installata e pulita, rispettivamente, `unzipper` 0.10.14 e 0.12.5, `glob` 7.2.3 e 14.0.8, `mammoth` 1.12.0 e 1.12.3. La prova H6 distingue gli alberi, senza isolare una singola versione responsabile. L'installazione originale è rimasta intatta.

**Eseguite** tre controprove esterne, sempre su main, in una cartella temporanea non sincronizzata, worker web attivo e nessun `NODE_OPTIONS`. Con Node 26 e le dipendenze di riferimento, 16.182 verdi, 51 rossi e 707 esclusi su 551 file. Di quei 51, 49 erano fra i 365 e due ulteriori casi di `proc-kill` scadono sulla stessa interrogazione H5. Sui soli 14 file con rossi esterni, installazione pulita `npm ci --strict-allow-scripts`, un worker, 15 secondi invariati, 364 verdi e 51 rossi con Node 26, 381 verdi e 34 rossi con Node 25, sempre 24 esclusi. Le colonne esterne nella tabella riguardano il codice di main. Un trattino indica un file non ripetuto.

Gli errori esterni hanno una distribuzione diversa. In Git 27, 28 e 7 casi, 55 identità in tutto. Solo un test compare sempre, `pull merges the superproject without fetching or updating a missing submodule revision`. Isolato ancora tre volte con Node 26, passa una volta, poi fallisce sul controllo dopo il fetch e infine preparando il submodule. Classificazione esterna intermittente. Le misure non permettono di attribuire questi errori a un antivirus o a OneDrive. Nei file di verifica, il servizio lento e l'annullamento del rilevatore possono scadere dopo aver superato la creazione dei collegamenti o il controllo di percorso. I 15 secondi locali e i 60 del job Windows restano distinti.

### File e numero di errori

Percorsi relativi a `src/`. Le colonne principali contano i 365 originari e i corrispondenti errori dopo le correzioni. Le ultime tre riportano tutti gli errori esterni per file, compresi quelli emersi più avanti nella stessa prova.

| File | Causa | Main | Dopo | Esterno 26 | Pulito 26 | Pulito 25 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `agent/cloud-workspace-seam.test.ts` | P × 2 | 2 | 0 | 0 | – | – |
| `agent/progress/read-coverage.test.ts` | T × 1 | 1 | 1 | 1 | 1 | 1 |
| `tools/os/fs/fs-approval-scope.test.ts` | H2 × 4 | 4 | 4 | 0 | – | – |
| `tools/os/fs/fs-move.test.ts` | H2 × 1 | 1 | 1 | 0 | – | – |
| `tools/os/fs/fs-move-plan.test.ts` | H2 × 1 | 1 | 1 | 0 | – | – |
| `tools/os/fs/fs-write-retarget.test.ts` | T × 1 | 1 | 0 | 0 | – | – |
| `tools/os/fs/lsp/lsp-process-lifecycle.test.ts` | H2 × 1 | 1 | 1 | 1 | 1 | 1 |
| `tools/os/fs/lsp/lsp-read-dispatch.test.ts` | H2 × 9 | 9 | 9 | 0 | – | – |
| `tools/os/fs/lsp/lsp-read-text-regression.test.ts` | H2 × 4 | 4 | 4 | 0 | – | – |
| `tools/os/fs/lsp/lsp-tool.test.ts` | H2 × 3 | 3 | 3 | 0 | – | – |
| `tools/os/git/git-configured-programs.test.ts` | H1 × 60 | 60 | 60 | 12 | 14 | 0 |
| `tools/os/git/git-credentials.test.ts` | H1 × 1 | 1 | 1 | 0 | – | – |
| `tools/os/git/git-local-scale.test.ts` | H1 × 12, H2 × 3 | 15 | 15 | 0 | – | – |
| `tools/os/git/git-local-scope.test.ts` | H1 × 58 | 58 | 58 | 3 | 4 | 0 |
| `tools/os/git/git-mutation-approval.test.ts` | I (extra) | 0 | 0 | 0 | – | – |
| `tools/os/git/git-network-barrier.test.ts` | H1 × 97 | 97 | 97 | 12 | 10 | 7 |
| `tools/os/git/git-push.test.ts` | H1 × 4 | 4 | 4 | 0 | – | – |
| `tools/os/git/git-remote-sync.test.ts` | H1 × 3 | 3 | 3 | 0 | – | – |
| `tools/os/office/xlsx-dependency-security.test.ts` | H6 × 3 | 3 | 3 | 3 | 0 | 0 |
| `tools/os/os-tools.test.ts` | H4 × 9 | 9 | 9 | 0 | – | – |
| `tools/os/pptx/write-pptx-port.test.ts` | H2 × 1 | 1 | 1 | 0 | – | – |
| `tools/os/proc/proc-kill.test.ts` | H5 × 1 | 1 | 1 | 3 | 3 | 3 |
| `tools/os/proc/proc-list.test.ts` | H5 × 4, T × 1 | 5 | 4 | 5 | 5 | 5 |
| `tools/os/read-document/extractors/docx-extractor.test.ts` | H6 × 1 | 1 | 1 | 1 | 0 | 0 |
| `tools/os/shell/node-check-notice.test.ts` | H4 × 1 | 1 | 1 | 0 | – | – |
| `tools/os/shell/shell.test.ts` | H4 × 4 | 4 | 4 | 0 | – | – |
| `tools/os/shell/shell-call-shapes.test.ts` | H4 × 1 | 1 | 1 | 0 | – | – |
| `tools/os/shell/shell-pinned-exec.test.ts` | H4 × 3 | 3 | 3 | 0 | – | – |
| `tools/os/shell/shell-policy.test.ts` | H4 × 4 | 4 | 4 | 0 | – | – |
| `tools/os/shell/shell-until.test.ts` | H4 × 1 | 1 | 1 | 1 | 1 | 1 |
| `tools/verify/artifact-run.test.ts` | H2 × 1 | 1 | 1 | 0 | – | – |
| `tools/verify/check-script-syntax.test.ts` | H4 × 1 | 1 | 1 | 1 | 1 | 1 |
| `tools/verify/impeccable-check.test.ts` | H2 × 2, H3 × 18, H4 × 6 | 26 | 26 | 3 | 3 | 10 |
| `tools/verify/run-page-real-browser.test.ts` | I (extra) | 0 | 0 | 0 | – | – |
| `tools/verify/run-verify.test.ts` | H4 × 16 | 16 | 16 | 3 | 6 | 3 |
| `tools/verify/verify-cwd-sandbox.test.ts` | H2 × 1 | 1 | 1 | 0 | – | – |
| `tools/verify/verify-fail-closed.test.ts` | H4 × 8 | 8 | 8 | 0 | – | – |
| `tools/verify/verify-isolation.test.ts` | H2 × 3 | 3 | 3 | 2 | 2 | 2 |
| `tools/verify/verify-run.test.ts` | H4 × 4 | 4 | 4 | 0 | – | – |
| `tools/verify/verify-run-guard.test.ts` | H4 × 4 | 4 | 4 | 0 | – | – |
| `tools/verify/verify-turn-grant.test.ts` | H2 × 1 | 1 | 1 | 0 | – | – |
| `tools/verify/verify-workspace-copy.test.ts` | H2 × 1 | 1 | 1 | 0 | – | – |

### A1. Portabilità e perimetro Windows

- **Eseguita** la prova di cambio di categoria. Su main `mkdir` nella home reale fallisce, 8/9 superati. Con home temporanea, cartella annidata e spazi, 9/9 per 20 giri. **Simulata** l'approvazione, controllando entrambe le richieste e il contenuto scritto.
- **Eseguita** la prova `proc-list` in un contenitore Linux minimale con sei processi. Fallisce l'aspettativa di oltre 12 righe. Nella sandbox Windows si fermava già su `tasklist`. **Simulata** ora la sola tabella di 100 processi, con argomenti, parser di piattaforma, intestazione e righe oltre la dodicesima verificati. Le altre quattro prove con l'host restano nel file originario.
- **Eseguita** la prova di copertura sotto due percorsi. `read-coverage` tenta il symlink e su Windows, soltanto dopo `EPERM`, usa una junction sulla cartella. Per `profile-loader` si usa la radice nativa e il tipo di link di directory appropriato. Fuori sandbox 61/61 per 20 giri. **Non eseguita** alcuna elevazione per creare symlink di file.
- **Eseguite** le due suite delle bozze in `skills/learning`. Le fixture passavano direttamente la grafia non canonica di TEMP all'API interna, senza transitare dal calcolo del percorso dell'applicazione. Dieci rossi anche con la sola A2. Con il percorso nativo, 33/33 per 20 giri. Su main fuori sandbox 33/33.

**Eseguita** su Linux in contenitore offline la stessa selezione larga del comando principale. Prima 16.463 superati, un errore, 558 esclusi. Dopo A1 16.464 superati, zero errori e 558 esclusi. Eseguiti 16.464 in entrambi i casi, di cui 16.382 nelle tre cartelle. Il nuovo file per l'intestazione porta i file da 559 a 560. Le due suite delle bozze aggiunte in seguito sono fuori da questa selezione, 33/33 prima e 33/33 dopo. Con A1, A2 e B insieme la selezione larga Linux dà 16.464 superati e 559 esclusi, incluso il nuovo test esplicito LSP non abilitato in quel giro. Nessun test esistente saltato o messo in quarantena.

### Estensione della misura

**Eseguita** la stessa matrice Windows sui 313 file di `src/compressor/`, `src/prompt/`, `src/llm/provider/`, `src/session/` e `src/skills/learning/`, con un worker Vitest. Ogni giro comprende 5.204 test, sette esclusi. In ordine senza e con worker web, prima e seconda coppia, gli errori sono 17, 14, 14, 14 con Node 26 e 16, 16, 17, 16 con Node 25. Diciotto casi distinti, separati dai 365.

| File sotto `src/` | Casi | Causa e controprova |
| --- | ---: | --- |
| `skills/learning/experience-review.test.ts` | 5 | T, grafia di TEMP. Da 5 a 0 nella #709. |
| `skills/learning/learned-journal.test.ts` | 5 | T, stessa assunzione. Da 5 a 0 nella #709. |
| `session/project-lessons.test.ts` | 4 | H2, junction vietata. **Eseguiti** fuori sandbox 24/24 con entrambe le versioni. |
| `llm/provider/subscription-oauth/subscription-signin-deferred.test.ts` | 2 | I, `spawnSync ETIMEDOUT` della CLI offline con limite di 20 s. Due errori in cinque giri, zero negli altri tre. Fuori sandbox uno con Node 26, due con Node 25. |
| `session/usage-history-fork.test.ts` | 1 | I, 565 ms contro 500 dopo la caduta del processo. Fuori sandbox passa con entrambe le versioni. |
| `session/project-decisions.test.ts` | 1 | I, `EPERM` aprendo il file di lock. Nel secondo giro senza worker web con Node 25 si contano 149 conferme su 157 sequenze. |

**Eseguita** su main la prova isolata `vitest run src/session/project-decisions.test.ts -t "two processes writing without the folder lock"` con Node 25.7.0. Due scrittori reali fanno 150 tentativi ciascuno. Un errore in 20 giri nella sandbox, 147 contro 223, e zero in 20 fuori. Un processo termina su `openSync` in `project-lock.ts` prima di stampare il conteggio. La prova interpreta l'output vuoto come zero. Questo può interrompere un aggiornamento e lasciare incerto l'esito per la persona. Non dimostra che siano state perse scritture confermate. Per la revisione del blocco condiviso si propone di distinguere la terminazione anomala del figlio, misurare la contesa su NTFS e valutare un tentativo limitato della sola apertura esclusiva, mantenendo il rifiuto in caso di permessi persistenti. Nessuna ripetizione della scrittura dopo un esito incerto.

Gli otto file intercettati in più dal filtro iniziale totalizzano 82 casi. Su main nella sandbox 74 verdi, sei rossi e due esclusi. Cinque T in `agent-profiles/profile-loader.test.ts` tra grafia del percorso e tipo del link, uno H2 in `agent-profiles/profile-file-fail-closed.test.ts`. Dopo A1 e A2, 78 verdi, due rossi sulle junction e due esclusi. **Eseguita** la conferma fuori sandbox su main, dove resta il solo symlink di `profile-loader`. Il file SDK non ha errori.

### A2. Difetti e verifiche mirate

1. **Eseguita** su Windows la riproduzione con una cartella di stato esistente e grafia diversa, `Local State` e `local state`. La risoluzione sincrona ordinaria manteneva la grafia chiamante, quella asincrona restituiva la grafia del disco. Due casi di `cloud-workspace-seam` su main non ritrovano la bozza, e il nuovo test fallisce prima della correzione. Ora la radice di stato esistente viene risolta in modo nativo su Windows. Restano controllo del percorso, impronta e approvazione. **Simulati** revisore e consenso. Con `ATOMIC_AGENT_TEST_LEARN_PATHS=1`, 14/14 con entrambe le versioni di Node e 20 giri del nuovo caso.
2. **Eseguita** su Linux una riproduzione intermittente durante i test di A1. In `lsp-read-text-regression`, riga 179 di main, si ottengono risultati dopo la comparsa di un collegamento fisico in una cartella protetta durante l'attesa dell'autorizzazione. L'utente rischia la lettura del file protetto. **Eseguita** anche su Windows la creazione del collegamento reale in un progetto annidato con spazi. **Simulati** l'orologio invariato della directory e il trasporto LSP. Con il codice di main il test risponde `kind: hits`. Ora si ripete lo stat dopo l'attesa e si invalidano le istantanee se cambia il numero di link della stessa identità, entro il limite esistente di 65.536 voci. Un nuovo alias ordinario rimane ammesso. Con `ATOMIC_AGENT_TEST_LSP_LINKS=1`, 20 giri verdi e 91/91 sui due file Windows, inclusi nomi 8.3, junction e unità diversa. **Non eseguita** una trasmissione a un server reale. Il controllo non dimostra l'assenza di sostituzioni a conteggio invariato. Il problema è distinto dagli errori di creazione dei link nella sandbox.
3. **Simulata** una risposta di `git blame` con un segreto dichiarato. Su main il testo per il modello è mascherato, ma `toolResults` e `latestResult` conservano il contenuto in `details.entries`. Le prove aggiunte per i percorsi del diff, il commit di show e le righe di blame danno tre rossi su main e tre verdi dopo la mascheratura dei dettagli. L'oggetto originale e i dati ordinari sono preservati. La correzione modifica i soli dati sensibili interni anche in modalità cloud. **Eseguiti** 148 test su Windows per risultati, cronologia, trace e interfaccia del sidecar e 248 superati in nove file Linux, con cinque esclusioni condizionali. **Simulata** la verifica dei frammenti nel risultato, nella sessione, nei messaggi e nei file di recupero. **Non eseguita** una cattura integrale di tutti i trasporti o dei log di un servizio reale.

Per le chiamate ai processi che scadono anche fuori sandbox, la proposta è misurare separatamente interrogazione, avvio e chiusura su un secondo host Windows senza carico, mantenendo le soglie. Prima di cambiare l'enumerazione dei processi occorre verificare identità del PID, annullamento e possibilità di chiedere conferma quando l'identità è incerta. Nessuna modifica di prodotto per questi casi.

## B. Inizio delle letture locali

**Eseguita** la prova con Git per Windows in una sottocartella con spazi. **Simulati** gli appunti, senza leggere quelli della persona. Rettifica alla notte 73. La misura precedente escludeva il salvataggio. Nella verifica Linux della revisione il diff di 6.007 righe era già recuperabile con `os.fs.read`. Dopo il percorso compariva la riga 2.002. Gli appunti mostravano 5.801–6.000 senza copia.

**Simulata** la risposta degli strumenti su 6.000 righe numerate con registro, salvataggio, `executeStep` e messaggi nativi reali. Con quota di 8.000 e il percorso temporaneo di questa prova si osservano i seguenti intervalli. La lunghezza del percorso e delle singole righe influisce sull'ultima riga visibile.

| Strumento | Prima in locale | Dopo in locale |
| --- | --- | --- |
| `os.git.diff` | Coda senza nome del primo file, anche `+row 2001` nel diff misto reale | Percorso, `diff --git`, righe 1–831 |
| `os.git.show` | La coda può perdere l'intestazione del commit | Percorso, `commit`, righe 1–816 |
| `os.git.blame` | Mancano le prime attribuzioni | Percorso, attribuzione della riga 1, righe 1–121 |
| `os.clipboard.read` | Ultime 200 righe al massimo, entro 2.000 caratteri | Righe 1–996, `40031 chars cut`, 8.000 caratteri totali compreso ` (truncated)` |

Per Git restano i limiti interni di 4.000 righe e 65.536 caratteri. Al modello arrivano 8.012 caratteri incluso il suffisso, oppure 2.678 per risultato nel batch di tre, tutti con avviso e intestazione. Per gli appunti si contano le unità UTF-16 dopo mascheramento e normalizzazione CRLF, anche quando il batch riduce la quota. La prima versione arrivava a 8.012 anche per gli appunti. La correzione riserva lo spazio del suffisso.

**Eseguita** su main con i test nuovi la prova iniziale, sei rossi. Ripetuta su Windows per 20 giri dopo l'ultima modifica, sei verdi per giro con `ATOMIC_AGENT_TEST_LOCAL_PREVIEWS=1`. Diff misto con binario, rinomina e più file. Per tutti e tre gli strumenti il percorso sulla prima riga permette di leggere `row 6000` con `os.fs.read` e `offset: -2`. In incognito l'inizio rimane, senza percorso né file. Per rivedere il resto occorre interrogare di nuovo Git restringendo la richiesta. Gli appunti non entrano mai in `ToolOutputSpill`. Linux, 94 test superati nel gruppo di regressione.

**Simulata** la prova del segreto a cavallo dei tagli. Il registro maschera il testo intero prima del taglio. Con la sola #710 i risultati cloud serializzati delle fixture coincidono con main, così come `os.shell.run` in entrambi i modi. La #711 elimina inoltre la copia in chiaro nei metadati interni descritta in A2. Su cinque confronti con segreto (quattro singoli e un batch), gli hash SHA-256 dei corpi dei messaggi strumento cloud coincidono con main sia con A2 sia con A2 e B. **Non eseguita** alcuna chiamata a un fornitore.

## C. Decisione sulla stima dei token

Solo studio. Prototipo esterno alle PR. **Eseguita** la tokenizzazione offline con due vocabolari locali T1 e T2, senza token iniziale, segnaposto speciali o generazione. Documento sintetico di 600.000 caratteri, ripetizione della riga `打开项目文件并检查数值是否发生了变化。请保留空行和标点符号。` con LF, troncata a misura. La stima base è 166.667 contro 387.096 e 348.387 token. La sottostima è del 56,9% e del 52,2%.

**Simulata** la lettura. Si usano `estimateTokens`, `documentPart` e, in locale, `effectiveConversationBudget`. A 128.000 si riservano 8.000 per il prefisso, 16.384 per la risposta e 1.024 di margine. Restano 102.592 token. A 8.000 e 16.000 il prefisso di 4.000 lascia rispettivamente 1.488 e 7.488 dopo le riserve. Si stimano 96 token per lo scambio e 128 per un riepilogo estrattivo. Si prende l'80% dello spazio libero se il resto non entra. Compattazione al 90% oppure prima di una parte incompleta sotto il maggiore tra 1.024 e un quarto della quota. Sono ipotesi comuni del prototipo.

Per la prima opzione si stima la riga serializzata, LF incluso. Per la seconda si pesano ideogrammi, kana e hangul a 0,72, arabo a 0,40, emoji e modificatori a 3, resto a 1/3,6 per unità UTF-16, con minimo pari alla stima di partenza. Per la terza si dimensiona dalla densità misurata e si contano le parti effettive. Verificate offline tutte le 23 lunghezze distinte. Il testo ripetuto rende stabile la densità. Per documenti misti servirebbe misurare ogni parte candidata.

| Contesto | Opzione | Prima parte in caratteri | Letture / richieste al modello | Rifiuti | Prima compattazione e totale | Caratteri accettati |
| --- | --- | ---: | ---: | ---: | --- | ---: |
| 128.000 | 1. Attuale | 285.820 | 1 / 2 | 1 | nessuna utile | 0 |
| 128.000 | 2. Correttivo | 116.033 | 5 / 6 | 0 | prima della 2ª, 4 | 600.000 |
| 128.000 | 3. Conteggio T1 | 126.976 | 5 / 6 | 0 | prima della 2ª, 4 | 600.000 |
| 128.000 | 3. Conteggio T2 | 141.081 | 5 / 6 | 0 | prima della 2ª, 4 | 600.000 |
| 8.000 | 1. Attuale | 3.751 | 1 / 2 | 1 | nessuna utile | 0 |
| 8.000 | 2. Correttivo | 1.457 | 461 / 462 | 0 | prima della 2ª, 460 | 600.000 |
| 8.000 | 3. Conteggio T1 | 1.581 | 421 / 422 | 0 | prima della 2ª, 420 | 600.000 |
| 8.000 | 3. Conteggio T2 | 1.798 | 372 / 373 | 0 | prima della 2ª, 371 | 600.000 |
| 16.000 | 1. Attuale | 7.874 | 3 / 5 | 2 | dopo il rifiuto della 2ª, 1 | 15.748 |
| 16.000 | 2. Correttivo | 7.874 | 77 / 78 | 0 | prima della 2ª, 75 | 600.000 |
| 16.000 | 3. Conteggio T1 | 7.874 | 77 / 78 | 0 | prima della 2ª, 75 | 600.000 |
| 16.000 | 3. Conteggio T2 | 7.874 | 106 / 107 | 0 | prima della 3ª, 52 | 600.000 |

Una richiesta iniziale, una per ogni risultato e un eventuale nuovo tentativo. I conteggi del tokenizer e la compattazione estrattiva non generano richieste al modello. Il fornitore simulato rifiuta il superamento della finestra con la risposta riservata e comunica solo la finestra. Si tenta un unico recupero per turno se si può riassumere la storia precedente. Il risultato corrente resta intatto. A 128.000 la prima parte dell'opzione 1 da sola pesa 184.400 o 165.960 token. Non c'è storia da ridurre. A 16.000 T2 accetta una seconda parte corta prima di compattare, quindi richiede più letture e meno compattazioni. La proiezione fino alla fine presuppone che si possa continuare tra turni.

Il dimensionamento adattivo locale della tabella serve al confronto. Oggi il rendering locale ha un limite proprio di 8.000 caratteri. Le prime 7.874 unità di questa prova pesano 5.080 o 4.572 token. Con le riserve scelte non entrano a 8.000 e a 16.000 ne entra una sola per volta. Cambiare soltanto lo stimatore non ridurrebbe quella prima parte.

**Eseguiti** i tempi sul documento intero. Mediane di 21 misure in processo per 1 e 2, tre avvii del programma di tokenizzazione per vocabolario per 3. Le righe sono quelle del prototipo, escluse le misure e la simulazione.

| Opzione | Tempo | Righe aggiuntive | Limite |
| --- | ---: | ---: | --- |
| 1 | 2,37 ms | 0 | Il recupero può fermarsi prima di una sola parte utile |
| 2 | 47,14 ms | 12 | Su 4.096 simboli del campione emoji stima 10.059 contro 3.891 e 8.807 |
| 3 | 1.692 / 1.789 ms a freddo | 5 per l'adattatore più la selezione dei caratteri | Latenza a caldo, costo remoto e integrazione completa non misurati |

**Eseguita** la verifica di identità sui campioni di 4.096 caratteri italiani, inglesi e di codice del progetto. Tutte le varianti danno 1.138 in ciascun caso perché il prototipo mantiene il percorso base per codice e testo senza gli alfabeti selezionati. Un conteggio esatto generalizzato cambierebbe questi valori. Oggi la compattazione può già consultare un contatore vicino alla soglia (0,8–1,25 volte la soglia), con controllo della disponibilità, cache e ripiego. Una sottostima elevata può evitare proprio quella fascia.

**Raccomandazione unica.** Scegliere l'opzione 3 per dimensionare le letture di testo denso quando esiste già un contatore autorizzato per quel motore. Conservare il risultato attuale negli altri casi, senza nuove destinazioni per il testo. Si evitano i rifiuti simulati a 128.000 e si risparmiano da 40 a 89 letture a 8.000 rispetto ai pesi fissi. Il costo del contatore già caldo resta da misurare prima di un intervento.

## D. Upstream

**Eseguiti** il fetch reale e `upstream:status` su `upstream/main`. Nessun nuovo commit dalla notte 73. Nessun import.

## E. Copertura, limiti e ordine di unione

**Eseguita** la prova del job Windows su GitHub. La selezione è quella di `scripts/run-windows-core-tests.mjs`, con liste esplicite, esclusioni `deferredFiles` già presenti e una seconda suite ermetica. Fra i file già selezionati figurano le prove Git di configurazione, barriera di rete, scala e ambito, oltre alle verifiche LSP. Le directory intere non sono tutte in CI. Il job resta a un worker e 45 minuti.

La #709 aggiunge sei file, tutti **eseguiti** nel [primo passaggio Windows](https://github.com/Edo771977/Atomic-Agent/actions/runs/52105712019/job/161116953585). Il job è verde in 26 min 34 s con 17.374 test superati e 107 esclusi nella selezione principale, altri 82 superati e 10 esclusi nella suite ermetica. Il [secondo passaggio](https://github.com/Edo771977/Atomic-Agent/actions/runs/52105712019/job/161133371098) sul medesimo commit è verde in 30 min 49 s con gli stessi conteggi. I log confermano tutti i 104 test in entrambi i giri.

| File sotto `src/` | Test verdi |
| --- | ---: |
| `tools/os/fs/fs-write-retarget.test.ts` | 9 |
| `tools/os/proc/proc-list-header.test.ts` | 1 |
| `agent/progress/read-coverage.test.ts` | 44 |
| `agent-profiles/profile-loader.test.ts` | 17 |
| `skills/learning/experience-review.test.ts` | 20 |
| `skills/learning/learned-journal.test.ts` | 13 |
| **Totale aggiunto** | **104** |

Sulla [#710](https://github.com/Edo771977/Atomic-Agent/actions/runs/52102717466/job/161107286420) e sulla [#711](https://github.com/Edo771977/Atomic-Agent/actions/runs/52104295631/job/161112378383) lo stesso job senza l'estensione termina in 38 min 37 s. Le durate del runner variano. Restano invariati limite, soglie e parallelismo.

**Non eseguita** la suite completa delle altre cartelle di `src`. Oltre alle tre principali, sono state coperte integralmente `agent-profiles`, `compressor`, `prompt`, `llm/provider`, `session` e `skills/learning`. Per il resto, compresi gli altri strumenti, solo i file mirati citati e la selezione della CI. Nessun cambio di privilegi o di impostazioni di sicurezza. Le prove esterne conservano il carico della macchina, con variazioni da un lancio all'altro.

**Eseguiti** `lint`, `imports:check`, `typecheck:tests` e `docs:check` su ogni ramo. Nessun nuovo errore rispetto ai 659 diagnostici esistenti. **Eseguito** `git merge-tree --write-tree` con main e fra ogni coppia senza conflitti. I quattro rami partono direttamente da main. Nessun ramo di prova pubblicato, nessuna PR unita.

**Eseguita** la lettura delle PR aperte alle 14:38 CET. Ordine consigliato per priorità, senza dipendenze fra rami. Il controllo condizionale escluso è `Prompt regression`. La fotografia riguarda i commit indicati. Il commit che la registra riavvia la CI della sola #712.

| Ordine e livello | PR | Testa | Verdi | In corso | Esclusi | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 · sicurezza | [#711](https://github.com/Edo771977/Atomic-Agent/pull/711) | `58add63ce4` | 26 | 0 | 1 | 0 |
| 2 · doc/test | [#709](https://github.com/Edo771977/Atomic-Agent/pull/709) | `1374eaf708` | 26 | 0 | 1 | 0 |
| 3 · normale | [#710](https://github.com/Edo771977/Atomic-Agent/pull/710) | `8629897c0a` | 26 | 0 | 1 | 0 |
| 4 · doc/test | [#712](https://github.com/Edo771977/Atomic-Agent/pull/712) | `c92131ddf9` | 21 | 0 | 0 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | `56ab053911` | 14 | 0 | 0 | 1 |

Il [job Windows della prima versione del rapporto](https://github.com/Edo771977/Atomic-Agent/actions/runs/52111813337/job/161136348991) è verde in 36 min 49 s. Il [job Windows della #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) resta rosso. Ramo lasciato invariato.
