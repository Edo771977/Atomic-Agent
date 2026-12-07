# Import upstream del 7 dicembre 2026

Status: current
Owner: docs/reviews/

> Aggiornamento decisionale del 7 dicembre 2026 (notte 5): le precedenti esclusioni di mentions, logbook e imap-mail riportate in questo snapshot storico sono revocate. Restano i prerequisiti tecnici; per lo stato corrente vedi [triage](../user/upstream-2026-11-triage.md) e [ledger notte 5](upstream-import-2026-12-09-ledger.json).

## Esito e confini

Questa tornata ha aperto sette PR prima del rapporto: una rettifica documentale e sei port, di cui due parziali. Nessuna PR è stata unita da questa attività. Le cinque serie B sono state riesaminate e rinviate con superficie e proposta di suddivisione: non sono dichiarate importate. Le 29 PR del brief e tutte le righe upstream che nominano direttamente #307/#320/#323/#326/#334/#337/#339/#341 o W5.3 hanno uno stato qui sotto. Il riesame comprende anche #2054, già nella proposta #437.

Non ci sono più aree vietate per PR aperte. Le sole aree escluse dalla scelta del proprietario sono `src/imap-mail`, `src/telephony`, `src/mentions`, `src/logbook`, quindi #1909. Nessun file di quelle aree è stato modificato.

A0 è stata coordinata leggendo la chat esistente e la PR, senza duplicarla: #454, branch `codex/post-453-analytics-sampling-tui`, commit `e8058dc9b`, base `52200c132`. README analytics e intestazione del test sono adattati al fork; Qwen 3 Next usa QWEN_SAMPLING da `c937bb4f7c7e986c214b9d11d675bb494d37c607` limitatamente al catalogo, e Gemma mostra `Card temperature: 1`. I controlli richiesti erano già riportati verdi. Durante il lavoro #454 è stata unita esternamente: main è passato a `e802ab791`. Non è un merge eseguito da questa attività.

La rettifica delle due notti è nella #455. La notte 2 è una sezione dello stesso rapporto del 4 dicembre; nessun secondo file storico è stato inventato. Le tabelle storiche restano leggibili.

## Stato Git prima e dopo

Upstream corrente fissato `6a041d188cb29828009b042c8e584b15d6779aac`; base comune `6d1f14fcd4ae08e592a71fe52f0146c5aa7bab64`. Il controllo remoto finale e il fetch hanno individuato un solo commit dopo il riferimento storico `dc5edee2ff7ed38b06fc67c1b40d6e5760e04f0d`: #2259. Entrambe le basi fork sono state confrontate con lo stesso upstream corrente.

| Misura dei commit sorgente, upstream corrente | Fork | Totale | Identiche | Presenti | Pulite | Conflitti |
|---|---|---:|---:|---:|---:|---:|
| Prima | `52200c132` | 811 | 119 | 17 | 43 | 632 |
| Dopo, main con A0 unita esternamente | `e802ab791` | 811 | 119 | 17 | 43 | 632 |

Il dato fornito all’inizio è confermato sul riferimento corrente. La prima esecuzione di questa attività usava invece il riferimento storico `dc5edee2` e restituiva 810 sorgenti, 119 identiche, 17 presenti, 42 pulite e 632 conflitti, sia prima sia dopo A0. La differenza era la #2259 pulita, non un errore nel conteggio fornito. Un port parziale può lasciare invariata questa metrica: essa confronta interi commit sorgente, non singoli comportamenti. Le sei proposte aperte non sono conteggiate come già unite.

```powershell
npm run --silent upstream:status -- --fork-ref 52200c13211bf93a1122c9fd86c4e87947c98a3b --upstream-ref 6a041d188cb29828009b042c8e584b15d6779aac
npm run --silent upstream:status -- --fork-ref e802ab791093dba2efd32fc096f5fd0a1bbce000 --upstream-ref 6a041d188cb29828009b042c8e584b15d6779aac
```

### Nuova osservazione live

| PR upstream | SHA | Stato |
|---|---|---|
| [#2259](https://github.com/AtomicBot-ai/atomic-agent/pull/2259) | `6a041d188cb29828009b042c8e584b15d6779aac` | Da valutare, non importata. Aggiunge attribuzione install_page agli installer e analytics in 12 file. È oltre il quadro storico: prima verificare privacy, consenso e configurazione del fork, con trasporto inerte nei test. Non è una delle 64 PR riesaminate per l’incarico. |

## Ordine consigliato di revisione

| PR | Livello | Dipendenze e perimetro |
|---|---|---|
| [#455](https://github.com/Edo771977/Atomic-Agent/pull/455), `2451a9089` | Solo CI | Rettifica datata di entrambe le ricognizioni. |
| [#456](https://github.com/Edo771977/Atomic-Agent/pull/456), `7511c49` | Sensibile | W19.1/#1769: grammatica per job già esistenti, sblocca la progettazione di until/#1792. |
| [#461](https://github.com/Edo771977/Atomic-Agent/pull/461), `e24b44da9` | Sensibile | W8.1a/#1972: delta GitHub e propagazione taint live del fork conservata. Indipendente; prerequisito dei successivi lavori che richiedono taint delle liste. |
| [#460](https://github.com/Edo771977/Atomic-Agent/pull/460), `b8dda6738` | Sensibile | W5.1c/#1939: import MCP disabilitato e senza fiducia ereditata. Indipendente; utile prima del futuro setup share. |
| [#459](https://github.com/Edo771977/Atomic-Agent/pull/459), `2b8a9cfe2` | Sensibile | Solo rifiuto Fusion da #1819; non abilita C1e. Indipendente. |
| [#457](https://github.com/Edo771977/Atomic-Agent/pull/457), `cdb3db0bd` | Sensibile | W15.4a/#1930, solo launch POSIX/PowerShell e mascheramento prima della quotatura. Share/pair e CMD rinviati. |
| [#458](https://github.com/Edo771977/Atomic-Agent/pull/458), `b4d871b78` | Sensibile | **Dipende da #457**; W15.4b/#1962 picker operatore. Include l’esatto commit prerequisito. |
| Questo rapporto | Solo CI | Riconciliazione documentale delle 64 righe riesaminate e ledger di 354 PR (353 storiche più una osservata live). |

La PR [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) è preesistente, aperta e non duplicata. Contiene parti di #1825/#2054 e preferiti cloud. La nota della notte 2 che ne descriveva il contenuto come su main va letta come contenuto della proposta: i moduli path-rule non sono su main. La presente ricognizione non ne certifica una nuova review del codice.

Tutte le PR nuove di codice hanno `[sicurezza]` nel titolo, un commit per PR upstream, SHA sorgenti e adattamenti nel corpo, test fail-before e tabella vincolo/test nella descrizione. Autore e committer usano l’indirizzo noreply. Ogni branch si combina testualmente con main finale con `git merge-tree --write-tree` senza conflitti; non sono merge effettuati. La [matrice di 21 coppie](upstream-import-2026-12-07-merges.json) trova 14 coppie con conflitti, limitati a `docs/user/fork-differences.md` e `scripts/run-windows-core-tests.mjs`, senza conflitti nella logica applicativa. Per gli incroci documentali e gli inserimenti adiacenti nel manifest Windows: conservare tutti i paragrafi e tutti i file classificati, senza duplicati. #458 va dopo #457.

## Le 29 PR ex riservate del brief

Lo stato «port proposto» significa implementazione nel branch indicato, non import già su main. «Avviabile, rinviata» significa che i vecchi merge non bloccano più il lavoro, ma resta una suddivisione o adattamento oltre la superficie autorizzata. Non si dichiara superata un’ora di adattamento non effettivamente svolta: le note indicano file, conflitto e proposta. Per #1680/#1691 rimane obbligatoria la stessa PR e non è stata aperta una coppia di port concorrenti.

| PR upstream | Wave | Stato finale | Evidenza, prerequisito o proposta |
|---|---|---|---|
| [#1606](https://github.com/AtomicBot-ai/atomic-agent/pull/1606) | C2b | Rinviata per sicurezza | Rinvio di sicurezza confermato: endpoint separato assente e nessuna integrazione con provider/host/Privacy Shield. W5.3 attesta processi, non applica policy a una fetch ausiliaria. next-step-endpoint-deferred passa; riaprire solo con admission e mascheramento per ogni retry. |
| [#1623](https://github.com/AtomicBot-ai/atomic-agent/pull/1623) | MCP Apps | Avviabile, rinviata per dimensione/adattamento | Avviabile come progettazione, rinviata oltre cinque file specifici: step-commit.ts, openai-chat-completions.ts, mcp-client.ts, mcp-tool-adapter.ts, runtime-tool-catalog.ts, trace-recorder.ts e agent-event-reducer.ts. HTML fuori da trace/history e fetch solo per host renderer richiedono un contratto bounded del fork. Proposta: trasporto opzionale, poi proiezioni host; nessun codice importato. |
| [#1624](https://github.com/AtomicBot-ai/atomic-agent/pull/1624) | B3 | Rinviata per sicurezza | Il bearer owner non prova la persona; la rotta manual-approval-rule resta assente. W5.3 non rende umana una richiesta HTTP da child. B1 ora è su main, ma manca ancora ammissione non concedibile per la scrittura persistente. manual-approval-rule-deferred passa. |
| [#1638](https://github.com/AtomicBot-ai/atomic-agent/pull/1638) | B3 | Rinviata per sicurezza | A2A resta assente. Mancano ancora scope per metodo, visibilità condivisa task/eventi, ownership, quote e cancel del task alla disconnessione; il solo runner W5.3 non aggiunge queste garanzie. a2a-deferred passa. |
| [#1642](https://github.com/AtomicBot-ai/atomic-agent/pull/1642) | C3b | Rinviata per sicurezza | Import fatti assente: prerequisito C3a non sicuro, limiti degli archivi, scope al salvataggio, memory-disabled e ownership dei job ancora da integrare. W5.3 non risolve il modello dei job. import-facts-deferred passa. |
| [#1671](https://github.com/AtomicBot-ai/atomic-agent/pull/1671) | B4a | Rinviata per sicurezza | CLI/API secrets restano assenti. W5.3 restringe il processo child, ma non costituisce consenso persona per read/delete/save/refresh; #260/#261 non sono riaperte. secrets-api-deferred passa. |
| [#1679](https://github.com/AtomicBot-ai/atomic-agent/pull/1679) | Browser take-over | Avviabile, rinviata per dimensione/adattamento | Avviabile, rinviata per adattamento del contratto persona in oltre cinque file specifici: approval-level.ts, approval-gate.ts, untrusted-taint.ts, browser/act.ts, browser-backend.ts, playwright-backend.ts e temp-profiles.ts. L’approvazione automatica/salvata non deve significare hand-back umano; restart deve conservare profilo, tab e read scope. Prima test gate senza persona, cancel, restart e pagina locale; nessun port parziale che finga il completamento. |
| [#1680](https://github.com/AtomicBot-ai/atomic-agent/pull/1680) | Screen + scenarios | Avviabile, rinviata per dimensione/adattamento | Avviabile con #1691 nella stessa PR, rinviata per dimensione: circa 2.966 righe nei due delta iniziali, prima dei gate fix. Screen è JXA/macOS, il fork richiede backend e permessi reali per piattaforma. Incrocia screen-host, runtime filter, worker policy, approvazioni, schema/grammatica e tool-contract-conformance. Proposta: progettare sotto-wave sotto 1.500 righe che conservino conformance comune e guard per ogni replay. |
| [#1691](https://github.com/AtomicBot-ai/atomic-agent/pull/1691) | Screen + scenarios | Avviabile, rinviata per dimensione/adattamento | Stessa PR obbligatoria di #1680; nessun port separato di tool-contract-conformance. Manca l’adattamento di consenso/B1/egress/read scope per ciascuno step replay e dello store scenario protetto. Dimensione combinata oltre 1.500 righe; nessun codice importato, proposta di sotto-wave nella riga #1680. |
| [#1694](https://github.com/AtomicBot-ai/atomic-agent/pull/1694) | Setup share | Avviabile, rinviata per dimensione/adattamento | Avviabile, rinviata per suddivisione: primo delta 1.950 righe in 19 file, più quattro fix. Il fork ha solo parti riusate di known-provider-env e un setup-command diverso, non setup-import/redact-setup-config. Conflitti in setup-command, collect-setup, known-provider-env, redact-setup-config, setup-bundle-read, setup-import-parts e setup-import. Proposta: redazione/format bounded prima, export e poi import solo persona con trust MCP disarmato; nessun API/helper eseguibile o credenziale implicita. |
| [#1697](https://github.com/AtomicBot-ai/atomic-agent/pull/1697) | C4a | Rinviata per sicurezza | Indice scelto assente: protezione di stato/input e segreti prima di SQLite/embedding, scope chat, ownership, root canonica non sostituibile e limiti restano da riprogettare. I merge non hanno introdotto un indice sicuro. files-index-deferred passa. |
| [#1733](https://github.com/AtomicBot-ai/atomic-agent/pull/1733) | C1e | Rinviata per sicurezza | Ancora rinviata: prezzo cloud ignoto fuori dal tetto e conteggio figli di turni attivi nel registro non risolti da W5.3. subagent-deferred passa. #1819 limita Fusion senza attivare questo tool. |
| [#1756](https://github.com/AtomicBot-ai/atomic-agent/pull/1756) | C1 fan-out | Avviabile, rinviata per dimensione/adattamento | C1a-d sono su main: avviabile per audit, rinviata oltre cinque file specifici fra fanout-scope, approval-gate, worker-tool-policy, worker-runner, fusion-delegate e cleanup runtime. grantForTurn/clearTurnGrant esistono, ma non attestano quiet fan-out né la nota di comando rifiutato. Prima matrice B1 livelli 1-5, taint, revoca e nessun comando implicito; poi #1867. |
| [#1769](https://github.com/AtomicBot-ai/atomic-agent/pull/1769) | W19.1 | Port proposto, non unito | Port adattato proposto in #456, non unito: grammatica job senza cmd; parser/native/classifier, ownership e F49 verificati. #1792 rimane successivo. |
| [#1792](https://github.com/AtomicBot-ai/atomic-agent/pull/1792) | W19.1b | Bloccata da prerequisito preciso | Bloccata dal prerequisito #1769 non ancora su main (#456 aperta). until è assente: dopo il merge servono autorizzazione del comando, ownership, output/regex bounded e kill albero; separare dal TTY. |
| [#1819](https://github.com/AtomicBot-ai/atomic-agent/pull/1819) | C1 depth | Port parziale proposto, residuo rinviato | Solo rifiuto Fusion proposto in #459, non unito. Metadati della sessione attiva fidata, prefisso e stamp malformati rifiutati. Parte subagent resta bloccata da C1e; nessuna nuova eredità di permessi. |
| [#1825](https://github.com/AtomicBot-ai/atomic-agent/pull/1825) | W9.2 | Proposta preesistente, non su main | Proposta esistente nella PR fork #437, ancora aperta: source 78e4421a / commit fork 6bb09f7b4. Su main mancano project-path-rules e path-rule-sections. Non duplicata e non dichiarata importata; revisionare il contratto TUI per singolo turno già proposto. |
| [#1827](https://github.com/AtomicBot-ai/atomic-agent/pull/1827) | W6.2 | Avviabile, rinviata per dimensione/adattamento | Prerequisito #1817 su main, avviabile senza il pezzo MCP. Rinviata per adattamento di os-sandbox, ambiente cache, shell, runner attestato, verify e policy mount: il fork non rende già scrivibili le cache condivise, ma permette ancora home fra le workspaceRoots e reindirizza solo parte delle cache. Servono root/antenati non sostituibili, parità sandbox off e prove native macOS/Linux oltre a refusal Windows. MCP resta bloccato da B6b/#1630; non importarlo per dipendenza. |
| [#1834](https://github.com/AtomicBot-ai/atomic-agent/pull/1834) | W26 | Bloccata da prerequisito preciso | Bloccata dalla parte B7b3 external-llama/RPC sicura: /props autenticato e policy/egress/offline prima di spawn/probe, peer consentiti, rete autenticata/isolata e budget dell’intero gruppo. #1781 e identità Core sono presenti, non bastano per esporre RPC. |
| [#1855](https://github.com/AtomicBot-ai/atomic-agent/pull/1855) | W25.1 | Avviabile, rinviata per dimensione/adattamento | Avviabile, rinviata oltre cinque file specifici: agent-loop, step-inference/contract, hook engine, prompt assembly, bootstrap, compaction e runtime-session-hooks. ToolHookEngine attuale non implementa hook di sessione. Prima trust per contenuto, env/B1/egress, output bounded non fidato e Stop senza nuova autorizzazione; separare gli hook per eventi prima di autofix. |
| [#1861](https://github.com/AtomicBot-ai/atomic-agent/pull/1861) | W19.2 | Bloccata da prerequisito preciso | Bloccata da #1792/until e completamento W6/W7. Mancano input TTY rivalutati a ogni write/eof, ownership/output/cancel e refusal Safe Mode. Nessuna session grant può autorizzare programmi futuri invisibili. |
| [#1863](https://github.com/AtomicBot-ai/atomic-agent/pull/1863) | W22.2 | Avviabile, rinviata per dimensione/adattamento | Avviabile per progettazione, rinviata oltre cinque file specifici: inbound-handler/telegram-channel, session-state, step-executor, git-runner, confine-reads e guest-reads. Le difese dei lettori già disponibili non provano il canale guest completo. Prima identità ospite, sessione separata, no memoria/segreti/grant owner e scope canonico anche rev:path/junction; Linear rimane separato. |
| [#1867](https://github.com/AtomicBot-ai/atomic-agent/pull/1867) | C1 turn state | Bloccata da prerequisito preciso | Bloccata dalla sotto-wave #1756 e dal contratto turn-bound condiviso. FanoutScopeRegistry del fork ha grant/clear di turno ma non enterTurn/commandsRefusedInTurn; subagent.run assente. Non introdurre il secondo tool per risolvere un reset fra tool non entrambi presenti. |
| [#1877](https://github.com/AtomicBot-ai/atomic-agent/pull/1877) | W5.4 | Bloccata da prerequisito preciso | Basi #1794/#1829/#1849/#281 presenti, ma secret-ref-resolver/tool-secrets/placeholders assenti. Bloccata dal confine persona per risoluzione/helper/read/delete/refresh #260/#261, non dal vecchio perimetro. Progettare prima il consenso per valore/comando e le fonti protette; nessuna API secrets. |
| [#1887](https://github.com/AtomicBot-ai/atomic-agent/pull/1887) | W7.3 | Bloccata da prerequisito preciso | Bloccata da W7.2a/#1886 e audit B7b residuo. Egress-hold assente; merge B1 e runner non rendono completa una scansione di URL/script/redirect. Prima corpus argv/verify e intersezione projects.constraints; GET con dati rimane egress. |
| [#1901](https://github.com/AtomicBot-ai/atomic-agent/pull/1901) | W25.2 | Bloccata da prerequisito preciso | Bloccata dagli hook sicuri #1855. pr-autofix-tool/store assenti. Prima consenso persona per repo/branch/push esatti e a ogni tentativo, stato protetto dal child e log non fidati; nessun push o merge da commenti. |
| [#1905](https://github.com/AtomicBot-ai/atomic-agent/pull/1905) | W18.3 | Avviabile, rinviata per dimensione/adattamento | #334 è già su main, nessun perimetro vietato. Avviabile, rinviata oltre cinque file specifici tra registry OS, server pool/client/diagnostics, read-scope-targets, filter-disabled-tools, worker policy e grammars/schema. os.code.lsp assente. Separare lifecycle server con consenso/env/B1/egress, poi operazioni con scope/URI/output/input protection bounded e cancel. |
| [#1909](https://github.com/AtomicBot-ai/atomic-agent/pull/1909) | W30.2 | Esclusa: decisione del proprietario | Esclusa dalla decisione del proprietario su src/logbook. Nessun file dell’area toccato e nessuna cattura abilitata. |
| [#1910](https://github.com/AtomicBot-ai/atomic-agent/pull/1910) | W7.4 | Bloccata da prerequisito preciso | Bloccata da #1887. guard-rules/review assenti: reviewer deve restare sotto B1 deterministica, provider/egress/offline/Shield, con regole fidate e child protection. Richiesti deny/allow/timeout su GET/trusted shell/worker senza persona. |

## Wave con prerequisiti espliciti già uniti

La selezione controlla le righe primarie del triage con riferimenti espliciti alle PR del fork elencate nel brief o a W5.3. Le righe di riepilogo della medesima PR non aggiungono un secondo elemento. Sono incluse anche le wave già adattate: presenza di un trailer non equivale da sola a completezza. #323 e #326 sono state verificate unite tramite GitHub e le rispettive teste sono antenati di main; #307/#320/#334/#337/#339/#341/#351 sono merge del 1 dicembre nella storia main.

| PR upstream | Wave | Stato finale | Evidenza, prerequisito o proposta |
|---|---|---|---|
| [#1794](https://github.com/AtomicBot-ai/atomic-agent/pull/1794) | W5.1a | Già nel fork su main | Già su main: #307/#320 e shell-command-guard applicano one-shot credenziali e precedenza B1; W5.3 aggiunge il confine runtime, senza riaprire #260/#261. Restano i limiti #266. |
| [#1907](https://github.com/AtomicBot-ai/atomic-agent/pull/1907) | W12.1 | Già nel fork su main | Già su main: fork #326 unita, modello vision del turno e admission prima dei byte in runtime/vision-request e vision-text-main-parity; non equivale al consenso fallback locale B7a4. |
| [#1923](https://github.com/AtomicBot-ai/atomic-agent/pull/1923) | W5.4a | Bloccata da prerequisito preciso | W5.3 è su main, ma config-secrets-command/secret-ref-resolver del fork non esistono. Input nascosto e lista refs non risolvono il confine persona #260/#261; bloccata dalla base secrets sicura, non dal merge #351. Non aggiungere un comando segreti inattivo. |
| [#1930](https://github.com/AtomicBot-ai/atomic-agent/pull/1930) | W15.4a | Port parziale proposto, residuo rinviato | Solo launch POSIX/PowerShell proposto in #457; CMD rinviato per espansioni non verificate. Share/pair e cloudflared restano bloccati da W13.1/W13.2; #316/#320/#323 sono su main. |
| [#1931](https://github.com/AtomicBot-ai/atomic-agent/pull/1931) | W7.5a | Bloccata da prerequisito preciso | #323 è su main, ma manca W7.3/#1887. Conferma sempre-allow legata alla stessa richiesta/persona; one-shot credenziali/import/launch non persistibile e B1 superiore. Non confondere doppio tasto con prova di origine umana. |
| [#1933](https://github.com/AtomicBot-ai/atomic-agent/pull/1933) | W6.1b | Già nel fork su main | Già adattata nel fork: sandbox/seccomp-unix-block, os-sandbox-seccomp, seccomp-unix-block e os-sandbox-sockets tests; fd3 al runner/Git/verify, PID namespace conservato, CI bwrap x64/arm64. Non dichiara test nativi Linux rieseguiti su questo host Windows, né abilita MCP. |
| [#1939](https://github.com/AtomicBot-ai/atomic-agent/pull/1939) | W5.1c | Port proposto, non unito | Port proposto in #460: tutti i trasporti MCP importati disabilitati senza trust/approval/trustedReadOnlyTools e senza local. Solo stdio era già disabilitato su main; la PR non è ancora unita. |
| [#1942](https://github.com/AtomicBot-ai/atomic-agent/pull/1942) | W31.5b | Già nel fork su main | Già su main: tre sorgenti e split test INT nel port socket-error; soppressione del solo reset atteso con errori reali, proxy/egress e tassonomia del fork preservati. #316/#323 non richiedono un altro trasporto. |
| [#1945](https://github.com/AtomicBot-ai/atomic-agent/pull/1945) | W7.2b | Bloccata da prerequisito preciso | #307/#320 presenti; manca il port/adattamento verificato W7.2a/#1886. Conservare normalizzatore e matrice personale B1; prima differenziale PowerShell/UNC/Join-Path/argv/verify, non una sostituzione del parser. |
| [#1953](https://github.com/AtomicBot-ai/atomic-agent/pull/1953) | W4.3a | Già nel fork su main | Già su main: registered PID/start/executable, core-process-identity e port-reclaim tests. #337 è unita; identità ignota o riusata non autorizza kill. |
| [#1962](https://github.com/AtomicBot-ai/atomic-agent/pull/1962) | W15.4b | Port proposto, non unito | Port proposto in #458, dipende da #457. Picker solo operatore/TTY, nessuna installazione/login; sei rotte, identità, ambiente e revoca launch preservati. Non ancora su main. |
| [#1965](https://github.com/AtomicBot-ai/atomic-agent/pull/1965) | W15.3a | Già nel fork su main | Già su main: cli-install-hint/cli-launcher-failures e cli-child-env, con finite filter del fork e nessun login/update automatico. I merge #320/#323 non richiedono un secondo port. |
| [#1966](https://github.com/AtomicBot-ai/atomic-agent/pull/1966) | W12.2a | Bloccata da prerequisito preciso | #326 presente, ma manca W12.2/#1793 e consenso locale non delegabile B7a4. fallback-local-question-deferred e no-silent-local-fallback restano verdi: nessun cloud implicito per local-only, niente aggiramento prezzo/budget/pin. |
| [#1969](https://github.com/AtomicBot-ai/atomic-agent/pull/1969) | W14.3a | Già nel fork su main | Già su main secondo il port db18a448c e riconciliazione w143a-trash-followup; lookup/cache/picker/export/handoff conservano tombstone/birth/incognito e restore sotto lock. #341 unita: nessun nuovo blocco di perimetro. |
| [#1972](https://github.com/AtomicBot-ai/atomic-agent/pull/1972) | W8.1a | Port proposto, non unito | Port adattato proposto in #461: frame e callback taint per liste GitHub PR/issue. La parte worker è già coperta dal followTaint live del fork, verificato con fusion-taint e approval-gate-taint, e viene conservata invece del relay upstream a fine worker. Due fail-before sul main, poi 72 test verdi; nessuna modifica al runner C1 e C1e resta assente. |
| [#1973](https://github.com/AtomicBot-ai/atomic-agent/pull/1973) | W4.3c | Già nel fork su main | Già su main: core-record-read, llama-own-engine-state e foreign-401 tests, verifica prima del bearer e refresh sotto lock. #323/#337 unite, limiti del turno e errori chiusi preservati. |
| [#1975](https://github.com/AtomicBot-ai/atomic-agent/pull/1975) | W7.2c | Bloccata da prerequisito preciso | Bloccata da W7.2b/#1945, a sua volta dopo #1886. Conservare provenienza stdin/marcatore e B1 del fork; test nested shell/eval/archive reali prima del codice. |
| [#1977](https://github.com/AtomicBot-ai/atomic-agent/pull/1977) | W2.4 | Già nel fork su main | Già su main: runtime/health snapshot sotto lock e vocabolario chiuso; health pubblico senza attività/percorsi. Non usare liveness HTTP come identità del listener. |
| [#1991](https://github.com/AtomicBot-ai/atomic-agent/pull/1991) | W6.3 | Bloccata da prerequisito preciso | Bloccata dalla sotto-wave cache/root W6.2/#1827. Il fork ha già maschere Git e fd3 propri; prima root reali, hooksPath e parità sandbox off con prove OS native. Non sostituire i mount del fork con quelli upstream. |
| [#2001](https://github.com/AtomicBot-ai/atomic-agent/pull/2001) | W15.2a | Avviabile, rinviata per dimensione/adattamento | #1816/#307/#320/#323 presenti: avviabile per suddivisione, rinviata oltre cinque file specifici e 30 file sorgenti. Batch-scheduler, CLI run/ephemeral/schema/stdin, runtime, registry e Fusion condividono il contratto: isolare allowlist solo restrittiva, poi schema risposta e accounting; niente C1e implicito. |
| [#2007](https://github.com/AtomicBot-ai/atomic-agent/pull/2007) | W19.3 | Bloccata da prerequisito preciso | Bloccata da W19.2/#1861. Rotte shell-job assenti: ownership chat/job e scope anche contro launch token, revisione a ogni input e output masked/bounded prima di esporle. |
| [#2024](https://github.com/AtomicBot-ai/atomic-agent/pull/2024) | W25.1a | Bloccata da prerequisito preciso | #307/#320/#323 presenti, ma manca la base hook #1855. Nessun hook può approvare per la persona o riaprire il turno dopo Stop; FileChanged e nuovi eventi attendono trust/env/timeout/cancel della base. |
| [#2026](https://github.com/AtomicBot-ai/atomic-agent/pull/2026) | W15.5a | Bloccata da prerequisito preciso | Bloccata da W13.1a/raw-model sicuro. Sei rotte launch attuali rimangono il limite; nessun endpoint aggiunto dal nuovo picker e nessun owner inviato a porta non verificata. |
| [#2036](https://github.com/AtomicBot-ai/atomic-agent/pull/2036) | W28.2a | Bloccata da prerequisito preciso | #323 presente; manca #1889/W28.2 (scelta canonica operatore e transazione copia/rollback). Nessun move modelli nel daemon senza identità disco, input/state protection, cancel e prova di non uccidere Core estraneo. |
| [#2040](https://github.com/AtomicBot-ai/atomic-agent/pull/2040) | W19.4 | Bloccata da prerequisito preciso | Bloccata da W19.3/#2007. Nessun wake watcher persistente per guest/incognito; prima ownership, lock W2.1, output esterno bounded/framed, masker prima del taglio e revoca al reset. |
| [#2045](https://github.com/AtomicBot-ai/atomic-agent/pull/2045) | W23.2a | Bloccata da prerequisito preciso | #326 presente; mancano C4a sicura/#1697 e base OCR #1883. Non inviare/persistire pixel o testo prima di scope/mask/budget; LAN resta remota. |
| [#2047](https://github.com/AtomicBot-ai/atomic-agent/pull/2047) | W38.1 | Avviabile, rinviata per dimensione/adattamento | #320/#323 presenti: avviabile per progettazione, rinviata oltre cinque file specifici e 32 file sorgenti. Registry/class/resource, prompt/grammar, runtime, tool-search, Fusion e nuovo store app richiedono sottoserie bounded. Non fidarsi di HTML/JS del modello né alzare auto-threshold per il catalogo. |
| [#2054](https://github.com/AtomicBot-ai/atomic-agent/pull/2054) | W9.2a | Proposta preesistente, non su main | Port parziale già proposto nella PR #437, commit fork 6e5f2384f. Non è su main e non va duplicato. Il resto richiede #1825/W9.1b sicura e regole per patch/modelli locali senza allentare B1 o modificare il prefisso stabile. |
| [#2069](https://github.com/AtomicBot-ai/atomic-agent/pull/2069) | W7.2d | Bloccata da prerequisito preciso | Bloccata da W7.2c/#1975; #307/#316/#320/#323 presenti. Soglia solo più stretta e forme ignote prudenti, inventari owner/launch e HTTP/verify prima del dispatch; nessuna approvazione da scansione parziale. |
| [#2072](https://github.com/AtomicBot-ai/atomic-agent/pull/2072) | W5.4c | Bloccata da prerequisito preciso | Bloccata da W5.4b/#2102 e confine persona #260/#261. I merge #307/#316/#320 non autorizzano risoluzione segreti, né secret come eseguibile o leak in preview/errori/trace. |
| [#2090](https://github.com/AtomicBot-ai/atomic-agent/pull/2090) | W22.1d | Bloccata da prerequisito preciso | #316/#320 presenti; manca W22.1c e la catena Linear attiva sicura. linear-activation-held passa: nessun listener/dispatcher abilitato. Credenziali e attivazione restano solo persona con rollback e endpoint verificato. |
| [#2099](https://github.com/AtomicBot-ai/atomic-agent/pull/2099) | W12.2c | Bloccata da prerequisito preciso | Bloccata da W12.2b/#2003 e prima da #1793/B7a4. #326 non abilita escalation cloud da testo esterno; prezzo noto, budget totale, pin, policy e Shield su ogni salto. |
| [#2102](https://github.com/AtomicBot-ai/atomic-agent/pull/2102) | W5.4b | Bloccata da prerequisito preciso | Bloccata da W5.4a/#1923 e confine persona #260/#261. Nessuna route-secrets nel fork: Vault/helper richiedono consenso prima di read/save/refresh, inventario masker e limiti byte/tempo/egress/offline. |
| [#2105](https://github.com/AtomicBot-ai/atomic-agent/pull/2105) | W7.3a | Bloccata da prerequisito preciso | Bloccata da #1887 e W7.2d/#2069. Host store deve essere protetto dal child; consenso host non amplia B1/projects.constraints. Riesaminare config Git effettiva, pushURL/submodule/redirect e non riportare URL segrete. |
| [#2107](https://github.com/AtomicBot-ai/atomic-agent/pull/2107) | W19.6 | Bloccata da prerequisito preciso | Bloccata da W19.5/#2061 e dall’intera catena TTY. Origine umana indipendente dal bearer, job/chat/categoria vincolati e valore fuori da history/trace/SSE; nessuna API password dal solo merge W5.3. |

## Censimento aggiornato e discrepanza delle 86

Le 115 PR della sezione storica sono effettivamente 115 numeri distinti. Il rapporto della notte 2 le distribuiva in 49 «già nel fork», 6 pianificate, 1 rinviata e 59 «bloccate dai perimetri». Il numero 86 (=115−29) del quadro iniziale non è pertanto un censimento indipendente di 86 port integrali su main. #1939 è un controesempio concreto: prima di questa tornata solo stdio era disabilitato e le scelte di fiducia restavano importate. Le 29 rimangono il perimetro richiesto, mentre le wave aggiuntive sono censite separatamente. La rettifica dei vecchi vincoli non promuove automaticamente tutte le altre PR a importate.

| Stato nel riesame esplicito | PR |
|---|---:|
| Avviabile, rinviata per dimensione/adattamento | 12 |
| Bloccata da prerequisito preciso | 27 |
| Esclusa: decisione del proprietario | 1 |
| Già nel fork su main | 9 |
| Port parziale proposto, residuo rinviato | 2 |
| Port proposto, non unito | 4 |
| Proposta preesistente, non su main | 2 |
| Rinviata per sicurezza | 7 |
| **Totale riesaminato** | **64** |

Il [ledger completo](upstream-import-2026-12-07-ledger.json) conserva una sola coda per ciascuna delle 353 PR del censimento storico, più la nuova #2259 (354 totali). Si parte dalle liste disgiunte della notte 2, si acquisiscono le decisioni già integrate per #1600/#1622/#1675/#1703, poi si sostituiscono le 64 decisioni qui sopra. Le altre code sono marcate esplicitamente «non riesaminata»: questo è un conteggio operativo aggiornato, non una certificazione di equivalenza di tutte le 354 PR. Nessun elemento resta bloccato per una PR del fork creduta aperta. I commit diretti non sono PR e restano nella metrica Git corrente di 811 sorgenti.

| Stato della coda completa | PR |
|---|---:|
| Avviabile, rinviata per dimensione/adattamento | 12 |
| Bloccata da prerequisito preciso | 27 |
| Esclusa: decisione del proprietario | 1 |
| Già nel fork (censimento storico) | 167 |
| Già nel fork su main | 9 |
| Pianificata: non riesaminata in questa tornata | 70 |
| Port parziale proposto, residuo rinviato | 2 |
| Port proposto, non unito | 4 |
| Proposta preesistente, non su main | 2 |
| Rinviata per sicurezza | 7 |
| Rinviata: decisione già documentata su main | 3 |
| Rinviata: nota storica non riesaminata | 35 |
| Valutazione ordinaria: ex perimetro non riesaminato | 14 |
| Da valutare: nuova osservazione live | 1 |
| **Totale** | **354** |

Riproduzione del conteggio: leggere il JSON, contare `state`, verificare 354 numeri unici; per il riesame usare le 64 righe delle due tabelle precedenti. Il ledger registra la base documentale o gli SHA sorgenti per ogni decisione riesaminata. Le righe del triage modificate sono solo quelle delle PR riesaminate.

## Verifiche e limiti

Le descrizioni delle singole PR citano ogni vincolo di sicurezza e il relativo test. Tutti i nuovi test sono classificati come file interi nel gate Windows; nessun test è stato saltato, disattivato o messo in quarantena da questa attività. I filtri `-t` sono usati solo per la dimostrazione rossa; i controlli verdi eseguono le suite intere. Non sono stati aggiunti test di tempo assoluto. Non sono state eseguite qui prove native macOS/Linux: quando richieste dalla wave, rimangono un requisito per riaprirla, non un risultato dedotto da unit test Windows.

| Proposta | Fail-before | Verifica verde mirata |
|---|---|---|
| #456/#1769 | 1 fallimento su main, job senza cmd rifiutato dalla grammatica | 466 test; root array, parser/native/schema/classifier, ownership e F49. |
| #457/#1930 | 4 falliti e 1 passato su main | 73 test launch, inclusi processi reali. |
| #458/#1962 | 5 falliti e 1 passato su main esatto; 4 falliti e 1 passato sul solo prerequisito prima del caso identità | 79 test launch, inclusi processi reali. Sei errori readonly della fixture corretti, senza nuovo debito. |
| #459/#1819 | 7 falliti e 4 passati su main | 244 test mirati, 135 su budget/policy/taint/cancel, 45 nel rerun catalogo+manifest dopo la prova del callback fidato. I gruppi si sovrappongono e non vanno sommati come test unici. |
| #461/#1972 | 2 fallimenti comportamentali su main | 72 test: nonce frame GitHub, taint sessione, followTaint padre/worker, hold e cleanup; nessun nuovo runner. |
| #460/#1939 | 3 fallimenti comportamentali su main dopo correzione delle fixture ai trasporti validi | 62 test import/MCP, ripetuti su `e802ab791`. |

Sul main esatto `52200c132` sono inoltre passati 63 test in 12 file: `next-step-endpoint-deferred`, `manual-approval-rule-deferred`, `a2a-deferred`, `import-facts-deferred`, `secrets-api-deferred`, `files-index-deferred`, `fallback-local-question-deferred`, `no-silent-local-fallback.integration`, `linear-activation-held`, `b6b-mcp-sandbox-deferred`, `subagent-deferred` e manifest Windows. Dimostrano che le superfici restano assenti, non che un candidato upstream sia stato reso sicuro dal runner. I vecchi audit avversariali non sono stati ristampati come nuove esecuzioni su un candidato completo.

### Lint

`npm run lint` passato prima di ogni PR di codice e della rettifica. Anche il rapporto finale ha superato il controllo sulla propria base.

### Import

`npm run imports:check` passato prima di ogni PR; nessun nuovo ciclo o eccezione.

### Tipi dei test

`npm run typecheck:tests` passato senza nuovi errori rispetto ai 659 diagnostici di debito. Nessuna allowance aggiunta. Il controllo è stato ripetuto dopo la correzione della fixture, la prova di composizione e il rebase W5.1c.

### Documenti

`npm run docs:check` passato prima di ogni PR. Il rapporto, i due ledger JSON e le sole righe triage riesaminate hanno superato lo stesso gate prima della pubblicazione.

### Vitest e gate Windows del rapporto

`npx vitest run scripts/upstream-import-status.test.ts scripts/run-windows-core-tests.test.ts`: 2 file, 10 test passati, nessuno saltato. Il rapporto non modifica produzione o classificazione dei test. Le classificazioni nuove appartengono alle rispettive proposte di codice, non a questo branch documentale.

## Prossimo ordine di lavoro

Revisionare prima i port restrittivi e i piccoli prerequisiti proposti. Dopo #456, W19 continua con #1792 e solo dopo con #1861. W7 richiede prima il differenziale #1886, poi #1887 e #1910; la sola unione #307/#320 non chiude #266. W25 richiede hook #1855 prima di #1901. W6.2 richiede prove native e nessun pezzo MCP accidentale. Per W5.4 e W12.2 risolvere prima i confini persona/consenso ancora assenti; non forzare i rinvii storici. W18.3 e W22.2 devono essere suddivise preservando input protection e scope del fork. Le cinque B richiedono le suddivisioni indicate, con #1680/#1691 insieme. Revisionare #437 esistente per le regole del turno prima di crearne un altro port.
