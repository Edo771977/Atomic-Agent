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

## Notte 6: provenienza della console e decisione A1

Verifiche del 7 dicembre 2026 (Europe/Rome); il rapporto richiesto mantiene il nome 10 dicembre. Base runtime proposta #478 `f226a7d7c`, documento #477 `7052c55a2`; main fissato `d04936f0f`. Nessun consumer è attivo.

### Evidenza e limiti

**Osservazione diretta delle sorgenti versionate**, non dei processi di una distribuzione: [util-linux v2.40, login.c](https://github.com/util-linux/util-linux/blob/c1c1ab8b8e67e04ee293d4cf5679430a5b174bb8/login-utils/login.c#L1086-L1177), funzione `fork_session`, chiama TIOCNOTTY prima del fork; il parent chiude gli fd e attende, il child chiama setsid, riapre il terminale e usa TIOCSCTTY. Questo spiega il rifiuto della catena util-linux da parte del gate attuale. Non si generalizza a tutte le versioni/package di Fedora, Arch, RHEL o Debian.

[shadow 4.15.3, login.c](https://github.com/shadow-maint/shadow/blob/d63956d64020cfdf4dd18d87140f699518ca661e/src/login.c#L1147-L1180) fa fork sotto USE_PAM e lascia il parent in wait; il child chiama setsid/TIOCSCTTY soltanto se getppid è 1. Con PAM e parent login vivo conserva quindi la sessione ereditata. La configurazione senza PAM può fare exec della shell senza lasciare un antenato login: il gate può rifiutare anche shadow. Nessuna attestazione di compatibilità con una distribuzione Ubuntu viene dedotta da questo file.

**Nessuna catena pid/sid/tty reale osservata.** L'host disponibile è Windows; Docker CLI non trova il daemon Linux. WSL elenca soltanto docker-desktop, senza una distribuzione di prova. Non si avviano servizi o login di sistema per simulare una prova nativa.

**Simulazioni inerti derivate dalle sorgenti**, con numeri ipotetici (tty 1025 = tty1):

| Caso | PID | PPID | SID | TTY | Immagine | Gate corrente |
|---|---:|---:|---:|---:|---|---|
| util-linux parent | 2 | 1 | 2 | 0 | /bin/login, uid 0 | rifiuta |
| util-linux child dopo exec | 8 | 2 | 8 | 1025 | /bin/bash | — |
| TUI nella console util-linux | 100 | 8 | 8 | 1025 | processo TUI | — |
| shadow PAM parent | 2 | 1 | 9 | 1025 | /bin/login, uid 0 | ammette la fixture |
| shadow PAM shell | 8 | 2 | 9 | 1025 | /bin/bash | — |
| TUI nella console shadow | 100 | 8 | 9 | 1025 | processo TUI | — |

Il test host prova il rifiuto util-linux attuale e il caso shadow simulato. Non esercita autenticazione, PAM, init, ACL o un vero terminale. Nessun exploit o rilancio operativo della catena hook/PTY/setsid è eseguito.

### Opzioni

| Opzione | Ammette / rifiuta | Difese e limiti |
|---|---|---|
| (a) Login senza tty e figlio diretto session leader sul ttyN verificato | Ammetterebbe la forma util-linux e la forma shadow attuale; manterrebbe il rifiuto di /dev/pts, SSH/tmux e OS non supportati | Blocca la fixture hook → script/PTY anche dopo reparenting se resta il vincolo fisico ttyN. Occorrono identità/start time coerenti per login e figlio, non solo PID. Non impedisce sovrascrittura della preview via /dev/tty o ptrace same-uid; nessuna prova nativa disponibile certifica il nuovo ramo. |
| (b) Nessun antenato atag, con subreaper obbligatorio e attestato | Potrebbe accogliere normali terminali soltanto dopo un progetto ulteriore; qui i PTY resterebbero vietati | La sola assenza di atag è insufficiente: dopo l'uscita del genitore, una fixture double-fork può perdere tale antenato. PR_SET_CHILD_SUBREAPER sul runtime vivo conserva l'ascendenza degli orfani anche attraverso setsid; non prova la persona, non isola /dev/tty o ptrace e deve coprire tutti i lanci. |
| (c) Conferma fuori banda separata dai figli | Consentirebbe un frontend con canale autenticato dedicato; assenza del canale resta fail-closed | Se input e visualizzazione sono realmente inaccessibili ai figli, non dipende dalla catena login e resiste alla fixture hook/PTY/setsid e alla scrittura sul tty. Una notifica desktop generica o un codice sullo stesso tty non bastano. Occorre isolare anche il processo del canale da ptrace dello stesso uid; il canale deve legare azione/digest, scadenza, monouso e cancel. |

La [semantica Linux del subreaper](https://man7.org/linux/man-pages/man2/PR_SET_CHILD_SUBREAPER.2const.html) riguarda il chiamante: sopravvive a exec, non è ereditata dal fork. Un helper avviato *dopo* Node non può rendere subreaper il suo parent. Node non espone prctl nella sua [API process](https://nodejs.org/docs/v26.13.1/api/process.html). Il fork usa già un wrapper Python/ctypes opzionale in `src/sandbox/tool-runner.ts` prima dell'exec del runner: è una chiamata nativa preesistente, non una capacità pura Node. Il fallback per sessione/gruppo non attesta l'adozione; non basta riusarlo come condizione negativa globale. Un launcher pre-exec obbligatorio richiederebbe una decisione sulla distribuzione e prove Linux.

**Raccomandazione unica: (c).** Lasciare il gate com'è e nessun consumer; non allargare ai PTY. **Domanda al proprietario: approvi un progetto del canale fuori banda con display/input e processo isolati dai figli, oppure vuoi mantenere il consenso indisponibile?** La domanda riguarda un futuro progetto, non l'autorizzazione ad attivare consumer ora. B (#1624) saltata perché A1 resta aperto.

### A2–A3: test e mutazioni

`src/tui/persona-consent-host.test.ts` usa soltanto record /proc inerti: parent, gruppo, sessione, terminale, fd0 e fd1 sono variati separatamente prima della presentazione, dopo conferma e prima del consumo. Il controllo positivo evita un falso verde fail-closed. Sostituire la closure di recheck con true rende rossi 18 test; ripristinata la sorgente, 21 test host verdi. Il caso PTY resta rifiutato.

La preview ora contiene 2049 veri caratteri é: 2049 unità UTF-16, 4098 byte UTF-8. Il test asserisce entrambi i lati del limite e diventa rosso rimuovendo soltanto Buffer.byteLength (1 fallimento su 21 test). Su main i moduli non esistono: i due file nuovi/corretti falliscono al caricamento, distinto dalla prova comportamentale sui mutanti. Nessuna mutazione è lasciata nel codice.

Rimosso il primo test nativo ridondante: il default senza isOperator è già coperto dal test unitario «never authorizes an ordinary terminal through the library default». Il loader morto, il commento ACL/Job falso e il titolo che chiamava terminale una pipe erano tutti in quel solo caso. Gli altri test esistenti non vengono disattivati; la prova Linux preesistente resta specifica per piattaforma e non è stata eseguita qui. Il commento stat usa UTF-8 corretto. La ricerca dei marker di mojibake in src/docs rileva anche debito storico nel triage; la notte 6 corregge solo i nuovi file persona e non riscrive il triage intero.

### A4: precondizioni prima di qualsiasi consumer

Separare il terminale copre TIOCSTI **e** la scrittura da figli sulla preview tramite /dev/tty o un fd ereditato. Stdio pipe non basta se il processo ha ancora un terminale di controllo. Nel fork gli hook POSIX usano già detached con stdin/out/err pipe (hook-runner.ts); la creazione sessione di Node rimuove il terminale di controllo, ma un figlio same-uid può ancora tentare di aprire esplicitamente il dispositivo. Serve un confine OS o il canale (c), non una promessa basata sul solo setsid.

Gli MCP stdio oggi passano command/args/env/cwd all'SDK senza detached; il trasporto SDK usa pipe ma può conservare la sessione di controllo. Non lo si cambia in questa slice: l'SDK non espone un'opzione detached e introdurre un trasporto o launcher nuovo richiede gestione/test di avvio, shutdown, abort e processo orfano. La cattura di consenso resta spenta nel frattempo; questa non è una garanzia MCP già implementata né il sandbox MCP escluso da #475.

Con yama.ptrace_scope=0 un processo dumpable dello stesso uid può essere ispezionato/modificato, inclusi callback e input della TUI. Un canale nello stesso account senza isolamento di processo non risolve tale minaccia. Il consumer deve ricevere dalla composizione una capacità privata attestata di presenter isolato: prima di registrare il consumer, verificare terminale/handle non ereditabili, tutti i lanci hook/MCP separati e la policy OS che impedisce ptrace (o separazione UID/servizio equivalente). Evidenza assente o non verificabile: non installare il presenter, non accettare enabled/config/bearer come sostituto. Richiesta e commit ricontrollano disponibilità, digest/versione, policy e cancel sotto lock. Test negativi dei singoli ingressi e prove OS della piattaforma precedono l'attivazione.

Riferimenti immutabili verificati tramite tag GitHub e contenuto per commit: util-linux v2.40 → `c1c1ab8b8e67e04ee293d4cf5679430a5b174bb8`, blob login.c `c8544f6a17cd3e58e73683ade859006e8e596c43`; shadow 4.15.3 → `d63956d64020cfdf4dd18d87140f699518ca661e`, blob login.c `9fed7b38511a54bc09a497f3ad4d1b189dc8765b`. Sono prove sulle sorgenti versionate, non una traccia di processi.

## Decisione del proprietario, 8 dicembre 2026

Il proprietario ha scelto di progettare l'opzione (c). Il primo candidato è il processo nativo dell'app desktop Tauri. La finestra Rust presenta l'intera anteprima come testo semplice e riceve la scelta locale. Il renderer web, la chat e il runtime possono proporre un'azione. Solo il presenter attestato può attestare la scelta. In assenza di desktop attestato, CLI, TUI, serve e headless rifiutano. Il gate console precedente resta separato. L'attivazione dei consumer richiede prove native.

### Chi può richiedere una conferma

| Richiedente | Confine da verificare |
|---|---|
| Figlio di un tool o di atag launch | Riceve soltanto gli handle esplicitamente necessari al lancio. Nessun handle del presenter, segreto di conferma o endpoint riutilizzabile nell'ambiente. |
| Worker o subagent | Il brief identifica la richiesta. La sessione del worker e quella del padre non conferiscono autorità di conferma. |
| Hook o MCP stdio | Pipe, sessione di terminale e discendenti staccati non raggiungono il dialogo privato. Verificare anche la chiusura degli handle dopo exec. |
| MCP remoto, canale chat, HTTP o sidecar NDJSON | Il dispatcher pubblico non espone l'operazione di conferma. Il token owner, il consenso a un tool e la provenienza di un messaggio non attestano un gesto locale. |
| Plugin e webview | Nessun comando Tauri pubblico per accettare o simulare la scelta. Un plugin nativo nello stesso processo è parte della base fidata. Se la sua integrità è indeterminata, disabilitare il presenter. |

### Canale e consumo

Il desktop avvia la specifica istanza del runtime. Creare un canale privato tra i due all'avvio, chiudere ogni copia superflua e impedire l'eredità verso altri figli. Su Linux associare SO_PEERCRED all'identità verificata del processo (tenere conto delle credenziali al momento della creazione della socketpair). Su macOS associare LOCAL_PEERCRED al PID o audit token del peer e alla firma dell'app. Su Windows usare pipe locale con DACL ristretta e rifiuto dei client remoti, verificare SID, sessione di logon e PID su entrambe le estremità. Vincolare le identità agli handle vivi o al tempo di avvio per escludere il riuso dei PID. Una credenziale comune a tutto l'account è insufficiente. Verificare anche l'identità del runtime prima che il desktop mostri una domanda. [Credenziali Unix](https://man7.org/linux/man-pages/man7/unix.7.html) · [Controllo degli accessi alle named pipe](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights)

La composizione fidata crea un solo presenter per istanza. Alla richiesta genera una sfida casuale monouso, legata al canale e all'avvio. Congela operazione, risorsa, revisione, contesto e digest SHA-256 dell'intera anteprima mascherata, entro 4096 byte UTF-8. Il desktop mostra proprio quei byte e risponde con sfida, digest e scelta. Annullamento, timeout monotono, chiusura del dialogo, disconnessione o riavvio invalidano la sfida anche se la risposta arriva dopo. Il runtime verifica il peer e tutti i campi prima di restituire la decisione alla primitiva persona-consent.ts. La ricevuta opaca vive soltanto nella WeakMap del runtime. Il consumer la consuma una sola volta sotto lock, ricontrollando policy, revisione, nascita e cancel subito prima dell'effetto.

### Protezioni e limiti del desktop

| Piattaforma | Condizione per presentare e rischio residuo |
|---|---|
| Linux | Con yama.ptrace_scope=0 un altro processo dumpable dello stesso uid può essere ispezionato secondo le regole ptrace. Con valore 1 la restrizione di parentela aiuta perché il desktop è antenato del runtime e dei suoi figli. Eccezioni esplicite e capacità privilegiate cambiano l'esito. Occorre isolare anche il runtime che conserva la ricevuta. Su X11 ordinario gli altri client autorizzati al display possono iniettare input e catturare finestre. Rifiutare X11 e dialoghi Xwayland su un server condiviso. Su Wayland nativo il compositor media superfici e input. Portali di controllo remoto, cattura autorizzata, compositor o dispositivi privilegiati restano nel confine di fiducia. [Yama](https://docs.kernel.org/admin-guide/LSM/Yama.html) · [XTEST](https://www.x.org/releases/current/doc/libXtst/xtestlib.html) · [Wayland](https://wayland.freedesktop.org/docs/book/Protocol.html) |
| macOS | Verificare firma, isolamento e identità del presenter. Accessibilità può autorizzare il controllo delle app, Registrazione schermo può esporre la preview. Il consenso TCC alla cattura non dimostra l'origine di un clic. Rifiutare una configurazione in cui l'isolamento richiesto non è attestabile. [Accessibilità](https://support.apple.com/guide/mac-help/mh43185/mac) · [Registrazione schermo](https://support.apple.com/guide/mac-help/mchl592e5686/mac) |
| Windows | UIPI limita SendInput verso processi di integrità superiore, ma consente input sintetico a parità di livello. La DACL della pipe autentica l'IPC, non il mouse. La cattura di una finestra è un problema separato e l'affinità del display non è una garanzia assoluta. Richiedere un desktop/input isolato dimostrabile, senza elevare il runtime. [SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) · [Display affinity](https://learn.microsoft.com/en-us/windows/win32/api/winuser-nf-winuser-setwindowdisplayaffinity) |

### Prove richieste prima dell'attivazione

Su ogni OS servono una conferma umana positiva con anteprima identica e prove negative per ogni ingresso della tabella, altro processo dello stesso account, canale ereditato, renderer, cambio di peer e riuso del PID. Provare due azioni contemporanee, scambio di digest o revisione, scadenza, replay, cancel prima del commit e riavvio di ciascun peer. Verificare zero effetti in tutti i rifiuti.

Su Linux provare separatamente X11, Xwayland e Wayland nativo, policy Yama permissiva e restrittiva, portale di controllo remoto attivo e inattivo. Su macOS verificare separatamente Accessibilità e Registrazione schermo concesse e negate. Su Windows verificare identità pipe, isolamento della sessione, input sintetico a pari livello e a livello inferiore, cattura e disconnessione. Le fixture IPC automatiche coprono il protocollo. Il riconoscimento del gesto e l'isolamento del display richiedono anche prove native interattive per la configurazione distribuita.

Prima abilitazione proposta: #1624, dopo superamento della matrice per la piattaforma. Procedere poi per singolo consumer secondo la tabella delle operazioni sopra, con test di consumo nel suo punto di effetto. Restano esclusi i consumer fuori identità in #475. Decisione residua per il proprietario: se l'isolamento di input o schermo non è verificabile, mantenere il rifiuto o finanziare un secondo dispositivo fidato. Fino a tale decisione prevale il rifiuto.
