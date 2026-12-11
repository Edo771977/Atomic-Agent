# Import upstream — notte 15

Status: current
Owner: docs/reviews/

## Prima correzione — 11 dicembre 2026

Questa sezione prevale sullo snapshot originario per teste, dipendenze, test e CI. Main verificato: `1e19cdfacf`. Il proprietario ha unito #555/#556/#559 e #560/#561/#562; nessuna unione da questa chat. #562 è già unita al controllo finale, quindi non ne viene modificato il branch né rilanciata la CI della PR chiusa. Si correggono soltanto i rami esistenti #563/#564 e questo rapporto, **un commit di correzione per PR**, autore noreply e nessun identificativo di modello nel commit.

| PR | Head dopo la correzione | Dipendenza e comportamento |
|---|---|---|
| [#563](https://github.com/Edo771977/Atomic-Agent/pull/563) | `78783b1a7f` | main; cronologia maschera solo valori noti, trace conserva forma + valori noti |
| [#564](https://github.com/Edo771977/Atomic-Agent/pull/564) | `aac9fcdfaa` | dipende da #563 aggiornata; catalogo/config/TUI/ownership corretti |
| rapporto #565 | head e CI nella descrizione dopo il push | nessuna dipendenza di codice; il file non si autoreferenzia col proprio hash |

### #563 — sorgenti ordinarie conservate

Sulla vecchia testa `1e2302c2fe`, i nuovi controlli danno **43 passati / 6 falliti / 0 skip**: il codice ordinario con `apiKey = "fixture…"`, compose password e DSN veniva cambiato nella cronologia; il catalogo host/config non raggiungeva il commit; il masker noto-only non era disponibile. Dopo: **49/0/0**. Il test è rinominato `src/session/conversation-history-secrets.test.ts`.

`maskKnownSecretsDeep` riusa admission e walker dei valori noti, senza euristiche di forma. Il runtime passa esplicitamente `runtimeKnownSecrets(getConfig())` a loop → step → append → costruttore del turno, includendo env, chiavi inline, header segreti e credenziali emesse dai comandi. Argomenti effettivi non mutati; argomenti `finish`/`reply` lasciati intatti come UNMASKED_TOOLS. Reasoning del tool-call usa anch'esso solo valori noti. Trace sempre con il masker completo: nessuna riduzione della copertura env/config/host/processo. Prefisso stabile invariato.

Prove **simulate con funzioni/gate reali e filesystem reale**: tre file ordinari riscritti dalla cronologia e poi modificati con `os.fs.edit`, senza marker o rifiuto falso; env + config inline + header mascherati in args/reasoning; trace ancora mascherato per forma. Nuovo seam verifica il callback dal loop al commit. **20 ripetizioni Windows e 20 Linux dei 49 casi: 980 + 980 passati, 0 fallimenti/skip**. Area history/detector/output/step/prompt/trace: Windows **1366/0/66**, Linux **1370/0/63**; i 63 W10.2 opt-in non sono successi e le tre permission POSIX non sono eseguite su Windows. Suite aggiuntiva detector-boundaries: **8/0/0**. Mutazioni nuove **7 introdotte, 7 uccise**. Il README documenta che valori env inferiti di 8–15 caratteri senza exact vengono già sostituiti come sottostringa, ora anche in cronologia.

### #564 — regressioni esistenti e minori

I sei file segnalati: **base #563 453/0/63 → vecchia #564 387/66/63 → corretti 453/0/63 sui casi esistenti (454/0/63 con il nuovo caso config)**; il gruppo con i minori aggiunti passa **484/0/63**. Pin intenzionali a 134 descriptor con i cinque nomi app; nessuna modifica al gate W10.2, alle soglie o ai timeout. Il catalogo esposto con apps off conserva la parity già verificata. `tools.apps` è una branch fissa del config; default attesi allineati; JSDoc di `apps.enabled`, `settings-docs.generated.ts` e `docs/user/settings-reference.md` rigenerati col comando richiesto. Il parsing esplicito già usava il corto circuito: le fixture ora passano anche apps esplicitamente e un test prova default app indipendenti e mutabili.

`app_open` confronta l'id della sessione e il signal, non l'identità dell'oggetto active: il completamento di un turno nella stessa sessione non scarta una preview già approvata. Cambio di sessione e cancellazione restano rifiutati, normale richiesta successiva accettata. `/tools` passa il gate app al filtro condiviso. Per `trace replay` è scelta l'alternativa documentale richiesta: help, commento e README dichiarano che è diagnostico, ricostruisce il catalogo completo e **non esegue tool**; non attesta il catalogo runtime filtrato e può mostrare drift dovuto ai gate.

Il comando ampio richiesto, con **tutte** le aree step/config/prompt/app/sidecar/TUI più trace e compatibilità SDK, è eseguito Windows: **8956/0/99**, nessun errore di suite. Skip espliciti: W10.2 opt-in 63, renderer nativo Linux 27, POSIX private file 3, terminale reale 4, persona/config 1, case-insensitive file mention 1; nessuno disabilitato. I test corretti route/TUI/config sono ripetuti **20 volte per piattaforma: 1380 + 1380 / 0 / 0**. Mutazioni nuove: **4 introdotte, 4 uccise**. Prove simulate, filesystem e console host reali quando usati; nessuna nuova certificazione di UI umana o rete. La prova renderer/spia originale resta separata e non viene chiamata rieseguita. Composizione con #563 aggiornata: **Windows 3222/0/91, Linux 3248/0/65 con i 27 casi renderer nativi abilitati (una matrice di regressione, non venti nuove sonde)**.

Conservati i tentativi intermedi falliti: una sostituzione troppo ampia nei pin ha danneggiato le fixture conversation.history, corretta prima del commit ripartendo dagli stessi byte HEAD e limitando l'inserimento all'array. Quell'output parziale non è contato come verde. La fixture negativa della route cambiava session.id ma richiedeva ancora la chat precedente: la richiesta successiva è stata allineata al nuovo id, senza attenuare il rifiuto della sessione estranea. La prima fixture inline di #563 mancava di campi obbligatori TypeScript; completata senza cast e senza allowance nuove. I gate finali sono verdi: lint, imports:check (0 cicli/eccezioni), typecheck:tests (659 debiti invariati, nessun errore nuovo), docs:check. Tutta src/prompt eseguita; schemi/descriptor/parity app non modificati incidentalmente in questa correzione; nessun sidecar-event nuovo, mirror SDK verificato.

### #560 su main e seguito dichiarato

#560 è unita. Legge **solo elementi AT-SPI**: niente screenshot, niente input; al controllo su main nessun chiamante di produzione costruisce/abilita il replay screen. Le sonde/test non sono un consumer runtime. Resta come seguito il minore segnalato: uno scenario composto solo da passi screen viene ancora rifiutato quando `scenarioReplayAllowed()` è false o `userProfile` è impostato, anche se non avvia Chromium. Non viene corretto fuori dalle due PR assegnate.

La [snapshot della prima correzione](upstream-import-2026-12-11-night15-first-correction.json) contiene head, contatori, skip e mutazioni con hash degli artefatti, ricerca sentinel negli output positivi e CI GitHub reale. Il [ledger](upstream-import-2026-12-11-night15-ledger.json) registra le unioni esterne e la correzione senza cambiare identità/esclusioni o riattivare consumer. Merge-tree contro main e tutte le PR aperte verificato prima del push: **10 coppie, 6 pulite; quattro confronti con #437 hanno soltanto gli stessi tre conflitti preesistenti di main**. La CI del rapporto è letta dopo il push e riportata nella descrizione; job in corso/skipped non contati superati.

CI GitHub fotografata al 2026-12-11 15:40:44 UTC (UTC; Europe/Rome +01:00):

| PR | Head | Stato reale |
|---|---|---|
| #563 | `78783b1a7f` | [Prompt regression](https://github.com/Edo771977/Atomic-Agent/actions/runs/48814337725): skipped; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48814337264): in_progress; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48814337318): success; [LSP read isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48814337294): success |
| #564 | `aac9fcdfaa` | [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48815215061): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48815215349): success; Test non eseguito: base #563 |

---



Attività iniziata il **10 dicembre 2026**, conclusa l'11 dicembre, Europe/Rome. Il nome `upstream-import-2026-12-19.md` è quello richiesto per la sequenza delle notti: non indica la data delle prove. Prima del repository è stata attesa con `wait_threads` la conclusione della notte 14 (`01a26109-4a71-7d91-8ebd-fd3bf937f99b`) e letto il suo rapporto dal branch #559, non ancora unito. Letti AGENTS, census, rapporti 13/14, fork-scope, fork-differences e istruzioni/README delle aree modificate.

## Esito e ordine di revisione

Main iniziale `2269cbfc5b`; main finale `a7252b93a7`. Durante il lavoro il proprietario ha unito #554, #557 e #558: il prerequisito del renderer è quindi soddisfatto e B, inizialmente sospesa, è stata eseguita. **Nessuna PR unita da questa chat.** Nessun branch della notte 14 modificato. Le #555/#556 sono avanzate esternamente a `d1d6695603`/`680c344a4b`: il confronto finale usa queste teste.

| PR | Livello | Base/dipendenze | Risultato |
|---|---|---|---|
| [#560](https://github.com/Edo771977/Atomic-Agent/pull/560) | [sicurezza] | main, indipendente | Passi screen read-only nel replay Linux host-only, spenti senza opzione |
| [#561](https://github.com/Edo771977/Atomic-Agent/pull/561) | [doc/test] | main, indipendente | Inventario dei gate; rileva anche i tool app quando la proposta viene integrata |
| [#562](https://github.com/Edo771977/Atomic-Agent/pull/562) | [doc/test] | main, indipendente | Guida delle sole funzionalità già unite, ancorata ad a7252b93a7 |
| [#563](https://github.com/Edo771977/Atomic-Agent/pull/563) | [sicurezza] | main | Correzione del leak di segreti noti in history/trace trovato dall'audit |
| [#564](https://github.com/Edo771977/Atomic-Agent/pull/564) | [sicurezza] | **dipende da #563**, base del branch #563; #554 già su main | sw5: cinque tool app opt-in e apertura raster dal sidecar, solo renderer isolato Linux |
| rapporto presente | [doc/test] | main, nessuna dipendenza di codice | Prove, inventario, ledger e piano di chiusura |

Ordine consigliato: #563 → #564; #560 e #561 indipendenti; #562 fotografa main e va aggiornata quando si uniscono nuove funzioni. Il rapporto segue la revisione delle proposte. Restano aperte #555, #556 e #559 della notte 14 e #437, estranea all'incarico. Il seguito E sull'attribuzione dei TCP iframe è **saltato** perché #555 è ancora aperta: non è stato toccato il suo branch né duplicata la correzione.

La [snapshot delle prove e della CI](upstream-import-2026-12-11-night15-evidence.json) registra teste, job, link e stato reale al momento del controllo. I job in corso non sono successi. `test.yml` scatta soltanto con base main: per la proposta app con base #563 la sua assenza è **non eseguita**, compensata da gate locali Windows/Linux, non chiamata CI verde. La CI del rapporto è verificata dopo il push e riportata nella descrizione della sua PR, evitando un riferimento circolare.

CI fotografata al 2026-12-10 23:11:05 UTC (nomi dei singoli job nell’evidenza):

| PR | Test | Altri workflow osservati |
|---|---|---|
| #560 | [success](https://github.com/Edo771977/Atomic-Agent/actions/runs/48656057832) | Self-host image: success; Bubblewrap isolation: success |
| #561 | [in_progress](https://github.com/Edo771977/Atomic-Agent/actions/runs/48667258317) | Prompt regression: skipped; Self-host image: success |
| #562 | [in_progress](https://github.com/Edo771977/Atomic-Agent/actions/runs/48667268361) | Prompt regression: skipped |
| #563 | [in_progress](https://github.com/Edo771977/Atomic-Agent/actions/runs/48664299633) | Self-host image: success |
| #564 | non eseguito: base diversa da main | Bubblewrap isolation: in_progress; Self-host image: in_progress |
| #555 | [in_progress](https://github.com/Edo771977/Atomic-Agent/actions/runs/48667521742) | Self-host image: success; Bubblewrap isolation: success; Prompt regression: skipped |
| #556 | [success](https://github.com/Edo771977/Atomic-Agent/actions/runs/48664378719) | Prompt regression: skipped; LSP read isolation: success; Bubblewrap isolation: success; Self-host image: success |
| #559 | [success](https://github.com/Edo771977/Atomic-Agent/actions/runs/48650995412) | Prompt regression: skipped |

## A — replay screen Linux

`createScenarioReplay({screenLinux:{enabled:true,...},...})` accetta il passo chiuso `{kind:"screen"}`. L'opzione appartiene al chiamante host, non al file scenario né a un nuovo toggle persistente. Spenta o piattaforma non Linux: rifiuto prima di desktop/browser con indicazione della condizione necessaria. Non si aggiungono input, screenshot, recorder o esposizione al modello. Un replay solo screen non avvia Chromium; vuoto e browser ordinario mantengono il comportamento precedente.

Ogni acquisizione passa dal gate reale dell'adapter: `screen_capture`, `askEveryLevel`, decisione esplicita, una tantum. Un grant di categoria non evita il passo successivo. Trust verificato dopo l'approvazione e dopo la cattura: cambiare il contenuto richiede nuovo trust. Restano omissione dei valori sensibili, mascheramento di nomi/valori completi, bounds #548 e mascheramento centralizzato #543. Nessuna immagine o snapshot viene salvato nello store scenario.

| Prova | Tipo | Esito |
|---|---|---|
| Test prima del codice sulla base main | simulata | 16 fallimenti: contratto screen assente |
| Fixture AT-SPI e gate reali, identità/capture simulate | simulata | 16 casi × 20 Windows e × 20 Linux = 320 + 320 passati, 0 fallimenti/skip |
| GTK3 reale in Xvfb/D-Bus/AT-SPI, identità /proc e helper reali | eseguita | 20 sonde, 40 passi ordinari, 40 consensi screen_capture; risposte umane simulate esplicitamente |
| Screen/contratto/prompt Windows; replay/gate/store con Chrome reale | eseguita + seam simulate | 634/0/0 e 67/0/0; symlink/junction, sottocartelle, spazi, 8.3 e unità non C: |
| Chromium/screen/store/prompt Linux | eseguita + seam simulate | 684/0/1; caso 8.3 Windows non eseguibile su Linux, passato su Windows |

La sonda riproducibile è `docs/reviews/upstream-import-2026-12-10-screen-replay-probe.mjs`. Sentinel nel campo della finestra assente da approvazioni/payload, trace di dispatch, risultato e store; valori sensibili omessi. Non è una prova della UI di approvazione né una misura di rete. Mutazioni: **10 introdotte, 9 uccise**. Sopravvive togliere il solo `forceOneShot` nel chiamante con `askEveryLevel` ancora presente: il consenso resta una tantum; non contata come uccisa.

## B — app sw5

`tools.apps.enabled`, default `false`, registra `app.list/read/create/update/delete`, con schemi chiusi e validazione degli argomenti a dispatch. Falso/assente conserva byte del catalogo filtrato, grammatica e prefisso. L'hash dei nuovi descriptor/schema è aggiornato intenzionalmente in `app-prefix-parity.test.ts`; le parity shell/LSP restano invariate. Worker Fusion e turni runtime escludono app; le allowlist headless restrittive richiedono il nome esatto, mai `app.*` da solo. Nessun messaggio runtime viene generato da questa slice.

Memoria notes abilitata e sessione non incognito restano necessarie. L'opt-in non concede scope: fuori dalle radici ammesse si chiede `fs_read_outside` una tantum per l'operazione sul solo store app. Le mutazioni mantengono il funnel write/Trash. La richiesta sidecar `app_open` richiede la sessione proprietaria attiva, approvazione esplicita `trust_config` una tantum sull'hash della pagina ammessa e mascherata, e ricontrollo dopo il consenso. Deny con smart-low resta vincolante. Il protocollo è specchiato nell'SDK, incluso il test di compatibilità.

L'apertura restituisce **solo un'anteprima JPEG**, 1280×720, al massimo 512 KiB prima di base64: non è una UI app interattiva. Nessun input o bridge runtime; niente HTML al frontend o preview durevole. Usa soltanto Chromium nativo nel renderer Linux Bubblewrap verificato, senza fallback; su Windows/macOS o isolamento non verificabile risponde con un errore che spiega prerequisiti e possibilità di riprovare con un umano. Il renderer è chiuso anche su errore/cancellazione. La pagina completa validata e mascherata (massimo 4 MiB) è distinta dalla lettura testuale bounded del tool (64 KiB).

| Prova | Tipo | Esito |
|---|---|---|
| App catalog sulla base main prima del codice | simulata | 13 fallimenti per default/API mancanti, non un exploit della base |
| Nuovi gate/catalogo/runtime/sidecar/parity/SDK e dispatch apps | simulata, filesystem Windows/Linux reale | 20 × (31 + 6) per piattaforma = 740 + 740 passati; gruppi filtrati dichiarati nell'evidenza |
| Anteprima Chromium/Bubblewrap e store reali | eseguita; decisione umana simulata | 20/20 app ordinarie; JPEG 18.003 byte; 20 controlli spia raggiungibili, poi **0 TCP e 0 HTTP** complessivi durante apertura/chiusura |
| Limite JPEG dopo rafforzamento della fixture | simulata | 20 ripetizioni Windows + 20 Linux, 40 passati; JPEG valido troppo grande rifiutato, uso ordinario successivo accettato |
| Area app/prompt/dispatch/grammatica/runtime/SDK Windows | eseguita + seam simulate | 774/0/27: i 27 casi nativi Linux non eseguiti su Windows |
| Medesima area Linux con renderer nativo abilitato | eseguita + seam simulate | 799/0/2; due casi nativi Windows passati sull’host Windows |

Sonda: `docs/reviews/upstream-import-2026-12-10-app-ui-probe.mjs`. Sentinel mascherato prima del renderer, assente in gate, payload e risposta; anteprima ispezionata visivamente con placeholder redatto e contenuto ordinario leggibile. I file sorgente locali integri rimangono nello store; il test non pretende di cancellare un segreto che la persona ha salvato nell'HTML. History/trace dipendono dalla #563. Niente prova Telegram end-to-end aggiunta: sw5 non registra un'apertura Telegram e i sink non testati non sono dichiarati certificati.

Mutazioni sw5: prima matrice **14 introdotte, 13 uccise**. Il limite JPEG sopravviveva perché la fixture sovradimensionata aveva anche un'intestazione invalida. Fixture corretta, test verde sul prodotto e rosso togliendo il limite: **14/14 vincoli mutati rilevati nella matrice finale**, conservando anche il primo risultato. Nessun vincolo disattivato.

## C — audit trasversale e correzione separata

`src/prompt/gated-tools-inventory.test.ts`: dieci casi già verdi sulla base (nessun RED prodotto inventato), ripetuti 20 volte = 200/0/0. Area inventario/prompt/CLI/runtime/dispatch: Windows e Linux 547/0/0. Composizione con sw5 nel checkout separato: altri 20 giri, 200/0/0. Gli host-only non hanno una allowlist modello o categoria catalogo: l'assenza è verificata e i controlli inapplicabili sono dichiarati.

| Tool/funzione importata | Default catalogo/grammatica/prefisso | Worker/runtime | Allowlist headless | Categoria/consenso e Deny smart-low |
|---|---|---|---|---|
| #1905 os.code.lsp | assente, off/false identici | escluso dai consumer non ammessi, dispatch verificato | solo nome esatto | trust_config una tantum, umano dopo Deny; avvio reale LSP non parte dell'inventario |
| #1680 screen.elements Linux | host-only assente, opzione off inerte | nessuna registrazione; replay conserva filtro esplicito | N/A host-only | adapter reale screen_capture askEveryLevel/oneShot, capture simulata; normale acquisizione nativa in A |
| #1691 store/replay | host-only assente, nessun toggle/catalogo nuovo | registry privato sotto filtro del turno | N/A host-only | trust per contenuto più gate del passo; Deny/ripartenza ordinaria in A |
| #2047 renderer, app.open UI | host-only assente; route UI assente off nella proposta | nessuna chiamata modello/worker | N/A UI | trust_config umano una tantum in B; niente esecuzione su piattaforma non verificabile |
| #2047 app.list/read | assenti off; parità esplicita nella proposta | esclusi in B e inventario composto | nomi esatti | fs_read_outside se necessario; nessuna concessione implicita di scope |
| #2047 app.create/update/delete | assenti off, schema chiuso | esclusi in B e inventario composto | nomi esatti | funnel write/Trash esistente, Deny smart-low e successivo consenso ordinario verificati |
| #2001 headless | opzione CLI esplicita, non introduce un tool | policy restrittiva, non un aumento di autorità | consumer reale verificato sopra | funnel dei tool invocati; nessun consenso headless automatico aggiunto |
| #1756 gate approvazioni | infrastruttura esistente, non una nuova voce catalogo | gate condiviso a dispatch | N/A infrastruttura | usato realmente nei test Deny/smart-low e nuovi consensi sopra |
| #1827 cache/lease senza MCP | infrastruttura sandbox, non un tool/prefisso | nessun nuovo consumer esposto | N/A infrastruttura | nessuna modifica; prova nativa macOS ancora mancante, non certificata dall'inventario |

L'estensione dell'audit ai sink ha trovato un buco reale: valori di credenziale **già noti** negli argomenti/ragionamento di `assistant_tool_call`, metadata trace, completamenti grezzi e argomenti trace. PR **#563 separata [sicurezza]**: mask centrale prima della retention/emissione, nessuna mutazione dell'input esecutivo ordinario. RED main 1 passato/6 falliti; GREEN sette casi, 20 giri = 140/0/0, Windows/Linux area session/trace/prompt 559/0/0 ciascuna. Mutazioni **4/4 uccise**. Prove simulate con funzioni e collector reali; non prova server LSP o segreti arbitrari non riconosciuti. Cataloghi environment/configurazione/host coperti, nessuna credenziale esportata nell'ambiente.

## D, gate, fallimenti e non eseguiti

La guida della #562 descrive solo main a7252b93a7: `tools.lsp.enabled`; host API screen/replay/store; renderer Linux host-only; nessun toggle app o UI ancora uniti. Conserva i limiti delle letture LSP anche Linux finché #556 è aperta, e quelli dei client legacy Windows/macOS. Dopo l'unione sw5 il README della proposta documenta `tools.apps.enabled`, memoria/scope e preview raster; dopo #560 il suo contratto documenta l'opzione screen del replay. Nessuna promessa sulle proposte come se fossero main.

Prima di ciascuna PR: lint, imports:check (0 cicli/eccezioni), typecheck:tests (**659 debiti espliciti invariati**, nessun errore nuovo), docs:check e tutta src/prompt verdi. Mirror sidecar/SDK verificato in B. Test nuovi con processi/browser/tempi/filesystem ripetuti 20 volte, senza cambiare timeout. Windows reale comprende spazi, sottocartelle, junction/symlink, 8.3 e unità subst non C:. Schema/parity app cambiati di proposito, nessun hash incidentalmente rigenerato.

Conservati i primi giri rossi: sw5 2/11 e poi 13/0 sui gate isolati; integrazione 606/8 mostrava compattazione delle descrizioni non allineata, fixture all-open e composizione del filtro runtime anche con opzione off. Correzioni prima delle prove finali, nessun test saltato per far passare il gate. Avvio Linux iniziale del replay fallito per `.vite-temp` sul volume dipendenze read-only; `--configLoader runner` corregge l'ambiente. Non è attribuito al prodotto. Nessun nuovo fallimento finale da giustificare come già presente su main.

Non eseguiti: nativo macOS; backend screen Windows/macOS non implementati; renderer app Windows/macOS non verificabile e intenzionalmente rifiutato; UI umana di approvazione (decisioni simulate); Telegram end-to-end con i nuovi sentinel. I 27 test renderer Linux saltati su Windows sono eseguiti nella suite Linux. Il caso 8.3 saltato su Linux è eseguito Windows. I `-t apps:` e il test JPEG filtrano rispettivamente altri 32 e 12 casi esistenti: sono selezioni mirate, non disattivazioni, e le suite intere sono state eseguite separatamente. Nomi esatti degli skip nell'evidenza. Promptfoo segue il gate opzionale preesistente CI, non viene contato passato quando skipped.

`git merge-tree --write-tree`: pulito con main, le PR aperte notte 14 (anche #559), e fra le proposte della notte 15. Con #437 restano **gli stessi tre conflitti preesistenti di main** in upstream-2026-11-triage, agent-loop e tui-command; nessuna risoluzione nei contenuti esclusi. La verifica non dichiara quella PR unibile. Ogni proposta resta sotto 1200 righe, autore noreply e nessun identificativo di modello/trailer. Ricerca sentinel negli artefatti positivi: risultati e conteggi nell'evidenza; fixture, RED e mutazioni intenzionalmente esclusi dalla ricerca di leak.

Riparazione minima del repository condiviso: fetch rifiutava la ref non valida `refs/remotes/origin/main (1)`, duplicato OneDrive di 41 byte. Spostato solo quel file ordinario, preservandolo con SHA-256 `2BF1C8DB605443C538F2AAA457A3E16CA41BEB61C2483DD2B4EE0B391EFDF048` in `night15-assets/ref-backups/origin-main-conflict-2026-12-10.txt` nel workspace. Nessuna ref valida o branch altrui sostituiti/cancellati. Working tree di partenza con modifiche preesistenti lasciato intatto; lavoro in checkout isolati.

## F — upstream e ledger

`upstream:status` prima e dopo: upstream `898d119cafc5a4fb3c793fa15f67524debc98ea8`, **1034** commit; **119 identical / 21 presente / 66 pulito / 828 conflitto**, invariati. Fork prima 2269cbfc5b, dopo a7252b93a7. Nessun nuovo commit sorgente: nessuna nuova classificazione o sotto-wave inventata. Questi sono contatori di equivalenza di commit interi, non il numero di funzioni concluse.

Il [ledger notte 15](upstream-import-2026-12-11-night15-ledger.json) eredita con git ref e digest l'overlay della #559 e, attraverso questo, il ledger notte 13: **355 identità**, sette aggiornate, 348 invariate; categorie storiche 186/149/5 e 15 esclusioni #475 conservate. #2001/#1756 complete; #1827 implementata con prova macOS mancante; #1905 funzione completa ma #556 non unita; #2047 sw4 ora unita e sw5 proposta; #1680/#1691 passi screen read-only proposti, recorder/input e altri backend non completati. Nessuna PR intera promossa a completa per una sola slice.

## Cosa manca per chiudere le importazioni

Stime orientative di lavoro dopo revisione, non promesse di unione. La coda autorizzata qui è quella delle sette identità aggiornate. Le 149 categorie storiche bloccate non diventano 149 import da eseguire: restano i motivi individuali del ledger ereditato. Riaprirle richiede un incarico coerente con fork-scope, non una stima fittizia di port completo.

| Voce aperta | Possibile nel cloud/checkout | Host reale, comando e criterio esatto | Stima |
|---|---|---|---|
| #1680 + #1691 lettura screen/replay | Revisionare #560 e ripetere fixture/GTK Xvfb; nessuna dipendenza da #555 per il nuovo passo | Desktop Linux con session bus: `node --import tsx docs/reviews/upstream-import-2026-12-10-screen-replay-probe.mjs`, 20 volte dopo #560. Attesi 2 passi/2 consensi per giro, nessun sentinel nei sink verificati, normale campo leggibile, nessuno snapshot durevole. GTK/Xvfb eseguiti qui non certificano la selezione di una finestra della persona | 0–1 notte per review/host |
| #1691 recorder/UI e screen input | Definire separatamente contratto/approvazioni e test prima del codice; input non autorizzato da questa slice read-only | Desktop Linux/Windows/macOS: prima implementare test nativo della futura azione; oggi `npx vitest run src/tools/browser/scenario-replay-screen.test.ts` verifica solo la lettura. Non esiste un comando nativo di input funzionante da dichiarare superato | 2–3 notti per Linux; altre piattaforme separate |
| #1680 backend Windows/macOS | Fixture e confini di identità/sensibilità, nessuna falsa emulazione di AT-SPI come backend nativo | Windows: `npx vitest run src/tools/os/screen/screen-linux-adapter.test.ts`; macOS stesso comando: atteso unsupported prima della capture, uso Linux resta accettato. Per chiudere il port serve poi una prova UIA/Accessibility di app ordinaria con campo password e sentinel, 20 acquisizioni/20 consensi e zero leak; test nativo da scrivere col backend | 2–3 notti per piattaforma + host |
| #2047 sw5 catalogo/preview | Revisionare #563 → #564, gate catalogo/parity/SDK e probe Linux; aggiornare guida main dopo merge | Linux con Bubblewrap/native Chromium: `ATOMIC_AGENT_REQUIRE_BWRAP=1 ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH=/usr/lib/chromium/chromium npx vitest run src/tools/app/app-renderer.test.ts`; poi sonda app-ui 20 volte. Attesi app ordinaria renderizzata, 0 TCP/HTTP allo spia dopo controllo positivo e nessun orfano. Sidecar UI umana: `app_open` dopo enable+restart, consenso richiesto, JPEG leggibile, Deny resta tale con smart low | 1 notte review/UI host; interattività ulteriore 1–2 |
| #2047 renderer Windows/macOS | Contratti e prove simulate, nessun fallback. Restano non supportati finché isolamento rete non è attestabile | `npx vitest run src/tools/app/app-renderer.test.ts` su ciascun host: oggi rifiuto verificabile, casi Linux non eseguiti. Per abilitare: nuovo backend con spia TCP/HTTP indipendente da CSP/route, controllo positivo, 20 giri, 0 connessioni e processo ordinario accettato; comando nativo del nuovo backend da introdurre prima del codice | 2–4 notti per piattaforma, fattibilità da verificare |
| #1905 confine letture | Revisionare #556 senza modificarne il branch; mantenere limiti Python/provenienza della sua ultima testa, non il vecchio riassunto | Linux TSLS/Pyright: comandi e matrice nativa della #556; `npx vitest run src/tools/os/fs/lsp src/prompt` dopo merge. Windows/macOS stesso gate + prova server legacy con libreria esterna ordinaria e sentinel fratello: nessun port dichiarato concluso senza test nativo distinto; non basta mascherare URI | 1 notte review Linux; 2–3 per piattaforma/legacy |
| #1827 cache/lease macOS | Fixture e Linux non sostituiscono Seatbelt; implementazione già su main | Su macOS reale con `/usr/bin/sandbox-exec`: `npx vitest run src/sandbox/sandbox-cache-mount-proof.test.ts -t "macOS native cache mount isolation"`, 20 volte. Atteso ogni giro 1 passato, 0 skip/fail: shared cache resta `original shared bytes`, progetto `normal project accepted`, cache privata scrivibile. Non eseguito qui | 1 notte/host |
| #555 residuo TCP iframe | Non lavorare sul branch aperto; preparare piano di attribuzione senza proclamare zero rete | Windows e desktop Linux: ripetere 20 volte la matrice `npx vitest run src/tools/browser/browser-request-guard.test.ts`, aggiungendo prima strumentazione PID/socket/fase. Dato ereditato: per piattaforma 40 TCP/40 casi, 0 HTTP/byte, causa ignota. Successo della futura correzione: controllo spia positivo, 0 TCP proibiti e documento principale consentito ancora leggibile | 1–2 notti dopo review/nuovo incarico |
| #2001, #1756 | Complete, mantenere regressioni allowlist/gate nell'inventario | Nessun nuovo port o gate host richiesto dall'incarico | 0 |
| #1855, #1867 e consumer persona congelati | Nessun broker, consumer o hook costruito. Nessuna riapertura di esclusioni #475 | Nessuna prova host autorizza da sola lo scongelamento; serve decisione del proprietario | fuori stima autorizzata |

Restano escluse integralmente le aree e gli ID indicati nell'incarico (#475 e #2259/#1600/#1672/#1926/#2302–#2306); project-path-rules e preferiti cloud #437 intatti. Una condizione non verificabile lascia un errore che spiega come richiedere nuova decisione umana o soddisfare i prerequisiti, senza concedere un fallback aperto.
