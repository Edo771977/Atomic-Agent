# Import upstream — notte 21

Status: current
Owner: docs/reviews/

Attività e prove **12 dicembre 2026**, Europe/Rome. Il nome di consegna richiesto
`2026-12-25` e quello dello studio `2026-12-13` indicano la sequenza, non la data
delle prove; i JSON usano la data reale. Partenza da main aggiornata
**823973e352**, con #582–#585 già unite e verificate dal proprietario. Nessuna
unione eseguita da questa chat. Worktree nuovo, nessun branch preesistente
modificato; project-path-rules e preferiti cloud della #437 intatti.

Letti AGENTS root, src/tools/AGENTS e README, scripts/AGENTS e README, README LSP,
fork-scope, fattibilità Windows, studio runtime, entrambi i JSON protocollo,
rapporti notti 19/20 e i tre fixture/script richiesti. Le nuove prove native sono
seriali; nessun renderer, Vitest, typecheck o inventario upstream viene eseguito
contemporaneamente. Non vengono terminati processi personali per liberare l'host.

## Fase 1 — A2 non stabile

[Studio completo](../plans/windows-lsp-a2-2026-12-13.md),
[tutte le misure e le sequenze sicure](../plans/windows-lsp-a2-2026-12-12.json).
Le prove native sono **eseguite**; i test dell'assessor sono **simulati**.

| Scala / controllo eseguito | Esito |
|---|---:|
| Controllo invariato di main: initialize / hover / shutdown | 20/20 ciascuno |
| Controllo invariato di main: accettazione diagnostica cambiata | 0/20 |
| Primo controllo corretto completo | 20/20 |
| Secondo controllo corretto completo | 20/20 |
| Eco confinato sulle pipe ereditate | 20/20 |
| Initialize confinato | 0/20 |
| Figlio tsserver / hover / diagnostica / shutdown pulito come gradini successivi | non eseguiti |

Il banco precedente scartava una diagnostica realmente ricevuta: il server
pubblica `file:///c%3A/...`, mentre il client confrontava esattamente
`file:///C:/...`. Anche Uri.LocalPath produce due forme diverse su questo host.
Il nuovo confronto Windows normalizza la stessa destinazione e continua a
richiedere URI del file modificato, errore atteso, didChange versione 2 e la
versione corrispondente quando il server la pubblica. Il server installato omette
quel campo opzionale: non si dichiara che abbia restituito la versione 2.
Il client risponde alle richieste del server e separa le due direzioni degli ID.
tsconfig e contenuti restano fixture proprie; la traccia conserva soltanto
metodo, id, durata e direzione, mai payload o contenuti dei file.

Il client ora resta sull'host e parla con il vero server lanciato direttamente
nell'AppContainer. Il vecchio client annidato introduceva un ulteriore spawn
confinato prima del protocollo. Il controllo corretto misura initialize mediana
**257 ms**, massimo **285 ms**, prima diagnostica mediana **1079 ms**, massimo
**1150 ms**. Limite nativo **10000 ms invariato**, uguale nelle due modalità;
nessun numero del positivo giustifica di alzarlo.

Il primo gradino che fallisce è **initialize, dentro child_process.fork e prima
di un figlio tsserver osservato**. Il campionamento del job a 2 s vede Node server
e un helper console: entrambi hanno il SID del profilo, TokenIsAppContainer e
zero capability. L'helper console non viene chiamato tsserver. I timeout
terminano il job; questo è cleanup forzato, non shutdown LSP riuscito.

## Ipotesi e limite osservato

Le sonde dirette eseguite isolano scritture temporanee/locali, fs.watch, lib.es5,
identità runtime, namespace pipe, spawn senza pipe e spawn stdio/IPC. Ogni
risultato finale e ogni controllo positivo ha venti righe nel JSON. Le prove
preliminari, compresi gli errori del fixture, sono conservate a parte e non
entrano nei conteggi finali.

Le scritture nell'ambiente ereditato, la creazione/chiusura del watcher e la
lettura della libreria funzionano. Lo spawn semplice riproduce il problema senza
TypeScript, @types, cache o watcher: nessuno di questi è necessario a quel
fallimento. Ciò non certifica la futura consegna degli eventi watcher o una
sessione semantica completa. Le dieci variabili base risultano presenti; i
controlli non confinati usano lo stesso ambiente minimo.

Node è **v26.13.1, libuv 1.52.1**. Le pipe uniche nel namespace globale falliscono,
quelle sotto LOCAL riescono. Lo
[stesso sorgente versionato](https://github.com/nodejs/node/blob/v26.13.1/deps/uv/src/win/pipe.c)
ritenta access denied come collisione fuori da LOCAL; la
[segnalazione upstream](https://github.com/nodejs/node/issues/66374) documenta
questo hang AppContainer. È una spiegazione specifica compatibile con le misure,
non una prova eseguita di un runtime aggiornato: nessun binario viene sostituito,
patchato o scaricato. Non si aggiunge alcuna ACE per aggirare il namespace pipe.

Separatamente, process.execPath corrisponde al Node di sistema ma stat di quel
file restituisce EPERM; directory e cwd sono verificabili. Spawn con stdio
ereditato o ignorato ritorna ENOENT. Il lancio nativo dello stesso exe funziona.
Non si attribuiscono automaticamente queste differenze alla stessa causa.
Le varianti dell'ambiente del profilo e i loro limiti sono nello studio/JSON;
la variante con percorso ottenuto dall'API dà ancora ENOENT 20/20 nelle scritture
temp/locali e initialize termina prima di fork 20/20. Non è una correzione
riuscita e la mappatura/accessibilità di quel percorso resta irrisolta. Le
scritture ereditate funzionano 20/20 senza riparare lo spawn. Una cartella non
scrivibile non viene etichettata come ipotesi esclusa.

Sentinel fratello/home: si contano soltanto i probe con risultato e controllo
ordinario/lib riusciti. ACL utente confrontate byte-identiche dopo la rimozione
delle sole ACE aggiunte; descrittori runtime di sistema confrontati senza
modificarli. Audit finale dei job e rimozione profili sono riportati nel JSON.
Le **420 righe finali** conservano ACL identiche e job vuoti; **320 probe di
lettura validi** leggono ordinary/lib e negano fratello/home. Audit eseguito alle
**20:10:01 UTC**: zero Node corrispondenti, profili, cartelle profilo, cartelle
temporanee e file sentinel del prefisso dedicato. Non è un censimento dei dati o
processi personali.
Nessuna affermazione di rete: server spia e prova di rete **non eseguiti**.
Nessuna attestazione di assenza nei sink personali o di produzione mai esercitati.

## Fase 2 e raccomandazione

**Fase 2 non avviata**, perché il prerequisito A2 fallisce. Non esiste una PR
Windows di produzione da presentare come pronta, né una nuova opzione o journal
ACE. os.code.lsp isolato continua a rifiutare su Windows; Pyright e tutti i
default restano quelli di main. Recovery dopo taskkill /F e matrice nativa
symlink/8.3/unità non-C/sottocartelle/spazi di produzione sono **non eseguiti**.
Nessuna istanza personale dell'agente è terminata; eventuali future prove di
crash devono usare istanze/state dir dedicate e il gate esplicito.

Proposta al proprietario: **chiudere #1905 Windows con questo limite**, senza
chiamarlo implementato. Non si chiude l'issue da questa chat. Per riaprire:
runtime di sistema preparato separatamente, pipe dei figli e identità exe
verificate, scala completa e due serie consecutive 20 controlli + 20 confinati.
Stima condizionata: una notte di nuovo banco con runtime già preparato; poi
2–3 notti per backend, recovery transazionale e matrice se A2 passa. Un upgrade
non è certificato come soluzione di entrambi i limiti osservati.

Renderer #2047 Windows non toccato. Esclusioni #475, consenso persona congelato,
nove consumer spenti e broker non costruito invariati; #1855/#1867 rinviate.
Nel [ledger](upstream-import-2026-12-12-night21-ledger.json) cambia soltanto la
riga operativa #1905 Windows e la relativa stima; le altre decisioni della notte
20 sono conservate. Nessuna nuova certificazione delle 355 identità storiche.

## Upstream, PR e verifiche

upstream:status iniziale **eseguito**, fork `823973e352`, upstream `898d119caf`,
**1034** commit: **119 identical / 21 presente / 66 pulito / 828 conflitto**.
upstream:status finale **eseguito** con fetch reale: stessi ref e conteggi,
**zero nuovi commit da classificare**. Le due snapshot sono vincolate tramite
SHA-256 nell'evidenza della consegna.
La compatibilità merge-tree resta testuale, non un audit di sicurezza.

La lettura GitHub iniziale trova aperta soltanto
[#437](https://github.com/Edo771977/Atomic-Agent/pull/437): base main, titolo
storico privo di livello ([sicurezza] prudenziale), Test **failure**, TUI,
Self-host e Bubblewrap **success**. Branch intatto, fuori dall'ordine di questa
notte. Unica proposta nuova: **[doc/test] Fase 1 + rapporto**, base main diretta;
nessuna PR impilata e nessun merge da eseguire. Il numero e lo stato CI dopo il
push sono nella descrizione della PR e nell'evidenza finale.

Gate locali **eseguiti e superati**: lint, imports:check (3097 moduli, zero cicli),
typecheck:tests (**659 debiti invariati, nessun errore nuovo**), docs:check e tipi
degli script. Test simulati mirati **56/0/0**; nuovi test **43/0/0 per venti
ripetizioni**; src/prompt **467/0/0**. Il test-first dell'assessor registra prima
**30 passati / 11 falliti**, poi **41 passati / 2 falliti** sui JSON nulli, prima
delle rispettive correzioni. Un avvio iniziale di Vitest nel sandbox rifiuta il
file cache .vite-temp con EPERM, prima di eseguire test: è un limite del runner,
non un difetto LSP o un test nascosto. Rieseguito con accesso al worktree dedicato.
Il confronto del ledger e merge-tree sono registrati nell'evidenza finale.
merge-tree --write-tree **eseguito**: zero conflitti con main. Con #437 restano
gli stessi tre conflitti già presenti fra main e #437: upstream-2026-11-triage.md,
agent-loop.ts e tui-command.ts. Nessun file nuovo li introduce; non si dichiara
compatibilità globale senza conflitti né si modifica il ramo riservato. Una sola
PR propria, nessuna coppia di PR interne da impilare.
L'[evidenza della consegna](upstream-import-2026-12-12-night21-evidence.json)
vincola i ref, i digest e gli esiti delle verifiche.
Nessun test è disattivato, saltato o quarantinato ad hoc; timeout e assert non
vengono allentati. W10.2 complete-step cost e sandbox-git-integration non toccati.
Mutazioni **0 introdotte**, livello doc/test. Nessun catalogo, schema, grammatica,
hash del prefisso o mirror sidecar modificato. Autore noreply, nessun trailer di
modello e UTF-8 senza mojibake. La suite completa locale non è richiesta da una
base impilata; non viene dichiarata eseguita se non compare nell'evidenza.
