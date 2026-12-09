# Import upstream — notte 9

Status: current
Owner: docs/reviews/

## Revisione combinata — 9 dicembre 2026

Questo snapshot aggiorna le teste e la CI; conserva senza ripeterle le prime due correzioni pubblicate. [Evidenza combinata](upstream-import-2026-12-13-combined-review.json). Main remoto verificato: `7bdda51cc9`. **#511 e #519 sono state unite dal proprietario**. Il proprietario ha portato main in #512: nuova head `eec997586c`, base main, subtree LSP identico a `be24eca89b`. Nessuna modifica ai branch #511/#512/#519/#521 da questa attività; nessuna PR unita.

| PR | Head | Test prima → dopo | Mutazioni | CI GitHub osservata |
|---|---|---|---|---|
| [#511](https://github.com/Edo771977/Atomic-Agent/pull/511) | `f5bbd26bd2` | pregresso 5/14 → 19/0, evidenza conservata | pregresso 7/7 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48286818465) verde; Prompt regression: skipped, Bubblewrap isolation: success, Self-host image: success |
| [#512](https://github.com/Edo771977/Atomic-Agent/pull/512) | `eec997586c` | pregresso 5/14 → 19/0, codice LSP conservato | pregresso 1/1 integrazione + ereditate | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48297453943) in corso; Prompt regression: skipped, Self-host image: success, Bubblewrap isolation: success |
| [#519](https://github.com/Edo771977/Atomic-Agent/pull/519) | `e16105d86d` | pregresso permessi 1/3 → 4/0; nuovo gate ampio W 3905/10/60, L 3930/2/43 | pregresso 2/2 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48287998085) verde; Prompt regression: skipped, Self-host image: success, Bubblewrap isolation: success |
| [#526](https://github.com/Edo771977/Atomic-Agent/pull/526) | `165a3162cb` | 3/6 → 9/0; patch complessivo 26/0; W 953/0/1, L 951/0/3 | nuove 3/3 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48301416936) in corso; Prompt regression: skipped, Self-host image: success, Bubblewrap isolation: success |
| [#524](https://github.com/Edo771977/Atomic-Agent/pull/524) | `daadf60caf` | 8/6/1 → 14/0/1; W 497/0/3, L uid1000 497/0/3 | nuove 3/3 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48303085492) in corso; Prompt regression: skipped, Bubblewrap isolation: success, Self-host image: success |
| [#520](https://github.com/Edo771977/Atomic-Agent/pull/520) | nuova head in PR dopo il push | rapporto W 476/0/0; quattro statici verdi | documenti, nessuna nuova mutazione | snapshot precedente `1401bf3b64`: Test verde; CI della nuova head controllata dopo il push nella PR |

Contatori pass/fail/skip, senza sommare suite sovrapposte. Le **6/6 mutazioni nuove** sono state rilevate e ripristinate; le 10/10 pregresse rimangono nel loro snapshot. #526 usa SHA-256 delle coppie ordinate percorso assoluto/risultato pianificato, distinguendo write/delete/move e relativi endpoint. Il gate usa il digest prima dell’applicazione: LF finale, envelope CRLF o riordino di operazioni indipendenti mantengono Deny, anche con smart approval. Patch realmente diversa, indentazione, spazi finali e CRLF significativi della sorgente mantengono la loro identità. Prove **soltanto difensive**, reviewer finto, letture virtuali e sink di scrittura inerti: decisione, nessuna seconda review e zero scritture, senza dimostrazioni su filesystem reale. Il nuovo file è whole-file critical nel manifest Windows.

**#524 dipende da #519**: main e la correzione sono inclusi con nuovi git merge, senza riscrivere commit. Base PR ora main, per evitare di includere migliaia di righe di main già unite; diff effettivo 301 righe, 9 file. Prima del census seleziona prefisso, proprietario, metadati validi/bounded legati a dev/ino/realpath, età e creatore morto. Solo ESRCH prova l’assenza; EPERM/ignoto conserva la lease. Una sola lease recente, senza metadati o con creatore vivo non avvia ps/lsof. setImmediate unrefed viene schedulato immediatamente prima del ritorno del runtime completamente costruito. La pulizia non cambia permessi; commento e README allineati, inglese “not run”. Test Linux root separato **13/0/2**, con skip esplicito richiesto del test nativo non-root; il medesimo test passa come uid1000. Windows verifica symlink, short path 8.3 e unità subst diversa da C:. macOS Seatbelt nativo: **non eseguita**, nessun host disponibile.

Il gate ampio richiesto su #519 è stato eseguito nuovamente senza modificarne il branch: subscription-cli **798/798 in 28 file su entrambi gli host**, sandbox e Fusion incluse. **Resta rosso**: nove casi os-sandbox Windows su percorsi POSIX sintetici riprodotti identici su main, più un timeout a 15011 ms nel test Fusion “rejects individually valid files with incompatible final API and retains a patch”. Controlli dichiarati separati, soglia 15 s invariata: tutto candidate-integration su #519 **53/0/0**; main os-sandbox + candidate **78/9/11**, candidato verde. Il timeout non è stato riprodotto e resta un limite del risultato ampio originale. Su Linux i due fallimenti seccomp da namespace negati sono identici a main **7/2/0**. Nessun errore viene cancellato dal conteggio in seguito ai controlli. Skip esatti per file/test nell’evidenza; nessun test disattivato o messo in quarantena. Isolamento locale REQUIRE_BWRAP=1: **non eseguita**; Bubblewrap CI è evidenza separata.

Lint, imports:check, typecheck:tests e docs:check verdi sulle head lavorate e su #519; ripetuti su #524/#520 dopo il merge finale di main. **659 debiti espliciti invariati**, nessun errore nuovo. src/prompt, origini runtime e manifest verdi; nessuno schema/descrizione di tool modificato, hash parity conservati di proposito, nessun mirror SDK toccato. **18/18 merge-tree** puliti su main, dipendenze e coppie, inclusa #524/#526. Commit nuovi noreply, nessun trailer di modello, rebase/amend/force push o merge delle PR. Ledger: 355 voci e categorie preservate, sole annotazioni #1756/#1827/#1905; nessun nuovo import upstream o consumer riattivato.

Ordine di revisione: #511 e #519 già su main per azione del proprietario; #512 attende il suo gate su main; #524 ha la dipendenza #519 soddisfatta; #526 indipendente; #520 segue gli esiti pubblicati. La CI è osservata sulle head precise, non dedotta dai test locali: le righe sopra riportano lo snapshot con timestamp nell’evidenza. La head propria del rapporto e la sua CI sono riportate nella descrizione PR dopo il push, evitando un riferimento circolare nel commit.

## Terza correzione — 9 dicembre 2026

Questo snapshot prevale sui precedenti per le tre PR corrette. [Evidenza della terza correzione](upstream-import-2026-12-13-third-correction.json). Main verificato: `9afb91006b`. Basi remote: #511 e #519 su main; #512 **dipende da #511**, con la nuova head portata tramite git merge. #521 resta intatta alla correzione del proprietario `7a3ddbfde9`. Nessuna PR unita da questa attività.

| PR | Head | Test prima → dopo | Mutazioni | CI osservata |
|---|---|---|---|---|
| [#511](https://github.com/Edo771977/Atomic-Agent/pull/511) | `f5bbd26bd2` | 5 pass/14 fail → 19/19 fixture; gate Windows 605/0/1, Linux 603/0/3 | 7/7 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48286818465) in corso, Windows core in corso; Bubblewrap e Self-host verdi |
| [#512](https://github.com/Edo771977/Atomic-Agent/pull/512) | `be24eca89b` | 5 pass/14 fail → 19/19 fixture; gate Windows 619/0/1, Linux 617/0/3 | 1/1 integrazione, più 7/7 ereditate | [Bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/48287660954) e Self-host verdi; test.yml non avviato (base #511) |
| [#519](https://github.com/Edo771977/Atomic-Agent/pull/519) | `e16105d86d` | 1 pass/3 fail → 4/4 permessi; subscription-cli **798/798 in 28 file su entrambi gli host** | 2/2 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48287998085) in corso, Windows core in corso; Bubblewrap e Self-host verdi |

Le **10/10 mutazioni nuove** sono state rilevate e ripristinate. Le sei forme URI richieste, i due schemi non web, ENAMETOOLONG, chiusura Markdown, tetto per campo, tetto per risposta, candidato sovradimensionato e collegamento del budget hanno regressioni in lsp-read-text-regression.test.ts. Restano verdi gli usi normali: codice/commenti, pacchetti, frazioni, HTTP(S), percorsi mancanti e file ammessi. Ogni sotto-blocco ha almeno una mutazione rilevata; nessun tool viene registrato.

Il filtro LSP riconosce URI adiacenti a delimitatori e prefissi annidati; oscura schemi non web opachi senza lookup. ENAMETOOLONG prova fini più corte. Limiti: **64 candidati e stat per campo, 512 condivisi per risposta, candidato 4096 byte UTF-8**; oltre il tetto l'intero campo diventa [path]. Il test con 1000 token /a verifica meno di 200 ms e al massimo 64 lookup. I controlli host di scope/input restano obbligatori. #512 conserva masker host, budget JSON e annullamento della sw3.

Il cleanup non modifica più permessi: rimozione EACCES/EPERM restituisce false e conserva la lease. I test iniettano gli errori su fixture inerti e verificano assenza di chmod/fchmod, conservazione della lease e dati/permessi esterni invariati; nessuna riproduzione operativa della gara. Il caso normale rimuove ancora la lease. Attestazione e routing runner/Git restano intatti. Il README documenta la conservazione e mantiene il limite macOS.

Gate ampio #519 richiesto (subscription-cli, sandbox, Fusion, più prompt/manifest): **Windows 3906/9/60; Linux uid1000 3930/2/43**. I nove fallimenti Windows coincidono esattamente con main (25/9/11); i due Linux coincidono con os-sandbox-seccomp su main (7/2/0), namespace negati. Riproduzioni e skip per file/test nell'evidenza. **Isolamento locale REQUIRE_BWRAP=1: non eseguita**; macOS Seatbelt nativo non eseguito. Nessun test saltato o messo in quarantena per aggirare un errore, nessun retry.

Lint, imports:check, typecheck:tests e docs:check verdi sulle tre head; debito **659** invariato. src/prompt eseguito su ciascun branch, inventario origini verde nei gate LSP. Preflight manifest/supplemental senza unclassified, missing, overlapping o duplicati su tutti e tre. Windows reale usa TEMP/TMP 8.3; Linux gira come uid1000. Nessuno schema, descrizione tool, hash parity o mirror SDK modificato. **13/13 merge-tree** puliti su main, coppie, dipendenze, rapporto e composizione; tree finale `20e421abb9e8e904fa907209fa90f229060a114e`. Ogni PR resta sotto 1200 righe, commit noreply, nessun rebase/amend/force-push. Ordine di unione: #511 → #512; #519 indipendente; rapporto #520 dopo le correzioni. Nessuna nuova sotto-wave o import upstream; ledger annotato soltanto per #1905 e #1827, categorie e 355 voci preservate.

Gate del rapporto: quattro statici verdi (659 debiti invariati) e **472/472**, zero skip, su Windows nativo 8.3: prompt, censimento/status, inventario origini e manifest. Il rapporto finale viene ricontrollato con merge-tree prima del push.

La CI è uno snapshot dopo il push, non un esito dedotto dai test locali. #512 non avvia test.yml perché la base è #511: la suite Linux concatenata è stata eseguita realmente. Stato e job osservati sono nell'evidenza con timestamp.

## Revisione della notte 9 — 8 dicembre 2026

Questo aggiornamento prevale sullo snapshot storico sotto per head, basi e risultati della revisione. [Evidenza della revisione](upstream-import-2026-12-13-review.json). Main verificato: `db8b75dd3a`. #513 e #516 erano ancora aperte in CI all'inizio: la PR minore è partita solo dopo i merge del proprietario, confermati via API e come antenati di main. Anche #507 è stata unita dal proprietario; la base effettiva di #520 è ora **main**, con soli documenti in diff. Nessuna PR è stata unita da questa attività.

| PR | Head pubblicata | Test prima → dopo | Mutazioni rilevate/introdotte |
|---|---|---|---:|
| [#511](https://github.com/Edo771977/Atomic-Agent/pull/511) | `f3eca19ec3` | 4 RED iniziali, poi RED per quote/divisione → 5/5 nuove fixture; Windows 590/0/1, Linux 588/0/3 | 6/6: 5 codice + 1 manifest |
| [#512](https://github.com/Edo771977/Atomic-Agent/pull/512) | `c8a83688c2` | 5 RED diagnostica → 5/5; dispatcher 58/58; Windows 603/0/1, Linux 601/0/3 | 3/3: 2 codice + 1 manifest, oltre alle prove ereditate #511 |
| [#519](https://github.com/Edo771977/Atomic-Agent/pull/519) | `373f22e244` | subscription-cli 796+2 → **798/798 in 28 file, entrambi gli host**; manifest+CLI 807/807 | 5/5: 4 runtime + 1 manifest |
| [#521](https://github.com/Edo771977/Atomic-Agent/pull/521) | `5c12c94954` | main 65 pass/13 fail → stessi test 78/78; gate Windows 1056/0/1, Linux 1053/0/4 | 4/4: 3 codice + 1 manifest |

I contatori dei gate sono pass/fail/skip; non sommano esecuzioni sovrapposte. Le **18/18 mutazioni nuove** sono state rilevate e ripristinate. Le mutazioni iniziali della notte, riportate sotto, appartengono ai loro snapshot originali.

LSP riconosce token ancorati che risolvono a file regolari esistenti: oscura solo il token rifiutato, preservando testo, commenti, pacchetti, frazioni, URL HTTP(S) e percorsi mancanti. Quote senza spazio precedente e divisioni con spazi hanno regressioni proprie. Hover senza definizione ammessa, anche per keyword/built-in o server senza definition, restituisce null senza esporre errori. L'inventario con una directory protetta rifiuta hard link prima di sync/request. Le modifiche #511 sono state portate in #512 con tre merge, mantenendo masker host, budget e cancellazione della sw3. Nessuna registrazione o nuovo backend.

Il runner generale conserva spawnWithFilter; la lease o il percorso host di Git sandboxato selezionano l'attestazione. Shell/verify e Git bufferizzato/streaming, inclusi i due stream Fusion, mantengono l'attestazione richiesta. Lo spawn sincrono registra il codice originale in error.json. Il cleanup Go 0555 cambia permessi soltanto su descriptor di directory verificate dentro la lease, senza seguire link né chmod di file/hard link. Il README dichiara il limite macOS di doppio fork+setsid: il census non prova l'intero albero come su Linux. Seatbelt nativo resta non eseguito; una lease indeterminata rimane conservata.

Il job Windows **147847979238**, sulla vecchia head `fd6a9d986`, falliva prima di Vitest per private-git-launch.test.ts non classificato. Ora il file Fusion e il nuovo routing sono critical whole-file; EINVAL e Windows wiring restano nella lista supplemental esistente. Anche le nuove fixture LSP e app sono critical intere. Manifest finali: #511 9/9, #512 10/10, #519 9/9, #521 9/9; preflight scope/supplemental senza unclassified, missing, overlapping o duplicati. Nessun nuovo deferred, skip o quarantine per aggirare il gate. Le regressioni filesystem usano solo dati inerti temporanei; i test controllano il rifiuto prima del transport o dell'apertura del target, con normali file indipendenti accettati.

La suite ampia richiesta su #519, dopo il fix, produce **Windows 11920 pass/9 fail/205 skip**, **Linux nativo uid1000 12043 pass/2 fail/74 skip**. I nove fail Windows coincidono esattamente con main (25 pass/9 fail/11 skip); i due fail Linux sono namespace Bubblewrap negati, riprodotti su main (21 pass/2 fail). Il primo bind Linux aveva un terzo errore del puntatore .git Windows, eliminato usando una copia Linux senza cambiare test. Dopo la classificazione sono stati rieseguiti manifest e tutti i 798 subscription-cli: **807/807, zero skip, su entrambi gli host**. La CI delle head nuove resta distinta da queste prove locali.

#521 contiene soltanto expiry Telegram automatico con Deny umano preservato, hard link app da directory protette, nove controlli bidi nei nomi con normali nomi internazionali accettati, e la sezione browser dedicata. Base main dopo #513/#516; nessuna modifica ai loro branch. Totale **69 righe aggiunte/rimosse**, con manifest incluso.

Quattro statici e tipi degli script verdi su tutti i branch; **659 debiti TS espliciti invariati**. Prompt, inventario origini runtime e compatibilità SDK eseguiti; nessun tool schema/descrizione, hash parity o mirror modificato. La composizione finale `cf75f55c94`, tree `fb943d56e6b97cbd57b28c06dd41c3c61c989013`, passa con **648/0/5 su Windows reale 8.3** e **647/0/6 su Linux non root**, inclusi i nuovi guard, il manifest e la vita del runner. **19/19 merge-tree** puliti su main, coppie, dipendenze, rapporto e composizione; i src tree delle head pubblicate coincidono con quelli dei gate runtime, dopo i soli aggiornamenti manifest. Le PR restano sotto 1200 righe ciascuna. Nessun rebase, amend o force-push; identità noreply verificata.

Gli skip esatti per file/test e i motivi di piattaforma/backend/opt-in sono nell'evidenza. I nuovi hard link app e i controlli bidi sono eseguiti su entrambi gli host; il test Go 0555 è POSIX e passa realmente come uid1000. I test di isolamento richiesto non sono dichiarati superati nel container senza namespace. Nessun test esistente disattivato, retry o quarantena. Nessuna esclusione #475 o consumer persona riaperti.

Il rapporto aggiornato passa **472/472 test su ciascun host**, zero skip, e i quattro controlli statici. Nell'ultima osservazione della [CI #519 sulla head 373f22e244](https://github.com/Edo771977/Atomic-Agent/actions/runs/48175458546), Windows core reliability e alcuni job Test/costo risultano ancora in corso; no-canvas, diagnosi runner Windows, smoke offline e verify browser macOS sono verdi. Il verify browser macOS non è una prova Seatbelt. Nessun esito CI completo viene dedotto dal manifest locale.

## Snapshot originale della notte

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
