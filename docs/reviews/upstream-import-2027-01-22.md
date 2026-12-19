# Notte 49 · Trascrizione locale sul solo host

Status: review
Owner: docs/reviews/

**Integrazione 1/3, in bozza.** Il backend è isolato. Nessuna chiamata da produzione, nessun collegamento a `/media-text`. La prova positiva con il daemon gestito resta da fare prima di inviare immagini dal comando.

Rilevazioni del 19 dicembre 2026, ora di Roma. Il nome continua la [sequenza richiesta](upstream-import-2027-01-21.md). **Eseguiti** `git fetch origin main` e `git merge-base --is-ancestor 8c55e3e0e4 origin/main` con esito 0. Le due PR partono da `8c55e3e0e4` (#642). Nessun cambiamento del [perimetro](../user/fork-scope.md), della configurazione, delle dipendenze o del ledger.

## A. Backend isolato

La [PR #643](https://github.com/Edo771977/Atomic-Agent/pull/643) applica il [piano](../plans/local-vision-2026-12-19.md) alla sola richiesta. Un PNG già ammesso e ricodificato, una scadenza assoluta e il segnale di annullamento sono gli unici ingressi. Il chiamante futuro gestirà tutti i rifiuti con la persona. Nessun fallback.

### Destinazione e identità

- Profilo gestito, provider llama-server, vincoli del progetto e dell'host, Shield forzato e abilitazione della visione ricontrollati. Solo HTTP sulla porta gestita. `localhost` viene associato direttamente a 127.0.0.1. Ammesso anche ::1. La classificazione locale più ampia del fork da sola non basta. Agent HTTP diretto con ambiente proxy vuoto, una connessione per scambio, nessun redirect.
- Prima di scrivere anche la chiave, verifica del peer TCP già connesso e del listener. Windows usa netstat e CIM, Linux ss e /proc, macOS lsof e ps. Il controllo esistente del fork lega proprietario unico, nascita del PID, directory e record Core. Il backend richiede anche il binario registrato, il record di avvio e il profilo GPU. Una prova mancante vieta l'invio.
- La [build del banco](https://github.com/ggml-org/llama.cpp/blob/b13494/tools/server/server-context.cpp#L6119-L6143) espone in `/props` modello, modalità e stato di sospensione. Il percorso del proiettore proviene dalla risposta di caricamento registrata da Atomic Core. Deve coincidere anche in `/props` se presente. Un record vecchio senza quel campo o il motore legacy senza attestazione non bastano. Si richiede `modalities.vision === true`.
- Elenco chiuso ai due SHA-256 della [coppia da 4 B](upstream-import-2027-01-21.md#c-riproduzione-e-controlli). Due verifiche in streaming dei file, identità del descrittore e metadati, controllo dell'età rispetto al processo. Un secondo passaggio su proprietà e slot precede l'invio. Nessun avvio, download o recupero del modello. La verifica riguarda i file del caricamento dichiarato, senza lettura diretta della memoria GPU.

### Log e conservazione

**Eseguita** la lettura di `daemon-lifecycle.ts:1642–1650,1721–1727` e `core-sessions.ts`. Il processo legacy appende note, stdout e stderr al log persistente. Core riceve lo stesso percorso `llama-server.log`. Nella build esaminata si vedono messaggi su slot, token, durate ed errori. Il [debug](https://github.com/ggml-org/llama.cpp/blob/b13494/tools/server/server-context.cpp#L4365-L4370) può mostrare parti del prompt. Esistono [dump del prompt](https://github.com/ggml-org/llama.cpp/blob/b13494/tools/server/server-context.cpp#L5769-L5778) e [cache su disco](https://github.com/ggml-org/llama.cpp/blob/b13494/tools/server/server-context.cpp#L1788-L1804). Il [logger dei corpi](https://github.com/ggml-org/llama.cpp/blob/b13494/tools/server/server-http.cpp#L57-L75) includerebbe base64 e risposta, ma [l'aggancio è commentato](https://github.com/ggml-org/llama.cpp/blob/b13494/tools/server/server-http.cpp#L268).

**Simulato** il rifiuto per debug, verbose, dump, cache persistente e log dei corpi con `identity` e «registrazione del server attiva». Gli errori HTTP non restituiscono il corpo. Nessun uso di trace, store, sidecar o cronologia nel nuovo percorso. Test con sentinel di pixel, base64 e testo, spie sulle scritture, trace e console. Il valore di ritorno è l'unico destinatario della trascrizione. Nessun cambiamento alla chat.

**Non eseguita** l'ispezione dei log durante inferenza. Il banco precedente disattivava i log. Linux controlla anche variabili del processo in /proc. La riga di comando su Windows e macOS non dimostra l'assenza di opzioni ereditate dall'ambiente. Prima del collegamento verificare il profilo effettivo, inclusi errori e riavvio. Se si osserva contenuto, impedire il relativo dump alla sorgente o usare un avvio gestito senza registrazione per la visione. Non filtrare alla cieca le righe della chat.

### Slot, richiesta e limiti

Due letture di `/slots`. Si usa `id_slot` numerico entro il numero di slot dichiarato, libero e senza prefisso memorizzato. Esclusi ID duplicati o fuori intervallo, perché il server può ridurli modulo il numero degli slot. Nessuna cancellazione dello slot della chat. `cache_prompt: false` evita di richiedere riuso del prefisso. Non prova l'azzeramento della memoria. Se rimane un prefisso, la chiamata successiva può restituire `busy`. La lettura non prenota atomicamente lo slot contro un altro client. **Non eseguite** verifica di questa corsa, continuità della chat e disponibilità ripetuta dello slot.

**Eseguite nella notte 48** misure di picco della scheda intera di 7297 MiB Linux e 7472 MiB Windows. Il margine proposto di 8 GiB VRAM disponibili e 5 GiB RSS oltre alla chat resta da verificare. Il lancio gestito imposta anche un budget immagine di 560 token. Va misurato l'effetto sul corpus rispetto al banco.

**Simulati** un messaggio utente con immagine e prompt `mark` esatto, temperatura zero, seed 42, ragionamento disabilitato e 16384 token massimi. Il limite indipendente è 16384 byte UTF-8 per il testo e 4096 aggiuntivi per la cornice JSON sul trasporto. UTF-8 invalido, risposta malformata e troncamento non producono testo parziale. Nessuna interpretazione di strumenti o ragionamento. Vuoto e solo marcatore dopo trim danno `empty`. Annullamento e scadenza chiudono la richiesta. La vista dovrà contare la propria cornice nei 16 KiB.

### Prove e mutazioni

**Simulate** prima del codice su main. `node node_modules/vitest/vitest.mjs run src/tools/os/media-text/vision/transcribe.test.ts` fallisce in raccolta con `Cannot find module …/vision/transcribe.js`. In `npm run imports:self-test` il chiamante vietato non dà alcun errore e fallisce l'assertion. Una seconda serie ha rilevato quattro rifiuti mancanti su cache e log, poi corretti.

**Simulate** 55 prove mirate con client HTTP e server in memoria, comprese le soglie 16383/16384/16385 byte, annullamento e risposta tardiva. Parità di `vision.describe` con prompt libero e provider finto. **Eseguita** la stessa suite esistente di 22 casi su main e sulla PR, 22/22. **Simulate** anche 84 prove esistenti di slot e instradamento delle immagini, tutte verdi. Nessuna differenza nei sorgenti di visione preesistenti, runtime, tracing, provider o lifecycle.

**Simulate** 12 mutazioni indipendenti, ripristinando ogni volta il sorgente. Tutte rilevate.

| Mutazione | Prova che la rileva |
|---|---|
| Ammettere un indirizzo LAN | Zero connessioni alla LAN |
| Usare solo la classificazione locale per l'host | Nome breve, suffisso locale e indirizzi non ammessi |
| Togliere l'ambiente proxy vuoto | Opzioni dell'agent con HTTP_PROXY impostato |
| Omettere il controllo del peer sul POST | PID cambiato dopo l'ultima lettura degli slot |
| Accettare has_multimodal | Modalità immagine negativa |
| Restituire il corpo di errore | Risposta fissa per 302 e 500 con sentinel |
| Forzare lo slot 0 della chat | Corpo atteso con slot 1 |
| Leggere il nome di una chiamata come testo | Contenuto intatto con strumenti presenti |
| Accettare length | Limite senza testo parziale |
| Cercare il marcatore come sottostringa | Marcatore dentro il documento |
| Contare unità UTF-16 | Emoji sul confine dei 16 KiB |
| Attivare la cache del prompt | Confronto dell'intera richiesta |

### Prove reali per sistema

**Eseguita** ricerca dei processi Windows e nei container Linux attivi. Nessun llama-server residente, neppure da 2 B o CPU. L'unica distribuzione WSL in esecuzione era Docker Desktop. Nessun modello scaricato o caricato. Windows nativo e Linux in Docker senza rete, Node 26.13.1. Le fixture usano un record sintetico e un vero listener HTTP diverso dal daemon.

| Caso | Linux | Windows |
|---|---|---|
| Socket diretto, proxy, redirect ed errore con sentinel | Eseguita 20/20 | Eseguita 20/20 su ciascun volume |
| Nuovo listener sulla stessa porta, nessun byte inviato, record sintetico | Eseguita 20/20 | Eseguita 20/20 su ciascun volume |
| Sottocartella con spazi, collegamento, SHA-256 di fixture, scansione stato temporaneo | Eseguita 20/20 con symlink | Eseguita 20/20 su C: con junction e 8.3, 20/20 su D: con junction e nomi lunghi |
| Foto del corpus con testo atteso | Non eseguita 0/20 | Non eseguita 0/20 |
| Immagine vuota | Non eseguita 0/20 | Non eseguita 0/20 |
| Secondo client e chat ancora utilizzabile | Non eseguita 0/20 | Non eseguita 0/20 |
| Sostituzione dopo avvio gestito reale | Non eseguita 0/20 | Non eseguita 0/20 |
| Annullamento durante inferenza | Non eseguita 0/20 | Non eseguita 0/20 |
| Sentinel nei log del daemon e agente, trace, sidecar, cronologia e stato con modello | Non eseguita | Non eseguita |

**Eseguito** anche il tentativo combinato su D: con richiesta esplicita di alias breve. Fallisce 20/20 sull'assertion `~` seguito da cifra. Il volume restituisce il nome lungo. Ripetute separatamente le due verifiche, mantenendo l'assertion sul volume C: che genera gli alias. Nel primo avvio Linux Vite non poteva scrivere nella cache in sola lettura. Ripetuto con copia effimera delle stesse dipendenze. Su Windows i rifiuti con processo estraneo hanno richiesto circa 3 s, compatibili con il limite della sonda. Il rifiuto non prova che un'identità corretta sarebbe riconosciuta.

Per riprodurre le prove host usare `ATOMIC_AGENT_VISION_E2E=1` e `node node_modules/vitest/vitest.mjs run src/tools/os/media-text/vision/vision-host.test.ts`. Opzioni indipendenti `ATOMIC_AGENT_VISION_TEMP` per il volume e `ATOMIC_AGENT_VISION_SHORT_PATH=1` per richiedere l'alias. Per i casi con inferenza usare uno stato di prova dedicato già avviato, `ATOMIC_AGENT_STATE_DIR`, e `ATOMIC_AGENT_VISION_FIXTURES` esterna allo stato con `photo.png`, `expected.txt` e `blank.png`. Preparare un solo slot per la contesa. Il test non avvia il server. Le 80 prove con modello per sistema rimangono fuori dalla serie eseguita.

## B. Upstream

**Eseguiti** `git fetch upstream` e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## C. Sequenza e consegna

- Notte 50. Prima chiudere le lacune di identità, logging e contesa sul daemon residente. Poi consenso monouso, ammissione, ricodifica e riduzione a 1600 px senza tasselli, scelta esplicita del motore, controllo OCR e avvisi per cifre, testo incerto e ordine di lettura. Vista transitoria non fidata, maschera e allegato revocabile. OCR rimane predefinito.
- Notte 51. Prove complete dal comando su Linux e Windows, privacy, carico e regressioni. Solo allora documentazione utente.

**Eseguiti** lint, imports:check, typecheck:tests (659 diagnostiche note, zero nuove), docs:check per entrambe le PR. Il controllo degli import vieta dipendenze esterne verso il nuovo modulo. Self-test del controllo 20/20, 250 fixture per giro. **Non eseguite** suite integrale locale e qualificazione macOS. Nessun ramo di prova. Nessun merge.

**Eseguito** `git merge-tree --write-tree` fra ciascun ramo e main e fra i due rami, senza conflitti. Ordine di revisione e unione proposto, entrambe le PR direttamente su main.

1. [#643](https://github.com/Edo771977/Atomic-Agent/pull/643), sicurezza, bozza. **Eseguita** lettura GitHub alle 16:47 di Roma su `363bd203ae`. Dieci successi e undici job in corso. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50506590101) con 4 successi su 15 e gli altri 11 attivi. Verdi [Bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/50506590104) 4/4, [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50506590172) 1/1 e [Self-host](https://github.com/Edo771977/Atomic-Agent/actions/runs/50506590035) 1/1.
2. [#644](https://github.com/Edo771977/Atomic-Agent/pull/644), doc/test. **Eseguita** lettura alle 16:47 su `e06c1a1ae2`. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50506892913) con 12 job in corso e 3 in coda, [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50506892914) con un job in corso. Il push di questo aggiornamento avvia una [CI distinta](https://github.com/Edo771977/Atomic-Agent/pull/644/checks).

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non assegnato, ramo intatto. **Eseguita** verifica su `56ab053911`, 14 job verdi e [Windows core reliability rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493).
