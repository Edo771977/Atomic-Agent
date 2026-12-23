# Notte 60 · Scadenze del replay e uscita di Chromium su Windows

Status: review
Owner: docs/reviews/

Rilievi del 22 dicembre 2026, ora di Roma. Il nome continua la sequenza richiesta dopo la [notte 59](upstream-import-2027-02-01.md). **Eseguiti** fetch di origin/main e quattro controlli di ascendenza su `f4cd1b409b`. Presenti #663 (`5ca6652808`), #664 (`d51fb7c57d`), #665 (`bef1d73460`) e #666 (`f4cd1b409b`). Tre rami indipendenti. Nessuna unione, importazione o avvio di candidati. L’anteprima di `/scenario save` attende la decisione del proprietario.

**Esito principale.** Gli inventari nativi rendono osservabili 509 giri su 540, contro 192 nella notte 59. In 481 giri l’evento di uscita di Chromium arriva oltre il limite di 30 s. La prova separata su Windows riproduce due volte il messaggio errato di main. La #667 corregge solo la diagnosi.

## A · Che cosa vede la persona

Ogni riga segue il prefisso `passo N: `. Il nuovo motivo **T** è «verifica non completata entro il tempo previsto, chiedi all’umano». Il replay fallisce e si ferma anche quando la lettura tardiva conferma l’atteso. Rimangono la chiusura del contesto isolato e l’eventuale avviso di azione parziale.

| Ultima lettura completa | Prima | Dopo |
|---|---|---|
| value, present oltre il limite, anche dopo different | valore del campo diverso da quello atteso | T |
| text, present oltre il limite | testo atteso non trovato | T |
| check, stato atteso oltre il limite | verifica fallita (atteso …) | T |
| Conferma in tempo o al limite esatto | verifica superata | invariato |
| value, different anche in ritardo | valore del campo diverso da quello atteso | invariato |
| text, absent anche in ritardo | testo atteso non trovato | invariato |
| check, stato contrario | verifica fallita (atteso …) | invariato |
| Nessuna lettura utile o lettura indisponibile | non verificabile, chiedi all’umano | invariato |
| Campo mancante, ambiguo o escluso | campo non trovato / ambiguo / campo non verificabile | invariati |
| Testo ambiguo | testo ambiguo o presente in un frame | invariato |
| Bersaglio check assente o ambiguo | bersaglio mancante o ambiguo | invariato |
| Collegamento mancante | non verificabile, collegamento interno al browser non disponibile, chiedi all’umano | invariato |

**Simulate** le letture con `performance.now()` avanzato nel lookup. Sul prodotto di main quattro rossi e 15 verdi nel nuovo file. Sulla patch 261/261 verdi in sei file, inclusi annullamento, revoca e messaggi privi di contenuti della pagina e dell’atteso. Se il timer interrompe la lettura successiva resta lo stato completo precedente, con le eccezioni esistenti per frame e collegamento. Invariati budget, intervalli e ordine delle verifiche. **Eseguita** la ricerca dei messaggi nel repository. Aggiornate la [guida utente](../user/local-opt-in-tools.md) e la [guida del browser](../../src/tools/browser/README.md) nella #667. Nessun confronto da modificare nei client, nella classificazione o nelle tracce.

## B · Serie Windows

**Eseguite** su Windows x64 del proprietario con Node 26.15.1, Chromium locale e codice di produzione di main. **Simulati** contenuto delle pagine, azioni richieste e assensi. Variabili `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e `ATOMIC_AGENT_SCENARIO_TIMING=1`. Per ogni gruppo avviare prima il controllo indipendente per ciascun processo e attendere tutte le uscite. Poi avviare una, tre o cinque copie del secondo comando. Ripetere sostituendo `true` con `text-visible` e `value-ok`. Nessun’altra prova o build in contemporanea con i giri.

```text
node node_modules/vitest/vitest.mjs run src/runtime/scenario-inventory.test.ts -t "cross-checks"
node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check true round "
```

**Simulati** i controlli su conversione, errori, identità e residui. Prima suite rossa per helper assente su main, poi quattro verdi. Un errore di sintassi durante la preparazione ha impedito un avvio preliminare. Corretto prima dei giri. Due prove esplorative value sono scadute e non rientrano nella matrice. **Eseguita** la mutazione con un processo figlio reale mantenuto vivo tramite stdin. Il controllo ha riconosciuto il residuo prima di chiudere il flusso e ha dato zero solo dopo l’uscita, 20/20. Riprodurre col primo comando filtrando `deliberately surviving`. Senza consenso le prove reali restano disattivate.

### Indipendenza dell’inventario

**Eseguiti** 27 confronti prima delle 27 serie. L’inventario nativo precede e segue quello CIM. Nel confronto del primo campione con CIM, 19.445 osservazioni comuni concordano su PID, padre e nascita al millisecondo, 368 identità sono uscite e 210 sono nate. Sono conteggi cumulativi. Il campione successivo verifica che CIM non abbia omesso processi stabili. Un primo controllo esplorativo, esterno ai 27, si è fermato su una discordanza senza dettagli. Ripetendolo, 711 comuni, 9 uscite e 3 nascite. Causa iniziale indeterminata. Il confronto definitivo verifica anche il riuso del PID rispetto all’ora di inizio e alla seconda osservazione.

Tutte le righe della matrice indicano `native`. Il banco conserva la nascita nativa per l’identità e converte il FILETIME con divisione intera BigInt per 10.000 e sottrazione di 11.644.473.600.000 ms per l’osservatore. Le osservazioni non convertibili restano mancanti. Una tabella vuota o in errore fa fallire la prova. Solo l’assenza di `node:ffi` seleziona `cim` su Windows. **Non eseguite** serie con quel ripiego, Linux o macOS.

### Risultati

**539 scadenze su 540 e un’asserzione sui residui fallita.** I 27 processi Vitest sono usciti con codice 1. La colonna dei residui somma le identità ancora presenti nel secondo inventario, avviato dopo i 100 ms previsti. Ogni giro con entrambi gli inventari ne ha trovate 11 o 12. Il tempo di gruppo include l’avvio di Vitest ed esclude il confronto preliminare. La mediana usa la somma dei due inventari per giro.

| Serie | Passo | Scadenze | Coppie complete | Mediana | Gruppo | Residui |
|---:|---|---:|---:|---:|---:|---:|
| 1 | check | 19/20 | 20 | 2,73 s | 611,3 s | 236 |
| 1 | text | 20/20 | 20 | 2,80 s | 611,1 s | 237 |
| 1 | value | 20/20 | 20 | 2,87 s | 611,1 s | 239 |
| 3 | check | 60/60 | 60 | 3,45 s | 612,4 s | 711 |
| 3 | text | 60/60 | 60 | 3,49 s | 613,8 s | 718 |
| 3 | value | 60/60 | 60 | 3,57 s | 612,3 s | 718 |
| 5 | check | 100/100 | 96 | 4,62 s | 613,7 s | 1.151 |
| 5 | text | 100/100 | 88 | 4,52 s | 615,7 s | 1.050 |
| 5 | value | 100/100 | 85 | 4,58 s | 616,0 s | 1.020 |

Confronto con le notti [46](upstream-import-2027-01-19.md) e [59](upstream-import-2027-02-01.md). La prima usava Node 26.13.1. Nella 59 il primo gruppo si sovrapponeva ad altri lavori. Cambiano anche le condizioni dell’host e i campioni disponibili.

| Serie | Scadenze 46 → 59 → 60 | Mediana inventari 46 → 59 → 60 | Coppie complete 46 → 59 → 60 |
|---:|---|---|---|
| 1 | 0 → 60 → 59 su 60 | 14,66 → 54,75 → 2,81 s | 60 → 32 → 60 |
| 3 | 1 → 180 → 180 su 180 | 17,90 → 67,99 → 3,51 s | 180 → 67 → 180 |
| 5 | 65 → 300 → 300 su 300 | 21,86 → 83,74 → 4,57 s | 291 → 93 → 269 |

### Uscita e lacune

**Eseguita** la misura delle fasi. Mediane in ms dal primo segno del banco. Avvio dell’osservatore misura il ritorno di spawn, mentre pronto misura il tempo dall’inventario iniziale alla conferma. Passi va dalla sessione pronta all’inizio della chiusura del contesto. Shutdown parte dal ritorno di browser.close. Le ultime due colonne sono tempi dall’inizio del giro. Le mediane delle fasi non si sommano.

| Serie | Avvio PowerShell | Pronto | Avvio Chromium | Passi | Chiusura contesto | Shutdown | Fine secondo inventario | Uscita radice |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 6 | 59 | 761 | 1.283 | 8 | 3.083 | 9.028 | 31.859 |
| 3 | 9 | 100 | 1.147 | 1.320 | 10 | 3.062 | 10.374 | 38.927 |
| 5 | 10 | 108 | 1.590 | 1.679 | 14 | 3.050 | 12.699 | 49.553 |

**L’uscita del browser domina il tempo del giro.** Dalla chiusura della connessione all’evento di uscita della radice passano 27,51 / 33,51 / 42,28 s. L’evento è arrivato per 57, 171 e 254 giri. In 481 dei 482 casi è arrivato oltre i 30 s. La pulizia del profilo si sovrappone all’attesa. La metrica finale arriva in mediana 257 / 333 / 291 ms dopo l’uscita. Il banco conserva l’esito del secondo inventario prima della pulizia. Un giro scaduto può ancora produrre misure durante quello successivo.

**I processi erano vivi nei nuovi campioni.** In tutti i 509 giri completi l’inventario finale termina prima del tetto dell’osservatore. A 10 s da browser.close, PowerShell verifica HasExited e nascita. Subito dopo, l’apertura di handle nativi e GetProcessTimes confermano per ogni giro lo stesso numero di identità vive, 6.080 in totale, senza usare il nome del processo. Un handle non leggibile non sarebbe una prova di uscita. Il numero di superstiti coincide anche con il totale del secondo inventario. Nella 59 il costoso censimento successivo riportava zero. I dati nuovi dimostrano l’uscita lenta e non consentono di ricostruire retroattivamente i 192 campioni. **Eseguito** alle 19:01 il controllo CIM sui profili temporanei `scenario check`, zero Chrome corrispondenti.

**Lacuna di prodotto.** Su Windows [stopChrome](../../src/tools/browser/spawn-chrome.ts) avvia taskkill e attende l’uscita oppure 3 s. Lo shutdown può quindi tornare mentre la radice e i figli sono vivi. Per riprodurre sulla #668 con le due variabili usare il secondo comando con filtro `live check true round 1$`. Nel primo giro della serie singola il secondo inventario termina a 9,24 s con 12 residui. La radice esce a 32,09 s. **Eseguita** la stessa selezione sul prodotto e banco di main, scadenza a 30 s senza timing finale. **Non misurata** separatamente la durata di taskkill. Nessuna modifica al prodotto, ai limiti o alle asserzioni. La condizione per aggiornare la guida del runner #665 non si è verificata.

### Letture value

**Eseguite** 180 osservazioni del risultato di replay prima delle asserzioni. Con una e tre serie, 20/20 e 60/60 con `present` e successo. Con cinque, 85 successi, 8 `present` con replay fallito e 7 senza stato restituito al momento dell’esito. Nessun `different` osservato. Le 8 conferme sono compatibili con il difetto di A. La prima raccolta non registra il motivo preciso del rifiuto. A cinque serie 4 check, 12 text e questi 15 value si sono fermati prima dell’inventario iniziale. I 31 casi non entrano nelle mediane degli inventari né nella verifica dei residui. Il timeout di Vitest impedisce di attribuire una causa certa ai 16 check e text.

**Eseguita una riproduzione separata** per disambiguare `present` con esito negativo. Il banco aggiunge al solo stato il numero di lookup iniziati e una categoria fissa del messaggio. Nessun testo di pagina nei log. Stesso comando value, cinque processi da 20 giri, altri cinque confronti CIM con 3.647 identità comuni, 24 uscite e 63 nascite. In 614,6 s 100 scadenze Vitest. Prima della pulizia, 85 successi e 15 fallimenti di replay.

- **Due conferme tardive reali** al giro 9 di due processi. Un solo lookup, `present`, poi il messaggio «valore del campo diverso da quello atteso». Sul [codice di main](https://github.com/Edo771977/Atomic-Agent/blob/f4cd1b409b2e04f8883535fff50d86f8938be5db/src/tools/browser/scenario-check.ts) una lettura interrotta al primo tentativo non può produrre quel messaggio. Il budget parte prima della prima snapshot. Il tempo dalla snapshot alla chiusura del contesto da solo non misura il budget.
- **Tredici esiti non verificabili**. In 11 casi il lookup non era iniziato e in 2 era iniziato senza stato registrato. Nessuna lettura diversa dimostrata.

Questa riproduzione resta separata dai 540 giri. **Eseguito** alle 19:14 un altro controllo dei profili temporanei, zero corrispondenze. **Non eseguita** la matrice con la modifica di prodotto di A.

## C · Upstream e dipendenza

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Nessun nuovo commit dopo `50b410e4e6`.

**Eseguita** la consultazione del registro npm. Sì, da [linkedom 0.18.13](https://registry.npmjs.org/linkedom/0.18.13) con [css-select 7.0.0](https://registry.npmjs.org/css-select/7.0.0) si può risolvere [css-what 8.1.0](https://registry.npmjs.org/css-what/8.1.0). Nessun aggiornamento.

## D · Consegna e CI

**Eseguito** un nuovo fetch di main prima degli ultimi push. Base invariata. Nessun ramo di prova. **Eseguiti** lint, imports:check, typecheck:tests senza errori nuovi sulle 659 diagnostiche note e docs:check per ciascuna proposta. **Eseguito** `git merge-tree --write-tree` con main e fra ogni coppia. Nessun conflitto.

| Ordine dopo revisione | Livello e PR | Ramo | CI GitHub alle 20:02 |
|---:|---|---|---|
| 1 | [sicurezza] [#667](https://github.com/Edo771977/Atomic-Agent/pull/667) | night60-a | 25 successi su `f641cd4a5b` e [Windows core reliability rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/51106758773/job/157816106761) |
| 2 | [doc/test] [#668](https://github.com/Edo771977/Atomic-Agent/pull/668) | night60-b | 22 successi su `4d6e9138a8`, incluso [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/51133453986) |
| 3 | [doc/test] [#669](https://github.com/Edo771977/Atomic-Agent/pull/669) | night60-d | 21 successi sul [primo push](https://github.com/Edo771977/Atomic-Agent/actions/runs/51133740758) a `60044fb017`. La CI della registrazione è sulla PR |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) preesistente | invariato | 14 successi e [Windows core reliability rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |

**Eseguita** la lettura del log della #667. In `engine-owned-child.test.ts` il caso sullo stop tramite handle fallisce nella pulizia con EPERM alla riga 29. Il [Test di main](https://github.com/Edo771977/Atomic-Agent/actions/runs/51076606839) è verde. **Eseguito** sul PC dal checkout con codice di main `node node_modules/vitest/vitest.mjs run src/local-llm/server/engine-owned-child.test.ts -t "stops through its live ChildProcess"` con consenso E2E. Fallimento diverso, porta ancora aperta alla riga 61. Nessuna modifica o esclusione.
