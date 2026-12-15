# W10.2 — stabilità del costo di uno step da 64 KiB

Status: proposal
Owner: docs/plans/

**Decisione proposta al proprietario, 14 dicembre 2026.** Conservare per ora
la soglia di 1,2. Provare in parallelo alla CI, senza effetto sull’esito,
una mediana di tre processi indipendenti per il solo caso `skipped`,
`data arrays`. La dispersione fra processi spiega un superamento anche su
due rami con lo stesso albero. Non emerge un aumento stabile da attribuire
a un commit. Una regressione intermittente resta possibile.

## Che cosa misura il confronto

Il [test](../../src/agent/step/step-main-parity.test.ts) chiama `main`
l’esecutore con due moduli congelati al [riferimento](../../test-fixtures/w102-main/manifest.json)
`7c8d56e0fa33`. Il resto dello step e il catalogo sono quelli del checkout
per entrambi i lati. Il test controlla gli hash delle fixture. Il lato
`branch` usa il parser corrente anche quando il checkout è main.

**Eseguita** la misura del tempo su Linux x86_64, Debian 12, Ryzen 9 7950X,
Vitest 4.1.12. **Simulati** provider, risposte e dispatch. Le 120 invocazioni
indipendenti usano il commit `133713554cc170326c4f314d88edf025d9a37e86`
su main e n27-twin, albero `25d9495e08197b3954280b2f7cd184f77adba9b3`.
Quattro copie locali, due per versione di Node, con affinità a coppie
distinte di CPU logiche (2–3, 6–7, 10–11, 14–15). Ogni coppia di copie
alterna i due rami in ordine opposto per 30 posizioni. Il carico concorrente
comprende altre prove. Le due versioni condividono la macchina.

```sh
ATOMIC_AGENT_W102_COST_GATE=1 ATOMIC_AGENT_W102_COST_PATH=skipped \
  node node_modules/vitest/vitest.mjs run src/agent/step/step-main-parity.test.ts \
  -t "64 KiB skipped: .*data arrays"
```

Il filtro comprende gli apici aggiunti da Vitest. Ogni esecuzione scarta
quattro riscaldamenti bilanciati e la coppia di calibrazione. Qui tutte
le misure hanno usato sei coppie alternate di blocchi da almeno 500 ms per
lato. Il valore valutato è la mediana dei sei rapporti fra tempi per step.
Il p95 fra esecuzioni è il 29° valore ordinato su 30.

| Node e checkout | n | Min | Mediana | p95 | Max | Oltre 1,2 | ms riferimento / candidato¹ |
|---|---:|---:|---:|---:|---:|---:|---:|
| 25.7.0 main | 30 | 0,970 | 1,017 | 1,056 | 1,058 | 0 | 9,103 / 9,240 |
| 25.7.0 n27-twin | 30 | 0,940 | 1,000 | 1,034 | 1,635 | 1 | 9,065 / 9,031 |
| 26.13.1 main | 30 | 0,881 | 0,954 | 1,060 | 1,108 | 0 | 9,538 / 9,105 |
| 26.13.1 n27-twin | 30 | 0,901 | 0,968 | 1,060 | 1,063 | 0 | 9,497 / 9,287 |
| 25.7.0 controllo A/A | 30 | 0,972 | 1,010 | 1,041 | 1,074 | 0 | 9,991 / 10,191 |

¹ Mediane separate delle due colonne di tempi riportate dal test.

**Simulato** il controllo A/A in due copie temporanee, 15 processi per
copia. I due file candidati provengono dal commit del manifest. Tolte le
righe di import, il confronto con le fixture è vuoto. Test e assert
invariati. Questo controllo misura la dispersione anche a parità di parser.

**Eseguita** anche una serie interrotta prima delle misure bilanciate.
Conservati separatamente 64 esiti completi. Su Node 25.7, zero superamenti
su 16 per ramo. Su Node 26, uno su 16 su main (1,29748) e zero su 16 sul
gemello. I log senza codice di uscita valido non sono campioni completi.
Nessun rilancio selettivo dei fallimenti.

## Cosa spiega il fallimento

Nella serie completa il giro 18 del gemello sulla CPU 2–3 ha prodotto
1,615, 1,818, 1,665, 1,654, 1,609 e 1,521. Tutte le coppie sono lente.
Aggiungere coppie nello stesso processo potrebbe conservare l’anomalia.
Il processo sulla stessa copia al giro precedente e a quello seguente
usa lo stesso commit. Il diverso nome del ramo non identifica una modifica.

**Eseguita** la lettura dei log del job completo su GitHub, ubuntu-latest.
Su [main dopo #598](https://github.com/Edo771977/Atomic-Agent/actions/runs/49300747481/job/151692074921)
il rapporto è 0,98038 e su [main dopo #599](https://github.com/Edo771977/Atomic-Agent/actions/runs/49304508389/job/151705259133)
è 1,02064. Sulla [#600](https://github.com/Edo771977/Atomic-Agent/actions/runs/49305301161/job/151708030872)
è 1,23018, con coppie 1,412, 1,170, 1,406, 1,153, 1,290 e 1,127.
Qui l’alternanza è visibile. Tre log non stimano la frequenza su GitHub.
La suite intera ha inoltre una storia di riscaldamento diversa dal singolo caso.

**Non eseguiti** bisect, profilazione JIT/GC e prove su un secondo host
fisico controllato. Per un bisect servono due estremi che separino in
modo ripetibile un aumento di costo dalla variabilità del processo.
Le mediane 25.7 sono vicine al controllo A/A, e la stessa revisione dà sia
esiti verdi sia rossi. Un bisect binario su un singolo esito rischia di
indicare un commit innocente.

## Opzioni e sensibilità

1. **Correggere il costo.** Se il divario persiste in più processi su un
   runner controllato, profilare parsing e riparazione, delimitare due
   revisioni riproducibili e fare bisect con un numero fisso di osservazioni.
   Mantenere la parità funzionale e ripetere l’intera matrice.
2. **Cambiare il campionamento.** Tre processi sempre eseguiti, con
   mediana dei tre rapporti finali. Costo circa triplo per il caso isolato,
   più due avvii. Conservare tutti i rapporti e segnalare anche i picchi
   individuali. Si perde sensibilità ai rallentamenti sporadici.
3. **Cambiare runner.** Confrontare lo stesso SHA e Node 25.7 su un runner
   dedicato e sul runner attuale, con 30 coppie e ordine alternato. Misurare
   costi, tempi in coda, p95 e superamenti. Un runner dedicato può ridurre
   la contesa e coprire meno configurazioni. Cambiare versione Node da solo
   sposta anche il centro della distribuzione.

**Simulata** la seconda opzione sui 60 rapporti Node 25.7, in dieci terne
consecutive per ramo. Per stimare il rilevamento abbiamo moltiplicato ogni
rapporto per un fattore costante prima di applicare la stessa soglia.

| Aumento artificiale | Esiti oltre soglia oggi | Terne oltre soglia |
|---|---:|---:|
| 0% | 1/60 | 0/20 |
| 10% | 1/60 | 0/20 |
| 20% | 36/60 | 13/20 |
| 25% | 58/60 | 20/20 |
| 30% | 60/60 | 20/20 |

Questa simulazione non riproduce gli effetti di una vera modifica sul JIT
o sull’allocazione. Per decidere, confrontare in CI la serie indipendente
con quella attuale e un rallentamento noto. Lasciare visibili le code della
distribuzione. Nessuna modifica al gate, alla soglia o al workflow in questa PR.

## Decisione del proprietario (14 dicembre 2026): opzione 2

La [PR #602](https://github.com/Edo771977/Atomic-Agent/pull/602) applica
la mediana di tre processi a tutti i 63 casi. Soglia invariata a 1,2.
Ogni rapporto singolo sopra 1,35 genera un avviso.
