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
proprietario: candidata 2. Il consumer proposto è `ab90e9022f`; questa PR
documentale lo descrive come proposta separata e non ne importa il codice.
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
cartella della sessione, registra/rilascia il turno nativo e propaga cancel. Non
chiama inferenza, `runTurn` o `executeTurn` dentro un lock già acquisito. I grant
browser sono puliti al confine del turno; il trust del contenuto resta separato.

Il salvataggio controlla file regolare e identità prima/dopo ammissione e lettura
da descriptor, con tetto 256 KiB e target canonico nel progetto. `store.save`
mantiene la propria approvazione di scrittura; l'import revoca il trust di quel
nome anche per dati identici. Parametri senza default in una schermata Ink
privata, fuori da composer, reducer e bus. Nessun valore è mostrato o salvato.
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

**Serie conclusiva sul sorgente definitivo #591 (`b9c07f2c06`), eseguita:**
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

Stato PR osservato (il proprietario ha unito #588/#589, questa attività nessuna PR):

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
