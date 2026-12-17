# Notte 43 — PDF.js 4.10.38 non espone la prova di pagina singola

Status: review
Owner: docs/reviews/

Rilevazioni del 17 dicembre 2026, ora di Roma. Il nome del rapporto segue la sequenza richiesta. **Decisione richiesta al proprietario** — autorizzare la valutazione di una build di PDF.js con accesso esplicito all’XRef, lettura rigorosa e limiti di espansione, oppure mantenere il candidato sospeso. La [scelta del figlio Node isolato](../plans/pdf-one-page-2026-12-17.md) resta valida.

La condizione di arresto della parte A si è verificata prima dell’implementazione. Nessuna API `inspectPdfOnePage`, nessun collegamento a `/media-text`, nessun ripiego. Il secondo confine resta aperto. Il banco qui sotto accetta solo fixture generate in memoria e non è un percorso per i documenti dell’utente.

## Primo confine — prova rossa su main

**Eseguita** la verifica dopo `git fetch origin main`. Sia `git log origin/main --grep="Merge pull request #634"` sia il controllo di ascendenza confermano `821331b19b`, testa del fork. **Simulata** la prova prima delle modifiche, con PDF.js reale su fixture locali. Richiedendo una sola pagina e il successo di `getPage(1)` con `stopAtErrors: true`, passano indebitamente due figli con conteggio uno, genitore errato e indice danneggiato. Uscita 1. La scansione passa e la coppia dichiarata conserva due pagine.

**Eseguita** la lettura del pacchetto fissato dal lockfile. Sia la build ordinaria sia la legacy esportano dal worker soltanto `WorkerMessageHandler`. Le righe seguenti si riferiscono a `pdfjs-dist/legacy/build/pdf.worker.mjs` 4.10.38.

- `createDocumentHandler` conserva `pdfManager` nella sua chiusura (61647). `XRef` e `LocalPdfManager` sono interni (58370, 60575, 62199). Il precaricamento SEA di [pdf-extractor](../../src/tools/os/read-document/extractors/pdf-extractor.ts) rende disponibile lo stesso gestore.
- Il protocollo (61853–62180) restituisce per la pagina rotazione, riferimento, unità e vista. Non offre una visita dei dizionari originali del catalogo, dei figli e dei genitori. `GetData` restituisce i byte. `GetStructTree` riguarda la struttura logica del contenuto. Nessuna di queste operazioni stabilisce un budget cumulativo di espansione prima della lettura.
- `checkLastPage` (60299–60362) può terminare subito se il conteggio è al massimo uno o ricalcolarlo dopo un errore. Su `XRefParseException` il caricamento ritenta con `loadDocument(true)` (61826–61835), che consente a `XRef.parse` di reindicizzare gli oggetti (58416–58423). Il risultato non certifica l’assenza di riparazioni.

Di conseguenza manca anche la base per un lettore minimo **sopra** l’XRef distribuito. Nessuna riscrittura del bundle, intercettazione di oggetti privati, ricerca testuale nel PDF per decidere l’ammissione o parser alternativo. Le diagnostiche del worker servono solo a osservare il recupero sul campione.

### Riproduzione e controlli

**Simulata** con il [banco autonomo](../../scripts/pdf-structure-probe.mjs), Node 26.13.1 su Windows, dipendenze opzionali già presenti per il [generatore](../../scripts/pdf-fixtures.mjs). Eseguire dalla radice. Il comando esce con 1 se almeno un caso strutturalmente invalido appare singolo, con 2 senza opt-in o se il banco è indisponibile. Non fa parte della suite ordinaria.

```powershell
$env:ATOMIC_AGENT_PDF_PROBE = "1"
node scripts/pdf-structure-probe.mjs
```

| Fixture | Appaiono singole per esecuzione | Osservazione |
|---|---:|---|
| scan, native | 20/20 ciascuna | Controlli positivi per la sola lettura della prima pagina |
| pair | 0/20 | Due pagine dichiarate |
| lie | 20/20 | Due figli distinti, `/Count 1` |
| wrongCount | 20/20 | Un figlio, `/Count 2` |
| wrongParent, duplicate, missingType | 20/20 ciascuna | Genitore catalogo, stesso figlio ripetuto, tipo della foglia assente |
| badXref | 20/20 | `startxref` punta al byte 1. Reindicizzazione osservata 20/20, zero negli altri casi |
| flate, large, actions, external, objects, fonts, clock, disk, privacy | 20/20 ciascuna | Solo metadati. Nessun raster, controllo delle esclusioni, accesso di rete o ritardo indotto |

**Eseguiti** 20 avvii del banco da 20 giri per fixture. Tutti rossi con riepiloghi identici, stderr vuoto e sentinel assente dal riepilogo. Altri 20 senza opt-in, uscita 2. **Non eseguite** prove su sidecar, trace, cronologia o input reali. Le cinque varianti aggiuntive modificano solo byte noti del generatore a lunghezza invariata. Non sono mutazioni dell’implementazione.

## Secondo confine — perché l’arresto non era dimostrato

**Eseguita** la verifica dei risultati della [notte 42](upstream-import-2027-01-15.md) e del [supervisore](../../scripts/pdf-one-page-probe.mjs). Il primo errore conservato è `spawnSync ... taskkill.exe ETIMEDOUT`. Il supervisore sincrono concedeva 5 s al comando, mentre il figlio poteva uscire spontaneamente dopo 4 s. Il blocco `catch` contava qualunque errore e ripiegava sul PID. Per i 60/60 non sono disponibili i singoli codici. La sparizione del PID non attribuisce l’arresto al comando.

**Eseguita** una diagnosi separata, solo con processi di prova propri, dietro `ATOMIC_AGENT_PDF_PROBE=1`. Per ripetere, avviare un nuovo figlio Node con `--permission --max-old-space-size=256` che segnala di essere pronto e attende 30 s, senza PDF né discendenti. Dopo 50 ms invocare il taskkill di System32 con `spawnSync`, PID del figlio, timeout 5000 ms, stdio ignorato. Alternare l’ordine dei due casi per 20 giri. Verificare la vitalità alla scadenza, poi chiudere ogni figlio tramite il suo handle e attendere la chiusura. Nel sandbox di sviluppo entrambi i comandi restituivano codice 1 in 20/20. La tabella riporta le misure fuori da quel sandbox sullo stesso host.

| Windows | Esito | Durata | Figlio vivo |
|---|---|---:|---:|
| `/T /F` | 20/20 ETIMEDOUT | 5003–5019 ms | 20/20 |
| `/F` | 20/20 ETIMEDOUT | 5006–5018 ms | 20/20 |

**Eseguito** un secondo campionamento con PowerShell e `/T /F`. In 19/20 casi a 3,5 s un thread di taskkill attendeva una risposta locale (`Process.Threads`, `WaitReason=LpcReply`), con librerie RPC e WMI caricate. A 5 s quei 19 comandi erano ancora pendenti e i bersagli vivi. Un comando è uscito prima del campione, esito sul figlio indeterminato. L’attesa si riproduce senza PDF e il timeout anche senza `/T`. Non è possibile identificare il servizio responsabile dalla sola attesa o attribuire retroattivamente la stessa causa a tutti i 60 errori.

### Prove del futuro figlio confinato

| Host | 13 fixture, tempo e picco | Annullamento entro 2 s e morte padre | Loopback, home e stato | Decisione |
|---|---|---|---|---|
| Windows | non eseguita | non eseguita | non eseguita | Indisponibile. Riutilizzare [Job Object](../../src/sandbox/tool-windows-job-api.ts) alla creazione, KILL_ON_JOB_CLOSE, 512 MiB per processo e job, un processo e quota CPU. Verificare zero attivi con QueryInformationJobObject |
| Linux | non eseguita | non eseguita | non eseguita | Indisponibile. Nessun test Bubblewrap, contenitore o VM dopo lo stop. Richiedere namespace di rete, radice minima in sola lettura e cgroup v2 o RLIMIT_AS verificato |
| macOS | non eseguita | non eseguita | non eseguita | Indisponibile. Il [profilo esistente](../../src/sandbox/os-sandbox.ts) conserva il loopback |

**Eseguita** la verifica locale di `node --help` su 26.13.1. È presente `--allow-net`, da omettere con `--permission`. Il controllo della guida non attesta l’isolamento. Le prove con taskkill riguardano il vecchio meccanismo e non qualificano il Job.

## Lacune e sequenza

**Non eseguite** le otto mutazioni del codice fermato. Alla riapertura richiedere un test rosso per ciascuna variante.

| Mutazione | Prova che deve rilevarla |
|---|---|
| Fidarsi di Count | lie → pages, wrongCount → malformed |
| Ignorare Parent | Genitore errato anche su Pages intermedio |
| Disattivare un’esclusione | AA vuoto, script vuoto o Link URI |
| Spostare il limite pixel dopo l’allocazione | Zero allocazioni per UserUnit enorme |
| Saltare la convalida dell’uscita | Campi estranei, secondo messaggio o troppi byte |
| Usare taskkill al posto del Job | Assegnazione alla creazione e zero attivi verificati |
| Togliere KILL_ON_JOB_CLOSE | Chiusura forzata del proprietario |
| Riprovare senza isolamento | Backend assente, nessun parser avviato |

Prima di procedere servono anche cicli e profondità, tutti i divieti, font, box ereditati, budget, protocollo e privacy. Controlli positivi con scansione, testo, PDFKit e Pages annidato, sottocartelle, spazi, link, nomi 8.3 e unità diverse da C. Tutti **non eseguiti** sul nuovo percorso. In caso di incertezza mantenere la via umana per scegliere un’immagine statica o riprovare dopo la verifica.

- **Notte 44, condizionata alla chiusura dei due confini** — rendering a 200 DPI entro i limiti prima di allocare, OCR locale, consenso singolo prima della lettura e collegamento a `/media-text` con budget complessivo di 30 s. Se resta un blocco, riprendere la qualificazione prima di collegare il comando.
- **Notte 45** — prove reali end-to-end per piattaforma, privacy, interruzione e documentazione utente dei soli percorsi attestati.

## Upstream e consegna

**Eseguiti** `git fetch upstream main` e `npm run upstream:status -- --upstream-ref upstream/main`. Zero nuovi commit da `898d119ca`. Nessun import.

**Eseguiti** lint, imports:check (3.115 moduli, zero cicli), typecheck:tests (659 diagnostiche note, zero nuove), 391/391 test mirati degli estrattori e del consumer. Suite integrale **non eseguita**. Nessun sorgente di produzione modificato. Un solo ramo da main, `night43/pdf-proof`, nessun ramo di prova e nessuna coppia di PR da confrontare.

**Eseguito** docs:check. Con `core.autocrlf=true` il checkout Windows converte l’archivio in CRLF. Stessi errori di checksum riprodotti su main in un worktree separato di `821331b19b` usando `checkDocs` su quella radice. Ripristinati localmente i byte LF di Git in `docs/archive/2026-10-06`, il controllo passa. Nessuna modifica dell’archivio nel diff.

**Eseguiti** `git merge-tree --write-tree origin/main HEAD` senza conflitti e lettura GitHub. Unica proposta di unione per la notte, dopo revisione e CI, la PR di livello **[doc/test]**. Nessuna PR di sicurezza per la condizione di arresto.

| PR aperta | Ordine | Stato osservato |
|---|---|---|
| [#635](https://github.com/Edo771977/Atomic-Agent/pull/635) · doc/test | 1 | Ore 22:05 di Roma, primo push `1fdfa2dc3`. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50157464449), Self-host e Bubblewrap in corso, LSP read isolation in coda. [Check dell’ultima revisione](https://github.com/Edo771977/Atomic-Agent/pull/635/checks) |
| [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) · livello non assegnato | Fuori sequenza e perimetro | `56ab053911`. Workflow Test rosso per [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493), gli altri otto job di Test verdi. TUI, Self-host e Bubblewrap verdi |

Nessun merge.
