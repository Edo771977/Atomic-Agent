# W27.2b Dipendenze della task board

Status: current
Owner: docs/reviews/

## Perimetro e provenienza

[Upstream #2109](https://github.com/AtomicBot-ai/atomic-agent/pull/2109) ha quattro S. Le fonti conservano il trailer `-x`: `c891b72e066cb6c71c191fb8b1ad0e6afe015148` → `6ce945dc5` per dipendenze/HTTP con adattamento del claim, `a228ba8825f4e83271ed0daeaf9a465108e19f33` → `db8515705` per il batch, `a645a1a7cfc4d9aaf6902e96e1bb9b72ae35b3c0` → `560fc67a2` per la verifica del confine provider/budget, `41b0926da8cb0f4bf7f1ac24c61b6da6d2ca7273` → `cbafb0f66` per il caso senza sessione adattato al rifiuto del fork. Base locale `e5d78a912` di W27.2a. Il port attiva le dipendenze. L’esecuzione come assignee resta rinviata. L'INT resta fuori. Il seguito #2063 applica hold e fuse dopo l'installazione della barriera. Il POST commenti usa la rotta privata di W27.2a e i comandi CLI usano solo l’ingresso HTTP autenticato.

## Claim, scrittori e scoping

Schema SQLite v5 installa piano, archi e barriera nella stessa transazione di migrazione. L’owner o admin nominato può attivare gli archi su una card inattiva attraverso l’API già usata per modificarla. La lettura puntuale applica la stessa autorizzazione, egress e nascita ordinaria. Un arco può puntare solo a un task one-shot della stessa chat e nascita. Il predecessore deve raggiungere lo stato effettivo `completed`. L’eliminazione e il rebind invalidano gli archi coinvolti e non li rendono implicitamente soddisfatti. La sostituzione è atomica, verifica cicli e conserva gli archi precedenti se una validazione fallisce. Claims automatici e Run now passano per la stessa transazione. Una corsia visiva e un assignee non firmano né approvano il claim.

La barriera contiene un trigger SQLite. Un ticket transitorio identificato da task, orario e numero del tentativo viene consumato solo durante la scrittura del claim. Nella stessa transazione il writer nuovo registra il nonce durevole di W27.2a. A FIFO acquisita il runtime richiede la prova ancora valida prima di entrare nel turno. Un writer v4 già aperto può proseguire col lavoro ordinario. SQLite gli impedisce di prendere una card protetta, anche con prerequisiti completati. La riapertura di v4 sul DB migrato viene rifiutata. Un writer precedente con un claim già in corso impedisce al nuovo di attivare gli archi per quella card.

## Commenti e CLI

Il POST sul thread della singola card accetta solo il testo. Il server assegna il ruolo `person` e verifica nuovamente autorizzazione, egress e nascita prima dell’append atomico. Il vecchio lettore già aperto continua a leggere i commenti agent e omette il nuovo tipo di riga. L’elenco globale e i prompt restano privi del thread.

`task board`, `move`, `comment`, `assign` e `depends` attestano la provenienza OS del processo prima di ottenere una credenziale. Riutilizzano il serve loopback verificato mediante PID, nascita e porta nella stessa cartella. L’operatore fornisce il bearer esplicitamente dall’ambiente o con `--api-key-stdin`. Tutti i controlli HTTP restano attivi. `assign` modifica solo l’etichetta.

## Hold e fuse #2063

`tasks.block` associa un intento al nonce attivo nella stessa transazione di corsia e commento. Un successivo `tasks.request_review` dello stesso tentativo lo ritira. La corsia impostata da HTTP rimane visiva. Il runtime può sospendere solo il retry o la nuova ricorrenza che l'esito di quel tentativo avrebbe accodato. Claim, nonce, stato e nascita sono ricontrollati dentro la transazione. Una ricorrenza sospesa salva anche il prossimo orario e il reset del budget. Il registro best effort delle esecuzioni non concede autorità.

Il fuse usa tre fallimenti attestati consecutivi mentre esiste ancora un retry. La nota contiene un motivo fisso. La migrazione v6 estende il fence ai record di lifecycle. Il writer precedente riceve un rifiuto esplicito, così il suo drain passa alla card successiva. La cancellazione e il recupero eliminano l'intento e interrompono la serie. Resume e Run now ripartono dopo la pausa senza ereditare il conteggio. Le prove iniettano un errore prima del commit di retry e ricorrenza, poi riaprono il database. La riapertura dopo il commit mantiene la sospensione.

## Enforcement ancora richiesto per l’assignee

I profili fork dichiarano prompt, modello e tool. Non hanno limiti di spesa/tempo/passi propri. Il pin di `createFallbackCompleter` limita la catena principale. Deve comunque essere consentito dalla policy della sessione e non rappresenta una policy per tutti i consumatori ausiliari. `taskMaxCostUsd` entra nel tetto del loop e nella contabilità task. Il ledger fisico di `runtime/bootstrap.ts` viene aperto con i limiti del run mode. `createRequestBudgetScope` ricade in `meter` senza prezzi ammessi o supporto dell’adapter per ogni send, e può usare `soft` senza un tetto effettivo di output. La spesa può quindi oltrepassare il limite prima della verifica successiva.

Per un caso assignee positivo occorre portare il min dei limiti espliciti del profilo e del task nel ledger attestato del turno, richiedere ammissione hard prima di ogni invio principale e ausiliario e rifiutare i link senza prenotazione o pin comprovati. Il filtro dei tool deve intersecare il profilo e la policy vigente di sessione, senza offrire auto-approvazione o C1e. Finché questo contratto manca, il valore assignee resta presentazione e il task ordinario segue il suo provider e budget esistenti.

## Verifica

Le fixture usano SQLite temporaneo e loop/model stub. La prova supplementare carica le classi TaskStore e schema v4 da `e5d78a912` in moduli temporanei, apre il writer prima della migrazione, prova attivazione concorrente, rifiuto legacy prima e dopo completamento della dipendenza, claim ordinario, claim v5 e rifiuto al riavvio di v4. L’API e il cambio di nascita alla FIFO sono verificati senza servizi reali.
