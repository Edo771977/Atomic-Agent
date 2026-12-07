# Consenso non delegabile della persona

Status: current
Owner: docs/reviews/

Decisione del proprietario: 7 dicembre 2026, notte 5. Progetto B1, prima del codice B2 e di ogni API che lo consumi. Base esaminata: fork `7172e2cf4`, upstream `20efc5861`. La [decisione #475](https://github.com/Edo771977/Atomic-Agent/issues/475) resta distinta dai prerequisiti riaperti.

## Minaccia e confine

Il bearer serve autentica un client, non la presenza di una persona. Può essere copiato in un figlio, in `atag launch`, in un helper o in un worker. Anche un token owner valido e una decisione `ApprovalGate.resolve` non attestano una decisione locale della persona. Sono necessari entrambi i controlli quando un'operazione richiede sia autorizzazione ordinaria sia consenso persona.

| Richiedente | Può fare | Non può fare |
|---|---|---|
| Persona dalla TUI locale verificata | Esaminare una singola azione e confermarla sul presenter locale fidato | Trasformare la conferma in un grant permanente, riusarla su un'altra azione o ignorare un deny B1 |
| Client HTTP con bearer owner o nominato | Usare le route e gli scope già autorizzati | Dichiararsi persona con header/body, risolvere una conferma locale, ottenere un grant dal bearer |
| Figlio o worker, anche con bearer owner e stdin TTY | Usare le capacità espressamente delegate | Acquisire o consumare consenso persona; attendere una richiesta invisibile; ereditare credenziali/handle persona |
| Plugin, ToolHook, futuro hook di sessione o MCP | Proporre lavoro attraverso il dispatch del runtime | Installare il presenter, risolvere una decisione o essere riclassificato come input locale dalla propria risposta |
| Canale, incluso Telegram del proprietario | Usare pairing e approvazioni del proprio canale | Conferire consenso persona per segreti, regole o memoria con pulsanti, testo, callback o allegati |
| Sidecar NDJSON / desktop | Usare i messaggi e le approvazioni esistenti | Aggiungere `persona: true` a un frame o trattare `approval_response` come prova locale |

Il controllo del processo locale riusa l'identità OS e la scoperta dei runner di W5.3 tramite `isVerifiedOperatorProcess`; il marker child è solo un rifiuto aggiuntivo. Identità indeterminata, worker o runner registrato significano rifiuto. Una variabile cancellata, una forma di oggetto corretta e `isTTY` da soli non sono prove sufficienti.

Il trusted computing base comprende runtime, composizione e presenter locale. Codice nativo arbitrario eseguito nello stesso processo o un account OS già compromesso può intercettare input e memoria: questa proposta non lo isola. Plugin/MCP/hook rimangono esclusi tramite le interfacce che il runtime espone; non ricevono il lato locale della capacità. Importare un modulo privilegiato e darlo a un plugin violerebbe il contratto di composizione, anche se il bearer fosse corretto.

## Alternative confrontate

| Alternativa | Vantaggi | Rischi e costo |
|---|---|---|
| Conferma locale e ricevuta opaca solo in memoria | Nessun nuovo segreto serializzato, nessuna route di risoluzione, azione e consumo nello stesso host; revoca alla chiusura | Richiede presenter TUI/TTY fidato e composizione che non esponga il lato locale ai delegati |
| Token persona breve trasferito al client HTTP | Consente un'azione remota dopo una conferma locale | Occorrono binding a client, origine e azione, anti-replay, trasporto fuori da URL/log/env, quote, revoca e difese CSRF; copiarlo nel client erede delega di nuovo autorità |
| Solo `requireExplicitDecision` sul gate ordinario | Riusa UI e canali esistenti | Insufficiente: HTTP, NDJSON e bridge di canale possono già risolvere quel gate; prova una decisione esplicita, non la persona locale |

Scelta B2: prima alternativa, come primitiva senza API consumatrici. Non si introduce un token HTTP. La ricevuta è un oggetto opaco congelato, registrato in una WeakMap privata dell'istanza. Una copia JSON, un oggetto ricostruito e una ricevuta di un'altra istanza non hanno autorità. Il lato delegato non può emettere né consumare ricevute.

## Contratto della primitiva

Soltanto il bootstrap TUI crea l'istanza locale. La CLI ordinaria non può provare di essere stata avviata direttamente dalla persona. Conserva privatamente il lato `local`; ai futuri ingressi si consegna soltanto un lato delegato che rifiuta. Nessun campo `actor`, `human`, `surface` o `isTTY` ricevuto da HTTP/tool/NDJSON sceglie il lato locale. La primitiva non viene registrata come tool, esportata nel runtime pubblico o installata su un canale.

Un'azione immutabile contiene un'operazione da un enum chiuso, un identificatore opaco della risorsa, la revisione/digest dello stato da modificare e il digest del contesto (chat e sua nascita, scope quando pertinente). I digest sono calcolati dal futuro consumer dopo la validazione, mai accettati come attestazione da un client. La primitiva limita e valida questi campi prima di coinvolgere il presenter. Non contiene valori di segreti, testo di email, fatti o script.

Il consumer fornisce la preview completa già mascherata, entro 4096 byte UTF-8. La primitiva calcola SHA-256, lo include nella chiave e passa lo stesso testo immutabile al presenter. Al consumo ricalcola il digest. Nomi segreti riservati vanno resi come etichette protette, senza leggere il valore per costruire la domanda.

La persona deve confermare esplicitamente; risposta assente, errore, cancel, decisione automatica e grant salvato non producono una ricevuta. Il presenter deve usare il vero evento locale, non una callback pilotabile da tool/canali. Con stdin non TTY o processo non verificato il presenter non viene chiamato. Con un presenter configurato, la TUI verifica una sola volta la provenienza su console Linux fisica, attraverso shell di sistema e login privilegiato diretto di init. Ricontrolla parent, gruppo, sessione e terminale alla richiesta e al consumo. PTY, Windows, macOS e catene non verificabili ricevono un rifiuto. Il terminale condiviso con un MCP stdio resta un rischio: TIOCSTI può iniettare input dove il kernel lo consente. Prima di attivare consumer occorre separare il terminale o provare che questa iniezione è disabilitata.

La ricevuta dura al massimo 30 secondi dalla conferma, misurati con clock monotono. È vincolata al record completo e alla sua istanza, non serializzabile come capacità, monouso. Ogni tentativo di consumo la ritira prima di confrontare l'azione: un tentativo sbagliato non lascia un credito utilizzabile. Revoca del frontend, Stop e shutdown invalidano ricevute e conferme pendenti; una risposta tardiva non può crearne una nuova. Il numero di richieste pendenti è limitato a uno per istanza; non esiste coda invisibile né un timer che tenga vivo il processo. Una conferma ha anche un limite finito di attesa; il timeout interrompe la presentazione e ignora le risposte tardive.

Il consumer consuma immediatamente prima del punto di effetto, sotto il proprio lock. Poi ricontrolla revisione, nascita, policy, scope e cancellazione. Una ricevuta consumata non viene restituita neppure se la scrittura fallisce: un retry richiede nuova decisione. La primitiva non esegue operazioni, non salva file e non registra log; gli ingressi restituiscono soltanto un rifiuto a vocabolario chiuso.

## Integrazione con i contratti del fork

- **ApprovalGate:** rimane il gate ordinario. La ricevuta persona non è un `ApprovalDecision`, non chiama `resolve`, non crea grant `session`, `shape` o `always` e non cambia i livelli. Anche livello 5 e saved allow richiedono il secondo gate dove previsto. Deny e policy worker precedono la domanda persona.
- **B1/policy e read scope:** sono controlli indipendenti prima della presentazione e ancora prima dell'effetto. Il consenso non autorizza path protetti, rete proibita, provider non ammessi o letture oltre lo scope.
- **W5.3:** la scoperta OS e il runner attestato aiutano a rifiutare i figli. Il socket `tool-consent-channel` e i suoi crediti continuano a valere solo per il consenso CLI ordinario; non diventano crediti persona. Nessuna modifica a shell o `command-job.ts`.
- **Canali:** il routing per sessione e le normali approvazioni restano propri di ciascun bridge. Una richiesta che necessita consenso persona restituisce indisponibile sul canale; nessun ponte trasforma un pulsante Telegram in conferma locale.
- **NDJSON:** nessun nuovo metodo o evento di risoluzione. La ricevuta non appare in stdout, payload, SSE, trace, environment o record runner. Un futuro frontend desktop richiede una progettazione IPC nativa separata, non il riuso di `approval_response`.
- **Memoria e contenuto esterno:** taint, nonce frame, callback outside-content, memory-disabled e read scope rimangono necessari. Il testo esterno non è una sorgente di conferme e non viene mostrato come testo di controllo fidato.

## Operazioni da coprire

| Operazione | Regola per il successivo consumer |
|---|---|
| Lettura di un segreto | Consenso locale per singolo nome/versione e destinazione; valore soltanto al consumer autorizzato, mai al prompt o ai log. Nessun listing con valori impliciti |
| Scrittura di un segreto | Consenso sul nome/destinazione e digest della revisione; input attraverso percorso credenziali protetto. Non includere valore o hash del valore nella ricevuta |
| Cancellazione di un segreto | Consenso per nome/versione; controllo della versione sotto lock. Nessun delete globale implicito |
| Refresh di un segreto | Nuova azione, nuova conferma e policy sull'origine effettiva di ogni richiesta. Una lettura non concede refresh |
| Regola di approvazione persistente | Consenso sul digest canonico della regola completa e sul progetto; mostrare conseguenze e diff. Saved allow, auto e normale `approval_response` non bastano |
| Salvataggio dei fatti | Review bounded, nessuna preselezione totale, scelta esplicita per i fatti effettivamente mostrati; digest del sottoinsieme e scope, memory-disabled ricontrollato prima del commit |
| Ripristino della memoria | Consenso su tipo, ID/revisione, destinazione e scope; nessuna resurrezione di fatti disabilitati o invisibili; memory-disabled rifiuta |
| Fallback locale persistente | Scelta locale riferita alla configurazione effettiva e ai modelli ammessi; non equivale a scaricare pesi o attivare un server esterno |

Ogni operazione ha il proprio valore enum. Lettura, scrittura, cancellazione e refresh non condividono ricevute. Non si introduce l'API dei segreti nella notte 5.

## Frontend e indisponibilità

| Ambiente | Comportamento |
|---|---|
| TUI locale | La futura composizione passa solo eventi tastiera/mouse locali al presenter dedicato; nessun `runTurn` può sintetizzarli. Serve una prova d'integrazione prima di attivare un consumer |
| Senza TTY / headless | Rifiuto immediato e fail-closed, anche con bearer owner, saved allow o `--yes`; nessuna lettura da pipe come conferma |
| Serve | Le route HTTP sono delegate e non ottengono il lato locale. Un serve avviato da terminale non rende persona le sue richieste HTTP |
| Desktop / sidecar | Rifiuto finché manca un canale nativo con attestazione dell'evento utente. NDJSON e un webview flag non sono sufficienti |
| Worker, plugin, hook e MCP | Rifiuto immediato, senza attendere UI; env e payload non contengono capacità persona |

B2 senza consumer non modifica l'interfaccia TUI, la CLI o la compatibilità HTTP/NDJSON. Il test positivo del presenter locale certifica il contratto in-process; non certifica un IPC desktop ancora assente.

## Ordine delle importazioni sbloccabili

1. **B2:** primitiva isolata e un test del contratto delegato comune, più verifiche del presenter locale TUI, TTY assente, azione diversa/replay, scadenza, Stop e assenza di segreti nei log. Dipende da questa PR B1. Nessuna API consumatrice.
2. **#1624**, preferita come primo consumer: regola manuale con digest della regola, transazione/versione, route bearer/admin e conferma locale separata. In alternativa **#1576**, soltanto scelta fallback; mai entrambe come prima wave.
3. **#1642**, poi **#1661** e **#1670**, dopo il prerequisite C3a: input bounded, ownership job e review effettiva prima della memoria. Il consenso da solo non corregge parser o scope.
4. **#1708**, per tipi di restore separati, dopo memory-disabled/read scope e conservazione dei metadata.
5. **#1671**, API/CLI segreti, in una notte successiva: percorso credenziali, inventari, refresh/origini e test per ogni verbo prima dell'attivazione.
6. **#1877**, poi **#2072**, riferimenti ai segreti soltanto quando il resolver protetto e gli effettivi consumer applicano la nuova autorità. Nessuna espansione implicita nei prompt.
7. **#1855** resta solo progetto nella notte 5; poi **#1901**, **#2024/#2107**, **#2113**. Ogni script richiede hash/comando e nuova conferma dopo una variazione.

Anche i rapporti che citano «confine persona» (ad esempio trust Hermes #1639, ACP #1646, pubblicazione Linear #1840, model-share #1856 e pairing #1875) richiedono una verifica consumer specifica; nessuna viene dichiarata automaticamente sicura o portata da B2. Le esclusioni #475 restano esclusioni anche se questa primitiva diventa disponibile.

## Prove richieste prima dell'attivazione

Test prima del codice, senza confronti di tempo assoluto. I test della primitiva usano clock monotono controllato e presenter locale isolato; le prove dei consumer devono attraversare gli ingressi reali, compreso un figlio con bearer owner, senza affidarsi a un campo `actor` inviato dal client. Ogni nuovo file di test è classificato nel gate Windows in ordine alfabetico. Nessuna modifica a grammatica, descrizioni tool o prefisso stabile è necessaria per B2 isolata.

Un rifiuto non registra il payload o l'eccezione del presenter. Le sentinelle devono coprire logger, stdout/stderr, serializzazione della ricevuta e report, oltre al token e al valore di un segreto. Lint, import checker, test types senza nuovo debito, docs, aree toccate, prompt e gate Windows precedono ogni PR; i fallimenti identici su main vanno riprodotti e riportati. Ogni branch viene confrontato con main e con le altre proposte tramite `git merge-tree --write-tree`.
