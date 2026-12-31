# Notte 78 · Affidabilità delle prove Windows

Status: current
Owner: docs/reviews/

Rilievi del **31 dicembre 2026**, ora italiana. Il 20 febbraio 2027 nel nome prosegue la sequenza dei rapporti. **Eseguiti** fetch di `origin main` e tre controlli di ascendenza su `7da12ac913`. Presenti #720 `37d1ca8f1b`, #721 `76394ba3dc` e #722 `7da12ac913`. I remote corrispondono a quelli di `atomic-nightly`. Nessun intervento sul suo ref duplicato. Nessun candidato, import, modifica di produzione o unione su GitHub.

**Eseguita** indica una prova sull'host indicato. **Simulata** identifica fixture, mock e alterazioni temporanee. **Non eseguita** segnala una lacuna. Nei test misti distinguo il filesystem e i processi reali dalla politica o dalla piattaforma simulata. I conteggi si riferiscono a singoli casi.

**Esito Windows**. Nei sei gruppi residui i rossi scendono da 60 a 48. Aggiungendo i nove gruppi della notte 74, il primo giro conta 54.135 verdi, 51 rossi e 2.323 condizionali. Dei 51 rossi, 37 dipendono dalla posizione del checkout o dai fine riga. Due sono riproduzioni di difetti del prodotto. Una prova aggiuntiva segnala un rischio sulla decisione di scrittura tramite junction.

## A · Percorsi e isolamento

**Eseguita** su Windows, Node 26.13.1, installazione da lockfile e Vitest fuori sandbox con un worker, la riproduzione sui file della [notte 75](upstream-import-2027-02-17.md). Riprodotti tutti i 26 rossi. Nel giro mirato dopo A, 25 verdi e un rosso di prodotto rimasto invariato. **Nel giro completo C, 24 dei 26 restano verdi.** Al difetto CLI si aggiunge il caso 20, che supera il limite temporale anche nelle tre ripetizioni. Nei nove file, incluso quello separato per procfs, 205 verdi, 1 rosso e 99 condizionali. Il confronto include anche la lettura delle ACL discussa in B.

**Eseguite** prima delle correzioni le chiamate con sottocartelle Windows e spazi, letture della chiave fittizia, alias tramite junction, risoluzione di argomenti e costruzione dei percorsi. **Simulati** il destinatario delle immagini, i canali, la politica di sessione e l'avvio del runtime. Su Windows la sandbox richiesta non ha un backend e la richiesta è rifiutata. Linux e macOS nelle fixture Windows verificano la costruzione della politica e degli argomenti. **Non eseguito** alcun confinamento nativo Linux o macOS su Windows.

Per riprodurre, usare `node node_modules/vitest/vitest.mjs run --maxWorkers=1 src/<file>.test.ts`, mantenendo l'ordine del file per `serve-command`. In tabella **R→V** indica un rosso riprodotto su main e un verde sul ramo. **R→R** conserva il rosso. Nella colonna finale, **M** indica una protezione rimossa solo nella copia di prova, con conseguente rosso osservato su Windows. **Simulate** le rimozioni, **eseguita** la verifica del fallimento. Nessuna mutazione è nei commit. Per i casi funzionali è indicato il risultato esatto verificato.

| N. | File sotto src e caso | Causa e modifica | Esito e prova di efficacia |
| ---: | --- | --- | --- |
| 1 | tools/coerce-tool-args · due immagini | Assoluti Unix ambigui. Serializzazione JSON di due percorsi assoluti nativi. | R→V, array esatto ordinato e prompt invariato. |
| 2 | tools/coerce-tool-args · invocazione | Anche il singolo argomento deve superare la risoluzione Windows. Usiamo un assoluto nativo. | R→V, dispatch al tool e stato ok. |
| 3 | tools/read-scope/state-secrets · lettura diretta | Windows rifiuta l'assoluto procfs. Nella nuova fixture state-secrets-procfs usiamo la grammatica POSIX e la piattaforma Linux. | R→V, M senza riconoscimento di environ. |
| 4 | state-secrets · cd /proc/self | La risoluzione con separatori Windows perde il percorso ricomposto. Fixture POSIX separata. | R→V, M senza rilevazione procfs. |
| 5 | state-secrets · cd /proc | Stessa causa per self/environ relativo. Fixture POSIX. | R→V, M senza rilevazione procfs. |
| 6 | state-secrets · PID da sostituzione | La ricomposizione richiede slash POSIX. Fixture POSIX. | R→V, M senza rilevazione procfs. |
| 7 | state-secrets · pushd | Directory corrente simulata con path.posix. | R→V, M senza rilevazione procfs. |
| 8 | state-secrets · grep ricorsivo | Directory del processo normalizzata secondo l'host. Fixture POSIX. | R→V, M senza classificazione delle directory procfs. |
| 9 | state-secrets · find /proc/123 | Come sopra, con PID numerico. | R→V, M senza classificazione delle directory procfs. |
| 10 | state-secrets · cd e chiave | Chiave rilevata con grafia Windows. Home con spazio, stato e file costruiti con join. | R→V, M eliminando la regola sul nome della chiave. |
| 11 | state-secrets · find e chiave | Stessa differenza nel risultato di find. Stessa radice nativa. | R→V, M eliminando la regola sul nome della chiave. |
| 12 | sandbox/os-sandbox · scritture | Percorso del progetto risolto sull'unità dell'host. Home, progetto e temporanei nativi. | R→V, M senza radice temporanea scrivibile. |
| 13 | os-sandbox · credenziali | Separatore diverso. Verifica esatta di .ssh, .aws e stato sotto la home nativa. | R→V, M senza i divieti di lettura. |
| 14 | os-sandbox · chiave esterna | Radice del modello priva di unità. Assoluto risolto e controllo della chiave interna non duplicata. | R→V, M senza i divieti di lettura. |
| 15 | os-sandbox · progetto nello stato | Grafia della directory protetta. Progetto costruito sotto lo stato nativo. | R→V, M senza i divieti di lettura. |
| 16 | os-sandbox · Seatbelt | Il parametro W0 contiene la radice nativa. Confronto col parametro completo. | R→V, M cambiando il nome del parametro. |
| 17 | os-sandbox · chdir | Radice Unix e cwd nativo discordi. Un solo progetto per autorizzazione e chdir. | R→V, M senza chdir. Rimane il rifiuto del progetto nello stato. |
| 18 | os-sandbox · root ed etc | L'inventario account dipende dalla piattaforma effettiva. Simulati Linux e inventario vuoto fuori Linux, verificata anche la grafia canonica di root. | R→V, M senza divieti di lettura. |
| 19 | os-sandbox · toolchain | La cartella temporanea scrivibile includeva lo stato della suite. Separata la radice temporanea. | R→V, M senza mount in sola lettura della toolchain. |
| 20 | os-sandbox · 60.001 directory | Stessa sovrapposizione, poi su Windows manca find nativo. Separati i temporanei e simulata fuori Linux la risposta di find per l'albero vuoto rinominato. | R→V, M senza protezione di node_modules. Invariati ordine dei mount, scrivibilità dopo rinomina e 5.000 ms. Rosso per tempo in C. |
| 21 | runtime/composition/runtime-egress-guard · scrittura | La risoluzione rifiuta l'assoluto Unix prima del confronto. Radici native distinte per progetto, esterno e copia del worker. | R→V, M senza controllo in uscita e in un'altra prova senza identità del worker. Vedi anche il rilievo separato sulla junction. |
| 22 | channels/build-extra-channels · inbox | Separatori Unix nel risultato atteso. Stato assoluto e join per ciascuna inbox. | R→V, tre record esatti, ordine e abilitazioni. |
| 23 | cli/memory-backup · nome predefinito | Slash fissi. Cartella temporanea del test e join. | R→V, percorso completo e data immutata. |
| 24 | cli/skill-history-command · revisione | Il comando suggerito non è utilizzabile. Su Linux il testo cercato è nel percorso. Test intatto. | R→R, riproduzione nella sezione prodotto. |
| 25 | cli/serve-command · tunnel | PATH e Path coincidono. La prova azzerava anche la ricerca di icacls. Spia limitata a findOnPath, con ripristino. | R→V, M omettendo il messaggio. Verificati nome cercato e mancato avvio. |
| 26 | serve-command · chiave generata | Il percorso restava vuoto e la spia conteneva il precedente avvio. Stato azzerato prima di ogni caso. | R→V, M senza registrazione per il mascheramento. Rosso anche per chiave fornita. |

**Simulata** su ogni sistema la lettura procfs con i classificatori effettivi. I sette casi sono stati spostati, senza salti. **Eseguita** su Windows la verifica aggiuntiva della protezione nativa della chiave e del permesso per un file ordinario, con comando simulato. La rimozione dell'elenco dei segreti rende rossa anche questa verifica.

**Eseguiti** 20 giri consecutivi di 16 prove mirate, 320 verdi complessivi, inclusi tunnel, mascheramento, backup, segreti e guardia di scrittura.

**Eseguito** il confronto Linux in container locale senza rete, immagine `night74-verify:local`, Node 25.7.0, archivi Git di main e del ramo unito. A passa da 302 a 303 verdi, B compreso installer da 143 a 147. Totale 445 su 18 file prima e 450 su 19 dopo, 2 condizionali per lato, zero rossi. **Non eseguita** la suite Linux completa in locale.

## B · Collegamenti e host

**Eseguita** la prova dei nove file più `local-llm/backend/backend-installer-stable-repo`. Su main 16 rossi. Dopo B 138 verdi, 8 singoli casi non eseguiti per EPERM e un condizionale preesistente in project-instructions. Le prove miste sono separate per non perdere la parte eseguibile. Ogni junction è stata esercitata sul filesystem Windows. **Eseguiti** 20 giri consecutivi dei 12 casi attivi interessati, tutti verdi. **Simulate** le rimozioni delle protezioni nella copia staccata. Tutti e 12 hanno dato rosso nelle rispettive controprove, compreso il caso della skill condivisa quando si usa la cartella apparente anziché quella risolta.

| File sotto src | Rossi su main | Eseguita su Windows dopo B | Non eseguita per EPERM sul link a file |
| --- | ---: | --- | --- |
| skills/workspace-skills | 5 | 5 junction, politica canonica, globale e confinamento, radice progetto esterna, alias dello stato e condivisione | — |
| skills/skill-loader | 1 | Junction della cartella condivisa, nome e radice risolta | Manifesto esterno |
| skills/install-local-skill | 1 | Altri casi del file verdi | Link relativo mantenuto nella copia installata |
| skills/hub/skill-lock | 1 | Altri casi del file verdi | Impronta del testo dei due link |
| skills/hub/scan-skill-dir | 2 | Junction esterna segnalata come pericolosa senza seguirla | File esterno e alias interno |
| runtime/project-instructions | 2 | Import relativi, cicli ed esclusione degli import esterni anche senza link | File esterno e deduplicazione della stessa regola |
| runtime/project-trust | 1 | Junction, fiducia condivisa anche con grafia diversa | — |
| local-llm/core/core-contract | 1 | Junction della stessa cartella dati, client simulato | — |
| plugins/plugin-install | 1 | Junction assente dalla copia, manifesto regolare presente | File collegato assente dalla copia |
| local-llm/backend/backend-installer-stable-repo | 1 | Copia di entrambe le librerie, tipo regolare e byte esatti | Nessun salto |

`test/helpers/symlinks.ts` prova davvero un link temporaneo una volta per tipo e ambiente Vitest. Solo EPERM nella creazione, su Windows e in assenza della variabile CI, permette il salto con il motivo “symlink non consentiti su questo host”. Gli altri errori si propagano. Le cartelle usano junction e, dove possibile, anche symlink. **Simulata** la presenza di CI vuota e con valore 1. **Eseguito** il tentativo di collegamento su Windows, rosso in entrambi i casi già durante la raccolta. **Non eseguite** sul PC le otto controprove con veri symlink a file. **Eseguiti** gli stessi casi su Linux con symlink. Ulteriori 20 giri dei dieci file B nel container locale senza rete, 147 verdi e zero salti per giro, 2.940 verdi complessivi.

**Simulati** archivio Linux, piattaforma di destinazione e rete per l'installer. **Eseguita** l'estrazione sul filesystem Windows. In `backend-staging.ts`, `writeZipSymlink` copia il bersaglio se la creazione del link fallisce. Il test ora distingue tramite la prova indipendente dei permessi un link reale da una copia. Sul sistema abilitato verifica entrambi i testi della catena. Il rifiuto della destinazione esterna rimane attivo.

**Eseguita** la prova di Bash. `Get-Command bash` indica per primo il launcher WSL in System32. `bash --version` fallisce con assenza di /bin/bash nella distribuzione disponibile. Con la cartella bin di Git per Windows in testa al percorso del solo processo di prova, `src/skills/skill-script-runner.test.ts -t "runs a bash"` passa. Nessuna modifica al test né all'ambiente permanente.

**Eseguite** su main le prove di http-token-store, scoped-auth e http-command. 62 verdi complessivi, inclusi i 12 rossi precedenti. In memory-backup il tredicesimo errore ACL era ancora riproducibile nel lettore indipendente del test. Con i moduli di Windows PowerShell limitati al figlio il risultato è verde. La prova verifica ancora ACL protetta e singola regola per il SID corrente su entrambi i file. **Simulata** la rimozione della restrizione sul file di istruzioni, prova rossa. **Eseguita** anche la verifica di `skills/eval/checks`, 19 verdi su main. Il rosso di pulizia della notte 75 corretto dalla #717 non ricompare.

### Windows core

**Eseguita** l'ispezione del workflow Test e degli elenchi di `scripts/run-windows-core-tests.mjs`. I nove file B non sono inclusi. Il limite è 45 minuti. Il job precedente ha impiegato 42 min 10 s su [37d1ca8f1b](https://github.com/Edo771977/Atomic-Agent/actions/runs/52838037419). Su [7da12ac913](https://github.com/Edo771977/Atomic-Agent/actions/runs/52838145401/job/163564609549) ha impiegato 36 min 58 s con un rosso in `engine-registered-identity-native.test.ts`. Un margine di 2 min 50 s sul primo campione non giustifica l'ampliamento. Ambito e timeout invariati. **Non eseguita** una CI con elenco ampliato. I tempi dopo il push sono nella sezione finale e riguardano il job invariato.

## C · Nuova misura

**Eseguita** su Windows fuori sandbox sul solo ramo locale `n78/measure` a `1f1708b2d6`, unione di A e B. Base comune `7da12ac913`. Node 26.13.1, `npm ci --no-audit --no-fund`, un processo Vitest alla volta con `node node_modules/vitest/vitest.mjs run --maxWorkers=1`. I conteggi usano il primo giro, senza sostituire i risultati con le ripetizioni. H indica PC, T test, P prodotto, I intermittente. I condizionali non sono prove verdi.

Le sei esecuzioni riprendono [i filtri della notte 75](upstream-import-2027-02-17.md). Il primo gruppo esclude tools/os, tools/verify, llm/provider e skills/learning. Il settimo li recupera insieme ad agent, agent-profiles, compressor, prompt e session. **Eseguito** il primo giro dalle 09.17 alle 11.14 CET. Dei 2.399 file residui, 2.375 hanno almeno una prova attiva. **Non eseguiti** i condizionali preesistenti e gli otto casi EPERM di B.

### Conteggio dei casi

Ogni quadrupla indica file, verdi, rossi e condizionali. Le ultime quattro colonne riguardano il giro della notte 78.

| Gruppo | Notte 75 | Notte 78 | H | T | P | I |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| tools, skills, llm residui | 504 / 7156 / 26 / 538 | 508 / 7155 / 39 / 550 | 33 | 0 | 1 | 5 |
| runtime, memory, config | 329 / 4801 / 4 / 807 | 330 / 4802 / 2 / 810 | 2 | 0 | 0 | 0 |
| http, sidecar, sandbox | 221 / 1738 / 17 / 55 | 221 / 1752 / 3 / 55 | 1 | 1 | 0 | 1 |
| local-llm, channels, cli | 406 / 4936 / 12 / 56 | 406 / 4945 / 3 / 56 | 2 | 0 | 1 | 0 |
| tui | 528 / 5836 / 0 / 13 | 528 / 5835 / 1 / 13 | 1 | 0 | 0 | 0 |
| Altre cartelle | 404 / 8141 / 1 / 13 | 406 / 8169 / 0 / 25 | 0 | 0 | 0 | 0 |
| **Residui** | **2392 / 32608 / 60 / 1482** | **2399 / 32658 / 48 / 1509** | 39 | 1 | 2 | 6 |
| Nove gruppi della notte 74 | — | 878 / 21477 / 3 / 814 | 2 | 0 | 0 | 1 |
| **Tutto src** | — | **3277 / 54135 / 51 / 2323** | 41 | 1 | 2 | 7 |

**Eseguito** il controllo degli elenchi con git ls-files. 3277 file su 3277, 3277 distinti. Nella notte 75 i residui erano H 30, T 26, P 1 e I 3. I rami e il checkout sono diversi. La differenza fra i totali grezzi da sola non misura le correzioni.

| Gruppi della notte 74 | File | Verdi | Rossi | Condizionali |
| --- | ---: | ---: | ---: | ---: |
| agent | 150 | 2032 | 0 | 110 |
| agent-profiles | 7 | 69 | 0 | 2 |
| compressor | 2 | 16 | 0 | 0 |
| llm/provider | 162 | 2964 | 0 | 1 |
| prompt | 48 | 478 | 2 | 0 |
| session | 97 | 1686 | 1 | 6 |
| skills/learning | 6 | 71 | 0 | 1 |
| tools/os | 340 | 5714 | 0 | 679 |
| tools/verify | 66 | 8447 | 0 | 15 |

### Dettaglio dei rossi

**Eseguite** 60 ripetizioni isolate fra le 11.14 e le 11.50 CET, tre per ciascuno dei 20 file rossi, con lo stesso comando, il solo file e un worker. La colonna R1/R2/R3 conta i rossi dell’intero file a ogni giro. I nomi sono relativi a src e omettono il suffisso di test.

| File | Casi | Tipo | R1/R2/R3 | Diagnosi |
| --- | ---: | --- | --- | --- |
| skills/audit-starter | 1 | H | 1/1/1 | Il nome audit è seguito da CRLF nel manifesto e l'atteso termina in LF. |
| skills/skill-script-runner | 1 | H | 1/1/1 | Bash WSL non trova /bin/bash. Con Git Bash passa, vedi B. |
| llm/grammar/tool-call-branches | 3 | H | 3/3/3 | CRLF in tool-call.gbnf, regole generiche per fs e finish e ordine delle regole della sessione. |
| tools/browser/browser-request-guard | 26 | H | 26/26/26 | Tutti e 26 alla stessa precondizione della fixture, riga 83. Il file esterno è nel temporaneo consentito. Nessuna conclusione sulla navigazione da questi rossi. |
| tools/browser/scenario-replay-approval | 2 | I | 2/2/2 | Approvazione con e senza password. Prima navigazione oltre il budget, vedi fasi. |
| tools/browser/scenario-replay | 1 | I | 1/1/1 | Input umano. Stesso arresto prima della richiesta. |
| tools/browser/stop-launched-browser | 1 | P | 1/1/1 | Figlio ancora vivo dopo la chiusura. Vedi difetto 2. |
| tools/fusion/branch-workspace-cancellation | 2 | H | 2/2/2 | Il figlio dei due comandi, ignore e patch binaria, termina naturalmente dopo 2 s malgrado il segnale a 50 ms. Il tempo di taskkill forzato sul PC supera questa finestra. |
| tools/fusion/candidate-integration | 2 | I | 0/2/1 | Due prove sui file ignorati superano 15 s, una sul risultato dichiarato e una sul resoconto dopo la promozione. |
| config/settings-reference | 1 | H | 1/1/1 | Riferimento controllato con CRLF contro testo generato con LF. |
| runtime/scenario-store-admission | 1 | H | 1/1/1 | La directory di stato fittizia è sotto il temporaneo consentito, anche per il percorso ordinario. |
| http/webhook-session-store | 1 | T | 0/0/0 | Confronto degli inode come Number oltre la precisione intera sicura dopo rename. Collisione probabile, vedi controprova. |
| sandbox/os-sandbox | 1 | I | 1/1/1 | Caso 20, controllo temporale distinto dal rifiuto su main. Preparazione dopo la rinomina in 10.592 ms, limite invariato 5.000. Verde nel giro mirato A. |
| sandbox/tool-runner | 1 | H | 1/1/1 | Cancellazione durante bootstrap nativo. Il test concede 2,5 s dopo la richiesta di arresto forzato. Su questo PC taskkill impiega di più. |
| cli/node-env-bootstrap | 1 | H | 1/1/1 | Il primo import di cli/index.ts conserva CR dopo split su LF. |
| cli/run-agent-headless | 1 | H | 1/1/1 | Il file da negare nel test della pipe è creato sotto la cartella temporanea ammessa. |
| cli/skill-history-command | 1 | P | 1/1/1 | Suggerimento di approvazione errato, vedi difetto 3. |
| tui/components/logo-art.generated | 1 | H | 1/1/1 | Il generatore confronta logo-art.ts con byte LF. Stesso rosso su main, 9/9 con il solo file generato in LF. |
| prompt/app-prefix-parity | 2 | H | 2/2/2 | Grammatica con CRLF, impronte diverse con app abilitate e disabilitate. Riprodotti su main, 6/6 in LF. |
| session/usage-history-fork | 1 | I | 0/0/0 | Dopo la caduta del processo due record richiedono 909 ms contro 500. Stesso caso intermittente della notte 74, verde 3/3 mirato su main. |

### Controprove su Windows

**Eseguite** su main le riproduzioni della configurazione ereditata. Il clone per le misure si trova sotto la directory temporanea e Git ha `core.autocrlf=true`. In una copia di prova, con TEMP e TMP del solo processo separati dal checkout, browser-request-guard passa 27/27 e scenario-store-admission 4/4. Anche il caso headless è rosso su main e passa con TEMP separata. Il contenuto sintetico della fixture compare nel risultato catturato del giro rosso. Il rapporto ne omette il valore. **Simulati** progetto, stato e politiche. Questi tre file esercitano nuovamente il controllo di accesso quando il percorso esterno della fixture non ricade nell'area temporanea ammessa. Ripristinando i byte LF di Git nelle copie di `grammars/tool-call.gbnf`, `starter-skills/audit/SKILL.md`, `docs/user/settings-reference.md` e `src/cli/index.ts` passano anche i confronti di testo. In totale, 28 rossi dovuti alla posizione del checkout e 9 ai fine riga, compresi il logo e le due impronte del prompt. Nessun cambio al checkout di misura o alle impostazioni di Git per queste controprove.

**Eseguite** le due prove di candidate-integration su main, filtro `-t "rejects a declared provide|promotes but reports new ignored"`. Con TEMP ereditata passano in 14.459 e 11.960 ms, con TEMP dedicata in 8.549 e 8.529 ms. Nel blocco 1 avevano impiegato 15.161 e 15.013 ms. **Eseguiti** i due casi di cancellazione e l'arresto del browser anche su main, stessi tre rossi. Anche tool-runner fallisce su main al primo tentativo di cancellazione durante l'avvio nativo. I tempi di arresto misurati separatamente sono nella sezione prodotto.

**Eseguito** il controllo di webhook-session-store su main, verde in isolamento. Nelle 60 coppie di scritture reali il valore numerico dell'identificativo supera sempre la precisione sicura. Nessuna collisione osservata in queste 60 coppie, 60 cambi di identificativo BigInt e contenuto aggiornato senza temporanei residui. In 20/20 cartelle con file distinti ho invece ottenuto almeno una collisione con Number. Ad esempio 26458647832664467 e 26458647832664469 diventano entrambi 26458647832664468. Il primo rosso confrontava 19703248391657540 con se stesso. **Non eseguita** la misura BigInt sulla coppia di quel primo giro. Proposta, confrontare `statSync(path, { bigint: true }).ino` nel test.

**Eseguite** le tre ripetizioni complete di candidate-integration. R1 verde. R2 supera il limite sul file tracciato rinominato come ignorato (15.027 ms) e sul risultato dichiarato (15.013 ms). R3 supera il limite sulla cancellazione di file ignorati indipendenti (15.019 ms). I due casi ulteriori sono intermittenti, verdi su main in 13.535 e 12.982 ms e in entrambi gli altri giri. Non aumentano il conteggio del primo giro.

**Eseguito** il controllo separato del caso 20. Su main la preparazione si interrompeva per sovrapposizione con lo stato protetto. In A la verifica mirata è passata. In C è passato il controllo del mount di sola lettura di node_modules e quello di scrivibilità dopo la rinomina. La preparazione dell'albero rinominato ha richiesto 10.592 ms e poi 6.995, 7.042 e 6.691 ms contro 5.000. **Simulati** Linux e l'esito di find su Windows, **eseguite** creazione, rinomina e scansione su filesystem reale. La causa esatta della variazione di durata rimane aperta. Nessuna soglia modificata.

### Chromium e attesa umana

**Eseguite** tre serie mirate su Windows con Chromium reale, filtro `-t "excludes human"` e server locale. **Simulati** i dati di input e il ritardo umano di 2.200 ms. Nessuna modifica alle soglie o ai due file di test. Timer temporanei applicati in memoria dal caricatore Vitest, senza registrare i valori dei parametri. Tutti e nove i tentativi scadono durante la prima navigazione. Il contesto è pronto dopo 11–20 ms, la verifica che precede la chiamata termina a 17–55 ms, l'annullamento avviene a 2.000–2.008 ms. Nessun inizio di attesa umana. Altre due serie strumentate localizzano il ritardo nella navigazione del backend. Nell'ultima serie, tempi cumulativi in ms dall'avvio del replay, escluso il preriscaldamento del browser.

| Caso | Scenario letto | Contesto pronto | Backend navigate | Inizio goto protetto | Annullamento | Fine chiusura |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Input | 6 | 21 | 29 | 111 | 2.009 | 2.027 |
| Approvazione normale | 4 | 11 | 18 | 96 | 2.002 | 2.086 |
| Approvazione password | 2 | 10 | 16 | 103 | 2.005 | 2.018 |

L'istante del goto è stimato sommando i due intervalli arrotondati. La navigazione protetta non è tornata prima dell'annullamento in nessuno dei tre casi. Questi dati non isolano la causa interna a Chromium o al controllo dei redirect. L'intermittenza è storica. In queste serie non è stata osservata alternanza.

## Difetti del prodotto, per gravità

1. **Alta potenziale, decisione di scrittura attraverso una junction.** **Eseguita** sul PC con progetto temporaneo annidato, spazi, una junction reale e directory sorella esterna. **Simulata** la politica di sessione con un unico progetto vincolato. Nella stessa sessione ordinaria, `createRuntimeDispatchGuard` per `os.fs.write` rifiuta la destinazione esterna diretta ma restituisce null per il percorso sotto la junction interna che porta fuori, 20/20. `resolveProjectConstraint` considera sufficiente una corrispondenza lessicale o reale. Questa regola conserva un vincolo sui percorsi letti, ma da sola non dimostra che la destinazione effettiva di una scrittura sia protetta. **Non eseguiti** scrittura esterna ed esame di un trasferimento effettivo di dati. Va verificata la catena completa. Proposta, verificare separatamente il vincolo sulla destinazione canonica e sul più vicino genitore esistente, conservare gli alias interni legittimi e chiedere conferma umana se non si può stabilire la destinazione. È una prova aggiuntiva distinta dal caso 21, che verifica destinazioni dirette e identità del worker.
2. **Alta, arresto confermato mentre il figlio è vivo.** **Eseguita** la prova Windows sul figlio Node di proprietà del test, **simulati** browser e collegamento CDP. Riproduzione su main con `src/tools/browser/stop-launched-browser.test.ts -t "stops the Chrome"`. Dopo la chiusura del contesto, l'API risponde true e il processo non risulta terminato. Controprova indipendente, avviare un figlio Node senza finestra con timer di 60 s e dopo 50 ms chiamare `killProcessTree` con osservazione del callback e dell'uscita del figlio. In 21/21 prove `taskkill /T` restituisce 128 dopo 3.634–4.725 ms (mediana 4.057), il callback indica successo e l'uscita non arriva entro 25 s. Pulizia del figlio a cura della prova. In tre controlli diretti Windows richiede esplicitamente /F con lo stesso codice 128. Con /F su altri 21 figli, 21 uscite e codice 0 dopo 3.727–4.783 ms (mediana 4.192). In `src/sandbox/kill-process-tree.ts` 128 viene interpretato come PID già assente e impedisce il secondo tentativo. Proposta, usare la conferma di uscita sull'handle posseduto, vincolare l'arresto dell'albero alla sua identità e segnalare l'incertezza se non verificabile. Mai riprovare alla cieca su un PID riutilizzabile. **Non eseguita** questa prova sul percorso nativo Chrome con Job Object. Il costo di /F è una questione distinta dal falso successo.
3. **Media, istruzioni di approvazione delle skill.** **Eseguita** la CLI con bozze locali di prova, senza approvazione reale. In `src/cli/skill-history-command.test.ts -t "skill learned lists"`, la lista suggerisce `atomic-agent skill learned approve <id>`. Lo stesso comando con l'identificativo valido termina con codice 1 e rinvia alla TUI. L'asserzione cerca `/learn`, presente per coincidenza in `/learned-projects` con separatori POSIX. La controprova locale verifica il suggerimento errato e il successivo rifiuto. Proposta, distinguere i messaggi CLI e TUI in `formatLearnedList` e nella vista di dettaglio, indicare la revisione nella TUI e verificare la frase completa dopo la correzione. Nessun cambiamento alle regole di approvazione.

**Eseguite** anche le verifiche di percorso corto Windows 8.3, chiave attraverso una junction, progetto in sottocartella e uso ordinario. **Simulati** percorsi con unità D per lettura della chiave e scrittura verso altro progetto. **Non eseguita** scrittura su quell'unità.

## Lacune

**Non eseguite** prove su un host macOS, con un token Windows abilitato a creare symlink o su un'altra unità fisica. Il confronto Linux copre i file A e B. **Non eseguita** l'intera matrice Windows dopo aver cambiato il percorso temporaneo e i fine riga. I controlli mirati non sostituiscono il giro iniziale. La verifica della junction riguarda la decisione della guardia e quella sui processi riguarda il percorso con figlio posseduto. Restano da verificare gli effetti sulle operazioni complete. Nessuna correzione di prodotto in queste PR.

## D · Upstream

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## PR e controlli

**Eseguita** la lettura di GitHub il 31 dicembre alle 11.15 CET. Ordine di unione suggerito dopo revisione, con base indipendente main per ciascun ramo.

1. [#724](https://github.com/Edo771977/Atomic-Agent/pull/724) A, `n78/portable` a `bb196c4d76`. 28 controlli verdi, [Windows core in 37 min 09 s](https://github.com/Edo771977/Atomic-Agent/actions/runs/52931156720/job/163874046926).
2. [#723](https://github.com/Edo771977/Atomic-Agent/pull/723) B, `n78/links` a `7b7a3815df`. 21 verdi e un rosso. [Windows core in 30 min 37 s](https://github.com/Edo771977/Atomic-Agent/actions/runs/52930524073/job/163871929865), 17.391 verdi, 108 condizionali e il solo caso di arresto tramite handle in `local-llm/server/engine-owned-child.test.ts`, già intermittente. Riesaminare il rosso prima dell'unione. **Eseguiti** sul PC su main questo file e quello di identità nativa con un worker, 13 verdi e 4 condizionali, errore della CI non riprodotto localmente. **Simulata** l'identità illeggibile, figlio reale.
3. Questo rapporto, `n78/report`. [Controlli del ramo](https://github.com/Edo771977/Atomic-Agent/actions?query=branch%3An78%2Freport). **Non eseguita** la CI di questa PR al momento della stesura. Il workflow Test parte all'apertura della PR.

**Eseguiti** per A, B ed E lint, imports:check, typecheck:tests e docs:check. Nessun errore nuovo, 659 diagnostiche di debito esplicito. Per docs:check, ripristinati localmente i byte LF di Git nei file storici interessati da autocrlf. Nessuna modifica di archivio nei commit.

**Eseguiti** anche il secondo fetch di main, ancora a `7da12ac913`, e i sei confronti `git merge-tree --write-tree` di ciascuna PR con main e tra tutte le coppie. Nessun conflitto.

Unico ramo di prova locale `n78/measure`, mai pubblicato. Le mutazioni e le misure aggiuntive usano anche una copia a HEAD staccata. Nessun ramo remoto di prova. Nessuna PR unita.
