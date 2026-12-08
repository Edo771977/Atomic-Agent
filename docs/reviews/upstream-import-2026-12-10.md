# Import upstream — notte 6

Status: current
Owner: docs/reviews/

Esecuzione il **7 dicembre 2026, Europe/Rome**; il nome del rapporto del 10 dicembre segue la richiesta. Cinque PR di lavoro aperte, nessuna unita da questa attività. Il piano non è interamente esaurito: B è subordinata alla decisione A1, D ha soltanto il reader e restano le sotto-wave descritte sotto.

## Correzioni dell’8 dicembre

Il proprietario ha unito #484, #485 e #486. Le correzioni sono basate su main `935356da3`. La decisione A1 è presa: progettare il canale desktop fuori banda (c). Il primo consumer #1624 resta subordinato alla verifica nativa dell’isolamento. Le cifre nelle sezioni successive si riferiscono alla prima consegna. In particolare, la verifica del manifest Windows non certificava il successo della suite su Windows CI.

| Ordine proposto | Modifica e prova osservata |
|---|---|
| 1. [#490 setup-share](https://github.com/Edo771977/Atomic-Agent/pull/490), `2916951d6` | 14 fallimenti iniziali negli endpoint nativi, flag Go, credenziali argv e mailto, campi metadata, header Azure e comando Windows. Dopo la correzione, 573 test verdi nelle aree selezionate con prompt e manifest. Quattro mutazioni sulle forme di credenziale fanno fallire un test ciascuna. I controlli positivi sui due endpoint già corretti passavano anche prima. |
| 2. [#487 Logbook](https://github.com/Edo771977/Atomic-Agent/pull/487), `5af0afcc5` | La prova con antenato collegato falliva sulla testa precedente. I mutanti che omettono privacy della state dir, verifica dei byte letti o realpath del giorno falliscono ciascuno nel test dedicato. Dopo il ripristino, 498 test verdi con prompt e manifest. |
| 3. [#488 menzioni](https://github.com/Edo771977/Atomic-Agent/pull/488), `3a9aac35c`, `423476e46`, `b563965a5`, `b4ff0f559` | Quattro fallimenti iniziali su palette asincrona con 505 file, retry, origine del messaggio e incognito. Un controllo con spill reale include il caso positivo su disco in chat ordinaria. Altri due test rossi hanno richiesto di controllare la policy sul nome canonico anche con radice alias e di mascherare i nomi della palette a blocchi. Le mutazioni su nlink, prefisso digitato, origine runtime e incognito falliscono ciascuna nel test pertinente. Un test esistente sul contratto delle opzioni ha richiesto di conservare la forma dei turni umani. Il servizio dei turni verifica la provenienza di scheduler e goal. Le soglie delle fonti troncate e il limite delle API di listing sono documentati. |
| 4. [#491 progetto desktop](https://github.com/Edo771977/Atomic-Agent/pull/491), `4e6d17d2a` | Solo progetto. Descrive peer, input e cattura schermo per OS, nonce e consumo, rifiuto senza desktop e prove richieste prima dell’attivazione. I 500 test locali passati coprono il comportamento preesistente. |
| 5. [#489 rapporto](https://github.com/Edo771977/Atomic-Agent/pull/489) | Registra gli esiti e la decisione del proprietario. Censimento, stato upstream, prompt e manifest: 464 test passati. |

**Windows nativo.** Con TEMP in formato breve NTFS, i file selezionati dal manifest ed eseguiti con opzioni, timeout e worker del gate danno 48/48 per setup-share, 22/22 per il reader Logbook, 31/31 per scoped-mentions e runtime-mentions (105/105 includendo il servizio dei turni con le medesime opzioni), 42/42 per i contratti persona e 6/6 per il censimento e upstream-status. Le prove usano il filesystem Windows reale. Le corse complete del runner locale e di Actions hanno uno stato separato, consultabile nelle singole PR. Nessun merge eseguito in questa tornata.

**Suite integrali.** Sul checkout di #490 il runner locale si è interrotto per uscita inattesa del worker Vitest e pipe Windows chiusa, con uscita 1. I 48 test mirati erano passati. Sulla PR solo documentale #491 Actions segnala tre fallimenti in usage-operator-native sul gate Windows e uno nella ripresa del download segmentato su Linux. Entrambi i job erano verdi alla base 935356da3. Il diff della #491 cambia soltanto la guida. Questi esiti restano visibili indipendentemente da eventuali retry. [Windows #491](https://github.com/Edo771977/Atomic-Agent/actions/runs/48017510172/job/147310072817) · [Linux #491](https://github.com/Edo771977/Atomic-Agent/actions/runs/48017510172/job/147310073062).

Controlli integrali delle teste di codice: [Windows #490](https://github.com/Edo771977/Atomic-Agent/actions/runs/48017384404/job/147309655511), [Windows #487](https://github.com/Edo771977/Atomic-Agent/actions/runs/48017379665/job/147309639817), [Windows #488](https://github.com/Edo771977/Atomic-Agent/actions/runs/48018550203/job/147313578774). La suite locale finale della #488 ha 616 passati, zero falliti e la preesistente esclusione Windows del test TUI symlink. La suite scoped-mentions verifica separatamente una junction reale.

## Riferimenti e stato Git

Fetch di origin/main e upstream/main eseguiti. Upstream dichiarato e congelato: `20efc58611c5ac31827acd0c250da9e239e68332`, identico al limite della notte 5. Main iniziale `d04936f0fcecf4bfce64499a9df1bfb2549c72b7`; durante il lavoro il proprietario ha unito #476–#480, #482 e #483, fino a `91f47c7f5afd5b7b341adf57134044e062903449`. Le dipendenze precedenti sono quindi già su main. I rami interessati sono stati riallineati e le PR ritargettizzate a main. L'originale atomic-nightly è rimasto sul suo ramo, con le **7659 modifiche locali preesistenti** conservate; lavoro isolato in worktree dedicati.

Nessun import delle famiglie escluse da #475, di #2259, di project-path-rules o dei preferiti cloud della #437. Le proposte del censimento non cambiano esclusioni definitive.

### upstream:status prima e dopo

Comando: `node scripts/upstream-import-status.mjs --fork-ref <fork> --upstream-ref 20efc58611c5ac31827acd0c250da9e239e68332`. Sempre 1019 commit sorgente; stessa base `6d1f14fcd4ae08e592a71fe52f0146c5aa7bab64` e stesso upstream. [Snapshot con conteggi per area](upstream-import-2026-12-10-status.json).

| Snapshot | Fork | Identical | Presente | Pulito | Conflitto |
|---|---|---:|---:|---:|---:|
| Main iniziale osservato | `d04936f0fcec` | 119 | 21 | 65 | 814 |
| Main finale osservato | `91f47c7f5afd` | 119 | 21 | 65 | 814 |
| Combinazione locale simulata | `e2122e40f943` | 119 | 21 | 65 | 814 |

Il «dopo» con tutte le proposte è una **simulazione locale non pubblicata**, commit `e2122e40f94332c93fdb8054604cc5c87e656ad6`, tree `34b0ae3df5884cf26868976cf2f6ac76982a4976`. Nessuna fusione remota implicita. Il conteggio resta uguale perché misura applicabilità/equivalenza di commit interi; i port qui sono adattamenti parziali. Non dimostra né assenza di lavoro funzionale né completamento di una feature.

## PR e ordine di unione proposto

| Ordine | PR fork | Livello | Contenuto / PR upstream | Dipendenze |
|---:|---|---|---|---|
| 1 | [#484](https://github.com/Edo771977/Atomic-Agent/pull/484) | sicurezza | A: regressioni, mutazioni, prove sorgente e decisione persona | #477/#478 già su main; nessun consumer |
| 2 | [#485](https://github.com/Edo771977/Atomic-Agent/pull/485) | sicurezza | G: redazioni setup-share e manifest, solo helper | main; export non collegato |
| 3 | [#488](https://github.com/Edo771977/Atomic-Agent/pull/488) | sicurezza | C: #2031, #2078, #2187, #2129, #2127; cinque commit import separati | #479 già su main |
| 4 | [#487](https://github.com/Edo771977/Atomic-Agent/pull/487) | sicurezza | D: slice reader di #1909 e protezione state-dir | #480 già su main; nessuna cattura |
| 5 | [#486](https://github.com/Edo771977/Atomic-Agent/pull/486) | doc/test | E e F: censimento e progetto #1855 | #476/#482 già su main |
| 6 | Questa PR | doc/test | Rapporto, snapshot e aggiornamento ledger delle proposte | **dipende da #486**, base del ramo #486 |

Gli SHA delle cinque proposte sono fissati nel [manifest di verifica](upstream-import-2026-12-10-verification.json). Ogni PR resta sotto circa 1500 righe; le sorgenti e gli adattamenti sono nei corpi dei singoli commit import. Nessuna modifica di schema/descrizione tool: hash di parità del prompt invariati, suite prompt eseguita.

## A — Consenso persona

### A1: esito e decisione richiesta

**A1 resta aperto. Raccomandazione unica: (c), canale fuori banda con display, input e processo isolati dai figli.** Il gate attuale non viene allargato ai pty né modificato per ammettere util-linux. [Analisi completa, opzioni e matrice delle minacce](persona-consent.md).

Osservazioni dirette sulle sorgenti versionate: util-linux v2.40, commit `c1c1ab8b8e67e04ee293d4cf5679430a5b174bb8`, blob login `c8544f6a17cd3e58e73683ade859006e8e596c43`: TIOCNOTTY, fork, setsid del figlio e riacquisizione terminale. Shadow 4.15.3, commit `d63956d64020cfdf4dd18d87140f699518ca661e`, blob `9fed7b38511a54bc09a497f3ad4d1b189dc8765b`: percorsi differenti secondo USE_PAM e genitore; non prova che una distribuzione Ubuntu ammetta il gate. I riferimenti immutabili e le righe sono nel documento.

**Nessuna catena reale pid/sid/tty osservata**: Docker non aveva un daemon disponibile e WSL esponeva soltanto docker-desktop. Le catene tabulate e i test sono simulazioni inerti con identificativi fittizi, non misurazioni del login nativo. Il caso hook → pty → doppio distacco è discusso soltanto come modello difensivo; nessun exploit o riproduzione operativa.

(a) migliorerebbe compatibilità, ma la catena positiva non dimostra l'origine persona né isola lo schermo. (b) una prova negativa perde l'antenato dopo riadozione; PR_SET_CHILD_SUBREAPER sul processo atag non ha API pubblica Node, e un helper figlio non può marcare il padre. Il runner opzionale Python/ctypes esistente non attesta da solo questa proprietà. (c) richiede progettazione e approvazione del proprietario, quindi nessuna implementazione anticipata.

**Domanda al proprietario:** approvi la progettazione di un canale fuori banda isolato per il consenso persona, oppure preferisci mantenere il consenso indisponibile finché non esiste una soluzione approvata?

### A2, A3 e A4

Il test UTF-8 ora usa 2049 caratteri é / 4098 byte: il limite caratteri non può mascherare quello byte. Il nuovo test host varia sei identità terminale in tre fasi; sostituire il ricontrollo con true causa 18 fallimenti. Eliminare Buffer.byteLength causa un fallimento mirato. Corretto il commento con 4–7; rimossi il test «native» ridondante, il loader morto e le affermazioni non vere su ACL/Job/stdin.

Il modello copre anche sovrascrittura dell'anteprima via /dev/tty e ptrace stesso uid con yama.ptrace_scope=0. I consumer devono attestare isolamento prima di attivarsi. Gli hook già usano detached e pipe; gli MCP stdio del trasporto SDK oggi non hanno detached. Non è stato riscritto quel trasporto senza un contratto verificabile. setsid da solo non impedisce apertura esplicita di /dev/ttyN né ptrace: la sola precondizione nominale non autorizza un consumer.

## B — Regola manuale persistente

**Saltata come richiesto, perché A1 richiede decisione.** #1624 non collegata. Digest/versione, ricevuta monouso, separazione dall'approvazione ordinaria, rifiuto senza presenter e assenza dai log restano requisiti della wave successiva; non vengono dichiarati testati da un consumer inesistente.

## C — Mentions, sotto-wave 2

#488 porta file/range/cartelle, Git e URL attraverso i confini esistenti del fork. Read scope lessicale e canonico, radici dinamiche, alias/junction, inventari dei file e cartelle protetti; descriptor ricontrollato, file non regolari/hardlink rifiutati. Masking del contenuto completo prima di range e tagli; limiti byte/numero e frame con nonce, taint obbligatorio. Nessuna radice ricavata dal contenuto espanso o da frame storici.

Git usa il registry decorato e le regole del fork; @log espone metadati limitati. URL usa os.web.fetch con offline, DNS/IP/egress per ogni redirect e nessun inoltro di credenziali/header custom. Una fixture di trasporto inerte verifica pubblico→privato senza connessione privata. Corretta anche la mancata propagazione del flag di capture troncata in os.git.log.

Runtime espande dentro il turno posseduto dopo il reset del taint; worker esclusi. La TUI non rilegge file con un fallback alternativo; palette e runtime condividono inventari e scope. Restano fuori dalla slice @problems/LSP e route HTTP di espansione separate. Test negativi per fuori scope, input protetti, junction, redirect privato e offline; dettagli e prove rosse nella PR.

## D — Logbook, sotto-wave 2 parziale

#487 introduce soltanto un reader privato nello state-dir canonico protetto e limitato: memory-disabled/read scope prima dell'I/O e ricontrollati, owner-only, rifiuto symlink/junction/hardlink, limiti file/record/byte, masking e frame non fidato. La cartella logbook entra negli inventari protetti condivisi. Nessuna attivazione da enabled di configurazione.

Nessun writer/cattura/prune, scheduler, query cloud o CLI nuova. #1936/#2139 richiedono prima una capability di read scope privata del frontend; query cloud richiede consenso persona ed egress. L'opt-in cattura resta bloccato da A1/B. I test iniettano l'esito del controllo permessi: non sono un'attestazione nativa di ACL Windows o POSIX. Il percorso di produzione riusa il controllo owner-only esistente.

## E — Censimento filtrato per identità

Il [censimento completo](upstream-import-2026-12-10-census.md) e il [ledger aggiornato](upstream-import-2026-12-10-ledger.json) classificano tutte le 343 voci non interamente escluse: **184 già nel fork, 149 dentro tema bloccate, 7 importabili, 3 proposte fuori tema**. Le 12 esclusioni integrali #475 sono contate a parte; cinque PR miste conservano scope esclusi separati. Le categorie sono uno snapshot per identità, non stato di merge delle proposte di questa notte. «Già nel fork» eredita il censimento storico, senza nuovo audit di equivalenza.

| Area | Importabile | Bloccata | Fuori tema proposta | Già nel fork |
|---|---:|---:|---:|---:|
| Contenitori e integrazione | 0 | 3 | 0 | 0 |
| Diagnostica e telemetria | 0 | 1 | 1 | 6 |
| File, web e artefatti | 4 | 8 | 0 | 10 |
| Fusion e worker | 1 | 15 | 0 | 23 |
| Hook e automazione progetto | 0 | 5 | 0 | 0 |
| Logbook | 0 | 8 | 0 | 0 |
| MCP, protocolli e canali | 0 | 17 | 1 | 11 |
| Memoria | 0 | 8 | 0 | 9 |
| Mentions | 0 | 5 | 0 | 0 |
| Modelli e provider | 0 | 32 | 0 | 42 |
| Runtime, TUI e CLI | 1 | 17 | 0 | 42 |
| Sicurezza e configurazione | 1 | 26 | 0 | 18 |
| Supporto, test e distribuzione | 0 | 4 | 1 | 23 |

Proposte fuori tema, **non confermate**: #1600 telemetria di aggiornamento installazioni, senza lavoro sui progetti; #1672 canale WhatsApp inbound generalista; #1926 policy di rilascio upstream non trasferibile automaticamente al fork. Le conferma il proprietario, nessuna esclusione nuova applicata.

Il delta sorgente dal precedente limite upstream contiene 14 commit non merge, attribuiti alle feature #2302, #2304, #2305, #2306; #2307 è contenitore. Telemetria proposta fuori tema, in attesa di decisione, senza estendere automaticamente #2259. SHA, titoli e attribuzioni nel ledger.

Stima residua dopo filtro: **361–554 commit sorgente** (361 mappati, fino a 193 candidati non assegnati). Non è una promessa di cherry-pick puliti; include possibili residui di port adattati. Il piano di suddivisione sotto 1500 righe è nel censimento per #1680+#1691, #1756, #1827 senza MCP, #1905, #2001, #2047. Questi import opzionali non sono stati eseguiti; #1855 resta solo progetto F.

## F — Hook di sessione: solo progetto

[session-hooks.md](session-hooks.md) copre fiducia vincolata a hash di script e comando tramite consenso persona, env/B1/egress, output limitato e non fidato, Stop senza nuova autorizzazione, separazione per evento, relazione con ToolHook, lancio setsid senza terminale e limiti ptrace. Ordine: #1855 → #1901 → #2024 e #2107 → #2113. Nessun codice di hook di sessione aggiunto.

## G — setup-share

#485 chiude i casi snake/kebab/camel dei nomi segreti nelle mappe libere, argv combinati e flag sensibili, alias URL/provider/preset normalizzati. Conserva path noti MCP /mcp e /sse, llama /v1, enabledTools/disabledTools e prose mailto. Comando inline e cwd sono omessi conservativamente; header/env sospetti e nomi/metadata del manifest validati, audit indicizzato per server senza nome e pricing.

32 nuovi casi falliscono sul main iniziale e passano con il fix; quattro famiglie di mutazioni rilevate. buildShareableConfig resta helper non collegato a un export: le istruzioni libere richiedono comunque revisione della persona.

## Verifiche

### Lint

`npm run lint` eseguito per ogni PR e sulla combinazione locale: esito nel manifest di verifica. Nessun test disattivato o quarantena aggiunta.

### Import

`npm run imports:check` eseguito per ogni PR e combinazione; nessun ciclo o eccezione nuova.

### Tipi dei test

`npm run typecheck:tests`: debito preesistente 659 diagnostiche, nessun errore nuovo. Non equivale a zero diagnostiche; nessuna allowance aggiunta.

### Documentazione e codifica

`npm run docs:check` eseguito. Scan dei file nuovi e delle righe toccate per i marcatori di mojibake (U+00C3, sequenze U+00E2/U+20AC): corretti i casi persona; il triage storico conserva mojibake fuori dalle righe modificate, senza riscrittura indiscriminata. Nuovi test classificati nel gate Windows in ordine alfabetico; differenze visibili documentate in fork-differences.

### Vitest e prove prima del fix

Tutte le PR includono `src/prompt` e `scripts/run-windows-core-tests.test.ts` nelle verifiche. Conteggi specifici nei corpi PR; la combinazione è verificata separatamente nel manifest: **67 file passati, 683 test passati e uno skip Linux preesistente**. Run aggiuntivi: TUI/ordine agente 120 passati e uno skip preesistente; grounding/conversazione/FIFO 66 passati e otto skip Windows preesistenti. Sul ramo del rapporto: 47 file, 464 test passati. Nessun test di tempo assoluto nuovo. Lo skip Linux nativo già esistente non è stato rimosso né contato come prova nativa.

Distinzione delle prove rosse: file nuovo assente su main produce errore di caricamento, non prova comportamentale. Dove possibile sono state ottenute regressioni comportamentali su main: setup-share 32 casi; inventario logbook un caso; ordine/provenienza mention, directory protetta, capture/worker, URL user-info numerica e flag Git in fixture mirate. I file assenti sono indicati separatamente nelle PR. Il gate Windows verifica classificazione, non sostituisce l'intera esecuzione del gate su tutte le piattaforme.

### Mutazioni difensive

| Area | Mutazione rimossa/sostituita | Esito |
|---|---|---|
| Persona | ricontrollo terminale sempre true | 18 test falliscono |
| Persona | limite Buffer.byteLength assente | 1 test fallisce |
| setup-share | nomi segreti, argv, endpoint, manifest | rispettivamente 12, 6, 3, 5 fallimenti |
| Mentions | scope, inventario, masking, capture, radici da input | rispettivamente 3, 6, 2, 2, 1 fallimenti |
| Logbook | memory-disabled, scope, permessi, canonico, byte file, numero record, byte record | rispettivamente 2, 2, 1, 1, 1, 1, 1 fallimenti |

Ogni mutazione è stata ripristinata e la suite mirata resa verde. Si tratta di fixture e mutazioni locali inerti; nessuna riproduzione operativa di aggiramento, nessun exploit. Non eseguiti full suite repository, eval con provider, login Linux reale o attestazione nativa ACL.

### Compatibilità delle PR

`git merge-tree --write-tree`: 15 confronti puliti (cinque contro main e dieci fra proposte) e cinque integrazioni cumulative pulite, senza merge remoto. Il manifest fissa SHA e tree; il rapporto aggiunge la propria verifica contro gli stessi riferimenti prima della pubblicazione.
