# Notte 40 — Conferme visibili nei pannelli e nelle forme CSS

Status: review
Owner: docs/reviews/

Rilevazioni del 17 dicembre 2026, ora di Roma. Il nome segue la sequenza richiesta. **Eseguiti** `git fetch origin main night39/visible`, il controllo di ascendenza di `238c0f41dd` (merge #631) e la lettura della [#630](https://github.com/Edo771977/Atomic-Agent/pull/630) aperta a `8f9c88e5d8`. Per decisione del proprietario, aggiunti sul solo ramo `night39/visible` i [test](https://github.com/Edo771977/Atomic-Agent/commit/631fb8752dafa88ffdf89b3b85ddaf24bf56df01) e la [correzione](https://github.com/Edo771977/Atomic-Agent/commit/522638c921d6c19a0afc8736dab658499b8c85c5). Titolo e storia conservati. Il rapporto parte direttamente da `238c0f41dd`.

## A. #630 · sicurezza

Resta il contratto della [notte 39](upstream-import-2027-01-12.md). Solo StaticText dell’albero di accessibilità può proporre la conferma. Il layout può solo porre un veto o rendere incerto il risultato. Lo stesso controllo opera nel documento principale e negli iframe. Nessun nuovo script di pagina per la verifica, nessun cambiamento a versione, digest, trust, limite di tempo o impostazione predefinita spenta.

**Simulate** con AX e DOMSnapshot. Prima del codice, 28 rosse e 85 verdi sulla head della #630, 70 rosse e 43 verdi su main. Aggiunti poi casi di geometria e di composizione. Ripetendo le 128 prove definitive dei due file sul testo, 80 rosse su main e 43 su `8f9c88e5d8`. Con la correzione, 128/128 verdi. Insieme a scenario-contract, scenario-consumer, scenario-replay-consumer e scenario-export, 370/370 verdi, comprese le prove delle #628 e #630. Le sole modifiche alle vecchie fixture forniscono gli stili e i rettangoli ora letti. La sola aspettativa cambiata è `circle(40%)`, spiegata sotto.

### 1. Overflow

Ogni antenato con hidden, clip, scroll o auto restringe l’asse interessato. Il rettangolo del testo ripete gli stili del genitore e non applica il ritaglio una seconda volta. Restano necessari almeno 2 × 2 px CSS dopo le intersezioni. HTML e BODY usano il controllo sul documento. Una copia fuori dal pannello è assente al sondaggio corrente. Il replay attende fino alla scadenza senza scorrere.

**Simulate** le copie sr-only 1 × 1 senza clip, height e max-height a zero, lo spostamento orizzontale, un solo asse ritagliato, il bordo, il limite di uno e due pixel e l’eccezione delle radici. **Eseguiti** il pannello chiuso con una sola occorrenza e il canarino con una conferma visibile affiancata alla copia nel pannello chiuso. Il canarino resta nello stesso test, perciò il workflow continua a contare 15 prove browser.

### 2. Clip-path

Si risolvono inset, polygon con regola di riempimento, circle ed ellipse in px o percentuali, posizioni semplici, closest-side e farthest-side. Le percentuali usano il box di riferimento, inclusi border-box, padding-box, content-box e margin-box. La parte round lascia invariato il riquadro di inset. I raggi servono a escludere un testo interamente nell’angolo tagliato.

Il riquadro circoscritto è una stima per eccesso usata per lo scarto iniziale. Per contare occorre anche un intervallo orizzontale di larghezza positiva comune al testo, al documento e a tutte le forme. Si suddivide l’altezza ai vertici e alle intersezioni dei lati, incluse quelle con il rettangolo residuo. Un intervallo trovato in un’altra parte del poligono o fuori dal documento non basta. La soglia 2 × 2 si applica ai riquadri ritagliati. **Non eseguita** una misura dei pixel dipinti, del contrasto o delle sovrapposizioni.

**Simulate** forme ampie, degeneri e concave, angoli esclusi, poligoni annidati disgiunti, ritagli combinati e testo al margine del documento. La fixture `circle(40%)` ha il centro sul testo e un intervallo interno misurabile. Ora vale una corrispondenza. Rimangono «non verificabili, chiedi all’umano» URL come `url(#x)`, path(), sintassi sconosciute, intersezioni curve multiple incerte e geometrie oltre i limiti di lavoro documentati nel README. **Eseguiti** il poligono ampio con paragrafo e il triangolo con il testo dentro il riquadro ma fuori dalla forma.

### 3. App-shell

**Eseguita** in Chromium una misura locale aggiuntiva per 20 giri su ciascun sistema, con lo stesso backendNodeId del testo nei quattro stati di ogni giro. HTML e BODY al 100% con overflow hidden, sezione auto con altezza 80, padding 5 e bordo 4. Documento e viewport restano 800 × 600. DOMSnapshot restituisce `bounds = [0,0,318,98]` e `clientRects = [4,4,310,90]`. Con lo spazio di 300 px prima del testo, l’altezza di scroll è 929 su Linux e 928 su Windows.

| Stato | scrollTop | y del testo | Conteggio su entrambi |
|---|---:|---:|---:|
| Iniziale | 0 | 9 | 1 |
| Dopo lo scroll che lo riporta in vista | 300 | 9 | 1 |
| Sotto il pannello, dentro il documento | 0 | 309 | 0 |
| Sopra il pannello | 400 | −91 | 0 |

Il box dell’antenato comprende il bordo. Si somma l’origine di bounds agli offset locali di clientRects per ottenere l’area interna visibile. Le coordinate del testo includono già lo scroll. Si conservano contentWidth e contentHeight per il documento. La prova a y = 309 isola il veto dell’antenato. **Eseguiti** nella stessa misura anche `left:-9999px`, forme visibili, angoli esclusi, raggio nullo e riferimento URL. **Simulati** gli stati del pannello e il controllo positivo del testo sotto la prima schermata di un documento scorrevole.

### Dieci mutazioni simulate

Una alla volta su copie locali, senza rami di prova. Il controllo integro passa 128/128.

| Punto | Modifica | Prove rosse |
|---|---|---:|
| 1 | Ignorare overflow | 9 |
| 1 | Ritagliare sul BODY | 1 |
| 1 | Includere il bordo al posto dell’area client | 1 |
| 2 | Rendere polygon non verificabile | 12 |
| 2 | Rifiutare round | 4 |
| 2 | Ammettere il raggio nullo | 2 |
| 2 | Usare solo i riquadri | 10 |
| 2 | Consentire l’intersezione con la forma solo fuori dal documento | 1 |
| 3 | Ignorare auto | 2 |
| 3 | Spostare di nuovo il limite superiore del pannello di 300 px | 3 |

### Replay eseguiti su host

Node 26.13.1, Chromium 156 su Debian 12 in Docker sotto `tini -s` e Chrome 158 su Windows. **Simulati** gli assensi della persona. Con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` eseguire `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check text-"` su loopback.

| Caso | Atteso | Linux | Windows |
|---|---|---:|---:|
| Pannello height 0, overflow hidden | Non trovato | 20/20 | 20/20 |
| Sezione con poligono ampio | Superata | 20/20 | 20/20 |
| Testo escluso dal triangolo | Non trovato | 20/20 | 20/20 |
| Pannello auto, testo iniziale | Superata | 20/20 | 20/20 |
| Testo riportato in vista dallo scroll | Superata | 20/20 | 20/20 |
| Testo sotto il pannello | Non trovato | 20/20 | 20/20 |

In un ciclo Windows in parallelo su una revisione intermedia, il giro 14 di `text-panel` ha superato il limite di 30 s (30,509 s). Vitest lo ha segnato fallito anche se la metrica finale riporta un click, zero richieste aggiuntive, chiusura e zero residui. La tabella usa la ripetizione integrale sul commit pubblicato. Soglie e timeout invariati. **Eseguito** lo stesso giro isolato su Windows con la nuova fixture e il codice di main, filtro `-t "live check text-panel round 14$"`. Passato in 19,68 s, timeout non riprodotto.

**Eseguiti** sul commit pubblicato 240/240 replay per sistema, 480/480 in totale. Oltre ai sei casi della tabella, 20 giri per ciascuno dei sei casi delle notti 38 e 39. Il riepilogo automatico di una serie Windows cercava i log con il prefisso della serie precedente. Verificati direttamente gli esiti Vitest e le metriche dei file corretti, con i giri da 1 a 20 per caso.

Un click invocato e osservato a ogni giro, zero richieste aggiuntive durante la verifica, sessione di replay chiusa e nessun processo residuo identificato da PID e data di nascita. Nessun sentinel della pagina negli esiti, eventi, proiezioni di approvazione del sidecar, trace, log o file di stato controllati. Sessione non salvata. Browser arrestato a fine giro. Al termine in Linux restavano soltanto il processo di attesa del contenitore e il comando di inventario. Contenitore riportato allo stato iniziale arrestato, PID 0.

**Eseguiti** 20/20 giri del canarino per sistema con `ATAG_VERIFY_REQUIRE_BROWSER=1`, ciascuno con e senza iframe cross-site. **Eseguite e simulate** su Windows 616 prove verdi dell’area scenari con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` e canarino abilitato. Il file E2E ha un opt-in separato. Per scenario-consumer-files e scenario-store, 87/87 verdi su Windows e 86 verdi su Linux con una prova specifica Windows **non eseguita** su Linux. Coperti sottocartelle, spazi, symlink, junction, nomi brevi 8.3 e unità diversa da C. **Non eseguite** localmente la suite integrale del repository e l’interazione manuale TUI.

## B. Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status -- --upstream-ref upstream/main`. Nessun nuovo commit da classificare. Nessun import e nessuna riga del [ledger](upstream-import-2026-12-16-night39-ledger.json) da cambiare.

## C. Consegna e CI

**Eseguiti** sui due rami lint, imports:check, typecheck:tests e docs:check. Nessuna nuova diagnostica sulle 659 censite. **Eseguiti** anche il controllo UTF-8 e `git merge-tree --write-tree` con main per entrambe le PR e tra i due rami, senza conflitti. Nessuna PR unita.

**Eseguita** la lettura delle PR aperte e dei job della #630 su `522638c92` alle 09:15 di Roma. Diciannove job riusciti, due misure W10.2 native_tools in corso ([seconda](https://github.com/Edo771977/Atomic-Agent/actions/runs/50002822141/job/154133003451) e [terza](https://github.com/Edo771977/Atomic-Agent/actions/runs/50002822141/job/154133003619)) e promptfoo saltato dal workflow. W10.2 calcola la mediana delle tre misure. **Non eseguita** la lettura dei log ancora indisponibili.

**Eseguito** il controllo dei 19 log conclusi della #630. Nessun “Premature close”. [Image-smoke](https://github.com/Edo771977/Atomic-Agent/actions/runs/50002822328/job/154133002381), Windows core reliability e i tre job Bubblewrap, incluso [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50002822095/job/154133004198), verdi. Il [job con installazione predefinita](https://github.com/Edo771977/Atomic-Agent/actions/runs/50002822141/job/154133003216) conferma 15/15 test con browser reale e nessuno saltato. L’aggiornamento del rapporto riavvia le verifiche della #632.

| Ordine | PR | Livello | Head osservato |
|---|---|---|---|
| 1 | [#630](https://github.com/Edo771977/Atomic-Agent/pull/630) | sicurezza | `522638c92` |
| 2 | [#632](https://github.com/Edo771977/Atomic-Agent/pull/632) da main | doc/test | `75e6731a0`, 6 job verdi e 10 in corso prima dell’aggiornamento del rapporto |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | non dichiarato | `56ab053911`, 14 job verdi e [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) rosso |
