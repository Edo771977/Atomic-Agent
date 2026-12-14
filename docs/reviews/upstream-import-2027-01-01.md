# Notte 28 — costo W10.2 e parlato italiano

Status: review
Owner: docs/reviews/

Rilevazioni del 14 dicembre 2026, ora di Roma. Il nome del rapporto segue
la data di consegna richiesta. **Eseguita** la verifica locale con
`git merge-base --is-ancestor` sul clone aggiornato. Main coincide con
`f6a23a6d6ecffd77551f17bd7fa927feed559c6d` ([#601](https://github.com/Edo771977/Atomic-Agent/pull/601)).
Due rami indipendenti da main. Nessun merge, import o intervento sul runtime.

## A. W10.2

**Eseguita** la misura su runner GitHub, Ubuntu e Node 25.7.
**Simulati** provider, risposte e dispatch. Le sei coppie lente nello
stesso processo della [Notte 27](../plans/w10-2-cost-stability-2026-12-14.md)
motivano tre processi nuovi per ciascun caso. I processi paralleli
condividono il carico della macchina, con heap e JIT separati. La mediana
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

| Lavoro aggiunto | Mediane successive | Fallimenti attesi dal confronto |
|---|---|---|
| 15% | 1,1893 · 1,1531 · 1,1854 · 1,2266 · 1,1453 | 1/5 (20%) |
| 20% | 1,3369 · 1,1541 · 1,1863 · 1,3216 · 1,1844 | 2/5 (40%) |
| 25% | 1,2684 · 1,3030 · 1,2947 · 1,2210 · 1,2962 | 5/5 (100%) |
| 40% | 1,4500 · 1,3872 · 1,4193 · 1,4247 · 1,4725 | 5/5 (100%) |

[Run sperimentale](https://github.com/Edo771977/Atomic-Agent/actions/runs/49394179917)
e [rapporti grezzi](w102-2026-12-14-night28.csv). Verificati nei log i 13
fallimenti dell’assert sulla mediana e i 17 avvisi delle prove di sensibilità.
Un primo workflow temporaneo aveva un filtro YAML non valido e non ha
avviato alcuna misura. Nessun job di misura rilanciato.

**Simulata** la validazione con terne fisse. **Eseguiti** tre mutanti
in copie locali temporanee. Sostituire la mediana con minimo o massimo
rompe due test ciascuno. Accettare sempre rompe il test sulla maggioranza
sopra soglia. Tutti e tre i comandi terminano con codice 1.

### Falsi allarmi e durata

**In corso** dieci matrici da 63 casi. Il checkout è `9995ce020`,
main con il solo file di test aggiornato. Il ramo temporaneo
`night28/probe-only` non ha PR e sarà cancellato a raccolta conclusa.
[Prima della modifica](https://github.com/Edo771977/Atomic-Agent/actions/runs/49374011638)
i job duravano 17 min 20 s per grammar, 25 min 26 s per skipped e
40 min 38 s per native_tools. Tre passaggi seriali supererebbero il
limite di 60 minuti per due trasporti.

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
dei diff e confronto con `git merge-tree --write-tree`. Su Windows,
un checkout con `core.autocrlf=true` seguito da `npm run docs:check`
riproduce su main lo stesso errore di checksum dell’archivio della #602.
Conservando i byte originali LF di `docs/archive` il controllo passa.
Nessuna variazione ai file storici.

**Eseguita** la lettura GitHub alle 22:17, ora di Roma.

| Ordine | PR e livello | Stato osservato |
|---|---|---|
| 1 | [#602](https://github.com/Edo771977/Atomic-Agent/pull/602) [doc/test] | Bozza, `e45b42b4`, 10 job in corso e 1 in coda. |
| 2 | Questa PR [doc/test] | Indipendente dalla prima, CI da rilevare dopo il push. |
| Fuori sequenza | [#600](https://github.com/Edo771977/Atomic-Agent/pull/600) [sicurezza] | `f4c74680`, 14 riusciti e [W10.2 skipped](https://github.com/Edo771977/Atomic-Agent/actions/runs/49305301161/job/151708030872) fallito. |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non dichiarato | `56ab0539`, 14 riusciti e [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) fallito. |
