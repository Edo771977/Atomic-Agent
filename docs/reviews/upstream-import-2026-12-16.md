# Import upstream: notte 12, rapporto richiesto 2026-12-16

Status: review snapshot
Owner: fork maintainers

Attività iniziata il **9 dicembre 2026** e proseguita il **10 dicembre 2026**, fuso Europe/Rome. Il nome 2026-12-16 segue la sequenza richiesta, non indica una data futura di esecuzione. Snapshot tecnico e CI nell'[evidenza](upstream-import-2026-12-16-evidence.json). Nessuna PR è stata unita da questa chat.

## Stato delle voci

| Voce | Su main allo snapshot | Proposto questa notte | Rimasto / prossimo |
|---|---|---|---|
| #2001, #1756 | Complete | Nessun nuovo port | Nessun seguito |
| #1827 | Completa; #541 unita da altri | Pulizia API cache su main | Prova nativa macOS **non eseguita** |
| #1905 LSP | sw1–sw4 e #546 unite da altri | Sottoprogetti su main | Backend isolato Windows/macOS assente |
| #2047 app | sw1–sw3; #539/#544 unite da altri; sw4 sola policy #531 | Nessun nuovo port app in questa correzione | Renderer eseguibile **bloccato**; poi sw5 catalogo/UI |
| #1680 screen | sw1, sw3, snapshot #535; #542/#545 unite da altri | Adapter Linux inerte su main | Input e replay screen ancora assenti |
| #1691 scenari | Contratto/store #523/#533 e recupero #540 su main | #543 replay corretto in review | Recorder, replay screen e UI assenti |

Il ledger conserva **355 identità** e le relative categorie: 186 già nel fork, 149 dentro tema bloccate, 5 importabili, 15 escluse #475. I campi `night12` distinguono main, proposte e residui. Identità e categorie confrontate sia con `8bbd4d3ac4` sia con l'ultimo ledger della #537; nessuna riclassificazione implicita di una proposta come lavoro unito.

## A. Host del renderer #2047 sw4: bloccato

1. Upstream [desktop/main/my-apps-ipc.ts](https://github.com/AtomicBot-ai/atomic-agent/blob/31a24acf44161e525964d829b3344c1eff044649/desktop/main/my-apps-ipc.ts), ospita le app in una **BrowserWindow Electron**.
2. Il processo principale desktop avvia la finestra e registra il protocol handler `atomic-app` nella sessione Electron.
3. La finestra ha sandbox attiva, senza Node né preload; il documento viene servito dal protocol handler.
4. Il fork non possiede quel componente Electron; il candidato richiesto era un host headless con il Chromium installato, pilotato da Playwright.
5. Chrome Windows 158.0.8127.108 e Chromium Linux 156.0.8078.129 sono realmente disponibili e sono stati avviati.
6. Sia `page.route` sia CDP `Fetch.enable` hanno ricevuto **zero** richieste per `atomic-app://fixture/`: navigazione `net::ERR_ABORTED`, documento rimasto `about:blank`.
7. Lo standalone Chromium non espone il protocol handler Electron necessario per servire quel documento e il suo header CSP. Nessun host conforme è stato implementato o dichiarato disponibile.
8. La policy #531 resta inerte. Nessuna sostituzione con HTTP, CSP meta, mock o origine diversa; nessuna esposizione a catalogo/UI.

Prova **eseguita**: due sonde per piattaforma, su browser reali, ripetibili con [renderer-probe.mjs](upstream-import-2026-12-16-renderer-probe.mjs). Queste sonde usano il launcher diagnostico senza sandbox OS; non certificano l'isolamento del renderer. Una sonda Windows aggiuntiva con sandbox del launcher attiva ha completato con lo stesso ERR_ABORTED; non è una prova del renderer.

Prove renderer **non eseguite**: rendering ordinario e messaggio valido; fetch HTTPS/127.0.0.1, XHR, WebSocket, Worker, popup, top.location, target blank, form, iframe file, immagine HTTP, eval, Function, Beacon; messaggi oltre 4 KiB/chiavi extra; chiusura/annullamento senza orfani. Manca l'host conforme sul quale eseguirle. Resta necessario un componente che possa realmente servire `atomic-app` con CSP header prima di riprendere sw4.

## B. Replay browser #1680/#1691

#543 implementa un'API host-only, non registrata nel catalogo o nella UI. Usa soltanto il browser dell'agente; profilo utente/CDP esterno rifiutati. La capability annunciata resta inerte. I passi screen e upload/download/screenshot sono esplicitamente rifiutati.

Ogni invocazione rilegge l'hash del contenuto e il trust canonico, anche dopo la richiesta di un parametro. Ogni passo attraversa i tool browser esistenti, il check read/input live, B1, policy e guardia egress; il registro privato non ha trace, spill o consumer di memoria. Annullamento e budget di 60 s chiudono il solo contesto del replay; il prompt del parametro usa un budget separato di 5 minuti; limiti 200 passi, 500 riferimenti e 16 KiB di output a righe intere.

`file://localhost` resta ammesso **solo** attraverso decoder nativo, scope, input protetti, consenso browser_nonweb e controllo della pagina atterrata già esistenti. Non crea un grant nuovo. `javascript:`, `data:`, `blob:` e `view-source:` restano rifiutati dal contratto.

I parametri sensibili vengono richiesti durante il replay e non hanno default salvati. Il masking copre riflessione in DOM/titolo, console e URL di rete nel solo contesto temporaneo del replay. Anche valori corti e forme codificate restano locali: nessuna registrazione globale. Gli argomenti sensibili attraversano registro e hook come marker; solo la closure interna del tool ripristina il valore. La ricevuta asincrona interna rende nascosta anche l'anteprima browser_commit su campi ordinari. Nessun valore entra nello store, nei log dell'agente o nella memoria durevole; nessuno screenshot viene persistito. Il contesto nasce con download disabilitati e viene chiuso a ogni uscita, terminando anche le azioni ritardate. La sessione agente e la sua policy download restano operative. I conteggi della prima pubblicazione sotto sono storici; la correzione è verificata separatamente nella sezione dedicata.

Prova **eseguita** in Chrome/Chromium, su endpoint locali innocui: navigazione/clic/compilazione/lettura; mutazione dopo approvazione e nuova fiducia; screen rifiutato; cancellazione fra passi e durante una vera attesa pagina; quattro schemi proibiti; egress/host non consentito senza richiesta inviata e successivo consenso ordinario accettato. Approvazioni umane e dipendenze di policy sono fixture **simulate**, il browser e i server HTTP sono reali.

I test nuovi sono in `src/tools/browser/scenario-replay.test.ts`; il test in `page-debug-log.test.ts` confronta esplicitamente i byte default con il provider di segreti vuoto. Le prove negative includono `a/b`, `//`, `1/2`, `react/jsx-runtime`, `https://`, quote aperte e confini dell'output. Suite della prima pubblicazione Windows **1057/0/6**, Linux **1056/0/1**; venti ripetizioni Linux del file finale, **460 passati/0 falliti/0 skip**. I dettagli sono nell'evidenza. Le prove download Linux usano un profilo temporaneo ASCII con spazi: nel profilo Unicode la versione Chromium dell'ambiente non consegna gli eventi download, comportamento riprodotto anche fuori da Vitest. I percorsi del progetto restano Unicode; non viene introdotto alcun rifiuto di quei percorsi.

## C. Backend screen Linux, parziale e inerte

#545, **dipende da #542** nella prima pubblicazione; entrambe unite da altri su main allo snapshot di correzione. Adapter read-only AT-SPI senza registrazione e spento di default; altri OS rifiutati chiaramente. Target selezionato dal host, identità nativa PID/UID/inode/start-time e proprietario riesaminati prima/dopo consenso e cattura; password manager rifiutati. Categoria screen_capture, decisione umana sempre one-shot. Un revisore smart low non può superare Deny.

Helper Python GI fisso, ambiente senza credenziali/startup path, timeout 5 s e output 64 KiB. Al massimo 200 elementi, 2000 nodi e profondità 14; testo password mai letto. Parser #542: name e value mascherati prima della proiezione, valori sensibili omessi, troncamento #527 preservato. Nessun input, screenshot o replay screen.

Prova **simulata**: fixture registrata dall'app GTK minima, contratti, rifiuti, cambi identità, budget, cancellation, gate e testo ordinario. Prova **eseguita**: app GTK3 su Xvfb/D-Bus separato, AT-SPI reale, **20 acquisizioni e 20 annullamenti del processo helper**, sei elementi con Unicode, password omessa e credenziale innocua mascherata. Decisione umana **simulata**; nessun desktop personale letto.

Riproduzione su una checkout che contiene #545 e questo rapporto, con GI GTK/AT-SPI, Xvfb e D-Bus installati:

```sh
dbus-run-session -- xvfb-run -a node --import tsx docs/reviews/upstream-import-2026-12-16-atspi-proof.mjs
```

Il [driver](upstream-import-2026-12-16-atspi-proof.mjs) crea soltanto la propria app GTK e termina la sessione. La parte Windows/macOS del backend nativo è **non eseguita**, poiché rifiuta; i relativi contratti sono simulati.

## D. Bubblewrap: causa dimostrata e limiti

#538 mantiene ogni assertion e isola ciascuno dei quattro casi Git nativi in un processo Vitest distinto. Prima, al timeout di 15 s, il primo test continuava fino al proprio finally; `vi.unstubAllEnvs()` poteva cancellare HOME/XDG/GIT_CONFIG_GLOBAL della fixture successiva. `global-fixture.log` appariva già a sandbox spenta: interferenza fra fixture, non prova di un bug di isolamento produzione.

Prova **eseguita in CI**: branch diagnostico, barriera intenzionale sul primo test per aspettare l'avvio della fixture successiva, timeout e perdita delle env riprodotti nel [job 148649598779](https://github.com/Edo771977/Atomic-Agent/actions/runs/48400786472/job/148649598779). La barriera è stata rimossa. Nessun test saltato o messo in quarantena.

Il test corretto dispone di deadline motivate: 45 s per il caso nativo figlio, 60 s per il processo e 75 s per il padre, con fixture temporanea propria e nessun ripristino env condiviso. Workflow finale identico a main; matrice diagnostica rimossa.

Prova **eseguita in CI** sul commit `5f5651816e`: **10/10 job Bubblewrap root passati**, più normal e arm64, [run 48402440774](https://github.com/Edo771977/Atomic-Agent/actions/runs/48402440774). Anche il job ordinario del successivo head finale è passato. I dieci ID sono nell'evidenza.

Limite aperto: in #540 è comparso **Premature close**, senza timeout, sul codice Git/sandbox invariato dalla sua base. Il rerun ha fatto passare arm64/root ma normal è nuovamente fallito. Non è attribuito alla causa del timeout e non viene dichiarato risolto o riprodotto su un main puro. Comando interessato: `npx vitest run src/sandbox/sandbox-git-integration.test.ts` nel job Bubblewrap esistente. #544, che non contiene #538, riproduce ancora timeout/global exclusions in CI. Anche #543 alla head finale ha Premature close nel caso global exclusions su arm64 (job 148748389916), con root e normal passati: nessuna assertion di visibilità fallita in quel log. Unire #538 prima degli altri seguiti riduce l’interferenza del timeout, senza certificare la scomparsa di Premature close.

## E. Seguiti delle review

| Tema | PR | Comportamento e prova |
|---|---|---|
| Store corrotto #533 | #540 normale | Errore con file esatto e istruzioni di spostamento manuale approvato; nessuna cancellazione automatica. Byte corrotti preservati, poi rename manuale e save normale accettato. Filesystem **eseguito**, approvazione **simulata**, 20 ripetizioni |
| Cache #536 | #541 normale | Helper sincrono privato Linux; API pubblica async, ramo Darwin ridondante e paragrafo README duplicato tolti. Test filesystem **eseguiti**, process inventory Darwin **simulato**; native macOS **non eseguita**, 20 ripetizioni |
| Snapshot #535 | #542 sicurezza | name e value passano dal detector con knownSecretsFromEnv; nomi comuni e confini preservati. Snapshot **simulati**; 2 mutazioni/2 uccise |
| Lock #532 | #544 sicurezza, dipende da #539 | Unico parser condiviso active/stage con host+machine ID e boot ID. Host estraneo/boot ignoto/legacy non inferiti dal PID; contenuti integri conservati, recupero umano esistente. Identità nativa Windows/Linux **eseguita**, owner/gate fixture **simulati**; macOS **non eseguita**, 20 ripetizioni |
| LSP dopo #530 | #546 sicurezza | Radice del sottoprogetto più vicina dentro scope; nessuna estensione alla root Git esterna. Filesystem Windows/Linux **eseguito**, trasporto **simulato**; 20 ripetizioni, spazi/symlink/8.3/unità non C reali |

## PR, dipendenze, ordine e CI GitHub

Snapshot della terza correzione del 10 dicembre. #539, #544 e #537 sono state unite da altri, insieme alle PR già dichiarate. Main verificato: `68ab63b0b27eb9bd3565da11d8b40f1bb884eec5`. Nessun merge da questa chat. Le CI storiche restano nell’evidenza; la tabella riguarda le PR ancora aperte.

| PR | Livello / base | CI sull’head riportato |
|---|---|---|
| [#543](https://github.com/Edo771977/Atomic-Agent/pull/543) `3c81e4d1e6` | sicurezza; main | [Self-host image success](https://github.com/Edo771977/Atomic-Agent/actions/runs/48571956836); [Test in_progress](https://github.com/Edo771977/Atomic-Agent/actions/runs/48571956856); [Prompt regression skipped](https://github.com/Edo771977/Atomic-Agent/actions/runs/48571956868); [Bubblewrap isolation success](https://github.com/Edo771977/Atomic-Agent/actions/runs/48571956843) |
| [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) `56ab053911` | esterna; main | [Test failure](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825); [TUI (real terminal) success](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708862); [Self-host image success](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708964); [Bubblewrap isolation success](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708886) |

Ordine residuo: #543 indipendente su main, poi rapporto #547. #437 resta fuori perimetro con i conflitti già ereditati da main. Le dipendenze #539 → #544 della prima correzione sono storiche e ora entrambe unite da altri. Lo stato del workflow del nuovo commit del rapporto è indicato nel corpo di #547, verificato dopo il push.

## Controlli e mutazioni della prima pubblicazione

I conteggi di questa sezione documentano il primo ciclo; la correzione successiva ha prove e mutazioni proprie nella sezione dedicata.

Prima di ciascuna pubblicazione: lint, imports:check, typecheck:tests, docs:check e suite src/prompt. Debito esplicito TypeScript **659**, nessun errore nuovo. Non sono stati modificati schemi/descrizioni di tool: hash parity invariati di proposito, suite eseguita. Nessun sidecar event cambiato, nessun mirror SDK da aggiornare. Nessun messaggio runtime nuovo.

| PR sicurezza | Mutazioni distinte | Uccise | Sopravvissute |
|---|---:|---:|---|
| #542 | 2 | 2 | 0 |
| #543 | 18 | 17 | 1: rimozione del solo controllo trust iniziale, ancora coperto dalla verifica prima dei passi. Sei mutanti finali sui download sono tutti uccisi |
| #544 | 4 | 4 | 0 |
| #545 | 7 | 7 | 0 |
| #546 | 3 | 2 | 1: allargamento del solo ciclo, ancora bloccato dai controlli indipendenti sul marker e sulla root |

I mutanti sono eseguiti su copie isolate e ripristinati; nessun mutante pubblicato. Le regressioni iniziali RED sono registrate nell'evidenza. Durante il rafforzamento del test download erano sopravvissuti mutanti su deny/default/release: osservazione nativa CDP e controllo di un download ordinario dopo shutdown hanno chiuso questi buchi di prova; entrambe le fasi sono conservate, senza presentarli come uccisi prima della correzione. Il ciclo browser ha anche rilevato cleanup Windows EPERM/timeout: rimozione profilo resa asincrona con retry limitato e riferimenti della fixture catturati prima degli await; hook 30 s motivato da chiusura browser e rilascio handle OS. Nessun fallimento viene cancellato dal resoconto.

`git merge-tree --write-tree`: pulito con main, #537/#539 e fra le PR di questa chat, verificato di nuovo sui commit corretti; #534 è già su main. Con #437 si riproducono gli stessi conflitti già esistenti fra main e #437 in `docs/user/upstream-2026-11-triage.md`, `src/agent/agent-loop.ts`, `src/tui/tui-command.ts`. Quei conflitti non vengono risolti toccando il lavoro vietato. Nessuna modifica a project-path-rules, preferiti cloud o ai branch in review. Dopo l’unione esterna di #534 su main `8aa568cf64`, ulteriore verifica LSP/prompt: Windows 647/0/1 e Linux 644/0/4, più i quattro gate. Verifica combinata **eseguita**: Windows 1546 passati/0 falliti/8 skip di piattaforma; Linux 1540/0/8, più i quattro gate e src/prompt verdi. Una combinazione locale serve solo per la verifica; non viene pubblicata come PR né unita sul remoto.

## Correzione review del 10 dicembre: #543 e #544

Un solo nuovo commit per PR sul ramo esistente: #543 `76ca81f7a67832ba18bc35a4a036ca4a55febc05`, #544 `dad112daf445416faf7cda3e15bcca9f3f4b8769`. Il precedente import #544 è stato riapplicato come `02a004b6d4728fe1a3cf2803a95a2c9a7b336e55`, figlio diretto del prerequisito corretto `be45db58654f1eb13681ea08d8415d7dbef450f5`. Nessuna modifica o push al ramo #539; nessun merge remoto da questa chat.

Test prima del codice: #543 **6 fallimenti**, Chrome reale sulla base `9b62ada7d9`, con anteprima in chiaro, hook con valore, masking globale dei segreti corti e timeout del prompt riprodotti; #544 **3 fallimenti** sulla base riallineata `02a004b6d4`, con recupero ignoto/esterno e hostname cambiato riprodotti. Queste prove usano server e directory reali (**eseguita**), con risposte di approvazione e identità/PID di fixture (**simulata**).

Test dopo il codice: #543, comando richiesto `vitest run src/tools/browser src/prompt src/sidecar src/channels/telegram`, Windows **1834 passati, 0 falliti, 8 skip preesistenti**. L'intero file replay finale è ripetuto **20 volte in Chromium Linux: 600 passati, 0 falliti, 0 skip**. Sono comprese le varianti ordinary Enter, ordinary senza Enter e password, payload sidecar, hook/history/trace, chiave di diniego, smart low dopo Deny, segreti `a`/PIN, budget umano separato, cancellazione e download ordinario prima/dopo nello stesso browser. Approvazioni umane **simulate**; browser, HTTP, download e chiusure di contesto **eseguiti**. Il Chromium del container usa l'opzione diagnostica senza sandbox OS: non è una certificazione dell'isolamento renderer di A.

#544: `vitest run src/tools/app src/prompt`, Windows **606 passati, 0 falliti, 0 skip**; suite app nativa ripetuta **20 volte: 3120/0/0**, con junction, percorsi con spazi/Unicode, unità non C e forma 8.3. Linux **20 volte: 3080 passati, 0 falliti, 40 skip di piattaforma**. I casi null/host esterno richiedono un umano e conservano lock/coppia al diniego; stesso machine ID con hostname cambiato resta locale, lock vivo rifiutato. Il parser conserva il recupero/staging corretto di #539. Assenza di machine-id e boot derivati macOS/Windows sono fixture **simulate**; filesystem Windows/Linux **eseguito**; prova nativa macOS **non eseguita**. Due prove intermedie Windows hanno fallito nel comando di fixture `subst R:` (155 passati/1 fallito; nel primo ciclo il caso ricompare alla ripetizione 16). Reader e writer sceglievano entrambi R: con una sequenza existsSync/subst non atomica in file eseguiti in parallelo. I candidati sono ora disgiunti: R/T/V per reader, S/U/W per writer. Seguono 20 ripetizioni verdi della suite completa; nessuno skip aggiunto. La stessa scelta condivisa esiste su main, ma il fallimento identico non è stato eseguito su main.

Mutazioni della correzione, aggiuntive rispetto al primo ciclo storico: #543 **7 distinte / 7 uccise** (anteprima, argomenti hook, registrazione globale corta, output locale, timer umano, chiusura browser condiviso, download); #544 **5 / 5** (rifiuto ignoto, hostname usato come identità, PID di host esterno, boot derivato, motivo errato). Copie isolate e nessun mutante pubblicato. Tutti i quattro gate richiesti verdi su entrambi i rami; TypeScript conserva **659** diagnostiche di debito e nessun errore nuovo. Schemi, descrizioni e hash parity non cambiati; `src/prompt` eseguito.

Proposta sul costo intermittente, **solo rapporto**: misurare prima main contro main e poi main contro ramo sullo stesso runner fissato e inattivo, con warmup, campioni alternati e dispersione dei rapporti conservata. Solo dopo valutare un criterio robusto. Nessun aumento della soglia 1,2, nessuna modifica al test di costo e nessun test disattivato. I precedenti rossi Premature close sono storici; #538 è ora su main. La tabella sopra descrive la CI effettivamente osservata sui nuovi head, senza trasformare uno stato in corso o rosso in verde.

## Terza correzione: rappresentazioni delle approvazioni del replay

Base `76ca81f7a67832ba18bc35a4a036ca4a55febc05`; unico nuovo commit sul ramo esistente #543: `3c81e4d1e68e789d68d270702a22c160e1f2691f`. Il confine di presentazione è asincrono e locale al replay. Il gate continua a usare target reali per policy, regole, grant ed esecuzione; emette copie redatte di tutti i testi, inclusi campi futuri annidati. I soli ID opachi di routing e gli enum del protocollo mantengono l’identità. Pending getter/observer, input del revisore, riskNote, ragioni nel ledger, decisioni di rifiuto ed errori (anche frozen, annidati e risolti dall’host fuori scope) attraversano lo stesso confine. Nessun emitter globale sostituito.

La chiave primaria del diniego usa la rappresentazione mascherata; digest opachi del contenuto effettivo preservano il diniego anche dopo l’uscita dallo scope, con smart approval low attivo. I target rifiutati conservano digest e label mascherate, mantenendo alias nativi e regole sui genitori. Le ricevute di revoca restano valide quando la decisione viene copiata. L’attesa delle approvazioni, come quella dei parametri, è esclusa dai 60 s di esecuzione e ha lo stesso tetto separato di cinque minuti per attesa.

**Prima → dopo.** Gli 11 casi browser finali su una copia immutabile della base: **2 passati / 9 falliti**. Dopo: comando richiesto browser/prompt/sidecar/Telegram **1845 passati / 0 falliti / 8 skip preesistenti**; suite approval **469/0/1** (il caso pseudo-terminal POSIX su Windows). Tutti i quattro gate verdi, **659** diagnostiche di debito TypeScript e nessun errore nuovo. Descrizioni, schemi e hash parity invariati; prompt eseguito.

I casi coprono la catena navigate/type/Send/Next con browser_offsite, POST esterno consentito con http_write, policy ask/deny sul target reale, query/fragment/path, URL ordinario leggibile, diniego ripetuto e fuori scope, approvazioni browser_commit/browser_secret lente e tetto dell’attesa. In ogni caso sono controllati richiesta, pending/eventi, payload sidecar, testo e .txt Telegram, chiavi di diniego, trace, risultato ed errori.

**Ripetizioni finali:** 20 cicli Chromium Linux dei due file (11 casi browser e 7 casi del gate), **360/0/0**; 20 cicli Windows della prova nativa, **140/0/0**, con junction, 8.3 e unità non C. Altre 20 ripetizioni del caso rafforzato della ricevuta passano; i sei casi non selezionati per giro sono filtri `-t`, non test disattivati. Browser, HTTP e filesystem: **eseguita**. Risposte umane/reviewer e input di policy: **simulate**, usando il gate e la policy reali. Serializzatori sidecar/Telegram eseguiti con trasporto **simulato**, senza invii esterni. Browser Linux con launcher diagnostico senza sandbox OS; macOS nativo **non eseguito**.

**Mutazioni:** 16 distinte, **16 uccise**. Coprono redazione dei campi, pending/observer, chiavi e dinieghi fuori scope, decisioni/errori/request e resolve, input review, ledger, timer/tetto umano, policy sul target reale, alias rifiutati, ricevute e comportamento default. Nel primo ciclo una mutazione della ricevuta sopravviveva: il valore di fixture non redigeva la ragione dell’auto-approvazione. Fixture rafforzata, mutante ucciso e caso ripetuto 20 volte; entrambe le fasi restano nell’evidenza.

Un ciclo intermedio Linux fallisce alla ripetizione 18 nella navigazione della fixture agente dopo il timeout (interruzione chrome-error); la prova ora carica la pagina agente prima del replay e verifica che la stessa pagina sopravviva, seguita dai 20 cicli finali verdi. Nessuna modifica al backend e nessuna riproduzione identica su main dichiarata. Un runner unitario di sviluppo è stato interrotto per un rientro review introdotto con una microtask: valutazione interna riportata sincrona; nessun verde attribuito al run interrotto. Tre errori iniziali di tipi nella fixture sono stati corretti senza aggiungere debito. Nessun test saltato o messo in quarantena per nascondere questi esiti.

Questa correzione modifica solo #543 e #547. #539/#544 restano di storia distinta; le loro unioni sono esterne. La proposta sul costo rimane solo nel rapporto, senza cambi al test o alla soglia.

## F. Upstream prima e dopo

| Snapshot | Fork | Upstream | Totale | Identici | Presenti | Puliti | Conflitti |
|---|---|---|---:|---:|---:|---:|---:|
| Prima | `4ea7e05906` | `898d119caf` | 1034 | 119 | 21 | 67 | 827 |
| Dopo #530 | `336da3f221` | `898d119caf` | 1034 | 119 | 21 | 66 | 828 |
| Fine prima pubblicazione dopo #534 | `8aa568cf64` | `898d119caf` | 1034 | 119 | 21 | 66 | 828 |

`npm run upstream:status` eseguito davvero prima/dopo con upstream aggiornato. **Zero nuovi commit upstream**: nessuna nuova classificazione né sotto-wave ricavata da sorgenti nuove. Lo spostamento tecnico pulito→conflitto dipende dall'avanzamento del fork con #530, non da nuovo upstream. Le prossime sotto-wave funzionali restano quelle nella tabella: host atomic-app conforme, poi sw5; review replay browser e backend screen prima di replay screen. Nessuna importazione integrale implicita.

Il censimento upstream sopra è quello della prima pubblicazione; non è stato ripetuto nella correzione limitata a #543/#544. Lo snapshot corrente del fork per lo stato delle voci è `9a8b0bc456`, con le unioni esterne dichiarate sopra. I risultati precedenti non vengono presentati come una nuova esecuzione upstream:status.

## Non eseguito, saltato ed escluso

- A incompleta per il limite dell'host, con l'elenco completo delle prove renderer mancanti sopra; nessun mock sostitutivo.
- Native macOS #1827/cache/lock non eseguite; l'eventuale job macOS verify browser non è quella prova.
- Le suite mantengono i propri skip di piattaforma (Bubblewrap nativo su Windows, runner Linux/forme Windows e fixture browser specifiche): nomi e conteggi nell'evidenza. Nessun test disattivato o escluso per nascondere fallimenti, nessuna quarantena; i casi nativi di piattaforma restano esplicitamente condizionali; le selezioni `-t` dei cicli non sono la suite completa, che è eseguita separatamente.
- CI storica precedente alle correzioni, non stato dei nuovi head: #543: Premature close nel caso global exclusions, arm64; root/normal verdi. CI rossa #540: Bubblewrap Premature close e W10.2 skipped/data arrays rapporto 1,274 > 1,2. Quest'ultimo nome indica il percorso funzionale testato, non un test saltato. Nessuno dei due viene presentato come passaggio o dimostrato identico su main.
- Esclusioni #475 conservate: imap-mail, telephony, guest, subagent.run, server llama esterni, sandbox MCP, indice file, browser take-over, #2259, #1600/#1672/#1926, #2302/#2304/#2305/#2306. Nessun reopening.
- Consenso persona congelato: #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072 spenti; broker non costruito; #1855 e #1867 rinviate.
- Nessun dato personale usato: solo app, pagine, credenziali innocue e fixture proprie; nessuna pulizia automatica di contenuti utente.
