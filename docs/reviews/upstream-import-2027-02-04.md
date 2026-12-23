# Notte 62 · Chiusura di Chromium e audit delle dipendenze

Status: review
Owner: docs/reviews/

Rilievi del **23 dicembre 2026**, ora di Roma. Il nome del file segue la sequenza richiesta per i rapporti. **Eseguiti** fetch e cinque controlli di ascendenza su `origin/main` a `b9b06500be`. Presenti #667 (`d2072e28b8`), #668 (`4f0c64938a`), #670 (`8cc64125e0`), #671 (`04ddfd050d`) e #672 (`688c8b887b`). [#673](https://github.com/Edo771977/Atomic-Agent/pull/673) aperta in bozza su `night61-b` a `5c80c7f23e` alla partenza. Nessun nuovo candidato, import o merge di PR.

## E · Prima la #676

**Eseguito** su Windows x64. Su main `npm audit --omit=dev` conta cinque voci alte, incluse le dipendenze indirette, e una bassa. Anche il [job di main](https://github.com/Edo771977/Atomic-Agent/actions/runs/51271563828) fallisce. La [#676](https://github.com/Edo771977/Atomic-Agent/pull/676) porta a zero sia il conteggio locale sia gli avvisi del [job di audit](https://github.com/Edo771977/Atomic-Agent/actions/runs/51277621422/job/158397191129).

- **Eseguita** la verifica sul registro. linkedom 0.18.15 e html-to-text 10.0.1 chiedono ancora htmlparser2 ^10.1.0. Un lock di prova con htmlparser2 12 diretto lascia due copie di domutils 3 sotto i due pacchetti.
- Resta htmlparser2 10.1.0. Solo il suo figlio domutils passa a ^4.1.2. Il lock condivide 4.1.2 con css-select. L’override di hono passa a ^4.13.26, risolto a 4.13.28. Nessun nuovo nome di dipendenza. Il primo tentativo di qualificare la chiave di htmlparser2 con @10 dava EOVERRIDE, risolto vincolando il solo figlio.
- **Eseguiti** 878 test web, web-search e read-document per versione con le stesse attese. Verificati ESM e CommonJS su Node 25.7.0 e 26.15.1 con lettura DOM, feed, selettore e testo. Build, bundle ESM e iniezione SEA Windows x64 riusciti, `atomic-agent.exe --version` restituisce 0.8.0. **Non eseguite** firma e distribuzione.
- **Eseguito** il confronto sulla stessa [pagina W3C](https://www.w3.org/TR/selectors-4/) della #670, SHA-256 `5d3b3f7e1fcc562dcec1a01ad2c5651e9f0bac294b255a75352e9df202604e6d`. Identici ordine e digest di sette selettori, link, testo semplice e conversioni file. Readability restituisce 184.658 caratteri di testo e 414.734 di Markdown. Defuddle ne restituisce 171.339 e 393.922. Identico SHA-256 del JSON dei confronti `f31f5d228942b40b110102f938121f76de538d730cf3300a38e0af1602a99fba`. Altri 20 confronti per versione tutti uguali. **Simulato** il risultato DuckDuckGo aggiunto alla pagina.

### Cosa resta esposto

**Simulato** un documento con 20.000 div annidati intorno a un paragrafo. **Eseguiti** i convertitori di prodotto in worker Node separati, terminabili dal padre a 5 s. Su main e sulla proposta, stessi risultati nella prova singola e nei venti giri di controllo.

| Percorso | Esito sui due lock |
|---|---|
| read-document, testo e Markdown | Testo atteso restituito. Parser e Tokenizer con limiti propri, senza visita del DOM tramite domutils |
| Link di crawl e parser di ricerca | Completano, nessun link o risultato nel campione |
| convertHtmlToText | RangeError per stack esaurito. Lo stack attraversa @selderee/plugin-htmlparser2 |
| extractWebContentAsync con preferenza Readability o Defuddle in testo, e Readability in Markdown | Il padre interrompe il worker a 5 s in tutti e tre i casi |

La pagina può ancora impegnare a lungo il thread dell’estrazione web. La scadenza riguarda la chiamata intera, compresi gli eventuali percorsi di riserva. Non identifica la funzione lenta né dimostra che l’intero agente si arresti. **Non eseguita** una modifica ai limiti del prodotto. I worker appartengono alla prova. Restano distinti il rischio osservato e i sei avvisi di domutils chiusi con l’aggiornamento.

## A · La #673 dopo il merge di main

Su `night61-b`, merge `1cff2349aa` e correzione `2f6e9d9747`, senza riscrivere la storia.

| Difetto letto e riprodotto | Comportamento aggiornato |
|---|---|
| Un Node supportato senza FFI non avviava il browser | Assenza del modulo o architettura diversa da x64 e arm64 selezionano spawn e taskkill /PID … /T /F come su main, anche alla scadenza di CDP. Attesa ordinaria della radice fino a 3 s, senza garanzia sull’albero. Errori di job e creazione nativa restano errori |
| Lo stop chiudeva gli handle anche nell’incertezza e conservava la promessa rifiutata. Il contesto spariva mentre ready rimaneva valido | Uno stop condiviso segnala l’incertezza. Il backend invalida ready, mantiene il job e la radice e ricontrolla entrambi prima di toccare il profilo. Se occupati o illeggibili, invita a riprovare e a chiedere alla persona. Conferma tardiva e fine del runtime liberano gli handle. Il rilascio finale da solo non certifica l’uscita |

**Eseguita** la verifica dell’avviso al primo caricamento diretto su Node 26.15.1. Si riusa il filtro sincrono di windows-process, rispettando la modalità di trace. **Simulati** i due difetti con 12 test rossi su 16 prima della correzione. Anche il replay restituiva un errore generico. Sulla punta passano 176 test mirati, inclusi avvio non pronto, errore nativo, chiusure concorrenti, uscita inattesa, helper vivo, rilascio singolo, contesto disconnesso, riapertura visibile, passaggio offline, replay senza esposizione del sentinel e arresto finale. Il replay usa un contesto separato. Non può riaprire un browser dal contesto già chiuso.

### Prove sul PC del proprietario

**Eseguite** con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, Chrome di sistema, server su loopback, profili distinti in sottocartelle con spazi. **Simulati** contenuto delle pagine, interazioni, assensi e assenza di FFI nei test unitari. Nella serie con Node 25.7.0 l’assenza del modulo è reale.

| Controllo | Risultato eseguito |
|---|---|
| Node 25.7.0, pagina locale con titolo e testo | 10/10 aperture, letture e chiusure, 110 identità verificate uscite da un osservatore separato. Non è una misura dei tempi |
| Node 26.15.1 con finestra e senza | 1/1 con finestra e 20/20 headless |
| Secondo processo collegato via CDP | 20/20. Dopo l’uscita del client, il browser di prova esterno al client risponde ancora a /json/version e conserva il titolo della pagina. Solo il proprietario lo arresta |
| Terminazione improvvisa | 20/20. Terminato tramite handle il figlio Node di prova che possedeva Chromium. Nessuna delle 248 identità PID e nascita ancora viva al controllo entro 3 s |
| Percorsi | 20/20 su junction e nome breve 8.3, con spazi e directory annidate. **Simulata** l’unità D. **Non eseguito** il symlink nativo di directory, creazione negata dall’host |

**Eseguiti** fuori dalla sandbox 31/31 casi di `scenario-replay.test.ts` con Chrome. Dentro la sandbox 24/31 in errore sia sulla modifica sia su main. Riproduzione con `node node_modules/vitest/vitest.mjs run src/tools/browser/scenario-replay.test.ts`. Un secondo fallimento su host si riproduce con `node node_modules/vitest/vitest.mjs run src/tools/browser/stop-launched-browser.test.ts` su entrambi i rami. Alla riga 73 il normale ChildProcess Node della fixture non ha ancora exitCode o signalCode dopo i 3 s di attesa di taskkill. Due casi su tre superati in entrambi i checkout. Nessuna modifica alle asserzioni.

**Eseguito** il controllo separato `real runtime save/trust/replay`. Nessun sentinel rilevato nei risultati, nelle richieste di assenso, negli eventi, nei log e trace raccolti, nella cronologia e nei file di stato controllati. Tredici processi osservati e nessun residuo. Due richieste alla pagina, zero alla destinazione vietata e una al controllo positivo.

Altri dieci giri di stabilità su Node 25.7.0 hanno dato lo stesso esito. Su tutti i venti giri l’osservatore ha confermato l’uscita di 220 identità complessive, con profili separati. La verifica indipendente continua dopo il ritorno dello stop legacy.

### Matrici Windows

**Eseguite** in sequenza sulla punta della #673 che include #667 e #668, Windows x64, Node 26.15.1. Dalle 08:52 alle 09:25 senza altre prove o build locali sovrapposte. Anche `ATOMIC_AGENT_SCENARIO_TIMING=1` e `ATOMIC_AGENT_TEST_CHROME_PATH` impostate. Prima N copie del primo comando, poi N copie del secondo con true, text-visible o value-ok. Venti giri per processo. I tempi di gruppo includono Vitest e non il confronto preliminare. La mediana è la somma dei due tempi di inventario per giro completo.

```text
node node_modules/vitest/vitest.mjs run src/runtime/scenario-inventory.test.ts -t "cross-checks"
node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check true round "
```

| Serie | Passo | Superati | Scadenze Vitest | Coppie complete | Identità censite | Residui | Mediana ms | Gruppo s |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | check | 20/20 | 0 | 20 | 264 | 0 | 3.309 | 143,55 |
| 1 | text | 20/20 | 0 | 20 | 269 | 0 | 3.223 | 142,44 |
| 1 | value | 20/20 | 0 | 20 | 255 | 0 | 3.282 | 143,95 |
| 3 | check | 59/60 | 0 | 59 | 745 | 0 | 3.758 | 172,91 |
| 3 | text | 60/60 | 0 | 60 | 748 | 0 | 3.697 | 169,77 |
| 3 | value | 60/60 | 0 | 60 | 755 | 0 | 3.670 | 175,30 |
| 5 | check | 100/100 | 0 | 100 | 1.228 | 0 | 4.295 | 216,86 |
| 5 | text | 98/100 | 0 | 98 | 1.212 | 0 | 4.764 | 231,89 |
| 5 | value | 98/100 | 0 | 98 | 1.206 | 0 | 4.698 | 238,03 |

**535 successi su 540**, 22 processi di test verdi e cinque rossi. Un check, due text e un value non verificabili. Un altro value al giro 16 ha restituito una sola lettura `present` tardiva e la nuova diagnosi «verifica non completata entro il tempo previsto, chiedi all’umano». Zero segnalazioni di valore diverso. Le cinque asserzioni fallite precedono il primo inventario. In quei casi l’assenza di superstiti non è misurata.

Eseguiti 27 confronti nativo/CIM, 20.537 identità comuni, 233 nascite e 77 uscite. Sui 535 giri completi, 6.682 identità nella fotografia del banco e 6.458 confermate vive dall’osservatore separato alla presa in carico. Zero residui in entrambi i controlli. Ultima uscita osservata da 7 a 205 ms, mediana 17 ms dalla chiusura del collegamento. Sui 540 giri intervallo tra chiusura del collegamento e ritorno dallo shutdown da 116 a 1.762 ms, mediana 312 ms. Nessun avviso FFI o sentinel di pagina nei log dei gruppi.

## B · macOS

**Eseguite** le [sei letture dopo la chiusura](https://github.com/Edo771977/Atomic-Agent/blob/79cefb64efca43b5a9eb3078ad5cb272b12d2016/docs/reviews/night62-macos-chromium.md) su 540 alberi del prodotto main. **Simulati** contenuto delle pagine e interazioni. SIGTERM inviato a tutte le radici, nessuna escalation a SIGKILL. Mediane dell’evento exit 33, 51 e 74 ms. A una e tre serie nessun residuo alla lettura nominale di 3 s. A cinque serie 363 renderer a 3 s e 256 a 10 s in 119 giri. Anche limitandosi ai prelievi avviati ad almeno 10 s, restano 251 renderer in 117 giri. `ps lstart` ha risoluzione di un secondo. I tempi dell’ultimo figlio sono limiti di osservazione. Il rapporto separato riporta ritardi del campionamento e classificazione delle dodici asserzioni della Notte 61.

Il [job di main con il banco temporaneo](https://github.com/Edo771977/Atomic-Agent/actions/runs/51276320244/job/158392960219) è rosso con 300 asserzioni sui residui e 28 altri fallimenti. Nessuna scadenza Vitest o verifica booleana fallita, si ripetono gli esiti di replay inattesi. Invariata l’asserzione a 100 ms.

La correzione in bozza avvia una sessione privata e usa il suo capogruppo ancora vivo per segnalare solo quel gruppo. Il supervisore verifica il gruppo prima del lancio, passa gli argomenti separatamente e non cerca PID da terminare dopo il riuso. **Eseguito** con processi veri e **simulati** CDP e helper non cooperativo, [20/20 rossi prima](https://github.com/Edo771977/Atomic-Agent/actions/runs/51282938188/job/158414791871), poi [40/40 verdi](https://github.com/Edo771977/Atomic-Agent/actions/runs/51283869612/job/158417870280), anche con radice che ignora TERM e symlink. Il [primo controllo reale](https://github.com/Edo771977/Atomic-Agent/actions/runs/51283427593/job/158416419027) a cinque serie value ha 92 successi su 100, cinque scadenze, tre altri fallimenti e nessun residuo nei 96 inventari disponibili. Quattro mancanti. Il job è rosso.

La [conferma indipendente](https://github.com/Edo771977/Atomic-Agent/actions/runs/51285161007/job/158422195404) ripete 100 value a cinque serie. Nessun superstite in 95 alberi (1.045 identità) a ciascuna delle sei letture, fino a 10 s. Manca il primo giro di ciascun processo. Il PID radice osservato è ora quello del supervisore. In tutti i 95 casi riceve TERM e conclude con il KILL del proprio gruppo. **Non misurato** il segnale di morte del browser sottostante. Il banco originale conta separatamente 85 coppie complete, zero residui e 15 inventari mancanti. Il job è rosso con 15 fallimenti di giro e due scadenze senza numero di giro. Nessuna scadenza Vitest da 30 s. Il filtro dei log non permette di attribuire i cinque errori del primo giro. La proposta resta in bozza.

## C · Upstream

**Eseguiti** `git fetch upstream main` e `npm run --silent upstream:status -- --upstream-ref upstream/main`. Nessun nuovo commit dopo `50b410e4e6`. Nessun import.

## Lacune e riproduzioni

- Gli inventari mancanti non dimostrano l’assenza di superstiti. Nessuna garanzia equivalente al Job Object sul percorso legacy. Le prove Windows riguardano il PC x64. **Non eseguita** la matrice su Windows arm64.
- Su macOS manca una prova sui discendenti che cambiano gruppo. Il supervisore non li raggiunge. **Non eseguita** una nuova matrice completa dopo la correzione, solo il gruppo con più superstiti. La verifica CDP esterna è stata eseguita su Windows.
- Il [primo Windows core della #676](https://github.com/Edo771977/Atomic-Agent/actions/runs/51277621416/job/158397192150) è fallito con EPERM in rmSync alla riga 21 di engine-registered-identity-native.test.ts. **Eseguito** in entrambe le copie Windows il comando sotto, con `ATOMIC_AGENT_ENGINE_OBSERVE=1`. Stessa asserzione rossa su main e sulla proposta, riga 92, il file PID esiste ancora. Non riprodotto localmente l’EPERM di GitHub. Nessun cambiamento ai test del motore.

```text
node node_modules/vitest/vitest.mjs run src/local-llm/server/engine-registered-identity-native.test.ts -t "removes both PID and identity records after a verified stop"
```

## Verifiche e ordine proposto

**Eseguiti** un secondo fetch di main invariato, lint, imports:check, typecheck:tests e docs:check sui rami della notte. 659 diagnostiche note, zero nuove. Il primo docs:check del rapporto ha trovato il link locale al documento della #677, ancora fuori da main. Corretto con il collegamento al commit e ricontrollato. Controllo con `git merge-tree --write-tree` per tutte le 15 coppie tra main e le cinque proposte. La compatibilità testuale non prova il comportamento combinato. **Non eseguita** una suite completa locale. Nessuna soglia, asserzione di replay o quarantena modificata.

Stato GitHub alle 09:33 di Roma del 23 dicembre. Le esecuzioni temporanee di misura, rendicontate sopra, sono distinte dalla CI delle punte. I workflow temporanei sono stati eseguiti su `night62-b` e `night62-macos`, senza altri rami di prova. Rimossi dalle differenze proposte.

| Ordine | PR e livello | Stato della CI GitHub |
|---:|---|---|
| 1 | [#676](https://github.com/Edo771977/Atomic-Agent/pull/676) · sicurezza · `8dbbd20890` | Audit verde. 24 job verdi, [Windows core rilanciato](https://github.com/Edo771977/Atomic-Agent/actions/runs/51277621416/job/158422434738) in corso dopo il rosso |
| 2 | [#673](https://github.com/Edo771977/Atomic-Agent/pull/673) · sicurezza · `2f6e9d9747` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51278249271) e altri controlli verdi, 26 successi, promptfoo saltato da GitHub. Tolta dalla bozza |
| 3 | [#677](https://github.com/Edo771977/Atomic-Agent/pull/677) · doc/test · `79cefb64ef` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51286729846) in corso, sette job verdi incluso isolamento LSP |
| 4 | [#678](https://github.com/Edo771977/Atomic-Agent/pull/678) · sicurezza · `9d4bea735e` | Bozza. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51286742655) in corso, dodici job verdi compresi gli altri tre workflow. Attendere la revisione del gruppo e dei fallimenti macOS |
| 5 | [#679](https://github.com/Edo771977/Atomic-Agent/pull/679) · doc/test · `6688374e74` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51287551978) in coda e isolamento LSP in corso sul primo invio. CI della registrazione finale sulla PR |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) · percorsi e preferiti cloud | [Windows core rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493), ramo non toccato |
