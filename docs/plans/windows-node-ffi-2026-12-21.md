# Visione locale nella SEA Windows · 21 dicembre 2026

Status: review
Owner: docs/plans/

**Raccomandazione (b).** Incorporare Node 26.15.1 LTS nelle SEA Windows e usarlo nella CI applicativa Windows, unendo la [bozza #658](https://github.com/Edo771977/Atomic-Agent/pull/658) soltanto dopo la decisione del proprietario, CI confrontata con main senza regressioni, prova del pacchetto x64 completo su GPU e verifica della firma e di ARM64.

## Cosa determina la disponibilità

**Eseguita**, ispezione di `ba67bdca28`. [build-binary.ts](../../scripts/build-binary.ts)
copia `process.execPath`, rimuove la firma originale e inietta il blob.
Un altro Node installato sul PC non sostituisce quel runtime.
[CLI](../../.github/workflows/release.yml) e [desktop](../../.github/workflows/desktop.yml)
eseguono `bundle:sea` e `bundle:build-binary`. [Scoop e winget](../../.github/workflows/windows-packages.yml)
elaborano una release già costruita. Cambiare il Node di questi ultimi non cambia l’eseguibile.

**Eseguita**, consultazione del [changelog ufficiale della serie 26](https://github.com/nodejs/node/blob/v26.15.1/doc/changelogs/CHANGELOG_V26.md).
L’introduzione in [26.1.0](https://nodejs.org/en/blog/release/v26.1.0) richiedeva `--experimental-ffi`.
Dalla [26.9.0, #65475](https://nodejs.org/en/blog/release/v26.9.0) il modulo è attivo per impostazione predefinita nelle build che lo includono.
[API 26.15.1](https://github.com/nodejs/node/blob/v26.15.1/doc/api/ffi.md) e
[indice di stabilità](https://github.com/nodejs/node/blob/v26.15.1/doc/api/documentation.md)
lo classificano **1, sperimentale**. La LTS riguarda Node. Le firme FFI possono cambiare anche nella serie 26.
Puntatori o firme errati possono corrompere memoria o terminare l’agente.
A ogni aggiornamento riprovare caricamento, indirizzi dei buffer, handle e interruzione.
**Non eseguita** una prova binaria di tutte le minor intermedie.

### Matrice x64

**Eseguita** su Windows x64 e in container Linux x64 reali Docker Desktop
(immagini `node:<versione>-bookworm-slim`, rete disabilitata durante le prove).
L’[indice di distribuzione](https://nodejs.org/dist/index.json) riportava
`v26.15.1 2026-12-17 Lithium` come ultima 26 LTS, anche per Windows ARM64.
Binari Windows `win-x64/node.exe` dalle distribuzioni ufficiali
[25.7](https://nodejs.org/dist/v25.7.0/SHASUMS256.txt),
[25.9](https://nodejs.org/dist/v25.9.0/SHASUMS256.txt) e
[26.15](https://nodejs.org/dist/v26.15.1/SHASUMS256.txt).
Comando ripetuto con ogni opzione nella tabella. Il secondo passo distingue il modulo visibile dall’accesso effettivo.

```js
// node [opzioni] -e "…"
try {
  const f = process.getBuiltinModule('node:ffi')
  console.log(typeof f)
  f?.dlopen(process.platform === 'win32' ? 'kernel32.dll' : 'libc.so.6', {})
} catch (e) { console.log(e.code, e.permission) }
```

| Sistema | Node | Senza flag | --experimental-ffi | --no-experimental-ffi | --permission | --permission --allow-ffi |
|---|---|---|---|---|---|---|
| Windows | 25.7.0 | undefined | bad option | bad option | undefined | bad option |
| Linux | 25.7.0 | undefined | bad option | bad option | undefined | bad option |
| Windows | 25.9.0 | undefined | bad option | bad option | undefined | bad option |
| Linux | 25.9.0 | undefined | bad option | bad option | undefined | bad option |
| Windows | 26.15.1 | object | object | undefined | object, ERR_ACCESS_DENIED FFI | object |
| Linux | 26.15.1 | object | object | undefined | object, ERR_ACCESS_DENIED FFI | object |

**Eseguita** la lettura degli avvisi `ExperimentalWarning` e `PERM0003`.
[CLI Node 26.15.1](https://github.com/nodejs/node/blob/v26.15.1/doc/api/cli.md)
avverte del rischio di vanificare le restrizioni con `--allow-ffi`.
`git grep -- --permission` e [sea-config.json](../../sea-config.json)
mostrano che il fork non abilita quel modello per la CLI principale.
Lo usa per figli specifici, ad esempio [verifica artefatti](../../src/tools/verify/artifact-process.ts)
e [sonde PDF](../../scripts/pdf-limits-probe.mjs). Mantenerli senza concessioni FFI.

## Quattro scelte

**Non eseguita** la distribuzione di alcuna variante. Valutazione progettuale basata sulla matrice,
su [package.json](../../package.json), sui [workflow](../../.github/workflows)
e sul [perimetro del fork](../user/fork-scope.md).

| Scelta | Costo e rischio | Effetto per chi usa il fork |
|---|---|---|
| a · 26 ovunque | Riallineare engines, Volta, immagini, CI, packaging e sonde 25.9. Un solo runtime futuro, ma una migrazione di tutti i sistemi. Anche la verifica ACL Linux cambia percorso. | Visione Windows x64 possibile. Aggiornamento obbligatorio per chi sviluppa con 25. Per Linux e macOS cambia tutta l’applicazione. |
| b · 26 nelle SEA Windows e test Windows | Due versioni da mantenere. Provare due architetture e i percorsi nativi, separare i job che producono la SEA da quelli di sola distribuzione. | Il pacchetto x64 può usare la GPU senza installare Node. Servono ancora consenso, profilo gestito, modello, proiettore, server e librerie. Sorgenti e altri sistemi mantengono il requisito attuale. |
| c · 25 con execArgv | Impraticabile sui due 25 provati. Un flag non aggiunge un modulo assente. Un’opzione sconosciuta può impedire ogni avvio e richiedere la ridistribuzione dell’eseguibile. | Nessun guadagno dimostrato. Rischio esteso anche a chi usa solo la chat. |
| d · invariato | Nessun costo immediato di migrazione. Rimangono il divario tra sorgenti e pacchetto e i problemi di build sotto descritti. | Con la SEA 25.7 manca FFI. Da sorgenti funziona con Node compatibile. OCR resta una scelta esplicita. |

**Eseguita** l’ispezione di `git show upstream/main:.github/workflows/release.yml`
a `50b410e4e6`. Windows eredita 25.7 da `matrix.node || '25.7'`, mentre
Darwin x64 ha un override. Per ogni futuro import di build verificare
lo slug Windows, il job ARM nativo, le copie dei moduli, la firma e le
versioni dei due job Windows in [test.yml](../../.github/workflows/test.yml).
**Non eseguita** una stima in ore. Il costo ricorrente riguarda anche gli aggiornamenti di sicurezza dei due runtime.
Nessun import necessario.

## Compatibilità del pacchetto

**Eseguita** la lettura del [lockfile](../../package-lock.json), della [guida nativa](../../src/native/README.md)
e dei [passi di packaging](../../scripts/package-bundle.ts).
`node -p "process.versions.modules+' '+process.versions.undici"` ha dato
`141 7.21.0`, `141 7.24.4` e `147 8.14.1` rispettivamente.
Su Windows x64, con le stesse dipendenze, `select 1` in memoria con
better-sqlite3 13.2.0 ha restituito 1 su tutti e tre, `createCanvas(2,2).width`
ha restituito 2 e `typeof require('@napi-rs/keyring').Entry` ha restituito
`function`. Nessuna lettura di credenziali. Il prebuild SQLite è Node-API,
con file sia x64 sia ARM64. Evitare build locali residue. Se manca il
prebuild, ricompilare per la destinazione secondo la guida. Keyring 2.1.2
e canvas 0.1.99 usano pacchetti per piattaforma. Esbuild 0.28.2 serve alla
build, Playwright Core 1.59.1 richiede il suo albero e un browser separato.

**Eseguita** la prova prima delle modifiche. `npm ci` e `npm run build` riusciti sul checkout di partenza.
Il comando di `bundle:sea` su entrambi i Node 25.7.0 e 26.15.1 si ferma
in `unzipper/lib/Open/index.js:98` con `Could not resolve "@aws-sdk/client-s3"`.
È il ramo opzionale `Open.s3_v3` di unzipper 0.12.5, senza chiamanti diretti trovati nel fork.
Escluso quel peer dal bundle, la SEA 25.7 risponde a `--version` con
`ERR_UNKNOWN_BUILTIN_MODULE: playwright-core`. L’[import statico del renderer](../../src/tools/app/app-renderer.ts)
va instradato attraverso il [caricatore esistente](../../src/native/load-playwright-core.ts).
Il pacchetto di controllo contiene keyring ma nessun canvas, richiesto dal
[codec](../../src/tools/os/media-text/vision-codec.ts) prima del consenso.
La bozza conserva il decoder opzionale del lockfile in una cartella privata x64,
senza renderlo disponibile implicitamente al PDF. **Eseguita** la misura
di `vendor/vision`, 37.887.015 byte non compressi oltre all’eseguibile.

**Eseguita** la generazione del blob e l’iniezione con entrambi i runtime
dopo le correzioni. [SEA 26.15.1](https://github.com/nodejs/node/blob/v26.15.1/doc/api/single-executable-applications.md)
e configurazione del fork mantengono `mainFormat: module`, niente snapshot,
cache del codice o `execArgv`. Il flag di generazione del blob non viene passato all’applicazione.
Osservata la rimozione della firma di node.exe prima di postject.
**Non eseguite** firma reale e verifica Authenticode. Firmare dopo l’iniezione,
includere la libreria Skia nelle liste di signtool prima della copia e verificare
anche il contenuto estratto. Non distribuire la build locale.

**Eseguita** la prova di build Windows ARM64, **non eseguito** il binario. [desktop.yml](../../.github/workflows/desktop.yml)
prevede Node ARM64 su windows-11-arm e il confezionamento successivo da x64.
Il fork però omette win32-arm64 sia nella [matrice dei target](../../scripts/bundle-targets.ts)
sia nella [mappa ripgrep](../../scripts/fetch-assets.ts). Il [runner ARM64 con 26.15.1](https://github.com/Edo771977/Atomic-Agent/actions/runs/50744723901/job/156587802146)
si ferma con `unsupported build host: platform=win32 arch=arm64`.
Serve una decisione separata sul supporto desktop prima di poterlo convalidare.
Il secondo Node non determina il runtime incorporato. L’architettura è
rifiutata esplicitamente in [windows.ts](../../src/tools/os/media-text/vision/windows.ts).
`git ls-files 'desktop/*'` è vuoto nel fork. La verifica del prodotto desktop
completo richiede anche quei sorgenti. Non estendere la promessa di visione ad ARM64.

## Dove controllare regressioni

**Eseguita** la ricerca statica `rg -l` in `src` escludendo `*.test.*`.
I conteggi sono file con occorrenze, non percorsi esercitati. **Non eseguita**
una certificazione di equivalenza di tutte le API. Riferimenti ai commit nel
[changelog 26.15.1](https://github.com/nodejs/node/blob/v26.15.1/doc/changelogs/CHANGELOG_V26.md).

| Area | Evidenza e verifica richiesta |
|---|---|
| Rimozioni ed ESM | Nessun uso trovato di `.writeHeader(` o dei moduli privati `_stream_*` rimossi (#60635, #60657). #62401 depreca `module.register`. #61803 rimuove `--experimental-transform-types`, ancora riconosciuto dal parser `org-script-operands.ts`. Controllare i loader e gli 8 file con `createRequire(`, incluso `doctor-checks.ts`. |
| Rete | 33 file con `fetch(`, incluso `composio-api.ts`. Undici passa dalla serie 7 alla 8 (#68014). Verificare redirect, abort, streaming e provider. [Trasporto visione](../../src/tools/os/media-text/vision/transport.ts) controlla separatamente il peer HTTP. |
| Figli Windows | 36 file con `spawn(`. #65325 cambia la preparazione dell’ambiente, #65506 il timer su errore. Verificare argomenti, pipe e cancellazione. `build-binary.ts` ha prodotto DEP0190 su entrambi i runtime. [Job Object](../../src/sandbox/tool-windows-job-api.ts) usa Reflection.Emit in PowerShell tramite `tool-windows-job.ts`. La visione riusa le costanti, ma chiama direttamente kernel32 e iphlpapi tramite FFI. |
| Timer e stream | 172 file con `setTimeout(` e 2 con `pipeline(`, fra cui `data-archive.ts`. #64254 riusa timer di stream, #60441 cambia i buffer letti. Provare chiusura prematura, framing NDJSON, backpressure e annullamento senza modificare le soglie. |
| File e GPU | 43 file con `realpath(`. #65378 corregge i percorsi Windows con namespace. Controllare alias, volumi, handle e identità in [host.ts](../../src/tools/os/media-text/vision/host.ts). Sul ramo Linux cambia il lettore ACL se compare FFI. [capacity.ts](../../src/tools/os/media-text/vision/capacity.ts) usa NVML x64. Ripetere i test su driver reali anche dopo patch (#66371, validazione dei puntatori). |

**Eseguita** l’ispezione delle sonde. [sandbox-windows](../../.github/workflows/sandbox-windows.yml)
riproduce manualmente uno specifico errore LPAC su 25.9.0, estraneo
ai Job Object applicativi. Conservarne la baseline. Anche
[sandbox-bubblewrap](../../.github/workflows/sandbox-bubblewrap.yml) e
[lsp-read-isolation](../../.github/workflows/lsp-read-isolation.yml)
mantengono 25.9 e 25.9.0 su Linux. [windows-usage-repeated](../../.github/workflows/windows-usage-repeated.yml)
ha un filtro push storico, quindi il cambio del pin non lo attiva sulla bozza.
Nessuna prova simulata è usata come dimostrazione di compatibilità binaria.
