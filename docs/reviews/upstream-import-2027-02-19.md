# Notte 77 · Arresto degli hook e avvio dei controlli delle skill

Status: current
Owner: docs/reviews/

Rilievi del **30 dicembre 2026** su Windows x64, Node 26.13.1. La data del nome segue la sequenza dei rapporti. **Eseguiti** fetch di origin/main e quattro controlli di ascendenza sulla base `96a1b002f6`. Presenti #716 `ce9c3f00d1`, #717 `7226fe5a79`, #718 `5ff9d6f752` e #719 `96a1b002f6`. Tre worktree indipendenti nel clone temporaneo. Nessun nuovo candidato. Nessuna PR unita durante questa attività.

## A. Hook

**Eseguita** la riproduzione sulla base, prima della modifica. In una sottocartella con spazi, cmd avvia Node. La foglia segnala la partenza, ignora SIGTERM e prova a scrivere un secondo file dopo 1.600 ms. La scadenza è a 900 ms. L’annullamento arriva dopo il primo file. Il test osserva il disco almeno fino a 1.900 ms dal primo riscontro. Ogni processo di prova si esaurisce da sé anche sulla base.

| Prova eseguita su Windows | Prima | Con #720 |
| --- | --- | --- |
| Scadenza, Node, figlio, nipote | 3 scritture tardive su 3 | 0 su 60 |
| Annullamento, stesse topologie | 3 su 3 | 0 su 60, ritorno entro 200 ms dal segnale |
| Shell già uscita con canali ereditati, scadenza e annullamento | Non eseguita nella prima serie | 0 su 40 |
| Uscita normale con processo in background | Sopravvive | Sopravvive 20 volte su 20 |
| JSON su uscita 0, rifiuto su 2, uscita 7 con 150.000 caratteri per flusso | Decisioni e limiti rispettati | Stesso risultato 20 volte, 65.536 caratteri conservati per flusso |

**Eseguiti** 20 giri da 10 prove con `ATOMIC_AGENT_HOOK_TREE_HOST=1` e Vitest su `src/hooks/hook-tree-host.test.ts`. Un primo tentativo con taskkill ha lasciato avvenire le sei scritture anche fuori dal sandbox. La soluzione trattiene l’handle della shell. Solo in arresto legge la tabella nativa, confronta PID genitore e ora di creazione, ferma tramite gli handle verificati e ricontrolla i superstiti. La conferma richiede anche la chiusura dei canali. Senza tabella si tenta `killProcessTree` sulla shell viva, senza attribuire certezza a taskkill. Il limite complessivo dopo la scadenza è 2,5 s. Il timeout non blocca lo strumento. La cancellazione restituisce il turno senza aspettare la conferma.

**Eseguite** 40 coppie alternate di `node -e "process.exit(0)"` nella stessa directory, dopo due coppie di riscaldamento. Tempi in ms misurati attorno a `runHookCommand`.

| Versione | Min | Q1 | Mediana | Q3 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| main | 76,12 | 83,03 | 87,16 | 93,00 | 110,37 |
| #720 | 78,90 | 83,26 | 86,64 | 91,07 | 103,67 |

La differenza di −0,52 ms rientra nella dispersione osservata. **Simulati** taskkill assente, negato, bloccato o con uscita 128, riuso PID, discendenti più vecchi del genitore e annullamento Linux e macOS con chiusura precoce della shell. Il gruppo riceve SIGTERM e dopo 2 s SIGKILL anche in quel caso. Otto fallimenti simulati iniziali sulla base.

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

**Non eseguite** prove native Linux o macOS, avvio dopo riavvio del PC, blocco aziendale reale di PowerShell, symlink nativo (creazione negata con EPERM), suite integrale e acquisizione completa di sidecar, trace e cronologia. **Simulati** anche percorsi con alias e lettere di unità diverse. Un genitore intermedio già scomparso prima della prima osservazione può rendere la discendenza indimostrabile. Il limite di attesa non garantisce di fermare un processo non identificabile. Nessun segnale diretto a PID incerti.

**Eseguite** le prove mirate della #720 con 96 verdi e 15 condizionali nella selezione predefinita. I dieci nuovi casi reali sono stati eseguiti separatamente. Per B, **eseguita** su Windows fuori dal sandbox la selezione `src/skills/eval`, `src/sandbox/tool-windows-job.test.ts` e `src/sandbox/windows-system-executable.test.ts` con `ATOMIC_AGENT_SKILL_TREE_HOST=1` e `ATOMIC_AGENT_CHECK_START_HOST=1`, 127/127. Nel sandbox, **riprodotti su main** con Vitest su `src/sandbox/tool-windows-job.test.ts` gli stessi due errori di appartenenza al job e identità CIM nulla. Anche `npm run docs:check` fallisce su main con archivio estratto in CRLF. Ripristinati nei soli worktree i byte LF di Git, senza modifiche all’archivio nelle PR.

## PR aperte e ordine di unione

**Eseguiti** sui tre rami `npm run lint`, `npm run imports:check`, `npm run typecheck:tests` e `npm run docs:check`. Restano 659 diagnostiche note, nessuna nuova. **Eseguito** `git merge-tree --write-tree` per tutte le sei coppie fra main e i tre rami, senza conflitti. Nessun ramo di prova pubblicato.

**Verifica eseguita** su GitHub il 30 dicembre alle 17:37 italiane. Ordine consigliato per la revisione e l’unione dopo i controlli richiesti. Tutte le PR della notte partono direttamente da main.

| Ordine | PR e livello | Ramo | CI GitHub osservata |
| --- | --- | --- | --- |
| 1 | [#720](https://github.com/Edo771977/Atomic-Agent/pull/720/checks) · sicurezza | `n77/hook-tree` | 12 job riusciti e 11 in corso, compresi i campioni W10.2 |
| 2 | [#721](https://github.com/Edo771977/Atomic-Agent/pull/721/checks) · normale | `n77/check-start` | 5 job riusciti e 18 in corso |
| 3 | [#722](https://github.com/Edo771977/Atomic-Agent/pull/722/checks) · doc/test | `n77/report` | 10 job in corso e 8 in coda su `310051f43a` |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437/checks) · preesistente | Invariato | Test fallito, altri tre workflow riusciti |

Il push che registra questa lettura avvia una nuova CI sul rapporto. Lo stato della tabella riguarda le teste osservate, senza anticipare i verdetti.
