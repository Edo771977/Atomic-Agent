# Import upstream: notte 13, rapporto richiesto 2026-12-17

Status: review snapshot
Owner: fork maintainers

Attività eseguita il **10 dicembre 2026**, Europe/Rome. Il nome 2026-12-17 segue la sequenza richiesta. Nessuna PR è stata unita da questa chat. Risultati e campioni grezzi nell'[evidenza](upstream-import-2026-12-17-evidence.json); identità nel [ledger](upstream-import-2026-12-17-ledger.json).

## Avvio e prerequisiti

Base aggiornata `e50d8f2398`, worktree separati. Letti AGENTS, fork-scope/fork-differences, census delle otto voci, rapporto/ledger notte 12 sul ramo #547 e guide delle aree toccate. #537 e #539 risultano già unite da altri; `be45db5865` è antenato di main. #543 era e resta `76ca81f7a6`; #544 all'avvio era `dad112daf4`, poi è stata aggiornata da altri a `2bf497d3ad`. Nessun loro commit duplicato, nessuna modifica o push a #543/#544/#547/#539. Nessuna modifica a project-path-rules o preferiti cloud #437.

## Stato delle voci e prossime sotto-wave

| Voce | Su main all'avvio | Proposto questa notte | Rimasto / prossimo |
|---|---|---|---|
| #2001, #1756 | Complete | Nessun nuovo port | #1867 sempre rinviata |
| #1827 senza MCP | Completa | #551: wrapper test/census README | Prova nativa macOS non eseguita |
| #1905 LSP | sw1–sw4 e #546 | #549: limite letture/provenienza documentato | Restrizione esatta server e filtro dei tipi ancora incompleti |
| #2047 app | sw1–sw3, sola policy inerte #531 | Nessun renderer pubblicato; #544 resta review esterna | A fermata per connessioni TCP; B/sw5 saltata |
| #1680 screen | Contratti/store e adapter Linux inerte #545 | #548: limiti helper e multiriga | Input/replay screen, backend altri OS e UI |
| #1691 scenari | Contratto/store e recupero #540 | #550: versione futura distinta; #543 resta review esterna | Recorder/replay screen/UI; seguito browser C pre-invio |

## A. Renderer: requisito zero connessioni fallito

Il candidato host-only usava un browser dedicato e contesto effimero, service worker bloccati, nessun permesso/download, ambiente privo delle credenziali ereditate, exposeBinding limitato al main frame e allo schema ready da 4 KiB. La sola risposta iniziale `https://app-<id>.atomic-app.invalid/` era servita con context.route/route.fulfill e la CSP #531 come header. Tutte le altre richieste venivano abortite, WebSocket compresi. Nessun server serviva l'app.

Prova **eseguita**, Chrome Windows 158.0.8127.108: [sonda riproducibile](upstream-import-2026-12-17-renderer-probe.mjs), 19 tentativi × 20 ripetizioni = **380**. Il server spia innocuo su 127.0.0.1 ha ricevuto **56 connessioni TCP**, pur senza ricevere alcuna richiesta HTTP:

| Tentativo | Ripetizioni con connessione | Connessioni / richieste HTTP |
|---|---:|---:|
| top.location | 19/20 | 19 / 0 |
| iframe | 19/20 | 19 / 0 |
| meta refresh | 18/20 | 18 / 0 |
| Altri 16 tentativi | 0/320 | 0 / 0 |

Gli altri tentativi sono fetch HTTPS/loopback/stessa origine, XMLHttpRequest, WebSocket, EventSource, Worker, registrazione service worker, window.open, target blank, form, immagine HTTP, prefetch, eval, Function e Beacon. I dati provano il superamento del limite TCP; una possibile connessione speculativa non viene presentata come causa interna dimostrata. Lo stesso candidato aveva 33 test verdi/3 rossi su Windows (compresa la policy) e 22/3 su Chromium Linux: iframe rileva una connessione; top.location/meta cambiano il documento nonostante l'abort. Linux usa l'override diagnostico senza sandbox OS e non certifica l'isolamento del renderer.

Come richiesto, **A si ferma qui**. Nessun fallback con server locale, nessun renderer eseguibile o cambio alla policy #531 viene pubblicato; il candidato resta un esperimento locale. **B/sw5 è saltata perché A non è completa e verde.** Nessun catalogo/UI o nuova configurazione.

Rendering HTML/CSS/JS ordinario, ready valido, messaggi extra/oversize/appId diverso/frame secondario, separazione cookie/Node e annullamento erano stati provati una volta nel candidato su browser reale. Non sono stati completati i 20 cicli di questi casi, né un censimento nativo degli orfani: **non eseguiti come gate di rilascio**. Non si trasformano le asserzioni di disconnessione Playwright in una prova dell'intero albero processi. Mutazioni renderer: non eseguite, nessuna PR sicurezza del renderer aperta.

## C. Seguiti di sicurezza

**LSP, #549: alternativa documentale, limite non risolto.** Il wrapper Linux generale espone alberi di sistema/toolchain e non costruisce un'allowlist esatta della toolchain TypeScript. Root e URI ammessi non attestano la provenienza di un literal inferito da un import esterno. Il README LSP e fork-differences ora indicano di tenere LSP spento quando questo confine di riservatezza è necessario, anche per la diagnostica dopo una modifica.

La sonda TypeScript della #549 crea soltanto un progetto scelto e un fratello temporanei propri con `export const K = "sentinel"`. Compilatore e filesystem **eseguiti**, **20/20**: hover e diagnostiche derivano il literal esterno. Server LSP, dispatcher e isolamento nativo **non eseguiti dalla sonda**; non è una dimostrazione end-to-end del server. Nel container bwrap è assente e `unshare -Ur true` restituisce Operation not permitted. Una restrizione nativa funzionante e un filtro affidabile dei tipi non sono certificati. Suite esistente LSP Windows 196/0/1; Linux LSP+prompt 644/0/4. Mutazioni: **0 introdotte/0 uccise**, perché la PR cambia solo documentazione e sonda, nessun vincolo eseguibile.

**Navigazioni browser C: non completate.** Sono stati letti i punti dispatch, redirect e landed-page; non è stata realizzata e validata una policy persistente al route per tutte le navigazioni file e per blockedDomains prima dell'invio, condivisa da tool diretto e replay. Nessun fix parziale viene dichiarato sufficiente; nessuna dimostrazione di aggiramento, accesso a file di sistema o servizio terzo è stata costruita. Prossima sotto-wave sicurezza: trasporto controllato e fixture temporanee inerti con mancato invio, poi installazione per ogni contesto/pagina e uso normale accettato. Questo lavoro resta aperto alla chiusura della presente finestra.

## D. Sotto-wave pubblicate e prove

| PR | Cambiamento | RED prima del codice | GREEN / tipo di prova |
|---|---|---|---|
| #548 normale | Helper screen omette valori interi sopra 1024 caratteri/byte UTF-8, riserva l'envelope 64 KiB, normalizza CRLF/newline/tab; errore snapshot too large distinto da GI assente | 3 helper + 1 errore trasporto su main | Windows area screen 138/0/0; Linux screen+prompt 589/0/0. Python/processi **eseguiti**, GI/AT-SPI e approvazioni **simulati**; desktop nativo **non eseguito**. 19 casi helper/adapter ×20 Windows = 380/0/0 |
| #550 normale | Versione archivio futura unsupported, senza rimedio da corruzione e senza modificare byte | 1 regressione su main | Windows 26 casi ×20 = 520/0/0, con junction, spazi/Unicode, 8.3 e unità non C **eseguiti**. Approvazioni **simulate**. Linux scenari+prompt 476/0/1 |
| #551 doc/test | Figlio Bubblewrap deve riportare esattamente un test passato; README census 5 s/16 MiB/sweep async contenuto | Suite rossa per helper assente | 9 contratti output **simulati**, compreso nome cambiato/zero casi/11 passati/errore/ANSI/totale incoerente. Wrapper+census Windows 38/0/1; wrapper+prompt Linux 460/0/0. Bubblewrap nativo locale **non eseguito** |
| #552 doc/test | Warmup bilanciato fisso scartato prima delle mediane già esistenti, solo 64 KiB | Regressione sul warmup assente | Funzionale Windows 73/0 con 63 benchmark dietro gate preesistente. Linux matrice 64 KiB: 21 benchmark + 1 funzionale verdi. Caso problematico 64 KiB/skipped/data arrays: 20/20 **eseguiti**; controllo esattamente un caso e rapporto presente |

Screen conserva interi i campi prima del masking: omettere il valore lungo evita di tagliare un segreto. Le fixture coprono Unicode, JSON escape e budget aggregato, testo comune `a/b`, `//`, `1/2`, `react/jsx-runtime`, `https://` e quote aperte. La prima fixture lunga eccedeva argv Windows: corretta usando stdin e poi ripetuto il RED sulla base corretta (3 fallimenti), non contato l'errore del trasporto come regressione del prodotto.

Costo reale: rapporti min/mediana/max **0.751006 / 1.017414 / 1.041075**, soglia **1,2 invariata**. Nessun campione rimosso; il basso 0,751 resta nei dati. La regressione con durate **simulate** continua a rifiutare +30%. Un primo loop con pattern errato aveva zero casi eseguiti: scartato e dichiarato nell'evidenza, poi sostituito dalle 20 esecuzioni effettive. La matrice 256 KiB/1 MiB non è stata rieseguita localmente; resta nei tre job CI obbligatori, senza skip/quarantene nuovi.

## Controlli, conflitti, dati e default

Per ogni ramo: lint, imports:check, typecheck:tests, docs:check e `npx vitest run src/prompt` verdi; debito **659** invariato. UTF-8 e non ASCII verificati. Tutti i rami partono da main; nessuna catena nuova. Un import commit #1680 in #548 e uno #1691 in #550; gli altri sono seguiti test/documentali, non nuovi import upstream.

Nessun descriptor/schema o prefisso cambiato: hash parity invariati di proposito. Nessun evento sidecar, mirror SDK o nuovo messaggio runtime. Nessuna modifica a gate/smartApproval, dati personali, recovery distruttiva o nuovi grant. I test default-off dello screen restano verdi senza accesso target/processo; nessuna funzione viene esposta nel catalogo. Non sono stati introdotti filtri sui percorsi o nuovi rifiuti di alias nativi.

`git merge-tree --write-tree` eseguito con main, #543/#544/#547 e tra tutti i rami della notte. Per #544 la verifica è ripetuta dopo il fetch dell'head esterno `2bf497d3ad`. Conflitto documentale iniziale tra #550 e #543 risolto spostando la sola frase nella sezione store del nostro ramo. Tutte queste combinazioni sono pulite. Con #437 restano gli stessi tre conflitti riprodotti anche main contro #437: docs/user/upstream-2026-11-triage.md, src/agent/agent-loop.ts, src/tui/tui-command.ts. File e branch vietati non modificati.

## PR, dipendenze, ordine e CI GitHub reale

Snapshot osservato nell'evidenza, non promessa di CI verde. Le PR #548–#552 sono indipendenti, base main; ordine suggerito #548, #550, #551, #552, #549, poi rapporto. #543/#544 e #547 restano revisioni esterne; #539 è già unita. Nessun merge da questa chat.

| PR / head osservato | Livello / base | CI osservata |
|---|---|---|
| [#552](https://github.com/Edo771977/Atomic-Agent/pull/552) `923b1cac9e` | doc/test; `main` | 5 IN_PROGRESS, 5 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/552/checks) |
| [#551](https://github.com/Edo771977/Atomic-Agent/pull/551) `a304f03d15` | doc/test; `main` | 5 IN_PROGRESS, 8 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/551/checks) |
| [#550](https://github.com/Edo771977/Atomic-Agent/pull/550) `b803f73804` | normale; `main` | 5 IN_PROGRESS, 8 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/550/checks) |
| [#549](https://github.com/Edo771977/Atomic-Agent/pull/549) `bd673c03a8` | sicurezza; `main` | 5 IN_PROGRESS, 8 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/549/checks) |
| [#548](https://github.com/Edo771977/Atomic-Agent/pull/548) `5f6dbeee71` | normale; `main` | 5 IN_PROGRESS, 8 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/548/checks) |
| [#547](https://github.com/Edo771977/Atomic-Agent/pull/547) `8c087e483e` | doc/test; `main` | 1 SKIPPED, 9 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/547/checks) |
| [#544](https://github.com/Edo771977/Atomic-Agent/pull/544) `2bf497d3ad` | sicurezza; `main` | 1 IN_PROGRESS, 1 SKIPPED, 12 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/544/checks) |
| [#543](https://github.com/Edo771977/Atomic-Agent/pull/543) `76ca81f7a6` | sicurezza; `main` | 1 SKIPPED, 13 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/543/checks) |
| [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) `56ab053911` | esterna; `main` | 1 FAILURE, 14 SUCCESS; [check](https://github.com/Edo771977/Atomic-Agent/pull/437/checks) |

I nomi, stati e URL di ogni singolo check sono conservati nell'evidenza. I job in corso non sono conteggiati come successi. Il rapporto viene pubblicato dopo questo snapshot e la sua CI sarà riletta dopo il push; non eredita i risultati degli altri rami. Tutte le nuove basi sono main, quindi test.yml è applicabile; le esecuzioni Linux manuali sopra restano prove separate.

## E. Upstream prima e dopo e ledger

| Snapshot | Fork | Upstream | Totale | Identici | Presenti | Puliti | Conflitti |
|---|---|---|---:|---:|---:|---:|---:|
| Prima | `e50d8f2398` | `898d119caf` | 1034 | 119 | 21 | 66 | 828 |
| Dopo | `e50d8f2398` | `898d119caf` | 1034 | 119 | 21 | 66 | 828 |

upstream:status è eseguito davvero due volte con fetch upstream. **Zero nuovi commit**, nessuna nuova classificazione o sotto-wave da sorgenti nuove. Il ledger conserva tutte le **355 identità/categorie** della #547: 186 già nel fork, 149 dentro tema bloccate, 5 importabili, 15 escluse #475. I campi night13 distinguono main, proposte e lavoro rimasto; nessuna proposta diventa implicitamente un port unito.

## Non eseguito, selezionato e rinviato

- A ferma dopo la violazione TCP; B saltata per dipendenza A. Mancano i gate renderer completi da 20 cicli e la prova nativa orfani. Nessun rilascio del candidato.
- C browser non completata; LSP solo alternativa documentale, nessuna certificazione del filtro dei tipi o dei mount. Restrizione nativa Bubblewrap locale non eseguita per ambiente; macOS #1827 non eseguita.
- Acquisizione screen desktop nativa non ripetuta; GI/approvazioni sono simulati. Wrapper native Bubblewrap locale non eseguito. I test mantengono gli skip di piattaforma già esistenti: nomi e conteggi esatti nell'evidenza.
- Le selezioni focused delle misure non sono suite complete. I 63 benchmark gated nella funzionale e i 42 casi 256 KiB/1 MiB non eseguiti localmente restano dichiarati; nessun test disattivato, rimosso o messo in quarantena. Le 20 selezioni iniziali vuote non contano come passaggi.
- Esclusioni #475 conservate: imap-mail, telephony, guest, subagent.run, server llama esterni, sandbox MCP, indice file, browser take-over, #2259, #1600/#1672/#1926, #2302/#2304/#2305/#2306. Nessun reopening.
- Consenso persona congelato: #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072 spenti; broker non costruito; #1855 e #1867 rinviate.

La CI della #551 nello snapshot riporta success per Bubblewrap normal/root/arm64; i relativi job e URL sono nell'evidenza. Questo esito della CI e' distinto dall'impossibilita' di eseguire Bubblewrap nel container locale e non attesta la restrizione LSP o l'isolamento renderer.

## CI dopo la prima pubblicazione del rapporto

Lettura GitHub dopo il push della #553, sulle head indicate. Questo snapshot e' conservato in postPushCi nell'evidenza; i job in corso non sono successi. Il successivo commit documentale registra la lettura, e non eredita la CI della head iniziale del rapporto.

| PR | Head osservata | Stato reale |
|---|---|---|
| [#553](https://github.com/Edo771977/Atomic-Agent/pull/553) | `1218653197` | 8 IN_PROGRESS, 1 SUCCESS |
| [#552](https://github.com/Edo771977/Atomic-Agent/pull/552) | `923b1cac9e` | 5 IN_PROGRESS, 5 SUCCESS |
| [#551](https://github.com/Edo771977/Atomic-Agent/pull/551) | `a304f03d15` | 4 IN_PROGRESS, 9 SUCCESS |
| [#550](https://github.com/Edo771977/Atomic-Agent/pull/550) | `b803f73804` | 5 IN_PROGRESS, 8 SUCCESS |
| [#549](https://github.com/Edo771977/Atomic-Agent/pull/549) | `bd673c03a8` | 4 IN_PROGRESS, 9 SUCCESS |
| [#548](https://github.com/Edo771977/Atomic-Agent/pull/548) | `5f6dbeee71` | 3 IN_PROGRESS, 10 SUCCESS |
| [#547](https://github.com/Edo771977/Atomic-Agent/pull/547) | `8c087e483e` | 1 SKIPPED, 9 SUCCESS |
| [#544](https://github.com/Edo771977/Atomic-Agent/pull/544) | `2bf497d3ad` | 1 IN_PROGRESS, 1 SKIPPED, 12 SUCCESS |
| [#543](https://github.com/Edo771977/Atomic-Agent/pull/543) | `76ca81f7a6` | 1 SKIPPED, 13 SUCCESS |
| [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | `56ab053911` | 1 FAILURE, 14 SUCCESS |
