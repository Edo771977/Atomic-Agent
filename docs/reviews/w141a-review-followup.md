# W14.1a: correzioni di revisione

Status: current
Owner: docs/reviews/


In cloud il corpo corrente delle istruzioni del progetto viene sottratto dalla riga conversation, perché ha già la propria riga project instructions. Ogni token compare in una sola riga, mantenendo la tolleranza preesistente fra righe e totale.

Import upstream #1935 con `cherry-pick -x`: `ca17fdb5e1564e9ab99838c4e6b648b45e3f6398`. La correzione cambia solo il conteggio diagnostico: journal, testo inviato, totale, costi delle coppie e budget di compattazione restano invariati. Etichette autorizzate e visibilità HTTP della #310 sono conservate.

## Correzioni e prove prima del codice

Main `0fc735848` è stata unita nel commit `f5e65f3c3` prima della pubblicazione. I commit di correzione seguenti sono distinti per problema; autore del fork con indirizzo noreply.

### 1: conteggio doppio nella riga cloud — `413bb2756`

I quattro casi local/cloud con istruzioni piccole/grandi confrontano lo scarto righe/totale col prompt senza progetto (tolleranza 2 token), misurano il corpo realmente inviato e confrontano gli hash del prefisso stabile. Prima della correzione falliscono i due casi cloud; i casi local passano già.

Fail-before: `project-instruction-counts.test.ts`: project instruction accounting without prompt diagnostics counts project content in one row only: cloud=true, size=20; `project-instruction-counts.test.ts`: project instruction accounting without prompt diagnostics counts project content in one row only: cloud=true, size=12000. Le stesse regressioni passano dopo la correzione.

### 2: dimensione effettivamente inviata in local e cloud — `c215f0b08`

Scelta documentata nel README: local mantiene PROJECT_SECTION_MAX_TOKENS = 1500; cloud conserva tutto il corpo. tokens.project misura il testo effettivamente inviato, quindi per istruzioni grandi i valori possono differire. Il test di contratto è stato eseguito prima della documentazione e passava già: questo punto non cambia il codice di produzione e non ha un fail-before artificiale.

Test di contratto già verde prima della modifica documentale; nessuna modifica di produzione.

## Verifica finale

`npm run lint`, `npm run imports:check`, `npm run typecheck:tests` e `npm run docs:check`: passati. Il controllo dei tipi conserva 666 diagnostiche preesistenti, senza nuove allowance.

Comando completo richiesto: `npx vitest run src/prompt src/session src/tui src/http scripts/run-windows-core-tests.test.ts`. Linux: **8,518 passati, 0 falliti, 17 skip**, 746 file. Windows: **8,505 passati, 14 fallimenti preesistenti, 16 skip**, 746 file. Tutti i nomi dei fallimenti Windows coincidono con main pulita nello stesso ambiente. Nessuna esclusione o riclassificazione aggiunta; i nuovi file di test sono nel gate critico Windows.

## Limiti documentati

Nessun testo delle istruzioni viene copiato nella diagnostica. Restano i test con sentinelle nel nome/corpo e namespace MCP contraffatto, e i test HTTP dei ruoli. Il conteggio totale cloud include ancora l’intero journal, compresa la cornice di protocollo; la correzione conserva lo scarto preesistente delle righe, anziché inventare token di contenuto.

[Risultati e nomi dei test, in JSON](w141a-review-followup.json). Le prove iniziali di import restano nel precedente resoconto, esplicitamente marcato come snapshot iniziale.
