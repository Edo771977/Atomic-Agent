# Notte 31 — OCR locale e verifica di stato nel replay

Status: review
Owner: docs/reviews/

Rilevazioni del 15 dicembre 2026, ora di Roma. Il nome del rapporto segue la sequenza richiesta. Nel [ledger](upstream-import-2026-12-15-night31-ledger.json) cambiano solo le voci #590 e #1691 rispetto alla [notte 30](upstream-import-2026-12-15-night30-ledger.json). Nessun import, merge, ramo di prova o intervento sulle PR preesistenti.

**Eseguiti** `git fetch origin main` e `git merge-base --is-ancestor` per #607 `1b498c0d00` e #608 `ef4824bfd4`, entrambi con esito 0. FETCH_HEAD e origin/main coincidono su `ef4824bfd4301798603d45fc6b81c35273391973`, base indipendente dei tre rami.

## A. OCR e nomi dei file

La [#609](https://github.com/Edo771977/Atomic-Agent/pull/609) riprende dalla #600 la cartella dati, il limite nelle ri-ammissioni e il controllo sui nomi. I codici ammettono due suffissi. Tre codici di 15 caratteri (3 + 6 + 6) e due separatori danno 47 caratteri. Tab e spazi separano gli argomenti. Gli errori di sintassi mostrano la guida.

Il consenso annuncia la cartella personalizzata senza rivelarne il percorso. Solo dopo l’assenso si verificano posizione, percorso canonico e tipo. La directory valida passa sia all’inventario sia all’OCR. Se ignorata, un avviso fisso spiega il motivo senza il percorso. Senza `--lang` resta la scelta ita/eng, ora anche dai dati personalizzati. Nessuna modifica alle installazioni di sistema Windows.

Il limite segue il file ammesso fino alle verifiche sul descrittore. La crescita a 11 MiB era già fermata dal confronto dell’identità e della dimensione. Cambia il motivo visibile, che ora indica 10 MiB. Per audio e immagini U+200D è consentito solo in sequenze emoji composte RGI riconosciute da Unicode. Questo conserva nomi come 👩🏽‍💻 senza accettare joiner arbitrari tra lettere.

**Simulate** su main 37 prove rosse e 257 verdi nei test del consumer e del comando. Coperte le varianti linguistiche, la crescita durante l’inventario, i nomi multilingue e ingannevoli, il diniego prima degli accessi e gli alias della cartella dati, inclusi percorsi su D: ed E:, spazi, collegamenti e nomi brevi. Rilevate cinque mutazioni su limite, inoltro della directory, U+200B, secondo suffisso e tab.

**Eseguite** su Windows e Linux Debian in Docker 20/20 letture per sistema della scritta sintetica “Project notes”. Con `ATOMIC_AGENT_MEDIA_TEXT_E2E=1` e `ATOMIC_AGENT_MEDIA_TEXT_TEST_DATA` diretto al file inglese, la fixture copia quei dati come qaa in una cartella esterna con spazi. qaa è assente dall’inventario standard. Su main Windows 20/20 fallivano con lingua mancante. Ripetuti entrambi i cicli dopo aver corretto la separazione delle righe nell’asserzione sull’inventario. Prova aggiuntiva eseguita su Windows in copia temporanea, con gli stessi limiti e consenso simulato. Il motore standard senza variabile non elenca ita. Con i soli dati italiani attraverso junction e percorso 8.3, senza `--lang`, 20/20 esiti riportano ita e il testo atteso. Su Linux questa variante italiana specifica è **non eseguita**.

**Eseguite** le suite mirate media-text con 398 test attivi verdi per sistema, inclusi test simulati. Nel primo avvio Windows in sandbox il test del turno con shell è scaduto a 15 s. Rieseguito fuori sandbox senza cambiare la soglia, superato. I test host separati restano opt-in.

## B. Verifica di stato

La [#610](https://github.com/Edo771977/Atomic-Agent/pull/610) mantiene la versione 1. Main rifiuta ancora una definizione con check perché il tipo è sconosciuto. La modifica del contenuto cambia il digest, richiede nuovo trust e compare nella presentazione. Qualunque combinazione di check e screen si ferma prima dei backend. Il replay del browser conserva il turno, le approvazioni vive, i domini e i limiti esistenti.

La vista ARIA autorizzata deve contenere un solo bersaglio con nome e ruolo esatti. Il flag mixed non soddisfa nessuno dei due stati. Playwright omette il flag falso. Quando manca il flag, nel solo contesto di replay e con un unico frame, il backend usa `Accessibility.getFullAXTree` tramite una sessione CDP che poi scollega. Controlla URL, guardie e unicità. Questa chiamata legge l’albero di accessibilità senza azioni, script di pagina o richieste HTTP. Se lo stato resta ignoto chiede all’umano. Campionamento ogni 100 ms entro il limite del passo, 10 s di default e massimo 30 s, con controllo anche sulla singola lettura. Esiti numerati transitori. Nessun risultato nello store o nella cronologia.

**Simulate** prima dell’implementazione 29 regressioni su main. Ripetendo il confronto con tutti i test finali su main pulito si ottengono 36 fallimenti simulati e 20 di store su filesystem. Verificati anche i casi asincroni, cambio lingua e duplicati, revoca, annullamento, snapshot bloccato o illeggibile, stato assente, trust, messaggi, sentinel e compatibilità delle definizioni precedenti. Otto mutazioni rilevate su unicità, nome, mixed, stato assente, fallimento a scadenza, tetto del timeout, ruoli e combinazione con screen. Un primo mutante sullo stato assente era sopravvissuto. Il test ora simula anche una lettura che restituisce uno stato indefinito.

**Eseguite** 249 prove mirate Windows, comprendenti fixture simulate, ammissione di file e approvazioni. Su Linux 158 prove attive in quattro file e 31/31 prove Chromium del file preesistente scenario-replay.test.ts invariato. Con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` il test di digest e revoca ha completato 20 giri per sistema. In sandbox Windows erano falliti anche due test esistenti sugli alias. Sulla stessa base fuori sandbox passano tutti e 26 i casi precedenti, restano rossi solo i 20 nuovi.

**Eseguite** prove con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, browser dell’agente, server loopback e assensi simulati. Ogni giro ha prodotto una richiesta iniziale, un solo click confermato anche dal titolo della pagina, zero richieste successive, chiusura del contesto e zero processi di proprietà residui dopo lo shutdown. Il caso negativo resta non selezionato e termina al passo 3 con “verifica fallita (atteso checked)”. I tempi comprendono avvio, runtime, inventario dei processi e chiusura, in millisecondi, ranghi 10 e 19 su 20.

| Sistema | Esito atteso | Giri conformi | p50 | p95 |
|---|---|---:|---:|---:|
| Linux | superata | 20/20 | 1552 | 1952 |
| Linux | fallita | 20/20 | 2307 | 2605 |
| Windows | superata | 20/20 | 11582 | 12782 |
| Windows | fallita | 20/20 | 12335 | 13361 |

Al primo giro Linux il PID 1 del contenitore era sleep. Il controllo ha rilevato figli già terminati in stato Z. Ripetizione con `tini -s` per raccoglierli, senza allentare assert o timeout. Dopo il limite sulla singola lettura, quattro casi negativi Windows su 20 hanno dato l’esito previsto ma l’ultima lettura del titolo ha restituito una stringa vuota in chiusura. La lettura può terminare dopo la chiusura del contesto. Il test ora verifica il titolo al primo snapshot dopo il click e conta anche gli eventi di click emessi dalla pagina per l’intero replay. Tabella riferita alla ripetizione con entrambi i controlli. **Non eseguite** prove macOS, suite integrale locale, prove con documenti o profili personali.

## C. Upstream e diagnostica

**Eseguito** `npm run --silent upstream:status -- --upstream-ref upstream/main` prima e dopo `git fetch upstream main`. Punta invariata `898d119cafc5a4fb3c793fa15f67524debc98ea8`. SHA-256 dei due file identico, `9170425b0b6ab15acf5b086ba73029a425309e0564cecec5e91a80f2b5de3505`. Su 1034 patch, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare secondo il [perimetro](../user/fork-scope.md), nessuna sotto-ondata.

**Eseguita** la ricerca di «Premature close» nei log Bubblewrap completati dopo #604. Zero occorrenze nei run elencati. Il file sandbox-git-integration ha superato sei test per ciascun job. Tempi in ms.

| Run | Normale | ARM64 | Root |
|---|---:|---:|---:|
| [49569414625](https://github.com/Edo771977/Atomic-Agent/actions/runs/49569414625) | 23962 | 21137 | 31143 |
| [49622641651](https://github.com/Edo771977/Atomic-Agent/actions/runs/49622641651) | 29735 | 32218 | 36068 |
| [49625326339](https://github.com/Edo771977/Atomic-Agent/actions/runs/49625326339) | 41439 | 34032 | 31549 |
| [49625619992](https://github.com/Edo771977/Atomic-Agent/actions/runs/49625619992) | 36025 | 32606 | 24003 |
| [49626474758](https://github.com/Edo771977/Atomic-Agent/actions/runs/49626474758) | 24279 | 32798 | 30484 |

Nella prima revisione della #610 il [job Renderer network namespace](https://github.com/Edo771977/Atomic-Agent/actions/runs/49625326339/job/152831410422) ha superato 27 prove su 28. Timeout a 15000 ms nel caso dell’alias di eseguibile con spazi di app-renderer.test.ts. **Eseguito** il tentativo su main con `ATOMIC_AGENT_REQUIRE_BWRAP=1 ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH=/usr/lib/chromium/chromium npx vitest run src/tools/app/app-renderer.test.ts -t "accepts a native executable alias"`. Il contenitore ha negato la creazione del namespace di rete (Operation not permitted). Riproduzione identica **non eseguita**, causa non attribuita. Nessuna modifica al renderer o alle soglie. Nel [run successivo della #610](https://github.com/Edo771977/Atomic-Agent/actions/runs/49626474758) lo stesso caso è passato in 992 ms e il file ha superato 28/28 test.

## D. Consegna

**Eseguiti** lint, imports:check, typecheck:tests e docs:check per i tre rami. Nessuna nuova diagnostica rispetto alle 659 censite. Controllati UTF-8, delta strutturale del ledger e `git merge-tree --write-tree` di ogni ramo contro main e delle tre coppie, senza conflitti.

**Eseguita** la lettura delle PR aperte alle 20:27:29 del 15 dicembre, ora di Roma. Il push di questa fotografia avvia altri controlli sulla PR del rapporto. La chiusura della #600 è riservata al proprietario.

| Ordine | PR e livello | Head | CI GitHub |
|---|---|---|---|
| 1 | [#609](https://github.com/Edo771977/Atomic-Agent/pull/609) [sicurezza] | `d9bd46104` | 11 IN_PROGRESS, 1 SKIPPED, 12 SUCCESS |
| 2 | [#610](https://github.com/Edo771977/Atomic-Agent/pull/610) [sicurezza] | `15832e187` | 11 IN_PROGRESS, 1 SKIPPED, 10 SUCCESS |
| 3 | [#611](https://github.com/Edo771977/Atomic-Agent/pull/611) [doc/test] | `7bc786d4c` | 16 IN_PROGRESS |
| Da chiudere, sostituita da A | [#600](https://github.com/Edo771977/Atomic-Agent/pull/600) [sicurezza] | `f4c746802` | 1 FAILURE, 14 SUCCESS · [W10.2 complete-step cost (skipped)](https://github.com/Edo771977/Atomic-Agent/actions/runs/49305301161/job/151708030872) |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab05391` | 1 FAILURE, 14 SUCCESS · [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
