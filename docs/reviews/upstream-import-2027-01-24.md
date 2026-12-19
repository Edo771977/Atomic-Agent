# Notte 51 · Processo dedicato per la visione locale

Status: review
Owner: docs/reviews/

Decisione del proprietario del 19 dicembre 2026. **Il backend resta scollegato dal comando.** OCR rimane predefinito. Il titolo storico della [#643](https://github.com/Edo771977/Atomic-Agent/pull/643) è invariato. Il processo di visione è separato dalla chat e dura al massimo un comando. Nessun cambiamento a `vision.describe`.

**Eseguiti** il 19 dicembre 2026 a Roma il fetch di origin/main e `git merge-base --is-ancestor ce5c532b86 origin/main` con esito 0. Base `ce5c532b86` (#645). Verificata su GitHub la bozza della #643 a `81205fa1c2`, poi aggiornato con main il suo ramo `codex/n49-vision`. Rapporto su `codex/n51-report` direttamente da main. Il nome continua la [sequenza dei rapporti](upstream-import-2027-01-23.md).

## A.1 · Causa del calo

**Eseguita** prima del lanciatore su Linux x64 in Docker senza rete, RTX 4070 Ti SUPER. Stessi pesi, proiettore, manifesto e PNG della [notte 48](upstream-import-2027-01-21.md). Cinque giri ciascuno su p01, p04, p10, p20, two, three, table e form. 160 risposte complete. [Banco](../../scripts/vision-probe/validation.py) con prompt mark, temperatura zero, seed 42, 512 token di uscita, contesto 4096, GPU, uno slot e sei thread. Errori di Levenshtein sommati e divisi per la lunghezza totale dei riferimenti dopo la [normalizzazione del banco](../../scripts/vision-probe/probe.py). Ogni coppia riporta WER / CER in percentuale.

| Variante | Server | Token immagine | KV K e V | Foto | Layout | Insieme | two |
|---|---|---|---|---|---|---|---|
| 1 | b13494 | automatico | f16 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 2 | b10298 | automatico | f16 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 3 | b10298 | min e max 560 | f16 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 4 | b10298 | min e max 560 | turbo3 | 11,76 / 3,61 | 41,46 / 30,34 | 28,00 / 17,44 | 70,00 / 55,36 |

Tra 3 e 4 cambia solo la KV. Turbo3 riproduce il calo della [notte 50](upstream-import-2027-01-23.md), anche su p01 (WER 22,22%). A f16, sul campione, nessun effetto misurabile del budget 560 o della sostituzione del binario. **Non eseguita** la combinazione turbo3 con budget automatico.

**Eseguito** il primo controllo esteso su Windows con b10298 di Core e profilo 2. Foto 4/179 errori (2,23%), negativi 24/24 vuoti. Layout 4/217 (1,84%, soglia 1,5%). Tutti e quattro gli errori sono su scan1, CER zero. Non bastava il sottocampione. I sei controlli piccoli di questa prima serie sono stati letti a dimensione originale e sono esclusi dal confronto. Scelta definitiva della [release ufficiale b13494](https://github.com/ggml-org/llama.cpp/releases/tag/b13494) con KV f16 e budget immagine automatico.

**Eseguito** il riscontro dei due archivi e dei due runtime CUDA con i digest della release GitHub, poi degli eseguibili estratti con quelli installati. SHA-256 ammessi per `llama-server` nella directory `vision/b13494` dei modelli locali.

| Sistema x64 | CUDA | SHA-256 eseguibile |
|---|---|---|
| Ubuntu | 12.8 | `bdfb0e90cc5e2994cbff57e696be571bb6059cc83145e8cc63fdf6ea4f0facf5` |
| Windows | 12.4 | `b714cd757417b45d1a1f000fdf5846e8a6db426705e8de958c96209d78ceb743` |

## A.2 · Sicurezza e ciclo di vita

**Simulate** prima del codice con `node node_modules/vitest/vitest.mjs run src/tools/os/media-text/vision`. Copiati i soli test su main, quattro raccolte fallite per moduli assenti. Sulla #643 aggiornata 44 casi rossi e una raccolta fallita. Un ulteriore rosso sulla riga TCP con inode zero ha preceduto il ricontrollo. Alla fine 60 test simulati verdi, compresi gli otto del trasporto. **Eseguiti** il controllo dell’inventario dei messaggi e i test dell’ABI dei Job Object Windows (8/8 nativi). Il sandbox ha negato la tabella TCP con errore 5 e due test di sistema del Job Object. Ripetuti fuori dal sandbox. Aggiornata l’impronta dell’unico messaggio utente con immagine e istruzione fissa dopo la modifica del costruttore.

Il chiamante passa pesi, proiettore, segnale e scadenza assoluta a `openLocalVision`. Un secondo comando riceve `busy`. Nessun record della chat, porta condivisa, lettura di slot o richiesta di cancellazione. Solo GPU CUDA0, 99 livelli richiesti, adattamento automatico spento. Nessun download o fallback. Niente web UI, metriche, log su disco o salvataggio degli slot. Chiave casuale da 32 byte in ambiente dedicato, assente dalla riga di comando. Stdout scartato e stderr drenato, con al massimo 8 KiB per riconoscere l’esaurimento di memoria in avvio. In quel caso si restituisce `limits` con motivo fisso e si lascia la chat attiva.

Il limite di 60 s del banco per il caricamento resta subordinato alla scadenza del chiamante. Il client verifica salute, modello e modalità immagine. Prima di ogni invio controlla anche la connessione accettata. Linux confronta gli inode di /proc/net/tcp coi descrittori del PID, Windows usa GetExtendedTcpTable tramite FFI di Node. Se manca la prova non parte il contenuto. Scadenza di identità 3 s. Una risposta anticipata anche frammentata distrugge il socket. Nessun testo parziale su troncamento o errore. Restano 4096 token massimi, 16 KiB UTF-8 più 4096 byte per la busta e marcatore intero dopo trim.

**Rischio residuo.** Percorsi reali, hash su descrittori aperti, confronto di identità, dimensione e tempi prima e dopo, eseguibile verificato per ultimo. Su Windows il controllo finale e CreateProcessW avvengono con un handle di sola lettura che ammette solo lettori. L’avvio usa l’elenco dei Job Object alla creazione, con kill-on-close. Su Linux setpriv arma il segnale di morte del genitore, verifica del PPID prima di exec e gruppo separato. Restano possibili sostituzioni locali fra controllo e uso, soprattutto su Linux e per le librerie caricate dinamicamente. La verifica riguarda i tre file, non i byte caricati in VRAM. Servono directory affidabili. La chiusura attende l’uscita, senza attestare l’azzeramento fisico di RAM o VRAM.

**Simulate** dieci mutazioni separate, un test rosso per ciascuna nel ciclo finale. Nella prima serie passavano ancora la soppressione della chiusura sull’errore della POST, lo stop asincrono della chat e il mancato confronto prima della connessione. Aggiunte verifiche prima della chiusura del chiamante, dopo l’import asincrono e sul numero di connessioni aperte.

| Mutazione | Osservazione che la rileva |
|---|---|
| Saltare SHA-256 del server | Spawn con digest estraneo |
| Aggiungere slot-save-path | Argomenti diversi dal profilo |
| Ereditare stdout invece di scartarlo | Destinazione persistibile |
| Ignorare PID sul socket connesso | POST a proprietario cambiato |
| Omettere stop all’annullamento | Figlio vivo prima del finally del chiamante |
| Omettere kill-on-close | Job privo del limite richiesto |
| Consentire seconda sessione | Manca busy |
| Fermare la chat per liberare memoria | Chiamata al gestore sorvegliato |
| Rimuovere il segnale di morte del genitore | Avvio Linux privo di protezione |
| Omettere il confronto del listener prima di aprire il socket | Connessione al processo estraneo |

## A.3 · Qualifica reale del backend

**Eseguita e superata** con `ATOMIC_AGENT_VISION_E2E=1` su Linux x64 (Docker Desktop senza rete) e Windows x64 nativo, Node 26.13.1. Stessa RTX 4070 Ti SUPER da 16 GiB. La tabella riporta le serie conclusive per piattaforma. Nessun comando utente collegato. Avvio a freddo significa processo nuovo con controllo dei tre hash a ogni giro, cache del filesystem non svuotata. Tutti i tempi sono mediane in ms, con massimo dove indicato.

| Prova eseguita | Linux GPU | Windows GPU |
|---|---|---|
| Foto, 21 immagini, limite WER 4,4% | 6/179 parole, 3,35% WER, 0,82% CER, 632 ms | 6/179, 3,35% WER, 1,65% CER, 592 ms |
| Layout, 13 immagini, limite WER 1,5% | 1/217, 0,46% WER, 0,10% CER, 331 ms | 1/217, 0,46% WER, 0,10% CER, 293 ms |
| Controlli piccoli, 6 immagini ridotte a 1600 | 6/6 esatte, 200 ms | 6/6 esatte, 173,5 ms |
| Negativi, 8 immagini × 3, senza 100 inventato | 24/24 vuoti, 118,5 ms | 24/24 vuoti, 110,5 ms |
| Stabilità p01 / two / bianco, 20 giri ciascuna | 20/20 per immagine, 899 / 220 / 113 ms | 20/20 per immagine, 799 / 215 / 111,5 ms |
| Avvio a freddo, 40 processi, mediana / massimo | 2882,5 / 3464 ms | 3653,5 / 3893 ms |
| Trascrizione, 64 invii di accuratezza, mediana / massimo | 266 / 1166 ms | 250 / 1119 ms |
| Chiusura normale, accuratezza e stabilità, 2 sessioni | 298,5 ms, massimo 374 | 380,5 ms, massimo 389 |
| Annullamento su scan1, 1 s dopo avvio POST | 20/20, dal segnale 205 ms, massimo 243 | 20/20, dal segnale 371,5 ms, massimo 422 |
| Arresto forzato dell’agente durante scan1 | 20/20, 197 ms, massimo 208 | 20/20, 579,5 ms, massimo 671 |
| Porta di un altro processo prima del lancio | 20/20 identity, 0 connessioni, 0,058 ms | 20/20 identity, 0 connessioni, 0,087 ms |
| Chat attiva, p01, 1 giro, avvio / lettura / chiusura | Esatta, 3091 / 1304 / 186 ms | Esatta, 3654 / 863 / 191 ms |
| VRAM libera con chat, prima / durante / dopo | 9372 / 5279 / 9372 MiB | 9396 / 5327 / 9396 MiB |

**Eseguita** la verifica di `refs.json` e dei digest per immagine. Una lettura per positivo, tre per negativo per riprodurre le 24 osservazioni. Un solo digest della risposta per ogni ingresso della serie di stabilità, con positivi esatti dopo normalizzazione e bianco vuoto. La chat di prova aveva il modello caricato su Core. Tre completamenti controllati per sistema, prima, con la sessione visiva aperta e dopo. Stesso PID nelle tre risposte. Arresto del solo banco dopo le verifiche. **Non eseguita** l’induzione di esaurimento fisico della VRAM, **simulata** la gestione del rifiuto.

**Eseguite** 20 interruzioni per caso e sistema. Annullamento temporizzato sull’evento di inizio della richiesta HTTP, esito timeout senza testo e richiesta distrutta. Mediana dalla POST al ritorno 1206,5 e 1377 ms rispettivamente. Chiusura attesa dal backend. Uccisione dell’agente di prova circa 150 ms dopo l’avvio della POST, prima della risposta. Controllati il PID e l’elenco dei processi con /proc e snapshot Win32, zero superstiti a fine giro. Nella prima sonda Windows il PID era ancora elencato a 12 ms benché la sonda di esistenza fosse già negativa. Ripetuta la serie cronometrando fino alla scomparsa dall’elenco. Il primo banco Windows con tasklist impiegava circa 9,5 s per enumerazione. Arrestato fra giri dopo 17 annullamenti e sostituito con una serie completa su snapshot nativo.

**Eseguita** la ricerca per giro di frammenti di riferimento e risposta, base64, prompt, marcatore e chiave della sessione nello stato di prova, inclusi log e trace se presenti, e nei temporanei dedicati, compreso %TEMP% su Windows. Per la morte dell’agente ha controllato il processo supervisore. Nessun riscontro né file aggiunto dopo la chiusura. Controllati anche i log del daemon di prova. Il primo controllo preliminare aveva trovato il prompt nel sorgente compilato dalla cache di tsx prima di avviare il backend. Prove ripartite con cache del transpiler disattivata e configurazione del banco inizializzata prima del conteggio. Le misure riguardano le directory isolate e i file del banco. **Non eseguita** un’ispezione dell’intero disco o dei dump di sistema.

### Interruzioni e ripetizioni

- **Eseguita** la prima misura completa su b13494 con gli stessi WER della tabella su entrambi i sistemi. Nella successiva serie Linux, dopo undici annullamenti validi, un avvio ha dato identity. Una connessione stabilita può ancora avere inode zero prima di accept. **Simulata** tale finestra. Si ricontrolla la prova mancante entro gli stessi 3 s, senza trasmettere e con rifiuto immediato per proprietario discordante. **Eseguita** poi la serie completa. Non è stato registrato l’inode dell’episodio iniziale.
- **Eseguita** una ripetizione Linux sovrapposta ai test di arresto Windows sulla stessa scheda. Su black un invio ha restituito unavailable dopo 7996 ms, senza testo. Serie interrotta e non contata come superata. Causa non determinata. Ripetuti integralmente accuratezza e stabilità in sequenza su ciascun sistema. Evitare di generalizzare il risultato a due banchi GPU concorrenti.
- **Eseguite** prove con file e socket reali, 20/20 su Linux con symlink e su Windows sia su C: con alias 8.3 sia su D: con junction, sottocartelle e spazi. 81/81 test della cartella per ambiente con opt-in, inclusi i 60 simulati. Ripetuta la prova Linux con cache Vite in copia scrivibile. Per il server reale è servita l’immagine con le librerie del banco e Node, perché quella minimale mancava di libgomp. Il primo clone Windows dello stato della chat conteneva il lock di un altro Core. Ripartiti con i soli asset e una nuova cartella, senza intervenire su quel processo.

## B · Upstream

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## C · Consegna

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sui due rami. 659 diagnostiche note, zero nuove. Sul backend 250 fixture di imports:self-test, inclusa la dipendenza vietata da un chiamante di produzione. Verifiche `git merge-tree --write-tree` con main e fra i due rami. Nessuna PR impilata, nessun ramo di prova o merge di PR. **Non eseguita** la suite locale integrale.

Dopo revisione del backend, notte 52 per configurazione, consenso monouso, ammissione, collegamento esplicito a `/media-text --engine vision`, controllo OCR, avvisi nella vista transitoria e allegato revocabile. Per la notte 53 restano le prove complete dal comando, incluse cronologia, trace e sidecar, la privacy e la documentazione utente. **Non eseguite** queste prove nella notte 51.

### Ordine di unione e CI GitHub

**Eseguita** la lettura di GitHub alle 22:18 di Roma, dopo i primi push. Entrambe le PR della notte hanno base main e sono aperte per revisione.

1. [#643](https://github.com/Edo771977/Atomic-Agent/pull/643), sicurezza, uscita dalla bozza dopo A.3. Su `3dd1f01455` dieci successi, undici job in corso in [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50540648233) e promptfoo saltato dal workflow.
2. [#646](https://github.com/Edo771977/Atomic-Agent/pull/646), doc/test. Su `02b6b847fd` tre job in corso e tredici in coda fra [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50540939241) e [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50540939204). Il push di questo aggiornamento avvia una [nuova esecuzione](https://github.com/Edo771977/Atomic-Agent/pull/646/checks).

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non assegnato, ramo intatto. **Eseguita** verifica su `56ab053911`, 14 successi e [Windows core reliability rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493).
