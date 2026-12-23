# Notte 61 · Sostituzione degli scenari e uscita di Chromium

Status: review
Owner: docs/reviews/

Rilievi del 22 e 23 dicembre 2026, ora di Roma. Il nome continua la sequenza della Notte 60. **Eseguiti** fetch e controllo con `git merge-base --is-ancestor` su `origin/main` a `f4cd1b409b`. Esito 1 in tutti e tre i casi, con #667 a `f641cd4a5b`, #668 a `4d6e9138a8` e #669 a `58537d0531`, aperte e fuori dalla base. Le proposte partono indipendentemente da main. Solo checkout separati per le prove sulle PR precedenti.

**Risultato principale.** A parità di soglie, su Windows le scadenze di Vitest scendono da 540 a zero. La patch di arresto lascia visibili sei errori distinti di replay. Non attribuire a Chromium un confronto sul contenuto della pagina.

## A · Conferma prima di sostituire

La [#671](https://github.com/Edo771977/Atomic-Agent/pull/671) mostra posizione e tipo dei passi e dei parametri, campi modificati, vincoli e digest SHA-256 canonici. La vista strutturale omette nomi dei parametri, risposte e letterali liberi. Per questi ultimi occorre consultare il file. La stessa anteprima passa al gate di scrittura. La sostituzione richiede una decisione monouso anche con un ambito già concesso. Si ricontrollano percorso, identità, metadati e byte della sorgente, oltre alla revisione dell’archivio. Il salvataggio toglie la fiducia nella sessione anche per un contenuto identico. Aggiornata la guida utente.

**Eseguiti** 310 test in 15 file con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1`. Venti giri su disco in un progetto temporaneo con spazi, Unicode e junction interna. Verificati il contenuto e il digest del JSON registrato e il nuovo assenso richiesto a `scenario.trust` prima del replay. Il controllo con runtime e stato isolati ha cercato il sentinel in presentazione, richieste, eventi, log, tracce, cronologia salvata e file di stato. Nessuna occorrenza. **Simulati** assensi, sostituzione della sorgente anche con byte identici, modifica in attesa, annullamento, rifiuto, dati riservati e revisione concorrente dell’archivio. Vecchia definizione conservata e modifica concorrente non sovrascritta. Il primo ciclo di test riusava il rifiuto dello stesso turno. Separati i turni della fixture e ripetuti i controlli. **Non eseguite** azioni browser nella prova A.

## B · Uscita di Chromium su Windows

**Eseguito** il banco #668 su prodotto main e poi con i soli file di prodotto della [#673](https://github.com/Edo771977/Atomic-Agent/pull/673). Windows x64, Node 26.15.1, Chromium locale, profili temporanei, `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e `ATOMIC_AGENT_SCENARIO_TIMING=1`. **Simulati** pagina, interazioni e decisioni. Per ogni gruppo, eseguire il primo comando in 1, 3 o 5 processi e aspettarne la conclusione. Poi eseguire il secondo con la stessa concorrenza e con `true`, `text-visible` e `value-ok` a turno.

```text
node node_modules/vitest/vitest.mjs run src/runtime/scenario-inventory.test.ts -t "cross-checks"
node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check true round "
```

### Durata del comando e uscita effettiva

Main usa già `taskkill /PID … /T /F`. Prima della patch, un osservatore locale ha aperto handle di sola interrogazione e sincronizzazione sull’albero del processo temporaneo e su taskkill. Snapshot Toolhelp, PID e nascita FILETIME, attesa dell’handle e uscita con GetProcessTimes. Dal secondo gruppo un secondo lettore esterno al worker ha mantenuto gli handle oltre la scadenza di Vitest. Le durate del comando usano nascita e uscita native. I tempi delle identità decorrono dall’avvio della chiamata.

| Osservazione su main | Campioni | Minimo | Mediana | Massimo |
|---|---:|---:|---:|---:|
| Durata di taskkill | 524 | 16,63 s | 45,34 s | 64,07 s |
| Uscita della radice | 511 | 16,64 s | 44,64 s | 63,36 s |
| Uscita dei figli | 5.637 | 0,09 s | 37,12 s | 63,36 s |
| Ultima uscita, alberi completi | 510 | 18,21 s | 44,61 s | 63,36 s |

Su 525 invocazioni osservate, 475 durate superano i 30 s. Nei 510 alberi completi l’ultima uscita va da 398 ms prima a 3.801 ms dopo la fine del comando, mediana 1,36 ms dopo. Dei 498 codici di uscita registrati dal worker, 481 sono zero, 4 sono 128 e 13 sono 1. I 439 eventi di uscita della radice visti da Vitest arrivano tutti oltre i 30 s dall’inizio del giro.

**Misure incomplete.** Mancano gli orari di 127 su 6.275 identità della fotografia al lancio del comando. Per un albero di 12 processi e il relativo taskkill il primo worker ha terminato l’osservazione troppo presto. Un altro handle non si è aperto. Negli altri 13 alberi, tutti con codice 1, mancano 114 uscite alla fine dell’osservazione esterna di 105 s. Al ricontrollo un PID era stato riutilizzato e gli altri 113 handle non erano disponibili. L’inventario nativo successivo di 766 processi non conteneva nessuna delle identità originali. Zero corrispondenze CIM per i profili temporanei nati nell’intervallo di main. L’istante di uscita di queste identità rimane sconosciuto. Nessuna terminazione per nome o su PID riutilizzati.

### Confronto delle matrici

La patch assegna alla creazione un [Job Object privato](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects), come nel lancio locale della visione. Al termine verifica sia il conteggio attivo del job sia l’handle della radice originale. Se non può confermare lo svuotamento segnala incertezza. Resta il limite di 3 s. Richiede Windows a 64 bit con `node:ffi` per l’avvio gestito. Da rivedere la compatibilità con host precedenti e il tipo di `RunningChrome.proc`. I browser esterni collegati via CDP restano fuori dal job.

Per ogni riga, 20 giri per processo. Mediana della somma dei due inventari per giro misurabile. Il tempo del gruppo comprende Vitest ed esclude il confronto preliminare. Residui cumulativi nel secondo inventario, avviato dopo i 100 ms previsti. Un inventario assente resta fuori dai conteggi.

| Prodotto | Serie | Passo | Superati | Scadenze | Coppie complete | Mediana | Gruppo | Residui |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| main | 1 | check | 0/20 | 20 | 20 | 3,69 s | 616,3 s | 232 |
| main | 1 | text | 0/20 | 20 | 20 | 3,39 s | 615,4 s | 240 |
| main | 1 | value | 0/20 | 20 | 20 | 3,44 s | 613,0 s | 239 |
| main | 3 | check | 0/60 | 60 | 60 | 4,30 s | 618,7 s | 719 |
| main | 3 | text | 0/60 | 60 | 60 | 4,15 s | 614,4 s | 717 |
| main | 3 | value | 0/60 | 60 | 60 | 4,19 s | 615,2 s | 720 |
| main | 5 | check | 0/100 | 100 | 84 | 5,02 s | 616,1 s | 1002 |
| main | 5 | text | 0/100 | 100 | 87 | 5,00 s | 617,2 s | 1041 |
| main | 5 | value | 0/100 | 100 | 61 | 5,20 s | 617,6 s | 722 |
| #673 | 1 | check | 20/20 | 0 | 20 | 3,36 s | 152,5 s | 0 |
| #673 | 1 | text | 20/20 | 0 | 20 | 3,25 s | 150,2 s | 0 |
| #673 | 1 | value | 20/20 | 0 | 20 | 3,36 s | 148,3 s | 0 |
| #673 | 3 | check | 60/60 | 0 | 60 | 3,78 s | 172,1 s | 0 |
| #673 | 3 | text | 60/60 | 0 | 60 | 3,84 s | 175,1 s | 0 |
| #673 | 3 | value | 59/60 | 0 | 59 | 3,86 s | 176,6 s | 0 |
| #673 | 5 | check | 100/100 | 0 | 100 | 4,30 s | 205,1 s | 0 |
| #673 | 5 | text | 98/100 | 0 | 98 | 4,33 s | 207,2 s | 0 |
| #673 | 5 | value | 97/100 | 0 | 97 | 4,35 s | 205,9 s | 0 |

**Eseguiti** 27 confronti nativo/CIM per prodotto. Su main 19.729 identità comuni, 377 uscite e 219 nascite. Sulla patch 20.376 comuni, 86 uscite e 199 nascite. Esclusi gli avvii falliti prima di Vitest per il percorso del precaricamento e registrate due discordanze preliminari di nascita. Per il primo gruppo di main si usa il confronto riuscito con 712 identità comuni. Parte delle prime serie di main si è sovrapposta alla preparazione dell’ambiente, ad altri controlli e ai piloti. I tempi sono osservazioni su questo host.

**Main.** Tutti i 27 processi Vitest in errore. Su 472 coppie complete 5.632 residui, confermati anche a 10 s e tramite handle. Con cinque serie, 16 check, 13 text e 39 value senza coppia completa. Dei 165 esiti value raccolti, 141 successi, 5 conferme `present` con messaggio di valore diverso, 18 non verificabili e un altro errore. Nessuna lettura `different`.

**Patch.** 21 processi Vitest verdi e 6 rossi. 534 giri superati, nessuna scadenza. Nei 534 giri con entrambi gli inventari, 6.463 identità nell’osservatore indipendente, zero residui. Ultima uscita tra 9 e 286 ms dalla chiusura del collegamento, mediana 19 ms. Sui 540 giri, mediana tra chiusura del collegamento e ritorno dallo shutdown 249 ms, massimo 1.588 ms. Le sei asserzioni di replay fallite precedono il primo inventario. Due text senza il testo atteso e quattro value con `present` ma diagnosi di valore diverso. La patch non include la #667. **Eseguiti** anche otto test del backend e dello stop. **Simulati** conteggi pendenti, errore di interrogazione, mancata uscita della radice e propagazione dello stato incerto.

## C · Motore locale

La [#672](https://github.com/Edo771977/Atomic-Agent/pull/672) aggiunge solo una diagnosi. **Eseguiti** su main cinque giri Windows con `ATOMIC_AGENT_ENGINE_OBSERVE=1` e il comando seguente. **Simulate** le letture di identità indisponibili e il server mediante una copia di Node. Processi, porta, file e handle reali.

```text
node node_modules/vitest/vitest.mjs run src/local-llm/server/engine-owned-child.test.ts -t "stops through its live ChildProcess"
```

Cinque fallimenti sulla porta ancora aperta. All’uscita di `stopDaemon` e all’inizio della pulizia sono vivi il server temporaneo e conhost.exe. Il PID del server è sia proprietario della porta sia utilizzatore di `backend/llama-server.exe`. Nessun altro PID segnalato per le due directory da FileProcessIdsUsingFileInformation. La pulizia esistente termina il figlio tramite il suo handle. Il processo di console esce da 3,68 a 6,09 ms dopo la radice. Prima di `rmSync` entrambe le identità risultano uscite, senza utenti osservati dell’immagine o della cartella e senza listener. Il rilascio segue un intervento della fixture, quindi non prova un’uscita spontanea. **Non riprodotto** l’EPERM del [job 157816106761](https://github.com/Edo771977/Atomic-Agent/actions/runs/51106758773/job/157816106761). Nessuna correzione del prodotto. Sul primo push la CI ha rilevato la variabile nel modulo di supporto. Spostata la lettura nel solo test, 7/7 verifiche del registro verdi.

## D · Selettori HTML

Nella [#670](https://github.com/Edo771977/Atomic-Agent/pull/670), linkedom 0.18.13 porta css-select 7.0.0 e css-what 8.1.0 al posto di 6.2.2. **Eseguito** `npm audit --omit=dev`, zero avvisi. Risolti [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942) e [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff). Nessun nuovo nome di dipendenza. Il lock aggiunge copie annidate di dom-serializer, domelementtype, domhandler, domutils ed entities.

**Lette** le differenze dei pacchetti installati. Da 0.18.12 cambia anche il minimo richiesto per htmlparser2 e una proprietà CSS assente restituisce la stringa vuota. Da css-select 5.2.2 a 7 cambiano gli export ESM, le dipendenze DOM, la visita dei nodi e la cache dei discendenti e di `:has()`. Tre import diretti in `src/tools/os`:

- `web/crawl-links.ts` usa `meta[name]`, `base[href]` e `a[href]`.
- `web-search/providers/duckduckgo-provider.ts` usa `.result`, `.result__a` e `.result__snippet`.
- `web/web-fetch-extract.ts` passa il documento a Readability e Defuddle, che interrogano il DOM al proprio interno.

**Eseguiti** prima e dopo 557 test web e web-search più una prova sulla stessa [pagina W3C Selectors 4](https://www.w3.org/TR/selectors-4/), SHA-256 `5d3b3f7e1fcc562dcec1a01ad2c5651e9f0bac294b255a75352e9df202604e6d`. 558/558 per versione. Identici ordine e digest degli elementi restituiti da sette selettori, inclusi `div:has(> p) a[href^="#"]:not(.self-link)` (28) e `ul > li:has(a[href]) + li` (967). Identici i link e gli output Readability (184.658 caratteri) e Defuddle (171.339). **Simulato** il risultato DuckDuckGo aggiunto al documento, anch’esso invariato.

## E · Replay sulla #667

**Eseguito** il controllo separato value con il prodotto della #667 e il banco della #668, senza modificare i rami. Su Windows 83 successi di replay, 9 conferme tardive con corretta diagnosi di scadenza, 8 esiti non verificabili e nessun messaggio di valore diverso. Sono 100 nuovi campioni. La chiusura resta quella di main e tutti i 100 giri scadono in Vitest. Nessun profilo temporaneo di B o di questa prova nel ricontrollo CIM.

**Eseguite** tutte le serie 1, 3 e 5 anche sul [runner GitHub macOS](https://github.com/Edo771977/Atomic-Agent/actions/runs/51181436870/job/158076694454). 238/540 successi, 290 fallimenti sull’assenza di residui, 5 scadenze e 7 altre asserzioni fallite. Il controllo a 100 ms non misura la durata dei residui. La causa su macOS resta da determinare separatamente.

**Eseguiti** in Docker Linux su Debian 12 con Chromium 156, 540/540 successi e zero residui su 5.354 identità. Altri 100/100 successi value in cinque processi. **Simulati** due ritardi di 1.100 ms alla restituzione di una lettura reale `present`. Entrambi producono la diagnosi di scadenza e mantengono rossa l’asserzione originaria che richiede successo. 19/19 test delle scadenze con orologio simulato. Dettagli per gruppo in [#674](https://github.com/Edo771977/Atomic-Agent/pull/674).

## F · Upstream, controlli e revisione

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Nessun nuovo commit dopo `50b410e4e6`, nessun import. Nessuna unione o release. Soglie invariate, nessun test disattivato o messo in quarantena.

**Eseguito** un nuovo fetch al termine delle serie Windows. Main e le tre punte iniziali sono invariati, tutte e tre ancora fuori da main. Su main [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51076606839) e [Audit](https://github.com/Edo771977/Atomic-Agent/actions/runs/51076606777) sono verdi. Le prove su host sono distinte dai controlli automatici.

**Eseguiti** `npm run lint`, `npm run imports:check`, `npm run typecheck:tests` (659 diagnostiche note, zero nuove) e `npm run docs:check` sui sei rami. Con `git merge-tree --write-tree`, 45 coppie senza conflitti fra main, #667–#669 e #670–#675. Compatibilità testuale, senza esecuzione su un prodotto combinato.

Ordine di lettura proposto. Il rosso della #667 resta aperto. Le tre proposte di sicurezza della notte sono in bozza. `promptfoo` saltato da GitHub è riportato a parte.

| Ordine | PR | Punta | CI GitHub, 23 dicembre alle 00:40 di Roma |
|---:|---|---|---|
| 1 | [#670](https://github.com/Edo771977/Atomic-Agent/pull/670) · D, dipendenze | `0de08e5715` | 25 successi |
| 2 | [#668](https://github.com/Edo771977/Atomic-Agent/pull/668) · banco Windows | `4d6e9138a8` | 22 successi |
| 3 | [#672](https://github.com/Edo771977/Atomic-Agent/pull/672) · C, diagnosi | `d00b179b03` | 22 successi, incluso [Windows core](https://github.com/Edo771977/Atomic-Agent/actions/runs/51167377715/job/158028287084), promptfoo saltato |
| 4 | [#667](https://github.com/Edo771977/Atomic-Agent/pull/667) · diagnosi del replay | `f641cd4a5b` | 25 successi e [Windows core rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/51106758773/job/157816106761) |
| 5 | [#673](https://github.com/Edo771977/Atomic-Agent/pull/673) · B, Chromium | `5c80c7f23e` | 26 successi |
| 6 | [#671](https://github.com/Edo771977/Atomic-Agent/pull/671) · A, sostituzione | `983534358c` | 26 successi |
| 7 | [#669](https://github.com/Edo771977/Atomic-Agent/pull/669) · rapporto precedente | `58537d0531` | 21 successi, promptfoo saltato |
| 8 | [#674](https://github.com/Edo771977/Atomic-Agent/pull/674) · E, prove per piattaforma | `67d79dfbed` | 21 successi sulla documentazione. Il job macOS separato è rosso |
| 9 | [#675](https://github.com/Edo771977/Atomic-Agent/pull/675) · F, rapporto | `a9c62ce2bb` | 21 successi sul [primo invio](https://github.com/Edo771977/Atomic-Agent/actions/runs/51191396505). Punta e CI della registrazione finale sulla PR |
