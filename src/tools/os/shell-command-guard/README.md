# Guard dei comandi shell

Status: current
Owner: src/tools/os/shell-command-guard/

[index.ts](index.ts) combina le regole del guard. Le decisioni vengono applicate dalle autorizzazioni di shell e verify; le policy B1 e i controlli indipendenti sull'origine mantengono la precedenza. Per le operazioni protette riconosciute, requireExplicitDecision richiede una decisione monouso: una regola allow salvata non la sostituisce.

Il riconoscimento testuale delle credenziali è una difesa in profondità. La provenienza visibile e gli argomenti dello stesso comando devono formare il testo protetto: la sola lettura di un ingresso non basta. Il testo di uno scrittore o il valore assegnato nella riga può contribuire anche soltanto il nome del programma. Le letture nominate dell'ambiente usano l'assegnazione di quel nome. L'analisi non legge contenuti dal disco, dall'ambiente o dai descrittori e non esegue le stringhe esaminate. La barriera a runtime della wave W5.3 è implementata separatamente nel [CLI](../../../cli/docs/tool-runtime-boundary.md); questo guard resta la difesa testuale.

L'integrazione con la regola del marcatore conserva entrambi i lettori. I motivi precisi delle credenziali mantengono la precedenza; reset e identità indeterminate richiedono comunque il flag esplicito, indipendentemente dal motivo visualizzato. I due moduli di binding restano distinti. Le fixture combinate verificano il rifiuto prima del dispatch a livelli 1 e 5, anche con allow salvato.

## Limiti noti del riconoscimento testuale

La copertura è parziale e non equivale a un interprete delle shell o a una verifica del comportamento del processo:

- Per i lettori di file sono modellate soltanto alcune relazioni visibili con i produttori nella stessa riga; contenuti, trasformazioni e instradamenti arbitrari non vengono ricostruiti.
- I flussi tramite copie e spostamenti dei dati non sono seguiti in modo completo tra file, processi e turni.
- I percorsi calcolati e le identità risolte durante l'esecuzione non sono ricostruiti in generale.
- Le funzioni e chiamate indirette hanno una copertura locale e limitata; non viene emulato il loro comportamento generale.
- Il testo frammentato ha soltanto le normalizzazioni statiche previste, con limiti di profondità; composizioni e trasformazioni arbitrarie restano fuori dal modello.
- Gli script su disco non vengono letti dal riconoscitore per stabilire quali operazioni eseguiranno.
- Le differenze di quoting fra shell, dialetti e piattaforme impediscono di trattare la normalizzazione come una semantica universale.

Questi limiti restano propri del riconoscitore testuale; la wave W5.3 protegge ora le esecuzioni CLI contenute nel runner secondo le garanzie di piattaforma. Policy, autorizzazioni al dispatch e protezioni dei dati conservano i propri contratti; il riconoscimento testuale non dimostra una barriera a runtime. Il contratto CLI e la cronologia delle verifiche sono descritti nel [README CLI](../../../cli/README.md) e nella [revisione W5.1a](../../../../docs/reviews/w51a-review-corrections.md). La #266 non viene chiusa da questo lavoro.
