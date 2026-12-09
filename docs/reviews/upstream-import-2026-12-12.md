# Import upstream — notte 8

Status: current
Owner: docs/reviews/

Nome richiesto: **12 dicembre 2026**. Esecuzione effettiva: **8 dicembre 2026**, Europe/Rome. Nessuna PR è stata unita da questa attività. Le nuove proposte sono #500, #501, #502, #504, #505 e #506; questo rapporto chiude la registrazione della sessione, **non esaurisce la lista autorizzata**.

Restano da implementare **#1827 sotto-wave 4 (runner/verify/cleanup), #2047 sotto-wave 1–2 e, facoltativa, #1680/#1691 sotto-wave 1**. Le prove native Linux/macOS di D3 rimangono mancanti. Nessuna di queste voci viene marcata completata.


## Terza correzione - 8 dicembre 2026

Questa sezione e la voce `thirdCorrection` nell'[evidenza](upstream-import-2026-12-12-corrections.json) aggiornano i riesami precedenti. Gli SHA della #507 identificano il sorgente funzionale prima del commit documentale corrente; l'head pubblicato si trova nella PR.

| PR | Head dopo le correzioni e i merge |
|---|---|
| #493 | `669198d24f` |
| #496 | `e5eed49700` |
| #499 | `06c167e623` |
| #502 | `d3f9a54589` |
| #504 | `b0a639afc8` |
| #505 | `672632a3e1` |
| #506 | `eb2a127597` |
| #507 | `d7ec879b3d` |

La tabella indica gli head dei branch. **#504 risulta chiusa senza merge** dal 8 dicembre alle 17:52 Europe/Rome: GitHub ha chiuso la PR quando la base `codex/night8-headless-schema` è stata eliminata dopo il merge di #501. Il suo snapshot PR resta `7f4dc0156f`; il branch corretto è `b0a639afc8` ed è incluso in #507. Il tentativo di cambiare base/riaprire la PR è stato rifiutato dall'API con 422 e non ha cambiato metadati. Non sono state ripristinate basi eliminate e non sono state create PR sostitutive. Anche il confronto aggiuntivo #504/main ha merge-tree pulito; sono quindi nove confronti di catena più questo controllo aggiuntivo.

- #493: nessuna variabile Yarn iniettata; `.npmrc` del progetto o dell'utente conserva `cache` e `cache-dir`. Shell, verify, git e LSP usano il cwd effettivo. Sei regressioni rosse sull'head iniziale, poi 28/28 test cache. Due mutazioni rilevate (1 e 5 failure).
- #499: solo il template e le sostituzioni del plugin rendono inerti le @, prima di inserire gli argomenti della persona. Registrazione e invio usano lo stesso testo. Test con plugin installato e handleEditorSubmit, turno normale e steered: cinque failure iniziali, poi 30/30. Entrambe le mutazioni rilevate (5 failure ciascuna). Il chiamante LSP aggiuntivo ha 1 RED, 11/11 GREEN e una mutazione rilevata, su fixture senza server reale.
- #504: le directory di stato proteggono solo percorsi completi; basename dei file solo con punto e non generici. Rimossa la raccolta dei percorsi dal prompt. Lo schema valida il valore originale; il mascheramento successivo avvisa senza trasformare il successo in exit 3. Dieci failure iniziali, poi 91/91; tre mutazioni rilevate (6, 1 e 1 failure). `batchSize: 1` era già presente nei push preliminari ed è conservato.

**Yarn 4.5.3 reale eseguito**: is-number@7.0.0 senza .yarnrc.yml. Con l'helper iniziale install exit 0, riferimento alla cache temporanea in .pnp.cjs e require exit 1 dopo la sua rimozione. Con l'helper corretto nessuna chiave YARN_, nessun riferimento temporaneo e require exit 0. TLS resta verificato tramite il trust store di sistema. Hash dell'helper provato e dettagli sono nell'evidenza.

**Windows mirato**: 667/667 in 54 file sulla composizione, inclusi prompt, manifest e inventario origini; altri 11/11 per il chiamante LSP. Dopo i merge: #505 117/117 sui test propri e sul submit plugin; #506 31 pass e due skip nativi Linux/macOS nei test cache/mount. I chiamanti shell/verify sono verificati separatamente, con gli skip di piattaforma indicati nell'evidenza. Non è il gate Actions integrale. Lint, imports:check, typecheck:tests e docs:check verdi sui branch corretti e sulla composizione finale; 659 debiti TS preesistenti, nessun errore nuovo.

**Linux esteso**, identico comando e ambiente per candidato/main: candidato 10883 pass, 22 asserzioni fallite e un errore di raccolta, 54 skip in 919 file; main 10840 pass, 22 asserzioni fallite e un errore di raccolta, 54 skip in 917 file. 23 failure con la stessa firma di main; nessuna nuova firma di failure. I 22 failure iniziali derivano dal rifiuto dell'esecuzione root del sandbox; l'errore di raccolta deriva dall'assenza di Git nell'archivio. Nomi e messaggi completi sono nell'evidenza. Probe separato sui quattro file, con Git e UID 1000: candidato e main entrambi 51 pass, 2 fail e 22 skip. Restano solo due test Bubblewrap reali: Docker nega la creazione dei namespace. Nessuna attestazione nativa Bubblewrap viene dichiarata verde. Lo snapshot esteso precede il solo follow-up LSP fuori da questi otto ambiti; il chiamante LSP finale passa anche su Linux (11/11). La composizione finale dei sette file mirati passa con 158 test e due skip per alias nativi Windows.

Propagazione con git merge: #493 -> #496 -> #499 -> #502 -> #505/#506/#507, e #504 -> #507. Nove merge-tree puliti sulla catena e sui due ingressi del rapporto. La #507 incorpora ora anche i sorgenti dai merge di allineamento; la sua differenza non è più solo documentale. Nuovi commit e autore noreply, nessun rebase/amend/force-push, nessuna PR unita. Esclusioni #475, consenso persona congelato e assenza di nuovi grant invariati.

## Riesame delle correzioni - 8 dicembre 2026

Questa sezione aggiorna gli esiti; le sezioni successive conservano la fotografia della prima sessione. Nessuna PR unita. Esclusioni #475, consenso persona congelato e assenza di nuovi grant invariati. [Evidenza aggiornata](upstream-import-2026-12-12-corrections.json): head, scope/exit Linux, mutazioni, merge-tree e hash dei log locali.

Prima di intervenire sono stati verificati branch e chat della notte 7. Preliminari gia presenti: #493 `8112fb0812`, #495 `04c6f7c1db`, #499 `bd6116769c`. Propagazione con git merge: #495 -> #501 -> #504; #499 -> #502 -> #505/#506/#507. Nessun rebase, amend o force-push. I nuovi riesami della notte 7 restano separati.

| PR | Head pubblicato | Gate Windows con prompt | Mutazioni uccise |
|---|---|---|---|
| #501 | `70c92b50d7` | 523 passed (523) | 2/2 |
| #502 | `78a206245f` | 455 passed (455) | n/a |
| #504 | `7f4dc0156f` | 545 passed (545) | 3/3 |
| #505 | `73cbbb68fd` | 470 passed (470) | 1/1 |
| #506 | `6818ae7eb6` | 453 passed | 2 skipped (455) | 1/1 |

Correzioni:
- #501: limite 2000 nodi/profondita 24 solo sullo schema. Risposta fino a 4 MiB e profondita 256, controllata iterativamente. Documentati pattern JavaScript senza timeout (ReDoS con schemi non fidati) e interruzione con exit 1.
- #504: rimossi regex generica del prompt e inventario dei campi percorso dei tool. Inventario solo di configurazione con segreti, file prompt/schema e input protetti dalla read scope. Un matcher per revisione dell'inventario sostituisce le RegExp per nome/stringa. Numero di percorsi o nodi evento non fanno fallire run ordinari; strutture profonde/cicliche abbreviate con avviso stderr. Basename senza estensione e case macOS coperti; limite base64 documentato. Fixture evento corretto con batchSize.
- #505: lstat distingue link pendente e target mancante; il primo viene rifiutato, anche con discendenti mancanti. README esplicito: nessun frontend invia grant: "turn"; os.fs.patch e os.fs.write append/create non passano targetPaths. Integrazione della sotto-wave 3.
- #506: fixture in beforeAll nella temp del sistema, writableRoots per piattaforma, cache Linux nella /tmp privata, ATOMIC_AGENT_REQUIRE_BWRAP=1 e skip root senza consenso nominato. File incluso in sandbox-bubblewrap.yml. Windows prova normalizzazione/junction/8.3, non isolamento di scrittura.

I fixture Windows usano la stessa API FSO nativa tramite cscript/WSH: PowerShell restava bloccato all'avvio su questo host. Le asserzioni di junction, 8.3 e case restano attive; nessun test saltato per aggirare il blocco.

### Test prima/dopo

| PR | Rosso prima | Verde dopo |
|---|---|---|
| #501 | 3 failure: 2500 interi, 600 righe e profondita risposta separata | 14/14 unit; gate finale 523 passed (523) |
| #504 | 6 failure mirate: testo/schema/tool ordinari, oltre 2048 input, basename senza estensione, evento profondo/grande | 58/58 prima della propagazione; gate finale 545 passed (545) |
| #505 | 1 failure: covers() ammetteva il link pendente esterno | 20/20 unit; gate finale 470 passed (470) |
| #506 | Linux: 1 fail, 1 pass, 3 skip, con scratch erroneamente atteso writable | Solo file Linux: 2 pass/3 skip; gate Windows finale 453 passed | 2 skipped (455) |

Sette mutazioni ripristinate e rilevate da AssertionError: budget schema rimesso sulla risposta; profondita risposta disabilitata; inventario protetto disabilitato; wiring CLI dell'inventario disabilitato; rivalidazione schema dopo masking disabilitata; controllo link pendente rimosso; home aggiunta alle radici scrivibili. Prove interrotte nell'avvio della shell o non applicate non conteggiate.

### Linux, esito reale

Linux x64/Debian bookworm in Docker, Node 26.13.1, npm ci dal lockfile. npx vitest run con un worker, timeout test/hook 60 secondi. Test locali, non certificazione dell'immagine Ubuntu Actions.

| Scope | Esito test | Exit |
|---|---|---:|
| #501 | 522 passed | 1 skipped (523) | 0 |
| #502 | 455 passed (455) | 0 |
| #504 mirata | 543 passed | 2 skipped (545) | 0 |
| #505 | 897 passed | 1 skipped (898) | 0 |
| #506 | 452 passed | 3 skipped (455) | 0 |
| #504 intera CLI/approval | 1 failed | 2204 passed | 14 skipped (2219) | 1 |

La suite ampia resta **rossa**: `run-memory-trace.test.ts:143`, incremento RSS 10330112 invece di oltre 52428800. Lo stesso test sullo snapshot separato #501 fallisce con 11104256; test e implementazione non hanno differenze rispetto a main. Failure registrato senza cambiare/disabilitare il test e senza dichiarare verde la suite completa. Tutti i test dei file corretti passano; #504 mirata su head finale comprende schema, safety, headless, args e prompt.

Gli snapshot Linux #501/#505/#506 precedono i soli commit dei fixture Windows/WSH: questi ultimi hanno gate Windows e typecheck verdi. #504 mirata usa l'head finale. Hash esatti e skip nell'evidenza.

**Prova nativa Bubblewrap: non eseguita.** Il tentativo con opt-in e consenso root non puo creare i namespace nel container: harness exit 1, "No permissions to create new namespace". Nessun esito di isolamento ottenuto. Root senza consenso produce lo skip nominato; test di policy verdi non sostituiscono la prova nativa. Anche la prova macOS resta non eseguita.

### CI e ordine di unione

test.yml ascolta pull_request con base main e push su main. Le PR impilate con base #495/#501/#499/#502 non eseguono automaticamente l'intera suite Linux di quel workflow: assenza del check non equivale a verde. Verifiche locali e failure della suite ampia distinti. Prova mount inclusa in sandbox-bubblewrap.yml per job utente/root.

Ordine tecnico proposto, subordinato al riesame e al failure Linux documentato: #492 -> #493 -> #496 -> #499 -> #502; in parallelo #494 -> #495 -> #501 -> #504; dopo #502, #505 e #506; #507 per ultimo. #500 risulta gia unita dal proprietario. #508/#509/#510 e il secondo riesame delle correzioni notte 7 sono attivita distinte.

git merge-tree --write-tree: **21/21 coppie pulite** fra main aggiornato e i sei branch #501/#502/#504/#505/#506/#507. Main verificato: `3864ccd35f1866c46b11b6f1bbb48e8643242d9a`. Rapporto allineato a #502 con merge. Lint, imports:check, typecheck:tests e docs:check sulle correzioni funzionali verdi: 659 diagnostiche di debito note, nessun errore nuovo. Gate Windows e prompt come sopra. Autore noreply; nessuna PR unita.

## Riferimenti e stato upstream

Upstream prima/dopo fissato a `20efc58611c5ac31827acd0c250da9e239e68332`. Fetch finale senza avanzamento: **zero nuovi commit sorgente** da classificare. I 14 commit analytics già censiti sono tutti esclusi dalla decisione proprietario #475 dell'8/12/2026, nelle quattro PR #2302/#2304/#2305/#2306.

Main iniziale aggiornato: `c4a69046661d32a074bfb5481df79f91afe4aed5`. Durante la sessione il proprietario ha unito #490/#498 fino a `fd108a1ded42a95b34d7bda7438264fef4e44dbc`, poi #491/#489 fino a `eeb1c6257de2c15acaf10de34592994d79445aa7`, infine #497 fino a **`4cd87eefdc89e0ff952b3132d3e968c46094d452`**. Questi merge del proprietario sono distinti dalle nostre proposte. Le correzioni già pubblicate in #494/#495 sono propagate lungo le dipendenze; nessuna loro revisione è stata riscritta.

| upstream:status | Prima: main iniziale | Dopo: composizione locale proposta |
|---|---:|---:|
| Commit sorgente esaminati | 1019 | 1019 |
| identical | 119 | 119 |
| presente | 21 | 21 |
| pulito | 65 | 65 |
| conflitto | 814 | 814 |

Il dopo è il commit **`4bfba0bd1152e95f77807f17eec1ca3b96c25fef`**, composto localmente e non pubblicato, con correzione LSP inclusa; albero `4be6f9ae8098276d98c266ae1df16abe6294bdda`. L'innesto successivo del main con #497 produce `259f294d4c05ea7794da75cffc122f7b0dc5e7c7`, con lo stesso albero verificato. Non è un merge di PR remote. I port adattati non equivalgono a commit upstream interi: i conteggi meccanici non certificano la completezza funzionale delle sotto-wave. [Evidenza e hash](upstream-import-2026-12-12-evidence.json).

Riproduzione sul medesimo upstream:

```powershell
npm run --silent upstream:status -- --fork-ref c4a69046661d32a074bfb5481df79f91afe4aed5 --upstream-ref 20efc58611c5ac31827acd0c250da9e239e68332
# Comporre localmente, nell'ordine dell'evidenza, gli head fissati con merge-tree/commit-tree.
npm run --silent upstream:status -- --fork-ref <composizione-locale> --upstream-ref 20efc58611c5ac31827acd0c250da9e239e68332
```

## PR aperte e ordine di unione

Tutte le righe seguenti sono proposte da revisionare. Le dipendenze documentali #502 evitano conflitti su righe condivise del ledger/triage e preservano il congelamento persona. Ogni sotto-wave di import aggiunge un solo nuovo commit `import:` per PR upstream; i merge di dipendenza sono separati. Le dimensioni sono aggiunte più rimozioni rispetto alla base dichiarata.

| PR | Livello | Dipende da / base | Contenuto | Righe |
|---|---|---|---|---:|
| [#492](https://github.com/Edo771977/Atomic-Agent/pull/492) | sicurezza | main | #1827 wave 1, workspace guard | 74 |
| [#493](https://github.com/Edo771977/Atomic-Agent/pull/493) | sicurezza | #492 | #1827 wave 2, cache env | 126 |
| [#494](https://github.com/Edo771977/Atomic-Agent/pull/494) | sicurezza | main | #2001 wave 1, allow/deny restrittivi | 259 |
| [#495](https://github.com/Edo771977/Atomic-Agent/pull/495) | sicurezza | #494 | #2001 wave 2, stdin/ephemeral | 153 |
| [#496](https://github.com/Edo771977/Atomic-Agent/pull/496) | sicurezza | #493 | #1756 wave 1, matrice | 89 |
| [#499](https://github.com/Edo771977/Atomic-Agent/pull/499) | normale | #496 | UTF-8/logbook/origini runtime | 478 |
| [#503](https://github.com/Edo771977/Atomic-Agent/pull/503) | doc/test | main | Rapporto notte 7, ledger/evidenza storici | 944 |
| [#500](https://github.com/Edo771977/Atomic-Agent/pull/500) | sicurezza | #497 ora su main; base main | #1905 wave 2, URI/read-only | 341 |
| [#501](https://github.com/Edo771977/Atomic-Agent/pull/501) | normale | #495 | #2001 wave 3, schema finale deterministico | 172 |
| [#504](https://github.com/Edo771977/Atomic-Agent/pull/504) | sicurezza | #501 | #2001 wave 4, accounting/JSON mascherato | 256 |
| [#502](https://github.com/Edo771977/Atomic-Agent/pull/502) | doc/test | #499; #489/#491 ora su main | Decisioni esclusione e rinvio #1855 | 786 |
| [#505](https://github.com/Edo771977/Atomic-Agent/pull/505) | sicurezza | #496 e #502; base #502 | #1756 wave 2, grant host-only per turno | 243 |
| [#506](https://github.com/Edo771977/Atomic-Agent/pull/506) | sicurezza | #493 e #502; base #502 | #1827 wave 3, audit/prove mount | 58 |
| Questo rapporto | doc/test | #502; main aggiornato incluso | Rapporto/ledger/evidenza; lifecycle #497 ereditato da main | meno di 1200 |

Ordine consigliato: **#492 → #493 → #494 → #495 → #496 → #499 → #502**, quindi **#500**, **#501 → #504**, **#505** e **#506**; **#503** è documentale e indipendente; questo rapporto per ultimo. Le catene #500 e #501/#504 possono essere recensite in parallelo alla catena documentale. #500 è già retargetizzata a main dopo il merge del proprietario di #497.

#489/#491/#497, aperte all'inizio, sono state unite dal proprietario durante questa sessione; anche #490/#498 risultano unite. #437 resta aperta e completamente fuori da questo lavoro. Nessuna modifica autonoma a project-path-rules o preferiti cloud.

Controllo finale dei thread inline su #492–#497/#499/#503: **nessun thread non risolto rilevato**. Questo non significa approvazione o revisione conclusa. Nessuna correzione di commenti della notte 7 è stata eseguita qui. Le informazioni di CI non sono dedotte dai controlli locali né dall'assenza di combined-status checks.

## Stato delle sotto-wave

| Voce | Proposto in questa sessione | Rimasto / prossimo |
|---|---|---|
| A, #1905 | Wave 2: definition/references/hover/document symbols, ingresso/uscita canonicalizzati, read scope e input protection al dispatch; URI esterni e relative etichette scartati. Nessun tool registrato. | Wave 3 framing/output/diagnostica/cancel attivo; wave 4 registrazione/schema/policy worker. |
| B, #2001 | Wave 3: validazione strict JSON bounded, exit 3 prima di pubblicare su mismatch. Wave 4: tokenUsage per invocazione e mascheramento di credenziali/input osservati, con rivalidazione dello schema dopo masking. | Revisione. Il fork **non** fa l'inferenza di repair upstream: il task originale deve chiedere il JSON. I limiti del detector condiviso restano documentati. |
| C, #1756 | Wave 2: grant host-only da decisione esplicita, limitato a write/edit/patch/mkdir nel workspace del turno, revoca sincrona, receipt dopo await; fine/cancel/errore, nessuna eredità worker/figli o persistenza. | Wave 3 retry/notifiche e #1867 separata. Il nuovo selettore host-only non è aggiunto ai payload frontend/HTTP/sidecar. La matrice dei livelli esistente non cambia. |
| D, #1827 senza MCP | Wave 3: audit della policy già presente, due prove native condizionali e controlli Windows/junction/8.3. | Prove native Linux/macOS mancanti; **wave 4 runner/verify/cleanup esaminata, non implementata**. |
| E, #2047 | **Non avviata.** | Wave 1 formato/store canonico versionato inerte; wave 2 list/read sotto scope e memory-disabled. Write/renderer/rete/catalogo/HTML-JS restano esclusi da questa sessione. |
| F, #1680 + #1691 | **Non avviata, facoltativa.** | Contratti/capability screen/scenario inerti insieme, senza backend, permessi o replay. |
| G, ledger/triage | Esclusi #1600/#1672/#1926 e tutti i 14 commit analytics; #1855 rinviata per consenso persona congelato. | Revisionare #502; nessuna conferma del proprietario resta pendente. |

Le esclusioni #475, incluso #2259, sono preservate. Tutti i nove consumer persona rimangono congelati, con broker desktop spento. La dipendenza documentale dal congelamento non installa consumer o consenso. #1855 resta solo progetto.

Esame D4: shell e verify passano da spawn-attested-command e dal runner, mentre sandbox-git usa il command-runner diretto. Linux usa la temp privata del backend; il cleanup della cache macOS richiede un'identità di directory posseduta e una prova di quiescenza dei discendenti. Nessuna rimozione viene aggiunta sulla sola base di un percorso nell'ambiente o dell'evento close. Il worktree di preparazione D4 è senza modifiche e senza PR.

## Test prima del codice e mutazioni

| PR | Fail-before / controllo iniziale | Mutazioni finali valide |
|---|---|---:|
| #500 | Modulo assente su #497: errore di caricamento, non regressione comportamentale. Controllo finale su input protetto assente: 1 fail / 31 pass prima della correzione, poi 32/32. | 9/9 |
| #501 | Tre failure comportamentali / 33 pass su #495; lo schema malformato era già exit 2 per flag sconosciuto. | Non richiesta per questa PR normale. |
| #504 | Tre failure comportamentali / 36 pass su #501. 13 casi helper e tre integrazioni nuove. | 10/10 |
| #505 | 17 failure per API assente su #496; due failure comportamentali distinti con il vecchio wiring lifecycle. 19 casi gate/store e cinque nel servizio turni. | 10/10 |
| #506 | Le difese mount passano già sulla base: audit senza bug di produzione trovato, nessun RED artificiale. | 2/2, difese esistenti |
| #502 | Cinque failure del censimento prima della riconciliazione dei documenti. | Non applicabile |

Per #500 un input protetto opzionale ancora assente bloccava le letture ordinarie: ora si risolve dal primo genitore nativo esistente, mantenendo il rifiuto per input esistenti e metadati indeterminati. Ripetuti statici, 490 test Windows e nove mutazioni. Per #504 due mutazioni iniziali sopravvivevano: una fixture Windows mascherava anche i campi successivi sulla stessa riga; l'altra prova intercettava il limite ridondante. Campi separati e canonicalizzazione locale 8.3 corretti, limiti mutati insieme; tutti i dieci casi finali sono rilevati. #505 ha rifatto due prove iniziali non conteggiate (errore parser e failure operativa invece dell'asserzione mirata). Tutte le mutazioni sono ripristinate. Nessun test nuovo confronta tempi assoluti.

## Verifiche reali e test saltati

Prima di ciascuna PR: lint, imports:check, typecheck:tests, docs:check, prompt e manifest Windows eseguiti. **659 diagnostiche di debito TS preesistenti, nessun errore nuovo**. Nessun hash prompt cambiato, nessuna descrizione/schema tool registrato nuovo; nessun payload sidecar modificato, mirror SDK invariato. Ogni nuovo test è classificato nel gate. I test runtime-generated origin rimangono verdi.

| Controllo Windows mirato, TEMP/TMP 8.3 e un worker | Pass | Fail | Skip |
|---|---:|---:|---:|
| #500: file nuovo/prompt/manifest | 490 | 0 | 0 |
| #501: CLI/schema/prompt/manifest | 516 | 0 | 0 |
| #502: censimento/status/prompt/manifest | 465 | 0 | 0 |
| #504: file toccati/classificati, prompt/manifest | 514 | 0 | 0 |
| #505: grant/matrice/servizio/origini/prompt/manifest | 626 | 0 | 0 |
| #506: mount proof/prompt/manifest | 461 | 0 | 2 |
| Composizione locale: suite incrociata di 97 file | 1289 | 0 | 4 |
| Composizione locale: ultimo gate Windows mirato | 746 | 0 | 2 |

La suite incrociata include LSP, approval completa, servizio turni e inventario origini, CLI/schema/redazione/accounting, cache/workspace/mount, Fusion policy/self-check/profili, censimento/status, prompt e manifest. Non è il gate integrale Actions e non si dichiara tale. I controlli statici dell'insieme passano: 3062 moduli, zero cicli/eccezioni nuove, stessi 659 debiti TS.

**Due nuovi skip nativi dichiarati**, entrambi in sandbox-cache-mount-proof.test.ts:

- `Linux native cache mount isolation [skipped: missing Linux host or trusted Bubblewrap]`.
- `macOS native cache mount isolation [skipped: missing macOS host or sandbox-exec]`.

Gli altri due skip della suite incrociata sono condizioni di piattaforma preesistenti (stop LSP POSIX e persona Linux). WSL espone solo docker-desktop; il daemon Docker Linux non risponde. Non è stata eseguita una nuova attestazione nativa Linux/macOS. Nessuno skip, esclusione o quarantena è stato aggiunto per nascondere un failure.

Riproduzione separata **su main fd108a1**: `npx vitest run src/sandbox/os-sandbox.test.ts --maxWorkers=1 --testTimeout=60000 --hookTimeout=60000`, su questo Windows, dà **24 pass, 9 fail e 11 skip preesistenti**. La stessa prova sulla composizione locale dà **24 pass, 9 fail e 11 skip**; i nomi dei failure sono confrontati nell'evidenza. Queste fixture POSIX/temp/state non sono nuove regressioni delle nostre proposte. Il fallimento Bubblewrap nel container segnalato dal proprietario resta distinto e non viene dichiarato riprodotto nativamente qui; su Linux la riproduzione è `ATOMIC_AGENT_REQUIRE_BWRAP=1 npx vitest run src/sandbox/os-sandbox.test.ts`. Nessun test è disattivato.

## Ledger e compatibilità

Il [ledger della sessione](upstream-import-2026-12-12-ledger.json) è uno snapshot della composizione proposta: **355 voci**, **15 esclusioni integrali**, **340 censite** e **14 nuove sorgenti analytics tutte escluse**. Conserva le altre classificazioni storiche: 184 già nel fork, 149 bloccate e sette importabili per sotto-wave; non è un nuovo audit delle righe intoccate. I file storici 12-10/12-11 non sono riscritti dal rapporto. Nelle PR funzionali cambiano solo le voci/righe interessate.

`git merge-tree --write-tree`: **81/81 confronti puliti** fra ogni nuova PR e main/le precedenti proposte, più tutte le coppie delle sei nuove PR. Composizione sequenziale pulita. SHA e risultati sono fissati nell'evidenza. Le dipendenze aggiunte per i conflitti documentali iniziali sono esplicite; nessuna PR precedente è stata corretta o unita. Il rapporto dipende da #502 e incorpora main aggiornato: evita il conflitto preesistente #499/main sulla riga triage adiacente a #497, senza correggere #499. **17/17 confronti puliti** del rapporto con gli head fissati. La differenza contro #502 include il lifecycle #497 già su main; i soli tre file nuovi del rapporto sono documenti.

Il checkout originale atomic-nightly e le sue modifiche locali sono conservati. I worktree e i log della sessione restano disponibili per la revisione. Autori noreply; nessuna pubblicazione o rilascio effettuato.
