# Notte 28 — costo W10.2 e parlato italiano

Status: review
Owner: docs/reviews/

Rilevazioni del 14 e 15 dicembre 2026, ora di Roma. Il nome del rapporto segue
la data di consegna richiesta. **Eseguita** la verifica locale con
`git merge-base --is-ancestor` sul clone aggiornato. Main coincide con
`f6a23a6d6ecffd77551f17bd7fa927feed559c6d` ([#601](https://github.com/Edo771977/Atomic-Agent/pull/601)).
Due rami indipendenti da main. Nessun merge, import o intervento sul runtime.

## A. W10.2

**Eseguita** la misura su runner GitHub, Ubuntu e Node 25.7.
**Simulati** provider, risposte e dispatch. Le sei coppie lente nello
stesso processo della [Notte 27](../plans/w10-2-cost-stability-2026-12-14.md)
motivano tre processi distinti per trasporto, ciascuno con i 21 casi
nell’ordine originale del file. In CI ciascun processo usa un runner distinto con heap e JIT separati.
I nove job producono un file di rapporti ciascuno, letto dal job di
verdetto del proprio trasporto. La mediana
dei tre rapporti finali deve essere al massimo 1,20. Ogni singolo rapporto
sopra 1,35 compare negli avvisi. Stessi moduli congelati, riscaldamento,
campionamento interno e 63 casi. Nessun rilancio o quarantena.

### Sensibilità

**Eseguiti** cinque giri per livello sul caso originale da 64 KiB,
`skipped`, `data arrays`. Il ramo di prova aggiunge solo al candidato
un ciclo CPU dopo ogni step, prima della lettura finale del cronometro.
La durata richiesta al ciclo è la percentuale del tempo appena trascorso
nello step. Include gli step di riscaldamento. La misura resta soggetta
alla dispersione dei due esecutori.

| Lavoro aggiunto | Mediane successive | Rallentamenti rilevati |
|---|---|---|
| 15% | 1,1674 · 1,1650 · 1,1744 · 1,1577 · 1,1837 | 0/5 (0%) |
| 20% | 1,2279 · 1,2387 · 1,2306 · 1,2173 · 1,2251 | 5/5 (100%) |
| 25% | 1,2694 · 1,2723 · 1,2748 · 1,2709 · 1,2751 | 5/5 (100%) |
| 40% | 1,4510 · 1,4342 · 1,4607 · 1,4378 · 1,4483 | 5/5 (100%) |

[Run sperimentale](https://github.com/Edo771977/Atomic-Agent/actions/runs/49411412626)
e [rapporti grezzi](w102-2026-12-14-night28.csv). Verificati nei log i 15
fallimenti dell’assert sulla mediana e i 16 avvisi delle prove di sensibilità.
Un primo workflow temporaneo aveva un filtro YAML non valido e non ha
avviato alcuna misura. Nessun job di misura rilanciato.

**Simulata** la validazione con terne fisse. Anche la lettura di file
simulati respinge rapporti mancanti o duplicati. Un solo 1,4 con due 1,1
produce un avviso e passa. Due 1,4 fanno fallire il caso. **Eseguiti** tre mutanti
in copie locali temporanee. Sostituire la mediana con minimo o massimo
rompe due test ciascuno. Accettare sempre rompe il test sulla maggioranza
sopra soglia. Tutti e tre i comandi terminano con codice 1.

### Due configurazioni preliminari

**Eseguite** dieci matrici per configurazione su main con il solo test
aggiornato. Anche qui i provider e il dispatch sono **simulati**.

| Configurazione | grammar | skipped | native_tools | Mediane sopra soglia |
|---|---|---|---|---|
| [Un caso per processo](https://github.com/Edo771977/Atomic-Agent/actions/runs/49394179917), `9995ce020` | 8 rossi su 10 | 2 rossi su 10 | 5 rossi, 4 verdi, 1 scaduto | 16/629 |
| [Tre processi interi sullo stesso runner](https://github.com/Edo771977/Atomic-Agent/actions/runs/49398870440), `c7b801093` | 10 verdi | 7 verdi, 3 scaduti | 3 verdi, 7 scaduti | 0/420 con verdetto |

Ripartire da zero per ogni caso ha concentrato 14 dei 16 superamenti
su `data arrays` a 256 KiB. Anche il [primo head della #602](https://github.com/Edo771977/Atomic-Agent/actions/runs/49394866469/job/152028596710)
ha fallito su quel caso in grammar con mediana 1,3475.
Il secondo assetto ha mantenuto l’ordine originale ma ha esaurito
i 60 minuti in dieci job, oltre al [native_tools della PR](https://github.com/Edo771977/Atomic-Agent/actions/runs/49399301095/job/152044598577).
Nei log dei dieci job scaduti si ricostruiscono altre 200 terne,
una sopra soglia (1,4417 per `think openers`, 256 KiB, native_tools).
Questi calcoli sui log non sono verdetti del job. Gli ultimi dieci casi
hanno misure incomplete. Nel CSV le celle mancanti sono vuote.

Anche le prove preliminari con lavoro aggiunto hanno rilevato 5/5 al
25% e al 40%. Al 15% entrambe hanno rilevato 1/5, al 20% la prima 2/5
e la seconda 4/5. Ogni configurazione ha una serie distinta. Nessuna
ripetizione selettiva degli esiti rossi.

### Falsi allarmi e durata

**Eseguite** dieci matrici complete di 63 casi su runner GitHub, senza
lavoro aggiunto. Checkout `7eb7478c3`, produzione identica a main
`f6a23a6d6`, stesso test della #602. Tutte le 90 misure e i 30 verdetti
sono riusciti. **Zero falsi allarmi su 630 casi**. Nessun avviso su
1.890 rapporti singoli. Il campione non garantisce assenza di errori futuri.
La run sperimentale complessiva è rossa per i 15 fallimenti intenzionali
della validazione di sensibilità.

| Trasporto | Intervallo dei singoli | Mediana delle 210 mediane | Mediana massima |
|---|---|---:|---:|
| grammar | 0,8463–1,1824 | 1,0011 | 1,0536 |
| skipped | 0,8037–1,2550 | 1,0003 | 1,0420 |
| native_tools | 0,8371–1,1724 | 1,0004 | 1,0635 |

Nel CSV, `series` vale 1 per caso isolato, 2 per trasporto intero sullo
stesso runner e 3 per i runner separati. `added_percent=0` identifica le
matrici senza rallentamento. `job_seconds` indica la durata del job che
ha emesso il verdetto, quindi per la serie 3 esclude la misura.
Un campo `passed` vuoto contrassegna i dati incompleti o ricostruiti
dai log. Ogni terna e mediana è stata verificata sui log GitHub.

Il ramo temporaneo `night28/probe-only` non ha avuto PR né merge.
La revisione automatica ha bloccato la cancellazione dei riferimenti
locale e remoto al commit `3c8025e95`. La cancellazione resta da eseguire.

**Eseguito** il confronto fra [main dopo #601](https://github.com/Edo771977/Atomic-Agent/actions/runs/49374011638)
e [#602](https://github.com/Edo771977/Atomic-Agent/actions/runs/49412167577)
dal primo avvio di ciascun trasporto al relativo verdetto. Durate in minuti
e secondi. La colonna totale somma il tempo dei runner, mentre la durata
trascorsa include l’attesa degli altri trasporti e la coda fra job.

| Trasporto | Prima | Tre misure dopo | Verdetto | Totale runner dopo | Durata trascorsa dopo |
|---|---:|---|---:|---:|---:|
| grammar | 17:20 | 20:26 · 20:26 · 15:59 | 0:27 | 57:18 | 48:11 |
| skipped | 25:26 | 33:14 · 24:10 · 34:57 | 0:32 | 92:53 | 59:43 |
| native_tools | 40:38 | 29:07 · 28:09 · 40:35 | 0:28 | 98:19 | 48:55 |

Il costo complessivo dei runner passa da 83:24 a 248:30 (2,98 volte).
Dal primo avvio all’ultimo completamento si passa da 40:38 a 59:43.
Le misure sono parallele e i tre verdetti attendono l’intera matrice.
La validazione sperimentale usava anch’essa la coda GitHub. Queste due
run non stimano la durata tipica di una PR.

## B. Italiano in /media-text

**Eseguita** la prova Linux in Docker, Debian 12 x86_64, Node 26.13.1,
con la sola interfaccia di loopback. Installazione manuale prima dei test
del secondo modello del [catalogo](../../src/tools/audio/whisper-models.ts),
147.951.465 byte, SHA-256
`60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe`.
Stessi binari eSpeak NG e ffmpeg della [Notte 27](upstream-import-2026-12-31.md).
Ricompilato whisper.cpp dallo stesso commit `4979e04f5dcaccb36057e059bbaed8a2f5288315`
in Release statico, SHA-256 del nuovo eseguibile
`f36f5a51ba2e3512ba583fdd53cc0b24263764242377c98f16880d523187a014`.
**Simulati** consenso, session store e allegato. Nessun invio al provider.

| Percorso italiano eseguito | Giri | WER | p50 ms | p95 ms | Picco RSS KiB |
|---|---:|---:|---:|---:|---:|
| Runtime, scelta automatica | 20 | 0% | 2.425 | 2.606 | 711.220 |
| Motore diretto, auto | 20 | 0% | 2.050 | 2.130 | 289.316 |
| Motore diretto, it | 20 | 0% | 1.200 | 1.250 | 289.384 |

Percentili al rango superiore, posizioni 10 e 19. Il runtime misura
l’intera richiesta fino alla pulizia. Esclusi sintesi e annullamenti.
Il picco RSS di GNU time -v include il test Vitest, senza sommare le
memorie dei processi contemporanei. Le righe dirette misurano il solo
motore con GNU time (%e, %M), risoluzione di 10 ms e massimo sui 20 giri.

Stessa frase sintetica della Notte 27, con sette errori su dieci parole
nel modello da 78 MB. Nei 20 giri diretti per lingua il risultato è
«Buongiorno a tutti, oggi parliamo del nostro progetto in italiano.»
La ripetizione della stessa frase non stima la qualità su altri parlanti.

```sh
espeak-ng -v it -s 145 -w it.wav "Buongiorno a tutti oggi parliamo del nostro progetto in italiano"
ffmpeg -y -i it.wav -ar 16000 -ac 1 -c:a pcm_s16le converted-it.wav
whisper-cli -m "$ATOMIC_AGENT_WHISPER_MODEL" -f converted-it.wav -l auto -nt -np
whisper-cli -m "$ATOMIC_AGENT_WHISPER_MODEL" -f converted-it.wav -l it -nt -np
```

Per i comandi diretti la variabile indica il file da 148 MB. Nel
[test opt-in](../../src/tools/os/media-text/media-text-linux.test.ts)
si usano i due flag della [guida](../../src/tools/os/media-text/README.md)
e il file da 78 MB per l’inglese. Solo i casi italiani impostano
temporaneamente il percorso dato da `ATOMIC_AGENT_WHISPER_MODEL_IT`.
Eseguiti 20 giri italiani separati, compresi 20 annullamenti, con WER
sempre entro il limite invariato del 30%. Senza la variabile, Vitest
segnala esplicitamente 20 salti italiani e 20 successi inglesi (WER 0%).
Eseguita anche una sessione unica con entrambe le variabili e i due
file diversi. Tutti i 40 casi sono passati, compresi gli annullamenti.
Nessun cambio di modello predefinito o download avviato dai test.

## C. Upstream e ledger

**Eseguiti** `npm run --silent upstream:status -- --upstream-ref upstream/main`
e poi `npm run --silent upstream:status` con fetch reale. JSON identici,
upstream fermo a `898d119cafc5a4fb3c793fa15f67524debc98ea8`.
119 identici, 21 presenti, 66 puliti, 828 in conflitto. Nessun nuovo
commit o sotto-wave da proporre. Nel [ledger](upstream-import-2026-12-14-night28-ledger.json)
cambia la riga media-text e si aggiunge W10.2/CI, assente nel
[precedente](upstream-import-2026-12-14-night27-ledger.json).
Metadati storici invariati. Esclusioni #475, consenso persona e nove
consumer congelati. Nessun broker.

## D. Controlli e ordine

**Eseguiti** lint, imports:check, typecheck:tests, docs:check, controllo
dei diff e confronto con `git merge-tree --write-tree` contro main e fra
le due PR, senza conflitti. 659 diagnostici censiti, nessuno nuovo.
**Simulati** 77 test verdi per A e 222 per B. **Non eseguiti** nella
suite locale ordinaria i 63 casi costo e i 103 casi host opt-in.
Su Windows, un checkout con `core.autocrlf=true` seguito da `npm run docs:check`
riproduce su main lo stesso errore di checksum dell’archivio della #602.
Conservando i byte originali LF di `docs/archive` il controllo passa.
Nessuna variazione ai file storici.

**Eseguita** la lettura GitHub il 15 dicembre 2026 alle 01:21, ora di Roma.
L’aggiornamento del rapporto avvia nuovi controlli su #603.

| Ordine | PR e livello | Stato osservato |
|---|---|---|
| 1 | [#602](https://github.com/Edo771977/Atomic-Agent/pull/602) [doc/test] | `1a3996c0`, 20 riusciti, incluso W10.2 sui tre trasporti. [promptfoo](https://github.com/Edo771977/Atomic-Agent/actions/runs/49412167498/job/152090169294) saltato. |
| 2 | [#603](https://github.com/Edo771977/Atomic-Agent/pull/603) [doc/test] | Indipendente dalla prima, [primo head](https://github.com/Edo771977/Atomic-Agent/actions/runs/49395862382) `d1b732e1`, 15 riusciti. |
| Fuori sequenza | [#600](https://github.com/Edo771977/Atomic-Agent/pull/600) [sicurezza] | `f4c74680`, 14 riusciti e [W10.2 skipped](https://github.com/Edo771977/Atomic-Agent/actions/runs/49305301161/job/151708030872) fallito. |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non dichiarato | `56ab0539`, 14 riusciti e [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) fallito. |
