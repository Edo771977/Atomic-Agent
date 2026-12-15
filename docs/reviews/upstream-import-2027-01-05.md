# Notte 32 — Nomi dei file OCR e controlli di stato nel replay

Status: review
Owner: docs/reviews/

Rilevazioni del 15 dicembre 2026, ora di Roma. Il nome del rapporto segue la sequenza richiesta. Nel [ledger](upstream-import-2026-12-15-night32-ledger.json) cambiano solo le due voci relative a media-text e al replay rispetto alla [notte 31](upstream-import-2026-12-15-night31-ledger.json).

**Eseguiti** `git fetch origin main` e tre controlli `git merge-base --is-ancestor` con esito 0 per #609 `5ff57c641a`, #610 `0249a7eb5f` e #611 `22afa4ff92`. Base comune dei tre rami indipendenti `0249a7eb5f7b40765085e3293ea85fc1444404a5`. Nessun merge, import o ramo di prova. Restano invariati i default, le esclusioni, il congelamento del consenso persona e le PR preesistenti.

## A. OCR locale

La [#612](https://github.com/Edo771977/Atomic-Agent/pull/612) ripristina U+200C. U+200D richiede un pittogramma a sinistra, anche con VS16 o modificatore, e un pittogramma o modificatore a destra. La proprietà Extended_Pictographic copre anche intervalli riservati. Non occorre il catalogo RGI.

**Simulate** prima del codice su main 5 regressioni su 262 casi. Fallivano `نامه‌ها.png`, `मैं‌ने.jpg`, `🏳‍🌈.png` senza VS16, `🐈‍🦄.jpg` e `👩‍🏽.png`. Dopo A1, 262/262 verdi. Accettati anche `👨‍👩‍👧‍👦.png`, `🏳️‍🌈.png` con VS16, `fattura.png`, `ab.png`, `sub/عربي שלום 日本 città 👩🏽‍💻.wav` e `sub/عربي שלום 👨‍👩‍👧‍👦.png`. Respinti prima del consenso i nomi seguenti, qui con gli escape visibili.

- `fattura\u202Egnp.exe` e `a\u200bb.png`
- `a\u200db.png`, `\u200d.png` e `1\u200d2.png`
- Percorsi PNG e WAV con controlli bidi, C0, DEL, C1, U+200B, U+2060, U+FEFF o joiner isolato in un componente.

**Simulate** altre 17 regressioni prima di A2–A4, con A1 già corretta. Poi 282/282 verdi. Coperti dati su E:, spazi, 8.3, alias, progetto annidato, radice, home e antenati di progetto, stato e input. Una variabile vuota o di soli spazi non modifica consenso o avvisi. Una cartella troppo ampia produce l’avviso e lascia i dati standard. Per una cartella ammessa il controllo dei file considera solo le lingue richieste, ita ed eng senza opzioni. Un file assente lascia decidere l’inventario. Un collegamento interrotto o verso dati protetti restituisce il controllo alla persona prima di avviare Tesseract. Verificata anche l’assenza del sentinel in risultato, richieste e proiezioni di approvazione.

**Simulate** sette mutazioni rilevate su ZWNJ, U+200B, antenati, home canonica, destinazione protetta, ita implicito e variabile composta da spazi. La prima fixture della home lasciava sopravvivere la mutazione sul percorso canonico. Con due alias distinti dello stesso percorso il test la rileva.

**Eseguite** su Windows 431 prove attive della selezione `media-text`, incluse fixture simulate. Con `ATOMIC_AGENT_MEDIA_TEXT_E2E=1` e dati inglesi sotto il codice privato qaa, una variante locale della fixture opt-in ha letto “Project notes” con Tesseract reale e assenso simulato. Venti giri sui cinque nomi `نامه‌ها.png`, `मैं‌ने.jpg`, `🏳‍🌈.png`, `👨‍👩‍👧‍👦.png`, `🏳️‍🌈.png`. Cento letture conformi e cartella temporanea vuota dopo ogni lettura.

**Eseguiti** 20 giri in un contenitore Linux Debian senza rete con `ATOMIC_AGENT_MEDIA_TEXT_HOST_TESTS=1`, Node 26 e il modulo di ammissione della #612. File reali con gli stessi cinque nomi, home temporanea, progetto annidato e symlink reali. Ammessi `/usr/share/tesseract-ocr/5/tessdata`, la sottocartella tessdata della home e un collegamento esterno. Esclusi radice, home e antenati. Interrotta la richiesta se eng indirizza a progetto, stato o input protetto, anche senza opzioni. Lo stesso file non impedisce la richiesta del solo francese. **Non eseguito** Tesseract su Linux.

**Limite residuo.** Resta una finestra tra controllo dei file e avvio del processo. Una sostituzione concorrente può cambiare ciò che il motore legge. Nessun dato di stderr viene esposto alla persona o ai log. Il processo controlla internamente gli errori di caricamento e scarta stderr. La prova di sostituzione concorrente è **non eseguita**.

## B. Replay

La [#613](https://github.com/Edo771977/Atomic-Agent/pull/613) conserva la lettura ARIA autorizzata. Se il flag manca o la pagina contiene iframe, consulta l’albero di accessibilità per frame nel contesto dell’agente. Solo il frame principale fornisce lo stato. Un duplicato ferma il passo. Restano i controlli dell’URL e delle richieste rifiutate. Nessuno script aggiunto alla pagina dal controllo. Il riepilogo separa il progetto dall’ultimo check. Dopo click, type o act la verifica fallita o non verificabile avverte che un’azione potrebbe essere già stata completata in parte.

**Simulate** su main 13 prove rosse e 71 verdi nei tre file mirati. Il primo giro ha segnalato anche quattro errori asincroni delle asserzioni sui rifiuti. Dopo la correzione 84/84 verdi. Coperti stato vero e falso, duplicato e bersaglio nel solo iframe, comparsa prima e dopo la scadenza, ambiguità immediata, annullamento, avviso con e senza azione e testo esatto del riepilogo. Otto mutazioni rilevate su filtro del frame, duplicato, flag esplicito, attesa, ambiguità, intervallo, avviso e riepilogo.

**Simulata** una verifica di 30 s costantemente contraria, letture istantanee e orologio controllato. Prima 300 letture, dopo 62. Campioni a 0, 100, 300, 600, 1000 ms, poi ogni 500 ms fino a 29500 ms. Per ciascuna lettura si eseguono `checkRead`, `dispatchGuard` e la verifica della fiducia prima e dopo. Il limite complessivo e l’annullamento restano attivi.

**Eseguite** 251 prove attive su Windows con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1`, incluse prove simulate, alias nativi e digest. Con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e filtro `live check iframe`, Chromium reale, loopback e assensi simulati. Su main il primo giro si è fermato al passo 3 con “non verificabile, chiedi all’umano”. Sul ramo 20/20 esiti corretti. Un click toglie la spunta a Salvato. Due richieste iniziali per pagina e iframe dello stesso host, un click osservato dal backend e dalla pagina, zero richieste durante la verifica, contesto chiuso e zero processi di proprietà residui in ogni giro. Tempi complessivi, inclusi avvio e chiusura, in millisecondi.

| Giri | Minimo | p50 (10°) | p95 (19°) | Massimo |
|---:|---:|---:|---:|---:|
| 20 | 9932 | 11216 | 11762 | 12207 |

**Non eseguite** prove Chromium Linux, macOS o con iframe di altra origine, suite integrale locale, prove con documenti o profili personali. I test instabili indicati dal proprietario sono rimasti invariati.

## C. Upstream e CI

**Eseguiti** `npm run --silent upstream:status -- --upstream-ref upstream/main` prima e dopo `git fetch upstream main`. Punta invariata `898d119cafc5a4fb3c793fa15f67524debc98ea8`. SHA-256 identico `17927481ae75264017a8e3a897304732845ca14792a4c2404c422d94c4fefe73`. Su 1034 patch, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare secondo il [perimetro](../user/fork-scope.md). Nessuna sotto-ondata proposta.

**Eseguita** la ricerca di “Premature close” nei sei log Bubblewrap completati di A e B. Zero occorrenze. Sei test verdi di sandbox-git-integration per job. Durate in millisecondi.

| Run | Normale | ARM64 | Root |
|---|---:|---:|---:|
| [#612](https://github.com/Edo771977/Atomic-Agent/actions/runs/49656498662) | 44435 | 32083 | 35532 |
| [#613](https://github.com/Edo771977/Atomic-Agent/actions/runs/49657557348) | 31796 | 21643 | 35048 |

## D. Consegna

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sui tre rami. Nessun nuovo errore rispetto alle 659 diagnostiche censite. Il primo docs:check di A segnalava checksum diversi per gli archivi. Riproduzione identica su main con gli stessi file in CRLF e `npm run docs:check`. Ripristinati nel clone i byte LF di Git, senza modifiche agli archivi nelle PR. Controllo superato. Eseguito `git merge-tree --write-tree` per ogni ramo contro main e per le tre coppie, senza conflitti. Verificato anche il delta strutturale del ledger.

**Eseguita** la lettura delle PR aperte alle 23:01:41 del 15 dicembre, ora di Roma. Il push di questa fotografia riavvia i controlli sulla #614. I job ancora in corso non hanno un esito definitivo.

| Ordine | PR e livello | Head | CI GitHub |
|---|---|---|---|
| 1 | [#612](https://github.com/Edo771977/Atomic-Agent/pull/612) [sicurezza] | `ae9610088` | 11 IN_PROGRESS, 10 SUCCESS |
| 2 | [#613](https://github.com/Edo771977/Atomic-Agent/pull/613) [sicurezza] | `ffcdafa67` | 11 IN_PROGRESS, 10 SUCCESS |
| 3 | [#614](https://github.com/Edo771977/Atomic-Agent/pull/614) [doc/test] | `1700073ac` | 16 IN_PROGRESS |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab05391` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
