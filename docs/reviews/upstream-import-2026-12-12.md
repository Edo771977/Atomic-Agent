# Import upstream — notte 8

Status: current
Owner: docs/reviews/

Nome richiesto: **12 dicembre 2026**. Esecuzione effettiva: **8 dicembre 2026**, Europe/Rome. Nessuna PR è stata unita da questa attività. Le nuove proposte sono #500, #501, #502, #504, #505 e #506; questo rapporto chiude la registrazione della sessione, **non esaurisce la lista autorizzata**.

Restano da implementare **#1827 sotto-wave 4 (runner/verify/cleanup), #2047 sotto-wave 1–2 e, facoltativa, #1680/#1691 sotto-wave 1**. Le prove native Linux/macOS di D3 rimangono mancanti. Nessuna di queste voci viene marcata completata.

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
