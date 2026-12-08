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

Nel codice attuale soltanto il bootstrap TUI crea l'istanza locale; il contratto desktop proposto e ancora da implementare è distinto e descritto sotto. La CLI ordinaria non può provare di essere stata avviata direttamente dalla persona. Conserva privatamente il lato `local`; ai futuri ingressi si consegna soltanto un lato delegato che rifiuta. Nessun campo `actor`, `human`, `surface` o `isTTY` ricevuto da HTTP/tool/NDJSON sceglie il lato locale. La primitiva non viene registrata come tool, esportata nel runtime pubblico o installata su un canale.

Un'azione immutabile contiene un'operazione da un enum chiuso, un identificatore opaco della risorsa, la revisione/digest dello stato da modificare e il digest del contesto (chat e sua nascita, scope quando pertinente). I digest sono calcolati dal futuro consumer dopo la validazione, mai accettati come attestazione da un client. La primitiva limita e valida questi campi prima di coinvolgere il presenter. Non contiene valori di segreti, testo di email, fatti o script.

Il consumer fornisce la preview completa già mascherata, entro 4096 byte UTF-8. La primitiva calcola SHA-256, lo include nella chiave e passa lo stesso testo immutabile al presenter. Al consumo ricalcola il digest. Nomi segreti riservati vanno resi come etichette protette, senza leggere il valore per costruire la domanda.

La persona deve confermare esplicitamente; risposta assente, errore, cancel, decisione automatica e grant salvato non producono una ricevuta. Il presenter deve usare il vero evento locale, non una callback pilotabile da tool/canali. Con stdin non TTY o processo non verificato il presenter non viene chiamato. Con un presenter configurato, la TUI verifica una sola volta la provenienza su console Linux fisica, attraverso shell di sistema e login privilegiato diretto di init. Ricontrolla parent, gruppo, sessione e terminale alla richiesta e al consumo. PTY, Windows, macOS e catene non verificabili ricevono un rifiuto. Il terminale condiviso con un MCP stdio resta un rischio: TIOCSTI può iniettare input dove il kernel lo consente. Questa è soltanto una condizione del gate console: prima di attivare consumer valgono anche tutte le precondizioni A4 e desktop su memoria, input, codice e archivi; disabilitare TIOCSTI da solo non basta.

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
| TUI locale | Gate console esistente dormiente; per il futuro consenso desktop la TUI standalone rifiuta senza istanza desktop attestata. Nessun runTurn sintetizza conferme e nessun consumer è abilitato |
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

> **Stato: congelato (decisione del proprietario 8/12/2026)**
>
> Restano spente le integrazioni previste dal progetto: #1624 (consenti sempre), #1671 (segreti via API/CLI), #1576 (fallback), ripristino memoria e import fatti (#1642, #1661, #1670, #1708), #1877 e #2072. Il progetto seguente resta soltanto un riferimento: broker, confinamento Windows e aggiornamenti firmati non si costruiscono. Le quattro domande restano sospese; si riapre solo se cambia il bisogno, con una nuova decisione del proprietario. Nessun consumer viene attivato.

Prima del congelamento il proprietario aveva scelto di progettare l'opzione (c), con il processo nativo desktop Tauri come primo candidato. È **solo un progetto**, non una garanzia implementata. La finestra nativa e il runtime che conserva ricevute e chiavi devono essere isolati dai richiedenti. Una finestra Rust separata dal renderer non costituisce da sola quel confine. In assenza di tutte le precondizioni seguenti, nessun consumer viene attivato.

«Senza desktop» significa che manca l'istanza nativa attestata e il suo canale privato: CLI, TUI standalone, serve e headless rifiutano il consenso desktop. Il vecchio gate console resta codice distinto e dormiente, con i limiti A1/A4; la sua presenza non abilita consumer né costituisce un fallback del desktop.

### Precondizione principale: gli archivi non sono alla portata dei richiedenti

Tool, hook e MCP girano normalmente con lo stesso utente del runtime. L'owner-only protegge da altri account, non da questi figli. Il [sandbox OS](../../src/sandbox/README.md) è opzionale (`ATOMIC_AGENT_SANDBOX=workspace`), non ha backend Windows nativo e non contiene gli MCP stdio. Le limitazioni del dispatch e il presenter non impediscono da soli accessi diretti al filesystem. Questa è una minaccia interna al progetto, non un generico account già compromesso da escludere dal modello.

Per **ogni consumer**, prima dell'attivazione, provare che l'archivio autoritativo, le copie/cache, gli indici, i file temporanei e il materiale di autenticazione sono fuori dalla portata dei richiedenti **in lettura e in scrittura**, compresi sostituzione del file o della directory, rename, alias e riavvio. La prova va ripetuta all'avvio e dopo cambi di policy/launcher; prima di commit e caricamento verificare ancora integrità, revisione e disponibilità. Un controllo non verificabile disabilita il consumer, senza fallback a un archivio non protetto. L'isolamento copre tutti i lanci e discendenti, inclusi MCP e hook, non solo os.shell.run.

| Consumer | Archivio oggi, osservato nelle sorgenti | Chi può scrivere/leggere oggi | Protezione necessaria e fattibilità |
|---|---|---|---|
| #1624, regole persistenti | [approval-rules-store.ts](../../src/approval/approval-rules-store.ts): globale `<stateDir>/approval-rules.json`; progetto `<workdir>/.atomic-agent/approval-rules.json`. Nel progetto contano soltanto ask/deny, non allow. | Runtime e codice same-user con accesso OS; il file di progetto è nel workspace scrivibile anche con sandbox workspace. Togliere una regola deny/ask cambia comunque l'autorità. | Spostare l'archivio autoritativo per progetto nella state dir protetta, indicizzata da identità canonica del progetto; il file nel workspace resta input non fidato. Serve confinamento obbligatorio di tutti i figli oppure broker/identità separata. In alternativa stato autenticato dal runtime isolato, senza accettare file alterati o assenti come regole vuote; riservatezza separata. **Non realizzabile nella configurazione corrente con figli same-user non confinati**, in particolare Windows nativo/MCP. Nessuna attivazione automatica come primo consumer. |
| #1671, segreti | API/CLI nuove ancora assenti. [secret-store.ts](../../src/config/secret-store.ts), [compatibilità](../../src/config/docs/compatibility.md): `.env` nella state dir come default; `config.json` può contenere credenziali; scelta e nomi in `<stateDir>/secrets-store.json`; keychain OS opzionale, servizio `atomic-agent`, account = nome variabile. | Writer del runtime e codice same-user con accesso ai file; l'accesso keychain dipende da backend/ACL, non è una separazione generale fra figli. L'attuale fallback da keychain a `.env` non soddisfa questa precondizione. | Isolare file, selettore del backend, configurazione e runtime; keychain con accesso del solo broker attestato e senza fallback permissivo. Una firma non nasconde i valori: occorre confinamento in lettura o cifratura con chiave in memoria protetta. Se non provabile per ciascun backend, rinunciare al consumer di segreti. **Non sicuro oggi nel profilo non confinato**. |
| #1576, fallback locale persistente | Consumer della domanda rinviato. Impostazioni esistenti in `config.paths.userConfigFile` (`config.json` della state dir), blocco `llm.fallback.chain/appendLocal`; [setFallbackChainInConfig](../../src/config/llm-provider-commands.ts). | TUI/desktop/runtime scrivono la configurazione; codice same-user fuori sandbox può editarla o sostituirla direttamente. | Configurazione autoritativa fuori workspace, protetta insieme a cache e stato di consenso; confinamento obbligatorio o record autenticato verificato da runtime isolato, con revisione/anti-rollback. Se resta un config editabile dai figli e ricaricato come fidato, **consumer non attivabile**. Il normale editing manuale della persona richiede un ingresso fidato distinto, non inferito dal file cambiato. |
| Memoria: facts save e restore | [runtime-memory-stores.ts](../../src/runtime/composition/runtime-memory-stores.ts), [MemoryStore](../../src/memory/memory-store.ts): `<stateDir>/memory.sqlite`, WAL/SHM e store profilo sullo stesso DB; [backup](../../src/memory/memory-backup.ts) sotto `<stateDir>/backups/memory-…/memory.sqlite`, sorgente restore anche scelta esterna. Lezioni di progetto sotto `.atomic/project/lessons/` sono separate. | Runtime/store e tool memoria autorizzati dal dispatch; codice same-user non confinato può modificare DB/WAL/backup fuori dalle API. Scope SQL, memory-disabled e detector non proteggono quel percorso OS. | Nascondere DB, WAL/SHM, backup e staging a tutti i figli, conservando accesso solo tramite servizi con scope. Separare le scritture ordinarie dell'agente dai record che attestano la scelta persona; nessuna modifica diretta può fabbricare quella provenienza. Restore esterno resta input non fidato con schema/limiti/taint. Stato autenticato richiede chiave e runtime isolati; firma da sola non protegge la riservatezza del DB. **Non attivabile oggi senza queste protezioni**. |

Un journal firmato/autenticato deve coprire contenuto, consumer, progetto, versione, politica e provenienza, e rifiutare cancellazione, troncamento e rollback senza ricadere su default permissivi. La radice di fiducia e l'ultimo contatore valido non possono stare negli stessi file scrivibili dai figli. Blob modificabili nel workspace possono essere input o copie non fidate, mai l'archivio autoritativo. Autenticità non garantisce riservatezza o disponibilità: i segreti richiedono anche protezione delle letture. Chiave esportabile dal runtime o firma prodotta su richiesta del delegato non risolvono il problema.

La state dir da sola e i permessi 0600 non bastano. Il sandbox obbligatorio sarebbe una **nuova condizione di prodotto**, con costo di compatibilità per toolchain e MCP; non si importa né si riapre il sandbox MCP B6b escluso da #475 in questa PR. Se quella copertura resta esclusa e nessun broker separato è approvato, i consumer incompatibili restano indisponibili. Questa era la prima decisione da chiedere al proprietario; dal congelamento resta sospesa e non autorizza lavori.

### Chi può richiedere una conferma

Tutti gli ingressi seguenti sono richiedenti non fidati: possono proporre dati bounded, mai confermare, scegliere il peer o installare la capacità locale.

| Richiedente / ingresso | Confine da verificare |
|---|---|
| Figlio di tool o atag launch | Nessun fd/handle del canale, chiave, endpoint riutilizzabile o capacità locale. Stesso eseguibile firmato, UID/SID e integrità non identificano l'istanza fidata. |
| Worker, subagent, discendente staccato | Nessuna promozione tramite brief, sessione del padre o copia del binario. Codice non fidato in un worker thread dello stesso processo avrebbe accesso alla memoria e non è compatibile con questa base fidata. |
| Hook o MCP stdio | Isolamento dei dati, del processo e degli handle prima di eseguire codice non fidato; pipe stdio e setsid da soli non lo attestano. |
| MCP remoto, canale, HTTP, sidecar NDJSON | Nessuna operazione di conferma sul dispatcher pubblico; bearer owner e approval_response restano autorizzazione ordinaria. |
| Deep link e URL scheme | Parsing bounded e nessuna conferma, selezione di dialogo o peer a partire dall'URL. |
| Inoltro argv a istanza singola | Trattato come messaggio di un'altra istanza non fidata; argv, cwd e provenienza OS non valgono come gesto locale. |
| Tray e azioni delle notifiche | Possono aprire/rifiutare una richiesta già attestata; un callback non concede consenso né riusa un clic precedente. |
| IPC Tauri dal renderer/webview | Può proporre l'azione attraverso capacità minime; non espone confirm, invoke equivalente, chiave o handle privato. Il dialogo nativo non accetta eventi sintetizzati dal renderer. |
| Plugin nativo | Codice nel processo del presenter/runtime è parte della base fidata: plugin arbitrari incompatibili con l'attestazione; firma e integrità devono essere verificabili. |

### Canale: autenticare l'istanza esatta e confinare il possesso

Il desktop avvia la specifica istanza del runtime e conserva un riferimento vivo non ambiguo a quel processo. L'identità UID/SID, la sessione, il livello di integrità o la firma dell'app sono controlli aggiuntivi, non autenticazione sufficiente: atag launch e worker possono eseguire lo stesso binario. Nessun PID ricevuto nel payload o nome di pipe fornito dal renderer diventa un'autorità. La chiusura del processo attestato invalida il canale; PID riutilizzato non riaggancia la sessione.

| Piattaforma | Contratto del canale privato proposto |
|---|---|
| Linux | Socketpair creata dal desktop: **SO_PEERCRED fotografa il creatore**, quindi può riportare il desktop su entrambi i lati e non autentica il sidecar successivo. Il confine è il possesso confinato dell'endpoint assegnato al processo avviato, legato al suo **pidfd** vivo e a un handshake di avvio privato. Riservare **fd 3** al bootstrap del sidecar; rifiutare collisioni, chiudere copie superflue e impostare CLOEXEC dopo il passaggio iniziale. Ogni launcher deve chiuderlo prima che inizi codice figlio, inclusi percorsi fork senza exec; nessun stdio array o passaggio SCM_RIGHTS può delegarlo. Proteggere anche contro duplicazione tramite accesso al processo. Test automatico a barriere prima del codice non fidato su `/proc/<figlio>/fd`, per ogni tipo di lancio e discendente: nessun riferimento allo stesso endpoint, anche rinumerato. CLOEXEC da solo non prova l'assenza dopo fork. [unix(7)](https://man7.org/linux/man-pages/man7/unix.7.html) · [pidfd](https://man7.org/linux/man-pages/man2/pidfd_open.2.html) |
| macOS | LOCAL_PEERCRED restituisce **xucred: uid e gruppi**, senza PID. LOCAL_PEERPID e LOCAL_PEERTOKEN forniscono rispettivamente PID e audit token nei trasporti/versioni che li supportano. Nessuno di questi va assunto come identità del nuovo titolare di una socketpair ereditata. Bootstrap confinato e riferimento di nascita del processo avviato restano necessari; su connessioni con peer verificabile confrontare audit token/identità esatta, poi firma come vincolo aggiuntivo. Chiusura fd prima del codice figlio e isolamento della memoria obbligatori. [Header Darwin](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/un.h) |
| Windows | Il canale del runtime deve diventare **non ereditabile prima di qualsiasi lancio figlio**; nessuna pipe persona in stdio/environment. libuv 1.51.0 usa CreateProcessW con bInheritHandles=TRUE: non assumere che una pipe ereditabile resti soltanto nel sidecar. Il bootstrap nativo deve usare STARTUPINFOEX e **PROC_THREAD_ATTRIBUTE_HANDLE_LIST** con la sola lista prevista. Dettaglio API: HANDLE_LIST richiede handle ereditabili e bInheritHandles=TRUE al lancio; usare un duplicato temporaneo ereditabile esclusivo del bootstrap, serializzare ogni creazione concorrente, chiuderlo subito e nel sidecar convertirlo/duplicarlo in handle non ereditabile prima di proseguire. Alternativa: duplicazione esplicita nel processo esatto tramite il suo handle, senza eredità generale. Il riferimento fidato è l'**handle di processo** restituito dal lancio, non SID/PID dichiarati. Test automatico nativo: nessun figlio o discendente possiede un handle allo stesso oggetto canale o può duplicarlo, anche durante lanci concorrenti e prima dell'exec equivalente. Il normale child_process JS non è ancora una prova di questa disciplina. [libuv](https://github.com/libuv/libuv/blob/v1.51.0/src/win/process.c#L1067) · [HANDLE_LIST](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute) |

Se si usano named pipe Windows, imporre **FILE_FLAG_FIRST_PIPE_INSTANCE**, **nMaxInstances=1**, PIPE_REJECT_REMOTE_CLIENTS e DACL minima, rifiutando pipe preesistente o secondo client. Confrontare GetNamedPipeClientProcessId/GetNamedPipeServerProcessId con i processi già avviati e i loro handle vivi; SID/sessione sono soltanto condizioni aggiuntive. Una pipe con DACL per l'utente consente in generale anche i figli dello stesso utente. [CreateNamedPipeW](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-createnamedpipew) · [Accessi](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights).

All'avvio la composizione fidata crea un solo presenter e una sfida casuale monouso, legata al canale e all'istanza. Congela operazione, risorsa, revisione, contesto e digest dell'intera rappresentazione mascherata. Risposta con sfida, digest e scelta; nessuna risposta del canale pubblico. Cancel, timeout monotono, chiusura, disconnessione o riavvio invalidano la sfida. La ricevuta opaca vive soltanto nella memoria isolata del runtime, si consuma sotto lock e ricontrolla policy, revisione, stato degli archivi e cancel prima dell'effetto. La sfida non sostituisce il confinamento dell'endpoint: chi ne possiede una copia può partecipare al protocollo.

### Presenter: mostrare l'azione e impedire conferme accidentali

Operazione e risorsa derivano da campi strutturati validati dal runtime, con etichetta dell'operazione appartenente all'enum e risorsa realmente selezionata sotto scope; la prosa del richiedente non può sostituirli. I campi resource/revision/context dell'attuale PersonaAction sono digest: occorre progettare una rappresentazione umana strutturata e legarla agli stessi digest, non inventare un nome leggibile dal testo esterno. Mostrare testo semplice, nessun HTML/link/comando attivo.

Rendere visibili o rifiutare controlli e caratteri invisibili **prima del digest della rappresentazione mostrata**: LRM/RLM (U+200E/U+200F), ALM (U+061C), caratteri a larghezza zero, controlli bidi, U+2028/U+2029 e tag U+E0000–U+E007F. La snapshot attuale di persona-consent.ts non li copre tutti; questa PR non cambia il filtro e non ne dichiara la sicurezza per desktop. L'espansione in sequenze visibili entra nel limite 4096 byte UTF-8: se non entra si rifiuta, senza tagliare l'azione. Anteprima, campi strutturati e versione del renderer devono rimanere legati alla ricevuta, senza normalizzazioni successive.

Proposta UX da validare: Conferma inizialmente disabilitato, ritardo minimo monotono di 2 secondi dalla visualizzazione completa, nessun pulsante predefinito e **Invio non conferma**. Annulla/Esc resta immediato. Dopo un diniego, attesa di almeno 5 secondi per istanza/risorsa e limite di frequenza per evitare pressione o accodamento invisibile; cambi di risorsa non azzerano la quota globale. I test del protocollo useranno clock fittizio, non attese assolute. Ritardo e cooldown attenuano errori/pressione, non autenticano una persona. Accessibilità e modalità di conferma alternativa richiedono scelta esplicita e la stessa analisi OS, senza scavalcare il rifiuto.

### Isolamento di processo, input, schermo e codice

| Piattaforma | Condizioni richieste e limiti |
|---|---|
| Linux | Proteggere memoria di **presenter e runtime** da ptrace/process_vm/accesso proc, compresi endpoint e chiavi. Yama permissiva su processo dumpable same-uid non va bene; la sola parentela con ptrace_scope=1 non sostituisce l'audit di eccezioni/capacità e di tutti i percorsi. X11 condiviso e dialoghi Xwayland rifiutati. Wayland nativo non è automaticamente sicuro: compositor wlroots possono pubblicare **zwp_virtual_keyboard_v1**, **zwlr_virtual_pointer_v1**, **wlr-screencopy** ai client senza un portale di conferma; verificare la policy concreta e negare quei protocolli ai richiedenti. Negare `/dev/uinput` e broker ydotool accessibili; device di input, portali remoti e compositor restano base fidata. [Yama](https://docs.kernel.org/admin-guide/LSM/Yama.html) · [Tastiera virtuale](https://wayland.app/protocols/virtual-keyboard-unstable-v1) · [Pointer virtuale](https://wayland.app/protocols/wlr-virtual-pointer-unstable-v1) · [Screencopy](https://wayland.app/protocols/wlr-screencopy-unstable-v1) · [uinput](https://kernel.org/doc/html/latest/input/uinput.html) |
| macOS | TCC attribuisce normalmente sidecar e tool al **processo responsabile desktop**: se il desktop ha Accessibilità o Registrazione schermo, la catena può beneficiare di quei permessi. Richiedere **o desktop privo di entrambi i permessi**, ricontrollati anche dopo modifiche, **o lancio con responsabilità disconosciuta per tutti i percorsi/descendenti**, attestato sulla versione distribuita e senza fallback silenzioso. La seconda via può richiedere API native non stabili, non disponibile oggi come garanzia di Node; isolamento TCC non è isolamento di filesystem o memoria. Per entrambi gli host fidati: build firmate con Hardened Runtime, assenza di get-task-allow/debugger e caricamenti nativi non fidati, verifica delle eccezioni JIT/library validation necessarie al sidecar; rifiutare profili debug o concessioni che consentono task port/iniezione. Firma da sola non prova nessuno di questi requisiti. [Processo responsabile, ricerca Qt](https://www.qt.io/blog/the-curious-case-of-the-responsible-process) · [Uso del disclaim in LLDB](https://lldb.llvm.org/cpp_reference/PosixSpawnResponsible_8h_source.html) · [Entitlement debugger](https://developer.apple.com/documentation/BundleResources/Entitlements/com.apple.security.cs.debugger) · [Notarizzazione](https://developer.apple.com/documentation/security/resolving-common-notarization-issues) |
| Windows | Stesso utente e **stesso livello di integrità non isolano** né presenter, né memoria del runtime, né conferma UI. SendInput/UIPI consentono in generale l'iniezione verso pari livello; DACL per il SID non separa i figli. Proteggere accesso al processo, duplicazione handle, file e schermo oltre all'IPC; UIAccess, automazione autorizzata, desktop/sessione e altri processi pari livello restano da valutare. Non elevare il runtime come scorciatoia. SetWindowDisplayAffinity aiuta la cattura ma non prova riservatezza né gesto umano. [SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) · [Display affinity](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowdisplayaffinity) |

Confronto Windows da decidere prima dell'implementazione:

| Opzione | Cosa aiuta a proteggere | Costo / limite residuo |
|---|---|---|
| Figli a integrità inferiore | UIPI e MIC riducono scritture/interazioni verso host a integrità maggiore | Low IL da solo non impedisce ogni lettura di file medium; servono DACL/label e protezione memoria/handle. Compatibilità toolchain e discendenti da verificare, niente percorso non confinato di riserva. |
| AppContainer/LPAC dei figli | Confine per risorse/processi e accessi per package/capability SID oltre al SID utente | Launcher nativo, broker per filesystem/rete e capability minime; costi elevati per tool CLI, MCP e accesso ai progetti. Nessuna capability può riaprire l'archivio o l'automazione del presenter. |
| Token ristretto | Riduce privilegi e SID utilizzabili con access check ristretto | Non crea automaticamente un desktop isolato o una UI non pilotabile; Microsoft richiede attenzione al desktop condiviso. Servono DACL, label, lancio e handle controllati; compatibilità e audit nativi. |
| Presenter separato | Riduce la superficie del renderer e permette un broker piccolo | Processo diverso con stesso SID/IL non basta; isolare **anche runtime, dati e chiavi**. Broker in identità/desktop separato richiede installazione, lifecycle, ACL/IPC e possibili privilegi amministrativi. Un secondo dispositivo non protegge da solo archivi o runtime ancora scrivibili. |

[MIC](https://learn.microsoft.com/en-us/windows/win32/secauthz/mandatory-integrity-control) · [AppContainer](https://learn.microsoft.com/en-us/windows/win32/secauthz/implementing-an-appcontainer) · [Token ristretti](https://learn.microsoft.com/en-us/windows/win32/secauthz/restricted-tokens). Il progetto attuale non implementa queste combinazioni e non dichiara una configurazione Windows pronta all'attivazione.

LLKHF_INJECTED/LLMHF_INJECTED e kCGEventSourceUnixProcessID sono **aiuti al rilevamento**, non prove positive di gesto umano quando assenti o apparentemente corretti. Non sostituiscono isolamento e attestazione della configurazione. [Flag tastiera](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-kbdllhookstruct) · [Flag mouse](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-msllhookstruct) · [Sorgente evento macOS](https://developer.apple.com/documentation/coregraphics/cgeventfield/eventsourceunixprocessid).

Anche **codice e stato su disco** sono base fidata: app desktop, sidecar, moduli JS/native, launcher, plugin e configurazione caricata al prossimo avvio. Un figlio same-user può sostituire installazioni scrivibili dall'utente, anche se il processo corrente è protetto. Servono percorsi non scrivibili dai figli, root di verifica non sostituibile, firma/hash verificati da bootstrap fidato e aggiornamenti atomici autenticati; vietato caricare codice dal workspace o da cache scrivibili. Coprire symlink, rename, downgrade e modifica fra verifica/avvio. Il sandbox deve impedire accesso anche a queste superfici; checksum e chiave memorizzati accanto al codice modificabile non bastano. Integrità indeterminata disabilita consenso e caricamento di decisioni persistenti al riavvio.

### Riuso della primitiva: cambiamento di contratto ancora da implementare

Oggi available() richiede isOperator() e stdin/stdout TTY; soltanto la composizione TUI ha il lato locale. Collegare un presenter desktop alla funzione attuale **non funzionerebbe** e passare isInteractive/isOperator sempre true eluderebbe il contratto. Nessun cambiamento di codice in questa PR.

La futura implementazione deve separare esplicitamente le policy di disponibilità **console** e **desktop** nel bootstrap fidato. Riutilizzabili snapshot, binding digest, clock monotono, WeakMap e consumo monouso, dopo revisione del rendering; non riutilizzabile l'ammissione TTY per desktop. La capacità desktop sarà costruita soltanto dall'istanza avviata/attestata, con disponibilità legata a peer vivo, canale confinato, input/schermo/memoria e archivi verificati. Non selezionabile tramite flag/env/payload o setter pubblico. Il canale restituisce una decisione sulla sfida, non una ricevuta serializzata. Le seam di test restano private alla composizione; i controlli si ripetono a richiesta e consumo. Documentazione di approval/README e test delle due ammissioni dovranno cambiare insieme al futuro codice, senza allargare il vecchio gate.

### Matrice delle prove richieste prima dell'attivazione

Queste sono **prove da progettare ed eseguire in seguito**, non risultati nativi osservati. Questa revisione usa solo analisi difensiva delle sorgenti e documentazione; non esegue exploit, input sintetico o accessi offensivi ai processi.

| Vincolo | Prova richiesta / esito atteso |
|---|---|
| Ogni archivio: #1624, #1671, #1576, memoria | Per ogni tipo di richiedente, fixture con sentinelle inerti: lettura e scrittura dirette, sostituzione/rename, cache/WAL/staging/backup, file assente, rollback e riavvio. Dati inaccessibili, nessun effetto accettato, nessun segreto esposto; verifica del journal/radice di fiducia e rifiuto senza attestazione. Non basta il test della route che rifiuta. |
| Nessun figlio possiede fd/handle del canale | Automatico nativo per ogni launcher, fork/exec, lanci concorrenti e discendenti staccati: Linux `/proc/<figlio>/fd` identifica l'oggetto anche su fd diversi da 3; Windows censisce handle/oggetto e nega duplicazione; macOS verifica le copie. Eseguire prima del codice non fidato e dopo exec; identificare come limite eventuali soli campionamenti. |
| Processo esatto / endpoint | Altro processo con stesso binario firmato, UID/SID/sessione/IL; peer riavviato/PID riusato, named pipe preesistente/seconda istanza, endpoint copiato, disconnessione. Nessuna domanda o ricevuta; invalidazione al termine del processo attestato. |
| Ingressi desktop | Test negativo separato per ciascuna riga dei richiedenti, incluso deep link, argv single-instance, tray/notifiche e IPC Tauri; nessuno conferma, installa un presenter o ottiene il canale. |
| Protocollo e gesto positivo | Conferma umana nativa con rappresentazione completa identica; scambio digest/revisione, due richieste concorrenti, timeout, replay, cancel prima del commit e riavvio dei peer. Zero effetti nei rifiuti. Ritardo, Invio, focus e cooldown con clock fittizio e prove native UX. |
| Linux | X11/Xwayland rifiutati; policy ptrace permissiva/restrittiva, Wayland con ciascun protocollo virtual keyboard/pointer/screencopy accessibile/non accessibile, portale remoto e `/dev/uinput`/broker ydotool concesso/negato. Una configurazione permissiva resta indisponibile. |
| macOS | Accessibilità e Registrazione schermo ciascuna concessa/negata al desktop, attribuzione effettiva sidecar/tool e discendenti con/senza disclaim, modifica TCC durante la richiesta. Protezione memoria di runtime/presenter, task port, entitlements debug/JIT/library validation e versione distribuita. |
| Windows | Pari IL e IL inferiore, MIC/DACL, token ristretto/AppContainer e identità separata; memoria di entrambi gli host, duplica handle, automazione/input/cattura, sessione/desktop e disconnessione. Nessun successo attribuito soltanto a flag injected assente. |
| Integrità del codice e dello stato al riavvio | Fixture per sostituzione app/sidecar/moduli/plugin/config e root di verifica, downgrade e race prima dell'avvio; nessun codice o consenso persistito caricato se la catena non è verificabile. |
| Nessun presenter / modalità standalone | CLI, TUI senza desktop attestato, serve/headless e delegati rifiutano subito; nessuna pipe stdin o normale approval_response sostituisce il canale. |

Le fixture IPC coprono il protocollo, non il riconoscimento del gesto né il confinamento OS distribuito. Le prove native interattive e quelle di filesystem/processo sono prerequisiti separati. Anche dopo superamento, attivare un solo consumer per wave, con i suoi test al punto di effetto; nessuna attivazione generica tramite enabled. Le esclusioni #475 restano in vigore.

### Domande per il proprietario — sospese

Il congelamento sospende tutte e quattro le domande: non richiedono una risposta ora e non autorizzano lavoro. Restano come riferimento solo per una futura riapertura se cambia il bisogno.

1. **Archivi (priorità principale):** accetti un profilo obbligatorio che isoli tutti i richiedenti e gli archivi, oppure un broker/identità separata con stato autenticato e runtime protetto? Se la protezione non è realizzabile per #1624, segreti, fallback o memoria, confermi di mantenerne indisponibile il consumer? La sola finestra desktop non li sblocca; #1624 non è ancora un primo consumer pronto.
2. **Windows:** quale costo accetti fra confinamento dei figli (AppContainer/token/IL con tutte le prove), broker separato e rinuncia al consenso nativo? Nessuna alternativa è già implementata; un secondo dispositivo richiede comunque protezione di runtime e archivi.
3. **macOS:** desktop senza Accessibilità/Registrazione schermo oppure launcher nativo con responsabilità disconosciuta attestata su ogni versione? Come gestire compatibilità e accessibilità quando l'attestazione manca? Fino alla scelta e alle prove, rifiuto.
4. **Distribuzione e UX:** accetti installazione/codice non scrivibili dai figli e costi di aggiornamento fidato, ritardo senza Invio/default e cooldown dopo diniego? Quale conferma accessibile mantiene gli stessi confini OS?
