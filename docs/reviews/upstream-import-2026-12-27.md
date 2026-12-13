# Notte 23 — primo consumer replay browser

Status: review
Owner: docs/reviews/

Data reale delle prove: **13 dicembre 2026**, Europe/Rome. Il nome di consegna
`2026-12-27` è quello richiesto dal proprietario, non la data delle prove. Base
iniziale `main` aggiornato: `fedc8b330135e6849a210b8ab4d86ac161598c9e`, con #587.
#588 e #589 erano aperte al controllo iniziale: lette soltanto, nessun loro ramo
modificato o unito da questa attività. Durante le verifiche il proprietario le
ha unite: entrambi i branch della notte 23 sono ora su main `0173afad59444fc926568efb3ab95a5e6e40d0ad`.
La sezione 2 della proposta è stata consultata sul ramo
`codex/night22-proposal-report`, commit `a60ad1816d`, senza importarla. Scelta del
proprietario: candidata 2. Il consumer iniziale è `b9c07f2c06`, corretto dopo
la revisione in `509511f532`; questa PR documentale descrive la proposta
separata e non ne importa il codice.
Entrambe le PR hanno base main diretta, senza dipendenza impilata.

## Collegamento proposto

La TUI offre `/scenario list`, `save <project-file.json>`, `trust <name>` e
`replay <name>` dietro `browser.scenarios.enabled=false` per default. Nessun tool
nel catalogo del modello, endpoint sidecar, recorder o passo screen. La guida
include attivazione, approvazioni e un JSON ordinario senza segreti.

`src/runtime/scenario-consumer.ts` compone store e replay con i guard reali di
bootstrap: read/input, egress per cartella, read-taint, untrusted output,
approvazioni, masking centrale e Playwright dell'agente. `runScenario` appartiene
al servizio turni esistente: acquisisce una sola volta il FIFO, rilegge nascita e
cartella della sessione, registra/rilascia il turno nativo delle chat salvate e
propaga cancel. Le chat differite autentiche restano senza riga. Non
chiama inferenza, `runTurn` o `executeTurn` dentro un lock già acquisito. I grant
della sessione sono isolati per l’operazione e ripristinati salvo una revoca
esplicita; le decisioni locali non escono. Il trust resta separato.

Il salvataggio controlla file regolare e identità prima/dopo ammissione e lettura
da descriptor, con tetto 256 KiB e target canonico nel progetto. `store.save`
mantiene la propria approvazione di scrittura; l'import revoca il trust di quel
nome anche per dati identici. Parametri senza default in una schermata Ink
privata, fuori da composer, reducer e bus. I valori segreti sono mascherati
anche nei sink dopo dispatch; quelli ordinari possono comparire in pagina,
trace e anteprime. Nessun default viene salvato dal consumer.
I risultati sono mascherati, bounded e marcati non fidati; i rifiuti conservano
una via di recupero umano senza ripetere automaticamente un'azione incerta.

Il contratto inerte `SCENARIO_CAPABILITY` resta tale: non è il nuovo switch del
consumer. Nessuno schema o descrizione di tool è cambiato; nessun hash/pin prompt
è stato allentato. `sidecar-events.ts` e il mirror SDK non sono stati toccati.

## Vincolo → test

Ogni rifiuto nuovo ha un controllo di uso ordinario accettato. I test qui sotto
sono **simulati**, salvo le due righe native esplicitamente marcate **eseguite**.

| Vincolo | Test e prova |
|---|---|
| Default off, zero letture/scritture/browser, parità | `scenario-consumer.test.ts`: `disabled … zero access`; `scenario-turn.test.ts`: `default/off parity … zero session/store/queue/consumer access`; config assente = false; suite prompt completa. |
| File di progetto, sottocartella, spazi/Unicode | `imports from a project subfolder …`; `scenario-consumer-files.test.ts` e `scenario-consumer-e2e.test.ts` (**eseguite**, opt-in). |
| Fuori scope e symlink uscente | `save refuses scope/symlink …`, seguiti da file normale accettato; junction uscente rifiutata e alias interno accettato nella prova FS **eseguita**. |
| Input protetto, regolarità, dimensione | `save refuses protected/directory/oversize …`; prova FS **eseguita** del rifiuto protetto e recupero. |
| Sostituzione/crescita prima e durante lettura | `save refuses replaced/grew/replaced-during-read/grew-during-read …`; sostituzione/crescita all'ammissione nella prova FS **eseguita**. |
| JSON invalido, screen | `save refuses json/screen …`; `refuses screen content before trust and browser creation …`; nessun `screenLinux` nelle dipendenze del replay. |
| Trust per contenuto e sessione, nessuna eredità al riavvio | `changed trust between steps …`; `does not inherit content trust when a session id is reused by another birth`; il turno passa la nascita reale. Suite store esistente; prova FS **eseguita** con altro session ID, nuova istanza consumer e reimport identico non fidato. |
| Deny blocca ogni passo successivo | `a denial stops later steps …`; nessun click/navigazione successiva, poi nuova decisione umana ordinaria accettata. |
| Bersaglio ambiguo | `refuses an ambiguous live target …`, poi target unico accettato. |
| Browser personale rifiutato, agente accettato | `refuses personal/policy browser ownership …`; replay Chromium nativo **eseguito**. |
| URL policy, offline, egress | `refuses blocked/offline/egress URL admission …`; suite browser/replay esistente per redirect; server spia nativo con blocco esplicito e controllo positivo (**eseguito**). Nessuna conclusione zero TCP/SNI. |
| Incognito/memoria off | `incognito/memory refuses before any access …`, poi contesto ordinario accettato; viene passato il vero stato della sessione. |
| Parametro segreto e browser_secret | `keeps secret parameters out of trace/approval payload/store/result sinks …`; `approvalRequestPayload` reale nel test simulato; scan nativo di stato, storia, trace e log senza sentinel. |
| Annullamento e risposta tardiva | `cancelled parameter …`, `late parameter after the five-minute deadline …`; port privato rifiuta risposte stale; risposta mai digitata/inviata ai sink. |
| UI privata, niente cronologia/log/bus | `scenario-private-input.test.tsx`: TUI Ink reale simulata, invio comando, sentinel nascosto da tutti i frame/eventi, nessuna submit al modello, freccia cronologia; `scenario-command.test.ts`. |
| 200 passi, 60 secondi, 16 KiB | `enforces 200 steps …`, `enforces the fixed 60-second …`, `bounds Unicode output …`; `keeps the complete replay presentation … within 16 KiB` include metadati. Clock e backend mock, nessuna attesa nativa del budget. |
| Lock, contesto e cleanup del turno reale | `scenario-turn.test.ts`: servizio turni e FIFO reali, dipendenze in memoria; una sola enqueue, sessione fresca, contesto browser/eventi/approval, annullamento in coda, errore/cancel/nascita stale/errore di mark e rilascio. Bootstrap completo nella prova E2E **eseguita**. |
| Windows 8.3, drive diverso da C:, symlink | Prova FS **eseguita**, gate esplicito, `.ShortPath` effettivamente contenente `~`, SUBST su drive libero, junction interna accettata/uscente rifiutata. Nessun file personale. |

## Verifiche e mutazioni

Test-first **simulato** su sorgenti `main` non modificati: 7 test config falliti,
consumer assente (suite non raccoglibile), zero passati. Non si trasformano errori
di import in asserzioni eseguite. Comandi TUI prima del collegamento: 4 falliti /
2 passati. Il test aggiuntivo sul tetto complessivo di output è prima fallito e
poi passato. Le invarianti preesistenti del replay sono testate con il motore
vero e backend mock, senza spacciarle per regressioni nuove su main.

Mutazioni manuali **simulate**: **15 distinte introdotte / 15 uccise / 0 sopravvissute**,
baseline finale 65/0. Coprono default, scope, input protetti, revisione file, screen,
privacy, trust all'import, risultato rifiutato, browser proprio, masking host,
tetto passi, risposta privata stale, output totale, attività TUI e nascita di sessione.
Le serie precedenti 12/12 e 14/14 sono state ripetute con i guard aggiunti; non
sono conteggiate come mutazioni distinte ulteriori. Ogni uccisione contiene fallimenti di test;
nessun errore di compilazione/import o timeout è contato come uccisione.
Il [riepilogo delle mutazioni](upstream-import-2026-12-13-night23-mutations.json)
contiene nomi e test che le uccidono.
Per riprodurle su un checkout sacrificabile:
`python docs/reviews/upstream-import-2026-12-13-night23-mutations.py <checkout> <directory-evidenze>`.

Verifiche **simulate**: 2410 passati / 0 falliti / 3 saltati nell'insieme
config/prompt/consumer (467 prompt); dopo il guard nascita, 36/0 nei test
interessati. Le suite scenario esistenti hanno 98/0/0: contratto dati/inerzia
**simulati**, store e browser con fixture native **eseguiti**. Il rapporto
documentale ha 467/0/0 prompt **simulati**. Lint, import e typecheck dei due
branch sono **eseguiti**; 659 debiti test invariati e nessun errore nuovo.

Le prove native richiedono `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` o
`ATOMIC_AGENT_SCENARIO_REPLAY_FS=1`; senza gate sono saltate. Usano soltanto
Chromium dell'agente, progetti/stato/server propri e nessun dato personale.
La prima fixture è stata corretta prima della misurazione valida. Un primo
controllo con `kill(pid,0)` contava handle Windows di processi terminati; il
successivo inventario per solo PID ha avuto un fallimento al giro 13 (un PID).
Questo fallimento resta dichiarato e non è attribuito retroattivamente: quella
misura non registrava la nascita. La serie finale identifica processi propri con
PID **e data di creazione**, conservando l'assert zero residui e gli stessi timeout.
Nessun browser personale viene terminato. La prima serie con nascita ha passato
20/20 giri, incluso un PID realmente riusato con nascita diversa. La ripetizione
dopo il guard aggiuntivo della nascita di sessione ha avuto un timeout al giro 6
(30 s), con zero processi propri residui; l'attribuzione al carico concorrente
non è provata. Non si aumenta il timeout. Le verifiche di stabilità sul sorgente
finale e i conteggi sono riportati nell'evidenza, senza cancellare questi fallimenti.

**Serie conclusiva della prima proposta #591 (`b9c07f2c06`), eseguita:**
20/20 ripetizioni complete, 40/40 verifiche native passate, zero fallimenti.
Per giro: 2 HTTP alla pagina propria, 0 HTTP bloccati alla spia e 1 controllo
positivo; aggregato 40 / 0 / 20. Zero identità di processo proprie residue,
sentinel assente da tutti i sink controllati. Dopo i controlli host pesanti la
serie gira da sola, con gli stessi assert e timeout di 30 s; nessun processo o
test preesistente è modificato. La bozza può passare alla revisione.

Stato finale delle verifiche e delle 20 ripetizioni: vedere
[evidenza della notte](upstream-import-2026-12-13-night23-evidence.json).
I gate lint, imports:check, typecheck:tests e docs:check sono prove **eseguite**;
i test con fixture/mock sono **simulati** anche quando Vitest gira sull'host.
La suite Vitest intera locale è **non eseguita**: base diretta main, nessuna PR
impilata. Linux/macOS nativi sono **non eseguiti**. Le instabilità note W10.2,
sandbox-git-integration e Chromium scenario-replay non vengono modificate,
saltate o messe in quarantena.

## Upstream, ledger e coordinamento PR

`upstream:status` **eseguito** prima/dopo fetch reale: upstream
`898d119cafc5a4fb3c793fa15f67524debc98ea8`, 1034 commit, 119 identical /
21 presente / 66 pulito / 828 conflitto. Zero nuovi commit, quindi nessuna nuova
classificazione/importazione. Il ledger nuovo deriva dal ledger operativo di
main con le chiusure Windows della #587 e la riga CJK della #589; aggiunge
soltanto `#1691 replay browser` al ledger operativo della notte 22.
Le altre decisioni e i conteggi storici sono conservati, senza ricensirli.

Fotografia storica delle PR alla prima consegna (stato corrente nella
correzione in fondo; il proprietario ha unito #588/#589, questa attività nessuna PR):

| PR | Livello / base | Ordine e CI GitHub reale |
|---|---|---|
| #437 | titolo storico senza livello / main | Fuori perimetro. Workflow Test failure; TUI, Self-host e Bubblewrap success. |
| #590 | [sicurezza] / main | Nucleo media-text inerte comparso durante il lavoro, fuori perimetro. Ramo letto soltanto per merge-tree; nessun codice importato. Snapshot: Test/LSP/Self-host/Bubblewrap success. |
| #588 | [sicurezza] / main | Ora unita dal proprietario; Test, LSP, Self-host e Bubblewrap success all'head `05b01db956`. |
| #589 | [doc/test] / main | Ora unita dal proprietario; Test e LSP success, Prompt regression skipped all'head `a60ad1816d`. |
| #591 consumer notte 23 | [sicurezza] / main diretta | Dopo i prerequisiti ora uniti. Pubblicata in bozza durante la stabilità finale; snapshot: Test in corso, LSP/Self-host/Bubblewrap/TUI success. Stato CI dopo push nell'evidenza e nella PR. |
| #592 rapporto notte 23 | [doc/test] / main diretta | Report e ledger indipendenti dal codice della proposta. Snapshot all'head `aba449d0c0`: LSP success, Test in corso. Ordine di revisione: #591 → #592, nessuna PR impilata. La CI dell'ultimo commit di metadati viene riletta e riportata nella descrizione PR; uno snapshot precedente non certifica un nuovo head. |

`git merge-tree --write-tree` **eseguito**: pulito con main (che include #588/#589)
e con #590; pulito anche tra le due PR proprie. Con
#437 restano i tre conflitti del controllo main/#437:
`docs/user/upstream-2026-11-triage.md`, `src/agent/agent-loop.ts`,
`src/tui/tui-command.ts`. Compatibilità globale con #437 non dichiarata; nessun
ramo o codice riservato è stato modificato. Due PR proprie con merge-tree tra
loro verificato, senza impilarle. Autore noreply, nessun identificativo di modello o trailer,
UTF-8 e whitespace verificati.

## Limiti e sotto-wave successive

Il limite #555 è chiuso: gli HTTP guard non garantiscono zero TCP o SNI; nessuna
nuova attribuzione. Una pagina può cambiare dopo l'ispezione; target unici e
controlli live riducono il rischio senza eliminarlo. Azioni parziali restano tali,
senza rollback o ripetizione automatica.

Stime residue, **non prove eseguite**: esposizione come tool al modello 1–2 notti
(catalogo, ruolo, schema e pin da rivedere); endpoint sidecar circa 1 notte;
selezione/integrazione screen Linux 2–3 notti dopo il consumer browser, con host
Linux e consensi nativi. Sono future decisioni e revisioni [sicurezza], non
attivazioni di questa PR. La stima originaria della proposta replay era 3–5 notti;
questa è la prima sotto-wave. Media-text non viene collegato.

Tutte le esclusioni #475, consumer persona congelati, broker assente, #1855/#1867,
recorder/testo/tasti, macOS e le chiusure Windows restano invariati. Nessun lavoro
su project-path-rules o preferiti cloud della #437.

## Correzione della revisione — 13 dicembre 2026

La correzione sul ramo esistente di #591 è `509511f5329080f6007b8acbfdc1ee1746b9769c`. Nessun ramo media-text
è modificato. La prima revisione `b9c07f2c06` e le sue prove sopra sono storiche;
l'evidenza corrente è [separata](upstream-import-2026-12-13-night23-correction.json).

Lo store dell'agente salta soltanto la domanda di scope del progetto per il
percorso fisico esatto `stateDir/scenarios/store.json`: non concede una radice
di lettura. Restano controllo dei segreti di stato, input protetti e identità.
I permessi precedenti della sessione sono sospesi sotto il FIFO e ripristinati
come le stesse entry, anche dopo errore/cancel; le decisioni locali non escono.
Una revoca esplicita durante l’operazione invalida invece lo snapshot: cambiare
chat non può ripristinare i permessi appena revocati.
Solo il consumer rende le richieste browser sensibili `askEveryLevel/oneShot`:
nessun livello, allow salvato, grant o revisore automatico le approva. Le letture
e navigazioni già ammesse non aggiungono domande. Il replay standalone è invariato.

La chat `persist:false` resta realmente in memoria. Il factory riconosce solo
l'oggetto originale e i suoi ID/nascita; il guard esistente dello store rifiuta
una nascita cancellata. FIFO, signal, policy, privacy, taint e approvazioni usano
la sessione effettiva. Le chat salvate mantengono il mark nativo; una chat che
non ha mai avuto una riga non viene salvata solo per poterla marcare. Non si
cancella una riga vuota: la tombstone avrebbe impedito il comando successivo.
Non viene creato un contesto fittizio né un secondo loop.

Per i parametri si adotta la scelta **4(b)**: l'input privato non entra in
composer/history/bus; solo i valori segreti hanno la garanzia di mascheratura
anche dopo il dispatch, in trace, risultato e approvazioni. Un valore ordinario
può apparire in pagina, trace e anteprima utile alla decisione umana. Guide e
contratto ora lo dicono esplicitamente; il motore standalone non cambia.

### Vincolo → test della correzione

Le righe seguenti sono **simulate**; la serie nativa è indicata separatamente.

| Vincolo | Test |
|---|---|
| Archivio senza domanda inutile, altri path e segreti invariati | `scenario-store-admission.test.ts`: `lists the exact agent store…`, `keeps every other state path…`, `never exempts a state secret…`, `admits only the physical archive…`. |
| Grant shell/scrittura/lettura ripristinati; grant browser locale eliminato | `scenario-turn.test.ts`: `preserves pre-existing session permissions exactly across %s` (list/replay/throw/abort). La fixture concede davvero un sito e ne verifica la presenza interna prima della rimozione. |
| Dinieghi, altra sessione, revoche esplicite e ricevute del turno | `restores prior denials, scoped grants and write-turn receipts without touching another session`; ricevuta con identità/generazione originale e cancel dell'operazione; `does not resurrect permissions explicitly revoked…` (session/all). |
| Decisione umana anche a livello 5 e smart review acceso | `scenario-consumer.test.ts`: `requires human browser decisions at level %i without smart-review inference` (5 e 1), commit/offsite one-shot, tentativo di grant ignorato e zero review; `does not add approval questions…or change unrelated callers`. |
| Valori non segreti: contratto 4(b) | `scenario-replay-consumer.test.ts`: `ordinary non-secret parameters may appear in approval previews and the returned page`; test segreti e sentinel esistenti conservati. |
| Palette/menu off uguali a main; nome non riservato | `scenario-menu.test.ts`: confronto completo palette/statica, menu e abilitazione; skill `scenario` e alias plugin `scenario` risolvono normalmente quando off. Snapshot storico del menu riportato a main. |
| Chat nuova senza recenti né scritture/cancellazioni | `scenario-orchestrator.test.ts`: `scenario-only deferred chat…` (list/throw/abort/changed); `scenario-turn.test.ts`: operazioni ripetute con stesso oggetto/nascita, zero save/beginTurn/releaseTurn sul database, copie e nascite ritirate rifiutate. |
| Autorità differita non copiabile | `deferred ownership pins the actual object and original birth…`: copia, ID/nascita cambiati e chat già usata; uso ordinario dello stesso oggetto accettato. |
| Mock fs/promises | `scenario-consumer.test.ts` ripetuto 20/20 sul sorgente finale; mock originale invariato, assert non ridotti. |

### Verifiche della correzione

Test-first **simulati** sul branch revisionato: 10 fallimenti comportamentali,
più un'asserzione di fixture non segreta incompleta (`inForm`), corretta senza
cambiare il replay standalone. Ulteriori rossi/verdi coprono percorso fisico,
parità completa della palette e conservazione dei dati. Il nuovo percorso
differito ha prima 39 passati / 6 falliti (quattro scritture TUI indesiderate e
due API non ancora presenti), poi 98/0. Il giro nativo 14 della serie intermedia
è un test-first **eseguito**, dopo 13 giri precedenti superati: il nuovo test
`persist:false` rifiutava la sessione senza riga, prima dell'implementazione.
Non è contato come misura finale né come fallimento Chromium attribuito al carico.

Gate **eseguiti**: lint, imports:check (3100 moduli, 12953 archi, zero cicli o
eccezioni), typecheck:tests (6311 roots, 137 TSX, 659 debiti invariati, nessun
errore nuovo), docs:check, whitespace e UTF-8. Suite richieste `src/runtime`,
`src/tui`, `src/tools/browser`, `src/approval`, `src/prompt`, più contratti store,
nascita e turni: **9172 passati / 6 falliti / 25 saltati**. Le prove con mock sono simulate; le fixture
native preesistenti filesystem/Git/Chromium sono eseguite. I 467 test prompt
restano verdi; catalogo, schemi, hash e mirror SDK non cambiano.

Dopo la suite larga e la serie nativa, quattro test della chat nuova sono stati
spostati in `scenario-orchestrator.test.ts` conservando gli stessi assert per
non aggiungere un conflitto nel test dell'orchestratore rispetto a #437.
Il blocco identico è verificato tramite SHA-256 nell'evidenza. Nessun byte di
produzione o test nativo cambia: non si attribuisce alla serie nativa un nuovo
percorso. Rerun dopo lo spostamento: **498/0**, inclusi i **467/0** prompt,
tutti i gate sopra e la campagna finale di mutazioni sotto.

Quattro dei sei fallimenti locali preesistenti sono riprodotti su main `0173afad59`
con `npx vitest run src/runtime/project-instructions.test.ts
src/runtime/project-trust.test.ts src/runtime/composition/runtime-egress-guard.test.ts
-t 'expands relative imports|loads a rule file once|keys the answer by the real folder|adds the write-out rule'`:
0 passati / 4 falliti / 43 non selezionati. Tre sono `EPERM` sui symlink Windows,
uno è l'asserzione egress. La prova completa dei tre file su main registra
40/6/1, con due ulteriori fallimenti nelle fixture Git. Nessun test relativo è
modificato o escluso dalla suite.

Gli altri due sono riprodotti su main: `npx vitest run
src/tui/tui-command.mouse.test.ts` (**simulata**) registra 14/2; il caso comune
`hands Ink the render options…` fallisce per timeout anche sul main, e nel file
main fallisce anche `hands TuiApp a mouse source…`. La prova isolata del branch
registra 15/1. `npx vitest run src/tools/browser/stop-launched-browser.test.ts`
(**eseguita**, processo Node proprio e connessione browser simulata) registra
2/1 con la stessa asserzione `exitCode/signalCode` falsa dopo lo stop. Non è
una prova Chromium nativa; backend e test non sono modificati. Nessun timeout
è stato allargato. La prima suite larga registra 9105/6/24 prima
degli ultimi fix; quella finale sopra è la verifica sul sorgente fermo.

Mutazioni finali **simulate** della correzione: **17 introdotte / 17 uccise /
0 sopravvissute**, baseline **84 passati / 0 falliti**. Store esatto/fisico, grant
isolati/ripristinati, decisione umana, radici e ricevute del turno, menu/nome off,
zero scritture della chat, oggetto/ID/nascita del factory, riga già presente,
nascita cancellata e revoca esplicita.
Solo fallimenti di test; nessun errore compile/import o timeout contato come
uccisione. Le 15/15 della prima PR sono una misura storica separata, non sommate.
[Script finale](upstream-import-2026-12-13-night23-correction-mutations.py), con
byte ripristinati in finally dopo ogni caso e gate nativi assenti.

Serie finale **eseguita su Windows** con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e
`ATOMIC_AGENT_SCENARIO_REPLAY_FS=1`: **20/20 giri, 40/40 verifiche native**.
Comandi ripetuti sulla stessa chat differita senza riga, trust conservato,
diniego dopo cancellazione reale della nascita, sentinel assente anche quando
la sessione viene salvata come controllo. Chromium dell'agente e soli progetti,
stato e server propri. Contatori reali aggregati: **40 HTTP pagina / 0 HTTP spia bloccati / 20 controlli positivi**; zero identità
proprie residue. Nessun timeout/assert allargato. Nessuna garanzia zero TCP/SNI.
Il mock fs originale ha anche una serie finale distinta **20/20**, senza fragilità
osservata; non è stato necessario cambiare il mock o ridurre gli assert.

Intera suite locale e consumer nativi Linux/macOS **non eseguiti**. Le stime delle
sotto-wave, esclusioni, persona congelata e limite #555 restano quelli sopra.
Il ledger non cambia: la riga #1691 resta consumer opt-in proposto, default off.
L'upstream sopra è la fotografia originale, nessuna nuova importazione in questa
correzione. Il proprietario ha unito #590 durante il lavoro: main ora è
`0f591819fb4542cec24ce74a9a84f7df4ec09cb8`. Il branch media-text non è stato
modificato o unito da questa attività; la base resta main diretta.

Compatibilità **eseguita**: merge-tree pulito con main, #590 a `cfaa69a38a7a374ed8cbdee9980bad03f57cf8b4` e #592
prima dell'aggiornamento; controllo reciproco ripetuto dopo il commit documentale.
Nessun merge eseguito. CI GitHub dopo il push della correzione: **13 dicembre 2026 13:57 Europe/Rome, head `509511f532`: Test in corso; LSP, Self-host, TUI e Bubblewrap success; Prompt regression skipped**.
Con #437 restano esattamente i tre percorsi già in conflitto con main:
`docs/user/upstream-2026-11-triage.md`, `src/agent/agent-loop.ts`,
`src/tui/tui-command.ts`. Compatibilità globale non dichiarata.
La CI dell'ultimo commit del rapporto viene riletta nella descrizione della PR,
senza far certificare il nuovo head da uno snapshot precedente.


### PR e CI prima del commit documentale della correzione

Fotografia GitHub del **13 dicembre 2026 14:00 Europe/Rome**; le due descrizioni
PR riportano poi la rilettura degli head effettivamente pubblicati.

| PR | Livello / base / stato | CI osservata e ordine |
|---|---|---|
| #437 | titolo storico / main / aperta, `56ab053911` | Test failure; TUI, Self-host e Bubblewrap success. Fuori perimetro. |
| #590 | [sicurezza] / main / unita dal proprietario, `cfaa69a38a` | Test, LSP, Self-host e Bubblewrap success; Prompt skipped. Ramo non modificato. |
| #591 | [sicurezza] / main diretta / aperta pronta, `509511f532` | Test in corso; LSP, Self-host, TUI e Bubblewrap success; Prompt skipped. Revisione prima del rapporto. |
| #592 | [doc/test] / main diretta / aperta pronta, `2ec776b993` prima di questo commit | Test e LSP success; Prompt skipped. Questo risultato non certifica il commit documentale che segue. Revisione dopo #591. |

Nessuna PR impilata o unita da questa attività. Sul branch del rapporto la
correzione contiene soltanto questo documento, l'evidenza separata e lo script
delle mutazioni. Il ledger e le prove storiche restano invariati.


Gate del solo branch documentale della correzione, **eseguiti** prima del commit:
lint, imports:check (3097 moduli, 12932 archi, zero cicli/eccezioni),
typecheck:tests (6296 roots, 136 TSX, 659 debiti invariati, nessun errore nuovo),
docs:check (519 documenti attivi), whitespace e UTF-8. Prompt **simulati**:
467 passati / 0 falliti / 0 saltati. I conteggi diversi dal consumer riflettono
la base main diretta del rapporto, che non importa i sorgenti di #591.
