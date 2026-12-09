# Import upstream — notte 7

Status: current
Owner: docs/reviews/

Nome del rapporto richiesto: 11 dicembre 2026. Verifiche effettive: **8 dicembre 2026**, Europe/Rome. Le proposte restano aperte: nessuna PR della notte 7 è stata unita da questa attività. Il clone originale `atomic-nightly`, già sporco, è rimasto intatto; lavoro e test in worktree isolati.

## Riferimenti e upstream:status

Upstream congelato prima e dopo: `20efc58611c5ac31827acd0c250da9e239e68332`. Il fetch finale non ha aggiunto commit sorgente: nessuna nuova classificazione fork-scope necessaria. Main iniziale `939efa6e3568ad4589e44a425a38aeee04101cda`; durante il lavoro il proprietario ha unito #488, portando main a `c4a69046661d32a074bfb5481df79f91afe4aed5`, poi #490 e #498 fino al main finale verificato `fd108a1ded42a95b34d7bda7438264fef4e44dbc`. Le sette basi sono state aggiornate lungo le dipendenze anche a quest'ultimo main. Questi merge del proprietario sono separati dalle proposte della notte 7.

| Misura upstream:status | Prima: main iniziale | Dopo: albero proposto locale |
|---|---:|---:|
| Commit sorgente esaminati | 1019 | 1019 |
| identical | 119 | 119 |
| presente | 21 | 21 |
| pulito | 65 | 65 |
| conflitto | 814 | 814 |

Il dopo è una composizione locale con `merge-tree` e `commit-tree`, non main né un merge remoto. I port adattati per sotto-wave non equivalgono ai commit upstream interi: i conteggi meccanici invariati non significano assenza dei cambiamenti funzionali. SHA, albero, passaggi e hash dei JSON grezzi sono nell'[evidenza compatta](upstream-import-2026-12-11-evidence.json).

Riproduzione sul medesimo upstream:

```powershell
npm run --silent upstream:status -- --fork-ref 939efa6e3568ad4589e44a425a38aeee04101cda --upstream-ref 20efc58611c5ac31827acd0c250da9e239e68332
# Ricostruire il dopo dai sette head nell'evidenza, nell'ordine indicato:
git merge-tree --write-tree <composizione-precedente> <head-successivo>
# commit-tree locale con entrambi i parent, senza aggiornare main
npm run --silent upstream:status -- --fork-ref <commit-locale-finale> --upstream-ref 20efc58611c5ac31827acd0c250da9e239e68332
```

## PR e ordine di unione

Le dimensioni contano aggiunte più rimozioni rispetto alla base dichiarata. Ogni sotto-wave contiene un solo commit `import:` per la PR upstream; i successivi commit di prove, documentazione e aggiornamento della base sono separati. Identità Git noreply, nessun identificativo di modello nuovo.

| PR fork | Livello | Dipende da / base | PR upstream e sotto-wave | Righe |
|---|---|---|---|---:|
| [#492](https://github.com/Edo771977/Atomic-Agent/pull/492) | sicurezza | main | #1827, 1: workspace home/root/antenati | 74 |
| [#493](https://github.com/Edo771977/Atomic-Agent/pull/493) | sicurezza | #492 | #1827, 2: cache env e parità off | 126 |
| [#494](https://github.com/Edo771977/Atomic-Agent/pull/494) | sicurezza | main | #2001, 1: allow/deny restrittivi CLI/runtime/Fusion | 259 |
| [#495](https://github.com/Edo771977/Atomic-Agent/pull/495) | sicurezza | #494 | #2001, 2: stdin/FIFO ed ephemeral | 153 |
| [#496](https://github.com/Edo771977/Atomic-Agent/pull/496) | sicurezza | #493 | #1756, 1: matrice livelli 1–5, solo test | 89 |
| [#497](https://github.com/Edo771977/Atomic-Agent/pull/497) | sicurezza | main | #1905, 1: factory lifecycle LSP inerte | 227 |
| [#499](https://github.com/Edo771977/Atomic-Agent/pull/499) | normale | #496 | Seguiti del fork; nessun nuovo import upstream | 478 |
| Rapporto corrente | doc/test | main | Rapporto, ledger ed evidenza | meno di 1200 |

Ordine consigliato: **#492 → #493 → #494 → #495 → #496 → #497 → #499 → rapporto**. #494/#495 e #497 possono essere recensite indipendentemente dalla prima catena. #496 dipende da #493 per condividere le righe del triage; #499 dipende da #496 per correggere quelle stesse righe in UTF-8 senza conflitti. Le basi sono state aggiornate dopo il merge del proprietario di #488.

PR preesistenti: #488, #490 setup-share e #498 sono state unite dal proprietario durante il lavoro. #489 rapporto notte 6 [doc/test] e #491 progetto desktop [doc/test] restano aperte e sono lasciate alle loro revisioni. #498 documenta quattro ulteriori esclusioni del proprietario: nessuna loro area è stata importata; merge-tree con #499 senza conflitti. Nessuna dipendenza da #491. Le modifiche a #437 e i consumer del consenso persona restano fuori da questa attività.

## Sotto-wave fatte, rimaste e prossime

| Voce | Proposta fatta | Rimasto | Prossima azione |
|---|---|---|---|
| A, #1827 | 1: root di ogni volume, home e antenati nominali/canonici rifiutati; junction, case e 8.3 nativi. 2: cache private per comando, alias env rimossi, Maven quotato; nessun nuovo mount/grant; shell/Git off invariati. | 3–4: mount/prove native e runner/verify. MCP escluso #475. | Revisionare #492/#493; poi evidenze native separate. |
| B, #2001 | 1: selezione fail-closed, intersezione padre/profilo/worker anche in escalation, dispatch B1/read scope ancora vincolante. 2: stdin bounded in memoria fino a EOF, niente riuso per consenso; ephemeral usa incognito, niente memoria/storico e scarto privato. | 3: schema risposta; 4: accounting. | Revisionare #494/#495; tenere separati schema e accounting. |
| C, #1756 | 1: 60 casi sui livelli 1–5, taint e deny sulle superfici esistenti. Passano già su main, nessun bug di produzione trovato e nessun nuovo grant. | 2–3 e #1867 separata; quiet fan-out non introdotto. | Revisionare la matrice prima di ulteriori cambi di grant. |
| D, #1905 | 1: factory senza consumer/tool; B1 prima/dopo consenso binario one-shot, ambiente ripulito, confinamento closed-network obbligatorio, cancel e cleanup del gruppo. | 2–4: URI/read scope, operazioni/protocollo/output, pool e integrazione; nessuna nuova prova nativa Linux. | Revisionare il contratto lifecycle e dimostrare backend nativi prima del collegamento. |
| E, #2047 | Non avviata. | Formato/store canonico versionato, senza consumer. | Prima sotto-wave inerte della prossima notte. |
| E, #1680/#1691 | Non avviata. | Contratti e capability inerti. | Dopo #2047, senza renderer, rete o replay. |
| F, seguiti | Grep completo, lazy logbook, inventario AST origini e guardie goal/slash. | Nessun collegamento logbook introdotto. | Revisionare #499. |

La factory LSP rifiuta Windows perché manca un backend e macOS perché Seatbelt conserva loopback. Su Linux richiede il wrapper Bubblewrap esistente senza fallback, anche con sandbox globale off. I test usano fixture OS/wrapper/spawn per l'ammissione Linux: non certificano un nuovo confinamento nativo. Il client diagnostico preesistente non usa ancora questa factory. Il README documenta anche il limite dell'avvio per percorso con ricontrollo metadati rispetto a un exec per descriptor.

Le esclusioni #475 restano escluse, comprese sandbox MCP e browser take-over; nessun ripristino di canali guest, subagent.run, server llama esterni, indice dei file, imap-mail, telephony o #2259. Nessun cambiamento a project-path-rules/preferiti cloud #437. I consumer persona #1624/#1576/#1671 restano spenti in attesa dell'approvazione del progetto #491.

## Test prima del codice e mutazioni

| PR | Prova iniziale | Mutazioni uccise |
|---|---|---|
| #492 | Sei failure su main, più failure della prova aggiunta sull'antenato nominale di home collegata. | 6: nessun guard, ancestry, root volume, realpath nativo, confronto canonico, controllo nominale. |
| #493 | 15 failure e 2 controlli verdi prima del port. | 5: mapping, alias env, Maven, quoting, root cache riutilizzata. |
| #494 | 5 failure e 97 controlli verdi su main. Due ulteriori regressioni d'identità trovate dalla suite estesa, riprodotte prima della correzione (36 pass, 2 fail). | 6 iniziali: allow, deny, forwarding CLI, unmatched, forwarding delegate, forwarding worker. Più 4: filtro ricompilato, padre perso, profilo perso, identità base cambiata. |
| #495 | 6 failure e 37 controlli verdi prima del port. | 3: ephemeral non privato, stdin non consumato, scarto privato rimosso. |
| #496 | 60 casi passano su main; nessun RED artificiale per un audit senza bug trovato. | 6: scope misto, revoca worker/turno, taint hold, B1, esclusioni worker. |
| #497 | Modulo assente su main: suite inizialmente non collezionabile, non un RED comportamentale. | 7: consenso non esplicito, policy tardiva, rete, piattaforma, identità, secret env, kill gruppo. |
| #499 | 4 failure / 46 pass: osservazione della state dir e testi generati goal/plugin/skill. Il test permessi solo logbook/ passa già su main. | Guardie dell'inventario: nuove chiamate normali/computed/parenthesized, nuovi userMessage e role:user, marker o condizione origin cambiati fanno fallire il confronto. |

La prima mutazione del forwarding CLI era sopravvissuta: lo step finale fermava già la write. La fixture usa ora due step, raggiunge il dispatch e uccide la mutazione. Il test read scope usa un percorso esterno anche a TEMP, che per contratto è scratch leggibile. Nessun test nuovo usa soglie di tempo assoluto.

## Verifiche reali e limiti Windows

Per ogni PR di codice: `npm run lint`, `npm run imports:check`, `npm run typecheck:tests`, `npm run docs:check` eseguiti. Nessun errore TS nuovo; rimangono **659 diagnostiche di debito esplicite preesistenti**. `src/prompt` e `scripts/run-windows-core-tests.test.ts` sempre inclusi; i 450 test prompt passano, nessuno schema/descrizione tool o hash cambiato. Test nuovi classificati critical; nessun test disattivato, quarantinato o nuovo skip.

I passaggi Windows mirati usano davvero TEMP/TMP con short path COM contenente `~`, un worker e timeout del gate di 60 secondi. #492 esige inoltre junction e short path nativi nella sua fixture; #495 esercita una named pipe Windows reale, senza creare file prompt temporanei. Gli skip sotto sono soltanto condizioni di piattaforma già presenti.

| Controllo | Pass | Fail | Skip di piattaforma esistenti |
|---|---:|---:|---:|
| #492, sandbox + prompt + manifest | 678 | 9 baseline | 46 |
| #492, file nuovo + manifest, Windows 8.3 | 16 | 0 | 0 |
| #493, sandbox + prompt + manifest | 697 | 9 baseline | 46 |
| #493, cache + workspace guard + manifest, Windows 8.3 | 35 | 0 | 0 |
| #494, Windows 8.3, suite mirata + prompt + manifest | 761 | 0 | 0 |
| #494, ultimi limiti/compatibilità, CLI mirata + prompt + manifest | 502 | 0 | 0 |
| #494, correzioni identità e restrizioni, Windows 8.3 | 801 | 0 | 0 |
| #495, suite mirata Windows 8.3 | 556 | 0 | 0 |
| #495, ultimo help/limiti + prompt/manifest, Windows 8.3 | 509 | 0 | 0 |
| #496, approval + worker policy + prompt + manifest | 891 | 0 | 1 |
| #496, matrice + worker policy + prompt + manifest, Windows 8.3 | 524 | 0 | 0 |
| #497, LSP + job/kill + prompt + manifest, anche Windows 8.3 | 535 | 0 | 9 |
| #499, finale Windows 8.3 | 635 | 9 baseline | 11 |
| Insieme proposto, verifica Windows estesa iniziale | 3104 | 23 (vedi dettaglio) | 80 |
| Insieme proposto, seconda verifica estesa con tutta Fusion | 3782 | 11 (9 baseline, 2 poi corretti) | 58 |

La verifica estesa non sostituisce i passaggi mirati delle singole PR. Esiti e commit del controllo finale sono nell'evidenza. Lo snapshot GitHub registra per ogni head i workflow realmente presenti, inclusi quelli in corso o skipped dal filtro GitHub; i test prompt locali sono stati eseguiti comunque. Non si dichiara la CI complessivamente verde. Per le PR su base dipendente non si inferisce un gate Test verde dalla sola presenza di Self-host/Bubblewrap.

I nove failure di `src/sandbox/os-sandbox.test.ts` sono riprodotti su main `939efa6e3` e `c4a690466`, anche con lo stesso TEMP/TMP 8.3: **24 pass, 9 fail, 11 skip**. Sono le fixture POSIX per project/temp, credenziali/state, key esterna, working folder nella state, parametri macOS, chdir, root-home/etc, toolchain mount e albero dipendenze. Comando: `npx vitest run src/sandbox/os-sandbox.test.ts --maxWorkers=1 --testTimeout=60000 --hookTimeout=60000`.

Con TEMP 8.3 è emersa anche un'aspettativa nuova non valida dopo il port: la maschera di `.netrc`/`.ssh` era cercata con il nome corto originale, mentre la policy usa il percorso nativo espanso. #499 corregge la fixture perché controlli `p.home`; conserva gli stessi assert `/dev/null`, `--ro-bind` e `--tmpfs`. La ripetizione torna ai nove failure identici a main; nessun controllo rimosso.

**Gate Windows completo eseguito davvero**: `node scripts/run-windows-core-tests.mjs` su #492 ha terminato con **544 file passati, 1 fallito, 2 skip; 16342 test passati e 73 skip preesistenti**. La suite fallita è `sdk/typescript/src/real-sidecar.test.ts`, senza `sdk/typescript/dist/index.js` e build root. Lo stesso prerequisito mancante è stato riprodotto su codice main; non si attribuisce al port né si dichiara pulita quell'invocazione.

Dopo `npm run build` e `npm run build --prefix sdk/typescript`, ripetizione della suite SDK: **2/2 passati**. Eseguita anche la seconda fase ermetica del gate: **13 file, 82 test passati, 10 skip di piattaforma esistenti**. Non è stato eseguito un secondo gate completo da 48 minuti: il primo esito e i recuperi sono dichiarati separatamente.

La verifica CLI estesa ha inoltre riportato 13 failure in quattro file intoccati. Riproduzione su main c4a690466, identico TEMP/TMP 8.3 e stessi timeout: **52 pass, 12 fail, 4 skip preesistenti**. I dodici failure corrispondono esattamente: http-command (4), memory-backup (2), serve-command (2), skill-history-command (4). Includono il modulo PowerShell Security/Get-Acl non caricabile, fixture POSIX e canonicalizzazione dei draft con short path. Comando: `npx vitest run src/cli/http-command.test.ts src/cli/memory-backup.test.ts src/cli/serve-command.test.ts src/cli/skill-history-command.test.ts --maxWorkers=1 --testTimeout=60000 --hookTimeout=60000`. I nomi completi sono nell'evidenza.

Il tredicesimo, `curate archives only agent-learned skills`, era un timeout del gate a 60 secondi nella prova estesa; passa su main e passa nella ripetizione isolata sull'albero finale, senza cambiare timeout o codice. Non viene classificato come failure identico su main. La prova estesa iniziale resta dichiarata fallita: 9 baseline sandbox + 12 baseline CLI + 1 timeout non riprodotto + 1 aspettativa short path poi corretta.

Ripetizione mirata successiva alle due correzioni Fusion sull'albero finale: **1058 pass, 0 fail, 0 skip preesistenti**. Include CLI headless/input privato, workspace/cache guard, matrice approval, prompt, logbook/mentions, worker policy/runner/origin/delegate/profili/self-check, inventario AST origini, runtime goal/mentions, TUI goal/slash/review, session-search, lifecycle LSP e manifest Windows. Le suite estese precedenti restano dichiarate fallite con i rispettivi dettagli; questa ripetizione non viene presentata come un nuovo giro integrale dell'area Fusion. L'inventario passa con tutti i cambiamenti combinati. Lint/imports/typecheck:tests/docs dell'insieme passano, senza errori nuovi.

La seconda verifica estesa ha trovato due vere regressioni introdotte da #494: `task-profiles.test.ts` richiede il filtro base identico quando non c'è alcuna restrizione; `worker-self-check.test.ts` richiede la stessa funzione filtro nel primo turno e nel grace. La correzione restituisce il filtro originale senza restrizioni e costruisce una sola intersezione per task, riusata anche nella sostituzione. La fixture del grace ora contiene contemporaneamente restrizioni padre e profilo, e controlla read/write ammessi, shell e browser esclusi dal rispettivo filtro, e delegate escluso dalla policy worker. Quattro mutazioni uccise. Il giro mirato #494 passa 801/801; le correzioni sono propagate a #495. Nessun grant nuovo.

Dopo i merge del proprietario #490/#498 fino a main fd108a1, ricomposte tutte le proposte e ripetuti i quattro controlli statici: passati, 659 debiti TS espliciti e nessun errore nuovo. Conferma Windows 8.3 sui confini CLI headless/input privato, profili/self-check Fusion, inventario origini, setup-share, prompt e manifest: **746 pass, 0 fail, 0 skip preesistenti**. Il giro precedente da 1058 casi era basato su c4a690466; questo controllo conferma anche l'avanzamento finale di main, senza attribuire al port le modifiche setup-share del proprietario.

## Seguiti e ledger

Il grep richiesto su `src docs scripts README.md` trovava 68 righe in otto file; tutti i casi sono stati corretti, compresi README root, test logbook e session-search. Le regex che riconoscono byte corrotti usano escape Unicode per mantenere il controllo senza lasciare mojibake letterale. Il grep finale non trova occorrenze.

Il lettore logbook non osserva più la state dir durante la costruzione: canonicalizzazione e controllo sono differiti a `readDay`, dopo memory-disabled/cancel/data valida. Un test separato fa fallire i permessi soltanto di `logbook/`. README: scope host canonicalizzato, state dir POSIX 0700 e ACL proprietario verificata su Windows. Nessun consumer aggiunto.

L'inventario delle origini comprende **125 siti**: goal, continuazione progetti, task schedulati, retry/recovery, worker e slash che producono testo, oltre alle proiezioni provider/store. Ogni sito ha chiave e fingerprint delle espressioni di input e delle condizioni origin; cinque produttori condivisi sono controllati per corpo. Un nuovo messaggio non recensito fa fallire il test. Le origini generate sono runtime oppure hanno caratteri @ resi letterali. Il dettaglio è in `src/runtime/docs/message-origins.md` nella PR #499.

Il [ledger versionato](upstream-import-2026-12-11-ledger.json) conserva 355 voci e cambia soltanto **#1756, #1827, #1905 e #2001**, con stato **proposta parziale**, sotto-wave fatte/rimaste, test e PR fork. Le classificazioni e i conteggi ereditati del censimento restano storici: non è un nuovo audit delle righe intoccate, nemmeno delle mention ora unite dal proprietario. Il ledger 12-10 è aggiornato soltanto nelle stesse quattro righe dalle rispettive PR di codice.

`git merge-tree --write-tree` su main e tutte le sette proposte: **28 coppie senza conflitti**, più composizione sequenziale senza conflitti. Le aggiunte a fork-differences e al manifest Windows rispettano l'ordine alfabetico locale. Rapporto: lint/imports/typecheck:tests/docs passati; 458/458 test prompt e manifest passati su Windows con TEMP/TMP 8.3. Verifiche e ledger non introducono nuovi grant.
