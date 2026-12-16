# Notte 37 — Compatibilità delle lingue e tre letture umane

Status: review
Owner: docs/reviews/

Rilevazioni del 16 dicembre 2026, ora di Roma. Il nome del rapporto continua la sequenza richiesta. **Eseguiti** `git fetch origin main` e tre controlli con `git merge-base --is-ancestor`. La base comune è #624 `6582d59598`, che contiene #623 `bae88452fc` e #625 `19f4b4c128`. Nel [ledger della notte 37](upstream-import-2026-12-16-night37-ledger.json) cambia solo la voce #590 / media-text del [ledger precedente](upstream-import-2026-12-16-night36-ledger.json), inclusi i limiti. I metadati storici restano invariati.

## A. Correzioni della [#626](https://github.com/Edo771977/Atomic-Agent/pull/626)

**Eseguita** la verifica in [whisper.cpp b5454](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp), versione 1.9.5 fissata dal [fork](../../src/tools/audio/whisper-release.ts). In `src/whisper.cpp` la [riga 386](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp#L386) assegna a yue l’ID 99. Le [righe 439–463](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp#L439-L463) e [1636–1646](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp#L1636-L1646) definiscono e spostano i token. Nei modelli multilingue sot vale 50258, il numero di lingue è n_vocab meno 51766 e translate vale 50357 più il numero di lingue meno 98.

[whisper_token_lang, righe 4383–4385](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp#L4383-L4385) somma sot, 1 e lang_id. Il [prompt, righe 7151–7159](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp#L7151-L7159) controlla che il modello sia multilingue, senza confrontare l’ID con il numero delle lingue. Per yue si ottiene 50358, proprio translate con 99 lingue. Con 100 lingue translate diventa 50359. **Non eseguita** una prova di traduzione. La collisione è certa, il testo risultante non è prevedibile dal solo token.

Il [caricatore, righe 1506–1522](https://github.com/ggml-org/whisper.cpp/blob/b5454/src/whisper.cpp#L1506-L1522) legge magic e poi n_vocab. La #626 legge otto byte dal modello installato, magic GGML `6c 6d 67 67` e int32 little-endian. 51864 identifica l’inglese, 51865 e 51866 i vocabolari multilingue ammessi. Per lingue esplicite diverse da en una lettura incerta rimanda alla persona. Per yue occorrono sia l’ID risolto di catalogo large-v3-turbo sia 51866, verificato prima e dopo il consenso. Il nome libero non vale come ID. Resta una finestra di sostituzione fra controllo e apertura nel motore. L’intestazione non autentica i pesi.

Al primo uso it segue la doppia conferma ordinaria con origine autorizzata, limite di 512 MiB e verifica SHA-256. Per yue il modello predefinito base non genera alcuna richiesta. Auto resta invariato. Per le immagini nn suggerisce il norvegese generale `nor` del [catalogo Tesseract](https://tesseract-ocr.github.io/tessdoc/Data-Files-in-different-versions.html), senza garanzia specifica per Nynorsk. Per haw, ln, ha, ba, sn, so e mg manca un pacchetto dedicato e si usa il messaggio generico.

**Simulate** su Windows sul solo consumer prima del codice, 17 rosse e 328 verdi su main. Dopo la correzione 345 verdi su Windows e Linux. Coperti consenso negato, primo uso, modelli da 99 e 100 lingue, nome ingannevole, file corto o illeggibile, cambio al consenso, suggerimenti, mascheramento, sottocartelle, spazi, collegamenti, nomi 8.3 e unità D. **Simulate** nove mutazioni singole su Linux. Rimuovere ID, controllo preventivo, secondo controllo, magic o filtro inglese causa rispettivamente 1, 1, 1, 1 e 4 fallimenti. Rifiutare il download esplicito o omettere il relativo consenso ne causa 2 e 7. Togliere il suggerimento nn o il rifiuto haw ne causa 1 ciascuno.

**Eseguita** su Windows reale la selezione `node node_modules/vitest/vitest.mjs run media-text whisper-args whisper-models whisper-binary`, 522 verdi incluse le simulazioni. **Non eseguiti** nella selezione 243 casi vincolati all’host. **Eseguita** la riproduzione nel sandbox Windows con lo stesso comando. In `src/runtime/media-text-turn.test.ts` il caso `holds an otherwise automatic shell call` che esegue git --version scade a 15000 ms sia sulla #626 sia sulla base main con il solo test di misura aggiunto. Sull’host Windows passa senza interventi.

## B. Letture umane

**Eseguito** il prelievo da [Google FLEURS](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data) di Conneau e altri, partizione test, [licenza CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) per tutte e tre le registrazioni. Per ciascuna lingua è stata scelta la prima lettura nell’ordine dell’archivio con durata dichiarata fra 10 e 30 s, prima della trascrizione. I link ai testi puntano al TSV, colonna 2 per il nome e 3 per il riferimento originale. Nessun audio nel repository.

- [Italiano](https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/it_it/audio/test.tar.gz) · `test/10000151032537989529.wav` · 11,52 s · CC BY 4.0 · [riferimento](https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/it_it/test.tsv)
  - SHA-256 originale `65e5fc8ce454bf33767fb2aa2f85f7c1b4409ec55579c79824a325d33480d374`
  - SHA-256 PCM `67d76c6c3e93abcaef1d3c4307f99870fbdecf786b3d6579ef69a09885335a6f`
- [Francese](https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/fr_fr/audio/test.tar.gz) · `test/10043298898524273336.wav` · 10,2 s · CC BY 4.0 · [riferimento](https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/fr_fr/test.tsv)
  - SHA-256 originale `c834367fd212902124bdd0e0f6c1f16b5561af6386600f145e5aec50008b298d`
  - SHA-256 PCM `f76c0a92ca39d2533aa105ac5794b08f004e15a3ff5ba32f4ba4995f45cd22fd`
- [Tedesco](https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/de_de/audio/test.tar.gz) · `test/10004059102127011984.wav` · 17,94 s · CC BY 4.0 · [riferimento](https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/de_de/test.tsv)
  - SHA-256 originale `1603ed8fcea31a7f32f51d137eaa3516d15aca947898b81a136f4a9732f08ad2`
  - SHA-256 PCM `cc46d12f9faf44a694e709c8bcf04028e686e6b4c1deefe3ac6dbd821a970630`

Conversione senza tagli da mono float32 a PCM16, sempre 16 kHz. Per ogni campione, moltiplicazione per 32768, arrotondamento all’intero più vicino con parità in caso di equidistanza e saturazione fra −32768 e 32767. WAV scritto con wave di Python 3.12. **Eseguito** il controllo degli hash sui due sistemi. Usato il modello base da 147.951.465 byte già disponibile, SHA-256 `60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe`. **Non eseguita** la serie small. Nessun peso utilizzabile trovato negli ambienti di prova né autorizzazione precedente verificata. Nessun download di modello.

### Riproduzione

Preparare fuori dal repository i tre WAV come `it.wav`, `fr.wav`, `de.wav` e i riferimenti UTF-8 omonimi con estensione `.txt`. Impostare `ATOMIC_AGENT_MEDIA_TEXT_RECORDINGS_DIR` sulla cartella, `ATOMIC_AGENT_WHISPER_MODEL_IT` sul modello comune, `ATOMIC_AGENT_MEDIA_TEXT_E2E=1` e `ATOMIC_AGENT_MEDIA_TEXT_SPEECH=1`. Avviare `node node_modules/vitest/vitest.mjs run src/tools/os/media-text/media-text-linux.test.ts -t "human speech"`. Il [test](../../src/tools/os/media-text/media-text-linux.test.ts) mantiene separata la serie sintetica della notte 36. La nuova serie non usa audio di progetto né scarica dati.

**Eseguite** le trascrizioni sul codice di main con la sola modifica del test. Consenso **simulato**. Ogni giro alterna l’ordine, verifica argomenti, uscita dei processi, pulizia e zero fetch. Il motore gira con `-np`. Per misurare la lingua rilevata, a ogni auto si affianca una chiamata separata `-l auto -dl` fuori cronometro sul WAV PCM. Il codice lingua è quindi una misura separata dello stesso rilevatore. **Eseguiti** anche 20 giri italiani aggiuntivi su Linux con le correzioni della #626 e il test insieme, tutti verdi, esclusi dalla tabella.

Linux Debian 12 in Docker usa ffmpeg e il motore della notte 36 (build da `4979e04f5dca`, SHA-256 binario `f36f5a51ba2e3512ba583fdd53cc0b24263764242377c98f16880d523187a014`). Windows usa b5454 direttamente sul WAV. Le esecuzioni si sovrappongono fra loro e con altri controlli locali. **Eseguiti** due tentativi preliminari esclusi dai dati. Nel sandbox Windows il controllo della copia privata ha rifiutato le richieste. Su Linux è stato interrotto il primo tentativo per correggere un carattere di controllo nella regex del test. Le serie sono ripartite dal primo giro.

WER su parole in minuscolo dopo NFC, separate dove non ci sono lettere o cifre. CER sui punti di codice delle stesse parole concatenate senza separatori. Entrambi usano la distanza di Levenshtein divisa per la lunghezza di riferimento. Tempi della chiamata al consumer in millisecondi, mediana dei valori 10 e 11 e p90 al rango 18 su 20.

| Sistema e modello | Lingua | Auto rilevata | WER auto / esplicita | CER auto / esplicita | Auto mediana / p90 | Esplicita mediana / p90 |
|---|---|---|---:|---:|---:|---:|
| Linux base | it | it 20/20 | 29,17% / 29,17% | 8,15% / 8,15% | 2726 / 2781 | 1890 / 1941 |
| Linux base | fr | fr 20/20 | 30,0% / 30,0% | 17,58% / 17,58% | 2792 / 2982 | 1841 / 1950 |
| Linux base | de | de 20/20 | 33,33% / 33,33% | 7,69% / 7,69% | 2851 / 2904 | 1925 / 2045 |
| Windows base | it | it 20/20 | 20,83% / 20,83% | 7,41% / 7,41% | 3895 / 4154 | 3358 / 3544 |
| Windows base | fr | fr 20/20 | 30,0% / 30,0% | 17,58% / 17,58% | 4148 / 4485 | 3444 / 3719 |
| Windows base | de | de 20/20 | 33,33% / 33,33% | 7,69% / 7,69% | 3664 / 3942 | 3137 / 3330 |

**Esito delle 240 trascrizioni eseguite.** Nessun errore di lingua nelle 120 verifiche di auto. Per ogni registrazione e sistema gli errori sono rimasti uguali nei 20 giri e nelle due modalità. Il vantaggio misurato è di tempo, con mediane inferiori di 837–952 ms su Linux e 527–704 ms su Windows. La lettura francese ha WER 30% contro il 90,9–118,2% della nota sintetica precedente. Il campione è diverso, quindi la differenza non misura un miglioramento del motore. Venti ripetizioni della stessa lettura non equivalgono a venti parlanti.

## C. Bilancio

Nel [bilancio aggiornato](../plans/phase-balance-2026-12-16.md) il candidato 2 è completo per il perimetro concordato nella #626, ancora da integrare su main. La lingua esplicita non ha migliorato l’accuratezza su questi tre esempi. Il candidato 1 è completo per la versione 1, con valori privati esclusi dall’export e senza interpolazione. Propongo al proprietario il candidato 3, confronto esatto di testo visibile con controllo di unicità ed esclusione dei campi privati. **Non eseguite** prove su nuove funzioni.

## D. Upstream e consegna

**Eseguiti** `npm run upstream:status`, `git fetch upstream main` e di nuovo `npm run upstream:status`. Lo script effettua anche il proprio fetch. Uscite identiche, upstream/main invariato dalla notte 36 a `898d119cafc5a4fb3c793fa15f67524debc98ea8`. Su 1034 patch, 119 identiche, 21 presenti, 66 pulite, 828 in conflitto. Nessun nuovo commit da classificare con il [filtro del fork](../user/fork-scope.md). Nessuna sotto-ondata proposta e nessun import.

**Eseguiti** su entrambi i rami lint, imports:check, typecheck:tests e docs:check. Il primo controllo dei tipi A ha rilevato una dichiarazione Buffer troppo ampia nella fixture, corretta. Nessun errore nuovo sulle 659 diagnostiche censite. Il primo docs:check del rapporto ha segnalato il ledger ancora da scrivere. **Eseguiti** controllo UTF-8, confronto del ledger e `git merge-tree --write-tree` fra le PR e con main senza conflitti. Nessun ramo di prova. **Non eseguita** la suite integrale locale. Nessuna modifica alle prove instabili, alle soglie o ai timeout.

**Eseguita** la lettura delle PR aperte alle 18:45:47 di Roma dopo i due push. Il commit che registra questa fotografia riavvia la CI della #627. Nessun “Premature close” nei log disponibili dei tre job bubblewrap della #626, incluso [ARM64](https://github.com/Edo771977/Atomic-Agent/actions/runs/49861987529/job/153649014564), e del job senza canvas. **Non eseguita** la verifica dei log non ancora disponibili. W10.2 usa la mediana di tre misure.

| Ordine | PR e livello | Head osservato | CI GitHub |
|---|---|---|---|
| 1 | [#626](https://github.com/Edo771977/Atomic-Agent/pull/626) [sicurezza] | `45908c5876` | 10 SUCCESS, 11 IN_PROGRESS |
| 2 | [#627](https://github.com/Edo771977/Atomic-Agent/pull/627) [doc/test] | `23b6de8344` | 21 IN_PROGRESS |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) livello non dichiarato | `56ab053911` | 14 SUCCESS, 1 FAILURE [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |
