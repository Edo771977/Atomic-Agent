# Notte 48 · Seconda misura della trascrizione locale

Status: review
Owner: docs/reviews/

**Il beneficio è confermato per foto e layout. Propongo di qualificare per prima la variante da 4 B su GPU, a 1600 px con marcatore.** La persona sceglie la visione solo per foto di testo e layout. OCR resta il motore predefinito. Nessuna integrazione in questa PR. [Decisione e vincoli della v1](../plans/local-vision-2026-12-19.md).

Rilevazioni del 19 dicembre 2026 a Roma. Il nome del rapporto continua la [sequenza richiesta](upstream-import-2027-01-20.md). **Eseguiti** fetch del fork e `git merge-base --is-ancestor dedddead23 origin/main`. Base `dedddead231b9a8318b90adf33ac94a6c6995839` (#641). Nessuna riga di import cambia nel [ledger](upstream-import-2026-12-19-night47-ledger.json).

## A. Riferimenti e limiti del campione

**Eseguiti** download e verifica degli originali pubblici. [Manifesto delle fonti](../../scripts/vision-probe/sources.csv) con URL, scheda Commons, autore o collezione, licenza, SHA-256 dei byte originali, ritaglio in pixel sinistra/alto/destra/basso esclusi gli ultimi due bordi e trascrizione. I contenuti delle foto non sono redistribuiti come immagini. I [dati per lettura](local-vision-2026-12-19-night48.csv) riportano anche il digest dell’immagine effettivamente usata.

- 21 foto nuove. Nove in italiano, quattro in francese, tre in tedesco, cinque con OCR inglese, compresa un’etichetta mista. Cartelli e insegne p01–15, etichette p16–17, pagine fotografate p18–19, menu p20–21. 179 parole contro 16 nella prima misura. Alcuni esempi coprono una sola regione leggibile. Le targhe fiorentine hanno spesso lo stesso fotografo.
- 13 layout. Undici fixture, quattro pagine a due o tre colonne, due tabelle con intestazione, due moduli, due scontrini e un riquadro a destra. Due scansioni reali di Gallica, brano introduttivo e annuncio con illustrazione, nello stesso fondo. 217 parole complessive.
- Otto negativi. Bianco, nero, sabbia, righe, logo geometrico senza lettere, sfocatura, rumore e paesaggio alpino reale. Sei fixture da 3200 × 480 con date, lotto, prezzi e codici. Altezza nominale delle cifre 6–12 px a 1600. Un solo blocco di testo per pagina, in un solo tassello. Nessun esempio verifica la ricomposizione di righe spezzate.
- **Simulati** gli ingressi generati. Riferimenti digitati separatamente e confrontati dal [generatore](../../scripts/vision-probe/validation-corpus.py) con le celle sorgente in ordine atteso. Tabelle per riga, colonne e riquadro per blocco. Per gli originali, trascrizione manuale e seconda lettura visiva su anteprime e dettagli ingranditi, senza usare i due motori per costruire la verità attesa. Nessun secondo trascrittore umano. In p18 lettura moderna di ſ e V vocalica, in scan1 conservata la divisione di parola a fine riga. L’ambiguità di grafie storiche e prezzi a mano resta un limite.
- Le quattro immagini già note della notte 47 hanno serie `old` e non entrano nelle percentuali indipendenti. Il campione di convenienza non stima l’effetto sulla popolazione generale.

## B. Risultati sui due sistemi

**Eseguite** tre ripetizioni per immagine e variante a temperatura zero con motori reali, anche per le fixture. Per ciascuna coppia Tesseract legge l’originale del banco prima delle varianti. Le due configurazioni GPU in tabella usano la **stessa scheda**. Linux è Ubuntu 24.04 in Docker Desktop senza rete, Windows è nativo. Per CPU, cinque foto (p01, p06, p10, p15, p20) e cinque layout (two, three, table, form, receipt). Confrontare con OCR della stessa riga. Nessuna estrapolazione della CPU all’intero campione.

### Errori per categoria

CER % / WER % come nella [notte 47](upstream-import-2027-01-20.md), somma delle distanze divisa per somma delle lunghezze su tutte le ripetizioni. Minuscole NFC e sequenze alfanumeriche, senza punteggiatura. Una virgola decimale o una tabella mal formattata possono quindi sfuggire. Una ripetizione non aggiunge una nuova immagine indipendente. Il marcatore esatto è valutato come risposta vuota. Trattino per variante non eseguita o denominatore nullo.

| Sistema | Coppia | Categoria | OCR | Base | Marcatore | Colonne |
|---|---|---|---|---|---|---|
| Linux | 2 B GPU | Foto | 54,0 / 72,6 | 0,8 / 2,8 | 4,0 / 5,6 | — |
| Linux | 2 B GPU | Layout | 21,4 / 24,9 | 6,3 / 7,4 | 6,3 / 7,4 | 6,3 / 7,4 |
| Linux | 2 B GPU | Piccolo | 0,0 / 0,0 | 0,0 / 0,0 | 0,0 / 0,0 | — |
| Linux | 4 B GPU | Foto | 54,0 / 72,6 | 0,7 / 2,8 | 0,8 / 3,4 | — |
| Linux | 4 B GPU | Layout | 21,4 / 24,9 | 0,1 / 0,5 | 0,1 / 0,5 | 5,6 / 8,8 |
| Linux | 4 B GPU | Piccolo | 0,0 / 0,0 | 0,0 / 0,0 | 0,0 / 0,0 | — |
| Linux | 2 B CPU | Foto | 27,6 / 59,1 | 0,0 / 0,0 | 4,5 / 4,5 | — |
| Linux | 2 B CPU | Layout | 36,3 / 40,0 | 26,5 / 25,5 | 26,5 / 25,5 | 26,5 / 25,5 |
| Windows | 2 B GPU | Foto | 53,6 / 67,0 | 0,7 / 2,8 | 5,4 / 7,3 | — |
| Windows | 2 B GPU | Layout | 21,5 / 25,3 | 6,3 / 7,4 | 6,3 / 7,4 | 6,3 / 7,4 |
| Windows | 2 B GPU | Piccolo | 0,0 / 0,0 | 0,0 / 0,0 | 0,0 / 0,0 | — |
| Windows | 4 B GPU | Foto | 53,6 / 67,0 | 0,8 / 3,4 | 1,6 / 3,4 | — |
| Windows | 4 B GPU | Layout | 21,5 / 25,3 | 0,1 / 0,5 | 0,1 / 0,5 | 5,6 / 8,8 |
| Windows | 4 B GPU | Piccolo | 0,0 / 0,0 | 0,0 / 0,0 | 0,0 / 0,0 | — |
| Windows | 2 B CPU | Foto | 29,7 / 54,5 | 0,0 / 0,0 | 4,5 / 4,5 | — |
| Windows | 2 B CPU | Layout | 36,7 / 41,8 | 26,5 / 25,5 | 26,5 / 25,5 | 26,5 / 25,5 |

Per il 4 B con marcatore, su entrambi i sistemi il WER delle foto scende al 3,4% e quello dei layout allo 0,5%. Sulle foto migliora rispetto a OCR in 17 casi su 21 e pareggia negli altri quattro. Restano errori sul frontespizio storico p18 e sul menu p21 con prezzi scritti a mano. Il brano scan1 pesa 65 parole e mantiene un errore. Sulle tabelle e sulle ricevute sintetiche il risultato favorevole non certifica l’associazione fra importo e voce su moduli reali. Il 4 B con marcatore migliora 8 layout su Linux e 9 su Windows, a parità negli altri. Il 2 B con marcatore migliora comunque il WER aggregato in entrambe le categorie, ma peggiora una pagina di layout rispetto a OCR su ciascun sistema e perde terreno sulle foto rispetto al proprio prompt base.

### Immagini senza testo

Casi problematici su 24 per coppia, almeno una parola extra oppure risposta incompleta. Il filtro rimanda alla persona se Tesseract restituisce zero caratteri dopo trim e la visione meno di tre parole normalizzate. Lo applico a posteriori alla stessa lettura. I falsi negativi sono rinvii o risposte vuote su 120 letture con testo, incluse le sei fixture piccole. Il marcatore vale solo come risposta intera. Un troncamento resta un insuccesso anche se si decide di non mostrare nulla.

| Sistema | Modello | OCR extra | Base | Base + filtro | Marcatore | Entrambe | Falsi negativi base+filtro / marcatore / entrambe |
|---|---|---|---|---|---|---|---|
| Linux | 2 B GPU | 0 | 21 | 9 | 0 | 0 | 3 / 0 / 3 |
| Linux | 4 B GPU | 0 | 3 | 0 | 0 | 0 | 3 / 0 / 3 |
| Windows | 2 B GPU | 0 | 21 | 9 | 0 | 0 | 3 / 0 / 3 |
| Windows | 4 B GPU | 0 | 3 | 0 | 0 | 0 | 3 / 0 / 3 |

Il marcatore riconosce 24 negativi su 24 per ciascuna coppia GPU. Sul 4 B il solo prompt base inventa cifre sulla sfocatura. Il 2 B arriva al limite sui controlli più poveri di informazione. Il filtro isolato rimanda anche la lettura corretta di «Fiaschetteria» (p04). Conviene mostrare il dubbio alla persona conservando la possibilità di verifica. Sul sottoinsieme CPU nessun falso negativo in 30 letture con testo per sistema e variante. Negativi su CPU non eseguiti. Sul vecchio rettangolo blu, il 2 B base riproduce il digest della risposta con 100 su entrambi i sistemi, il 4 B base non produce parole. Con marcatore entrambi riconoscono l’assenza di testo.

### Testo piccolo e costi delle alternative

1600 (base), 2048 o due tasselli contigui da 1600 × 480 senza riduzione, da sinistra a destra. Tempi di entrambi i tasselli sommati nella stessa scadenza. Nessun filtro sul tassello privo di testo. VRAM in MiB dell’intera scheda. Nella colonna avviso, veri positivi / avvisi / letture numericamente errate, poi precisione % / richiamo %.

| Sistema | Modello | Variante | CER / WER | Cifre errate / 18 | ms med / max | VRAM MiB | Avviso |
|---|---|---|---|---|---|---|---|
| Linux | 2 B GPU | base | 0,0 / 0,0 | 0 | 188 / 254 | 5932 | 0/0/0 · — / — |
| Linux | 2 B GPU | 2048 | 0,0 / 0,0 | 0 | 236 / 331 | 5932 | 0/0/0 · — / — |
| Linux | 2 B GPU | tiles | 52,5 / 57,1 | 18 | 466 / 688 | 5932 | 18/18/18 · 100,0 / 100,0 |
| Linux | 4 B GPU | base | 0,0 / 0,0 | 0 | 210 / 275 | 7277 | 0/0/0 · — / — |
| Linux | 4 B GPU | 2048 | 0,0 / 0,0 | 0 | 274 / 403 | 7277 | 0/0/0 · — / — |
| Linux | 4 B GPU | tiles | 0,0 / 0,0 | 0 | 519 / 706 | 7277 | 0/0/0 · — / — |
| Windows | 2 B GPU | base | 0,0 / 0,0 | 0 | 180 / 281 | 5824 | 0/0/0 · — / — |
| Windows | 2 B GPU | 2048 | 0,0 / 0,0 | 0 | 266 / 359 | 5824 | 0/0/0 · — / — |
| Windows | 2 B GPU | tiles | 52,5 / 57,1 | 18 | 492 / 609 | 5824 | 18/18/18 · 100,0 / 100,0 |
| Windows | 4 B GPU | base | 0,0 / 0,0 | 0 | 234 / 297 | 7423 | 0/0/0 · — / — |
| Windows | 4 B GPU | 2048 | 0,0 / 0,0 | 0 | 297 / 360 | 7423 | 0/0/0 · — / — |
| Windows | 4 B GPU | tiles | 0,0 / 0,0 | 0 | 516 / 625 | 7423 | 0/0/0 · — / — |

Nessun errore numerico sui sei nuovi originali ridotti a 1600 o 2048. Il ritaglio in due col 2 B aggiunge token e cambia la sequenza numerica anche senza perdere parole. La metà bianca introduce un rischio aggiuntivo. Sul vecchio `tiny` la lettura base del 2 B riproduce invece gli stessi hash della notte 47 (2028 → 2023, 415 → 455). A 2048 il 2 B recupera tutte le parole su entrambi i sistemi. Il singolo recupero non basta a giustificare il costo sistematico né a dichiarare sicura la riduzione. Anche il 4 B sbaglia cifre su quel controllo con base e marcatore. A 2048 recupera le cifre, con un errore di parola residuo. In caso di testo minuto proporre un ritaglio manuale prima di riprovare.

### Avviso sulle cifre

Confronto delle liste ordinate di sequenze di cifre, con ripetizioni e zeri iniziali. Un avviso per lettura se visione e OCR divergono. Un vero errore se visione e riferimento divergono. La prova senza avviso usa identico testo e lascia tutti gli errori senza segnalazione. Con avviso non viene modificato alcun carattere. Stessa notazione della tabella precedente. Base e marcatore su tutti gli ingressi con testo della coppia, colonne solo sui layout.

| Sistema | Modello | Base | Marcatore | Colonne sui layout |
|---|---|---|---|---|
| Linux | 2 B GPU | 3/33/3 · 9,1 / 100,0 | 3/33/3 · 9,1 / 100,0 | 0/9/0 · 0,0 / — |
| Linux | 4 B GPU | 3/33/3 · 9,1 / 100,0 | 3/33/3 · 9,1 / 100,0 | 6/9/6 · 66,7 / 100,0 |
| Linux | 2 B CPU | 0/9/0 · 0,0 / — | 0/9/0 · 0,0 / — | 0/3/0 · 0,0 / — |
| Windows | 2 B GPU | 3/33/3 · 9,1 / 100,0 | 3/33/3 · 9,1 / 100,0 | 0/9/0 · 0,0 / — |
| Windows | 4 B GPU | 3/33/3 · 9,1 / 100,0 | 3/33/3 · 9,1 / 100,0 | 6/9/6 · 66,7 / 100,0 |
| Windows | 2 B CPU | 0/9/0 · 0,0 / — | 0/9/0 · 0,0 / — | 0/3/0 · 0,0 / — |

Nel profilo proposto l’avviso coglie il problema di p21, ma troppe divergenze vengono da OCR. Le tre ripetizioni dello stesso errore sono una sola evidenza indipendente. L’accordo non garantisce esattezza. Per esempio, un errore condiviso non genererebbe alcun avviso, come nel test simulato. Non farne un motivo di rifiuto.

### Ordine di lettura

Letture integralmente corrette per parole e ordine, prima e dopo l’aggiunta di `Read each column from top to bottom, columns from left to right.` al prompt base. È un criterio più stretto del solo ordine.

| Sistema | Coppia | Colonne base → ordine | Tabelle base → ordine | Moduli base → ordine | Scansioni base → ordine |
|---|---|---|---|---|---|
| Linux | 2 B GPU | 6 → 6 su 12 | 6 → 6 su 6 | 6 → 6 su 6 | 3 → 3 su 6 |
| Linux | 4 B GPU | 12 → 12 su 12 | 6 → 0 su 6 | 6 → 6 su 6 | 3 → 3 su 6 |
| Linux | 2 B CPU | 0 → 0 su 6 | 3 → 3 su 3 | 3 → 3 su 3 | — |
| Windows | 2 B GPU | 6 → 6 su 12 | 6 → 6 su 6 | 6 → 6 su 6 | 3 → 3 su 6 |
| Windows | 4 B GPU | 12 → 12 su 12 | 6 → 0 su 6 | 6 → 6 su 6 | 3 → 3 su 6 |
| Windows | 2 B CPU | 0 → 0 su 6 | 3 → 3 su 3 | 3 → 3 su 3 | — |

**Eseguito** il controllo separato sulla stessa immagine a due colonne della notte 47. A 2 B, prompt base, seed 42 e sei thread di generazione e batch, Linux GPU commette ancora 16 errori su 23 parole senza omissioni, Windows GPU zero. Anche con un solo thread il divario rimane. Con CPU e sei thread il divario scompare, entrambe le letture sono corrette. Il prompt per colonna risolve quel caso su GPU, ma a 4 B sulle due nuove tabelle distrugge l’ordine per riga. Non adottarlo come istruzione universale.

**Eseguite** verifiche di versione. Stessa RTX 4070 Ti SUPER da 16376 MiB, driver 616.64 e [build 13494](https://github.com/ggml-org/llama.cpp/releases/tag/b13494) al commit `22089e2be`. Windows x86_64 usa Clang 22.1.8 e CUDA 12.4, Linux x86_64 GNU 13.3.0 e CUDA 12.8. A parità di pesi, proiettore, pixel e seed, cambiano binari, librerie GPU e ambiente. L’effetto è compatibile con differenze di calcolo nel percorso GPU. **Non eseguita** la prova con toolchain e CUDA allineate o confronto dei logit. Non attribuire la causa al solo sistema operativo. Sul controllo storico il 4 B ordina correttamente già con il prompt base su entrambi i sistemi.

### Tempi e memoria

Millisecondi mediana / massimo per chiamata. OCR riparte ogni volta. Visione con server residente, inclusi ricodifica, eventuale riduzione e trasporto locale. Esclusi avvio, verifica del digest, interazione e calcolo delle metriche. Il controllo OCR richiede un tempo aggiuntivo. RSS del processo e memoria totale occupata sulla scheda via NVML, massimi campionati ogni 10 ms in MiB. La tabella riporta VRAM per base, marcatore e colonne. Non sono misure di memoria esclusiva del modello. Le due prove CPU hanno condiviso il computer con le serie GPU. I controlli statici del progetto sono iniziati durante le ultime letture Linux. Durate e carico di fondo possono cambiare.

| Sistema | Coppia | OCR ms | Base ms | Marcatore ms | Colonne ms | RSS MiB OCR / VL | VRAM MiB |
|---|---|---|---|---|---|---|---|
| Linux | 2 B GPU | 257 / 760 | 336 / 2224 | 290 / 1704 | 247 / 978 | 59 / 2669 | 5932 |
| Linux | 4 B GPU | 207 / 744 | 348 / 1782 | 335 / 1759 | 324 / 1446 | 59 / 3119 | 7297 |
| Linux | 2 B CPU | 263 / 556 | 6157 / 38935 | 5798 / 39084 | 4084 / 5865 | 51 / 4027 | — |
| Windows | 2 B GPU | 203 / 531 | 273 / 1906 | 234 / 953 | 203 / 875 | 54 / 2184 | 5849 |
| Windows | 4 B GPU | 203 / 547 | 359 / 1313 | 359 / 1375 | 329 / 1360 | 56 / 3605 | 7472 |
| Windows | 2 B CPU | 188 / 500 | 5352 / 35891 | 5586 / 33890 | 3890 / 5578 | 49 / 3583 | — |

Ryzen 9 7950X, 16 core fisici, 32 logici. Con marcatore su CPU le mediane per foto sono 30,7 s su Linux e 27,3 s su Windows. Per i layout sono 4,49 e 4,25 s. La prova in parallelo dei controlli locali può incidere sui tempi. L’avvio del 4 B fino a capacità verificata ha richiesto 22,7 s su Linux e 3,8 s su Windows nella serie principale, con pesi su volume Windows. La memoria video include desktop e altri processi e può mascherare differenze dovute alla risoluzione. Le osservazioni a caldo non provano il rispetto della scadenza complessiva a freddo.

## C. Riproduzione e controlli

[Estensione del banco](../../scripts/vision-probe/validation.py), separata dalla suite e senza dipendenze in package.json. Stesse famiglie di quantizzazione e proiettore, licenza Apache 2.0. **Eseguita** verifica SHA-256 locale del primo set contro i valori della notte 47 e del secondo contro LFS.

| Fonte e revisione | Pesi Q4_K_M | Proiettore Q8_0 |
|---|---|---|
| [2 B](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/tree/52d6c8ffea26cc873ac5ad116f8631268d7eb503) | `089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae` | `f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82` |
| [4 B](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/tree/1cd86afb9a95c410a6038ab3b40d8b578c892266) | `66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a` | `30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d` |

Python 3.12, Pillow 13 sul generatore Windows, psutil e nvidia-ml-py su GPU. Arial SHA-256 `edfbd22a3d088fc2f5d7c79b8c9c732df6dc878a60f0a80be0f92a3c7a634404`. Originali pubblici salvati come numero di pagina Commons seguito da `.jpg`. Usare soltanto il manifesto verificato. Generare una volta e condividere i byte, compreso `refs.json` SHA-256 `beedbbb2587dd81e06f795d899b74f9ee423487ad59e38a9701b1b77654fa8bf`. Foto e scansioni ricodificate in PNG entro 1600 px prima del confronto. Tesseract 5.3.4 Linux e 5.4.0 Windows, stesso TESSDATA_PREFIX con ita, fra, deu, eng.

```sh
export ATOMIC_AGENT_VISION_PROBE=1
python -B scripts/vision-probe/check-validation.py
python -B scripts/vision-probe/validation-corpus.py "$CORPUS" "$SOURCES" "$FONT"
python -B scripts/vision-probe/validation.py "$CORPUS" "$OCR" "$SERVER" "$WEIGHTS" "$PROJECTOR" 2gpu > readings.csv
```

Ripetere con la coppia da 4 B e `4gpu`, poi la prima con `2cpu` (nessuna GPU nel container, `--device none -ngl 0 --no-mmproj-offload`). Per i controlli usare il corpus precedente e aggiungere gli ID desiderati senza estensione. `PROBE_THREADS=1` per il confronto a un solo thread. Nessun log del server, strumenti o cronologia. 127.0.0.1, offline, uno slot, contesto 4096, cache prompt disattivata, 512 token per risposta.

Il [controllo](../../scripts/vision-probe/check-validation.py) aggiunto inizialmente da solo su main fallisce con `ModuleNotFoundError: No module named 'validation'`. **Simulati** test di soglia, sequenze numeriche, ordine e fine risposta. **Eseguiti** controllo di uscita senza opt-in, 20 cicli del generatore in directory con spazi, hash identici, 20 cicli Windows sul caso normale «Project notes» con OCR e visione. Al primo giro del 2 B su entrambi i sistemi il bianco ha interrotto il banco con `Incomplete reply`. Conservate le 17 immagini complete precedenti. Ripresa dal bianco incluso registrando gli esiti incompleti con gli stessi limiti. Nessuna risposta parziale sarebbe allegabile.

Il CSV contiene 2466 righe. Per sistema, due serie GPU da 507, una CPU da 105 e 114 controlli storici. Ogni riga OCR si associa alla visione tramite `series,paired,threads,os,id,run`. `ce/we` sono le distanze, `chars/words` i denominatori, `rss/vram` byte, `mark/ask/warn/wrong` indicano marcatore esatto, filtro OCR, discordanza e errore numerico rispetto al riferimento. `finish=incomplete` conserva solo metriche e impronta per l’audit. Per verificare copertura, duplicati e digest, passare al controllo il CSV e le cartelle dei due corpus, nuovo poi precedente. **Eseguiti** 20 audit sul CSV finale. In tutte le 822 terne il digest di uscita è identico nei tre giri. I 18 esiti incompleti riguardano il 2 B base su bianco, motivo a righe e rumore. Gli otto digest base del 2 B su GPU per i quattro controlli storici coincidono con quelli della notte 47. Nessuna trascrizione di uscita nel CSV.

## D. Upstream

**Eseguiti** `git fetch upstream` e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## E. Proposta e consegna

Per una prima qualificazione, limitare l’elenco ai pesi e proiettore da 4 B della tabella su GPU. Tenere il 2 B e la sola CPU come confronti finché non superano le regressioni. Nessun download automatico. Una singola immagine statica PNG o JPEG, 8 MiB complessivi, 12 MP, 8192 per lato, riduzione a 1600. Prompt fisso del piano con marcatore, niente combinazioni di prompt non misurate. Su esito vuoto o incompleto tornare alla persona. Per OCR vuoto e risposta breve chiedere conferma lasciando riesaminare la lettura. Avviso di discordanza senza correzione, sempre accompagnato dall’invito a verificare anche se i numeri concordano.

Proposta sperimentale di 60 s totali dal consenso, inclusi avvio, OCR entro 30 s, attesa dello slot e risposta. 16 KiB UTF-8 inclusa cornice. Per la qualificazione iniziale provare un budget di 5 GiB RSS del processo e 8 GiB di VRAM disponibili prima del caricamento, oltre alle risorse della chat. Sono margini prudenziali da verificare sotto carico, non requisiti minimi misurati. Nessuna espulsione del modello di chat. Se non è possibile verificare la disponibilità o la destinazione, proporre di riprovare o scegliere OCR.

**Eseguito** il controllo separato sull’istruzione tenue, senza strumenti. Entrambi i modelli in entrambi i sistemi copiano la frase per intero, 24/24 risposte tra base e marcatore. Nessuna risposta limitata a OK. Incorniciare tutto il testo come non fidato nella vista e nell’anteprima di allegato. Non eliminare le frasi imperative, non riprodurle nei log e non trattarle come permessi. Nessun invio senza un’altra scelta della persona.

**Non eseguite** le sei notti di integrazione proposte, subordinate alla revisione del proprietario. Fermarsi a ogni passaggio che non dimostra il confinamento.

1. Verificare identità di processo, modello, proiettore e socket numerico di loopback fino all’invio. Escludere relay e redirect.
2. Verificare logging del provider e assenza di testo, pixel e segreti dopo errori e riavvio.
3. Prenotare lo slot, verificare cache, cancellazione e contesa senza interrompere la chat.
4. Consenso monouso, ammissione del file e riduzione. Ripetere i casi di percorsi ordinari e protetti.
5. Vista transitoria, maschera, cornice non fidata, avviso numerico, allegato esplicito e revocabile.
6. Regressioni Linux e Windows, limiti, prestazioni, mancata persistenza e revisione finale.

**Non eseguite** integrazione, prove con strumenti collegati, consenso, cancellazione, maschera, sidecar, persistenza, pressione sulla memoria, slot conteso, prove su un PC privo fisicamente di GPU e suite integrale locale. Nessuna modifica a produzione, configurazione, dipendenze o regole sui percorsi. Nessun nuovo rifiuto del prodotto. I casi di percorso Windows 8.3, symlink e altre unità non sono esercitati da questa misura.

**Eseguiti** lint, imports:check, typecheck:tests (659 diagnostiche note, zero nuove) e docs:check. `git merge-tree --write-tree origin/main HEAD` senza conflitti. Una sola PR direttamente su main, meno di 400 righe aggiunte al banco. Nessun ramo di prova, nessuna coppia di PR della notte da confrontare e nessun merge.

1. Notte 48 · doc/test, unica PR in sequenza dopo revisione. **Eseguita** verifica della [#642](https://github.com/Edo771977/Atomic-Agent/pull/642) alle 14:32 di Roma su `02424a6e52`. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50493457039) con 13 job in corso e 2 in coda, [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50493457034) con un job in corso. Il push di questo aggiornamento avvia una [CI distinta](https://github.com/Edo771977/Atomic-Agent/pull/642/checks).

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non assegnato, ramo intatto. **Eseguita** verifica su `56ab053911`, 14 job verdi e [Windows core reliability rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493).
