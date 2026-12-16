# Notte 38 — Verifica del testo visibile nel replay

Status: review
Owner: docs/reviews/

Rilevazioni del 16 dicembre 2026, ora di Roma. Il nome del rapporto prosegue la sequenza richiesta. **Eseguiti** `git fetch origin main`, controllo di ascendenza di #627 (`261db159b7`) e ricerca di “Merge pull request #626” in `git log origin/main`. Base comune #626, `15c2c9fe2b`. Il [ledger della notte 38](upstream-import-2026-12-16-night38-ledger.json) aggiorna solo la voce #1691 replay browser del [ledger della notte 37](upstream-import-2026-12-16-night37-ledger.json).

## A. [#628](https://github.com/Edo771977/Atomic-Agent/pull/628) · sicurezza

La decisione del proprietario riguarda il candidato 3 del [bilancio](../plans/phase-balance-2026-12-16.md). Il nuovo passo v1 accetta un testo letterale pubblico di 1–200 caratteri Unicode e un timeout facoltativo di 1–30000 ms, con default di 10000 ms. Sono esclusi parametri, espressioni regolari e selezione di un frame. Il comando resta spento per impostazione predefinita. Il replay a schermo rifiuta il passo.

### Come si decide

La lettura autorizzata passa dal registro privato con i soli metadati di pagina e frame. La verifica usa il collegamento Playwright già previsto per check, con identità della pagina, dei frame e dei documenti controllata prima e dopo. Ogni lettura è limitata dalla scadenza e racchiusa tra controlli di trust e annullamento. L’intervallo cresce da 100 a 500 ms. Nessun click, script di pagina o navigazione per verificare il testo.

Nel frame principale conta un solo nodo Chromium AX StaticText non ignorato, con origine contents attiva e antenato paragrafo, titolo, cella, etichetta, status o alert. Il nome di un controllo o di un titolo derivato da aria-label da solo non genera una corrispondenza. Non si usano i valori dei campi. Sono esclusi controlli, regioni modificabili e discendenti di input, textarea, select e option. Una lettura temporanea del layout via CDP verifica che lo stesso identificativo DOM corrisponda a un nodo di testo con area positiva, testo reso coerente, visibilità e opacità non nulla. Il layout può scartare un candidato, mai aggiungerne uno. **Eseguita** in Chromium la verifica preliminare che opacity zero può ancora produrre StaticText. **Non eseguita** un’analisi dei pixel o delle sovrapposizioni. La visibilità è quella dell’albero di accessibilità e del layout.

Su entrambi i lati si applicano NFC, eliminazione degli spazi esterni e riduzione delle sequenze interne di spazi a uno. Le maiuscole contano. Due nodi separati non si concatenano, anche se adiacenti. Una seconda occorrenza o una corrispondenza in un iframe ferma il replay. Se non è possibile verificare un frame o l’identità, si chiede alla persona. La perdita del collegamento interno ha un messaggio distinto. Dopo un’azione si avverte del possibile completamento parziale.

Il testo atteso resta nella definizione e nelle anteprime mascherate. Se corrisponde a dati riservati il consumer rifiuta l’operazione prima del browser. Il replay con text omette la vista finale della pagina. Gli esiti numerati non entrano in archivio, trace o cronologia.

### Prove simulate

- Prima del codice, su main con i soli test, 46 rossi e 219 verdi. Il contratto rifiutava il nuovo passo, mancava la funzione di verifica e l’anteprima non rifiutava il segreto. Ripetizione con le prove aggiuntive, 57 rossi e 219 verdi. Sulla #628, 276/276 verdi. Riprodurre con Vitest sui file scenario-contract.test.ts e scenario-text.test.ts di src/tools/browser e scenario-consumer.test.ts, scenario-replay-consumer.test.ts e scenario-export.test.ts di src/runtime.
- Simulati presenza, assenza, ritardo e scadenza, duplicati, maiuscole, sottostringhe, NFC, spazi, nodi separati, contenitori ammessi, campi ed elementi nascosti, iframe locali e isolati, lettura negata, cambio documento, collegamento mancante, annullamento, revoca, esiti fissi, segreti ed export → save.
- Confronto delle quattro fixture con le due implementazioni di main e della PR. Byte canonici identici e SHA-256 invariati per flusso originale (682 byte, `c8c66964e799`), vuoto (95, `b7b63d9b46f9`), con check (360, `a76649bf9100`) e parametri tipizzati (461, `5d22604172af`). L’aggiunta di text cambia il digest e il parser precedente rifiuta tutte le quattro varianti.
- Otto mutazioni indipendenti rilevate in una copia locale. Ammissione di sottostringhe, rimozione di NFC, ammissione di campi, mancato controllo dell’opacità, iframe ignorato, parametro consentito, segreti ammessi e ripristino della vista finale.

### Prove eseguite su host

Node 26.13.1 e Playwright 1.59.1. Linux Debian 12 in Docker con Chromium 156 e Windows con Chrome 158. Assensi della persona **simulati**. Con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` eseguire `node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check text-"`. Su Linux il processo di prova gira sotto `tini -s` con Chromium di sistema. Il server ascolta su loopback.

| Caso | Linux | Windows | Risultato |
|---|---|---|---|
| Click che mostra Ordine salvato | 20/20 | 20/20 | Verifica superata |
| Testo solo nel campo input | 20/20 | 20/20 | Testo atteso non trovato |
| Duplicato tra localhost e 127.0.0.1 | 20/20 | 20/20 | Testo ambiguo o presente in un frame |

In ciascun giro un solo click chiamato e osservato nella pagina, zero richieste aggiuntive durante la verifica, sessione chiusa e nessun PID dell’albero rilevato ancora presente con la stessa data di nascita. Il caso cross-site ha confermato il target iframe separato. Nessun sentinel della pagina negli esiti, negli eventi raccolti, nelle proiezioni di approvazione, in trace, nei log o nei file dello stato. Nessuna sessione salvata. Gli assensi sono simulati.

**Eseguiti** 20 giri del canarino per sistema con `ATAG_VERIFY_REQUIRE_BROWSER=1`. Ogni giro ha superato sia check sia text, con e senza iframe cross-site. Il caso text include valori di campo, aria-label, contenuto nascosto ed editabile che non devono duplicare la conferma. Il workflow richiede 15 test browser reali. **Eseguito** anche il conteggio sui tre file Vitest su Windows, 15/15 verdi.

**Eseguite** con `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` le prove dell’area scenari Windows, 527 verdi tra prove simulate e su host. I 221 casi E2E e i due del canarino richiedono variabili separate. Su Linux 86 verdi nei due file scenario-consumer-files e scenario-store, un caso specifico Windows non eseguito. Inclusi 20 cicli di cambio del trust per text per sistema, percorsi annidati con spazi, symlink Linux, junction, nomi brevi 8.3 e unità diversa da C su Windows. **Non eseguite** localmente la suite integrale, l’interazione manuale TUI e le prove native macOS.

**Eseguite** anche prove preliminari escluse dalle serie. Nel primo contenitore con sleep come PID 1 sono rimasti processi Chromium terminati in stato Z (18 chromium e 6 chrome_crashpad). Ripetizione sotto tini senza modificare asserzioni o attese. Contenitore riportato allo stato iniziale arrestato, PID 0. Su Windows, nella prova iniziale e in 12 dei 20 giri sul solo input avviati prima della correzione, una lettura a fine timeout ha prodotto “non verificabile” dopo una precedente assenza certa. Riprodotto con orologio **simulato** e corretto mantenendo “non verificabile” quando resta un frame da controllare. Nessuna modifica alle prove instabili indicate dal proprietario.

## B. Upstream

**Eseguiti** `npm run upstream:status -- --upstream-ref upstream/main` sul ref locale, `git fetch upstream main` e `npm run upstream:status` con il fetch dello script. I due JSON coincidono. Upstream invariato a `898d119cafc5a4fb3c793fa15f67524debc98ea8`. Su 1034 patch, 119 identiche, 21 presenti, 66 pulite e 828 in conflitto. Nessun nuovo commit da classificare con il [filtro del fork](../user/fork-scope.md). Nessuna sotto-ondata proposta e nessun import.

## C. Consegna e CI

**Eseguiti** sui due rami lint, imports:check, typecheck:tests e docs:check. Il primo controllo dei tipi A ha segnalato l’ordine errato degli argomenti nel canarino. Corretto, nessun errore nuovo sulle 659 diagnostiche censite. **Eseguiti** controllo UTF-8, confronto del ledger e `git merge-tree --write-tree` con main e fra i rami, senza conflitti. Nessun ramo di prova. Nessuna PR unita.

**Eseguita** la lettura dei log della #628. Il job image-smoke si è fermato prima della build per la richiesta del token Docker Hub dell’immagine Node. [Primo tentativo](https://github.com/Edo771977/Atomic-Agent/actions/runs/49900748423/job/153786720307) HTTP 401 e [secondo tentativo](https://github.com/Edo771977/Atomic-Agent/actions/runs/49900748423/job/153788116428) HTTP 429. Il workflow self-host non parte sul push a main. **Non eseguita** la riproduzione dello stesso errore di autenticazione su main. Dockerfile, script, lockfile e workflow self-host invariati. Nessun “Premature close” nei log dei tre job Bubblewrap, incluso [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49900748563/job/153786722600), e del job senza canvas. W10.2 usa la mediana di tre misure.

**Eseguito** il [canarino nella CI della #628](https://github.com/Edo771977/Atomic-Agent/actions/runs/49900748387/job/153786721372). Job verde e 15/15 test con browser reale superati, nessuno saltato. Il log conferma sia la casella sia il testo statico con e senza iframe cross-site. Nessun “Premature close” nei log dei 19 job verdi della notte osservati nella tabella. **Non eseguita** la verifica dei log ancora indisponibili.

**Eseguita** la lettura delle PR aperte alle 22:12:43 di Roma. Il commit del rapporto che registra questa fotografia riavvia la propria CI.

| Ordine | PR e livello | Head osservato | CI GitHub |
|---|---|---|---|
| 1 | [#628](https://github.com/Edo771977/Atomic-Agent/pull/628) [sicurezza] | `749013978d` | 14 SUCCESS, 6 IN_PROGRESS, 1 FAILURE image-smoke |
| 2 | [#629](https://github.com/Edo771977/Atomic-Agent/pull/629) [doc/test] | `6eabd64c8e` | 5 SUCCESS, 11 IN_PROGRESS |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab053911` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
