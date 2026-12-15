# Notte 29 — scelta della fase successiva, Git e scenari

Status: review
Owner: docs/reviews/

Rilevazioni del 15 dicembre 2026, ora di Roma. Il nome del rapporto segue la sequenza di consegna richiesta. **Eseguita** la verifica sul clone isolato di main aggiornato. `git merge-base --is-ancestor` ha restituito 0 per #602 `8a2feb13aeb4e72e37b694b84d32cd21a4a66e47` e #603 `59bd239899360d346d03559104779d92babcbbe5`, che coincide con main. Tutti i rami della consegna partono da lì. Nessun merge. Non sono stati usati i rami delle PR aperte né night28/probe-only.

## A. Decisione per il proprietario

Il [piano](../plans/next-phase-proposal-2026-12-15.md) propone prima lingue OCR locali già installate (1–2 notti), poi un passo di verifica dello stato nel replay (2–3), infine scambio di definizioni senza fiducia trasferibile (3–4). Le lingue riusano un motore già misurato e non richiedono altre destinazioni di rete. Prove dei candidati **non eseguite**. La scelta resta al proprietario.

**Eseguito** il controllo dell'[indice Node](https://nodejs.org/dist/index.json). La stabile v26.15.0 e la più recente alpha v27.0.0-alpha.0.3.0 hanno libuv 1.52.1. Nessuna delle 890 voci raggiunge 1.53.0. #1905 e renderer Windows restano chiusi con limite. Nuove prove native Windows A2 e macOS **non eseguite**. Esclusioni #475, congelamento persona, nove consumer spenti e broker assente restano invariati.

## B. Premature close

**Eseguita** la [matrice temporanea ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49515439321) su `night29/arm64-probe`, commit `ce51003f4`. Sei runner GitHub ubuntu-24.04-arm in modalità root, Node 25.9, cinque invocazioni indipendenti ciascuno. Con ATOMIC_AGENT_REQUIRE_BWRAP=1, ATOMIC_AGENT_SANDBOX_ALLOW_ROOT=1 e lo stesso allestimento del workflow, ciascuna esegue un solo caso con il proprio worker.

```sh
node node_modules/vitest/vitest.mjs run --maxWorkers=1 \
  src/sandbox/sandbox-git-integration.test.ts \
  -t 'Git and Fusion keep working inside Bubblewrap'
```

**0 fallimenti su 30** e 30 risultati positivi nei log. Ogni fallimento avrebbe contato nel codice di uscita del job. Campione mirato sullo stesso SHA, distinto dai [dati della notte 27](upstream-import-2026-12-31.md) di 0/50 x86_64 e 5/50 ARM64 su 50 SHA diversi. Nessuna diagnosi di errore reale da interpretare. La frequenza zero nel campione non dimostra la scomparsa del problema. Serie dopo correzione **non eseguita**, causa non dimostrata e nessun fix di produzione. Il ramo temporaneo remoto è stato cancellato dopo la misura, senza PR o merge. La configurazione solo push è confinata a quel ramo perché il workflow di main non espone workflow_dispatch. Nessun cambiamento ai job delle PR.

Al fallimento del worker #604 stampa un record `git-pipe`. I tempi in ms partono dall'ingresso nel caso e distinguono lancio, ritorno dallo spawn, end/finish, error, close ed exit per produttore pack-objects e consumatore index-pack. Leggere il primo evento anomalo prima di interpretare i segnali di terminazione, che possono seguire la pulizia. Stato finale di stdin, stdout e stderr, codice e segnale riguardano il processo restituito da spawnSandboxGit, in Safe Mode il runner attestato. Git e Bubblewrap condividono stderr. Le ultime cinque righe sono ridotte a prefissi e motivi consentiti, il resto è mascherato. Non si può dedurre un codice separato per ciascun nipote. Un errore precedente alla creazione della coppia può dare un elenco vuoto.

**Simulata** la coppia con stream in memoria in `sandbox-git-integration.test.ts`. Due casi rossi senza osservatore, poi 2/2 verdi, log solo su errore, sentinel assente, errore originale rilanciato. 4/4 mutazioni uccise (stderr grezzo, log sul successo, perdita di codice/segnale, errore sostituito). Nella prima preparazione del rosso, senza osservatore, la fixture ha invocato Git reale e creato tre file pack vuoti o di indice nel clone. Rimossi i tre file, la fixture definitiva inietta un modulo fittizio anche se manca la spia. Il campione precede l'isolamento dello spawn fittizio e la correzione di tipo del monitor. Sul ramo definitivo, [Bubblewrap della PR](https://github.com/Edo771977/Atomic-Agent/actions/runs/49516340578) ha eseguito con successo normal, root e arm64. Nessun timeout, retry o assert modificato. Il percorso nativo rimane dietro il flag esistente.

## C. Configurazione corrente di /scenario

**Eseguita** l'ispezione del bootstrap. Il consumer è già costruito anche a opzione spenta. Menu e risoluzione slash usano getConfig(), così come le decisioni vive su browser e memoria. #605 rimuove il secondo vincolo sulla configurazione iniziale nell'orchestratore, nel servizio del turno e nel consumer composto. La revoca è verificata anche dopo la coda all'ingresso del consumer. Il cambiamento vale dopo il normale ricaricamento della configurazione, senza modifiche al loader. Nessun nuovo consenso implicito. A opzione spenta restano comando sconosciuto o alias utente. Etichetta /media-text già corretta su main, «Transcribe audio or read image text…».

**Simulate** le quattro combinazioni avvio × corrente in scenario-orchestrator e scenario-turn. Su main 27 successi e due fallimenti nel solo passaggio spento → acceso. Sul ramo tutte e otto le verifiche di matrice passano. 3/3 mutazioni uccise reinserendo ciascuna condizione iniziale. I test su input privato, cronologia, bus, maschere, approvazioni e uso ordinario restano attivi.

**Eseguita** la selezione Windows con Chromium e filesystem reali e fixture simulate, 238 successi, zero errori. **Non eseguite** le due prove aggiuntive riservate ai flag scenario-consumer-e2e e scenario-consumer-files. Nella sandbox Windows la stessa selezione dà gli stessi 36 nomi in errore su main e sul ramo, inclusi avvio Chrome e SUBST (24 replay, 10 replay-approval, 2 store). Su main 194 successi, sul ramo 202, due opt-in non eseguiti in entrambi. Riproduzione su entrambi con il lockfile di main e il comando seguente.

```sh
node node_modules/vitest/vitest.mjs run --maxWorkers=3 src/tui/scenario- src/runtime/scenario- src/config/browser-scenarios-config.test.ts src/tui/media-text-command.test.ts src/tools/browser/scenario-
```

## D. Upstream

**Eseguiti** `npm run --silent upstream:status -- --upstream-ref upstream/main` sul riferimento locale della notte precedente e poi `npm run --silent upstream:status`, che esegue il fetch reale prima del confronto. In entrambi i casi upstream/main è `898d119cafc5a4fb3c793fa15f67524debc98ea8`. JSON identici, SHA-256 `3ccfc5442f29d0e4f287f998fb2dc9efc44231143f7d86a4468a4254e94968b6`. Totale storico 1.034, di cui 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Zero nuovi commit, nessuna sotto-ondata e nessun import.

## E. Consegna e CI GitHub

Il [ledger della notte](upstream-import-2026-12-15-night29-ledger.json) conserva i dati storici e aggiunge il delta con base, prove e fotografia per job. **Eseguiti** lint, imports:check, typecheck:tests senza errori nuovi e docs:check. Il primo checkout Windows in CRLF non conserva i checksum di docs/archive. Riproduzione su main con core.autocrlf=true e npm run docs:check, già documentata nella notte 28. Ripristinati i byte LF di Git, senza modifiche versionate all'archivio. **Eseguito** git merge-tree --write-tree contro main e per ogni coppia dei tre rami, zero conflitti. Per il documento 0 mutazioni tentate e 0 uccise, controllo di copertura e derivazione del ledger. Nessun nuovo test su processi o filesystem reali da ripetere. Nessuna modifica alle soglie o alla quarantena.

**Eseguita** la lettura delle PR aperte alle 11:24 del 15 dicembre 2026, ora di Roma. I controlli in corso hanno esito ancora aperto. Tutte le basi sono main. Per #606 la tabella riguarda il primo commit. La pubblicazione di questo aggiornamento avvia nuovi controlli.

| Ordine | PR e livello | Head | CI osservata |
|---|---|---|---|
| 1 | [#604](https://github.com/Edo771977/Atomic-Agent/pull/604) [doc/test] | `70ffb1fd1` | 11 IN_PROGRESS, 10 SUCCESS |
| 2 | [#605](https://github.com/Edo771977/Atomic-Agent/pull/605) [sicurezza] | `ad2526197` | 11 IN_PROGRESS, 8 SUCCESS |
| 3 | [#606](https://github.com/Edo771977/Atomic-Agent/pull/606) [doc/test] | `5116b9942` | 16 IN_PROGRESS |
| Fuori sequenza | [#600](https://github.com/Edo771977/Atomic-Agent/pull/600) [sicurezza] | `f4c746802` | 1 FAILURE, 14 SUCCESS · [W10.2 complete-step cost (skipped)](https://github.com/Edo771977/Atomic-Agent/actions/runs/49305301161/job/151708030872) |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab05391` | 1 FAILURE, 14 SUCCESS · [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
