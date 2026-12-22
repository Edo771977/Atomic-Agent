# Notte 59 · Windows dopo le unioni e lettura DOCX

Status: review
Owner: docs/reviews/

Rilevazioni del 22 dicembre 2026, ora di Roma. Il nome continua la sequenza richiesta dopo la [notte 58](upstream-import-2027-01-31.md). **Eseguiti** `git fetch origin main` e i due `git merge-base --is-ancestor`. La punta `12d346caf9` contiene #661 (`cc5fdd953a`) e #658. Quattro rami indipendenti dalla stessa base. Nessun import, candidato nuovo, merge o rilascio.

## A · SEA di main e seguiti della #661

**Eseguiti** su Windows x64, Node 26.15.1, build, fetch degli asset (ripgrep già in cache), bundle SEA, iniezione e packaging. La CLI del pacchetto restituisce 0.8.0. Il pacchetto provato viene da main, senza le modifiche della #664. Stato isolato, motore locale su GPU e progetto con file in sottocartella. **Simulati** input, file di esempio, digitazione, conferme Ctrl+Y ed Esc. **Eseguiti** processi, autenticazione, inferenza, OCR e lettura delle anteprime nella TUI. Nessuna foto allegata.

| Prova eseguita | Notte 59 | Confronto con la notte 58 |
|---|---|---|
| Chat CLI locale dal pacchetto | 20/20 turni, nessun 401, uscita 0, 15 risposte con la sola cifra 7 e 5 con il risultato in una frase. Due avvisi di riparazione della risposta. 32,02 s fino all’ultimo messaggio, mediana degli intervalli 0,73 s | La 58 sommava 20 turni da sorgente e 20 dal pacchetto. Nel pacchetto due risposte erano errate |
| OCR di `ordinary photo.png` | 20/20 con il testo atteso. Mediana 8,06 s, intervallo 7,47–11,08 s | 20/20, mediana 6,12 s, intervallo 5,81–6,42 s |
| Visione | p01 5/5 con «POLIZIA MUNICIPALE», two 5/5 con «Officina», bianco 5/5 con risposta vuota. Mediana 11,86 s, intervallo 6,92–14,12 s | 15/15, intervallo 6,45–12,25 s |
| Annullamento visione | 5/5, 5,30–7,11 s. Esc solo dopo aver osservato il server tra i due discendenti della TUI. Nessuno dei due PID e nessun nuovo discendente al controllo finale | Nessuna serie equivalente nella tabella della 58 |
| Identità dello stesso PID, 20 letture | Mediana 0,077 ms, estremi 0,056–1,132 ms | 0,18 ms con FFI |

I tempi di OCR e visione includono la stabilizzazione dello schermo dopo il consenso. Al primo avvio, se la richiesta non appariva, la sonda ripresentava il comando prima di confermare. La serie Chromium e i controlli locali si sovrapponevano a parte delle prove. Il confronto non isola l’effetto delle unioni. **Non eseguita** una valutazione integrale della fedeltà delle trascrizioni.

**Eseguita** su main la prova `ATOMIC_AGENT_WINDOWS_PROCESS_E2E=1` con `windows-process-host.test.ts`, 20/20. Su 767 righe dello snapshot nessuna nascita zero, compresi System (PID 4), Registry, Secure System e Memory Compression. Conservata la regola di main. **Simulati** PID 0 ammesso con nascita nulla e snapshot indeterminato per PID non nullo estraneo, cercato o genitore senza nascita.

La #664 spiega nel 401 a chiave trattenuta che due proprietari diversi su 127.0.0.1 e [::] impediscono l’invio. Il consiglio è condizionale perché ci sono altre cause di mancata verifica. Scartati testo e percorsi della risposta non verificata. Un secondo censimento avviene solo nella diagnostica di uno stop già rifiutato per identità ignota senza immagine. L’offset del nome deve rientrare nella riga e soltanto etichette fisse possono arrivare al log. **Eseguita** la lettura dei quattro nomi di sistema. Nessuna prova di identità deriva dal nome, che può riferirsi a un PID già riusato. Nomi arbitrari restano omessi.

**Simulati** tre rossi iniziali e il rosso aggiuntivo per un percorso nella risposta 401. Intercettate 4/4 mutazioni, rifiuto della riga idle, accettazione del PID cercato a nascita zero, percorso nel messaggio IPv6 e uso del nome per decidere. **Eseguita** la suite mirata, 107 verdi e un caso condizionale non eseguito. Altri 20 giri verdi del gruppo con tabella e socket reali, record di prova e risposte simulate. **Non eseguite** prova ARM64 locale, firma e verifica Authenticode. [Lista di controllo per la release](../development.md#first-signed-windows-release-with-node-26).

## B · Serie reali sotto carico

**Eseguiti** su main con Node 26.15.1, Chromium locale, processi e inventari Windows reali. **Simulati** pagina, azioni e assensi. Stesso banco della [notte 46](upstream-import-2027-01-19.md#b-tempi-su-windows). Impostare `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e `ATOMIC_AGENT_SCENARIO_TIMING=1`. Avviare uno, tre o cinque processi contemporanei per filtro, aspettando la fine del gruppo prima di cambiare filtro.

```text
node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check true round "
```

Ripetere per `text-visible` e `value-ok` al posto di `true`. Ogni processo seleziona 20 giri. La scadenza a 30 s resta un fallimento anche se più tardi arriva una metrica positiva. Le letture sincrone del banco usano ancora due volte `Get-CimInstance Win32_Process`. FFI accelera il percorso del prodotto ma non sostituisce questi inventari. Quando un giro supera il limite Vitest può avviare il successivo prima che il precedente finisca il teardown. Una serie sola non garantisce quindi un solo browser in attività.

| Serie | Passo | Scadenze a 30 s | Giri con due inventari | Mediana somma inventari | Tempo del gruppo |
|---:|---|---:|---:|---:|---:|
| 1 | check | 20/20 | 8 | 61,58 s | 831 s |
| 1 | text | 20/20 | 12 | 54,58 s | 934,7 s |
| 1 | value | 20/20 | 12 | 53,45 s | 929,7 s |
| 3 | check | 60/60 | 19 | 67,33 s | 958,9 s |
| 3 | text | 60/60 | 25 | 68,02 s | 1.021,8 s |
| 3 | value | 60/60 | 23 | 68,03 s | 954,7 s |
| 5 | check | 100/100 | 32 | 83,08 s | 1.143,3 s |
| 5 | text | 100/100 | 33 | 84,50 s | 1.122,0 s |
| 5 | value | 100/100 | 28 | 82,90 s | 1.109,1 s |

| Serie | Scadenze notte 46 → 59 | Mediana dei due inventari 46 → 59 | Giri misurati nella 59 |
|---:|---:|---:|---:|
| 1 | 0/60 → 60/60 | 14,66 → 54,75 s | 32/60 |
| 3 | 1/180 → 180/180 | 17,90 → 67,99 s | 67/180 |
| 5 | 65/300 → 300/300 | 21,86 → 83,74 s | 93/300 |

**Limiti della misura.** Tutti i 540 verdetti di Vitest sono scadenze. Sono arrivate 387 righe di timing. Per 195 manca almeno un inventario e per 153 giri manca la riga intera. Le mediane usano le 192 coppie complete, senza imputare zeri. Il controllo veloce di uscita ha ancora PID presenti a 10 s in tutte e 192. Il controllo standard successivo riporta zero residui per queste coppie. Nessuna conclusione sugli altri 348 casi. Il primo gruppo si è sovrapposto alla build e ad altre prove. I valori assoluti fra notti non misurano il solo effetto di Node.

### Serializzazione

**Simulata** la coda in [tre test](https://github.com/Edo771977/Atomic-Agent/blob/67c3b92e9384ac0a515dffbfebec0e297c8ee3d2/scripts/run-windows-scenario-series.test.ts), prima rossi per modulo assente, poi 3/3 verdi. Il [runner](https://github.com/Edo771977/Atomic-Agent/blob/67c3b92e9384ac0a515dffbfebec0e297c8ee3d2/scripts/run-windows-scenario-series.ts) richiede Windows e la variabile di consenso. Senza filtri esegue tutto il file. Con filtri attende la chiusura del processo Vitest di ciascuna serie e conserva i fallimenti. Usare un’unica invocazione per host. Due invocazioni indipendenti non si coordinano. Nessuna modifica alle condizioni, agli inventari o alle soglie.

**Eseguito** il confronto sui medesimi tre gruppi di 20 check. Stesse variabili e filtro, prima tre processi concorrenti su main, poi un comando sul ramo B.

```text
node scripts/run-windows-scenario-series.ts "live check true round " "live check true round " "live check true round "
```

| 60 check | Tempo totale | Scadenze | Somma mediana degli inventari | Coppie complete |
|---|---:|---:|---:|---:|
| Tre processi paralleli | 958,9 s | 60/60 | 67,33 s | 19 |
| Tre processi in sequenza | 2.754,3 s | 60/60 | 53,95 s | 35 |

Il runner ha atteso tutte le chiusure ed è uscito con codice 1. La coda riduce la sovrapposizione degli inventari. In questa misura il tempo di parete è 2,87 volte quello del gruppo parallelo e il numero di scadenze non migliora. Per questo la scelta rimane esplicita, senza cambiare la suite predefinita. Il costo del censimento resta una lacuna. **Eseguito** alle 13:38 il controllo finale di Chromium per i profili temporanei `scenario check`, zero corrispondenze. Il controllo finale non ricostruisce le identità mancanti durante i test.

### Value separato e lacuna di prodotto

**Eseguita** anche una sola serie da 20 con `live check value-ok round `, senza `ATOMIC_AGENT_SCENARIO_TIMING`. Tempo di parete 994 s. 20 scadenze Vitest, nessun errore di confronto registrato come verdetto finale. Sono arrivate 18 metriche tardive. In 15 casi, inclusi i giri 3 e 5, il test aveva già superato l’asserzione sul valore ed era arrivato a censire processi propri. In tre metriche l’inventario è vuoto e per due giri manca la metrica. Questi cinque confronti rimangono indeterminati.

**Simulata** sul codice di main una riproduzione minima in [pollScenario](../../src/tools/browser/scenario-check.ts). Chiamare `checkScenarioValue` per il passo 3, atteso `"3"`, timeout 1.000 ms, verifica risolta, lettura di `about:blank` e lookup risolto a `present`. Con orologio normale la verifica riesce. Avanzando `performance.now()` di 1.109 ms dentro il lookup, prima di restituire lo stesso `present`, si ottiene «valore del campo diverso da quello atteso». Un vero `different` produce lo stesso messaggio. Con lookup `undefined` si ottiene «non verificabile, chiedi all’umano».

**Classificazione e limiti.** I due «diverso» storici a 1.109 e 1.112 ms sono compatibili con un errore di attesa che viene presentato come confronto negativo. I due «chiedi all’umano» a 195 e 265 ms sono compatibili con una lettura non disponibile o con il budget già consumato. La notte 46 non ha acquisito lo stato restituito dal lookup. Attribuire con certezza i quattro a una causa specifica sarebbe ingiustificato. La lacuna dimostrata è il messaggio sul successo tardivo. Nessuna correzione di prodotto in B.

## C · Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Nessun nuovo commit dopo `50b410e4e6`.

## E · Audit di produzione

**Eseguito** `npm audit --package-lock-only --omit=dev --audit-level=high`. Su main un avviso alto e cinque moderati. Sulla #663 uscita 0 e tre segnalazioni moderate. [Job GitHub verde](https://github.com/Edo771977/Atomic-Agent/actions/runs/51018898069/job/157513573547). Prima versione corretta [Mammoth 1.12.3](https://github.com/advisories/GHSA-fp33-4hh4-xjj5), fissata con npm install. La 1.12.2 è ancora esposta. Nessuna dipendenza di produzione aggiunta. Invariati il ruolo e l’ordine di grandezza documentato del pacchetto. **Eseguita** una build di confronto isolata con esbuild minificato, +747 byte. Questa misura include dipendenze condivise e non stima il peso incrementale nella SEA.

**Sì, un DOCX ostile poteva bloccare la lettura.** L’[estrattore](../../src/tools/os/read-document/extractors/docx-extractor.ts) passa a Mammoth l’archivio verificato e le opzioni. Il normale percorso Markdown usa il valore predefinito vero di `includeEmbeddedStyleMap` e legge `mammoth/style-map`. I limiti ZIP non impediscono il lavoro del tokenizer su una stringa breve. La disattivazione esplicita esclude la mappa incorporata dal parsing. Con `includeTables: false`, `extractRawText` non passa dal tokenizer.

**Simulata** una fixture DOCX in memoria con nome di stile non terminato. Il worker permette di interrompere anche un blocco sincrono. Scadenza a 5 s su 1.12.0, testo e avviso restituiti 20/20 sulla patch. **Eseguiti** i test mirati di read-document, DOCX e scheduler, 481/481 con le attese esistenti invariate.

Aggiornati cron-parser a 5.11.0 e semver a 7.8.6. **Lacuna** per linkedom 0.18.12 → css-select 5.2.2 → css-what 6.2.2. Le correzioni di [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942) e [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff) richiedono di superare 8.0.0. Nessun salto di major imposto.

## D · Ordine di unione dopo revisione

Il primo docs:check di D ha rilevato due link ai file di B assenti su main. Corretti con riferimenti al commit di B. **Eseguiti** lint, imports:check, typecheck:tests senza errori nuovi e docs:check per ciascuna proposta. Anche il controllo TypeScript degli script è verde su B. Tutti i rami partono da main. **Eseguito** `git merge-tree --write-tree` con main e fra ciascuna coppia. Nessun ramo di prova pubblicato. Il checkout per le mutazioni era senza ramo.

| Ordine | Livello e PR | Ramo | CI GitHub |
|---:|---|---|---|
| 1 | [sicurezza] [#663](https://github.com/Edo771977/Atomic-Agent/pull/663) | night59/e-audit, `e57a4e5aed` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51018898694) e audit verdi. 28 successi, 1 fallimento |
| 2 | [sicurezza] [#664](https://github.com/Edo771977/Atomic-Agent/pull/664) | night59/a-windows, `2ef4d492d0` | 22 successi, inclusa la [prova nativa su Windows ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/51020348511/job/157518500162), 1/1 in 18 ms |
| 3 | [doc/test] [#665](https://github.com/Edo771977/Atomic-Agent/pull/665) | night59/b-series, `67c3b92e93` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51020526795) verde, 21 successi complessivi |
| 4 | [doc/test] [#666](https://github.com/Edo771977/Atomic-Agent/pull/666) | night59/d-report | 21 successi sul [primo push](https://github.com/Edo771977/Atomic-Agent/actions/runs/51050926426) a `2be0a3a600`. La CI della modifica che registra questi dati va letta sulla PR. |

Fotografia GitHub delle 13:37, prima della chiusura del rapporto. Ultimo fetch di main ancora a `12d346caf9`. E è stata aperta per prima. L’[audit di main](https://github.com/Edo771977/Atomic-Agent/actions/runs/50987702483) resta rosso alla base. Il [workflow](../../.github/workflows/audit.yml) filtra le PR per percorso. Su A, B e D il job non viene richiesto perché non cambiano dipendenze né workflow di audit.

**Eseguita** la lettura del [log Bubblewrap ARM64 della #663](https://github.com/Edo771977/Atomic-Agent/actions/runs/51018898092/job/157513574340). Fallisce `sandbox-git-integration.test.ts`, round 4 punto 3, con `Premature close` nel controllo delle esclusioni globali XDG. Per riprodurre usare il job Bubblewrap Linux ARM64 con un solo worker. Instabilità già segnalata, nessuna modifica o esclusione. **Non eseguita** la riproduzione locale Linux ARM64 dello stesso fallimento. Il [Test di main](https://github.com/Edo771977/Atomic-Agent/actions/runs/50987702388) è verde e non include quella prova ARM64.
