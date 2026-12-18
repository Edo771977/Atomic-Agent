# Notte 45 · Verifica del valore nei moduli browser

Status: review
Owner: docs/reviews/

Rilevazioni del 18 dicembre 2026, ora di Roma. Il nome del rapporto continua la [sequenza richiesta](upstream-import-2027-01-17.md). **Eseguiti** fetch e controllo GitHub. `origin/main` a `ca8ff39068` include la #637. La #636 era aperta su `night44/value` a `5d54f1d281`. Aggiunti i test in `aa9a36606c` e la correzione in `16329c476f`, senza riscrivere la storia.

## Tre correzioni alla [#636](https://github.com/Edo771977/Atomic-Agent/pull/636)

- Per uno spinbutton il confronto usa la stringa DOM dopo NFC. `3.0` e `3` restano diversi. Solo il controllo incrociato con AX usa la sintassi numerica HTML e `Math.fround`. Per una stringa vuota AX deve essere vuoto o assente.
- Per una select singola conta l’etichetta visibile. Prevale `label` non vuoto, altrimenti si eliminano gli spazi ASCII alle estremità e si riducono le sequenze interne a uno spazio. Vale anche in un optgroup. Il codice inviato dal modulo resta fuori dal confronto.
- Il passo attende la comparsa del campo e la coerenza delle letture. Alla scadenza restituisce `passo N: campo non trovato` per l’assenza, con avviso dopo un’azione. Una discordanza persistente richiede la persona. Nel test preesistente `missing`, il DOM mostra ancora la casella di testo con il nome richiesto mentre AX la omette. È una discordanza. Esclusioni e ambiguità fermano subito il replay. Restano invariati i controlli sui frame e sul collegamento.

## Prove

**Simulate** prima del codice con Vitest su `src/tools/browser/scenario-value-poll.test.ts` e `src/runtime/scenario-replay-consumer.test.ts`. Su `5d54f1d281` 26 rosse e 75 verdi. Su main il primo file fallisce in raccolta perché manca `scenario-value.ts`. Dopo la correzione 182/182 verdi includendo `scenario-value.test.ts` e `scenario-text.test.ts`. Coperti anche decimali, esponenti, interi oltre 2²⁴, spazi non ASCII, letture successive, scadenze e messaggi dopo il click.

**Simulate** sette mutazioni isolate. Controllo 28/28 verde. Test rossi per mutazione, nell’ordine, 4 senza float32, 2 interpretando l’atteso come numero, 3 senza normalizzare gli spazi, 4 accettando AX discordante, 2 interrompendo subito per assenza, 1 ignorando `label`, 1 togliendo il confronto numerico AX.

**Eseguite** sonde CDP solo su input sintetici. Per `19.99` il valore AX era `19.989999771118164` sia su Chromium 156.0.8078.149 in Debian 12 (Docker, `tini -s`) sia su Chrome 158.0.8127.108 in Windows. Riscontro float32 esatto anche per `0.1`, `3.0`, `03`, `2.5e1` e `16777217`. Nessuna tolleranza aggiuntiva.

**Eseguite** con Node 26.13.1, `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e assensi **simulati**. Riprodurre con `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check value-(number|template|delayed)"`. Ogni giro verifica una sola azione invocata e osservata, zero richieste aggiuntive, chiusura del contesto, zero residui all’inventario per PID e nascita e assenza della sentinella da risultati, eventi, anteprime, payload, trace, log, cronologia e file di stato.

| Caso | Linux | Windows |
|---|---:|---:|
| `type` di `19.99` con `step=0.01`, poi `value` | 20/20 | 20/20 |
| Click che seleziona Italia da un’opzione su più righe | 20/20 | 20/20 |
| Click e inserimento del modulo precompilato dopo 800 ms | 20/20 | 20/20 |

**Eseguiti** 60/60 giri verdi su Linux. In Windows la tabella include le ripetizioni. Con tre serie contemporanee 58/60 verdi. Il giro 8 del numero e quello della select hanno prodotto le metriche ma sono scaduti a 30 secondi. Ripetuti in serie, il numero è passato e la select è scaduta ancora. Rieseguito da solo con `-t "live check value-template round 8$"`, il giro della select è passato in 18,8 secondi. I tre timeout restano fallimenti. Nessun limite o controllo modificato. La serie Windows non dimostra stabilità sotto carico.

**Eseguiti** anche i giri preesistenti di `live check` su Linux, tutti verdi. Sono 100 per i cinque casi `value`, 140 per `check` e 300 per `text`. Verificati i numeri da 1 a 20 per ciascun caso.

**Eseguite e simulate** in Windows con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1 ATAG_VERIFY_REQUIRE_BROWSER=1` e `vitest run scenario --maxWorkers=2`, 780 verdi. Le 621 prove E2E richiedono l’opzione separata. In Linux, 272 verdi nei file di store, percorsi, canarino, replay simulato, `text` e `value`, un caso solo Windows. Coperti sottocartelle, spazi, link, nomi 8.3 e unità diversa da C. Suite integrale locale **non eseguita**.

## Upstream e consegna

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Upstream fermo a `898d119caf`, zero nuovi commit. Su 1.034 commit, 119 identici, 21 presenti, 66 puliti e 828 in conflitto. Nessun import, nessuna variazione al ledger. Nessun ramo di prova. Nessun merge.

**Eseguiti** `lint`, `imports:check`, `typecheck:tests` e `docs:check` sui due rami. Nessun errore nuovo sulle 659 diagnostiche note. `git merge-tree --write-tree` senza conflitti con main e fra le due proposte.

### PR aperte e ordine proposto dopo revisione

1. [#636](https://github.com/Edo771977/Atomic-Agent/pull/636) · sicurezza. [Test precedente](https://github.com/Edo771977/Atomic-Agent/actions/runs/50170781081) verde su `5d54f1d281`, inclusa la verifica dei 17 casi reali. Su `16329c476f` sono verdi [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50242083508), [Self-host](https://github.com/Edo771977/Atomic-Agent/actions/runs/50242083474) e [Bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/50242083623). Prompt regression saltato dal workflow. Alle 07:51 [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50242083838) ancora in corso per Windows core reliability, installazione predefinita e campioni W10.2. Conteggio del [canarino](https://github.com/Edo771977/Atomic-Agent/actions/runs/50242083838/job/154956833417) in attesa. Verdi macOS, offline, diagnosi Windows e installazione senza canvas.
2. Questo rapporto, `night45/report`, indipendente da #636 e basato su `ca8ff39068`.

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) a `56ab053911`, [Test rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825). Ramo intatto.
