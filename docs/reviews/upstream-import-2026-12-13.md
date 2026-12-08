# Import upstream — notte 9

Status: current
Owner: docs/reviews/

Nome richiesto: **13 dicembre 2026**. Esecuzione effettiva: **8 dicembre 2026**, Europe/Rome. **Dipende da #507**: base `codex/night8-report`, senza modificarla. La terza correzione è stata verificata sul remoto e attesa fino alla conclusione prima di iniziare. Tutte le voci A–G assegnate hanno ora una proposta pubblicata; nessuna PR è stata unita da questa attività. Le funzioni inerti restano inerti fino alla revisione.

Fonti: [ledger aggiornato](upstream-import-2026-12-13-ledger.json), [evidenza verificabile](upstream-import-2026-12-13-evidence.json), [filtro del fork](../user/fork-scope.md), [differenze](../user/fork-differences.md), [censimento e suddivisione](upstream-import-2026-12-10-census.md), [rapporto notte 7, #503](https://github.com/Edo771977/Atomic-Agent/pull/503), [notte 8](upstream-import-2026-12-12.md). L'evidenza conserva SHA, contatori, firme dei fallimenti, skip per test, mutazioni e confronti; non contiene log integrali, env o segreti delle fixture.

## Proposte e ordine di unione

Le dimensioni sono aggiunte più rimozioni rispetto alla base indicata, agli head fissati nell'evidenza. Ogni sotto-wave upstream ha il proprio commit `import:`; #511 corregge prerequisiti del fork, #518 modifica solo test. Tutti i nuovi commit usano l'indirizzo noreply.

| PR | Livello | Contenuto | Dipendenza/base | Righe |
|---|---|---|---|---:|
| [#511](https://github.com/Edo771977/Atomic-Agent/pull/511) | sicurezza | A: scope, hover, identità native, morte owner LSP | main | 264 |
| [#512](https://github.com/Edo771977/Atomic-Agent/pull/512) | sicurezza | B: #1905 sw3, diagnostica/output/cancel | dipende da #511 | 181 |
| [#513](https://github.com/Edo771977/Atomic-Agent/pull/513) | sicurezza | C: #1756 sw3, rifiuti e grant turn | dipende da #505 | 323 |
| [#519](https://github.com/Edo771977/Atomic-Agent/pull/519) | sicurezza | D: #1827 sw4, runner/verify/cleanup | main; #506 soddisfatta | 285 |
| [#515](https://github.com/Edo771977/Atomic-Agent/pull/515) | sicurezza | E: #2047 sw1, formato/store canonico puro | main | 114 |
| [#516](https://github.com/Edo771977/Atomic-Agent/pull/516) | sicurezza | E: #2047 sw2, list/read sotto scope | dipende da #515 | 335 |
| [#517](https://github.com/Edo771977/Atomic-Agent/pull/517) | sicurezza | F: #1680/#1691 sw1, contratti insieme | main | 200 |
| [#518](https://github.com/Edo771977/Atomic-Agent/pull/518) | normale | G: RSS deterministico e fixture loader isolate | main | 101 |

Ordine: #511 → #512; #505 → #513; #515 → #516. #517, #518 e #519 sono indipendenti. Questo rapporto segue #507. Restano aperte le precedenti #503 [doc/test], #505 [sicurezza] e #507 [doc/test]; #437 resta estranea al lavoro. #493, #496, #499, #502 e #506 risultano unite dal proprietario. La cancellazione del branch #506 ha chiuso automaticamente #514: GitHub rifiuta il retarget della PR chiusa (422), quindi #519 ripropone lo stesso head contro main, senza nuovi import o modifiche al prerequisito. #504 è chiusa senza merge e la sua sw4 resta nel contenuto di #507. Nessuna riapertura o duplicazione di #504. Lo stato è uno snapshot, non un'autorizzazione a unire.

Main è avanzato da `ff5c7118a2` a `01e447c0a0`. Le nuove PR sono state allineate solo nei propri branch; #513 incorpora l'head #505 `954ab64968`, #519 incorpora #506 `26c3c554fb`. **56/56 merge-tree puliti** contro main, dipendenze, #507 e tra le otto proposte, compresa la composizione sequenziale. Le composizioni `330f425bbf` e `0bf728ba34` avevano lo stesso tree `5d76118417`. L'ultimo fix signal opzionale della #505 aggiunge una sola riga modificata: il tree finale `da4e8690e1cc40945722467c5e99bfe2641b4e42` è stato rieseguito su entrambi gli host; il successivo merge #506 su main non ne cambia i file. Il commit di audit finale è nell'evidenza. Il rapporto è verificato separatamente contro main, #507 e tutte le proposte prima della pubblicazione.

## Stato delle sotto-wave e prossime azioni

| Voce | Già su main | Proposte da revisionare | Rimasto/prossimo |
|---|---|---|---|
| #1905 LSP | sw1–2, inerti | A #511, sw3 #512 | sw4 registrazione spenta; prima revisione dei prerequisiti |
| #1756 approvazioni | sw1 | sw2 #505, sw3 #513 | nessun nuovo grant persistente; revisionare in quest'ordine |
| #1827 cache/sandbox | sw1–3 | sw4 #519 | prova macOS nativa e recupero lease trattenute ancora mancanti |
| #2001 headless | sw1–3 | sw4 nel contenuto #507 | nessun nuovo port; revisionare #507, non riaprire #504 |
| #2047 app locali | nessuna wave di questa notte | sw1 #515, sw2 #516 | write/version restore, renderer, rete/catalogo e HTML/JS non eseguiti |
| #1680/#1691 | nessuna wave di questa notte | sw1 insieme #517 | backend reale, permessi piattaforma e replay esclusi |
| Stabilità G | comportamento runtime invariato | #518, solo due file test | verificare le due regressioni e i fallimenti di base separati |

A confronta dev/ino bigint anche con input protetti; lega il descriptor alle due ammissioni; rifiuta host file URI remoti prima del resolver nativo. Hover interamente scartato se la definizione manca, è protetta o fuori scope, con ricontrollo dopo la risposta; anche nomi, percorsi semplici e schemi single-slash sono filtrati. La pipe di vita dell'owner uccide il gruppo runner/server alla sua morte, senza accumulare listener exit. Il test Linux reale termina l'owner con SIGKILL e prova la morte del server. Il lifecycle LSP effettivo resta Linux: non è stato costruito un backend Windows/macOS.

B limita il JSON finale a 64 KiB, campi e quantità; diagnostica con soli campi ammessi e mascheramento completo prima del budget, incluso il testo con spazi. L'abort si risolve anche se il trasporto ignora il signal; RPC invia cancel sul request ID e rimuove timer/listener. Nessuna registrazione dei tool.

C conserva rifiuti, anche Deny testuali, fino all'applicazione di un nuovo input umano; continuazioni runtime non li cancellano. Identità argv, target canonici, alias e cambi di route non riaprono il retry. Le notifiche esistenti non riportano preview, reason o percorsi privati. Turn è collegato solo a TUI, route-approval e sidecar; append/create/patch passano targetPaths. Mirror SDK e protocol-compat eseguiti; nessun consumer persona nuovo.

D condivide cwd e policy tra shell, verify e Git. Linux usa il /tmp privato del namespace; Seatbelt trasmette una lease host fuori dall'env e il runner la elimina solo dopo quiescenza verificata. Link, sostituzioni e cache esplicite restano intatti. **Se il runner viene terminato forzatamente o il census fallisce, la lease host resta conservata**: nessuno scavenger. Il protocollo Darwin simulato non attesta Seatbelt reale.

E usa un formato v1 chiuso e percorsi canonici puri, poi un reader con memory-enabled live, abort e incognito prima del lookup, read scope/checker/inventario protetto, hard link, snapshot/descriptor coerenti, UTF-8 e budget prima dell'apertura. I dati restituiti restano untrusted; nessun write, renderer, catalogo o esecuzione HTML/JS. F introduce solo contratti bounded e immutabili: dati screen sensibili omessi, ownership/generazione; scenario v1 senza default segreti, URL pericolose o upload. Tutte le capability operative restano false.

## Test prima del codice e mutazioni

| Voce | Fallimento sulla base | Mutazioni valide uccise/introdotte |
|---|---|---:|
| A | 7 regressioni comportamentali; server reale sopravvive al SIGKILL dell'owner | 8/8 |
| B | 6 fail, 57 pass prima della correzione | 7/7 |
| C | 12 fail iniziali; ulteriori RED per alias/route e origine runtime/Deny testuale | 16/16 |
| D | runner reale lascia la cache; API lease assente | 11/11 |
| E sw1 | modulo/contratto assente | 8/8 |
| E sw2 | reader assente; ulteriori fixture native corrette prima del gate finale | 12/12 |
| F | contratti assenti | 12/12 |
| G | RSS reale fallisce su Linux; fixture .npmrc normale rende il vecchio test loader non valido | 2/2 controlli |

Totale sicurezza **74/74**, più **2/2** controlli della PR normale; tutti i sorgenti ripristinati. Ogni nuovo rifiuto ha un controllo d'uso normale accettato. Le descrizioni delle singole PR associano vincoli e test; l'evidenza registra nomi delle mutazioni e regressioni rilevate. Nessuna mutazione non eseguita è contata come uccisa.

G usa il percorso reale `src/cli/run-memory-trace.test.ts`. La cattura nativa mostra peak RSS 409907200 e ultimo campione successivo all'exit 94273536, contro iniziale 83537920: il vecchio test leggeva campioni dopo il teardown pur marcati spin. La differenza di 7667712 non supera la soglia assoluta di 50 MiB. La nuova fixture fornisce al solo worker una sequenza RSS nota, non monotona, mantiene il main occupato fino a cinque campioni osservati e verifica heartbeat/fase e sequenza prima dell'exit. Nessuna allocazione massiva, soglia temporale/RSS fragile, retry o skip.

Il test loader dipendeva dal vero cwd/home e dalle .npmrc: con cache esplicita, npm_config_cache può legittimamente mancare e dirname(undefined) fa fallire l'asserzione. Ora due progetti isolati, normale e con cache esplicita, verificano rimozione dei loader/socket e conservazione della configurazione normale. Non è stato osservato un leak env/mock nella suite Windows: non viene inventato come causa. I due file produttivi non cambiano.

## Gate e fallimenti di base

Tutti i branch hanno superato prima della pubblicazione lint, imports:check, typecheck:tests e docs:check. Il debito di tipo resta **659 diagnostiche esplicite**, nessun nuovo errore. src/prompt è eseguito in ogni gate; nessuna descrizione/schema tool è cambiata, quindi nessun hash aggiornato incidentalmente. Il mirror SDK è verificato in C e nella composizione. L'inventario delle origini è realmente presente ed eseguito **7/7 su entrambi gli host nella composizione finale**; sulle basi iniziali E1/E2/F mancava e il filtro ignorato non viene contato come prova.

| Gate | Windows nativo: pass/fail/skip | Linux uid 1000: pass/fail/skip |
|---|---|---|
| A aggiornato | 587/0/8 | 575/0/3 |
| B aggiornato | 595/0/8 | 583/0/3 |
| C completo | 1353/0/6 | 1355/0/4 |
| D ampio | 2707/9/192 | 2844/2/62 |
| E sw1 | 479/0/0 | 479/0/0 |
| E sw2 | 502/0/0 | 501/0/1 |
| F | 642/0/0 | 642/0/0 |
| G CLI/approval e seam | 2719/18/44 | 2766/1/14, ripetuto con lock corrente |
| Composizione mirata | 1466/9/30 | **1494/0/14**, lock corrente e test xlsx incluso |

Windows è reale, con TEMP/TMP native in forma 8.3, spazi, progetti annidati, hard link, junction/symlink disponibili e unità diversa da C nelle fixture interessate. Il privilegio di creazione file-symlink manca sull'host: il reader usa una junction di directory reale su Windows e un symlink nativo su Linux, senza skip aggiunto. I gate concatenati sono stati eseguiti su Linux non root perché test.yml si attiva solo con base main. Una prima copia Linux aveva il puntatore .git Windows, risolto usando un archivio su filesystem Linux. Il primo cache node_modules Linux composto aveva il vecchio lock C: ripetuto npm ci con il lock corrente e rieseguita la composizione, 1494 pass.

I 9 fail Windows D/composizione sono gli stessi casi sintetici POSIX di os-sandbox riprodotti su main; main ne mostra anche un decimo. G esteso mostra gli stessi **18 nomi di fallimento** su base e candidato, nessun nome nuovo; i tre casi mirati sono verdi. I 2 fail Linux D sono le prove seccomp/bwrap con namespace negati, riprodotte su main (21 pass/2 fail). Il failure headless piped/read-scope è riprodotto sulla base anche dopo npm ci corrente (45 pass/1 fail). Nomi e comandi di riproduzione sono nell'evidenza. Nessuno di questi gate è dichiarato integralmente verde.

**Isolamento Linux locale con ATOMIC_AGENT_REQUIRE_BWRAP=1: non eseguita**, namespace vietati dal kernel Docker, test avviato ma fallisce al lancio. La prova reale è poi riuscita in [CI Bubblewrap, run 48142566573](https://github.com/Edo771977/Atomic-Agent/actions/runs/48142566573), head `5ad9e5f997`: x64 utente normale 106 pass/5 skip, x64 root e arm64 root ciascuno 105 pass/6 skip. I log confermano REQUIRE_BWRAP=1 e il nuovo file sandbox-cache-lifecycle.test.ts, 5 pass/1 skip Windows. Il workflow include ora il nuovo file; nessuna attestazione locale inventata.

Skip dichiarati: casi Windows su Linux e Linux/macOS su Windows, backend nativi non disponibili e prove isolate facoltative dei gate ampi; l'inventario completo per file/test è in skippedByFile nell'evidenza, compresi i nuovi casi nativi condizionati alla piattaforma. **macOS Seatbelt nativo non eseguito**, nessun host disponibile. Le simulazioni non lo sostituiscono. Nessun test esistente disattivato, messo in quarantena o aggirato con retry.

Gate di questo rapporto: lint, imports:check e typecheck:tests verdi (659 debiti invariati); docs:check finale su entrambi gli host. Windows nativo 464 pass più 8 del manifest, Linux non root **472/472**, zero skip: prompt, censimento/status, inventario origini e manifest Windows. Il primo Linux falliva perché Git 2.39 non supporta merge-tree --merge-base; compilato Git ufficiale 2.47.2 completo con helper coerenti e normali percorsi Debian. Gli errori intermedi di setup sono registrati, nessun test cambiato per evitarli.

## Upstream prima e dopo e ledger

| Snapshot upstream:status | Fork | Upstream | Totale | identical/presente/pulito/conflitto |
|---|---|---|---:|---|
| Prima | ff5c7118a2 | a2fcdb9134 | 1033 | 119/21/67/826 |
| Dopo, main corrente | 01e447c0a0 | 898d119caf | 1034 | 119/21/67/827 |
| Dopo, stesso upstream iniziale | composizione 0bf728ba34 | a2fcdb9134 | 1033 | 119/21/67/826 |

Questi contatori misurano equivalenza meccanica di commit interi; le slice adattate non equivalgono a un import integrale. I conflitti non sono una nuova coda autorizzata. Upstream è avanzato di un commit durante la notte, release `898d119caf`, versione sorgente non da sovrascrivere a quella del fork. Rispetto all'ultimo sorgente della notte 8 `20efc58611` ci sono 15 nuovi commit: uno guest escluso #475, due documentali importabili ma non importati, undici in tema bloccati per adattamento/gate, una release fuori scope. Ogni SHA, motivazione e categoria è nel ledger e nell'evidenza. Nessun nuovo sorgente è stato importato senza classificazione.

Il ledger conserva tutte le 355 voci storiche: cambiano esattamente le sette #1680/#1691/#1756/#1827/#1905/#2001/#2047, 348 invariate. Restano 15 esclusioni integrali e 340 censite: 184 già nel fork, 149 bloccate, 7 importabili; non si promuove una PR intera per una sotto-wave proposta. I 14 sorgenti analytics precedenti restano esclusi; aggiunti i 15 nuovi classificati, 29 in totale.

Sono preservate tutte le esclusioni #475, comprese IMAP, telephony, guest, subagent.run, server llama esterni, sandbox MCP, indice file, browser take-over e gli ID esclusi indicati nell'incarico. Consenso persona congelato: #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072 spenti; broker non costruito; #1855 rinviata. Nessun intervento su project-path-rules o preferiti cloud #437. Le sotto-wave fuori dall'assegnazione restano future, non completate per implicazione.
