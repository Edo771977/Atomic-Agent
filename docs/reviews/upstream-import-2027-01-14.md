# Notte 41 — Conferme visibili nelle sezioni oblique e negli avvisi

Status: review
Owner: docs/reviews/

Rilevazioni del 17 dicembre 2026, ora di Roma. Il nome segue la sequenza richiesta. **Eseguiti** fetch di `main` e `night39/visible` e verifica su GitHub della [#630](https://github.com/Edo771977/Atomic-Agent/pull/630) aperta a `522638c921`. Quattro commit in avanti fino a [b67331a98](https://github.com/Edo771977/Atomic-Agent/commit/b67331a9889dcfc33c1f51ce61a26236cc665e45), titolo invariato.

## Tre correzioni

1. **Forme CSS.** Il parser separa gli argomenti a parentesi bilanciate e calcola somme e differenze in px e percentuali, anche dentro min, max e clamp. Se il calcolo resta incerto, la coordinata copre l’asse di riferimento, il raggio può coprire il box e il lato di inset arretra a zero. La stima serve solo a scartare. Sotto 2 × 2 px il testo resta escluso, altrimenti una forma incerta richiede la persona. Per contare servono sempre StaticText e un intervallo comune dentro le forme risolte. Restano da verificare a mano URL, path e parentesi sbilanciate.
2. **Inline.** Overflow non ritaglia inline e contents. Un client 0 × 0 con box non vuoto e display illeggibile richiede la persona. Il blocco chiuso continua a escludere il testo.
3. **Posizionamento.** Dopo fixed o absolute il ritaglio di overflow riprende dal blocco contenitore, incluso l’antenato trasformato o, per absolute, posizionato. Restano attivi clip e clip-path. Se mancano gli stili necessari, il replay chiede aiuto.

## Prove

**Simulate** con AX e DOMSnapshot. Prima del codice, 15 fallimenti su 162 sulla head iniziale e 98 su main. Aggiunti poi sei casi, inclusi i limiti incerti e il display illeggibile sopra un toast. Ripetendo le 168 prove definitive, 19 fallimenti sulla head iniziale, 102 su main e 168/168 verdi sulla correzione, incluse le 128 precedenti.

**Sette mutazioni simulate** su copia isolata, una alla volta. Nessun ramo di prova.

| Modifica | Prove fallite |
|---|---:|
| Ridurre calc a zero | 5 |
| Ritagliare inline | 1 |
| Ignorare transform sopra fixed | 1 |
| Saltare il contenitore posizionato di absolute | 2 |
| Ammettere il display illeggibile | 3 |
| Accettare il solo riquadro | 14 |
| Accettare una stima irrisolta | 3 |

**Eseguiti** replay su loopback con Chromium su Linux e Chrome su Windows, assensi **simulati**. Con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` usare `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check text-(calc|inline|fixed) round"`.

| Conferma dopo il click | Linux | Windows |
|---|---:|---:|
| Sezione con polygon e `calc(100% - 40px)` | 20/20 | 20/20 |
| Span inline con overflow hidden | 20/20 | 20/20 |
| Toast fixed sopra main con overflow auto | 20/20 | 20/20 |

La tabella riporta la serie definitiva su `b67331a98`. Anche la serie intermedia ha superato 60/60 replay per sistema. Verificati i 240 esiti Vitest e le metriche di ogni giro. Un click invocato e osservato, zero richieste aggiuntive, sessione chiusa e non salvata, zero processi residui per PID e nascita. Nessun sentinel negli esiti, eventi, proiezioni di approvazione del sidecar, trace, log e file di stato controllati. Contenitore Linux nuovamente arrestato.

**Eseguite e simulate** su Windows 656/656 prove dell’area scenari con filesystem e canarino abilitati. Per i due file sullo store e sui percorsi, 87/87 su Windows e 86/86 applicabili su Linux. Coperti sottocartelle, spazi, symlink, junction, 8.3 e unità diversa da C. **Non eseguite** la prova specifica Windows su Linux e la suite locale integrale del repository.

## Upstream e consegna

**Eseguiti** `git fetch upstream main` e `npm run upstream:status -- --upstream-ref upstream/main`. Su `898d119ca`, 1.034 patch, di cui 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare, nessun import o cambiamento al [ledger](upstream-import-2026-12-16-night39-ledger.json).

**Eseguiti** sui due rami lint, imports:check, typecheck:tests e docs:check. Nessuna nuova diagnostica sulle 659 censite. Su Windows un checkout con `core.autocrlf=true` seguito da `npm run docs:check` ha riprodotto su main gli stessi errori di checksum del rapporto. Ripristinati localmente i byte LF dei dodici originali da Git, il controllo passa anche su main. Nessun file d’archivio nella PR.

**Eseguita** la lettura della [CI della #630](https://github.com/Edo771977/Atomic-Agent/actions/runs/50039335830) su `b67331a98` alle 12:19. Dieci job riusciti, 11 in corso e promptfoo saltato dal workflow. [Bubblewrap ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50039335783/job/154257115365) verde, senza “Premature close” nel log. Ancora in corso Windows core reliability, installazione predefinita e le nove misure W10.2, con mediana di tre per percorso.

Ordine di unione richiesto per le PR aperte

1. [#630](https://github.com/Edo771977/Atomic-Agent/pull/630) — sicurezza.
2. Questo rapporto — doc/test, direttamente da `main` a `f7003a3ce`.

La [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) resta fuori sequenza. Nessuna PR unita.
