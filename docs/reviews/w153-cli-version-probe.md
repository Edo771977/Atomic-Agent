# W15.3: probe della versione delle CLI subscription

Status: current
Owner: docs/reviews/

Prima slice della prenotazione #233, avviata soltanto dopo il merge #351 `57eebabc70afe3e45b37de3074aebcb44df86a3d`. #1965 e #1970 restano PR successive separate. Nessuna chiamata a Claude o a modelli reali.

## Provenienza e test prima del codice

| Sorgente upstream #1904 | Commit del fork | Contenuto |
| --- | --- | --- |
| `6469e337f18067ea492055c96fe89b24ef3bd1ca` | `54e961525` | Probe iniziale, avviso locale, stato e tag booleano fisso. |
| `0c804c64c5d9b8c1441694736e8757bbc55b1b50` | `5c6c421b3` | Rimuove il minimo Windows separato; conserva il consiglio Git Bash. |

Entrambi sono `cherry-pick -x`, con autore upstream e committer noreply. Il range `3a4bb1e90c207fdc068ffcbe9d12f20da663deeb^1..^2` contiene esattamente questi due sorgenti. Nessun merge upstream è stato importato.

Prima del port, `version-preflight-boundaries.test.ts` ha osservato sette fallimenti su main: probe assente, cancellazione iniziale/durante attesa ignorata, offline durante attesa ignorato, observer mai chiamato e metadati outdated assenti. Commit dei test `83b8f79af`. Le fixture dello stream sono envelope inerti validi. Le asserzioni di stato sono poi allineate alla forma opzionale upstream `{minimum, message}`, conservando lo stato di login.

Dopo i due sorgenti e prima degli adattamenti, le due nuove suite hanno osservato **9 FAIL / 2 PASS**: cinque confini di dispatch/stato e quattro difetti del probe (nessun AbortSignal, cap ampliabile a 60 s, cache condivisa tra cwd/piattaforme diverse, identità dell'adapter omessa). I test del secondo gruppo sono nel commit `a84bfd307`, prima del codice. Il primo controllo del gruppo completo ha inoltre individuato un test `plan_required` trascinato dal contesto del conflitto: non è una modifica di #1904 ed è stato escluso dall'adattamento, senza cambiare la tassonomia del fork.

## Adattamenti e limiti

Il probe usa soltanto `--version`, senza prompt, extraArgs, login o refresh. Passa `subscriptionCli` al runner esistente; il filtro finito continua a escludere owner, token launch e credenziali degli altri provider, mantenendo CLAUDE_CONFIG_DIR, CODEX_HOME, CA e rinunce alla telemetria. Il token OAuth della seat Claude passa soltanto al proprio adapter. Non vengono modificati serve, secret store, shell/verify o session-search.

Il deadline condiviso non supera 3 s e annulla il runner quando scade. Un singolo chiamante può annullare la propria attesa senza annullare quella di altri. Offline e cancellazione sono ricontrollati prima del dispatch; il ramo con schema su file ricontrolla anche dopo la scrittura. Un observer che lancia non rende fatale l'avviso. Lo stato confronta il core numerico di una versione con suffisso prerelease.

Dopo i gate verdi del primo candidato, main è avanzata a `5fbd35727`, includendo #399 e la classificazione `plan_required` prima assente. Il conflitto nei test dei tag conserva entrambe le coperture. Una nuova regressione ha osservato **1 FAIL / 14 PASS**: il rifiuto atteso veniva prefissato con consiglio sulla versione. Il guard upstream per quel tipo viene ora ripristinato sulla base che lo supporta; classificazione e soppressione dei rifiuti personali restano di main.

La cache diagnostica è un'eccezione di durata processo già prevista dai sorgenti, distinta dalle credenziali: chiave CLI/binario/cwd/piattaforma, valori normalizzati e nessun output grezzo. Dopo un aggiornamento del binario si riavvia l'agente. Un probe lento dà versione sconosciuta, senza qualificare un backend come disponibile né cambiare modello/provider. I runner conservano le barriere runtime di #351; la CLI continua ad avere i permessi filesystem dell'utente, limite preesistente.

## Verifiche

La prima review Codex indipendente su `0a5ccf1c3` ha trovato un P2 nella continuazione asincrona dello stream: tra il controllo nel preflight e la ripresa del chiamante può eseguirsi un altro microtask. Il commit test `8d649d233` ha riprodotto **2 FAIL / 7 PASS**, per cancellazione e offline già attivi al dispatch. `e8a6dc3cd` ricontrolla immediatamente dopo l'await: **9/9 PASS**. La review ha verificato autonomamente 81 test in sei file e non ha trovato altri rilievi sul primo SHA. Main successiva è integrata prima del verdetto finale.

Primo controllo mirato Windows: **785 PASS**, 25 file, comprendendo subscription CLI, tag, status TUI e manifest Windows. Ogni nuovo file di test è classificato whole-file critical nel manifest. Nessuna nuova quarantena o deroga ai tipi.

Gate finali, review Codex indipendente e CI Windows/Linux saranno riportati nella PR e in #233 con lo SHA verificato. Questa nota non dichiara anticipatamente il merge della slice.
