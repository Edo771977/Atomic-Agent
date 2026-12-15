# Notte 30 — lingua esplicita per l’OCR locale

Status: review
Owner: docs/reviews/

Rilevazioni del 15 dicembre 2026, ora di Roma. Il nome del rapporto segue la sequenza di consegna richiesta. **Eseguiti** `git fetch origin main` e tre controlli con `git merge-base --is-ancestor` su origin/main. Esito 0 per #606 `b4085bfb2e`, #605 `0b4f39cdec` e #604 `02f60725f6`. La base dei due rami è `b4085bfb2ed68a0fa6444d0fd3058ddaaffa835c`. Nessun merge, ramo di prova o import. Il [ledger della notte](upstream-import-2026-12-15-night30-ledger.json) conserva i dati della notte 29 con la sola voce #590 aggiornata.

## A. Candidato 1 del [piano](../plans/next-phase-proposal-2026-12-15.md)

La [PR #607](https://github.com/Edo771977/Atomic-Agent/pull/607) mantiene il comando spento per impostazione predefinita. Con `/media-text --lang fra+eng "scheda tecnica.png"` la persona sceglie fino a tre lingue per una sola immagine. Sintassi e rifiuto dell’audio precedono l’ammissione. Il consenso presenta i codici. Solo dopo il sì parte l’inventario, prima dell’apertura del descrittore, nella cartella privata con ambiente minimo e scadenza condivisa di 30 s. L’ammissione controlla i metadati prima del consenso. Se manca un codice, zero byte letti e ritorno alla persona con rimando alla [guida](../user/local-opt-in-tools.md). Senza opzione restano identici l’ordine dei controlli, la scelta ita/eng e i messaggi. Nessun verbo facoltativo `langs`, così si conserva quel nome di file. Nessuna modifica ad audio, catalogo, pin, percorsi, consenso persona o esclusioni #475.

### Prove simulate

- Sul codice di main, con i soli test finali applicati, 57 fallimenti e 228 successi nei quattro file consumer, comando, orchestratore e turno. Prima dell’implementazione anche il gruppo mirato iniziale aveva dato 55 fallimenti e 6 controlli di compatibilità verdi. Il confronto esatto usa la stessa cornice con nonce stabile nel processo.
- La suite predefinita copre sintassi ostile, zero ammissioni per rifiuti sintattici e audio, sottocartelle Unicode, alias 8.3 su D con copia su E, symlink, argomenti distinti senza shell, inventario, diniego e annullamento. Verifica maschera del sentinel, payload sidecar, log e assenza di persistenza e trace prima dell’invio. Il messaggio inviato conserva la cornice e marca soltanto la sessione proprietaria. La descrizione di #607 associa ogni vincolo al test.
- **14 mutazioni tentate, 14 uccise**. Sette su numero, duplicati, osd, equ, lunghezza del codice e del suffisso, audio. Sette su consenso, lingua mancante, valore di -l, maschera, controllo del caricamento, ordine predefinito e codice di uscita. Per il rapporto 0 tentate e 0 uccise.

### Prove eseguite su host

`npx vitest run src/tools/os/media-text src/tui/media-text src/runtime/media-text src/config/media-text` ha dato **350 verdi su Linux e 350 su Windows**, con 183 casi opt-in inattivi in ciascuna corsa predefinita. Il totale include i casi simulati. `npx vitest run src/prompt` su Windows ha dato **467/467**. Un controllo esistente ha rilevato un argomento superfluo senza opzione, eliminato prima della ripetizione. Nel sandbox Windows il caso preesistente scadeva anche durante la prova rossa con codice main. Riproduzione con `npx vitest run src/runtime/media-text-turn.test.ts -t "holds an otherwise automatic shell call"` e timeout originale di 15 s. Sul sistema Windows fuori dal sandbox passa. Nel container minimale la stessa prova richiede Git, inizialmente assente (spawn git ENOENT). Passa dopo installazione. Nessuna modifica al test, alle soglie o alla quarantena.

Con `ATOMIC_AGENT_MEDIA_TEXT_E2E=1`, eseguire `npx vitest run src/tools/os/media-text/media-text-host.test.ts -t "explicit OCR native"`. Il test genera righe sintetiche con accenti francesi e tedeschi, cinese semplificato e testo misto. Ogni scelta ha 20 giri, alternando 10 PNG e 10 JPEG. Il consumer usa Tesseract reale con la conferma automatica della fixture. Con codice main su Linux **80 fallimenti su 80**, lingua restituita ita+eng. Con #607 **80/80 Linux e 80/80 Windows** con le lingue richieste, nessuna copia privata o processo residuo rilevato.

| Host | Lingue | Errori / caratteri | CER | p50 ms | p95 ms | Picco osservato KiB |
|---|---|---:|---:|---:|---:|---:|
| Linux | fra | 0/760 | 0% | 528 | 631 | 34544 |
| Linux | deu | 0/660 | 0% | 544 | 564 | 35244 |
| Linux | chi_sim | 0/160 | 0% | 523 | 566 | 66796 |
| Linux | fra+eng | 0/940 | 0% | 547 | 593 | 49760 |
| Windows | fra | 20/760 | 2,63% | 1890 | 2052 | 35484 |
| Windows | deu | 10/660 | 1,52% | 1798 | 1993 | 28904 |
| Windows | chi_sim | 0/160 | 0% | 1945 | 2200 | 60916 |
| Windows | fra+eng | 0/940 | 0% | 1762 | 1843 | 42716 |

CER calcolato con distanza di Levenshtein sul testo NFC senza cornice, spazi esterni rimossi e righe unite da uno spazio. Tempi dell’intera chiamata al consumer, inclusa la preparazione privata, posizioni 10 e 19 ordinate. Picco del processo OCR, VmHWM campionato a 2 ms su Linux e PeakWorkingSet64 a circa 5 ms su Windows in **8 prove aggiuntive** con gli stessi dati, un PNG e un JPEG per scelta. Il campionamento può perdere l’ultimo incremento. Gli esempi ripetuti non stimano la precisione su documenti diversi. I tempi delle due lingue restano entro 30 s, con testi diversi fra le serie.

Linux Debian in Docker, pacchetti Tesseract ita, eng, fra, deu e chi_sim installati manualmente e font Noto CJK. Windows con una copia isolata dell’eseguibile installato e gli stessi dati nella sua cartella standard, più il font della fixture. Sul PC la cartella ordinaria aveva solo eng e osd, mentre la shell indicava anche ita via TESSDATA_PREFIX. Il consumer non inoltra tale variabile. Nessun cambiamento dell’installazione Windows. **Non eseguite** prove macOS, su documenti personali o della suite integrale locale.

## B. Upstream e diagnostica

**Eseguito** `npm run --silent upstream:status -- --upstream-ref upstream/main` prima e dopo `git fetch upstream main`. Stessa punta `898d119cafc5a4fb3c793fa15f67524debc98ea8`, SHA-256 dei due JSON `22b85df8bd51cf997e1f248f2e25b06ddfd3fe0d03ecc943c6be135ddd3615dc`. Su 1034 patch storiche, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare secondo il [perimetro](../user/fork-scope.md), nessuna sotto-ondata.

**Eseguita** la ricerca dei run Bubblewrap successivi al merge di #604 del 15 dicembre alle 11:56:04. Un solo [run per #607](https://github.com/Edo771977/Atomic-Agent/actions/runs/49569414625). Letti i log dei job [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49569414625/job/152630543188), [normale](https://github.com/Edo771977/Atomic-Agent/actions/runs/49569414625/job/152630542722) e [root](https://github.com/Edo771977/Atomic-Agent/actions/runs/49569414625/job/152630543291). Tutti verdi, sei test di sandbox-git-integration per job, rispettivamente 21137, 23962 e 31143 ms per il file. Zero occorrenze di «Premature close», nessun evento diagnostico di errore da allegare. La causa dell’instabilità storica resta aperta.

## C. Consegna

**Eseguiti** lint, imports:check, typecheck:tests (659 diagnostiche già censite, zero nuove) e docs:check per i due rami. Controllo con `git merge-tree --write-tree` di ciascun ramo contro main e dei due rami fra loro, senza conflitti. Confronto strutturale del ledger con la [notte 29](upstream-import-2026-12-15-night29-ledger.json) e controllo UTF-8.

**Eseguita** la lettura delle PR aperte con base main il 15 dicembre, ora di Roma. Fotografia delle 16:01 dopo il push e l’apertura di entrambe le PR. Per #608 i dati riguardano il primo commit. L’aggiunta di questa fotografia avvia nuovi controlli. Le due PR sono indipendenti.

| Ordine | PR e livello | Head | CI GitHub |
|---|---|---|---|
| 1 | [#607](https://github.com/Edo771977/Atomic-Agent/pull/607) [sicurezza] | `1f75f8e2d` | 11 SUCCESS, 11 IN_PROGRESS, 1 QUEUED |
| 2 | [#608](https://github.com/Edo771977/Atomic-Agent/pull/608) [doc/test] | `e40201bde` | 15 IN_PROGRESS, 1 QUEUED |
| Fuori sequenza | [#600](https://github.com/Edo771977/Atomic-Agent/pull/600) [sicurezza] | `f4c746802` | 14 SUCCESS, 1 FAILURE · [W10.2 complete-step cost (skipped)](https://github.com/Edo771977/Atomic-Agent/actions/runs/49305301161/job/151708030872) |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab05391` | 14 SUCCESS, 1 FAILURE · [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
