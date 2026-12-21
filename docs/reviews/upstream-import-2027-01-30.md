# Notte 57 · Node e visione nel pacchetto Windows

Status: review
Owner: docs/reviews/

**Decisione ancora aperta.** La [bozza #658](https://github.com/Edo771977/Atomic-Agent/pull/658)
va lasciata in bozza in attesa della decisione del proprietario. La prova
da ripetere prima dell’unione è l’intero percorso dalla TUI del pacchetto
x64 su un PC con GPU. Nessuna release, firma, pubblicazione di binari o unione.

**Eseguiti** il 21 dicembre 2026 `git fetch origin main` e
`git merge-base --is-ancestor ba67bdca28 origin/main`, codice 0.
Punta `ba67bdca28`, merge #657. La data nel nome segue la
[sequenza dei rapporti](upstream-import-2027-01-29.md).
Le prove indicate come **simulate** usano fixture o conferme programmate.
Quando un componente è reale e un altro simulato, i due esiti sono separati.

## A · Scelta del runtime

[Studio completo, #659](https://github.com/Edo771977/Atomic-Agent/blob/night57/a-study/docs/plans/windows-node-ffi-2026-12-21.md).
**Eseguita** la matrice su Windows e Linux x64. Con 25.7.0 e 25.9.0
`node:ffi` manca e `--experimental-ffi` viene respinto. Con 26.15.1 LTS
il modulo è disponibile senza flag e resta sperimentale. Con `--permission`
si può ottenere il modulo ma `dlopen` è negato. Non aggiungere concessioni.

Opzione (b) per limitare il cambio di runtime alla SEA Windows e ai suoi
test applicativi. Invariati engines, dipendenze, flag SEA, scelta esplicita
del motore, messaggio per i sorgenti senza FFI e consenso. Windows ARM64
resta fuori dalla visione. Rivedere i pin e le firme native a ogni import.

## B · Cosa si riesce a costruire

**Eseguita** la riproduzione su main prima della modifica. Dopo `npm ci`
e `npm run build`, `tsx scripts/bundle-sea.ts` fallisce su entrambi i Node
in `unzipper/lib/Open/index.js:98`, peer S3 opzionale irrisolto.
Escludendo solo quel peer, `atomic-agent.exe --version` termina con
`ERR_UNKNOWN_BUILTIN_MODULE: playwright-core`. Il pacchetto di controllo
non contiene il codec. La bozza usa il caricatore Playwright esistente,
include in `vendor/vision` solo su x64 Windows i due pacchetti canvas già
nel lockfile e aggiunge Skia ai file da firmare. Il modulo non diventa
una dipendenza obbligatoria per gli altri sistemi.

**Eseguita** la build locale senza credenziali di pubblicazione. Passi del
workflow riprodotti con `tsx`, `bundle:sea`, `bundle:fetch-assets`,
`bundle:build-binary` e `scripts/package-bundle.ts win32-x64`.
Per il primo download di ripgrep, `fetch failed` con Node, quindi recupero
dello stesso archivio 14.1.1 con curl e uso della cache. Entrambe le
versioni hanno rimosso la firma stock e completato postject. L’eseguibile
26 riporta 26.15.1. `windows-packages.yml` aggiorna i cataloghi da release
esistenti, perciò **non eseguito**. Il checkout non ha i sorgenti desktop.

### Misure confrontabili su Windows x64

**Eseguita** l’estrazione degli ZIP su runner GitHub windows-2022, fuori
dal checkout. Stesso codice della bozza, stessa procedura, runtime diverso.
Usare 25.7.0 con le correzioni comuni rende possibile la misura di controllo.
Un avvio a freddo qui è un processo nuovo con stato nuovo, fino all’uscita
di `--version`. Cache del sistema non svuotata. Runner distinti, quindi il
delta non è una stima causale del solo costo di Node.

| Runtime e log | Byte .exe | Primo avvio | Mediana su 20 | Min–max | SQLite con doctor |
|---|---:|---:|---:|---:|---|
| [25.7.0](https://github.com/Edo771977/Atomic-Agent/actions/runs/50745346092/job/156589762446) | 113.586.688 | 1.246 ms | 739 ms | 713–1.246 ms | ok |
| [26.15.1](https://github.com/Edo771977/Atomic-Agent/actions/runs/50745346092/job/156589762334) | 118.794.240 | 1.671 ms | 1.055 ms | 987–1.671 ms | ok |

Differenza di 5.207.552 byte (+4,6%) e 316 ms nella mediana. Il codec
esterno occupa altri 37.887.015 byte non compressi rispetto al pacchetto
privo di canvas. **Non eseguita** una misura valida dei tempi di avvio
sul PC locale. Tutti i cinque tentativi per versione finiscono con codice
77 prima del comando, dopo circa 16 s. Anche la TUI locale si ferma qui.
Ultima ripetizione sul 26 a prove concluse, stesso codice in 16.198 ms e
nessun server residuo. [Verifica iniziale](../../src/cli/runtime-tool-boundary.ts).

### Processi e test nativi

**Eseguiti** su questo PC i due file con i runtime 25.7.0 sul checkout
main e 26.15.1 sulla bozza. Riproduzione con lo stesso lockfile e Node
in testa a PATH, stato temporaneo separato, nessun cambio di timeout.

```text
node node_modules/vitest/vitest.mjs run src/sandbox/tool-windows-job.test.ts src/sandbox/tool-runner-windows-cost.test.ts --maxWorkers=1
```

Esito 13/15 in entrambi. `reads the real process table with Utility autoload disabled`
e `matches native owner creation identity to Win32_Process DMTF without WMI in the writer`
terminano in `runWindowsProbe` con `ETIMEDOUT` a 15.000 ms. Una lettura
indipendente di Win32_Process ha impiegato 17,0 e 17,2 s. `findToolRunner`
ha restituito lo stesso timeout. Lasciata intatta la verifica dei processi.
Sui runner puliti dei due link in tabella, **eseguiti** 15/15 per versione.
Questi test esercitano il codice sorgente e PowerShell, non il processo CLI
impacchettato. Con `ATOMIC_AGENT_VISION_E2E=1`, **eseguiti** anche i 41 casi
di `vision-host.test.ts` su Windows 26, compresi i cicli da 20 su identità
e handle privati. **Simulate** le risposte HTTP della fixture.

**Eseguito** il controllo separato del ramo `night57/probe-sea`, unico ramo di prova.
Il [primo giro](https://github.com/Edo771977/Atomic-Agent/actions/runs/50744723901)
usava la shell predefinita pwsh. Entrambi gli x64 hanno caricato un modulo
Archive incompatibile con Windows PowerShell, e il mio comando di test
passava due file a uno script che accetta un solo percorso. Ripetizione
con Bash come in release e Vitest sui due file. Nessuna modifica alle suite.
[ARM64 25.7](https://github.com/Edo771977/Atomic-Agent/actions/runs/50745346092/job/156589761927)
e [ARM64 26.15](https://github.com/Edo771977/Atomic-Agent/actions/runs/50745346092/job/156589762219)
falliscono entrambi con `unsupported build host: platform=win32 arch=arm64`.
`scripts/bundle-targets.ts` e `scripts/fetch-assets.ts` non includono il target su main.
I test Job Object e NDJSON proseguono. **Non eseguita** la SEA ARM64.

### Seconda misura e avvio della TUI

**Eseguita** la ripetizione in nuovi job, avviando anche la TUI in un
terminale ConPTY isolato (pywinpty, modalità offline, setup già completato).
Criterio per la TUI, prima schermata leggibile. Nessun messaggio inviato.

| Runtime e log | Primo --version | Mediana su 20 | Min–max | TUI | Mediana TUI |
|---|---:|---:|---:|---:|---:|
| [25.7.0](https://github.com/Edo771977/Atomic-Agent/actions/runs/50745816605/job/156591237467) | 1.327 ms | 1.064,5 ms | 1.053–1.327 ms | 20/20 | 2,31 s |
| [26.15.1](https://github.com/Edo771977/Atomic-Agent/actions/runs/50745816605/job/156591237860) | 1.274 ms | 743,5 ms | 736–1.274 ms | 20/20 | 1,72 s |

Il segno della differenza si inverte tra runner. **Eseguita** quindi una
[terza serie alternata sullo stesso Windows x64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50747772344/job/156597414633)
fuori dal checkout. Venti coppie, invertendo l’ordine a ogni giro.
Processo e stato nuovi, cache del sistema non svuotata. La TUI 26 era già
stata aperta su questo host. La prima misura di ogni serie non rappresenta
quindi il primo accesso al disco dopo un riavvio del PC.

| Runtime | Primo avvio della serie | Mediana su 20 | Min–max |
|---|---:|---:|---:|
| 25.7.0 | 1.182 ms | 1.067 ms | 1.042–1.182 ms |
| 26.15.1 | 1.003 ms | 983,5 ms | 965–1.073 ms |

La differenza tra le mediane di `--version` è di −83,5 ms (−7,8%).
La mediana dei risparmi per coppia è 82 ms. Il 26 ha impiegato meno
tempo in 20 coppie su 20 su questa macchina. Il dato non misura la
latenza della chat, la prima inferenza o altri PC.

### Visione, OCR e browser sul PC Windows x64

**Eseguita** su una SEA diagnostica separata, generata con `--build-sea`
sostituendo l’entry point con la prova, con gli asset del pacchetto.
`process.version`, `isSea()` e `typeof process.getBuiltinModule('node:ffi')`
hanno stampato `v26.15.1 true object`. **Non eseguita** una lettura diretta
di FFI dal programma CLI ordinario, fermato dalla verifica iniziale.
Le misure seguenti verificano il dispatcher, il consumer e le librerie
native dell’applicazione. **Simulati** il comando digitato e il consenso,
con una conferma per immagine. **Eseguiti** decodifica, accesso GPU e
richieste al processo gestito locale con `ATOMIC_AGENT_VISION_E2E=1` e
stato dedicato. Immagini e riferimenti della notte 48 verificati per digest.

| Prova | Risultato sui cinque giri isolati | Mediana totale |
|---|---|---:|
| `p01.png` | 5/5 testo normalizzato uguale al riferimento | 9.975 ms |
| `two.png` | 5/5 testo normalizzato uguale al riferimento | 8.418 ms |
| `white.png` | 5/5 risposta vuota segnalata alla persona, nessun testo | 5.153 ms |
| `scan1.png` | 5/5 interruzioni dopo l’invio, nessun testo | 5.530 ms |

**Eseguita** la cancellazione 500 ms dopo l’evento di inizio della richiesta
`/v1/chat/completions`. **Non eseguita** una misura del primo token GPU.
Dopo altri 500 ms dal ritorno, `tasklist` per `llama-server.exe` coincide
con lo stato iniziale in tutti i 20 casi. Prima della serie isolata, una
cartella di corpus errata e una codifica errata nella sonda hanno invalidato
due tentativi. Un giro concorrente con la chat ha rilevato un server in più.
La misura finale riparte da zero, senza altra chat in esecuzione.

**Eseguiti** su una seconda SEA diagnostica e in 20 giri consecutivi,
OCR nativo riuscito 20/20 su `sub/ordinary photo.png` sotto un progetto
con spazi e replay 20/20 con Chrome reale. Verificati navigazione, clic,
compilazione e testo risultante. **Simulati** immagine inglese, pagina
locale su loopback e autorizzazioni. Dai sorgenti, **eseguiti** 31/31
in `scenario-replay.test.ts` con Chrome reale e fixture, inclusi i controlli
sui segreti. **Non eseguito** un audit del sentinel in ogni archivio della CLI.

**Eseguito** sui due checkout anche il sottoinsieme nativo preesistente
con `ATOMIC_AGENT_MEDIA_TEXT_E2E=1`. Per riprodurre, impostare la variabile
e usare questo comando su Windows con OCR installato e stato temporaneo.

```text
node node_modules/vitest/vitest.mjs run src/tools/os/media-text/media-text-host.test.ts -t "OCR native: synthetic" --maxWorkers=1
```

Il comando seleziona 20 casi su 163, ciascuno con due immagini **simulate**.
Il test parte in `media-text-host.test.ts:264` e include la verifica finale
dei processi. Entrambi i log riportano `OCR 40/40, normalized exact match,
residuals 0` ma anche `Test timed out in 30000ms`. Quindi entrambi rossi.

| Runtime | Giri riusciti | Giri in timeout | Mediana OCR |
|---|---:|---|---:|
| main 25.7.0 | 9/20 | 1–8, 10–12 | 5.128 ms |
| B 26.15.1 | 17/20 | 3, 5, 13 | 4.733 ms |

Nessuna variazione delle soglie. Il controllo dei processi è lento su
questo PC. **Non eseguita** un’attribuzione causale dei singoli timeout.

### Sidecar, chat e persistenza

**Eseguita** la sonda `node docs/reviews/w401-sidecar-startup-probe.mjs`
sul sidecar compilato Windows e Linux. Risposta ricevuta, codice 0.
`src/sidecar/main.ts` è un ingresso separato. Per la prova Windows con
Node 26 è stata costruita anche una SEA del sidecar con grammatiche e
moduli nativi. Risposte NDJSON valide per `ping`, `start_session` e
`shutdown`. **Non eseguito** il sidecar attraverso `atomic-agent.exe`.

**Eseguita con errore** la chat locale. Per riprodurre, avviare il provider
gestito in una cartella temporanea con GPU, aprire il sidecar con lo
stesso stato, creare la sessione e inviare via `send_message` una semplice
somma senza strumenti. Il comando è accolto ma il turno finisce al passo
zero, HTTP 401. Stesso esito su main con `node dist/sidecar/main.js`
e Node 25.7.0. Sul PC della prova, `netstat` rileva l’ascolto ma
`findRegisteredEnginePortHolder` restituisce null dopo 3.008 ms e
`managedListenerAllowsCredentials` restituisce false dopo 3.009 ms.
[Verifica di identità](../../src/local-llm/server/managed-listener-identity.ts)
invariata. Nessuna chiave riportata. **Eseguita** la rilettura tramite
`get_session` dallo SQLite in un altro processo del turno fallito.
**Non eseguita** una conversazione riuscita seguita da ripresa.

### Altri sistemi e verifiche locali

**Eseguita** per prudenza la build SEA Linux x64 con Node 25.7.0
in Docker per le correzioni comuni al bundle. La prima installazione
sull’immagine slim con npm 11 ha chiesto Python per node-gyp.
`npx --yes npm@12.2.2 ci --strict-allow-scripts` ha completato con
avviso sul runtime. Build, postject (avvisi sulle sezioni ELF) e ZIP
riusciti. Avvio fuori dal checkout senza privilegi, `atomic-agent 0.8.0`.
`doctor --json` apre better-sqlite3 13.2.0, SQLite 3.54.1 tramite
`prebuilds/linux-x64.node`. **Non eseguiti** chat e GPU su Linux,
runtime invariato. macOS solo CI, voci ancora rinviate.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check prima
delle PR. Nessun errore nuovo rispetto ai 659 diagnostici censiti.
Sulla bozza anche il controllo dei tipi degli script e 80/80 casi mirati
(`bundle-targets`, `load-better-sqlite3`, `vision-command`, `host`,
`transcribe`). **Simulati** gli scenari con fixture. Il test locale
del renderer su Windows seleziona 1 caso su 28 per piattaforma. Per
l’isolamento reale Linux vedere i job bubblewrap. Nessuna nuova regola
di rifiuto o modifica ai test esistenti.

**Eseguiti** nuovamente `vision-host.test.ts` e `media-text-consumer.test.ts`
con `ATOMIC_AGENT_VISION_E2E=1` e `ATOMIC_AGENT_VISION_SHORT_PATH=1`.
465/465 su Windows 26.15.1, compresi i 35 casi che richiedono l’opzione
esplicita nel secondo file. Verifiche reali su socket locali, cartella
annidata con spazi, junction e alias 8.3 per 20 giri. **Simulati** risposta
HTTP, unità D:, symlink del progetto e casi di mascheramento dei sentinel.
**Non eseguita** una prova su un secondo volume fisico del pacchetto.

## C · Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`.
Nessun commit nuovo dalla notte 56. Secondo fetch e
`git log --oneline 50b410e4e6..upstream/main` senza righe. Nessun import.

## D · Confronto CI e ordine di revisione

**Eseguita** la lettura di GitHub Actions il 21 dicembre alle 08:22:32
di Roma. [Test di main](https://github.com/Edo771977/Atomic-Agent/actions/runs/50740721658)
18/18, [audit](https://github.com/Edo771977/Atomic-Agent/actions/runs/50740721657)
verde. Nei [test di B](https://github.com/Edo771977/Atomic-Agent/actions/runs/50743721798)
18/18 come su main, compresi Linux con e senza canvas, macOS browser,
smoke offline, diagnosi del runner Windows, Windows core, nove campioni
e tre verdetti di W10.2. Nessun fallimento nuovo nella CI della PR.
Verdi anche i sei controlli aggiuntivi di
[isolamento LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50743721763),
[immagine](https://github.com/Edo771977/Atomic-Agent/actions/runs/50743721807)
e [bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/50743721974).
Nessun test modificato, disabilitato o messo in quarantena. Il filtro
storico di `windows-usage-repeated.yml` non si attiva su queste PR.
`usage-operator-native.test.ts` resta incluso in Windows core.

**Eseguito** il confronto dei log W10.2 su Linux. Ogni intervallo sotto
riporta il minimo e il massimo delle 21 mediane di tre misure per percorso.
63/63 verifiche superate per versione del codice, nessun picco segnalato.
Questi rapporti misurano il costo dei passi sul runtime Linux invariato.

| Percorso | main | B |
|---|---:|---:|
| grammar | [0,974–1,030](https://github.com/Edo771977/Atomic-Agent/actions/runs/50740721658/job/156592876112) | [0,962–1,040](https://github.com/Edo771977/Atomic-Agent/actions/runs/50743721798/job/156605710393) |
| native_tools | [0,982–1,030](https://github.com/Edo771977/Atomic-Agent/actions/runs/50740721658/job/156592876142) | [0,981–1,045](https://github.com/Edo771977/Atomic-Agent/actions/runs/50743721798/job/156605710435) |
| skipped | [0,937–1,027](https://github.com/Edo771977/Atomic-Agent/actions/runs/50740721658/job/156592876511) | [0,968–1,041](https://github.com/Edo771977/Atomic-Agent/actions/runs/50743721798/job/156605710382) |

La tabella delle PR fotografa i commit indicati. Un aggiornamento del
rapporto avvia una nuova serie su D. Il ramo di prova separato non è
un controllo della PR B.

| Ordine | Livello e PR | Ramo | Commit | CI GitHub |
|---|---|---|---|---|
| 1 | [doc/test] [#659 studio](https://github.com/Edo771977/Atomic-Agent/pull/659) | night57/a-study | `a40fd5d07c` | 11 SUCCESS, 5 IN_PROGRESS, 1 SKIPPED (promptfoo) |
| 2 | [doc/test] [#660 rapporto](https://github.com/Edo771977/Atomic-Agent/pull/660) | night57/d-report | `acfa316d3f` | 6 SUCCESS, 10 IN_PROGRESS |
| Solo dopo decisione | [sicurezza] [#658 bozza](https://github.com/Edo771977/Atomic-Agent/pull/658) | night57/b-windows | `94a9d7939a` | 24 SUCCESS, finita |
| Fuori sequenza | [#437 preesistente](https://github.com/Edo771977/Atomic-Agent/pull/437), senza livello nel titolo | codex/w301-cloud-favorites | `56ab053911` | 14 SUCCESS, 1 FAILURE su [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |

Tre rami direttamente da main. **Eseguito** `git merge-tree --write-tree`
contro main e fra ogni coppia senza conflitti. Nessuna PR unita.
Il ramo di sola prova `night57/probe-sea` non è da unire. Resta a
disposizione del proprietario. Nell’[ultimo giro del ramo](https://github.com/Edo771977/Atomic-Agent/actions/runs/50747772344)
entrambi i job x64 sono verdi e i due ARM64 rossi al recupero degli asset.

**Prima di decidere su B** verificare la firma dei binari estratti e chiarire il supporto ARM64. Su un PC GPU
in cui si possa verificare l’identità dei processi, ripetere sul normale
eseguibile la chat con ripresa, le tre immagini, l’annullamento, OCR,
replay e il confine dei processi. Chiedere al proprietario di valutare
le lacune residue. Nessuna deroga ai controlli di sicurezza.
