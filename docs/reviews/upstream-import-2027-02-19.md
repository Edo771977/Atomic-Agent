# Notte 77 · Arresto degli hook e avvio dei controlli delle skill

Status: current
Owner: docs/reviews/

Rilievi del **30 dicembre 2026** su Windows x64, Node 26.13.1, e in un contenitore Linux con Node 25.7.0. La data del nome segue la sequenza dei rapporti. **Eseguiti** fetch di origin/main e quattro controlli di ascendenza sulla base `96a1b002f6`. Presenti #716 `ce9c3f00d1`, #717 `7226fe5a79`, #718 `5ff9d6f752` e #719 `96a1b002f6`. Tre worktree indipendenti nel clone temporaneo. Nessun nuovo candidato. La #721 è stata unita in `76394ba3dc`.

## A. Hook

**Eseguita** la riproduzione sulla base, prima della modifica. In una sottocartella con spazi, cmd avvia Node. La foglia segnala la partenza, ignora SIGTERM e prova a scrivere un secondo file dopo 1.600 ms. La scadenza è a 900 ms. L’annullamento arriva dopo il primo file. Il test osserva il disco almeno fino a 1.900 ms dal primo riscontro. Ogni processo di prova si esaurisce da sé anche sulla base.

| Prova eseguita su Windows | Prima | Con #720 |
| --- | --- | --- |
| Scadenza, Node, figlio, nipote | 3 scritture tardive su 3 | 0 su 60 |
| Annullamento, stesse topologie | 3 su 3 | 0 su 60, ritorno entro 200 ms dal segnale |
| Shell già uscita con canali ereditati, scadenza e annullamento | Non eseguita nella prima serie | 0 su 40 |
| Uscita normale con processo in background | Sopravvive | Sopravvive 20 volte su 20 |
| JSON su uscita 0, rifiuto su 2, uscita 7 con 150.000 caratteri per flusso | Decisioni e limiti rispettati | Stesso risultato 20 volte, 65.536 caratteri conservati per flusso |

**Eseguiti** su `87a41e6214` 20 giri da 10 prove con `ATOMIC_AGENT_HOOK_TREE_HOST=1` e Vitest su `src/hooks/hook-tree-host.test.ts`. Un primo tentativo con taskkill ha lasciato avvenire le sei scritture anche fuori dal sandbox. La soluzione trattiene l’handle della shell. Solo in arresto legge la tabella nativa, confronta PID genitore e ora di creazione, ferma tramite gli handle verificati e ricontrolla i superstiti. La conferma richiede anche la chiusura dei canali. Senza tabella si tenta `killProcessTree` sulla shell viva, senza attribuire certezza a taskkill. Il limite complessivo dopo la scadenza è 2,5 s. Il timeout non blocca lo strumento. La cancellazione restituisce il turno senza aspettare la conferma.

**Eseguite** 40 coppie alternate di `node -e "process.exit(0)"` nella stessa directory, dopo due coppie di riscaldamento. Tempi in ms misurati attorno a `runHookCommand`.

| Versione | Min | Q1 | Mediana | Q3 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| main | 76,12 | 83,03 | 87,16 | 93,00 | 110,37 |
| #720 | 78,90 | 83,26 | 86,64 | 91,07 | 103,67 |

La differenza di −0,52 ms rientra nella dispersione osservata. **Simulati** taskkill assente, negato, bloccato o con uscita 128, riuso PID, discendenti più vecchi del genitore e annullamento Linux e macOS con chiusura precoce della shell. Otto fallimenti simulati iniziali sulla base.

### Correzione della #720 · `e4e995abb1`

**Simulati** su Windows i segnali e il tempo di Linux e macOS. Prima della correzione, 12 fallimenti su `87a41e6214` tra arresto e messaggi. Su `e4e995abb1`, dopo SIGTERM, il primo controllo è immediato e i successivi distano 25 ms. A canali chiusi, il ritorno simulato avviene a 0 ms dal timeout per il gruppo già vuoto e a 25 ms per l’ultimo figlio uscito tra due controlli. La scomparsa del gruppo annulla SIGKILL. A 2 s si ricontrolla il gruppo prima di forzare l’arresto. Su questa versione bastava uno zombie a impedire la conferma. L’annullamento restituisce subito il turno e l’arresto dei figli continua anche se la shell si chiude.

**Verificati con risultati simulati** il comando e la provenienza nei messaggi di scadenza con e senza conferma e in quello di annullamento. Quest’ultimo indica la richiesta di arresto. `maskSecrets` nasconde le credenziali riconoscibili e conserva il resto del comando.

**Eseguiti su Windows** altri 20 giri con `ATOMIC_AGENT_HOOK_TREE_HOST=1` e `NODE_OPTIONS` rimosso. Superate 220 prove su 220, comprese le 160 verifiche senza scritture tardive e 20 uscite normali con figlio in background. Per il nuovo caso, Node scrive su stdout e imposta un timer di 30 s. La misura con `performance.now()` comprende tutta la chiamata a `runHookCommand`, sottraendo i 500 ms di timeout.

| Ritardo al ritorno su Windows | Campioni | Min | Mediana | Max |
| --- | ---: | ---: | ---: | ---: |
| Hook semplice, arresto confermato | 20 | 39,61 ms | 42,28 ms | 55,74 ms |

### Linux e gruppi di soli zombie · #720 `50af8529ea`

**Riproduzione Linux comunicata per `e4e995abb1`**. L’hook cooperativo ha superato il limite di 500 ms in 6 prove su 6. Gli altri 10 casi sono passati. In una misura i canali si sono chiusi dopo 7 ms e a 12 ms restava solo uno zombie. Il gruppo ha risposto al segnale 0 fino a 1.733 ms perché il processo 1 non aveva ancora raccolto il figlio.

Dopo la chiusura della shell, se il gruppo risponde ancora, Linux legge `/proc`. Due scansioni consecutive distanziate di 25 ms devono trovare ciascuna almeno un membro del gruppo e solo stati `Z` o `X`. Alla conferma cessano anche i segnali di verifica. Un membro vivo o una lettura inconcludente interrompe la sequenza e rinvia la scansione di 250 ms. Il controllo del gruppo prosegue ogni 25 ms. Senza accesso a `/proc` restano il controllo prima di SIGKILL a 2 s e l’esito non confermato a 2,5 s se il gruppo resta visibile.

**Eseguiti con `NODE_OPTIONS` rimosso e `ATOMIC_AGENT_HOOK_TREE_HOST=1`** i casi di `src/hooks/hook-tree-host.test.ts`. Il ritardo misura il tempo in più rispetto alla scadenza di 500 ms dell’hook cooperativo. Tutti gli arresti di questo caso sono stati confermati.

| Ambiente | Prove superate | Ritardo per giro |
| --- | ---: | --- |
| Linux in Docker, Node 25.7.0, shell come PID 1 | 33/33 | 26,24 ms · 27,04 ms · 27,60 ms |
| Linux in Docker, Node 25.7.0 come PID 1 | 11/11 | 54,06 ms |
| Windows x64, Node 26.13.1 | 11/11 | 325,61 ms |

**Misura separata su Linux** con Node come PID 1, scadenza a 500 ms e PID della shell scritto su stdout per ritrovare il gruppo in `/proc`. Al ritorno restavano solo zombie con genitore 1. Arresto confermato nei quattro casi.

| Comando | Zombie nel gruppo | Ritardo oltre la scadenza |
| --- | ---: | ---: |
| `sleep 30` | 1 | 54 ms |
| Node con timer di 30 s | 1 | 54 ms |
| `sleep 30 & sleep 30` | 2 | 54 ms |
| `trap '' TERM; sleep 30` | 1 | 2.044 ms |

**Simulazioni** in `hook-stop.test.ts` superate su Linux e Windows, 24/24 per sistema. Coperti zombie soli, gruppo misto con SIGKILL a 2 s, nuovo figlio tra le scansioni, nome con spazi e parentesi, `/proc` assente o illeggibile, segnale 0 negato e macOS senza accessi a `/proc`. Verificata anche l’assenza di ulteriori segnali dopo la conferma.

## B. Avvio dei controlli delle skill

**Eseguiti** due ritardi di 16 s nel vero supervisore PowerShell, uno all’ingresso e uno subito prima di CreateProcessW, dopo il vecchio segnale di pronto. Su main entrambi hanno dato `timed out after 4000ms`. Il comando non era partito. Ora la shell viene creata sospesa nel Job Object. Il byte zero arriva solo dopo la creazione. Il chiamante verifica ancora la scadenza e soltanto allora invia il byte di rilascio, seguito dalla risposta. La scadenza del comando parte al rilascio. Il limite precedente era 5 s.

**Eseguite** misure da spawn al byte di pronto, in ms, con una nuova istanza PowerShell per ogni avvio. Il primo avvio della serie ha richiesto 316,9 ms. Il carico breve ha occupato un solo thread per 800 ms per campione su 32 processori logici.

| Condizione | Campioni | Min | Mediana | Max |
| --- | ---: | ---: | ---: | ---: |
| Nuovo processo, senza carico aggiunto | 20 | 283,2 | 305,55 | 324,5 |
| CPU occupata in parte | 5 | 273,7 | 288,6 | 308,2 |

I campioni sono molto sotto entrambi i limiti e non rappresentano un PC saturo. Scelti **15 s** come per le altre sonde PowerShell, con margine per macchine più lente. Allo scadere il dettaglio indica che il controllo non è partito e riporta il limite del supervisore. Un componente mancante o bloccato fa fallire il controllo senza percorsi, script o ripiego fuori dal job.

**Simulati** otto casi inizialmente rossi sulla base, inclusi errore di spawn, chiusura precoce, segnale tardivo, byte di pronto unito al testo ed emoji divisa tra blocchi. Verificati anche arresto rifiutato, errori privati e continuazione delle verifiche. La decodifica incrementale è specifica di Windows, separata per stdout e stderr.

**Eseguiti** 20 giri con `ATOMIC_AGENT_CHECK_START_HOST=1` e Vitest su `src/skills/eval/checks-start-host.test.ts`. In ciascun giro un confronto normale e due ritardi intenzionali nel supervisore reale. In 40 scadenze di avvio nessun file tardivo dopo altri 2,5 s di osservazione. Il segnale inviato prima di CreateProcessW nella #717 ora avviene a shell già sospesa, quindi la vecchia finestra di gara è eliminata.

**Eseguito** il confronto con la stessa chiamata `spawn` con `shell: true` usata prima della #717. Il comando usa `&&`, un nome di file tra virgolette, `"più spazi!"` e `"%SKILL_EVAL_TASKS_DIR%"`. Coincidono l’uscita 3 e l’output `["caffè 🙂","più spazi!","città e perché"]`. La risposta su stdin resta intera. **Eseguite** altre 20 ripetizioni per percorso su sottocartella con spazi, junction e nome corto 8.3, oltre a 20 giri su unità V temporanea con subst, sia per l’hook sia per il controllo con emoji inviata in due scritture a distanza di 50 ms.

## C. Upstream

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## Lacune e verifiche locali

**Non eseguite** prove su macOS o su Linux fuori da Docker, avvio dopo riavvio del PC, blocco aziendale reale di PowerShell, symlink nativo (creazione negata con EPERM), suite integrale e acquisizione completa di sidecar, trace e cronologia. **Simulati** anche percorsi con alias e lettere di unità diverse. Un genitore intermedio già scomparso prima della prima osservazione può rendere la discendenza indimostrabile. Il limite di attesa non garantisce di fermare un processo non identificabile. Nessun segnale diretto a PID incerti.

**Eseguite** su Windows per la #720 a `50af8529ea` le prove mirate su hooks, dispatch, native e kill-process-tree. Superate 122 prove, 17 condizionali saltate nella selezione predefinita. Gli 11 casi reali degli hook sono stati eseguiti separatamente. Su Linux superati anche i 5 casi di `hook-runner.test.ts`. Per B, **eseguita** su Windows fuori dal sandbox la selezione `src/skills/eval`, `src/sandbox/tool-windows-job.test.ts` e `src/sandbox/windows-system-executable.test.ts` con `ATOMIC_AGENT_SKILL_TREE_HOST=1` e `ATOMIC_AGENT_CHECK_START_HOST=1`, 127/127. Nel sandbox, **riprodotti su main** con Vitest su `src/sandbox/tool-windows-job.test.ts` gli stessi due errori di appartenenza al job e identità CIM nulla. Anche `npm run docs:check` fallisce su main con archivio estratto in CRLF. Ripristinati nei soli worktree i byte LF di Git, senza modifiche all’archivio nelle PR.

## Stato delle PR e ordine di unione

**Eseguiti** sui tre rami `npm run lint`, `npm run imports:check`, `npm run typecheck:tests` e `npm run docs:check`. Restano 659 diagnostiche note, nessuna nuova. **Eseguito** `git merge-tree --write-tree` per tutte le sei coppie fra main e i tre rami, senza conflitti. Nessun ramo di prova pubblicato.

**Verifica eseguita** su GitHub il 30 dicembre alle 18:41 italiane. La #721 è già unita. Restano aperte la #720 e la #722. La riga fuori sequenza conserva la lettura delle 17:37.

| Ordine | PR e livello | Ramo | CI GitHub osservata |
| --- | --- | --- | --- |
| 1 | [#720](https://github.com/Edo771977/Atomic-Agent/pull/720/checks) · sicurezza | `n77/hook-tree` | `50af8529ea` · 21 job in corso, 2 in coda, 1 saltato |
| Unita | [#721](https://github.com/Edo771977/Atomic-Agent/pull/721/checks) · normale | `n77/check-start` | Unita in `76394ba3dc` |
| 2 | [#722](https://github.com/Edo771977/Atomic-Agent/pull/722/checks) · doc/test | `n77/report` | `309a1e02e3` · 15 job riusciti, 3 in corso, 1 saltato |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437/checks) · preesistente | Invariato | Test fallito, altri tre workflow riusciti |

Il push che registra questa lettura avvia una nuova CI sul rapporto. Lo stato della tabella riguarda le teste osservate, senza anticipare i verdetti.
