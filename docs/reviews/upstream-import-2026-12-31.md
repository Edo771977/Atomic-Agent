# Notte 27 — prove Linux di media-text e instabilità della CI

Status: review
Owner: docs/reviews/

Prove del **14 dicembre 2026**, ora di Roma. Il nome del rapporto segue
la data di consegna richiesta. **Eseguiti** fetch del fork, riscontro
GitHub e verifica locale con `git merge-base --is-ancestor`. Main è
`133713554cc170326c4f314d88edf025d9a37e86` ([#599](https://github.com/Edo771977/Atomic-Agent/pull/599)).
Il primo genitore è `e4d73a79cf9b92b8b1a4eb08bc242bfdb8ebd4de`
([#598](https://github.com/Edo771977/Atomic-Agent/pull/598)).
Un solo ramo di consegna da main, senza modifiche al runtime, ai valori
predefiniti, ai workflow o alle PR aperte. Nessuna unione.

## A. Media-text

**Eseguita** la chiamata completa a `runMediaText` su file e processi reali
in Linux x86_64, Debian 12, kernel 6.6.87.2-microsoft-standard-WSL2.
Installazioni limitate al container Docker, senza volumi dell’host.
**Simulati** risposta umana al gate, session store e invio dell’allegato.
Il modello più piccolo del [catalogo](../../src/tools/audio/whisper-models.ts)
è stato prelevato manualmente dalla sorgente indicata, prima delle prove.
Verificati 77.691.713 byte e SHA-256. Container scollegato dalla rete con
la sola interfaccia di loopback. Le prove non installano componenti.

**Esito principale.** L’OCR passa in entrambe le configurazioni. Il parlato
inglese rispetta la tolleranza. **Il parlato italiano fallisce il criterio
di qualità in 20 giri su 20**. Il motore invocato direttamente riproduce
l’errore. Nessuna correzione di produzione giustificata da queste prove.

| Prova eseguita | Giri | Riconoscimento | p50 ms | p95 ms | Ulteriori annullamenti |
|---|---:|---|---:|---:|---:|
| WAV italiano | 20 | WER 70% in ciascun giro | 1.578 | 1.712 | 20/20 |
| WAV inglese | 20 | WER 0% in ciascun giro | 1.395 | 1.513 | 20/20 |
| PNG e JPEG con ita+eng | 20 coppie | 40/40 esatti | 586 | 626 | 20/20 JPEG |
| PNG e JPEG con eng | 20 coppie | 40/40 esatti | 541 | 571 | 20/20 JPEG |

Percentili al rango superiore delle durate dell’intera chiamata, dalla
richiesta alla pulizia. Esclusi generazione, prove annullate e strace.
I due WAV sono sintetizzati in ogni giro con eSpeak NG a 145 parole/minuto.
I riferimenti sono due frasi fisse. I giri misurano la ripetibilità e non
stimano la qualità generale su parlanti diversi.

### Audio e allegato

**Eseguito** il [test Linux](../../src/tools/os/media-text/media-text-linux.test.ts)
con i tre valori indicati nella [guida ai test](../../src/tools/os/media-text/README.md).
La WER divide la distanza di Levenshtein sulle parole per il numero di parole
del riferimento. Normalizzazione NFC, minuscole, sequenze di lettere e cifre.
Limite fissato prima della prova al 30% per frase. Il controllo di qualità
registra il fallimento senza impedire le altre misure.

- Italiano, 4,348 s. «Buongiorno a tutti oggi parliamo del nostro progetto in italiano».
  Il motore diretto produce «Buon giorno a tutti, vi parliamo verllo stroproggiato di italiano.»
  con lingua automatica e con lingua italiana. Sette operazioni su dieci.
- Inglese, 4,309 s. «Good morning everyone today we are talking about our new project».
  Corrispondenza delle undici parole, anche con lingua inglese esplicita.

Per riprodurre il fallimento su main, generare il WAV con
`espeak-ng -v it -s 145 -w it.wav "Buongiorno a tutti oggi parliamo del nostro progetto in italiano"`,
convertire con ffmpeg in PCM mono 16 kHz a 16 bit ed eseguire
`whisper-cli -m "$ATOMIC_AGENT_WHISPER_MODEL" -f converted-it.wav -l auto -nt -np`.
Ripetere con `-l it`. La prova runtime usa sempre la scelta automatica.

**Eseguita** una seconda serie completa sotto `strace -f -qq -e trace=network`.
Stesse WER e 40/40 arresti verificati. Latenze strumentate p50/p95
7.688/9.355 ms in italiano e 6.501/8.172 ms in inglese. In entrambe le
serie Vitest segna 20 test bilingui falliti per la sola asserzione italiana.
Nessun fetch. Zero chiamate con AF_INET o AF_INET6 nel tracciato.
Ogni trascrizione osserva ffmpeg e whisper-cli. L’annullamento arriva
a metà della durata del riconoscimento appena misurata. Verificati
AbortError, SIGKILL del motore, scomparsa dei PID, assenza di seconda
pubblicazione, cartella di stato vuota e nessun salvataggio.

**Simulato** `/media-text attach` sui 40 risultati reali per serie. Verificati
il verbo del dispatcher, la cornice esterna completa, la ricostruzione
dell’allegato con nonce, provenienza audio, testo e separazione della
richiesta digitata. **Non eseguiti** invio a provider e uso manuale del TUI.

### Immagini e controlli trasversali

**Eseguito** il [test host](../../src/tools/os/media-text/media-text-host.test.ts)
con `ATOMIC_AGENT_MEDIA_TEXT_E2E=1` e, a turno,
`ATOMIC_AGENT_MEDIA_TEXT_OCR_LANGUAGES=ita+eng` ed `eng`. L’inventario
comprende anche osd. Il file italiano è temporaneamente assente nella seconda
serie e ripristinato dopo la prova. La variabile controlla la scelta effettiva
del runtime. Il test disegna due righe bilingui su 1200 × 320 pixel e richiede
uguaglianza dopo normalizzazione di maiuscole e spazi. I primi tre JPEG
includono dati dopo EOI, seconda immagine con APP2 MPF e coda MP4 sintetica.
Nessun file binario aggiunto al repository.

Zero fetch, salvataggi, cartelle private o processi residui rilevati.
L’annullamento verifica il rifiuto della promessa, il segnale di arresto
e la scomparsa del processo. **Eseguito** anche un giro separato sotto
strace per lingua installata, con PNG, JPEG e annullamento. Zero chiamate IP.
La traccia di sistema copre questi giri aggiuntivi. L’isolamento di rete e
il controllo di fetch coprono tutte le chiamate.

Nel primo tentativo strumentato, le 20 prove di annullamento OCR hanno
fallito perché la metà della durata complessiva, comprensiva di inventario
e preparazione, superava il tempo del motore già in esecuzione. Il test ora
cronometra il solo processo di riconoscimento per programmare l’annullamento.
Nessun timeout o assert allentato.

**Eseguiti** inoltre su main i 63 casi host preesistenti con entrambi i flag
attivi. Il WAV originario è silenzioso. Le prove di download sintetico usano
un server locale separato e sono escluse dal conteggio della rete dei motori.
**Simulati** 203 casi verdi su consumer, runtime e orchestratore TUI.
Coprono anche il sentinel in risultati, avvisi, richieste, payload sidecar,
trace, cronologia e log. Con i flag spenti gli 83 casi host sono inattivi.
**Simulate** quattro mutazioni indipendenti in copie temporanee, quattro
uccise. Rimozione della marcatura non fidata (7 fallimenti), mascheramento
omesso (3), consenso immagini omesso (15), sola lingua inglese (12).

### Versioni e SHA-256 rilevati sull’host Linux

Compilazione di [whisper.cpp v1.8.2](https://github.com/ggml-org/whisper.cpp/tree/4979e04f5dcaccb36057e059bbaed8a2f5288315)
dal commit `4979e04f5dcaccb36057e059bbaed8a2f5288315`, CMake Release,
`BUILD_SHARED_LIBS=OFF`, target whisper-cli. Dipendenze JS da `npm ci`.
Le impronte sotto sono dei file installati. Per i dati vocali è riportato
il digest della lista SHA-256 dei file ordinati per percorso assoluto.

| Componente | Versione | SHA-256 |
|---|---|---|
| ffmpeg | 7:5.1.9-0+deb12u1 | `0dafc1360bb07743f76abeb1e4ae16b0aaa1331e9041a0e8d6a8524111dc0cbb` |
| whisper-cli | 1.8.2 | `5c548485a7ff7f9a66c78fedcf6d9639253180a5ac685c5c1810161cc8fe7367` |
| Pesi locali | catalogo di main | `be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21` |
| Tesseract | 5.3.0-2 | `1e8c7ce7f27d2d1c902fb648efed443483f2a8fc7b60c48a5d3b61d647a2649e` |
| ita.traineddata | 1:4.1.0-2 | `b8f89e1e785118dac4d51ae042c029a64edb5c3ee42ef73027a6d412748d8827` |
| eng.traineddata | 1:4.1.0-2 | `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2` |
| eSpeak NG | 1.51+dfsg-10+deb12u2 | `0a2f26e328f1dd4cec926987d3dc22bf841879132fd3aa497dd4fcad0d4d77a3` |
| libespeak-ng | 1.51+dfsg-10+deb12u2 | `3f8af2661fb818cc3a77253e13d2bd1ea720c8564a445c9e558e30b83ff8e0c2` |
| espeak-ng-data | 1.51+dfsg-10+deb12u2 | `fc8b6963ee4ed7bdbba65d9c273787a9de298c0a9878aee99d1011073e400fc2` |
| DejaVu Sans | 2.37-6 | `abdc775b21b1bc470d50c97e790d276f2054b7504e56e5bd3e64f48d68582322` |
| Canvas Linux x64 | 0.1.99 | `6a70256f93e9b7b759d0ff6781d9ecc4ddd6e253ee4f9a062e9ed1f76fefd9c8` |
| Node media e costo | 26.13.1 | `d931c649850ffa7155b8ceffb400dc916ef325866e509cc52ae36e33e8fbb9a9` |
| Node costo | 25.7.0 | `d62dc338bb6eb975e955afa6599a28f4295df23c70862b3c5f6f86ae7dcba37b` |
| Node sandbox | 25.9.0 | `7fd113446e9171a28885227b3c275ff965b2fd1f45ccf1fb3a1c20308f34e627` |
| Bubblewrap | 0.8.0-2+deb12u1 | `85580dd52ed366ece8844e90fa75ac7c4de8802963071344e123221fb9f6f11e` |
| Git | 1:2.39.5-0+deb12u3 | `2540879925a6881e3877ff7e3330746ba3027b04edf16a3a12dccd1644c4f32d` |
| strace | 6.1-0.1 | `aebaf212ce84a12208c5fa25f08c892029e6f6949b778da55e071ac145404a1e` |
| CMake | 3.25.1-1 | `bad2e2bae7a1cc2c885d1aa06f19ae91be6684819aaeaf03f89410cf4854ecea` |
| g++ | 12.2.0-14+deb12u1 | `dd91977c184e327710578363ad93ebb175c3a457b6236b874fd3911b7c055c65` |

## B1. Git e Fusion in Bubblewrap

**Eseguiti** 50 giri x86_64 su main, due serie concorrenti da 25 processi
Vitest. **0/50** errori, durata del caso fra 7,609 e 10,026 s, mediana
8,212 s, p95 9,733 s. Container offline, nessun volume host, root in un
namespace utente con procfs privato. Il container esterno ha solo SETFCAP
per la mappatura UID 0 e nessun filtro seccomp Docker. Il filtro del progetto
resta attivo. I tentativi preliminari con procfs in sola lettura o UID del
binario non mappato non raggiungevano l’importazione Git.

```sh
ATOMIC_AGENT_REQUIRE_BWRAP=1 ATOMIC_AGENT_SANDBOX_ALLOW_ROOT=1 \
  unshare -Urmpf --mount-proc node node_modules/vitest/vitest.mjs run --maxWorkers=1 \
  src/sandbox/sandbox-git-integration.test.ts \
  -t "Git and Fusion keep working inside Bubblewrap with late nested and separate metadata"
```

**Eseguiti** cinque giri diagnostici del worker con osservazione degli
eventi dei processi da un preload esterno limitato a Vitest. Le prime sonde
propagate anche ai processi sandboxati fallivano per modulo non visibile.
La sonda finale usa `--execArgv` sul solo worker. Nella
[pipeline di importazione](../../src/tools/fusion/private-git-workspace.ts)
il produttore legge 164 byte e ne emette 280. Il consumatore riceve 280 byte
e ne emette 46. In tutti i cinque giri stdout del produttore segnala
`end` prima di `close`, stdin del consumatore segnala `finish` prima di
`close`, entrambi escono con 0 senza segnale. Da spawn a fine stdout
del produttore passano 71–126 ms. La chiusura del consumatore arriva
entro 220 ms. Nessuna perdita di byte o chiusura anticipata in questi giri.

**Non eseguita** la serie ARM64, manca un host nativo. **Eseguita** la
lettura dei log ARM64 di [#598, primo head](https://github.com/Edo771977/Atomic-Agent/actions/runs/49277925965/job/151612885753)
e [#598, secondo head](https://github.com/Edo771977/Atomic-Agent/actions/runs/49293829236/job/151670059771).
Il padre supera l’assert sul timeout e riceve codice 1 dal worker, che
riporta `Premature close`. È escluso il timeout del padre in quei due log.
I log non individuano quale estremità della pipe si chiuda per prima né
l’eventuale errore iniziale del figlio.

**Eseguita in CI** la fixture sul primo head della #601. Il
[job ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49364472338/job/151920239959)
ha riprodotto `Premature close` nel caso richiesto dopo 6,202 s e nel
caso delle esclusioni globali XDG. Il secondo caso usa un repository Git
ordinario. I metadati separati non sono quindi necessari per osservare
lo stesso messaggio. I quattro casi Git passano su x86_64 sia
[normale](https://github.com/Edo771977/Atomic-Agent/actions/runs/49364472338/job/151920240009)
sia [root](https://github.com/Edo771977/Atomic-Agent/actions/runs/49364472338/job/151920240260).

**Eseguito** un conteggio retrospettivo dei primi 50 run restituiti
dall’API di `sandbox-bubblewrap.yml` per `event=pull_request` e
`status=completed`, alla rilevazione delle 19:50, con #601 in testa.
Dal 10 al 14 dicembre, 50 SHA diversi. Per ciascun run è stato letto il
log di `bubblewrap (arm64)` del tentativo 1, anche in presenza di rilanci.
Il caso richiesto passa 45 volte e fallisce **5/50 (10%)**. In tutti
e cinque i casi il nome completo nella sezione FAIL del worker è seguito
da `Error: Premature close`. Oltre alla #601 e al primo head di #598,
si vedano [11 dicembre](https://github.com/Edo771977/Atomic-Agent/actions/runs/48891290816/job/150358215364),
[12 dicembre](https://github.com/Edo771977/Atomic-Agent/actions/runs/48948746730/job/150550680118)
e [13 dicembre](https://github.com/Edo771977/Atomic-Agent/actions/runs/49122815174/job/151107761644).
Un sesto job è fallito altrove. Il campione storico comprende la #601
già descritta e non misura la frequenza su un singolo commit ARM64.
La causa resta aperta. Nessuna correzione, nessuna serie dopo una
correzione, nessun retry o cambio di timeout.

## B2. Costo W10.2

**Eseguite** 120 misure Linux dello step da 64 KiB con provider **simulato**.
Un superamento su 60 sul ramo identico, zero su 60 su main. In una prima
serie interrotta anche main ha superato la soglia, una volta su 32 esiti
completi. Il controllo A/A **simulato** ha dato zero superamenti su 30.
La [proposta con distribuzioni e sensibilità](../plans/w10-2-cost-stability-2026-12-14.md)
raccomanda di sperimentare tre processi indipendenti a soglia invariata.
La scelta spetta al proprietario.

## C. Upstream e ledger

**Eseguiti** `npm run --silent upstream:status -- --upstream-ref upstream/main`
e `npm run --silent upstream:status`, che effettua il fetch reale prima
del secondo confronto. Dopo un’interruzione dell’ambiente è stato completato
di nuovo il secondo comando. Entrambi i JSON hanno SHA-256
`fba07a4ee12dac942d542088805f0d6c94ce8525651e0f9fa8ec65c0a09e8ce0`.
Upstream invariato a `898d119cafc5a4fb3c793fa15f67524debc98ea8`.
119 identici, 21 presenti, 66 puliti, 828 in conflitto. Nessun nuovo
commit, sotto-wave o import. Il [ledger della Notte 27](upstream-import-2026-12-14-night27-ledger.json)
modifica solo lo stato di `#590 / media-text` nel
[ledger della Notte 26](upstream-import-2026-12-14-night26-ledger.json).
Metadati storici, esclusioni #475, consenso persona e nove consumer congelati
restano invariati. Nessun broker.

## D. Controlli e ordine di revisione

**Eseguiti** lint, imports:check e typecheck:tests. Nel percorso
`/night27-check` risultano 659 diagnostici censiti, nessun nuovo errore.
La prima verifica in `/repo` segnala TS2345 nuovo e risolto nello stesso
test. Riprodotto su main pulito con `cd /repo && npm run typecheck:tests`.
La normalizzazione del percorso radice sostituisce anche il valore letterale
`/repo` nella fixture `src/tools/os/git/git-error-result.test.ts:167`.
Nessuna modifica al registro del debito o alla quarantena.

**Eseguiti** anche docs:check, git diff --check e git merge-tree --write-tree
contro main. Nessun conflitto. Non ci sono coppie di PR della notte da
confrontare. La verifica del ledger conta una sola riga diversa.

**Eseguita** la lettura dei check GitHub il 14 dicembre 2026 tra le 19:47 e le 19:51
ora di Roma, dopo il primo push. Il commit che registra questo stato
avvia una nuova serie di controlli, visibile nella scheda della PR.

| Ordine | PR e livello | Stato GitHub osservato |
|---|---|---|
| 1 | [#601](https://github.com/Edo771977/Atomic-Agent/pull/601) **[doc/test]** | Head iniziale `fc398a9391ff`, 9 job riusciti, 5 in corso e ARM64 fallito. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49364472166) e [Bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/49364472338). |
| Fuori sequenza | [#600](https://github.com/Edo771977/Atomic-Agent/pull/600) **[sicurezza]** | `f4c746802247`, 14 job riusciti e [W10.2 skipped](https://github.com/Edo771977/Atomic-Agent/actions/runs/49305301161/job/151708030872) fallito. |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non dichiarato | `56ab053911ca`, 14 job riusciti e [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) fallito. |
