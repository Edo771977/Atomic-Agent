# Import upstream dell'8 dicembre 2026 — notte 4

Status: current
Owner: docs/reviews/

> Aggiornamento decisionale del 7 dicembre 2026 (notte 5): le precedenti esclusioni di mentions, logbook e imap-mail riportate in questo snapshot storico sono revocate. Restano i prerequisiti tecnici; per lo stato corrente vedi [triage](../user/upstream-2026-11-triage.md) e [ledger notte 5](upstream-import-2026-12-09-ledger.json).

## Esito e perimetro

Verifiche eseguite il 7 dicembre 2026 (Europe/Rome); il nome del rapporto dell'8 dicembre segue la destinazione richiesta per notte 4. Sei PR di codice aperte, nessuna unita da questa attività. Le due sotto-wave richieste sono #1694 redazione/formato e #1623 visibilità MCP: entrambe 1/3 e senza dipendenze fra loro. #1792/until è proposta completa nel perimetro senza TTY. #1569, #1766 e #1947 portano soltanto residui verificati, conservando i precedenti adattamenti.

La partenza da `3ce9e8424` è stata autorizzata esplicitamente mentre #465 era ancora aperta. #465 è poi arrivata su main b41d2bb24; #458 è stata integrata tramite #468 su main `579becf2d`. Ogni PR ha eseguito fetch/merge di origin/main prima dell'apertura e tutti i branch sono stati poi aggiornati all'ultimo main. I file riservati non hanno modifiche proprie della notte 4; le variazioni di #465/#468 entrano soltanto dal merge main. #437 e le aree imap-mail/telephony/mentions/logbook restano escluse dai port.

Il [ledger aggiornato](upstream-import-2026-12-08-ledger.json) è uno snapshot di 354 PR; il ledger del 7 dicembre resta il riferimento iniziale. Si riesaminano tutte le 70 pianificate, 14 ordinarie e 35 storiche, più tutte le 42 sorgenti A attualmente pulite. Gli altri stati storici non diventano una nuova certificazione di equivalenza.

## Stato Git prima e dopo

I confronti prima/dopo fissano lo stesso riferimento upstream per ciascuna coppia. Le proposte aperte non sono conteggiate come già unite. Un port parziale può lasciare invariata la metrica per interi commit sorgente.

| Upstream | Fase/fork | Totale | Identiche | Presenti | Pulite | Conflitti |
|---|---|---:|---:|---:|---:|---:|
| `6a041d188` | prima, `3ce9e8424` | 811 | 119 | 17 | 42 | 633 |
| `6a041d188` | dopo, `579becf2d` | 811 | 119 | 17 | 42 | 633 |
| `4557b66eb` | prima, `3ce9e8424` | 1005 | 119 | 18 | 66 | 802 |
| `4557b66eb` | dopo, `579becf2d` | 1005 | 119 | 18 | 66 | 802 |

Risultati con dettaglio per area: [status JSON](upstream-import-2026-12-08-status.json). Riproduzione, con gli SHA completi del JSON:

```powershell
npm run --silent upstream:status -- --fork-ref 3ce9e8424 --upstream-ref 6a041d188
npm run --silent upstream:status -- --fork-ref 579becf2d --upstream-ref 6a041d188
npm run --silent upstream:status -- --fork-ref 3ce9e8424 --upstream-ref 4557b66eb
npm run --silent upstream:status -- --fork-ref 579becf2d --upstream-ref 4557b66eb
```

## PR aperte e ordine consigliato

Tutte indipendenti; l'ordine è pratico per la revisione, non una catena tecnica. Questo rapporto documenta proposte, non import già su main.

| Ordine | PR fork | Livello | Upstream | Perimetro | Dipendenze |
|---:|---|---|---|---|---|
| 1 | [#471](https://github.com/Edo771977/Atomic-Agent/pull/471) | [normale] | [#1766](https://github.com/AtomicBot-ai/atomic-agent/pull/1766) | Nota profili Fusion; nessuna promessa subagent.run | Nessuna PR aperta |
| 2 | [#466](https://github.com/Edo771977/Atomic-Agent/pull/466) | [sicurezza] | [#1569](https://github.com/AtomicBot-ai/atomic-agent/pull/1569) | Flush SSE generico; elicitation MCP ancora rinviata | Nessuna PR aperta |
| 3 | [#470](https://github.com/Edo771977/Atomic-Agent/pull/470) | [sicurezza] | [#1623](https://github.com/AtomicBot-ai/atomic-agent/pull/1623) | Sotto-wave 1/3: sola visibilità model/app al discovery | Nessuna PR aperta |
| 4 | [#472](https://github.com/Edo771977/Atomic-Agent/pull/472) | [sicurezza] | [#1947](https://github.com/AtomicBot-ai/atomic-agent/pull/1947) | Residuo: ridurre i report ripetuti vuoti, trace/eventi invariati | Nessuna PR aperta |
| 5 | [#469](https://github.com/Edo771977/Atomic-Agent/pull/469) | [sicurezza] | [#1694](https://github.com/AtomicBot-ai/atomic-agent/pull/1694) | Sotto-wave 1/3: redazione/formato, senza export o import | Nessuna PR aperta |
| 6 | [#467](https://github.com/Edo771977/Atomic-Agent/pull/467) | [sicurezza] | [#1792](https://github.com/AtomicBot-ai/atomic-agent/pull/1792) | Until bounded, ownership e runner attestato, nessun TTY | Nessuna PR aperta |
| 7 | Questo rapporto | [doc/test] | Censimento A–F | Ledger, prove e note triage | Nessuna dipendenza di codice |

Le note triage delle proposte e delle righe immediatamente adiacenti restano ai rispettivi branch; lo stato completo di ogni voce è nel ledger e nelle tabelle qui sotto. Questo evita conflitti documentali fra PR indipendenti.

Verificati con `git merge-tree --write-tree` tutti i sette branch contro main e tutte le 21 coppie fra proposte e rapporto: **28 controlli senza conflitti**. Ogni branch contiene main 579becf2d. Nessuna PR è stata unita per eseguire questa verifica.

Ogni proposta contiene un solo commit di import per PR upstream; i merge di main sono separati. Le selezioni parziali nominano le parti omesse. Il cherry-pick completo until conserva tutti e cinque i trailer sorgente; il piccolo fix SSE conserva il suo trailer. Autore/committer delle modifiche pubblicate usano noreply. Non sono stati pubblicati release, binari, dipendenze, install hook o nuovi servizi.

## Passo 0: correzioni del ledger

- #2097 non è interamente mancante: `d0b57fc70` (catalogo statico W28.3a) è antenato di main e corrisponde alla #450, verificata unita. `04aba0c85` della #449 riguarda Telegram/#2048. #454 corregge il seguito catalogo; config per modello, metadata HF e applicazione restano separati.
- #1746 è già nel fork tramite trailer #222 e adattamenti `storedProviderFileEntry`/`storedEntryAtBaseUrl`; non basta il risultato negativo di git cherry per dichiararla assente.
- #1886 è già su main tramite #409: le famiglie testuali residue di #266 non cancellano il port W7.2a presente.
- #1660 e la documentazione env sandbox sono già presenti pur risultando ancora applicabili come patch. Sono prove che «pulito» non significa «mancante».
- #1769/#1939/#1972 sono già unite; #1930 e il rifiuto Fusion di #1819 arrivano da #465. #1962 contiene un port parziale launch/picker ora integrato tramite #458/#468. I residui share/pair e subagent rimangono separati.
- #1570 è la rigenerazione/versioni W16.2, distinta dal seguito conversation.history W16.1; #1630 è MCP sandbox B6b, distinta dai richiami alle difese socket/PID W6. Si usano le righe primarie, non le PR citate nella motivazione di un'altra riga.
- La coda A passa dai 43 puliti della notte 3 ai 42 sulla base richiesta; sul medesimo upstream i conflitti sono ora 633. Il rapporto usa la misurazione corrente, non ricicla il vecchio conteggio.

## A — tutte le sorgenti pulite correnti

42 commit sorgente, non 42 feature PR. #2259 ricade in F anche se pulita; commit diretti di release non ricevono un numero PR inventato. I test/metadata di feature ancora assenti non sono portati da soli per far diminuire il conteggio.

| SHA upstream | PR | Stato finale | Evidenza/motivo |
|---|---|---|---|
| `4ac920e76a` | [#1563](https://github.com/AtomicBot-ai/atomic-agent/pull/1563) | Rinviata | Il blocco del picker TUI dipende dalla stessa classificazione server esterno #1562; una URL configurata non attesta il listener che serve l'inferenza. Prova: `src/runtime/composition/external-llama-deferred.test.ts`, `src/tui/composer-switch/composer-engine-rows.ts`. |
| `cb16265b4a` | [#1573](https://github.com/AtomicBot-ai/atomic-agent/pull/1573) | Rinviata | Monid hub resta assente: il marchio non può selezionare un'origine estranea. Manca binding all'origine ufficiale nel flusso di sign-in e protezione delle sue credenziali. Prova: `src/integrations/monid-hub-deferred.test.ts`. |
| `f72e0a3844` | [#1576](https://github.com/AtomicBot-ai/atomic-agent/pull/1576) | Rinviata | Domanda fallback e persistenza consenso restano assenti. W5.3 non rende umano un bearer owner ereditato né protegge una decisione persistente dall'autorità sbagliata. Prova: `src/http/fallback-local-question-deferred.test.ts`. |
| `d093ba6a44` | [#1661](https://github.com/AtomicBot-ai/atomic-agent/pull/1661) | Bloccata | Review dei fatti dipende da C3a/C3b ancora assenti; selezione iniziale totale e Invio possono approvare righe mai mostrate. Manca review esplicita bounded della persona prima del salvataggio. Prova: `src/tui/import/facts-review-deferred.test.ts`, `src/import/facts-extraction-deferred.test.ts`. |
| `fd277ef729` | [#1624](https://github.com/AtomicBot-ai/atomic-agent/pull/1624) | Bloccata | La route di regole manuali resta assente: serve provenienza persona non delegabile prima della scrittura persistente. B1 e runner W5.3 non rendono umano un bearer owner ereditato. Prova: `src/http/manual-approval-rule-deferred.test.ts`, `src/http/route-table.ts`. |
| `348ae04fdf` | [#1639](https://github.com/AtomicBot-ai/atomic-agent/pull/1639) | Bloccata | Bridge Hermes richiede trust della persona vincolato a path/hash e riconferma dopo modifiche; CLI-only trust e shim sostituibile non sono risolti dal runner W5.3. Prova: `src/import/hermes/b6a-hermes-bridge-deferred.test.ts`, `docs/reviews/b6a-hermes-bridge.md`. |
| `8e0c95796a` | [#1660](https://github.com/AtomicBot-ai/atomic-agent/pull/1660) | Già nel fork | /runmode è già nella pagina iniziale, dopo /model, con il comando che apre lo switch. Nessun secondo port del commit 8e0c95796a. Prova: `src/tui/chat/splash-fit.ts`, `src/tui/chat/splash-fit.test.ts`. |
| `e0d2d6dfc6` | [#1661](https://github.com/AtomicBot-ai/atomic-agent/pull/1661) | Bloccata | Review dei fatti dipende da C3a/C3b ancora assenti; selezione iniziale totale e Invio possono approvare righe mai mostrate. Manca review esplicita bounded della persona prima del salvataggio. Prova: `src/tui/import/facts-review-deferred.test.ts`, `src/import/facts-extraction-deferred.test.ts`. |
| `89aecbec04` | [#1670](https://github.com/AtomicBot-ai/atomic-agent/pull/1670) | Bloccata | Lo schermo informativo dipende da estrazione e review fatti C3a/C3b/C3c ancora assenti; non mostrare un flusso non disponibile. Prova: `src/tui/onboarding/chat-export-hint-deferred.test.tsx`, `src/import/facts-extraction-deferred.test.ts`. |
| `44b9ddd2e3` | [#1675](https://github.com/AtomicBot-ai/atomic-agent/pull/1675) | Rinviata | Decisione #447 già su main: backend di cattura e input Windows/Linux richiedono permessi reali e conformance per piattaforma. Non abilitare dal solo cherry-pick pulito. Prova: `docs/user/upstream-2026-11-triage.md`. |
| `8707933cd1` | [#1679](https://github.com/AtomicBot-ai/atomic-agent/pull/1679) | Rinviata | Sotto-wave non scelta: hand-back umano non equivale a approval auto/salvata; servono gate persona, restart/cancel e conservazione profilo/tab/scope. Le due sotto-wave più piccole scelte sono #1694 e #1623. Prova: `src/approval/approval-gate.ts`, `src/tools/browser/README.md`. |
| `ad4080f058` | [#1688](https://github.com/AtomicBot-ai/atomic-agent/pull/1688) | Rinviata | TUI account Composio dipende dal backend protetto #1687; non introdurre lo schermo in assenza del confine credenziali/prefisso. Prova: `src/cli/composio-accounts-deferred.test.ts`, `src/prompt/composio-accounts-deferred.test.ts`. |
| `046e038228` | [#1703](https://github.com/AtomicBot-ai/atomic-agent/pull/1703) | Rinviata | Decisione del proprietario #448 già su main: versioni supportate, canali e policy release del fork ancora da decidere; non cambiare Scoop/winget o pubblicazione. Prova: `.github/workflows/release.yml`, `docs/user/upstream-2026-11-triage.md`. |
| `58ced8698d` | [#1704](https://github.com/AtomicBot-ai/atomic-agent/pull/1704) | Rinviata | Telephony esclusa dal proprietario. Adapter Twilio non riattivato; gate chiamata/offline/child e scrubbing Basic restano requisiti. Prova: `src/http/b5c-twilio-deferred.test.ts`. |
| `262c5d6522` | [#1733](https://github.com/AtomicBot-ai/atomic-agent/pull/1733) | Bloccata | C1e resta assente: cloud senza prezzo fuori dal tetto e conteggi figli attivi espulsi dal ledger. Hook alias e refactor runner non risolvono i due vincoli. Prova: `src/tools/subagent-deferred.test.ts`, `docs/reviews/c1e-subagent-run.md`. |
| `43ed53606c` | [#1733](https://github.com/AtomicBot-ai/atomic-agent/pull/1733) | Bloccata | C1e resta assente: cloud senza prezzo fuori dal tetto e conteggi figli attivi espulsi dal ledger. Hook alias e refactor runner non risolvono i due vincoli. Prova: `src/tools/subagent-deferred.test.ts`, `docs/reviews/c1e-subagent-run.md`. |
| `eb55ac178e` | [#1569](https://github.com/AtomicBot-ai/atomic-agent/pull/1569) | Port parziale proposto | #466 importa soltanto il flush delle intestazioni SSE generiche, non elicitation. Il broker MCP resta rinviato: correlazione chiamata/chat, presenter filtrati e scadenza remote/serve ancora necessari. Prova: `src/http/request-context.ts`, `src/http/mcp-elicitation-deferred.test.ts`. |
| `3296004ef0` | [#1612](https://github.com/AtomicBot-ai/atomic-agent/pull/1612) | Già nel fork | Le variabili sandbox sono già documentate con policy del fork più stretta: consenso network per comando, seccomp Unix e refusal Windows. Il testo upstream che promette loopback sempre disponibile non va sovrapposto. Prova: `src/config/env-settings.ts`. |
| `1fb57d01aa` | [#1623](https://github.com/AtomicBot-ai/atomic-agent/pull/1623) | Port parziale proposto | #470: sotto-wave 1/3, solo visibilità model/app al discovery. HTML/fetch/trasporto e renderer restano rinviati alle wave 2/3 e 3/3. Prova: `src/mcp/mcp-client.ts`, `src/mcp/mcp-app-visibility.ts`. |
| `7b38db07fe` | [#1702](https://github.com/AtomicBot-ai/atomic-agent/pull/1702) | Rinviata | Area imap-mail esclusa dal proprietario; la catena con #1719 resta non abilitata. Prova: `src/tasks/b5a-imap-deferred.test.ts`. |
| `5fa2a2dec6` | [#1708](https://github.com/AtomicBot-ai/atomic-agent/pull/1708) | Bloccata | Resta assente il restore esteso: scope e metadata dei merge, memory-disabled e consenso non delegabile non sono aggiunti dal runner W5.3. Prova: `src/http/memory-housekeeping-deferred.test.ts`. |
| `eb811a1301` | [#1745](https://github.com/AtomicBot-ai/atomic-agent/pull/1745) | Bloccata | Le parti di routing pin del fork non autorizzano il probe/label esterno; manca B7b3 con endpoint effettivo, autenticazione, policy e attribuzione della richiesta. Prova: `src/agent/agent-loop.ts`, `src/runtime/composition/external-llama-deferred.test.ts`. |
| `70d4dca36f` | [#1746](https://github.com/AtomicBot-ai/atomic-agent/pull/1746) | Già nel fork | Due trailer #222 e equivalenza degli adattamenti: storedProviderFileEntry non risolve chiavi ambientali, storedEntryAtBaseUrl rivaluta l'origine; #241 estende il vincolo alle chiavi native. Prova: `src/tui/providers/stored-provider-entry.ts`, `src/tui/providers/stored-provider-entry.test.ts`, `src/tui/providers/providers-wizard-target.ts`. |
| `3144ea3145` | Commit diretto | Rinviata | Commit diretto release/build: richiede politica artefatti/distribuzione del fork, nessuna pubblicazione automatica. Prova: `.github/workflows/release.yml`. |
| `315d8b53c9` | Commit diretto | Rinviata | Commit diretto release/build: richiede politica artefatti/distribuzione del fork, nessuna pubblicazione automatica. Prova: `.github/workflows/release.yml`. |
| `ece2b0a0e7` | [#1834](https://github.com/AtomicBot-ai/atomic-agent/pull/1834) | Bloccata | RPC dipende da B7b3, peer consentiti, binari attestati e rete autenticata/isolata; il solo allargamento del checker import non è un feature port utile. Prova: `src/runtime/composition/external-llama-deferred.test.ts`. |
| `cd935c761a` | [#1821](https://github.com/AtomicBot-ai/atomic-agent/pull/1821) | Rinviata | Il bridge host per widget live resta assente. #2081 ha portato solo diagnostica compile-only; testo descrittivo non autorizza un renderer o fetch. Prova: `src/tools/canvas/canvas-render.ts`, `docs/reviews/w182a-canvas-check.md`. |
| `fc15acf31d` | [#1882](https://github.com/AtomicBot-ai/atomic-agent/pull/1882) | Rinviata | Il fork resta su Core 0.18.6. Il salto 0.24.10 richiede artefatti/hash, matrice piattaforme e compatibilità sessioni/rollback; nessun binario o pin aggiornato come scorciatoia. Prova: `src/local-llm/core/core-state.ts`, `src/local-llm/core/core-contract.test.ts`. |
| `b3adea58e5` | [#1792](https://github.com/AtomicBot-ai/atomic-agent/pull/1792) | Port proposto | #467: until bounded, approvazione comando, ownership, output/regex limitati, kill albero e nessun TTY; #456 è già su main. Prova: `src/tools/os/shell/shell.ts`, `src/tools/os/shell/shell-job-watch.ts`. |
| `33568e1e71` | [#1792](https://github.com/AtomicBot-ai/atomic-agent/pull/1792) | Port proposto | #467: until bounded, approvazione comando, ownership, output/regex limitati, kill albero e nessun TTY; #456 è già su main. Prova: `src/tools/os/shell/shell.ts`, `src/tools/os/shell/shell-job-watch.ts`. |
| `7ce42118ed` | [#1863](https://github.com/AtomicBot-ai/atomic-agent/pull/1863) | Rinviata | Prima sotto-wave guest non scelta: occorrono identità ospite attestata, sessione separata, niente memoria/segreti/grant owner e scope canonico anche git rev:path/junction. Il solo allargamento del checker import non implementa il contratto; nessun canale guest abilitato. Prova: `src/channels/telegram/README.md`, `docs/reviews/upstream-import-2026-12-07.md`. |
| `5a9f2c2423` | [#1877](https://github.com/AtomicBot-ai/atomic-agent/pull/1877) | Bloccata | Secret references/helper richiedono il confine persona per read/save/refresh e inventari condivisi; ATOMIC_AGENT_SECRET_KEY da sola non abilita la fonte. Nessuna API secrets. Prova: `src/http/secrets-api-deferred.test.ts`. |
| `4e7077375b` | [#1889](https://github.com/AtomicBot-ai/atomic-agent/pull/1889) | Bloccata | Mancano move modelli e transazione canonica con rollback, stop dei soli processi attestati e confine operatore; i campi config da soli non creano un move sicuro. Prova: `src/local-llm/README.md`, `src/config/config-shape.ts`. |
| `4b6e3b8219` | [#1766](https://github.com/AtomicBot-ai/atomic-agent/pull/1766) | Port parziale proposto | #471: solo nota bundle corretta per Fusion già presente, con fail-before. Testi e supporto subagent.run restano rinviati con C1e. Prova: `src/plugins/plugin-bundle.ts`, `src/plugins/plugin-bundle.test.ts`. |
| `a721dded3b` | [#1931](https://github.com/AtomicBot-ai/atomic-agent/pull/1931) | Bloccata | Doppio ctrl+n always-allow dipende da W7.3/#1887; il testo README deve seguire un gesto effettivamente correlato e non persistibile per credenziali/import/launch. Prova: `src/approval/README.md`. |
| `4446174371` | [#2069](https://github.com/AtomicBot-ai/atomic-agent/pull/2069) | Bloccata | Soglia guard/body-secret dipende da W7.2c/#1975; import-check e fixture non vanno portati senza i gate su verify/body/stream e B1 superiore. Prova: `src/tools/os/shell-command-guard/README.md`, `src/tools/os/web/http-request.test.ts`. |
| `bf9ce5607c` | [#2082](https://github.com/AtomicBot-ai/atomic-agent/pull/2082) | Bloccata | UI cartella modelli dipende da move canonico #1889/#2036 e lock/rollback per il daemon effettivo. Non importare lo schermo con backend assente. Prova: `src/tui/local-models/README.md`, `src/local-llm/README.md`. |
| `9120043445` | [#2072](https://github.com/AtomicBot-ai/atomic-agent/pull/2072) | Bloccata | Own-server secret wiring dipende da W5.4b/#2102 e dal confine persona #260/#261; il test catalog non può attivare helper o risoluzione segreti assenti. Prova: `src/http/secrets-api-deferred.test.ts`, `src/runtime/composition/runtime-tool-catalog.test.ts`. |
| `dc74427592` | [#2069](https://github.com/AtomicBot-ai/atomic-agent/pull/2069) | Bloccata | Soglia guard/body-secret dipende da W7.2c/#1975; import-check e fixture non vanno portati senza i gate su verify/body/stream e B1 superiore. Prova: `src/tools/os/shell-command-guard/README.md`, `src/tools/os/web/http-request.test.ts`. |
| `af7569cf20` | [#2080](https://github.com/AtomicBot-ai/atomic-agent/pull/2080) | Bloccata | Giudice contraddizioni e limite più stretto su URL statici già presenti W29.2a; documenti/indice e test del gate combinato attendono C4a/C4b e proiezioni autorizzate. Prova: `src/tools/research/README.md`, `src/http/files-index-deferred.test.ts`. |
| `79c5a5904d` | [#2113](https://github.com/AtomicBot-ai/atomic-agent/pull/2113) | Bloccata | Monitor plugin dipende da W19.6/#2107 e hook #1855/#2024. Spawn/wake richiedono trust hash/comando, quote, revoca e no guest; non importare la sola fixture monitors. Prova: `src/plugins/plugin-permissions.test.ts`, `src/hooks/README.md`. |
| `6a041d188c` | [#2259](https://github.com/AtomicBot-ai/atomic-agent/pull/2259) | Rinviata | Solo valutazione F: install_page aggiunge persistenza installatore anche senza consenso analytics e nuova dimensione di provenienza. Whitelist articolo e rimozione query riducono i dati ma non sono consenso. Il reader usa readFileSync senza limite e segue il path; prima servono byte/file regolare, inventario protetto, opt-out/offline/incognito end-to-end e decisione del proprietario. Nessun port. Prova: `src/analytics/analytics-client.ts`, `src/analytics/README.md`, `src/runtime/composition/runtime-observability.ts`, `src/analytics/resolve-install-page.ts`. |

## B — tutte le 70 pianificate

«Bloccata» riguarda il residuo concreto indicato: la stessa riga può attestare un port parziale già presente. Nessun elemento rimane etichettato soltanto «pianificato/non riesaminato».

| PR upstream | Stato | Evidenza e residuo |
|---|---|---|
| [#1570](https://github.com/AtomicBot-ai/atomic-agent/pull/1570) | Rinviata | Versioni testuali bounded dell'ultima domanda W16.2 già adattate insieme a #1961; rigenerazione su branche profonde o con tool resta rinviata per lock, nascita/revisione, privacy e transazione rewind. Non è il port conversation.history W16.1 e non va contato due volte. Prova: `docs/reviews/w162-reply-versions.md`<br>`src/runtime/session-rewind-service.ts`. |
| [#1630](https://github.com/AtomicBot-ai/atomic-agent/pull/1630) | Bloccata | MCP sandbox B6b resta assente: il wrapper upstream forza network:true e non applica host ammessi/egress/offline o inventari protetti al processo. PID/seccomp W6 già presenti non risolvono questo contratto MCP; nessun Docker grant o opt-out nuovo. Prova: `src/mcp/b6b-mcp-sandbox-deferred.test.ts`<br>`src/mcp/mcp-client.ts`<br>`docs/reviews/b6b-mcp-sandbox.md`. |
| [#1646](https://github.com/AtomicBot-ai/atomic-agent/pull/1646) | Bloccata | ACP resta assente; mancano provenienza operatore non delegabile e correlazione approvazioni worker/chat, oltre al divieto di grant always dall'editor. Prova: `src/cli/acp-deferred.test.ts`. |
| [#1670](https://github.com/AtomicBot-ai/atomic-agent/pull/1670) | Bloccata | Lo schermo informativo dipende da estrazione e review fatti C3a/C3b/C3c ancora assenti; non mostrare un flusso non disponibile. Prova: `src/tui/onboarding/chat-export-hint-deferred.test.tsx`<br>`src/import/facts-extraction-deferred.test.ts`. |
| [#1672](https://github.com/AtomicBot-ai/atomic-agent/pull/1672) | Bloccata | WhatsApp non abilitato: auth/QR e messaggi richiedono inventari protetti e framing; dipendenze/install script non auditati nel fork. Prova: `src/channels/b5b-whatsapp-deferred.test.ts`. |
| [#1700](https://github.com/AtomicBot-ai/atomic-agent/pull/1700) | Bloccata | Manca C4a sicura; loader vec nativo con percorso fidato e reranker ammesso da policy/Shield ancora da integrare. Nessuna dipendenza aggiunta. Prova: `src/tools/files-vector-rerank-deferred.test.ts`<br>`src/http/files-index-deferred.test.ts`. |
| [#1702](https://github.com/AtomicBot-ai/atomic-agent/pull/1702) | Rinviata | Area imap-mail esclusa dal proprietario; la catena con #1719 resta non abilitata. Prova: `src/tasks/b5a-imap-deferred.test.ts`. |
| [#1705](https://github.com/AtomicBot-ai/atomic-agent/pull/1705) | Bloccata | Transport MCP HTTP assente; mancano ownership sessione/token, quote, scadenza degli stream e scope read. Il test di assenza ha un errore HTTP parser già su main, registrato separatamente. Prova: `src/http/mcp-http-deferred.test.ts`<br>`src/http/route-table.ts`. |
| [#1708](https://github.com/AtomicBot-ai/atomic-agent/pull/1708) | Bloccata | Resta assente il restore esteso: scope e metadata dei merge, memory-disabled e consenso non delegabile non sono aggiunti dal runner W5.3. Prova: `src/http/memory-housekeeping-deferred.test.ts`. |
| [#1714](https://github.com/AtomicBot-ai/atomic-agent/pull/1714) | Bloccata | Gzip e redirect sono già adattati; il residuo crawl JavaScript richiede policy per tutte le subrequest e limite memoria del browser. Prova: `src/tools/os/web/crawl-js-deferred.test.ts`. |
| [#1740](https://github.com/AtomicBot-ai/atomic-agent/pull/1740) | Rinviata | Contenitore w6 di 113 PR: non è un feature port indipendente. Si importano le sottoserie, evitando reintroduzione dei rinvii e sostituzione del fork. Prova: `docs/user/upstream-2026-11-triage.md`. |
| [#1745](https://github.com/AtomicBot-ai/atomic-agent/pull/1745) | Bloccata | Le parti di routing pin del fork non autorizzano il probe/label esterno; manca B7b3 con endpoint effettivo, autenticazione, policy e attribuzione della richiesta. Prova: `src/agent/agent-loop.ts`<br>`src/runtime/composition/external-llama-deferred.test.ts`. |
| [#1746](https://github.com/AtomicBot-ai/atomic-agent/pull/1746) | Già nel fork | Due trailer #222 e equivalenza degli adattamenti: storedProviderFileEntry non risolve chiavi ambientali, storedEntryAtBaseUrl rivaluta l'origine; #241 estende il vincolo alle chiavi native. Prova: `src/tui/providers/stored-provider-entry.ts`<br>`src/tui/providers/stored-provider-entry.test.ts`<br>`src/tui/providers/providers-wizard-target.ts`. |
| [#1757](https://github.com/AtomicBot-ai/atomic-agent/pull/1757) | Rinviata | Brief/modello negli eventi worker richiedono proiezione bounded e mascherata prima di SSE/AG-UI/TUI con provenienza sessione; la superficie di pubblicazione non è equivalente al solo callback C1. Nessun campo grezzo importato. Prova: `src/agent/agent-contract.ts`<br>`src/http/stream-fusion-worker-frame.test.ts`. |
| [#1759](https://github.com/AtomicBot-ai/atomic-agent/pull/1759) | Bloccata | W34.1 locale già presente per tentativi/split/fallimenti; il residuo dei percorsi SSE richiede ricevuta Fusion legata alla chiamata e proiezione autorizzata. Prova: `src/tools/fusion/README.md`<br>`docs/reviews/w341-fusion-file-observations.md`. |
| [#1766](https://github.com/AtomicBot-ai/atomic-agent/pull/1766) | Port parziale proposto | #471: solo nota bundle corretta per Fusion già presente, con fail-before. Testi e supporto subagent.run restano rinviati con C1e. Prova: `src/plugins/plugin-bundle.ts` (proposta)<br>`src/plugins/plugin-bundle.test.ts` (proposta). |
| [#1773](https://github.com/AtomicBot-ai/atomic-agent/pull/1773) | Bloccata | L'etichetta del modello servito su daemon/llama esterno dipende da B7b3 e #1745; non basta il modello configurato per attestare i pesi realmente serviti. Prova: `src/runtime/composition/external-llama-deferred.test.ts`<br>`src/llm/README.md`. |
| [#1774](https://github.com/AtomicBot-ai/atomic-agent/pull/1774) | Bloccata | I profili nelle impostazioni sono già usati da Fusion, ma la parte nuova è subagent.run, ancora assente per C1e. Non attivarlo per questa correzione. Prova: `src/agent-profiles/README.md`<br>`src/tools/subagent-deferred.test.ts`. |
| [#1806](https://github.com/AtomicBot-ai/atomic-agent/pull/1806) | Rinviata | Il port W31 con origine chiusa è già presente. Il residuo di inferenza origine MCP dal testo resta escluso: serve provenienza strutturata affidabile, non euristica sul nome. Prova: `src/agent/tool-name-resolution.ts`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#1824](https://github.com/AtomicBot-ai/atomic-agent/pull/1824) | Rinviata | Il fork applica già profili e allowlist Fusion con loader C1d. La refactor comune introduce fallback ai built-in e una seconda API assente; prima conservare reservation/diagnostica e C1e, senza nuovo subagent.run. Prova: `src/tools/fusion/task-profiles.ts`<br>`src/agent-profiles/README.md`. |
| [#1832](https://github.com/AtomicBot-ai/atomic-agent/pull/1832) | Già nel fork | README contiene già la sezione Shared runner core and Fusion add-ons e descrive i contratti effettivi del fork. Non aggiungere la falsa promessa del secondo tool assente. Prova: `src/tools/fusion/README.md`. |
| [#1840](https://github.com/AtomicBot-ai/atomic-agent/pull/1840) | Bloccata | Ammissione pura W22.1 già presente; canale attivo, credenziali, turni e pubblicazione restano disabilitati. Mancano attivazione persona e consenso alla pubblicazione, non firma/dedup già portati. Prova: `src/channels/linear/linear-activation-held.test.ts`<br>`docs/reviews/w221-linear-admission.md`. |
| [#1843](https://github.com/AtomicBot-ai/atomic-agent/pull/1843) | Rinviata | Replay Discord nei soli DM verificati già adattato W21.2; gruppi, comandi e allegati richiedono nuova identità/binding e non sono abilitati da questo residuo. Prova: `docs/reviews/w212-discord-replay.md`. |
| [#1856](https://github.com/AtomicBot-ai/atomic-agent/pull/1856) | Bloccata | Model-share manca di decisione operatore non falsificabile, token dedicato minimo, quote/revoca e policy su bind/media; il token launch del fork non concede questa autorità. Prova: `src/cli/README.md`<br>`src/http/route-capabilities.ts`. |
| [#1858](https://github.com/AtomicBot-ai/atomic-agent/pull/1858) | Rinviata | W28.3 legge già header sampling bounded del GGUF di catalogo attestato. Sibling, file esterni e ramo legacy non hanno la stessa provenienza e restano fuori; non ripetere il port parziale. Prova: `src/local-llm/catalog/README.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#1869](https://github.com/AtomicBot-ai/atomic-agent/pull/1869) | Rinviata | Nuova riga hardware attraversa 13 file e replay/prefisso: prima prova che l'endpoint effettivo del trasporto, anche dopo switch/fallback, sia loopback e che nessun dato macchina raggiunga cloud/LAN. Il comportamento local del provider non lo attesta. Prova: `src/llm/README.md`<br>`src/prompt/stable-prefix.ts`. |
| [#1872](https://github.com/AtomicBot-ai/atomic-agent/pull/1872) | Bloccata | Detector loopback esplicito W28.1 già presente; onboarding/salvataggio richiedono B7b3 perché la registrazione abilita inferenze ordinarie. Nessun probe /props aggiunto. Prova: `src/cli/local-servers-command.ts`<br>`src/runtime/composition/external-llama-deferred.test.ts`. |
| [#1875](https://github.com/AtomicBot-ai/atomic-agent/pull/1875) | Bloccata | Pairing telefono richiede prova persona indipendente da owner/tunnel, binding device/token, scope, quote e revoca; W13.1 model-share è ancora assente. Prova: `src/http/route-capabilities.ts`<br>`src/cli/README.md`. |
| [#1876](https://github.com/AtomicBot-ai/atomic-agent/pull/1876) | Rinviata | La parte preferiti cloud/lista comune è già nella #437 aperta e non va duplicata. Coordinare la lista bounded/protetta e la selezione turno prima del residuo locale. Prova: `docs/user/upstream-2026-11-triage.md`. |
| [#1882](https://github.com/AtomicBot-ai/atomic-agent/pull/1882) | Rinviata | Il fork resta su Core 0.18.6. Il salto 0.24.10 richiede artefatti/hash, matrice piattaforme e compatibilità sessioni/rollback; nessun binario o pin aggiornato come scorciatoia. Prova: `src/local-llm/core/core-state.ts`<br>`src/local-llm/core/core-contract.test.ts`. |
| [#1889](https://github.com/AtomicBot-ai/atomic-agent/pull/1889) | Bloccata | Mancano move modelli e transazione canonica con rollback, stop dei soli processi attestati e confine operatore; i campi config da soli non creano un move sicuro. Prova: `src/local-llm/README.md`<br>`src/config/config-shape.ts`. |
| [#1892](https://github.com/AtomicBot-ai/atomic-agent/pull/1892) | Bloccata | Il rinnovo locale dopo subagente richiede C1e, tuttora assente; retry/cancel non deve espandere budget/profondità né riavviare un server esterno. Prova: `src/tools/subagent-deferred.test.ts`<br>`src/tools/fusion/local-leg-health.ts`. |
| [#1895](https://github.com/AtomicBot-ai/atomic-agent/pull/1895) | Bloccata | W29.2 con URL statici espliciti già presente. Pianificazione/ricerca automatica, documenti e frame richiedono ammissione separata e C4a/C4b per indice/scope/taint; non attivarli col report writer. Prova: `src/tools/research/README.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#1916](https://github.com/AtomicBot-ai/atomic-agent/pull/1916) | Bloccata | Esclusione memoria owner per ospiti dipende da identità/sessione guest #1863; il canale guest completo non è attivo. Non introdurlo come dipendenza di un filtro. Prova: `src/agent/turn/turn-memory-context.ts`<br>`docs/reviews/upstream-import-2026-12-07.md`. |
| [#1922](https://github.com/AtomicBot-ai/atomic-agent/pull/1922) | Già nel fork | W20.1 ha etichette Telegram abbreviate al centro, scope visibile e binding owner. Il fork resta nel DM owner; il suggerimento forum/topic non è applicabile e non va importato. Prova: `src/channels/telegram/button-text.ts`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#1926](https://github.com/AtomicBot-ai/atomic-agent/pull/1926) | Rinviata | Moduli bug/PR già portati nella #442. Tempi di correzione e gate release Desktop richiedono decisione del proprietario, non un port automatico della politica upstream. Prova: `docs/development.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#1947](https://github.com/AtomicBot-ai/atomic-agent/pull/1947) | Port parziale proposto | Repair già su main. Residuo proposto in #472: soppressione runtime dei soli due native-tools initial vuoti, prima causa LLM pertinente, trace/eventi invariati; nessun nuovo tag o fingerprint. Prova: `src/agent/step/step-parsing.ts` (proposta)<br>`src/runtime/composition/runtime-traces.ts` (proposta). |
| [#1948](https://github.com/AtomicBot-ai/atomic-agent/pull/1948) | Bloccata | La hotkey della domanda fallback dipende dal consenso B7a4 ancora assente; una scorciatoia non prova la persona e non autorizza persistenza. Prova: `src/http/fallback-local-question-deferred.test.ts`. |
| [#1950](https://github.com/AtomicBot-ai/atomic-agent/pull/1950) | Bloccata | Fan-out condiviso dipende da #1756/#1867 e C1e; il grant turn-bound non autorizza implicitamente il secondo tool o nuovi comandi. Prova: `src/tools/subagent-deferred.test.ts`<br>`docs/reviews/c1e-subagent-run.md`. |
| [#1961](https://github.com/AtomicBot-ai/atomic-agent/pull/1961) | Rinviata | Versioni testuali bounded dell'ultima domanda W16.2 già presenti; branche profonde o con tool richiedono transazione rewind e protezione degli input, non un port della history upstream completa. Prova: `docs/reviews/w162-reply-versions.md`<br>`src/runtime/session-rewind-service.ts`. |
| [#1984](https://github.com/AtomicBot-ai/atomic-agent/pull/1984) | Bloccata | Comando local-servers W28.1a già presente. Stato caricato, suggerimenti, attivazione e attribuzione inferenza restano bloccati da B7b3, non dalla sola scoperta dei nomi. Prova: `src/cli/local-servers-command.ts`<br>`src/runtime/composition/external-llama-deferred.test.ts`. |
| [#1986](https://github.com/AtomicBot-ai/atomic-agent/pull/1986) | Bloccata | Dipende da detector nomi #1896 e consenso fallback W12.2; manca il contratto locale effettivo e vault per chiamata, senza riuso globale né output vecchio dopo timeout. Prova: `src/privacy/README.md`<br>`src/http/fallback-local-question-deferred.test.ts`. |
| [#1987](https://github.com/AtomicBot-ai/atomic-agent/pull/1987) | Bloccata | Reset guest nel gruppo richiede prima la catena guest #1863/#1963 e revoca dei turni/monitor; non trasferire autorità owner a sessioni ospite. Prova: `src/channels/telegram/README.md`<br>`docs/reviews/upstream-import-2026-12-07.md`. |
| [#1993](https://github.com/AtomicBot-ai/atomic-agent/pull/1993) | Bloccata | Il fix junk file richiede models-dir-move #1889/#2036 assente; ignorare file di sistema senza una transazione copia/rollback non serve al fork. Nessun file Desktop portato. Prova: `src/local-llm/README.md`. |
| [#1999](https://github.com/AtomicBot-ai/atomic-agent/pull/1999) | Bloccata | Dipende da preferiti/lista comune #1876 e #437 aperta; non duplicare parti cloud o mutare un modello di turno già avviato. Prova: `docs/user/upstream-2026-11-triage.md`. |
| [#2002](https://github.com/AtomicBot-ai/atomic-agent/pull/2002) | Bloccata | Mancano model-share #1856 e decisione persona prima del bind; body raw 32 MiB richiede quote byte/tempo/concorrenza e nessun bearer owner al client. Prova: `src/http/route-capabilities.ts`<br>`src/cli/README.md`. |
| [#2003](https://github.com/AtomicBot-ai/atomic-agent/pull/2003) | Bloccata | Cooldown local-first dipende da W12.2a/#1793 e consenso B7a4; nessun retry può scegliere nuova policy/prezzo o sfuggire al budget del turno. Prova: `src/http/fallback-local-question-deferred.test.ts`<br>`src/llm/docs/fallback.md`. |
| [#2005](https://github.com/AtomicBot-ai/atomic-agent/pull/2005) | Bloccata | RPC executable discovery dipende da #1834 e B7b3; servono binario pinnato/fidato, consenso peer, egress e isolamento rete prima dello spawn. Prova: `src/runtime/composition/external-llama-deferred.test.ts`<br>`src/local-llm/README.md`. |
| [#2023](https://github.com/AtomicBot-ai/atomic-agent/pull/2023) | Rinviata | Fork numerato Telegram DM e parsing menzioni già adattati W21.1a. Creazione thread Discord e fork/switch Slack attendono provenienza/birth persistenti e identità del destinatario; non ripetere la parte owner DM. Prova: `docs/user/upstream-2026-11-triage.md`<br>`src/channels/telegram/README.md`. |
| [#2037](https://github.com/AtomicBot-ai/atomic-agent/pull/2037) | Bloccata | Health ridotto già presente da da22aeffd/W2.4; pairing e sessioni device richiedono #1875/#1856, binding e revoca con scope minimo. Nessuna API device aggiunta. Prova: `src/http/route-health.ts`<br>`src/http/route-capabilities.ts`. |
| [#2041](https://github.com/AtomicBot-ai/atomic-agent/pull/2041) | Rinviata | W9.1b path/hash e preview TUI individuale già presenti. Fiducia CLI/HTTP in blocco rimane esclusa: manca conferma del messaggio completo dalla persona. Prova: `src/plugins/docs/user-commands.md`<br>`src/tui/skills/command-review.ts`. |
| [#2049](https://github.com/AtomicBot-ai/atomic-agent/pull/2049) | Bloccata | Autofix review/watch dipende da hook sicuri #1855 e base #1901; consenso repo/branch/push per tentativo, revoca watcher e contenuti esterni non fidati non derivano da #1972. Prova: `src/hooks/README.md`<br>`docs/reviews/upstream-import-2026-12-07.md`. |
| [#2052](https://github.com/AtomicBot-ai/atomic-agent/pull/2052) | Bloccata | Council ranking/chairman/Self-MoA/forecast e CLI già adattati W29.1a; API/TUI richiedono ammissione persona e proiezioni autorizzate separate. Nessuna palette introdotta per importare test. Prova: `src/cli/README.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#2063](https://github.com/AtomicBot-ai/atomic-agent/pull/2063) | Bloccata | Review/blocco/commento sulla card attestata e hold/fuse già adattati W27.2a. L'esecuzione come assignee resta distinta dai vincoli del task/turno, ancora da autorizzare; C1e assente. Prova: `src/tasks/README.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#2065](https://github.com/AtomicBot-ai/atomic-agent/pull/2065) | Bloccata | Slot shell e nuove root comandi richiedono W9.1b completa: fiducia bytes, argomenti separati ed ogni esecuzione sotto B1/egress. Il listing non deve eseguire script. Prova: `src/plugins/docs/user-commands.md`<br>`src/tui/skills/w91-user-commands-deferred.test.ts`. |
| [#2066](https://github.com/AtomicBot-ai/atomic-agent/pull/2066) | Bloccata | Gestione/adozione server locali dipende da B7b3 oltre al detector già presente: identità binario/listener, consenso, ambiente filtrato e policy prima di probe/download. Prova: `src/cli/local-servers-command.ts`<br>`src/runtime/composition/external-llama-deferred.test.ts`. |
| [#2067](https://github.com/AtomicBot-ai/atomic-agent/pull/2067) | Bloccata | Solo fixture callback e riduzione debito da #440 già presenti. La UI cascade dipende dall'intera W12.2c e dal consenso fallback B7a4 ancora assente. Prova: `src/http/fallback-local-question-deferred.test.ts`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#2068](https://github.com/AtomicBot-ai/atomic-agent/pull/2068) | Rinviata | Nuovi client launch richiedono W15.5a/b sicure, raw-model e configurazione durevole ancora assenti; #458/#468 porta il picker esistente, non questa autorità. Audit argv/env per CLI e piattaforma, nessun login o config implicita. Prova: `src/cli/README.md`. |
| [#2077](https://github.com/AtomicBot-ai/atomic-agent/pull/2077) | Rinviata | Installazione CLI dipende da #2068 ancora assente e dal consenso sul comando esatto con audit origine/pin/hook/ambiente. Il merge #468 non autorizza installazione automatica. Prova: `src/cli/README.md`. |
| [#2080](https://github.com/AtomicBot-ai/atomic-agent/pull/2080) | Bloccata | Giudice contraddizioni e limite più stretto su URL statici già presenti W29.2a; documenti/indice e test del gate combinato attendono C4a/C4b e proiezioni autorizzate. Prova: `src/tools/research/README.md`<br>`src/http/files-index-deferred.test.ts`. |
| [#2082](https://github.com/AtomicBot-ai/atomic-agent/pull/2082) | Bloccata | UI cartella modelli dipende da move canonico #1889/#2036 e lock/rollback per il daemon effettivo. Non importare lo schermo con backend assente. Prova: `src/tui/local-models/README.md`<br>`src/local-llm/README.md`. |
| [#2083](https://github.com/AtomicBot-ai/atomic-agent/pull/2083) | Bloccata | Comandi/coda/allegati Linear richiedono canale #1840 attivo sicuro, identità verificata e consenso pubblicazione; sola ammissione pura non basta. Prova: `src/channels/linear/linear-activation-held.test.ts`. |
| [#2087](https://github.com/AtomicBot-ai/atomic-agent/pull/2087) | Bloccata | Polling Linear dipende da #2083 e canale attivo; mancano cursore/claim durevole, quote/backoff/revoca e binding approvazioni autenticato. Prova: `src/channels/linear/linear-activation-held.test.ts`. |
| [#2089](https://github.com/AtomicBot-ai/atomic-agent/pull/2089) | Bloccata | Agents API Linear dipende da #2087; session/task/token e cancellazione non possono essere inferiti dai commenti o da un bearer owner ereditato. Prova: `src/channels/linear/linear-activation-held.test.ts`. |
| [#2097](https://github.com/AtomicBot-ai/atomic-agent/pull/2097) | Bloccata | Catalogo statico W28.3a già nel fork tramite #450, commit d0b57fc70, seguito corretto #454. Restano config per modello, metadata HF remoti e applicazione con precedenze/pin/policy. #449 è invece riconciliazione Telegram, non catalogo. Prova: `src/local-llm/catalog/catalog-sampling.ts`<br>`src/local-llm/catalog/catalog-sampling.test.ts`<br>`src/tui/local-models/local-models-panel.tsx`. |
| [#2104](https://github.com/AtomicBot-ai/atomic-agent/pull/2104) | Bloccata | Tesseract dipende da OCR #1883/#2045 e C4a; servono decoder/pixel/pagine/bytes/cancel, consenso download e artefatti/lingue con hash. Nessuna dipendenza nuova. Prova: `src/tools/os/read-document/read-document.ts`<br>`src/http/files-index-deferred.test.ts`. |
| [#2109](https://github.com/AtomicBot-ai/atomic-agent/pull/2109) | Bloccata | Dipendenze task e barriera v6/claim/FIFO già adattate W27.2b; l'esecuzione come assignee resta rinviata e non può sostituire i vincoli effettivi del task. Prova: `src/tasks/README.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#2121](https://github.com/AtomicBot-ai/atomic-agent/pull/2121) | Bloccata | Sampling default/migrazione 79→80 dipende dai residui #2097. Il fork ha schema e precedenze propri: occorrono prove upgrade/downgrade senza sostituire versioni o scelte della persona. Prova: `src/config/config-schema.ts`<br>`src/local-llm/catalog/README.md`. |
| [#2125](https://github.com/AtomicBot-ai/atomic-agent/pull/2125) | Bloccata | Riga Linear TUI dipende da canale #2090 effettivamente attivo; al momento l'activation-held resta in vigore, non mostrare un servizio inesistente. Prova: `src/channels/linear/linear-activation-held.test.ts`. |
| [#2147](https://github.com/AtomicBot-ai/atomic-agent/pull/2147) | Rinviata | Aiuto CLI Logbook legato all'area esclusa: non dichiarare cattura Windows/Linux disponibile quando la feature è disabilitata nel fork. Prova: `src/cli/index.ts`<br>`src/cli/index-help.test.ts`. |

## B — tutte le 14 valutazioni ordinarie

| PR upstream | Stato | Evidenza e residuo |
|---|---|---|
| [#1639](https://github.com/AtomicBot-ai/atomic-agent/pull/1639) | Bloccata | Bridge Hermes richiede trust della persona vincolato a path/hash e riconferma dopo modifiche; CLI-only trust e shim sostituibile non sono risolti dal runner W5.3. Prova: `src/import/hermes/b6a-hermes-bridge-deferred.test.ts`<br>`docs/reviews/b6a-hermes-bridge.md`. |
| [#1661](https://github.com/AtomicBot-ai/atomic-agent/pull/1661) | Bloccata | Review dei fatti dipende da C3a/C3b ancora assenti; selezione iniziale totale e Invio possono approvare righe mai mostrate. Manca review esplicita bounded della persona prima del salvataggio. Prova: `src/tui/import/facts-review-deferred.test.ts`<br>`src/import/facts-extraction-deferred.test.ts`. |
| [#1927](https://github.com/AtomicBot-ai/atomic-agent/pull/1927) | Bloccata | Git guest dipende dall'identità/scoping #1863/#1916 e da protezione rev:path/pathspec/alias; il solo filtro di stringhe non abilita lettori guest sicuri. Prova: `src/tools/os/git/README.md`<br>`src/tools/read-scope/read-scope-targets.ts`. |
| [#1936](https://github.com/AtomicBot-ai/atomic-agent/pull/1936) | Rinviata | Logbook escluso dal proprietario; la PR mista non autorizza cancellazione globale o aiuti CLI per funzioni assenti. Prova: `src/cli/README.md`. |
| [#1963](https://github.com/AtomicBot-ai/atomic-agent/pull/1963) | Bloccata | Letture guest dipendono da #1863/#1916/#1927; radici reali, conteggi prima del filtro e protezione archivi richiedono anche #2130. Nessun file index introdotto. Prova: `src/tools/read-scope/read-scope-targets.ts`<br>`src/http/files-index-deferred.test.ts`. |
| [#1988](https://github.com/AtomicBot-ai/atomic-agent/pull/1988) | Rinviata | Warning comandi W9.1a già presenti. Parsing provider/model o provider:model richiede verifica della selezione reale/policy/pin del fork e coordinamento con l'UI esistente; non confonderlo con i warning già portati. Prova: `src/tui/skills/user-command-warnings.ts`<br>`src/tui/providers/README.md`. |
| [#2030](https://github.com/AtomicBot-ai/atomic-agent/pull/2030) | Bloccata | node-pty/ConPTY dipende da TTY #1861 e W6/W7. Il port until non abilita input TTY né auditoria dei binari/hook nativi. Prova: `src/tools/os/shell/README.md`<br>`src/sandbox/README.md`. |
| [#2061](https://github.com/AtomicBot-ai/atomic-agent/pull/2061) | Bloccata | /ps e /stop dipendono dai monitor W19.4/#2040 e prima dal TTY #1861. Until qui proposto non crea watcher persistenti o nuove autorità di stop. Prova: `src/tools/os/shell/shell-jobs.ts`<br>`docs/reviews/upstream-import-2026-12-07.md`. |
| [#2062](https://github.com/AtomicBot-ai/atomic-agent/pull/2062) | Bloccata | Draft model speculative dipende da W26.1a e sampling completo W28.3; richiede compatibilità Core/modelli e consenso download, non un pin binario automatico. Prova: `src/local-llm/core/core-state.ts`<br>`src/local-llm/README.md`. |
| [#2081](https://github.com/AtomicBot-ai/atomic-agent/pull/2081) | Bloccata | Diagnostica canvas bounded compile-only già adattata W18.2a A. UI/cards/form, renderer e frame sono residui non autorizzati dal solo check sintattico; manca bridge host isolato. Prova: `src/tools/canvas/canvas-render.ts`<br>`docs/reviews/w182a-canvas-check.md`. |
| [#2113](https://github.com/AtomicBot-ai/atomic-agent/pull/2113) | Bloccata | Monitor plugin dipende da W19.6/#2107 e hook #1855/#2024. Spawn/wake richiedono trust hash/comando, quote, revoca e no guest; non importare la sola fixture monitors. Prova: `src/plugins/plugin-permissions.test.ts`<br>`src/hooks/README.md`. |
| [#2123](https://github.com/AtomicBot-ai/atomic-agent/pull/2123) | Bloccata | Guard reviewer dipende da #1910/#1887; deve restare sotto B1 deterministica, policy/offline/Shield, senza allow su errore e con ledger bounded. I limiti #266 non sono risolti dal reviewer. Prova: `src/approval/README.md`<br>`docs/reviews/upstream-import-2026-12-07.md`. |
| [#2130](https://github.com/AtomicBot-ai/atomic-agent/pull/2130) | Bloccata | Guest archives dipendono da identità guest e W33.4: formati da magic, root reali, entry/depth/bytes/cancel e protezione prima dei reader. Non introdurre guest/file index come dipendenza. Prova: `src/tools/read-scope/read-scope-targets.ts`<br>`src/http/files-index-deferred.test.ts`. |
| [#2132](https://github.com/AtomicBot-ai/atomic-agent/pull/2132) | Rinviata | Contenitore w11 da 527 commit/1.492 file: vietato importarlo in blocco. Le sottoserie già adattate e i residui si classificano per PR, non tramite merge generale. Prova: `docs/user/upstream-2026-11-triage.md`. |

## C — until e seguito TTY

#1792 è proposta in [#467](https://github.com/Edo771977/Atomic-Agent/pull/467) dopo #456 su main. Ogni vincolo del triage ha un test: approvazione prima dello spawn e id inter-chat sconosciuto in `shell-until-fork.test.ts`; regex/linee bounded e frammenti troncati in `shell-job-watch.test.ts`; stdin chiuso, assenza TTY e kill del discendente attraverso il tool reale in `shell-until.test.ts`. Exit/eviction/keep invalidi, match ripetuti, cancel e root-array/parser/schema restano coperti. Nessun test nuovo salta Windows o misura un limite assoluto di prestazioni.

#1861 resta successiva: il port until non attesta TTY, input per write/eof, Safe Mode o dipendenze native. Nessuna TTY introdotta in questa tornata.

## D — due prime sotto-wave

- #1694, [#469](https://github.com/Edo771977/Atomic-Agent/pull/469), 1/3: redazione e formato bounded. 2/3 richiede export protetto con review persona e controllo dei bytes effettivi; 3/3 import transazionale, destinazioni canoniche, consenso non delegabile, rollback e MCP disarmato. Il formato non autorizza estrazione o scritture.
- #1623, [#470](https://github.com/Edo771977/Atomic-Agent/pull/470), 1/3: solo visibilità model/app. 2/3 richiede trasporto opzionale bounded e HTML fuori da history/trace con proiezione autorizzata; 3/3 renderer host isolato con CSP, lifecycle e policy. Non si pubblicizza una UI inesistente.

Le altre serie grandi non sono dichiarate portate. Take-over/browser, screen/scenarios, hook, sandbox cache e guest continuano a richiedere le rispettive sotto-wave e prove native/persona; le due scelte evitano di attivare quelle superfici come prerequisito.

## E — tutte le 35 note storiche

Il riesame controlla se i merge recenti hanno introdotto il prerequisito effettivo. #1886 è già nel fork; #1569 ha un residuo SSE indipendente proposto, con elicitation ancora rinviata. Gli altri rinvii indicano la condizione ancora mancante; il solo W5.3 non protegge credenziali arbitrarie o concede origine persona a tutte le API.

| PR upstream | Stato | Evidenza e residuo |
|---|---|---|
| [#1562](https://github.com/AtomicBot-ai/atomic-agent/pull/1562) | Rinviata | Probe/attribuzione llama esterno B7b3 ancora assente: serve endpoint effettivo autenticato sotto provider/host/egress/offline e coincidenza modello/prezzo/grammar/ricevuta. Nessun port concorrente. Prova: `src/runtime/composition/external-llama-deferred.test.ts`<br>`docs/reviews/b7b3-external-llama.md`. |
| [#1563](https://github.com/AtomicBot-ai/atomic-agent/pull/1563) | Rinviata | Il blocco del picker TUI dipende dalla stessa classificazione server esterno #1562; una URL configurata non attesta il listener che serve l'inferenza. Prova: `src/runtime/composition/external-llama-deferred.test.ts`<br>`src/tui/composer-switch/composer-engine-rows.ts`. |
| [#1569](https://github.com/AtomicBot-ai/atomic-agent/pull/1569) | Port parziale proposto | #466 importa soltanto il flush delle intestazioni SSE generiche, non elicitation. Il broker MCP resta rinviato: correlazione chiamata/chat, presenter filtrati e scadenza remote/serve ancora necessari. Prova: `src/http/request-context.ts` (proposta)<br>`src/http/mcp-elicitation-deferred.test.ts` (proposta). |
| [#1573](https://github.com/AtomicBot-ai/atomic-agent/pull/1573) | Rinviata | Monid hub resta assente: il marchio non può selezionare un'origine estranea. Manca binding all'origine ufficiale nel flusso di sign-in e protezione delle sue credenziali. Prova: `src/integrations/monid-hub-deferred.test.ts`. |
| [#1576](https://github.com/AtomicBot-ai/atomic-agent/pull/1576) | Rinviata | Domanda fallback e persistenza consenso restano assenti. W5.3 non rende umano un bearer owner ereditato né protegge una decisione persistente dall'autorità sbagliata. Prova: `src/http/fallback-local-question-deferred.test.ts`. |
| [#1578](https://github.com/AtomicBot-ai/atomic-agent/pull/1578) | Rinviata | OAuth sperimentale resta escluso: token/cache richiedono inventari protetti e origine operatore non delegabile, non il solo rifiuto CLI del child. Prova: `src/llm/provider/subscription-oauth/subscription-signin-deferred.test.ts`. |
| [#1579](https://github.com/AtomicBot-ai/atomic-agent/pull/1579) | Rinviata | Login/logout ChatGPT dipende dalla stessa isolamento OAuth #1578/#261; nessun token/cache o refresh nuovo. Prova: `src/llm/provider/subscription-oauth/subscription-signin-deferred.test.ts`. |
| [#1609](https://github.com/AtomicBot-ai/atomic-agent/pull/1609) | Rinviata | Proxy deve preservare IP policy ed egress per cartella per fetch/curl/browser; non basta sostituire il dispatcher globale. Manca un contratto di destinazione effettiva e redirect attraverso il proxy. Prova: `src/policy/README.md`<br>`src/llm/docs/provider-policy.md`. |
| [#1687](https://github.com/AtomicBot-ai/atomic-agent/pull/1687) | Rinviata | Account Composio e scelta default richiedono stato non leggibile/cambiabile dai child e prefisso stabile nel turno; il CLI account management resta assente. Prova: `src/cli/composio-accounts-deferred.test.ts`<br>`src/prompt/composio-accounts-deferred.test.ts`. |
| [#1688](https://github.com/AtomicBot-ai/atomic-agent/pull/1688) | Rinviata | TUI account Composio dipende dal backend protetto #1687; non introdurre lo schermo in assenza del confine credenziali/prefisso. Prova: `src/cli/composio-accounts-deferred.test.ts`<br>`src/prompt/composio-accounts-deferred.test.ts`. |
| [#1704](https://github.com/AtomicBot-ai/atomic-agent/pull/1704) | Rinviata | Telephony esclusa dal proprietario. Adapter Twilio non riattivato; gate chiamata/offline/child e scrubbing Basic restano requisiti. Prova: `src/http/b5c-twilio-deferred.test.ts`. |
| [#1707](https://github.com/AtomicBot-ai/atomic-agent/pull/1707) | Rinviata | Copilot sign-in dipende dall'isolamento token OAuth #261, ancora non attivato; nessun login/refresh aggiunto. Prova: `src/llm/provider/subscription-oauth/subscription-signin-deferred.test.ts`. |
| [#1719](https://github.com/AtomicBot-ai/atomic-agent/pull/1719) | Rinviata | imap-mail esclusa dal proprietario. Nessun IDLE/polling/task da header ambiguo o resolver credenziali abilitato. Prova: `src/tasks/b5a-imap-deferred.test.ts`. |
| [#1784](https://github.com/AtomicBot-ai/atomic-agent/pull/1784) | Rinviata | Resync vec0 dipende da C4a/C4b sicure e loader nativo fidato; migliorare costo scansione non risolve ownership/read scope/segreti. Prova: `src/tools/files-vector-rerank-deferred.test.ts`<br>`src/http/files-index-deferred.test.ts`. |
| [#1785](https://github.com/AtomicBot-ai/atomic-agent/pull/1785) | Rinviata | Indice cartella vuota/file cap dipende da C4a: root sostituibili, input/stato protetti, scope e budget globali restano da integrare prima di uno scan nuovo. Prova: `src/http/files-index-deferred.test.ts`<br>`docs/reviews/c4a-files-index.md`. |
| [#1787](https://github.com/AtomicBot-ai/atomic-agent/pull/1787) | Rinviata | Pin sqlite-vec solo CI non rende fidato il path runtime; resta bloccato da loader C4b e matrice artefatti nativi. Nessuna dipendenza aggiunta. Prova: `src/tools/files-vector-rerank-deferred.test.ts`<br>`docs/reviews/c4b-vec-rerank.md`. |
| [#1793](https://github.com/AtomicBot-ai/atomic-agent/pull/1793) | Rinviata | Local-first automatico richiede consenso B7a4 e policy/prezzo/budget per ogni salto; il fallback manuale del fork non concede questa nuova escalation. Prova: `src/http/fallback-local-question-deferred.test.ts`<br>`src/llm/docs/fallback.md`. |
| [#1821](https://github.com/AtomicBot-ai/atomic-agent/pull/1821) | Rinviata | Il bridge host per widget live resta assente. #2081 ha portato solo diagnostica compile-only; testo descrittivo non autorizza un renderer o fetch. Prova: `src/tools/canvas/canvas-render.ts`<br>`docs/reviews/w182a-canvas-check.md`. |
| [#1883](https://github.com/AtomicBot-ai/atomic-agent/pull/1883) | Rinviata | OCR PDF non collegato: servono limiti prima di decode/render, modello locale ammesso, cancel e scope/citazioni dell'indice C4a; #326 non concede invio di pixel. Prova: `src/tools/os/read-document/read-document.ts`<br>`src/http/files-index-deferred.test.ts`. |
| [#1886](https://github.com/AtomicBot-ai/atomic-agent/pull/1886) | Già nel fork | Port W7.2a già unito nella #409 (f34271a17): credenziali/encoded chiedono anche ai livelli alti e in verify. I limiti testuali #266 restano documentati; non ripetere il port. Prova: `src/tools/os/shell-command-guard/rules-credentials.ts`<br>`src/tools/os/shell-command-guard/rules-encoded-exec.ts`<br>`src/approval/approval-gate-ask-every-level.test.ts`. |
| [#1896](https://github.com/AtomicBot-ai/atomic-agent/pull/1896) | Rinviata | Detector nomi locale/cache richiede endpoint effettivo loopback senza fallback cloud, consenso/budget e vault per chiamata; il fork conserva #245/#250/#257/#259 e non adotta la vault globale upstream. Prova: `src/privacy/README.md`<br>`src/runtime/vision-shield-routing.test.ts`. |
| [#1914](https://github.com/AtomicBot-ai/atomic-agent/pull/1914) | Rinviata | Contenitore w10 (95 PR, 374 commit) non importabile come scorciatoia: include superfici rinviate e adattamenti del fork da conservare. Continuare per sottoserie. Prova: `docs/user/upstream-2026-11-triage.md`. |
| [#1921](https://github.com/AtomicBot-ai/atomic-agent/pull/1921) | Rinviata | Avanzamento JSON del login richiede OAuth #261 sicura; formato output non rende umano il caller e non protegge token/cache o refresh. Prova: `src/llm/provider/subscription-oauth/subscription-signin-deferred.test.ts`. |
| [#1944](https://github.com/AtomicBot-ai/atomic-agent/pull/1944) | Rinviata | CORS esatto /mcp dipende dal trasporto #1705 ancora assente; non risolve binding token/sessione, scope/quote o scadenza stream e non giustifica esporre la rotta. Prova: `src/http/mcp-http-deferred.test.ts`<br>`src/http/route-table.ts`. |
| [#2031](https://github.com/AtomicBot-ai/atomic-agent/pull/2031) | Rinviata | Area mentions esclusa dal proprietario; nessuna espansione file/git/URL introdotta. Servirebbero comunque scope/input protection, inventari e framing prima del testo. Prova: `src/tui/file-mentions/README.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#2044](https://github.com/AtomicBot-ai/atomic-agent/pull/2044) | Rinviata | Logbook escluso dal proprietario; indicatore visibile non è consenso, e TTL/incognito/retention devono precedere la cattura. Prova: `src/cli/README.md`. |
| [#2055](https://github.com/AtomicBot-ai/atomic-agent/pull/2055) | Rinviata | Config launch durevole resta distinta dal token effimero: mancano consenso persona per file/byte esatti, backup/helper protetti e revoca senza leak. #458/#468 abilita il picker, non la scrittura persistente. Prova: `src/cli/README.md`. |
| [#2078](https://github.com/AtomicBot-ai/atomic-agent/pull/2078) | Rinviata | Area mentions esclusa; fix redirect @URL ha senso solo con W37.1 sicura e policy DNS/IP/egress per hop. Il crawl del fork conserva già i propri gate. Prova: `src/tools/os/web/README.md`<br>`docs/user/upstream-2026-11-triage.md`. |
| [#2098](https://github.com/AtomicBot-ai/atomic-agent/pull/2098) | Rinviata | Logbook escluso dal proprietario; cattura/timeline/standup richiedono consenso separato, no worker/incognito e retention/quote prima dei pixel. Prova: `src/cli/README.md`. |
| [#2106](https://github.com/AtomicBot-ai/atomic-agent/pull/2106) | Rinviata | Capability launch effimera già più stretta nelle #321/#327; member token e lastingToken upstream allargherebbero rotte/lifetime. Nuova config e token durevoli restano rinviati anche dopo #458/#468. Prova: `src/cli/README.md`. |
| [#2124](https://github.com/AtomicBot-ai/atomic-agent/pull/2124) | Rinviata | Richiamo Desktop Logbook, non un feature port core. Area esclusa; nessuna UI o consenso implicito derivato dalla review del cap 50 app. Prova: `docs/user/upstream-2026-11-triage.md`. |
| [#2127](https://github.com/AtomicBot-ai/atomic-agent/pull/2127) | Rinviata | Area mentions esclusa; fallback TUI deve usare gli stessi inventari e read scope del runtime, non aggirare un'espansione rifiutata. Prova: `src/tui/file-mentions/README.md`. |
| [#2129](https://github.com/AtomicBot-ai/atomic-agent/pull/2129) | Rinviata | Area mentions esclusa; radici dinamiche, alias/junction e directory sign-in richiedono inventari real-time del fork prima di W37.1. Prova: `src/tui/file-mentions/README.md`<br>`src/tools/read-scope/read-scope-targets.ts`. |
| [#2139](https://github.com/AtomicBot-ai/atomic-agent/pull/2139) | Rinviata | Logbook escluso; cap 51a app e nomi oltre 200 UTF-16 restano requisiti di una futura CLI, senza abilitare la cattura. Prova: `docs/user/upstream-2026-11-triage.md`. |
| [#2143](https://github.com/AtomicBot-ai/atomic-agent/pull/2143) | Rinviata | Logbook escluso; parser deve rifiutare l'intera modifica oltre 200 UTF-16 senza perdere esclusioni precedenti. Nessun port dell'area. Prova: `docs/user/upstream-2026-11-triage.md`. |

## F — #2259 e i 314 commit nuovi: nessun port

Solo valutazione F: install_page aggiunge persistenza installatore anche senza consenso analytics e nuova dimensione di provenienza. Whitelist articolo e rimozione query riducono i dati ma non sono consenso. Il reader usa readFileSync senza limite e segue il path; prima servono byte/file regolare, inventario protetto, opt-out/offline/incognito end-to-end e decisione del proprietario. Nessun port.

Il nuovo intervallo `6a041d188..4557b66eb` contiene **314 commit Git = 194 senza merge + 120 merge**. `upstream:status` conta 194 nuove sorgenti e passa da 811 a 1.005; i merge non sono altri 120 feature port. [Inventario completo, uno stato per SHA](upstream-import-2026-12-08-new-commits.json).

Ogni commit è assegnato a tutte le aree toccate; i merge usano il delta sul primo genitore. Le righe di area non sono quindi additive. Nessun nuovo commit dopo 6a041d188 è stato portato, anche quando il risultato nuovo è pulito. Il risultato status sul riferimento 4557b66eb è riportato sopra e nel JSON.

| Area | Sorgenti | Merge |
|---|---:|---:|
| agent | 7 | 10 |
| analytics | 7 | 11 |
| approval | 5 | 6 |
| channels | 2 | 4 |
| cli | 10 | 13 |
| config | 7 | 10 |
| docs | 14 | 13 |
| error-reporting | 1 | 4 |
| eval-agents | 2 | 4 |
| fit-test | 1 | 4 |
| github | 3 | 4 |
| hooks | 1 | 4 |
| http | 12 | 14 |
| import | 3 | 6 |
| integrations | 1 | 4 |
| llm | 28 | 23 |
| local-llm | 8 | 10 |
| mcp | 3 | 5 |
| memory | 1 | 4 |
| mentions | 4 | 8 |
| plugins | 6 | 7 |
| privacy | 9 | 8 |
| prompt | 3 | 6 |
| recipes | 2 | 4 |
| root | 4 | 6 |
| runtime | 40 | 32 |
| sandbox | 11 | 11 |
| scripts | 0 | 1 |
| session | 13 | 14 |
| skills | 1 | 4 |
| starter-skills | 1 | 4 |
| starter-suggestions | 2 | 2 |
| tools | 69 | 47 |
| tui | 60 | 39 |

Per il successivo triage: analytics/installer richiedono consenso e opt-out; runtime/HTTP/provider/MCP e sandbox richiedono policy/egress e provenienza; privacy/mentions richiedono scope, inventari e vault; TUI/docs/test vanno separati dalle dipendenze sensibili contenute nei merge. Questa classificazione per area è un censimento, non una nuova approvazione dei delta.

## Ledger e conteggi finali

354 numeri unici; le 119 voci B/E sono tutte riesaminate. Le prove nel ledger registrano SHA e file: un file presente soltanto in una proposta reca lo SHA di quel branch, non quello di main.

| Stato | PR |
|---|---:|
| Avviabile, rinviata per dimensione/adattamento | 8 |
| Bloccata | 68 |
| Bloccata da prerequisito preciso | 21 |
| Esclusa: decisione del proprietario | 1 |
| Già nel fork | 9 |
| Già nel fork (censimento storico) | 165 |
| Già nel fork su main | 9 |
| Port parziale proposto | 5 |
| Port proposto | 1 |
| Proposta preesistente, non su main | 2 |
| Rinviata | 59 |
| Rinviata per sicurezza | 5 |
| Rinviata: decisione già documentata su main | 1 |
| **Totale** | **354** |

## Verifiche

I [risultati strutturati](upstream-import-2026-12-08-verification.json) riportano SHA, prove rosse e nomi dei fallimenti identici al main. Nessun test è stato disattivato, messo in quarantena o dotato di skip nuovo. Gli skip sotto sono guard di piattaforma preesistenti e non sono riportati come passaggi.

| Proposta | Fail-before | Verifica dopo |
|---|---|---|
| #466 SSE | 1 fallito / 2 passati | Area HTTP intera: 1.306 passati, 14 falliti identici a main (1.303 passati), 2 skip preesistenti. I tre test nuovi passano. |
| #467 until | 8 falliti / 3 passati sul main esatto | 2.115 passati e 147 guard di piattaforma preesistenti; ultimo gruppo cambiato 99 passati, compresi tutti i 28 test nuovi. |
| #469 setup | Moduli assenti su main: errore di caricamento, non rosso comportamentale; 10/12 fail sul candidato upstream non adattato | 81 passati, nessuno saltato, ripetuti dopo merge dell'ultimo main e hardening dei getter non enumerabili. |
| #470 MCP | 7 falliti su main b41d2bb24 | 323 passati, 1 skip preesistente; file nuovo intero nel gate. |
| #471 plugin | 1 fallito / 5 passati | 692 passati, stessi 13 fallimenti su main e candidato, 8 skip preesistenti. |
| #472 report vuoti | 2 falliti / 6 passati | 651 passati, nessuno saltato; trace, host/chat e nuove categorie conservati. |

### Lint

Eseguito prima di ogni PR: nessun nuovo errore. Ripetuto dopo l'integrazione main quando la base è cambiata.

### Import

`npm run imports:check`: nessun ciclo/eccezione aggiunti.

### Tipi dei test

`npm run typecheck:tests`: nessun errore nuovo sui 659 diagnostici esistenti. Nessuna allowance aggiunta. Una fixture di confronto main copiata nel worktree MCP è stata spostata fuori dal checkout prima del controllo definitivo; non appartiene alla PR.

### Documenti

`npm run docs:check` eseguito prima delle PR. Le aggiunte descrivono soltanto i perimetri proposti; le righe di triage aggiornate appartengono alle PR riesaminate.

### Fallimenti già su main e riproduzione

- HTTP: `npx vitest run src/http scripts/run-windows-core-tests.test.ts` su main b41d2bb24 e sul candidato SSE. Stessi 14 nomi FAIL: 7 casi token-store, 6 GET /mcp e 1 scoped-auth. Il gruppo MCP presenta HTTPParserError/chunk size; nessuna differenza di fallimenti fra i due SHA.
- Plugin/skills: `npx vitest run src/plugins src/skills scripts/run-windows-core-tests.test.ts` sugli stessi due controlli main/candidato. Stessi 13 nomi FAIL: symlink EPERM Windows, script bash e cleanup del timeout eval. Nessun test escluso per far passare il candidato.
- Assenza/hold delle superfici rinviate sul main iniziale: 101 passati e i 6 GET /mcp falliti già censiti sopra. Sono prove dell'assenza delle superfici, non la ripetizione degli audit avversariali su candidati completi.

Non sono state eseguite qui nuove prove native macOS/Linux. Il test nuovo until esercita realmente il processo e il discendente su Windows; non certifica da solo le altre piattaforme.
