# Notte 62 · Quando escono i processi di Chromium su macOS

Status: review
Owner: docs/reviews/

**Eseguito il 23 dicembre 2026** su un solo [runner GitHub macOS 26.7.3](https://github.com/Edo771977/Atomic-Agent/actions/runs/51276320244/job/158392960219), Node 26.15.1 e Google Chrome di sistema. Prodotto di main a `b9b06500be`. **Simulati** pagina, interazioni e assensi. Processi, segnali, loopback e letture di ps reali.

**A cinque serie restano renderer oltre i 10 secondi.** Anche escludendo le due letture partite una frazione di millisecondo in anticipo, 251 renderer sono ancora presenti in 117 giri. Secondo il criterio della prova sono orfani. Questo non stabilisce quanto a lungo rimangano dopo l’ultima lettura. Nessuna modifica di prodotto o dell’asserzione a 100 ms in questa proposta.

## Procedura

Il [commit di misura](https://github.com/Edo771977/Atomic-Agent/commit/359131b8385a28b52cada1aaa1207793bb7fd0a0) contiene osservatore e workflow temporanei, rimossi dalla differenza proposta. Token con sola lettura dei contenuti, credenziali non persistite. `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`, `ATOMIC_AGENT_SCENARIO_TIMING=1` e `ATOMIC_AGENT_TEST_CHROME_PATH` verso il binario di sistema. Eseguire una, tre o cinque copie del comando, poi ripetere con text-visible e value-ok al posto di true. Attendere la fine di ogni gruppo prima del successivo.

```text
node node_modules/vitest/vitest.mjs run src/runtime/scenario-consumer-e2e.test.ts -t "live check true round "
```

Per ciascuno dei 540 giri, fotografia aggiuntiva appena prima dello shutdown, anche nel finally delle asserzioni di replay fallite. Si parte dal figlio lanciato dal backend e si seguono i legami padre-figlio. I successivi censimenti richiedono la stessa coppia PID e nascita anche dopo il cambio di padre. Si distinguono zombie e processi vivi. I log della misura riportano solo categorie e tempi, senza argomenti del browser. Un censimento assente o illeggibile manca al denominatore.

## Tempi ed esito della radice

Misure in ms, minimo / mediana / massimo arrotondati. La radice è misurata dall’invio al suo evento exit. Per l’ultimo figlio il valore è un **limite superiore osservato**, dalla fine dello shutdown al completamento del primo censimento senza figli vivi. Non è un istante preciso di uscita. I casi ancora vivi a fine prova sono separati.

| Serie | Giri | Identità iniziali | Radice | Ultimo figlio, solo alberi svuotati | Alberi ancora occupati alla lettura finale |
|---:|---:|---:|---|---|---:|
| 1 | 60 | 611 | 22 / 33 / 81 | 136 / 162 / 285 su 60 | 0 |
| 3 | 180 | 1.804 | 29 / 51 / 247 | 141 / 231 / 3.405 su 180 | 0 |
| 5 | 300 | 3.010 | 34 / 74 / 285 | 412 / 3.557 / 12.730 su 181 | 119 |

Il processo Node ha inviato SIGTERM con successo 60, 180 e 300 volte. Nessuna escalation a SIGKILL. In tutti i casi l’evento exit aveva signal nullo. Si osserva quindi l’uscita dopo SIGTERM, senza attribuirle un segnale di morte che Node non ha riportato.

## Censimenti indipendenti

Ogni cella indica **processi vivi / giri interessati**. Tutti renderer salvo le eccezioni sotto la tabella. Complete tutte le 3.240 letture, nessuno zombie rilevato.

| Serie | 100 ms | 250 ms | 500 ms | 1 s | 3 s | 10 s |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 2 / 1 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| 3 | 109 / 43 | 66 / 28 | 38 / 15 | 10 / 4 | 0 / 0 | 0 / 0 |
| 5 | 854 / 293 | 822 / 288 | 789 / 279 | 708 / 259 | 363 / 157 | 256 / 119 |

A una serie, un renderer e un processo di tipo non classificato a 100 ms. A tre serie, 107 renderer e due non classificati a 100 ms, 64 renderer e due non classificati a 250 ms. A cinque serie la lettura finale conta 16 renderer in 8 giri check, 54 in 26 giri text e 186 in 85 giri value. In tutti i 119 alberi ancora occupati all’ultima lettura, ogni censimento precedente aveva almeno un superstite.

### Limiti

- `ps lstart` distingue solo i secondi. Il riuso di PID con nascita diversa è escluso, quello nello stesso secondo può risultare indistinguibile. La fotografia non include eventuali figli nati più tardi. Nessuna terminazione dedotta da un nome o da queste letture.
- Le colonne indicano obiettivi di campionamento. Con cinque serie, mediane di inizio effettivo 103, 552, 667, 1.029, 3.021 e 10.005 ms. Il completamento può arrivare rispettivamente a 3.811, 3.815, 3.814, 4.003, 7.582 e 14.472 ms. Due ultime letture value con cinque renderer complessivi iniziano a 9.999,88 e 9.999,83 ms. A tre serie nessun residuo al campione nominale dei 3 s, senza garanzia di un’uscita entro il millisecondo 3.000.
- Le letture asincrone possono sovrapporsi ai giri successivi e incidere sul carico. Il confronto con la [Notte 61](night61-replay-platforms.md) non isola l’effetto dell’osservatore. L’asserzione del banco usa la propria fotografia e un altro istante di lettura.

## Esito delle asserzioni originali

Il job resta rosso. Ogni processo esegue venti giri. Le assenze nella colonna finale riguardano il banco originale, che fotografa l’albero solo dopo le asserzioni di replay. Non sono zeri.

| Serie | Passo | Superati | Fallimenti sui residui | Altri fallimenti | Inventari originali mancanti |
|---:|---|---:|---:|---:|---:|
| 1 | check | 20 | 0 | 0 | 0 |
| 1 | text | 20 | 0 | 0 | 0 |
| 1 | value | 20 | 0 | 0 | 0 |
| 3 | check | 43 | 17 | 0 | 0 |
| 3 | text | 43 | 17 | 0 | 0 |
| 3 | value | 59 | 1 | 0 | 0 |
| 5 | check | 3 | 95 | 2 | 2 |
| 5 | text | 3 | 96 | 1 | 1 |
| 5 | value | 1 | 74 | 25 | 25 |

**212 successi, 300 asserzioni sui residui e 28 altri fallimenti.** Nel [log precedente](https://github.com/Edo771977/Atomic-Agent/actions/runs/51181436870/job/158076694454), le cinque scadenze check del primo giro e le cinque verifiche booleane del secondo non si ripetono. Si ripete la categoria dei due esiti inattesi di replay. Sono 28 casi per differenza, tutti a cinque serie. Vitest raggruppa errori uguali e il filtro ha conservato nove blocchi di errore sul messaggio del passo. **Non verificabile** la ripartizione esatta tra messaggi di scadenza, non verificabilità o altre discrepanze. Nessuna modifica di soglie, asserzioni o quarantene.
