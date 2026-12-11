# Import upstream — notte 14, rapporto richiesto 2026-12-18

Status: current
Owner: docs/reviews/

Prima attività eseguita il **10 dicembre 2026, Europe/Rome**; correzioni #555/#556 eseguite il **10–11 dicembre 2026**. Il nome `2026-12-18` segue la sequenza richiesta dal proprietario, non la data delle misure. Snapshot CI UTC: `2026-12-10T21:18:12.818395+00:00`. Base iniziale e finale della snapshot originaria: `2269cbfc5bb13859aef29be93df45cca0a8c2ae0`. Nessuna PR è stata unita da questa attività.

## Terza correzione di #555 e #556 — 11 dicembre 2026

Questa sezione sostituisce le conclusioni correnti delle sezioni storiche sotto; conserva tutte le prove precedenti. Un solo nuovo commit per ramo esistente, senza merge né nuove PR. Basi rispettive `d1d6695603` e `680c344a4b`; main di confronto `a7252b93a7919e224f1fcb0c691c67fec92f9032`. Snapshot CI UTC `2026-12-11T08:03:45.569638+00:00`; dettagli, casi non eseguiti e mutazioni nell'[evidenza della terza correzione](upstream-import-night14-third-correction.json).

| PR | Head | CI GitHub osservata |
|---|---|---|
| [#555](https://github.com/Edo771977/Atomic-Agent/pull/555), [sicurezza] | [`251f635b55`](https://github.com/Edo771977/Atomic-Agent/commit/251f635b55dad768e6386405e0573465f3d5da38) | 5 IN_PROGRESS, 1 SKIPPED, 9 SUCCESS |
| [#556](https://github.com/Edo771977/Atomic-Agent/pull/556), [sicurezza] | [`d06831d6e8`](https://github.com/Edo771977/Atomic-Agent/commit/d06831d6e8e60381b0dee0f73d9742b7896875d2) | 3 IN_PROGRESS, 1 SKIPPED, 12 SUCCESS |

Il job nativo Linux LSP della nuova testa è SUCCESS. IN_PROGRESS e SKIPPED non sono passati. La CI #559 dopo il push è riportata nella descrizione PR. Ordine invariato: #555 → #556 → #559, senza dipendenze di branch. Il precedente rosso W10.2 skipped (1,2009 contro 1,2) resta registrato come instabilità segnalata dal proprietario, senza riproduzione su main in questa correzione; benchmark intatto.

**#555, decisione unica e attivazione.** Ogni URL passa dalla stessa normalizzazione di checkBrowserHost: userinfo, IDN, IPv4/IPv6 e punti finali sono verificati da test unitari. Fetch usa pattern HTTP(S)/file sul solo target posseduto, senza una seconda decisione basata su glob di host. Nessun HTTP context.route, nessuna intercettazione a policy vuota. Auto-attach ricorsivo flatten con pausa prima di attivare page/OOPIF/worker/shared worker/service worker; ripresa solo dopo guard e auto-attach dei discendenti. Il bridge interno Playwright 1.59.1 è ristretto e verificato; un driver incompatibile fallisce esplicitamente. Nuova connessione ricostruisce sessioni e proprietà; chiudere l'ultimo contesto rilascia la classificazione CDP. Target personali ripresi e staccati anche su errore, senza Fetch/Network; i metadati globali dei target restano visibili alla classificazione.

**Costo nativo osservato.** Con policy attiva Chromium rifiuta Fetch.enable e Network.setRequestInterception sui worker dedicati. Non vengono ripresi: **0 messaggi ordinari** in 20 giri per piattaforma. Un worker ordinario senza policy funziona come controllo positivo. Un'osservazione aggiuntiva reale di due casi rileva che anche Target.closeTarget è rifiutato: restano in pausa fino alla chiusura del contesto. L'etichetta diagnostica `closed` indica il tentativo, non una chiusura confermata; README corretto. L'asserzione più forte sulla conferma di chiusura è fallita due volte ed è conservata come diagnosi negativa. Shared worker con messaggio ordinario, service worker registrato e contenuto OOPIF sono accettati. Le due notifiche service-worker per caso sono osservazioni di attach, non due worker unici. Agente e replay usano contesti distinti, con guard simultanei nella prova replay.

**Prima → dopo.** Sulla base sei seam CDP **simulate** falliscono; altri RED mirati rilevano IPv6 senza parentesi e rilascio del contesto. Dopo: 20 giri matrice Linux **1220/0/20 = 680 casi Chromium eseguiti + 540 simulati**; Windows **1240/0/0 = 700 eseguiti + 540 simulati**. I casi simulati sono normalizzazione e protocolli CDP, non prove di rete. Suite browser completa Linux **10 × 652/0/2 = 6520/0/20**; ogni caso viene mantenuto. Target inerti finali separatamente **20 × 2/0/0 su entrambe le piattaforme**; normalizzazione/cleanup ripetuti 20 volte. Suite browser+prompt: Linux **1103/0/2**, Windows **1105/0/6**. Stesse asserzioni di tempo approvazione, file popup fuori scope, uso normale, navigazioni e download consentiti. Nessuna nuova dimostrazione operativa di aggiramento.

**Rete eseguita, contatori distinti.** In ciascuna matrice cache: 60 osservazioni (20 per policy vuota/host bloccato/file), tutte **1 download su 4 navigazioni**. Profili utente **simulati**, pagine e Chromium reali: 20 osservazioni per piattaforma, **0 richieste personali in pausa e 0 download aggiuntivi**. Prove target agente/replay: 40 osservazioni per piattaforma, **0 TCP e 0 HTTP** sullo spia; gli stessi zeri nei 40 casi target finali per piattaforma. Redirect/sottorisorse/WS di pagina e popup conservano i contatori nativi precedenti. Nella prova TLS/IDN distinta, 20 osservazioni: Linux **20 TCP, 0 HTTP, 20 nomi SNI**; Windows **29 TCP, 0 HTTP, 32 nomi SNI**. Sono finestre di fase dopo un controllo positivo, senza ID connessione né PID Chromium: handshake tardivi e causa dei pacchetti non sono separabili. Nessuna affermazione di zero SNI. Copertura universale ws/wss di shared/service worker **non eseguita e non attestata**; fermare il worker dedicato non dimostra filtraggio al suo interno. La vecchia misura 20 TCP/20 upgrade/9700 byte rimane storica, riferita a d1d6695603.

**#556, script reale senza eseguire il manager.** Risoluzione da metadata: workspace/node_modules → prefisso del Node effettivo → immagini Volta → installazioni asdf; avvio process.execPath con CLI reale. Si monta solo il pacchetto, mai home/state/antenati del workspace. ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT indica lo script assoluto e funziona anche senza comando nel PATH. Native bwrap: shim bash asdf e symlink Volta a eseguibile non Node, diagnostica **2322**, hover ordinario, diagnostica fratello non nulla **2307**, sentinel assente. I layout manager sono fixture inerti, non installazioni reali di asdf/Volta.

**Compatibilità e confine dichiarato.** Solo se lo script non è risolvibile, la diagnostica dopo le modifiche conserva il lancio main senza sandbox con avviso una tantum: questa eccezione può leggere pacchetti fratelli. os.code.lsp resta stretto, rifiuta e indica l'opzione di configurazione; nessun fallback aperto per il tool. Errori di sandbox con script risolto non attivano il fallback. Pyright mantiene il comportamento main già documentato. TMPDIR personalizzato può nascondere progetto/server sottostante: limite preesistente documentato, non corretto né riprodotto su main qui.

**LSP prima → dopo.** Tre nuovi casi **eseguiti** falliscono sulla base 680c344a4b (due shim e rifiuto esplicito). Dopo, 20 giri **480/0/0 = 360 casi nativi bwrap/server + 120 layout metadata simulati su file system reale**. Configurazione senza PATH: altri **20/0/0**, con 360 casi esclusi dal filtro dichiarato. Layout metadata Windows: **120/0/0**. Suite LSP+prompt Linux col layout npm della CI **674/0/5**, Windows **659/0/20**. Una fixture SDK Linux conteneva inizialmente lo shim npm copiato da Windows (11 fallimenti): sostituito solo quel launcher con il normale symlink Linux; prova negativa conservata, nessuna modifica o quarantena di test. Anche un controllo browser senza opt-in no-sandbox del container ha prodotto 67 fallimenti di avvio, poi **1103/0/2** con l'ambiente corretto. Questi errori di setup non sono stati riprodotti su main e non valgono come RED del codice.

Mutazioni **simulate**, con browser/OS reali dove richiesto: **#555 10 introdotte / 10 uccise; #556 9 / 9**. Ogni difetto e il relativo esito sono nell'evidenza. Lint, imports:check, typecheck:tests e docs:check: tutti superati su entrambi i rami; prompt **451/0/0**, schema e hash invariati. Windows reale: spazi, symlink, forma 8.3 e unità logica subst eseguiti; unità fisica diversa da C: e macOS locale non eseguiti. Nessun test disattivato, quarantena nuova o soglia allargata; nomi dei casi di piattaforma non eseguiti e filtri nell'evidenza. Ricerca di cinque sentinel su **395 artefatti positivi**, **0 occorrenze**; nessuna nuova prova end-to-end Telegram.

Merge-tree con main, tra i tre rami e con tutte le PR aperte #437/#560–#565: nessun conflitto nuovo; restano i tre conflitti #437 già identici su main. Diff complessive sotto 1200 righe, verificate di nuovo prima del push del rapporto. Ledger: 355 identità conservate; #1680/#1691 attendono revisione #555 con il costo worker e i limiti WS/SNI; #1905 attende #556 col perimetro stretto del tool e l'eccezione diagnostica esplicita. #2047 sw4 è su main, sw5 è proposto separatamente in #564 e non verificato qui. #560–#565 sono attività altrui: controllati solo i conflitti. Upstream:status e censimento non rieseguiti per questa correzione; le snapshot iniziali prima/dopo sotto restano storiche. Consenso persona, esclusioni e project-path-rules invariati.

## Prima correzione di #555 e #556 — 10–11 dicembre 2026

Questa sezione aggiorna e sostituisce le affermazioni iniziali sui due rami. Le prove precedenti restano archiviate sotto. Confronto main aggiornato: `a7252b93a7919e224f1fcb0c691c67fec92f9032`; #554, #557 e #558 sono già unite. Mantenuti i rami esistenti e le loro basi, senza nuove PR, merge o rebase; **un solo commit correttivo per PR**, autore noreply e nessun identificatore di modello.

| PR | Nuovo head | CI GitHub osservata |
|---|---|---|
| [#555](https://github.com/Edo771977/Atomic-Agent/pull/555), [sicurezza] | [`d1d6695603`](https://github.com/Edo771977/Atomic-Agent/commit/d1d6695603ea025261108837c4c651c46413a429) | 5 IN_PROGRESS, 1 SKIPPED, 9 SUCCESS |
| [#556](https://github.com/Edo771977/Atomic-Agent/pull/556), [sicurezza] | [`680c344a4b`](https://github.com/Edo771977/Atomic-Agent/commit/680c344a4b48e1ec2441bf59f12d6e27fbf4583a) | 1 SKIPPED, 15 SUCCESS |

Snapshot UTC: `2026-12-10T23:14:50.704761+00:00`. Nomi, link e stati di ogni job sono nell'[evidenza correttiva](upstream-import-night14-correction.json), insieme ai nomi di ogni caso non eseguito. Il job nativo LSP della nuova testa è SUCCESS. IN_PROGRESS non significa superato; promptfoo opzionale SKIPPED non è verde. La CI del presente aggiornamento #559 è controllata dopo il push e riportata nella descrizione PR. Ordine di revisione/unione rimasto: #555 → #556 → #559; nessuna dipendenza di branch fra le due correzioni. #560/#561/#562 appartengono ad altre attività e sono incluse solo nel controllo dei conflitti.

**#555, cache e richieste personali.** La base `c6fd8eeb55` fallisce cinque regressioni reali: tre configurazioni scaricano cached.js quattro volte anziché una; le navigazioni personali aggiungono tre download anziché zero; manca la normalizzazione Unicode. Il runtime finale non installa HTTP context.route, mai nel Chrome utente. Fetch è per pagina e solo su host bloccati/file:, con Network.setBlockedURLs e WebSocket conservati. Con policy vuota e senza letture file non c'è intercettazione. Fetch.enable non è duplicato e un binding invariato non rifà la configurazione.

Prove **eseguite e simulate, distinte**: 20 giri finali per piattaforma. Windows **760/0/0 = 660 casi Chromium reali + 100 seam CDP simulati**; Linux **740/0/20 = 640 casi reali + 100 seam simulati** (il solo caso Windows 8.3/unità non è eseguito su Linux). In ogni giro cached.js è scaricato **una sola volta su quattro navigazioni**, con policy vuota, host bloccati e guard file. Le pagine personali, anche appena create e su un host bloccato per l'agente, conservano cache e script: **0 richieste personali in pausa, 0 download aggiuntivi**. Il flag userProfile è **simulato**; Chromium, pagine e server cache sono reali, senza profili/account dell'utente.

I popup ricevono un bootstrap CDP prima della navigazione; un target non posseduto viene classificato e ripreso senza Fetch né dati delle sue richieste. La classificazione usa metadati globali del browser ed è documentata: non viene nascosta come assenza totale di osservazione. Due ulteriori RED hanno trovato la sessione riusata dopo un riavvio e uno script personale trattenuto dalla sessione CDP di classificazione. Entrambi sono corretti e inclusi nei 20 giri finali, insieme a popup ordinari con script eseguito, file in scope, download, symlink/junction, spazi, 8.3 e unità logica non C:. Il popup file fuori scope resta bloccato anche con CDP pagina ritardato 500 ms. Ripristinate le righe vuote preesistenti nel README e documentato il rifiuto delle sottorisorse file fuori scope.

**Rete eseguita, limiti distinti.** Redirect, sottorisorse e WebSocket di pagina/popup già coperti restano a **0 TCP e 0 HTTP** sullo spia nei casi che lo richiedono. Per gli iframe HTTP restano 40 osservazioni per piattaforma: **40 TCP, 0 HTTP, 0 byte**. La nuova prova iframe IDN/TLS (`bücher.de`, instradato solo a loopback) verifica il blocco prima dell'HTTP, dopo il controllo positivo: **Windows: 20 osservazioni, 30 TCP, 0 HTTP, 38 nomi SNI; Linux: 20 osservazioni, 20 TCP, 0 HTTP, 20 nomi SNI**. I contatori TLS/SNI sono osservati nei 300 ms dopo l'inserimento, prima della chiusura del browser. Mancano ID per correlare ogni connessione col controllo positivo: i suoi handshake tardivi non sono separabili da quelli dell'iframe. I nomi sono arrivati realmente allo spia, ma non se ne attribuisce la causa. Non attesta occultamento universale TLS/SNI. Mancano PID e ruolo del processo Chromium: le connessioni non sono attribuite per supposizione a preconnect o traffico di sfondo.

**Worker WebSocket: limite aperto, non prova verde di isolamento.** Il tentativo CDP dedicato non ha garantito il blocco; Fetch.enable non è disponibile sul target worker. Sul guard finale la [riproduzione difensiva](upstream-import-night14-worker-probe.mjs), con server solo loopback e worker inerte, misura in 20 giri **20 TCP, 20 upgrade WebSocket, 9700 byte**, oltre al messaggio ordinario ricevuto. Le richieste HTTP ordinarie del contatore sono zero, ma gli upgrade sono traffico reale e sono contati separatamente. La proposta non verificata non viene pubblicata come protezione. README e ledger riportano esplicitamente questo limite, come consentito dalla richiesta. La riproduzione va eseguita dalla radice del checkout #555 con dipendenze installate e ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH; il bypass della sandbox Chromium è solo un opt-in del contenitore di prova.

Il caso sui tempi `third correction excludes human approval time` rimane invariato: **20 ripetizioni per piattaforma, 40 casi per piattaforma, zero fallimenti**, sia password=false sia true. Budget 2000 ms e attesa umana 2200 ms invariati; nessuna soglia rilassata. Suite completa browser+prompt finale: Windows **1096/0/6**, Linux **1094/0/2**. Test dei vincoli: browser-request-cache, browser-request-guard, browser-request-guard-unit, browser-request-boundaries, browser-request-reconnect e browser-domain-policy. Mutazioni finali: **15 introdotte, 14 uccise**; sopravvive la rimozione isolata dei pattern Network, ridondante col Fetch dei medesimi host.

**#556, diagnostica senza regressioni.** Sulla base `bfd97a7b8d` tutti gli otto nuovi casi nativi falliscono. Dopo la correzione: **14 casi × 20 ripetizioni = 280/0/0**, con TypeScript e Pyright installati, Node PATH symlink e shim, SDK NODE_PATH estraneo, manifest home/state/antenato, PyJWT di sistema e pacchetto inerte nel venv esterno. Hover e diagnostiche ordinarie in una sottocartella con node_modules interni funzionano; il sentinel fratello resta assente. I server Node partono direttamente col process.execPath canonico e lo script reale, senza env/PATH; la risoluzione SDK segue node_modules locali e ignora NODE_PATH/cartelle globali. packageOf non concede home, state dir o antenati del progetto. Transport riportato a LF.

Scelta esplicita: **confine stretto solo TypeScript su Linux**, in entrambe le vie di lancio provate. Per Python si conserva main: client diagnostico senza confine OS di lettura, tool isolato con sandbox Linux generale a rete chiusa. Il limite di riservatezza Python resta anche su Linux; montare interprete e sys.path senza un contratto provato avrebbe introdotto rifiuti falsi o grant troppo ampi. README e fork-differences lo dichiarano. Nessun fallback aperto per TypeScript. Suite LSP+prompt: Linux **663/0/5**, Windows **653/0/15**. Mutazioni: **13 introdotte, 11 uccise**; restano ridondanti il confronto home isolato e writableRoots rispetto ai mount read-only.

Su entrambi i rami: lint, imports:check, typecheck:tests e docs:check superati; src/prompt eseguito, nessun nuovo errore di tipo. Schema, descrizioni e hash prompt invariati; nessun mirror sidecar o consenso persona modificato. Merge-tree: pulito con main e fra le PR aperte, salvo i medesimi tre conflitti #437 già presenti su main. Diff complessive: #555 **721 righe**, #556 **525 righe**, entrambe sotto 1200. Windows 8.3 e unità logica via subst eseguiti; altra unità fisica e macOS locale non eseguiti. Nessun test esistente saltato, disabilitato o messo in quarantena. Le esclusioni -t del loop sui tempi sono filtri dichiarati; gli altri non eseguiti sono gate preesistenti di piattaforma/opt-in. Ricerca sentinel su 209 artefatti positivi JSON/log, cinque valori: **0 occorrenze**. Non è rieseguito end-to-end Telegram in questo correttivo.

Le sotto-wave #2047 sw4 e i seguiti app/UA sono su main tramite #554/#558/#557; sw5 catalogo/UI resta da affrontare. #1905 attende revisione #556 con il perimetro TypeScript preciso; Python e le altre piattaforme conservano i limiti dichiarati. #1680/#1691 attendono #555 con il limite worker/iframe; il replay screen è proposto separatamente in #560, non verificato qui. Il censimento/upstream:status iniziale sotto resta una fotografia storica: non è rieseguito o riclassificato per queste sole correzioni. Il ledger mantiene le 355 identità ed aggiorna le sotto-wave interessate.

## Esito iniziale e PR — snapshot storica

Pubblicati cinque temi indipendenti, ciascuno da main e sotto 1200 righe modificate: renderer 364; guard browser 503; LSP 433; misura UA 43; recupero app 112. #543 e #547 erano già unite alla partenza: nessun loro branch è stato modificato.

| PR | Livello | Base e dipendenze | CI GitHub osservata |
|---|---|---|---|
| [#554](https://github.com/Edo771977/Atomic-Agent/pull/554) | [sicurezza] | main; nessuna dipendenza tra queste PR | 14 SUCCESS |
| [#555](https://github.com/Edo771977/Atomic-Agent/pull/555) | [sicurezza] | main; nessuna dipendenza tra queste PR | 8 SUCCESS, 5 IN_PROGRESS, 1 SKIPPED |
| [#556](https://github.com/Edo771977/Atomic-Agent/pull/556) | [sicurezza] | main; nessuna dipendenza tra queste PR | 14 SUCCESS |
| [#557](https://github.com/Edo771977/Atomic-Agent/pull/557) | [doc/test] | main; nessuna dipendenza tra queste PR | 9 SUCCESS, 4 IN_PROGRESS, 1 SKIPPED |
| [#558](https://github.com/Edo771977/Atomic-Agent/pull/558) | [sicurezza] | main; nessuna dipendenza tra queste PR | 13 SUCCESS |

La CI è fotografata, non prevista. Nomi, esiti e link di **ogni job** sono nella [snapshot delle prove](upstream-import-2026-12-10-night14-evidence.json). I job ancora IN_PROGRESS non valgono come superati. Il renderer ha tutti i 14 controlli verdi; il nuovo [job nativo LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/48635405964/job/149470287073) è verde. Il fallimento grammar iniziale del browser resta registrato sotto; la testa corretta viene verificata da una nuova CI. L'esito del rapporto stesso è verificato dopo il push e indicato nella descrizione della PR.

Ordine consigliato per la revisione/unione: #554 → #555 → #556 → #557 → #558 → questo rapporto. Non ci sono dipendenze di branch fra le cinque PR. Le prove browser partono da main successivo a #543, come richiesto. #437 resta aperta e non modificata; il suo gate non è stato rieseguito da questa attività.

`git merge-tree --write-tree` è pulito fra main e ciascuna proposta e fra tutte le nostre proposte. Con #437 restano **gli stessi tre conflitti già presenti fra #437 e main**: `docs/user/upstream-2026-11-triage.md`, `src/agent/agent-loop.ts`, `src/tui/tui-command.ts`. Non sono stati risolti intervenendo sull'area espressamente esclusa dal lavoro. Nessun nuovo conflitto viene attribuito a queste PR.

## A — renderer #2047 sw4

Tipo della diagnosi precedente: analisi dei log di una prova **eseguita nella notte 13**, non una nuova misura. I dati disponibili sono:

| Dato | Misura o assenza |
|---|---|
| Server spia | `127.0.0.1:58476` |
| Tentativi / TCP / HTTP | 380 / **56** / **0** |
| Ripartizione per tentativo | top.location 19; iframe 19; meta refresh 18 |
| PID e ruolo Chromium | **non registrati**: browser/rete/renderer/utility non distinguibili |
| Timestamp per connessione e fase | **non registrati**: avvio/navigazione/tentativo non attribuibili per pacchetto |
| Traffico di sfondo o generato dall'app | **non determinabile** dai log: il contatore TCP non identifica component update, safe browsing, prefetch/preconnect, DNS o QUIC |

Le 56 connessioni non sono state riclassificate per supposizione. La ripartizione per tentativo non prova da quale processo sia partita una connessione né se abbia trasportato una richiesta HTTP dell'app.

RED su main: il modulo del renderer eseguibile era assente; è un fallimento di disponibilità, non una dimostrazione di evasione di un renderer già pubblicato. Le 56 connessioni appartengono alla prova separata della notte 13.

#554 introduce un host API inerte, disponibile solo con Chromium confinato da Bubblewrap Linux `--unshare-net`, senza interfacce oltre `lo`, e CDP su fd 3/4 via `--remote-debugging-pipe`. Mantiene route.fulfill/abort, CSP come header #531 e i flag di riduzione del traffico di sfondo e del resolver. Profili, credenziali e contesto sono separati. macOS/Windows rifiutano prima dell'avvio; nessun fallback. Catalogo e UI restano assenti, `available:false` invariato.

Prove **eseguite** Linux con Chromium 156: 20 ripetizioni, 560 test passati, nessun fallimento o salto. Stessa matrice di 19 tentativi per giro, **380 tentativi, 0 TCP e 0 HTTP** sullo spia host: fetch, XHR, WebSocket, EventSource, worker/service worker, window.open, navigazioni, form, iframe, img, prefetch, sendBeacon, meta refresh, eval e new Function. App ordinaria HTML/CSS/JS e messaggio ready valido ricevuti; schema, dimensione, frame e invio unico verificati. Albero dei processi controllato dopo chiusura e annullamento, nessun orfano nel test finale.

Prova **eseguita** indipendente da route/CSP: in 20 giri il socket di controllo host arriva allo spia una volta per giro; quello nel namespace non arriva mai (**0 connessioni**). Un container iniziale senza init lasciava uno zombie e il test lo rilevava: è stato corretto l'ambiente con init/subreaper, mantenendo l'asserzione. Non si conta quel primo tentativo come verde. La CI nativa Linux è anch'essa eseguita e verde. Rifiuto Windows eseguito; ramo macOS simulato, macOS reale non eseguito.

Mutazioni **simulate**, con browser/OS reali quando necessario: **9 introdotte, 9 uccise**. Vincoli e casi in `app-renderer.test.ts`: namespace, route, CSP, schema, frame, una sola consegna, annullamento, piattaforma ed ambiente.

## B — scope e domini persistenti del browser

La versione iniziale #555 installava context.route, frame/CDP e WebSocket. La correzione descritta sopra elimina context.route e corregge le regressioni di cache e pagine personali; i dati iniziali sotto restano storici. Le letture file automatiche usano lo scope della pagina/sessione; un rifiuto invita a `browser.navigate` per una decisione umana esplicita, senza rendere inutilizzabile il browser. Sono conservate le pagine personali non possedute. Il guard WebSocket del contesto precede il primo script del popup.

Baseline **eseguita** su main con fixture dentro il checkout, fuori dallo scratch implicitamente leggibile: 3 passati e 12 falliti. La prima fixture in scratch non era una prova dello scope ed è stata scartata. Ogni bersaglio esterno della prova valida verifica prima di essere effettivamente fuori scope.

Versione finale **eseguita**: Windows Chrome 158, 20×32 = **640 passati**; Linux Chromium 156, 20×31 = **620 passati**, più un caso Windows non eseguibile per giro. Per redirect, immagini, WebSocket di pagina e popup il server spia misura **0 TCP e 0 HTTP**, ricontrollati anche dopo la chiusura. Questo non è un risultato universale per ogni tipo di richiesta: la prova iframe distinta sotto osserva TCP senza HTTP. Click, location, popup, meta refresh, redirect verso host bloccato, immagini e WebSocket sono coperti per agente e replay. Uso normale accettato: navigazione/click HTTP e file nello scope, WS consentito, download dell'agente, lettura protetta esplicitamente approvata. Il replay conserva il divieto download preesistente.

Una fixture con ritardo CDP **simulato** di 120 ms e popup **reale** riproduceva 1 TCP e 1 HTTP per ciascuno dei due contesti prima del guard WebSocket di context: dopo la correzione entrambi sono zero. Cinque seam **simulate** in `browser-request-guard-unit.test.ts` controllano route, proprietà della pagina, scope distinti, assenza di policy e approvazione iniziale. Il Deny umano con smart low non applica la navigazione rifiutata. Un ECONNRESET/EPIPE del peer WS è gestito soltanto nella fixture; altri errori falliscono. Il reset del peer è riprodotto su main con fixture indipendente.

Mutazioni: **15 introdotte, 13 uccise**. Sopravvivono rimozioni isolate di CDP Fetch e Network.setBlockedURLs, coperte da altri strati. Le sopravvissute non sono contate come uccise. Test dei vincoli: `browser-request-guard.test.ts` e `browser-request-guard-unit.test.ts`.

Un ulteriore RED sulla prima proposta trovava un falso rifiuto del documento principale dopo il rifiuto di un iframe. Il seguito registra l'errore soltanto per il main frame; il documento normale resta leggibile. I popup file restano bloccati anche ritardando il CDP specifico di 500 ms (20 volte per ciascun contesto/piattaforma). La fixture con due replay seleziona ora l'ultimo contesto e la pulizia lega le proprie identità prima degli await.

**Limite misurato degli iframe:** per ciascuna piattaforma, 20 giri × due contesti = 40 osservazioni registrate, **40 TCP, 0 HTTP, 0 byte ricevuti** dallo spia dopo la chiusura del browser. Il sentinel del file esterno non è presente nel DOM/snapshot né eseguito. PID e origine del TCP non sono registrati: non viene attribuito per supposizione a preconnect o traffico di sfondo. Il guard blocca le richieste HTTP di questi casi, **non garantisce zero TCP**. Questo limite rimane aperto nella revisione #555; l'isolamento di sistema a zero rete appartiene al renderer #554.

## C — letture LSP Linux

#556 applica il confine stretto TypeScript anche al client diagnostico legacy, oltre al lifecycle dei tool; la correzione mantiene Python sul comportamento di main, con il limite Linux esplicito sopra. Mount read-only del progetto scelto, del server/pacchetti necessari, TypeScript, Node/env e file di librerie condivise risolti; nessun mount generale del genitore toolchain o degli alberi di sistema. Temporanei/cache privati sono utilizzabili. Nessun ripiego su letture aperte. Gli errori di dipendenza hoisted/fratella spiegano il limite; dopo la riparazione dell'installazione si può riprovare.

Baseline **eseguita** con TypeScript Language Server 6.1.0 e TypeScript 5.9.3: 2 prove normali passate, 3 di confine fallite su main. Il genitore SDK era esplicitamente configurato come toolchain per avviare il server installato; il sentinel era in un pacchetto fratello non necessario sotto quel genitore, raggiunto da un symlink del progetto. Questo dimostra quel leak, **non** che la policy corrente legga indiscriminatamente tutto il filesystem.

Prove native **eseguite**: 20 ripetizioni di sei casi con server reale, più lifecycle simulati, **440 passati, 0 falliti, 0 saltati**. In 20/20 per ciascun percorso il sentinel non compare in hover/diagnostiche; il progetto annidato con node_modules interni produce hover ordinario e diagnostica 2322. Alias di progetto/server con spazi funzionano. La lettura OS del fratello è negata, la lettura ordinaria ammessa; scrittura progetto negata e cache privata ammessa; credenziale fittizia assente dal processo.

Identità runtime durante consenso e ripartenza ordinaria: processo **simulato**, filesystem reale; altre 20 ripetizioni Linux 340/0 con 20 casi Windows non eseguibili, Windows 360/0/0. Coperti junction, 8.3 e unità logica non C:. I test puri coprono librerie esatte, default invariato, spiegazione delle dipendenze e recupero dopo errore. Nessun nuovo test di rete/spia in questa prova: il dato TCP è **mancante**, non zero.

Mutazioni: **10 introdotte, 8 uccise**. Sopravvivono riabilitazione del solo writableRoots (il progetto è rimontato read-only) e rimozione della canonicalizzazione nel collector (già eseguita dal chiamante). Vincoli in `lsp-read-isolation.native.test.ts`, `lsp-process-lifecycle.test.ts`, `lsp-read-isolation.test.ts`, `lsp-diagnostics.test.ts`.

Il probe del compilatore #549 è rinominato `upstream-import-2026-12-10-lsp-probe.mjs` con valori JSON inglesi e rieseguito. La sua propagazione del literal resta una misura **eseguita del compilatore non confinato**, distinta dalle prove native del server. Il limite legacy resta sulle altre piattaforme; il testo arbitrariamente inventato da un server autorizzato non diventa verificabile tramite filtro URI.

## D — recupero app, UA e documentazione

#558 propone la pulizia human-only con nomi esatti degli stage legacy corti, vuoti/morti/non verificabili, se non sono il lock di un'app esistente. Collisione verificata nuovamente dopo consenso. ENOTDIR/ELOOP conservano lo stage e avvisano senza rifiutare l'aggiornamento ordinario. Hostname limitato a 200 caratteri o omesso tramite etichetta `host`; identità sempre sul machine ID. Lo stderr PowerShell non è copiato: avviso con motivo fisso.

Prima del codice: matrice sulla base main 2 passati e 9 falliti; il nome vuoto era già accettato, i nomi lunghi riproducono il problema. Un ulteriore caso legacy non verificabile fallisce prima della sua correzione. Il probe stderr è **simulato**, non una misura nativa di PowerShell in errore. I file e le collisioni sono reali; approvazioni ed errno sono simulati. Il normale probe identità Windows è invece **eseguito**.

Versione finale, 20 ripetizioni mirate per piattaforma: **280 passati Windows e 280 Linux**, nessun errore. In ciascun giro 67 altri casi sono filtrati, non disattivati; l'intera area finale è poi eseguita senza filtro. La precedente matrice completa writer/identity era anch'essa 20 giri, 1680 passati Windows e 1660 Linux con 20 casi Windows non eseguibili. Test di negazione con smart low e successivo nuovo turno umano; dati integri e app collidente conservati. Mutazioni **9 introdotte, 8 uccise**; il flag human-only del chiamante è ridondante con trust_config del gate.

#557: la differenza UA **non si riproduce su main** con i due browser provati. La nuova regressione misura UA JavaScript e header HTTP uguali, nessuna condivisione di cookie/localStorage in entrambe le direzioni, chiusura replay e normale riuso del principale. **Eseguita 20 volte Windows e 20 Linux, 40/0/0**, già verde sulla base: nessuna modifica runtime inventata. macOS non eseguito. Le richieste HTTP ordinarie sono ammesse: non è una prova a zero connessioni. Le rimozioni non necessarie di righe vuote del README browser sono ripristinate nella correzione #555.

La prima CI #557 ha inoltre rilevato un errore della fixture: il confronto di tutti i cookie del principale incontrava un cookie aggiuntivo chiamato NID. Il log registrava solo il nome, non dominio/origine; questi dati restano mancanti. La fixture finale verifica cookie controllati su due origini (127.0.0.1 e localhost), localStorage e un cookie estraneo inerte su .invalid. Non stampa valori di cookie e non cambia runtime. È ripetuta 20 volte per piattaforma, 40/0/0, con gate e UA+prompt 452/0/0.

## Gate e fallimenti dichiarati

| Suite eseguita | Tipo | Passati / falliti / non eseguiti nel giro |
|---|---|---|
| Renderer + app + prompt Linux | eseguita + seam simulate | 633 / 0 / 2 |
| Renderer + app + prompt Windows | eseguita + seam simulate | 608 / 0 / 27 |
| Browser + prompt + sidecar + Telegram Linux | eseguita + seam simulate | 1878 / 0 / 4 |
| Browser + prompt + sidecar + Telegram Windows | eseguita + seam simulate | 1880 / 0 / 8 |
| LSP + sandbox + prompt Linux equipaggiato, prima dell’ultimo alias Windows | eseguita + seam simulate | 981 / 0 / 54 |
| LSP + prompt Windows, prima dell'ultimo alias | eseguita + seam simulate | 652 / 0 / 7; poi 20 giri lifecycle finali |
| App + prompt Windows finale | eseguita + seam simulate | 618 / 0 / 0 |
| App + prompt Linux finale | eseguita + seam simulate | 616 / 0 / 2 |
| UA + prompt Windows | eseguita + seam simulate | 452 / 0 / 0 |

`lint`, `imports:check`, `typecheck:tests`, `docs:check` superati prima di ogni PR; debt dei test fermo a 659, nessun nuovo errore. `src/prompt` sempre eseguito, hash invariati deliberatamente perché schema/descrizioni non cambiano. Nessun sidecar-event modificato: nessun mirror SDK da correggere. Nessun messaggio utente sintetico runtime aggiunto. Funzioni spente e cataloghi restano invariati; regressioni disabled/incognito e assenza di policy incluse. Ricerca eseguita su 492 artefatti JSON/log dei giri positivi, con sette sentinel distinti: zero occorrenze. I log rossi/mutati sono esclusi da quel conteggio e conservano intenzionalmente la riproduzione. Il nuovo sentinel LSP non è passato end-to-end attraverso Telegram: questa prova è non eseguita; le regressioni sidecar/Telegram sono eseguite separatamente.

I nomi dei casi non eseguiti sono elencati per file nella snapshot JSON. Le cause sono gate di piattaforma/opt-in esistenti: le sei nuove prove native LSP, non eseguite nel giro generale senza opt-in, sono eseguite separatamente 20 volte; i casi Windows 8.3 sono eseguiti su Windows. **Nessun test esistente è stato disabilitato o messo in quarantena. I nuovi test nativi sono vincolati alla piattaforma/opt-in dichiarati e sono eseguiti nell’ambiente previsto.** Nei comandi con `-t` i casi esclusi dal filtro sono indicati separatamente dalle prove realmente non eseguibili.

Gate Windows su filesystem reale: spazi/Unicode/sottocartelle, junction e nomi nativi 8.3. Unità non C: provata come unità logica con `subst`; **non è stata provata un'altra unità fisica**. I processi Linux nella fixture lifecycle Windows sono simulati. macOS locale e la prova Seatbelt #1827 restano **non eseguiti**.

Primo giro Linux sandbox: 23 fallimenti per Git/Python mancanti e consenso UID0 assente, **gli stessi riprodotti su main**. Completato l'ambiente (senza ridurre test o sandbox), il giro finale è 981/0/54. Primo giro Windows sandbox più ampio: 9 errori POSIX riprodotti su main; 2 ulteriori errori nativi intermittenti iniziali non si riproducono nel controllo mirato successivo su main. Non sono descritti come risolti da #556.

CI #555 grammar: `256 KiB grammar: think openers`, rapporto **1,333441 > 1,20**; 93 altri casi del job passati. Riproduzione dello stesso caso su main invariato: Linux **0,978510** e Windows **0,821242**, entrambi verdi con cinque coppie e soglia invariata. Le prime esecuzioni locali usano Node 26; ripetuto poi anche con **Node 25.7.0 Linux come in CI**, il caso passa con rapporto **1,002666** e cinque coppie. L'identico fallimento CI non è riprodotto. Le modifiche #555 non toccano gli esecutori/parser misurati. La causa resta aperta: nessuna soglia rilassata, nessun test escluso. Il primo tentativo di riavviare solo quel job è rifiutato mentre il workflow è in corso; la richiesta è poi accettata a workflow terminato. Il push del seguito browser avvia una nuova CI: l'esito iniziale resta registrato e non è trasformato in verde per supposizione.


Durante i loop nativi concorrenti, un giro Windows ampio osservava 1879 passati / 1 fallito / 8 non eseguiti: `review correction excludes human input time from the execution budget`. Il singolo caso su main passa e l'identico errore non è riprodotto. La ripetizione completa finale, terminati i loop, passa 1880/0/8. Non sono modificati il test preesistente, il budget di 2000 ms o le soglie.

Il job opzionale **promptfoo è SKIPPED** sulle sincronizzazioni che lo mostrano: il workflow preesistente richiede avvio manuale o etichetta `run-promptfoo`, non aggiunta da questa attività. Non è contato come superato e non è una quarantena introdotta qui. La snapshot JSON elenca anche gli esiti di questo rapporto prima dell'ultimo aggiornamento documentale; la sua nuova testa è ricontrollata nella descrizione PR dopo il push.

## E — upstream e stato realistico delle voci

`upstream:status` eseguito prima e dopo (entrambi da main, perché le proposte non sono unite):

| Valore | Prima | Dopo |
|---|---|---|
| fork | `2269cbfc5bb13859aef29be93df45cca0a8c2ae0` | invariato |
| upstream | `898d119cafc5a4fb3c793fa15f67524debc98ea8` | invariato |
| commit esaminati | 1034 | 1034 |
| identical / presente / pulito / conflitto | 119 / 21 / 66 / 828 | 119 / 21 / 66 / 828 |
| nuovi commit upstream da classificare | 0 | 0 |

Nessun nuovo commit o sotto-wave aggiunta per nuovo upstream. Le conte di merge non misurano il completamento funzionale dei port. Restano queste sotto-wave:

| Voce | Su main alla snapshot | Proposto qui | Per chiudere realisticamente |
|---|---|---|---|
| #2001 | completa | nessun port | nessun seguito richiesto |
| #1756 | completa | nessun port | #1867 resta rinviata |
| #1827 senza MCP | implementazione completa | nessun port | prova nativa macOS non eseguita |
| #1905 | completa con limite #549 documentato | #556 confine Linux, anche client legacy | revisione/unione #556; limite fuori Linux e testo inventabile da server autorizzato espliciti |
| #2047 sw1-sw3 | su main | #558 recupero; #554 sw4 eseguibile Linux | revisione/unione, poi sw5 catalogo/UI; nessun renderer esposto ora; macOS/Windows senza backend equivalente rifiutano |
| #1680 + #1691 sw1/sw2/sw3 | contratti, Linux inerte con limiti #545/#548, versione futura #550 e replay #543 uniti | #555 guard comuni; #557 regressione UA | passi screen nel replay, backend altre piattaforme, recorder/UI; limite TCP iframe #555 documentato; non dichiarate complete |
| #1855 / #1867 | rinviate | nessuna | decisioni congelate, non riaperte |

Il [censimento](upstream-import-2026-12-10-census.md#stato-verificato-notte-14) contiene la tabella aggiornata. Il [ledger aggiornato](upstream-import-2026-12-10-night14-ledger.json) eredita esplicitamente il ledger precedente con SHA-256, aggiorna sette voci e lascia 348 voci invariate; risoluzione verificata a 355 identità uniche, 15 esclusioni #475 conservate. Le categorie storiche 186/149/5 non sono state scambiate per completamento delle sotto-wave.

Esclusioni #475, project-path-rules e preferiti cloud #437 non toccati. Consenso persona congelato, broker non costruito, tutti i nove consumer indicati restano spenti. Nessun nuovo import di imap-mail, telephony, guest, subagent.run, server llama esterni, sandbox MCP, indice file, browser take-over o delle issue escluse.

Sw5 #2047 non avviata per il vincolo esplicito di non esporre il renderer e per la revisione del prerequisito #554; replay screen e altri backend non fanno parte dei port richiesti in A–E e restano elencati come mancanti. Non vengono simulati per dichiararli chiusi. L'attività conclude le voci A–E con i limiti e la CI ancora osservabile descritti sopra, senza unire PR.
