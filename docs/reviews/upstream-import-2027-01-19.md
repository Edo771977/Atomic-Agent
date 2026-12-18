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

**Eseguite** su Linux 140/140 verdi, 20 per caso. Nella prima versione della fixture il singolo type della textarea generava tre eventi input. Su Linux 20 fallimenti e 120 successi. Il caso definitivo usa un click che imposta CRLF e verifica LF. Identiche asserzioni. Su Windows serie sequenziali in corso.

**Eseguite e simulate** su Debian 415 verdi e un caso riservato a Windows. Inclusi canarino, store, percorsi, export, contratto, replay simulato, text e value con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` e `ATAG_VERIFY_REQUIRE_BROWSER=1`. Suite integrale locale **non eseguita**.

## B. Tempi su Windows

Il banco in `src/runtime/scenario-consumer-e2e.test.ts` aggiunge `CHECK_TIMING` solo su Windows con entrambe le variabili `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e `ATOMIC_AGENT_SCENARIO_TIMING=1`. Nessuna produzione della #639 sul ramo del banco. I due inventari sincroni Win32_Process, l’attesa di 100 ms, il limite Vitest di 30 s e le asserzioni restano identici.

Un processo PowerShell indipendente controlla per PID e nascita in millisecondi le identità dell’albero censito dall’host. Scarta le nascite precedenti alla radice e verifica la presenza della radice prima della chiusura. Dal ritorno di `browser.close()` ricontrolla i processi ogni 10 ms fino a 10 s. Il risultato è il primo campione senza la radice e senza alcuna identità rimasta. Non copre processi nati dopo il censimento. Un campione mancante non equivale a zero. **Eseguito** controllo isolato su 20 figli Node del banco, presentando due volte lo stesso PID con nascite distanti 1 ms. Riconosciuta solo l’identità corretta 20/20.

Matrice di replay **non ancora eseguita**. Per ciascuno dei filtri `live check true round `, `live check text-visible round ` e `live check value-ok round ` avviare 1, 3 e 5 processi Vitest sul file E2E, 20 giri ciascuno. Tabelle e proposta da completare.

## C. Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Un solo nuovo commit da `898d119caf`, [`50b410e4e6`](https://github.com/AtomicBot-ai/atomic-agent/commit/50b410e4e654cb86ba0a5973cd259f63fc7dd4db) (#2325), configurazione locale di Magnitude nel solo README. Applicazione teorica pulita. Nessun import.

## D. Consegna e ordine dopo revisione

**Eseguito** `git merge-tree --write-tree` con main e fra i due rami indipendenti, senza conflitti. Nessun ramo di prova. Nessun merge.

1. [#639](https://github.com/Edo771977/Atomic-Agent/pull/639) · sicurezza. **Eseguiti** lint, imports:check, typecheck:tests e docs:check. Nessun errore nuovo sulle 659 diagnostiche note. Alle 16:32 [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50327229869), Self-host e Bubblewrap in corso, LSP verde.
2. Questo rapporto e la diagnosi · doc/test, ramo `night46-replay-timing`.

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) · livello non assegnato, `56ab053911`. **Eseguita** la lettura GitHub. [Test rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825), TUI, Self-host e Bubblewrap verdi. Ramo intatto.
