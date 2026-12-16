# Notte 36 — Parametri privati e lingua di una nota vocale

Status: review
Owner: docs/reviews/

Rilevazioni del 16 dicembre 2026, ora di Roma. Il nome del rapporto continua la sequenza richiesta. **Eseguiti** fetch e controllo degli antenati di `origin/main` sul fork. Trovati #620 `48d336e69d`, #622 `11106179c7` e, anche con `git log origin/main --grep="Merge pull request #621"`, #621 `8a00a34d49`. Quest’ultimo è la base diretta di tutte le PR. Il [ledger della notte 36](upstream-import-2026-12-16-night36-ledger.json) conserva i metadati storici della [notte 35](upstream-import-2026-12-16-night35-ledger.json).

## A. Schermata privata degli scenari

**Simulate** su Windows con i test aggiornati di scenario-contract, scenario-consumer e scenario-private-input su main, 11 rosse e 118 verdi. Il controllo degli elenchi precede la fiducia, le richieste dei parametri e le azioni. La verifica si ripete alla richiesta. Il rifiuto fisso non rivela il segreto né segnala un’azione parziale. I nomi erano già limitati all’ASCII. I valori usano il filtro dei nomi media e conservano il controllo sui surrogati isolati. La schermata maschera intervalli e opzioni. Dopo un incolla rifiutato, Backspace toglie solo l’ultimo carattere precedente.

**Eseguite** su Windows con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` le prove dei file, inclusi progetto annidato, spazi, collegamenti, nomi brevi, altra unità e 20 cicli di export. Insieme alle prove **simulate** della selezione runtime e TUI scenari, contratto e consumer media-text, 578 verdi. **Non eseguiti** localmente i 161 casi Chromium della selezione.

**Simulate** quattro mutazioni indipendenti, tutte rilevate. Togliendo il controllo preliminare, il filtro dei caratteri o la maschera dei limiti falliscono rispettivamente 1, 10 e 1 prove. Svuotando il buffer al rifiuto ne falliscono 2.

## B. Una lingua per trascrizione

**Eseguito** il confronto in ordine dei 100 codici con [g_lang in whisper.cpp b5454, righe 262–363](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp#L262-L363), versione 1.9.5 fissata nel [catalogo dei binari](../../src/tools/audio/whisper-release.ts). Corrispondenza completa, inclusi haw e yue. L’opzione esplicita richiede un modello installato. Il riconoscimento dei modelli solo inglese si basa sul nome o sull’etichetta risolta, compresi i suffissi quantizzati. Un file rinominato senza indicatore .en non è identificabile dal nome.

**Simulate** su Windows prima del codice le prove di media-text-consumer degli strumenti, media-text-command e media-text-orchestrator. Dopo aver corretto nella fixture il separatore del percorso restituito, 41 rosse e 359 verdi su main. **Simulato** su Linux il confronto finale degli stessi tre file, inclusi sei casi di suggerimenti per i due motori. Su main 47 rosse e 359 verdi, sul ramo 406 verdi. Coperti gli argomenti esatti, risultato e consenso predefiniti, codici validi e rifiuti prima dell’accesso, modello solo inglese, consenso negato, annullamento, collegamento esterno, percorso con spazi e nome 8.3 su D. I controlli sul sentinel coprono risultato, errori, log, approvazione e payload del sidecar. La TUI mantiene l’allegato fuori da cronologia, trace e salvataggi prima dell’invio.

**Eseguita** su Windows la selezione media-text e whisper-args, whisper-models e whisper-binary, 493 verdi incluse le prove simulate. **Non eseguiti** in questa selezione i 243 casi subordinati alle variabili host. Il confronto parlato è stato eseguito separatamente.

**Simulate** su Linux sei mutazioni indipendenti. Forzare auto, accettare un modello .en incompatibile, consentire il download, accettare auto esplicito, togliere la lingua dal consenso o omettere il mascheramento dell’output causa rispettivamente 8, 3, 1, 1, 10 e 5 fallimenti.

### Confronto sul parlato

**Eseguita** su Windows la prima prova italiana su main. Auto ha trascritto correttamente la nota, la scelta it ha restituito l’errore OCR. **Eseguiti** sul ramo 20 giri per lingua e modalità su ogni sistema, 160 trascrizioni totali, consenso **simulato**. Il test [speech comparison](../../src/tools/os/media-text/media-text-linux.test.ts) alterna l’ordine dei due modi. [Istruzioni e frasi originali](../../src/tools/os/media-text/README.md) per rigenerare le note sintetiche con eSpeak NG 1.51 a 145 parole al minuto e ffmpeg 5.1.9, PCM mono 16 kHz. Nessun audio personale.

Modello multilingue locale base da 148 MB già disponibile, SHA-256 `60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe`. Stessi WAV sui due host. Linux Debian in Docker ha usato il binario già presente, build da `4979e04f5dca`, con conversione ffmpeg. Su Windows è stato preparato il solo eseguibile b5454 con SHA-256 del catalogo, senza installazione di sistema, e il WAV è passato direttamente al motore. Nessun download di modello. Per riprodurre le misure si indicano anche i WAV tramite la sola variabile di prova `ATOMIC_AGENT_MEDIA_TEXT_SPEECH_DIR`. Il test verifica gli argomenti del processo, zero chiamate fetch, cartella privata vuota e zero processi figli residui a ogni ritorno.

WER su parole normalizzate in NFC e minuscolo. Tempi in millisecondi per la chiamata al consumer, ranghi 10 e 19. Le prove sui due sistemi e altri controlli locali si sono sovrapposti, quindi i tempi descrivono queste esecuzioni.

| Sistema | Nota | WER auto | WER esplicita | Auto p50 / p95 | Esplicita p50 / p95 |
|---|---|---:|---:|---:|---:|
| Linux | Italiano | 0% | 0% | 2557 / 2744 | 1697 / 1771 |
| Linux | Francese | 90,9% | 90,9% | 2622 / 2937 | 1740 / 1915 |
| Windows | Italiano | 0% | 0% | 3930 / 5303 | 3582 / 4649 |
| Windows | Francese | 118,2% | 118,2% | 3945 / 5122 | 3565 / 4373 |

Su queste due note la lingua esplicita non ha ridotto gli errori. L’italiano è stato riconosciuto correttamente. Per il francese la qualità è scarsa in entrambi i modi. **Eseguita** la verifica della sintesi. La rigenerazione della nota francese dal riferimento nel test ha prodotto lo stesso SHA-256 del WAV originale prima della conversione. Le inserzioni possono portare il WER oltre il 100%. Il controllo di confronto misura il WER e non modifica la soglia del 30% delle prove Linux preesistenti.

## C. Upstream

**Eseguiti** `npm run upstream:status`, `git fetch upstream main` e nuovamente `npm run upstream:status`. Lo script aggiorna a sua volta la punta remota. Prima e dopo il fetch esplicito, stesso riferimento della notte 35 `898d119cafc5a4fb3c793fa15f67524debc98ea8`. Su 1034 patch, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare con il [filtro del fork](../user/fork-scope.md), nessuna sotto-ondata da proporre e nessun import.

## D. Consegna

**Eseguiti** su ogni ramo lint, imports:check, typecheck:tests e docs:check. Il primo docs:check del rapporto ha segnalato i metadati Status e Owner mancanti, aggiunti prima del push. Nessun nuovo errore sulle 659 diagnostiche censite. **Eseguiti** controllo UTF-8, delta del ledger limitato a scenario e media-text e `git merge-tree --write-tree` con main e fra ogni coppia senza conflitti. Nessun ramo di prova pubblicato. **Non eseguita** la suite integrale locale. Nessuna modifica alle prove instabili, alle soglie o ai timeout.

**Eseguita** la lettura delle PR aperte alle 16:35:11 del 16 dicembre, ora di Roma, dopo i tre push. Il commit che registra questa fotografia riavvia i controlli sulla #625. W10.2 usa la mediana di tre misure ed è ancora in corso. **Eseguito** il controllo dei log dei due job ARM64 conclusi, [#623](https://github.com/Edo771977/Atomic-Agent/actions/runs/49831805086/job/153541511857) e [#624](https://github.com/Edo771977/Atomic-Agent/actions/runs/49833963582/job/153549197164), e dei due job senza canvas. Nessun “Premature close” in questi log. **Non eseguita** la verifica dei log ancora indisponibili dei job in corso.

| Ordine | PR e livello | Head osservato | CI GitHub |
|---|---|---|---|
| 1 | [#623](https://github.com/Edo771977/Atomic-Agent/pull/623) [sicurezza] | `ae5704d2c8` | 12 SUCCESS, 11 IN_PROGRESS |
| 2 | [#624](https://github.com/Edo771977/Atomic-Agent/pull/624) [sicurezza] | `bc642d3820` | 12 SUCCESS, 11 IN_PROGRESS |
| 3 | [#625](https://github.com/Edo771977/Atomic-Agent/pull/625) [doc/test] | `681b49d1c5` | 11 IN_PROGRESS, 5 QUEUED |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab053911` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
