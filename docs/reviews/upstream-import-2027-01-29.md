# Notte 56 · Visione locale e bilancio della fase

Status: review
Owner: docs/reviews/

**Eseguiti** il 20 dicembre 2026, ora di Roma, `git fetch origin main` e
`git merge-base --is-ancestor <merge> origin/main`. Esito 0 per
`131a845ce1` (#651), `ac8beb2bfa` (#652) e `dc17240b4f` (#654), punta di main.
[Issue #233](https://github.com/Edo771977/Atomic-Agent/issues/233) consultata
in sola lettura. Il nome continua la [sequenza dei rapporti](upstream-import-2027-01-28.md).

## A · Visione locale, #655

### Quale Node viene incorporato su Windows

**Eseguita** la verifica dei workflow CLI e desktop e della versione disponibile.
La build SEA copia l’eseguibile di Node del runner. Il workflow dei gestori
di pacchetti distribuisce gli artefatti. La versione di Node installata
separatamente sul PC non cambia quella incorporata.

```text
$ git grep -n 'node-version:\|bundle:build-binary' -- .github/workflows/release.yml .github/workflows/desktop.yml
.github/workflows/desktop.yml:162:          node-version: "25.7"
.github/workflows/desktop.yml:181:        run: npm run bundle:build-binary
.github/workflows/release.yml:90:          node-version: "25.7"
.github/workflows/release.yml:111:        run: npm run bundle:build-binary
$ git grep 'copyFile(execPath' -- scripts/build-binary.ts
scripts/build-binary.ts:  await copyFile(execPath, binaryPath);
$ gh api repos/Edo771977/Atomic-Agent/releases --jq 'length'
0
```

Estratto dei passaggi di build. **Non eseguita** l’ispezione di una release
del fork, assente nell’elenco. **Eseguita** la prova del runtime x64
corrispondente. L’[indice ufficiale](https://nodejs.org/dist/index.json)
ha una sola versione 25.7. Il digest del [binario Windows](https://nodejs.org/dist/v25.7.0/win-x64/node.exe)
coincide con quello dell’[elenco ufficiale](https://nodejs.org/dist/v25.7.0/SHASUMS256.txt).
Comandi PowerShell nella cartella di prova, output utile senza flag FFI.

```text
> curl.exe -fsSL https://nodejs.org/dist/index.json -o ../n56-index.json
> curl.exe -fsSL https://nodejs.org/dist/v25.7.0/SHASUMS256.txt -o sums
> curl.exe -fsSL https://nodejs.org/dist/v25.7.0/win-x64/node.exe -o node.exe
> (Get-Content ../n56-index.json -Raw | ConvertFrom-Json).version | Where-Object {$_ -like 'v25.7.*'}
v25.7.0
> (Get-FileHash node.exe).Hash
6D27B928592496D739F97EB0DEC6818FD7B23089EF4626F8967ECE5907D23D36
> .\node.exe -p "process.version+' '+process.arch+' '+typeof process.getBuiltinModule('node:ffi')"
v25.7.0 x64 undefined
> node -p "process.version+' '+process.arch+' '+typeof process.getBuiltinModule('node:ffi')"
v26.13.1 x64 object
```

Node 26.13.1 emette anche un avviso sperimentale. È una versione
verificata, senza pretesa di stabilire la prima compatibile. La #655
mantiene la versione minima e non attiva flag. In assenza di FFI su
Windows x64, il comando accetta solo il nuovo dettaglio fisso, chiede
alla persona e offre la scelta esplicita dell’OCR. Nessun ripiego automatico.

### Lettore ACL

**Eseguita** la verifica della [manifest ufficiale Ubuntu Desktop 24.04.4 amd64](https://releases.ubuntu.com/24.04/ubuntu-24.04.4-desktop-amd64.manifest).
La seconda riga contiene il pacchetto completo, oltre alla libreria presente
separatamente. Questo dato riguarda l’immagine Desktop, non i container minimi.

```text
> curl.exe -fsSL https://releases.ubuntu.com/24.04/ubuntu-24.04.4-desktop-amd64.manifest -o n56.manifest
> Select-String -Path n56.manifest -Pattern '^acl\s'
n56.manifest:2:acl    2.3.2-1build1.1
```

Senza FFI il controllo cerca prima `/usr/bin/getfacl` e poi `/bin/getfacl`,
senza richiedere una libc in uno dei percorsi noti. Per entrambi si controlla
il file di destinazione con `stat`. Deve essere regolare, di root e non
scrivibile da gruppo o altri. Preso il primo lettore valido, un errore
non dà luogo a un secondo tentativo. Restano invariati argomenti separati,
`LC_ALL=C`, limite di 1 s e 64 KiB, verifica delle sole tre voci base e
rifiuto di qualsiasi avviso. Il ramo FFI mantiene il controllo della libc.

### Prove simulate

**Simulata** la regressione sui sorgenti di main con i soli nuovi test
iniziali in `vision/acl.test.ts`, `vision/host.test.ts` e
`media-text-consumer.test.ts`. Quattro fallimenti, 421 successi e 35 casi
dietro variabile non eseguiti in questo passaggio. Mancavano il dettaglio
FFI nell’host e nel comando e l’accettazione di entrambi i percorsi
senza libc nota. Sul ramo finale, con un caso di recupero aggiuntivo,
426 successi e 35 casi dietro variabile. Il comando scarta anche il dettaglio corretto con un
sentinel aggiunto. Coperti sottocartella con spazi, collegamento interno,
alias 8.3 su D: e recupero dopo la rimozione della scrittura di gruppo.

**Simulati** uscita 1, stderr, scadenza e superamento del buffer tramite
callback di `execFile`, con stdout parziale formalmente valido e controllo
dei valori 1000 e 65536. **Non eseguita** la sostituzione del lettore di
sistema con un processo lento o rumoroso. Il caso con il solo percorso
`/bin` è **simulato**.

| Mutazione simulata | Esito |
|---|---|
| Ripristino del rifiuto generico Windows | 1 rosso sul dettaglio FFI |
| Esenzione di `/bin/getfacl` dal solo controllo del proprietario | 1 rosso sul lettore non di root |
| Ignorare l’errore di uscita | 3 rossi per uscita, timeout e buffer |
| Ignorare stderr | 1 rosso con avviso e stdout valido |

### Prove eseguite su host

**Eseguite** con `ATOMIC_AGENT_VISION_E2E=1`, stato di prova separato e
assensi **simulati**. Per `p01` è stata usata una copia temporanea di
`scripts/vision-probe/command-smoke.mts` limitata a quella foto. Controllati
l’impronta, una conferma, il POST locale e il testo normalizzato oppure
`ask-human` con motivo atteso, nessun POST e nessun testo. GPU condivisa
dell’host Windows. Linux in Docker senza rete, UID e GID 1000, gruppo
primario privato, umask 002, Node 25.7.0 senza FFI.

| Ambiente | Sonda permessi | p01, cinque giri |
|---|---|---|
| Windows x64 25.7.0 | `lockBinary` sul binario Node, 5 × 20 rifiuti specifici | 5/5 richieste alla persona per FFI |
| Windows x64 26.13.1 | Suite nativa con identità e junction, 20 giri con nomi brevi | 5/5 trascrizioni |
| Ubuntu 24.04.5 LTS con lettore | 5 × 20 riusciti | 5/5 trascrizioni |
| Ubuntu senza lettore | 5 × 20 riusciti | 5/5 richieste alla persona, poi 5/5 trascrizioni dopo `chmod g-w` |
| Fedora 43 con lettore | 5 × 20 riusciti | 5/5 trascrizioni |
| Fedora senza lettore | 5 × 20 riusciti | 5/5 richieste alla persona, poi 5/5 trascrizioni dopo `chmod g-w` |

La sonda Linux originale `node25 --import tsx scripts/vision-probe/permissions.mts`
esercita anche ACL estese e predefinite. Per l’assenza del lettore, tolto
solo nella copia temporanea del container, una variante temporanea verifica
rifiuto di 0775 e 0664 e accettazione di 0755 e 0644. Su Ubuntu la prima
preparazione del secondo scenario ha trovato una cartella di stato già
esistente. Ripetuto lo scenario senza lettore su un container nuovo.
La sonda POSIX non si applica a Windows.

**Eseguita** due volte su Windows la selezione Vitest di
`src/tools/os/media-text`, `src/tui/media-text-orchestrator.test.ts` e
`scripts/vision-probe/privacy.test.ts` con la variabile della visione e
`ATOMIC_AGENT_VISION_SHORT_PATH=1`. Per giro, 690 test superati inclusi
quelli **simulati** e 303 **non eseguiti** delle suite host e Linux con
variabili separate. Nella sandbox, 41 errori nella suite nativa.
**Eseguita** la riproduzione su main con la stessa variabile della visione
e `vitest run src/tools/os/media-text/vision/vision-host.test.ts` nella
sandbox. Anche lì 20 errori EPERM sulle junction, un errore di identità e
20 errori della sonda del processo. Fuori dalla sandbox tutti e 41 superati.
Nessuna esclusione aggiunta. **Non eseguiti** l’intera suite locale,
un nuovo giro completo del corpus e una verifica end-to-end del sidecar reale.

## B · Bilancio

Il [bilancio del 20 dicembre](https://github.com/Edo771977/Atomic-Agent/blob/3e2d877dd8cb21dd2f600209b7ad40d25e595cd9/docs/plans/phase-balance-2026-12-20.md)
chiude parametri, lingua audio, replay v1 e visione. Il PDF resta sospeso.
Priorità alla riproducibilità delle serie Windows e all’arresto con GPU
condivisa. Proposti nell’ordine anteprima di `save`, diagnosi della visione
e intervallo audio. Prove dei candidati **non eseguite**, nessun avvio.
Decide il proprietario.

## C · Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`.
Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## D · Consegna

**Eseguiti** lint, imports:check, typecheck:tests e docs:check per ciascuna
PR, 659 diagnostiche note e nessuna nuova. Il primo controllo degli import
ha respinto un accesso diretto del comando al trasporto. Corretto mantenendo
l’elenco chiuso nel comando, senza eccezioni. **Eseguito** il controllo
`git merge-tree --write-tree` con main e fra ogni coppia senza conflitti.
Tre rami diretti da main, nessun ramo di prova. Copia senza ramo per le
mutazioni. Nessuna PR unita.

**Eseguita** la lettura delle PR aperte il 20 dicembre 2026 alle 21:36:20
di Roma. La tabella fotografa i commit indicati. Un aggiornamento del
rapporto avvia una nuova serie di controlli.

| Ordine | PR e livello | Ramo | Commit | CI GitHub |
|---|---|---|---|---|
| 1 | [#655](https://github.com/Edo771977/Atomic-Agent/pull/655) [sicurezza] | night56/vision-permissions | `9d2fc8e0bf` | 10 SUCCESS, 11 IN_PROGRESS |
| 2 | [#656](https://github.com/Edo771977/Atomic-Agent/pull/656) [doc/test] | night56/b-docs | `3e2d877dd8` | 5 SUCCESS, 11 IN_PROGRESS |
| 3 | [#657](https://github.com/Edo771977/Atomic-Agent/pull/657) [doc/test] | night56/d-docs | `807a18eaa8` | 15 IN_PROGRESS, 1 QUEUED |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) preesistente, invariata | codex/w301-cloud-favorites | `56ab053911` | 14 SUCCESS, 1 FAILURE su [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
