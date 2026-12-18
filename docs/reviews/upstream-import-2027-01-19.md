# Notte 46 · Campi dei moduli e tempi del replay Windows

Status: review
Owner: docs/reviews/

Rilevazioni del 18 dicembre 2026, ora di Roma. Il nome continua la [sequenza richiesta](upstream-import-2027-01-18.md). **Eseguiti** `git fetch origin main` e i due `git merge-base --is-ancestor`. Base comune `ef91a213cc` (#636), inclusa `d4a2d9b91a` (#638). Nel [ledger](upstream-import-2026-12-18-night46-ledger.json) cambia solo #1691 replay browser rispetto alla [notte 44](upstream-import-2026-12-17-night44-ledger.json). PDF sospeso.

## A. [#639](https://github.com/Edo771977/Atomic-Agent/pull/639) · sicurezza

### Letture prima delle modifiche

**Eseguite** 16 sonde per sistema su main. Stesse letture in Chrome 158.0.8127.108 su Windows e Chromium 156.0.8078.149 su Debian 12 in Docker sotto `tini -s`. Node 26.13.1. Solo fixture sintetiche con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`. In una pagina vuota impostare un solo controllo per volta. Per gli input e le textarea usare `locator.fill`, poi leggere `Accessibility.getFullAXTree` e `DOMSnapshot.captureSnapshot` per lo stesso ID di backend. Per la select la colonna DOM riporta l’attributo o il testo dell’unica option selezionata. “Assente” indica l’assenza di AX.value.

| Caso | AX | DOM | Esito della proposta |
|---|---|---|---|
| Optgroup, codice `it` | `"Italia"` | testo `" Italia "` | Italia |
| Optgroup, `white-space:pre` sulla select o sull’option, due sonde | `"Italia"` | testo `"Italia"` | Italia |
| Label dentro e fuori optgroup, due sonde | `"X"` | label `" X "` | solo `" X "` |
| Spazi interni | `"A   B"` | label `" A   B "` | spazi conservati |
| Label di tre spazi | assente | label `"   "` | chiedi all’umano |
| Disabled selezionata | `"X"` | testo `"X"` | X |
| Tutte disabled senza selezione o lista vuota, due sonde | assente | nessuna selezione | chiedi all’umano anche con atteso vuoto |
| Textarea con CRLF | `"uno\ndue"` | `"uno\ndue"` | LF passa, CRLF diverso |
| Textarea lunga | 201 lettere a | 201 lettere a | diverso da 200 lettere a |
| Email singola | `" a@example.test "` | `"a@example.test"` | vale il DOM |
| Tel | `"+39 123"` | `"+39 123"` | identico |
| URL | `"https://example.test/"` | `"https://example.test/"` | identico |
| Search, ruolo searchbox | `"abc"` | `"abc"` | identico |

Nessun rientro di quattro spazi. Canarino e workflow restano a 17. Per il solo riscontro incrociato si possono ignorare spazi U+0020 esterni nella label DOM o nella lettura AX di un’email singola. La stringa confrontata con l’atteso conserva la grafia HTML. La label di soli spazi non ha riscontro. Per la textarea il falso rifiuto avveniva prima del browser. Il parser ora consente LF e CRLF nei letterali textbox con contenuto, verifica i caratteri ingannevoli su ogni riga e conserva i separatori. Il limite di 200 punti di codice include gli a capo. Nessun troncamento, nessuna conversione dell’atteso oltre NFC. Valori letti confinati al confronto.

### Prove

**Simulate** prima del codice (`e71ece55b2` su main), 6 rosse e 164 verdi nei file scenario-contract e scenario-value-poll. **Eseguito** anche il primo giro su Debian con la produzione di main. Tre rossi su sette, label ed email non verificabili e textarea rifiutata al salvataggio. Sulla correzione `7574998830` **simulate** 325/325 verdi nei due file più scenario-value, scenario-text e scenario-replay-consumer.

**Simulate** sei mutazioni in copie isolate senza ramo, controllo 51/51. Rilevate tutte.

| Mutazione | Test rossi |
|---|---:|
| Rimuovere quattro spazi AX anche fuori dal gruppo | 2 |
| Accettare label senza riscontro AX | 2 |
| Convertire CRLF in LF nell’atteso | 1 |
| Troncare la lettura a 200 | 1 |
| Applicare la regola email ad altri input | 1 |
| Applicarla anche all’email multipla | 1 |

**Eseguite** prove reali con assensi **simulati**. Usare `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check value-(group|label|lines|email|tel|url|search) round "`. Ogni giro verifica una sola azione invocata e osservata, zero richieste aggiuntive, chiusura del contesto, zero residui per PID e nascita e assenza della sentinella da risultati, anteprime, eventi, payload di approvazione, log, trace, cronologia e file di stato.

**Eseguite** in sequenza su Windows, senza serie di replay concorrenti. Su entrambi i sistemi nella prima fixture il singolo `type` della textarea generava tre eventi input. Risultato per sistema, 20 fallimenti e 120 successi. Il caso definitivo usa un click che imposta CRLF e verifica LF. Identiche asserzioni. Nel frattempo la rimozione dei soli spazi esterni per il riscontro di label ed email è diventata una scansione lineare. Sulla revisione finale ripetuti tutti i casi su Linux (140/140) e i tre interessati su Windows (60/60). Gli altri 80 giri Windows sono della prima serie. Nessun timeout nelle serie A.

| Caso | Azione | Debian | Windows | Mediana Windows, ms |
|---|---|---:|---:|---:|
| group | click | 20/20 | 20/20 | 21.985 |
| label | click | 20/20 | 20/20 | 20.546 |
| lines | click | 20/20 | 20/20 | 20.485 |
| email | type con spazi | 20/20 | 20/20 | 20.571 |
| tel | type | 20/20 | 20/20 | 21.022 |
| url | type | 20/20 | 20/20 | 20.818 |
| search | type | 20/20 | 20/20 | 20.654 |

**Eseguiti** anche i 600 giri preesistenti di live check su Linux, tutti verdi (140 check, 300 text, 160 value). **Eseguite e simulate** su Windows 804 verdi con `vitest run scenario --maxWorkers=2`, `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` e `ATAG_VERIFY_REQUIRE_BROWSER=1`. Le prove E2E usano l’opzione separata. In Debian 415 verdi e un caso riservato a Windows nei file di store, percorsi, canarino, contratto, replay simulato, text e value. Inclusi progetti annidati, spazi, link, nomi brevi Windows 8.3 e unità diversa da C. Suite integrale locale **non eseguita**.

## B. Tempi su Windows

Il banco in `src/runtime/scenario-consumer-e2e.test.ts` aggiunge `CHECK_TIMING` solo su Windows con entrambe le variabili `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e `ATOMIC_AGENT_SCENARIO_TIMING=1`. Il codice di produzione è quello di main, senza le modifiche della #639. I due inventari sincroni Win32_Process, l’attesa di 100 ms, il limite Vitest di 30 s e le asserzioni restano identici.

Un processo PowerShell indipendente controlla per PID e nascita in millisecondi le identità dell’albero censito dall’host. Scarta le nascite precedenti alla radice e verifica la presenza della radice prima della chiusura. Dal ritorno di `browser.close()` ricontrolla i processi ogni 10 ms fino a 10 s. Il risultato è il primo campione senza la radice e senza alcuna identità rimasta. Non copre processi nati dopo il censimento. Un campione mancante non equivale a zero. **Eseguito** controllo isolato su 20 figli Node del banco, presentando due volte lo stesso PID con nascite distanti 1 ms. Riconosciuta solo l’identità corretta 20/20.

### Misure su main con il solo banco strumentato

**Eseguite** 27 serie di 20 giri sul ramo `night46-replay-timing`, assensi **simulati**. Usare il comando E2E della parte A cambiando il filtro. Per ciascuno di `live check true round `, `live check text-visible round ` e `live check value-ok round ` avviare prima un processo Vitest, poi tre e infine cinque contemporanei. Ogni gruppo ripete lo stesso caso, senza altre serie attive. I comandi partono insieme, senza barriera fra giri. Il parallelismo indica i processi avviati.

**Il costo principale è il doppio inventario Windows.** La mediana della somma passa da 14,66 a 17,90 e 21,86 s. Prima del primo censimento passano rispettivamente 2,88, 3,19 e 3,50 s. Il contesto isolato si chiude in circa 8–11 ms. Il processo del browser di proprietà dell’host resta vivo più a lungo. Il fenomeno si riproduce già con una casella di controllo, senza `text`, `value` o le correzioni della #639.

| Serie | Passo | Verdi / giri | Timeout 30 s | Altri rossi | Tempi completi | Totale p50 / p95, s |
|---:|---|---:|---:|---:|---:|---:|
| 1 | check | 20/20 | 0 | 0 | 20 | 20,90 / 21,17 |
| 1 | text | 20/20 | 0 | 0 | 20 | 20,87 / 21,83 |
| 1 | value | 20/20 | 0 | 0 | 20 | 21,02 / 21,81 |
| 3 | check | 59/60 | 1 | 0 | 60 | 24,36 / 26,48 |
| 3 | text | 60/60 | 0 | 0 | 60 | 24,50 / 26,21 |
| 3 | value | 60/60 | 0 | 0 | 60 | 24,65 / 26,21 |
| 5 | check | 79/100 | 21 | 0 | 95 | 28,99 / 31,87 |
| 5 | text | 84/100 | 16 | 0 | 100 | 28,59 / 31,62 |
| 5 | value | 68/100 | 28 | 4 | 96 | 29,13 / 32,07 |

Mediane in ms sui 531 giri con fasi complete. Il totale parte prima della creazione del runtime e termina dopo la rimozione della directory. Il p95 usa il rango superiore. Le scadenze di Vitest restano fallimenti anche se il banco emette le metriche in ritardo. Avvio include collegamento e creazione della sessione. Prima pagina va dalla sessione pronta all’evento page e comprende l’inizio della navigazione. Le colonne dei passi misurano navigate, click o type, e dalla prima lettura dopo l’azione all’inizio della chiusura del contesto. CIM indica i due inventari, prima e dopo l’arresto dell’host. Le colonne si sovrappongono e non vanno sommate.

| Serie | Passo | Avvio | Prima pagina | Navigate | Azione | Verifica | Contesto | CIM prima | CIM dopo |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | check | 730 | 191 | 611 | 22 | 155 | 8 | 7.280 | 7.308 |
| 1 | text | 728 | 178 | 686 | 22 | 138 | 8 | 7.274 | 7.343 |
| 1 | value | 739 | 184 | 673 | 7 | 140 | 8 | 7.366 | 7.343 |
| 3 | check | 867 | 217 | 423 | 23 | 182 | 9 | 8.904 | 8.938 |
| 3 | text | 911 | 234 | 406 | 23 | 187 | 10 | 8.987 | 8.875 |
| 3 | value | 915 | 227 | 489 | 8 | 183 | 9 | 9.009 | 9.084 |
| 5 | check | 1.118 | 263 | 229 | 25 | 223 | 10 | 10.593 | 11.219 |
| 5 | text | 1.001 | 254 | 288 | 26 | 202 | 11 | 10.537 | 11.125 |
| 5 | value | 1.043 | 251 | 303 | 9 | 207 | 11 | 10.531 | 11.378 |

A tre serie, giro 13 di check, 19,11 s nei due inventari e 7,63 s fra la chiusura del browser e il ritorno dello shutdown. La misura del banco termina a 29.997 ms, senza includere tutto il tempo di Vitest. A cinque serie i 60 timeout con dati completi spendono in mediana 23,61 s nei due inventari contro 21,70 s nei 231 successi. Il riscontro dell’osservatore prima della chiusura richiede in mediana 58, 64 e 75 ms ai tre livelli.

**Dati mancanti e fallimenti distinti.** Al giro 20 di tutte e cinque le serie di check concorrenti, Vitest scade senza metrica finale. Per value a cinque serie due giri 3 danno valore diverso e due giri 5 chiedono la persona, sempre con avviso di azione parziale. Le asserzioni si fermano prima di censire i PID. Le quattro letture durano rispettivamente circa 1.109, 1.112, 195 e 265 ms dalla prima snapshot, con budget di passo 1.000 ms che include anche il lavoro precedente. I dati non identificano la causa della discordanza. Nessun valore del campo acquisito nella diagnosi. Non si può concludere che siano quattro timeout Vitest.

### Uscita del browser e carico

Windows build 26300, Ryzen 9 7950X, 32 processori logici, 63,2 GiB disponibili al sistema. CPU media dell’intero host fra inizio e fine giro dai contatori `os.cpus()`, memoria fisica occupata a fine giro da `os.freemem()`. Mediana e p95 sui giri con misura di carico (60, 180 e 295). I campioni delle serie concorrenti si sovrappongono.

| Serie | CPU p50 / p95 | RAM p50 / p95 | Uscite entro 10 s | Tetto raggiunto | Ultima uscita p50 / p95 |
|---:|---:|---:|---:|---:|---:|
| 1 | 21,8% / 26,0% | 72,4% / 73,7% | 60/60 | 0 | 6,88 / 7,34 s |
| 3 | 32,4% / 34,4% | 74,9% / 75,4% | 168/180 | 12 | 8,87 s / ≥10 s |
| 5 | 45,7% / 49,6% | 76,9% / 79,1% | 4/291 | 287 | ≥10 s / ≥10 s |

L’uscita rallenta con il parallelismo. L’osservatore ha riconosciuto 12 identità per giro. In tutti i casi conclusi entro il tetto radice e ultimo processo spariscono nello stesso campione. Nessun giro misurato si conclude entro 100 ms. Le osservazioni al tetto sono censurate. In due campioni, uno a tre e uno a cinque serie, la prima osservazione a zero cade sul limite o subito dopo per la cadenza del polling. Non stimiamo il tempo oltre quella soglia.

In [spawn-chrome.ts](../../src/tools/browser/spawn-chrome.ts) Windows avvia `taskkill /T /F` e attende l’evento di uscita o la scadenza della grazia di 3 s. Dal ritorno di `browser.close()` al ritorno dello shutdown passano in mediana 3,05, 3,04 e 3,05 s. L’uscita effettiva si sovrappone al secondo inventario. Non abbiamo misurato separatamente l’esecuzione di taskkill. Tutti i 531 censimenti completi riportano zero residui al controllo finale. Una ricerca separata per i profili temporanei del banco dopo i gruppi a cinque serie ha trovato zero Chrome. Questa ricerca non sostituisce le nove misure mancanti per identità. Nessuna evidenza di un processo che non esca mai.

### Controllo senza strumentazione e proposta

**Eseguito** un secondo confronto su un checkout pulito di `ef91a213cc` con il solo `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`. Stessa macchina, stesso file, nessun cronometro aggiunto. Per riprodurre, usare `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check value-ok round "` una volta. Avviare poi cinque copie insieme con il filtro `"live check true round "`, lasciarle terminare e ripetere con cinque copie di value-ok.

| Main intatto | Verdi / giri | Timeout 30 s | Altri fallimenti |
|---|---:|---:|---|
| value, una serie | 20/20 | 0 | 0 |
| check, cinque serie | 70/100 | 29 | 1 inventario non vuoto |
| value, cinque serie | 62/100 | 36 | 2 verifiche incerte |

Nel primo dei cinque processi check, giro 9, l’asserzione sull’inventario standard ha trovato ancora la radice e undici discendenti. **Eseguito** un nuovo controllo alle 19:21, zero corrispondenze sulle dodici coppie PID e nascita registrate. Il momento esatto in cui sono usciti è ignoto. Il ritardo può superare anche il campione standard. Nel primo e nel quinto processo value, giro 18, esito non verificabile con avviso di azione parziale. Il valore diverso osservato nel banco strumentato non si è riprodotto in questo controllo. Le variazioni del carico e l’orario diverso delle serie non consentono di attribuire i singoli fallimenti allo strumento. Queste anomalie su main vanno tenute aperte separatamente dalla #639.

**Proposta per una notte futura, non applicata.** Eseguire una serie live per volta sullo stesso host Windows. A una serie il p95 per caso resta sotto 22 s, a cinque supera 31 s. Verificare poi in un esperimento separato se riusare un solo processo di inventario riduce il costo dei due censimenti conservando il confronto per PID e nascita. Misurare l’uscita anche oltre il tetto prima di decidere se attenderla esplicitamente nel banco. Nessun aumento del timeout proposto sulla sola base di questi dati. Nessuna modifica dell’arresto di produzione.

## C. Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Un solo nuovo commit da `898d119caf`, [`50b410e4e6`](https://github.com/AtomicBot-ai/atomic-agent/commit/50b410e4e654cb86ba0a5973cd259f63fc7dd4db) (#2325), configurazione locale di Magnitude nel solo README. Applicazione teorica pulita. Nessun import.

## D. Consegna e ordine dopo revisione

**Eseguiti** lint, imports:check, typecheck:tests e docs:check per entrambe le PR. Nessun errore nuovo sulle 659 diagnostiche note. **Eseguito** `git merge-tree --write-tree` con main e fra i due rami indipendenti, senza conflitti. Nessun ramo di prova. Il controllo aggiuntivo ha usato un checkout diretto del commit di main. Nessun merge.

1. [#639](https://github.com/Edo771977/Atomic-Agent/pull/639) · sicurezza, `7574998830`. **Eseguita** la lettura GitHub. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50327229869), [Self-host](https://github.com/Edo771977/Atomic-Agent/actions/runs/50327229836), [Bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/50327229852) e [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50327229867) verdi. Verde anche il [controllo dei 17 casi reali](https://github.com/Edo771977/Atomic-Agent/actions/runs/50327229869/job/155245241590).
2. [#640](https://github.com/Edo771977/Atomic-Agent/pull/640) · doc/test, `night46-replay-timing`. **Eseguita** la lettura GitHub su `7f8d70be69`, che include tutto il banco. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50328179048), [Self-host](https://github.com/Edo771977/Atomic-Agent/actions/runs/50328179115) e [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50328179368) verdi. Il push delle tabelle avvia una [CI distinta](https://github.com/Edo771977/Atomic-Agent/pull/640/checks).

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) · livello non assegnato, `56ab053911`. **Eseguita** la lettura GitHub. [Test rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825), TUI, Self-host e Bubblewrap verdi. Ramo intatto.
