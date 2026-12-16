# Notte 33 — Frame del replay, cartelle OCR ed esportazione di scenari

Status: review
Owner: docs/reviews/

Rilevazioni del 16 dicembre 2026, ora di Roma. Il nome di questo rapporto segue la sequenza richiesta. Nel [ledger della notte 33](upstream-import-2026-12-16-night33-ledger.json) cambiano soltanto le voci #590 e #1691 rispetto alla [notte 32](upstream-import-2026-12-15-night32-ledger.json). Anche i metadati storici rimangono invariati.

**Eseguiti** `git fetch origin main` e tre controlli `git merge-base --is-ancestor` con esito 0 per #612 `117c66c09c`, #613 `6f3da48ace`, #614 `6a678c4f1f`. Base comune `6a678c4f1f5995dcf6d21b27a40a861d232c2fe4`. Rami indipendenti. Nessun merge, ramo di prova o import. Restano invariati i default, le esclusioni #475, il congelamento del consenso persona e i rami preesistenti.

## A. Controlli del replay e OCR

**Simulate** su Windows con le sole modifiche ai test su main, 9 rosse e 341 verdi in `scenario-frames`, `scenario-replay-consumer` e `media-text-consumer`. Fallivano frame assente, frame in più, limite oltre 32, frammento, ricaricamento, annullamento, scadenza e antenato della home diretto o tramite alias. Sul ramo 350/350 verdi. Sei mutazioni rilevate togliendo il confronto del numero di frame, alzando il limite, confrontando il frammento, ignorando il loader, omettendo il distacco CDP o ripristinando il solo confronto di uguaglianza della home.

La lettura ARIA autorizzata registra gli identificativi dei frame e dei documenti per il singolo tentativo. CDP deve coprire lo stesso albero e il numero di frame di Playwright, fino a 32 incluso il principale. Il frammento può cambiare nello stesso documento. Origine, percorso, query, nuovo documento o copertura incompleta richiedono intervento umano. Alla scadenza o all’annullamento si stacca la sessione CDP, ignorando le risposte tardive.

**Eseguite** con Chromium su Windows e assensi simulati, `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, selezione `live check (duplicate|cross)`. Due caselle omonime “Salvato”, una nel documento principale e una nel figlio. In tutti i 40 giri due richieste iniziali, un click, zero richieste durante il controllo, contesto chiuso e zero processi di proprietà residui.

| Origine del figlio | Giri | Esito osservato | Target iframe separato |
|---|---:|---|---|
| Stessa porta su 127.0.0.1 | 20 | 20 ambigui | 0 |
| Seconda porta su 127.0.0.1 | 20 | 20 ambigui | 0 |

La seconda porta cambia origine. Chromium non ha isolato il figlio in un altro processo secondo `Target.getTargets`. **Simulata** l’assenza del frame da CDP con Playwright che ne vede due. **Non eseguita** la prova con OOPIF reale.

**Simulati** su Windows e Linux gli antenati della home, anche canonici, con progetto altrove. Respinti `C:\Users`, `/home` e la radice. Ammessi `C:\Program Files\Tesseract-OCR\tessdata`, `/usr/share/tesseract-ocr/5/tessdata` e la sottocartella tessdata della home. **Non eseguito** Tesseract reale. Il controllo riguarda la cartella e i file delle lingue richieste. Cercare ricorsivamente ogni collegamento interno verso la radice imporrebbe proprio la scansione che si vuole evitare e non impedirebbe sostituzioni successive. Per l’inventario il rischio residuo è il timeout di 30 secondi. L’elenco grezzo non viene mostrato.

## B. Esportazione della definizione

`/scenario export ordinary "alias/città.json"` usa il consenso di scrittura esistente. La TUI mostra nome, digest, destinazione e JSON canonico esatto. Ogni passo type letterale segnala il testo in chiaro. La serializzazione dello store conserva la definizione v1, inclusi check e parametri con il solo nome e flag secret. Nessun valore richiesto, identificativo, trust o risultato aggiunto. I dati riconosciuti come credenziali e i percorsi dello stato richiedono revisione. Il testo letterale rimane responsabilità di chi lo condivide.

Riutilizzata `deceptiveMediaName` con controlli aggiuntivi per caratteri invisibili e alias Windows. Il padre deve esistere. Dopo il consenso il consumer ricontrolla il percorso canonico e l’identità della cartella, crea con `wx`, confronta dispositivo e identificativo, riapre e verifica i byte. Un errore dopo la creazione richiede la verifica umana e lascia il file sul posto. Resta una finestra tra controllo del padre e apertura per nome. La verifica prima di scrivere i byte limita l’effetto di una sostituzione concorrente. **Simulati** gli scambi durante il consenso e dopo la creazione. **Non eseguita** una gara fra processi reali.

**Simulate** 35 rosse e 39 verdi su main prima del codice. Poi 74/74 verdi. Un’ulteriore asserzione sul descrittore riaperto è fallita prima di passargli l’identità iniziale. Casi di rifiuto abbinati al recupero con link interno, nome accentato e spazi in un sottoprogetto. Coperti consenso negato, annullamento, collisione, modifica dei byte, determinismo, avviso e ciclo con nuovo trust. Otto mutazioni rilevate su uscita dal progetto, gate, esclusività, identità, byte, avviso, dati riservati e identità in riapertura.

**Eseguita** la selezione Windows runtime, TUI e contratto con 204 prove attive verdi, incluse fixture simulate. Le 82 prove opt-in non erano attive in quella selezione. **Simulati** i controlli del sentinel su file, anteprime, risposte, dispatch, trace, proiezioni sidecar e cronologia del compositore. La prova del parametro effettivamente digitato appartiene ai test di replay e input privato. Export non richiede la risposta.

**Eseguiti** con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` e assensi simulati 20 giri su Windows e 20 su Linux Debian in contenitore senza rete. Inclusi link interno, esportazione, rifiuto della sovrascrittura senza modifiche, link in uscita, reimportazione con save in altra sessione, stato non fidato e rifiuto del nuovo trust prima del replay. In ogni giro digest iniziale, SHA-256 dei byte e digest dopo save coincidono.

`1d0c85d647b340f2c1c0d9e1a358f00439a1b7c64aad0ffdda543734414f4ab1`

Su Windows la sandbox ha negato le junction. **Eseguiti** i 20 giri sul sistema host con junction NTFS. **Non eseguiti** i giri Windows con symlink di tipo dir, perché anche la prova di creazione sull’host restituisce EPERM. Su Linux i link sono symlink di directory. **Eseguiti** altri 20 giri Windows con una fixture locale del runtime su R: tramite subst, progetto annidato, spazi e accenti, stesso digest, zero creazioni di sessioni browser, nessuna riga di chat salvata e sentinel assente da file, eventi, trace, log e payload. L’assenso era simulato. **Eseguiti** 406 casi attivi verdi su Linux sull’albero combinato di A e B, incluse fixture simulate e 20 nuovi cicli filesystem.

## C. Upstream

**Eseguito** `npm run upstream:status` prima e dopo `git fetch upstream main`. Anche il comando senza ref esegue un fetch. La punta della notte 32 è rimasta `898d119cafc5a4fb3c793fa15f67524debc98ea8`. I due output completi coincidono, SHA-256 `cf085f3a6cc12aa8bff751c7b146ec77373cc54250479974c0b938d9b3ac0038`. Su 1034 patch, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare con il [filtro del fork](../user/fork-scope.md). Nessuna sotto-ondata proposta.

## D. Controlli e ordine di unione

**Eseguiti** lint, imports:check, typecheck:tests e docs:check per i rami della notte. Nessuna nuova diagnostica sulle 659 censite. Nel primo giro di A typecheck:tests ha rilevato Promise.withResolvers nella fixture. Sostituita con una Promise compatibile e rieseguiti tutti i controlli. **Eseguito** `git merge-tree --write-tree` contro main e fra ogni coppia senza conflitti. **Non eseguite** suite integrale locale e prove locali su macOS.

**Eseguita** la lettura dei log Bubblewrap. Zero “Premature close” sulla [#615](https://github.com/Edo771977/Atomic-Agent/actions/runs/49748947978). Sulla [#616](https://github.com/Edo771977/Atomic-Agent/actions/runs/49749178117) il primo tentativo ha registrato un “Premature close” su [root](https://github.com/Edo771977/Atomic-Agent/actions/runs/49749178117/job/153256049583) e uno su [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49749178117/job/153256049710). Normale verde. Entrambi in `sandbox-git-integration.test.ts:32:60`, caso “Git and Fusion keep working inside Bubblewrap with late nested and separate metadata”. Test e workflow invariati rispetto a main. **Non eseguita** riproduzione identica sul merge di main, privo di run per questo workflow riservato alle PR. Per riprodurre usare il job Bubblewrap root o ARM64 con `ATOMIC_AGENT_REQUIRE_BWRAP=1` e la fixture del workflow. **Eseguito** il rilancio dei soli job falliti sullo stesso commit. Sei prove verdi nel [job root](https://github.com/Edo771977/Atomic-Agent/actions/runs/49749178117/job/153258126747) in 24527 ms e sei nel [job ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49749178117/job/153258127113) in 32874 ms. Nessun “Premature close” nei due log del rilancio.

**Eseguita** lettura della CI alle 09:08:48 del 16 dicembre, ora di Roma. Gli esiti in corso sono provvisori. Il push di questo aggiornamento riavvia i controlli sulla #617.

| Ordine | PR e livello | Head | CI GitHub |
|---|---|---|---|
| 1 | [#615](https://github.com/Edo771977/Atomic-Agent/pull/615) [sicurezza] | `c281d26bf` | 10 SUCCESS, 11 IN_PROGRESS |
| 2 | [#616](https://github.com/Edo771977/Atomic-Agent/pull/616) [sicurezza] | `4ea17c657` | 12 SUCCESS, 11 IN_PROGRESS |
| 3 | [#617](https://github.com/Edo771977/Atomic-Agent/pull/617) [doc/test] | `010092a19` | 16 IN_PROGRESS |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab05391` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
