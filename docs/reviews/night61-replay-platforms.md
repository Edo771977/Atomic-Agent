# Notte 61 · Replay della #667 per piattaforma

Status: review
Owner: docs/reviews/

**Eseguito** il prodotto della [#667 a f641cd4a5b](https://github.com/Edo771977/Atomic-Agent/commit/f641cd4a5bff3f3e3d3db941a6de6f0a6dfee3aa) in checkout separati, Node 26.15.1. Nessuna modifica al ramo della proposta. **Simulati** documento, pagina locale, azioni e assensi. I processi, la comunicazione su loopback e le misure di tempo sono reali.

## Come leggere la matrice

Impostare `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, `ATOMIC_AGENT_SCENARIO_TIMING=1` e `ATOMIC_AGENT_TEST_CHROME_PATH` al binario locale. In un checkout temporaneo della punta indicata, installare con `npm ci`. Avviare una, tre o cinque copie del comando e attendere tutte le uscite prima del gruppo successivo. Sostituire `true` con `text-visible` e poi `value-ok`.

```text
node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check true round "
```

Per ogni processo vengono selezionati 20 casi. Nessun cambiamento alle soglie. Il controllo dei residui confronta PID e nascita forniti da `ps` prima dello shutdown e dopo l’attesa di 100 ms. Il test di questa punta verifica l’array dei residui **prima** di emettere `CHECK_METRIC`. La sola somma delle metriche pubblicate perderebbe i fallimenti. Le colonne dei residui contano giri in cui fallisce quell’asserzione, non processi. Un errore precedente all’inventario non dimostra l’assenza di superstiti.

| Serie | Passo | Giri per sistema | Linux superati | Linux con residui | macOS superati | macOS con residui | macOS scaduti |
|---:|---|---:|---:|---:|---:|---:|---:|
| 1 | check | 20 | 20 | 0 | 19 | 1 | 0 |
| 1 | text | 20 | 20 | 0 | 20 | 0 | 0 |
| 1 | value | 20 | 20 | 0 | 17 | 3 | 0 |
| 3 | check | 60 | 60 | 0 | 43 | 17 | 0 |
| 3 | text | 60 | 60 | 0 | 41 | 19 | 0 |
| 3 | value | 60 | 60 | 0 | 39 | 21 | 0 |
| 5 | check | 100 | 100 | 0 | 2 | 88 | 5 |
| 5 | text | 100 | 100 | 0 | 32 | 67 | 0 |
| 5 | value | 100 | 100 | 0 | 25 | 74 | 0 |

## macOS

**Eseguito** su un solo runner GitHub macOS 26.7.3 con Chrome di sistema. [Job e log delle nove serie](https://github.com/Edo771977/Atomic-Agent/actions/runs/51181436870/job/158076694454). La [procedura temporanea](https://github.com/Edo771977/Atomic-Agent/blob/a3c870359ab337f04186b02f117de02f187490da/.github/workflows/night61-replay-macos.yml) ha permessi di sola lettura e un checkout separato fissato al commit della #667. Rimossa dalla differenza proposta dopo la misura.

238 successi e 302 fallimenti. Dei 302, 290 sono asserzioni sui residui, 5 scadenze di Vitest, 5 verifiche booleane fallite e 2 esiti di replay inattesi. A cinque serie una verifica text non è verificabile e una value segnala verifica fuori tempo. Le prime tre serie singole durano 78,69 s, 77,26 s e 82,04 s. A tre processi 190,58 s, 183,46 s e 203,27 s. A cinque 362,91 s, 282,90 s e 285,28 s. Il job è rosso. **Non misurato** il tempo di vita oltre il secondo inventario. Non è possibile distinguere qui uscite tardive e processi persistenti.

## Linux

**Eseguito** in Docker con rete esterna disabilitata, Debian 12, Chromium 156.0.8078.159, `--init`, memoria condivisa da 1 GiB e `ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX=1` solo nel container temporaneo. Dipendenze dal lock della #667 con `npm ci --ignore-scripts`. I 27 processi Vitest hanno superato 540/540 casi, 5.354 identità censite cumulativamente e zero residui. La durata del processo più lento dei tre gruppi singoli è rispettivamente 41,11 s, 38,73 s e 37,04 s. A tre processi 50,13 s, 52,94 s e 58,64 s. A cinque 62,26 s, 95,37 s e 60,29 s.

## Letture value separate

**Windows, eseguito.** Altri cinque processi da venti giri value con il prodotto della #667 e il solo banco della #668 in copia temporanea. La classificazione aggiunge la categoria di scadenza. Nessun testo di pagina nei log di misura. Cinque confronti CIM contro due campioni nativi per processo, 3.784 identità comuni, 14 uscite e 40 nascite. Gruppo di 618,27 s.

Su 100 replay, 83 successi e 17 esiti negativi. Nove letture singole concluse con `present` fuori tempo hanno dato la diagnosi di scadenza. Zero messaggi «valore del campo diverso da quello atteso». Otto esiti non verificabili, sette senza lookup e uno senza stato completo. Questi sono nuovi campioni, distinti dai due della Notte 60. Il prodotto mantiene lo shutdown di main. Cento scadenze di Vitest, 83 coppie di inventari e 992 identità ancora presenti al secondo campione e confermate vive a 10 s. Controllo CIM successivo dei profili di prova nati durante la patch B e la riproduzione separata, zero corrispondenze.

**Linux, eseguito.** Altri 100 giri value in cinque processi. Un solo lookup `present` e successo in tutti i giri. 992 identità censite e zero residui. Un primo pilota separato aveva alterato l’UTF-8 del nome del campo nella copia osservata. Corretto prima delle serie e verificato il diff della copia di misura, solo 17 righe aggiunte per i contatori e la categoria del messaggio. La matrice principale usa il file originale.

**Simulato** il ritardo dopo una risposta reale in altri due giri Linux. Prima di restituire il primo `present`, la sola copia della fixture sospende il worker per 1.100 ms con `Atomics.wait`. In entrambi i casi una lettura, poi «verifica non completata entro il tempo previsto, chiedi all’umano». Il controllo negativo resta rosso nei due casi perché l’asserzione originale richiede il successo. Nessun cambiamento al budget di 1.000 ms o al test del repository. Superati anche i 19 test simulati di `scenario-check-deadline.test.ts`. **Non eseguita** una riproduzione value aggiuntiva su macOS.
