# Notte 58 · Identità dei processi e SEA Windows

Status: review
Owner: docs/reviews/

**Decisione del 21 dicembre 2026.** Approvata l’opzione (b) dello [studio](../plans/windows-node-ffi-2026-12-21.md). Il proprietario accetta FFI sperimentale, due runtime, la divergenza da upstream e circa 38 MB di codec. Le prove sono del 21 dicembre. Il nome del file segue la sequenza richiesta dopo il [rapporto 57](upstream-import-2027-01-30.md).

**Eseguiti** fetch di origin/main e due controlli di ascendenza con `git merge-base --is-ancestor`. Presenti #659 a `24138b78b7` e #660 a `072f511bf3`, punta di main. Aggiornata la #658 da `94a9d7939a` con main. B e D partono ciascuna dalla stessa punta di main. Nessuna unione su GitHub e nessuna release.

## A · [#658](https://github.com/Edo771977/Atomic-Agent/pull/658) in bozza

**1. Eseguita su GPU** la prova dalla TUI del pacchetto ordinario x64 con Node 26.15.1. A da sola esce con 77 alla verifica iniziale, già con `--version`. Perciò è stata ricostruita la SEA locale con B applicata in un checkout separato, senza modificare la PR A. La prima copia partiva da `29478ab11e` con le modifiche operative di B. **Eseguita** di nuovo l’intera serie sul pacchetto costruito dall’albero `6bb02a20d5` prodotto da merge-tree fra A a `79a8f2f61f` e B a `54f6b88bea`. Seguono i risultati di quest’ultima build.

**Eseguiti** build, bundle SEA, fetch degli asset, build-binary e package-bundle win32-x64. Il primo tentativo locale di postject non ha raggiunto il registro npm. Ripetuto con accesso alla rete. L’eseguibile A+B riporta 0.8.0. Avviato con `tui` in pseudoterminale, stato separato e file in `sub`. **Simulati** i file di prova, la digitazione e Ctrl+Y sulla richiesta media-text.file di ciascun file. **Eseguiti** selezione del motore, consenso nella TUI, decodifica, inferenza e visualizzazione. Nessun allegato inviato alla chat.

| Comando nella TUI | Riscontro sullo schermo | Giri riusciti |
|---|---|---:|
| `/media-text --engine vision "sub/p01.png"` | Anteprima con «POLIZIA MUNICIPALE» e invito ad allegare | 5/5 |
| `/media-text --engine vision "sub/two.png"` | Anteprima con «Officina» e invito ad allegare | 5/5 |
| `/media-text --engine vision "sub/white.png"` | Risposta vuota o marcatore assente, scelta OCR proposta | 5/5 |
| `/media-text --engine ocr "sub/ordinary photo.png"` | Testo atteso «English text for the project» | 20/20 |

**Eseguita** la misura dal consenso alla rilettura dello schermo, compresa l’attesa di stabilizzazione della sonda. Visione 6,45–12,25 s, OCR 5,81–6,42 s, mediana OCR 6,12 s. Nessun timeout nella serie. Le prime sonde hanno inviato un comando troppo presto e letto una vecchia anteprima. Ripetuta la serie vision dall’inizio aspettando il ritorno del compositore e controllando il risultato più recente. **Non eseguita** una valutazione completa della fedeltà del testo. Il test sorgente storico con censimento CIM diretto dopo OCR è distinto da questa misura.

**2. Eseguita** la rimozione della firma stock prima di postject in `scripts/build-binary.ts`. Esaminati i passaggi in `release.yml` e `desktop.yml`. Su x64 includono nella firma anche il binario Skia da copiare nel pacchetto. Il desktop ARM64 riprende la SEA già costruita e firma da x64. La catena prevede `signtool verify /pa`. **Eseguita** l’ispezione con Get-AuthenticodeSignature sul PC e nei job CI. Esito NotSigned. **Non eseguite** la firma DigiCert e la verifica positiva del firmatario finale. Mancano binari firmati con il nuovo runtime e l’intero progetto desktop in questo checkout. I job PR non ricevono segreti di firma. La #658 resta in bozza.

**3. Eseguiti** i job SEA su [Windows ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50766516637/job/156658625739) e [x64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50766516637/job/156658625705). Entrambi verdi. Verificati Machine del PE di eseguibile, ripgrep e binding, avvio e apertura SQLite da `prebuilds/win32-arm64.node` o `win32-x64.node`. Solo ARM64 usa ripgrep 16.0.0 con SHA-256 vincolato, perché 14.1.1 non offre l’archivio nativo. **Simulato** l’input al consumer sul runner ARM64 reale. Risponde ask-human, richiede Windows x64 e propone `--engine ocr` prima del decoder. **Non eseguita** la TUI ARM64 interattiva.

**Eseguita** la riproduzione iniziale su main. Due casi rossi su tre in `scripts/windows-sea.test.ts`, target assente e messaggio generico. Dopo la correzione 5/5 con bundle-targets. Il [primo giro CI](https://github.com/Edo771977/Atomic-Agent/actions/runs/50761211793) ha caricato il modulo Archive di PowerShell 7 in Windows PowerShell. Usata la stessa shell del desktop. Nel [secondo](https://github.com/Edo771977/Atomic-Agent/actions/runs/50761884247) SQLite funzionava, ma doctor ha restituito 1 perché manca il server. Il job verifica ora il binding e accetta come unico errore offline quel preciso messaggio sull’endpoint predefinito.

**Eseguite** la [suite Linux](https://github.com/Edo771977/Atomic-Agent/actions/runs/50762562737/job/156645447820) a `958be6dd07` e la riproduzione locale dei tre errori in acp-registry-manifest, npm-packaging e release-matrix. L’aggiunta del target alla matrice pubblica dichiarava una distribuzione inesistente. Aggiunto un quarto caso rosso. Ora SEA_TARGETS comprende la build ARM64, BUNDLE_TARGETS conserva le cinque distribuzioni pubbliche. Test esistenti invariati. Dopo la correzione 26/26 su sei file e tipi degli script verdi. Entrambe le SEA verdi anche a `79a8f2f61f`.

**4. Eseguita** la verifica dei pin. SEA Windows in release e desktop, confezionamento desktop Windows, test applicativi Windows e windows-usage-repeated usano 26.15.1. La matrice CLI di release produce x64, il desktop ha il job nativo ARM64. Scoop e winget elaborano manifest di release esistenti su 25.7. La sonda LPAC manuale resta a 25.9.0. Linux, macOS, engines e requisiti dei sorgenti invariati. Nessuna dipendenza di produzione aggiunta. La guida della #658 chiarisce che non serve installare Node per la visione nel pacchetto Windows x64.

## B · [#661](https://github.com/Edo771977/Atomic-Agent/pull/661) indipendente da A

**Eseguita** la revisione dei chiamanti. `src/native/windows-process.ts` usa un elenco chiuso di firme e conserva solo i collegamenti alle API. Senza node:ffi si eseguono i comandi preesistenti. Se una chiamata fallisce, anche per ERROR_ACCESS_DENIED, la prova rimane sconosciuta. Una seconda lettura CIM potrebbe unire generazioni diverse del PID. Nessuna estensione dei 3 s e nessun nuovo permesso. Restano le decisioni dei chiamanti in caso di identità incerta, inclusa la mancata trasmissione delle credenziali.

| Campo | Prima | Con FFI e criterio |
|---|---|---|
| PID | Filtro CIM o Get-Process per PID | Intero positivo DWORD, OpenProcess con PROCESS_QUERY_LIMITED_INFORMATION. Stesso handle fino a CloseHandle in finally. |
| Nascita | Millisecondi Unix UTC | GetProcessTimes, FILETIME convertito con interi. Nessuna tolleranza aggiunta su Windows. Una nascita diversa rifiuta il riuso. |
| Nome core | ProcessName in minuscolo | Nome di base da QueryFullProcessImageNameW, senza .exe e in minuscolo. Il lettore di sola nascita continua a restituire solo i millisecondi. |
| Percorso motore | ExecutablePath assoluto | Percorso Win32 completo sullo stesso handle. Invariati riconoscimento del motore, directory registrata, percorsi canonici e rilocazione. |
| Genitore | ParentProcessId nella tabella Win32_Process | NtQuerySystemInformation, classe 5. Una fotografia di PID, PPID e nascita evita un secondo accesso per ogni processo protetto o già terminato. Prefisso a 64 bit, limiti e offset controllati. Tabella incompleta indeterminata. |
| Nascita sandbox | DMTF UTC a microsecondi convertito in FILETIME | Troncata solo la settima cifra. Invariati controlli su antenati riusati, cicli, PID 0 e appartenenza al Job Object. |
| Porta | PID in ascolto e proprietario unico quando richiesto | GetExtendedTcpTable IPv4 e IPv6, porta in ordine di rete, inclusi indirizzi wildcard. Due righe dello stesso PID sono compatibili. Proprietari diversi o famiglia illeggibile non autorizzano credenziali. |
| Autorizzazione | Registro, dati, ruolo, PID, istante e seconda lettura | Invariato managed-listener-identity. Nessuna autorizzazione memorizzata. |

**Limite di equivalenza.** In `judgeEnginePid` una nascita coincidente resta sufficiente dopo il controllo del nome del motore, anche se l’aggiornamento ne ha spostato il file. Un eseguibile estraneo viene respinto. Imporre sempre l’uguaglianza letterale di due percorsi validi cambierebbe la regola di main. Il lock app usa macchina e avvio del sistema, window.ts seleziona titoli di finestre. Nessuno dei due effettua la verifica PID/nascita qui trattata. La visione mantiene la verifica specifica di listener, peer connesso, blocco del file e Job Object privato.

### Prove e mutazioni

**Simulate** su main 9 prove rosse e una verde per il ripiego. Dopo la modifica 11/11 verdi. Coperti riuso PID, immagine estranea, accesso negato, chiusura su eccezione, processo terminato, tabelle incomplete, genitore, doppio stack e ripiego. Accettati percorsi di esempio in sottocartelle, spazi, alias 8.3, nome di link e volumi D, E e F. La fixture verifica la conservazione del percorso. **Eseguiti** in aggiunta 20 avvii attraverso una junction e 20 con il percorso 8.3 della cartella superiore in un progetto annidato con spazi. Corrispondenza canonica dell’immagine, nascita coincidente accettata e scarto di 1 ms respinto. **Non eseguiti** la risoluzione su un secondo volume fisico e il symlink reale di directory, creazione rifiutata con EPERM. **Eseguiti** gli otto file mirati su 25.7.0 e 26.15.1, 114 passati per versione e un caso Linux inapplicabile su Windows. Nessun test esistente disabilitato o messo in quarantena.

**Eseguita** sul [primo ramo combinato](https://github.com/Edo771977/Atomic-Agent/actions/runs/50763577334/job/156648682186) la riproduzione di due errori di runtime-tool-boundary. La CLI autorizzata tornava con codice 0 ma l’avviso sperimentale FFI contaminava stderr. Rimaneva anche il caso instabile di engine-owned-child. **Simulata** la regressione dell’avviso prima della correzione, 1 rosso su 12. Dopo la correzione 12/12 su 25.7 e 26.15.1. Solo durante il primo caricamento sincrono viene filtrato il testo esatto dell’avviso sperimentale FFI. Il gestore viene ripristinato anche su eccezione. Gli altri avvisi e `--trace-warnings` restano visibili. **Eseguiti** con B finale 20 giri delle due prove CLI di consenso, indiretta e distaccata, e della sonda del listener. 60/60 verdi. Conferme programmate **simulate**.

**Simulate** sei mutazioni indipendenti nella copia locale, tutte rilevate. Numero di casi rossi sui dieci della prima serie verde.

| Mutazione | Rossi |
|---|---:|
| Ignorare la nascita | 1 |
| Sostituire il percorso con uno fisso | 4 |
| Omettere CloseHandle | 4 |
| Ripiegare su CIM dopo OpenProcess negato | 1 |
| Portare 3000 a 3001 ms | 1 |
| Dichiarare il primo parametro di QueryFullProcessImageNameW come uint32 | 3 |

**Eseguite** 20 ripetizioni su Windows x64 26.15.1 con `ATOMIC_AGENT_WINDOWS_PROCESS_E2E=1`, `windows-process-host.test.ts` e `core-process-identity-windows.test.ts`. 60/60 controlli su socket loopback, PID, genitore, inizio e nome reali. **Eseguita** anche la prova con Node 25.7.0 senza FFI, identità CIM non disponibile dopo 3.032 ms.

| Misura eseguita sul PC lento | Campioni | Mediana |
|---|---:|---:|
| CIM autonomo sul PID della sonda, completato | 5 | 18.698 ms |
| Sonda CIM del motore, tutti scaduti | 5 | 3.022,73 ms |
| Stesso PID del processo di prova via handle | 20 | 0,18 ms |
| Tabella WMI con limite originale, tutti scaduti | 5 | 15.014,77 ms |
| Tabella nativa completa | 20 | 1.037,38 ms |

Le misure fermate dal timeout indicano l’attesa prima del rifiuto. Il cronometro CIM autonomo non cambia il budget applicativo.

### Chat e stabilità

**Eseguite** sul PC GPU due serie di 20 turni ciascuna da `node dist/cli/index.js` e poi da `atomic-agent.exe` A+B. Provider gestito, stato temporaneo, stessa installazione del motore, `run --json --ephemeral --allowed-tools reply`, un messaggio per riga. **Simulati** i quesiti di aritmetica. In entrambe le serie 20/20 messaggi finali per eseguibile, nessun 401 e codice 0. Nella prima, in italiano, la risposta non conteneva la cifra richiesta. Nella seconda, in inglese, 20/20 risposte «7» per eseguibile. Avvisi di riparazione del formato e un evento di errore intermedio nel pacchetto nella seconda serie. Nessuna chiave osservata nei flussi della CLI.

**Eseguita** una nuova serie in inglese sulle due build finali. Venti messaggi finali per ciascuna, codice 0, nessun 401 e nessuna chiave osservata nei flussi. Dai sorgenti 18 risposte costituite dalla sola cifra 7, due espressioni errate e un evento intermedio di errore. Dal pacchetto 16 risposte con la sola cifra, due con il risultato corretto in una frase e due con 8. Il conteggio 20/20 misura il completamento della chat e l’autenticazione, non la precisione della risposta.

**Eseguita** separatamente la prima prova sidecar con venti sessioni e tetto di due passi. 17 risposte ordinarie, un limite di passi e due sessioni annullate. Nessun 401 riscontrato. Riletta una sessione, senza conferma del valore della risposta. **Eseguita** una sonda con un valore sentinella nell’ambiente isolato del sidecar, ping, start_session e shutdown. Nessuna corrispondenza nei 75 elementi fra risposte, diagnostica e file di stato. **Non eseguito** un audit esaustivo di ogni archivio.

**Eseguiti** sul PC reale con Node 26.15.1 i quattro file con questo comando. Le prove del lettore core sono **simulate** e il motore nel test dei figli usa un processo reale e un server di prova.

```text
node node_modules/vitest/vitest.mjs run src/sandbox/tool-windows-job.test.ts src/sandbox/tool-runner-windows-cost.test.ts src/local-llm/server/engine-owned-child.test.ts src/local-llm/core/core-process-identity.test.ts --maxWorkers=1
```

Su main 24/28. Due timeout di 15 s in runWindowsProbe, registrazione senza istante di nascita e porta ancora occupata dopo l’arresto. Con B i primi due giri hanno rivelato anche cinque errori del caricatore TypeScript, che risolveva soltanto i file nella cartella sandbox. Aggiunto alla risoluzione il solo modulo condiviso. L’errore è scomparso.
**Eseguiti** dopo la correzione 20 giri consecutivi (3–22), ciascuno con 25 casi verdi su 28. Nessun giro interamente verde. I due giri diagnostici precedenti sono esclusi da questo conteggio.

| File | Riscontro dopo la correzione |
|---|---|
| tool-runner-windows-cost | Torna verde anche il censimento reale senza Utility. |
| tool-windows-job | Resta il timeout nella prova di confronto che interroga direttamente Win32_Process come riferimento. |
| engine-owned-child | La registrazione ora ottiene l’istante. Nei primi due casi resta aperta la porta dopo lo stop. Per il primo caso main si fermava prima, sull’istante assente. |
| core-process-identity | Verde con la sonda senza FFI simulata. I due casi del file Windows reale sono misurati separatamente sopra. |

**Non eseguita** una modifica al meccanismo di arresto o ai test instabili. Il percorso di invio delle credenziali è distinto dall’arresto. Non si può attribuire ogni errore di stop alla stessa causa.

## C · Upstream

**Eseguiti** `git fetch upstream main` e `npm run upstream:status`. Nessun nuovo commit dopo `50b410e4e6`. Nessun import.

## D · Ordine di revisione e CI

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sulle tre proposte. Nessun nuovo errore rispetto ai 659 diagnostici ammessi. **Eseguito** `git merge-tree --write-tree` per ogni coppia fra A, B, D e main. Nessun conflitto.

**Eseguita** la lettura di GitHub Actions il 21 dicembre alle 11:23:46, ora di Roma. I link si riferiscono agli SHA indicati. Un aggiornamento del rapporto avvia nuovi controlli su D.

| Ordine proposto | Livello e PR | Ramo e punta | CI GitHub |
|---|---|---|---|
| 1 dopo revisione | [sicurezza] [#661](https://github.com/Edo771977/Atomic-Agent/pull/661), bozza | night58/windows-process, `54f6b88bea` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770234702), 21 SUCCESS, 3 FAILURE e 1 SKIPPED nel totale della PR |
| 2 dopo verifica della firma | [sicurezza] [#658](https://github.com/Edo771977/Atomic-Agent/pull/658), bozza | night57/b-windows, `79a8f2f61f` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50766516637), 26 SUCCESS e 1 SKIPPED nel totale della PR |
| 3 | [doc/test] [#662](https://github.com/Edo771977/Atomic-Agent/pull/662) | night58/report, `924b330814` | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50765171653), 19 SUCCESS nel totale della PR |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), senza livello nel titolo | codex/w301-cloud-favorites, `56ab053911` | 14 SUCCESS e 1 FAILURE su [Windows core](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |

**Eseguiti** con esito verde i job Windows core di [A](https://github.com/Edo771977/Atomic-Agent/actions/runs/50766516637/job/156658625732) e [B](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770234702/job/156670857854), oltre al test Linux completo delle due PR. Prompt regression non è stato eseguito per il filtro del workflow. A ha superato 20/20 job di Test.

**B resta in bozza.** Tre rossi Linux in W10.2. GitHub segnala perdita di comunicazione con il [runner del terzo campione native_tools](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770234702/job/156670858255). Il [verdetto](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770234702/job/156701714136) fallisce per assenza di `w102-native_tools-3.jsonl`. Il [caso skipped, data arrays a 64 KiB](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770234702/job/156701714142) supera invece la soglia 1,20. Rapporti 1,2403, 1,2615 e 1,0337, mediana 1,2403. [Main in CI](https://github.com/Edo771977/Atomic-Agent/actions/runs/50757984763/job/156652928380) è verde a 0,9954.

**Eseguito** il confronto locale isolato, su Windows x64 con Node 25.7.0 e tre processi per lato. **Simulati** provider e dispatch. Stesso fallimento sul codice di main nel checkout del rapporto (mediana 1,4030). B passa in locale a 1,0137. Questi risultati non dimostrano una causa e non sostituiscono il verdetto GitHub. Nessun rilancio dei campioni CI, cambio di soglia o esclusione.

```powershell
$env:ATOMIC_AGENT_W102_COST_GATE = "1"
$env:ATOMIC_AGENT_W102_COST_PATH = "skipped"
node node_modules/vitest/vitest.mjs run src/agent/step/step-main-parity.test.ts -t "64 KiB skipped: .*data arrays"
```

Unico ramo di prova nuovo, `night58/probe-windows` a `e093bf8089`, senza PR e da non unire. Il primo giro a `6c1410fce7` precede la separazione delle matrici e la correzione di stderr. Il secondo usa le punte di A e B indicate sopra. La [prova congiunta](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770228123) aggiunge ai job di A la sonda reale FFI su entrambe le architetture. Verdi [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770228123/job/156670833862), [x64](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770228123/job/156670834107) e [diagnosi del runner](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770228123/job/156670833462). Il [gate Windows core](https://github.com/Edo771977/Atomic-Agent/actions/runs/50770228123/job/156670833921) è verde. Superati anche i due casi di consenso CLI e il controllo del figlio gestito. La suite core è la selezione del repository. **Non eseguita** una certificazione dell’intera suite Windows senza filtri. W10.2 mantiene le mediane di tre misure. Nessuna modifica alle esclusioni o al consenso.
