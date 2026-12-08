# Hook di sessione: progetto per il fork

Status: draft
Owner: docs/reviews/

Progetto della notte 6, 7 dicembre 2026 (Europe/Rome). Main esaminato `02e474a61`; upstream `20efc5861`. Nessun hook di sessione viene attivato. La primitiva persona resta senza consumer e A1 richiede la decisione descritta nella [PR #484](https://github.com/Edo771977/Atomic-Agent/pull/484). La presenza di un evento in `KNOWN_HOOK_EVENTS` non significa che sia eseguito: oggi `FIRED_HOOK_EVENTS` contiene soltanto PreToolUse e PostToolUse.

## Fiducia per contenuto

Ogni autorizzazione riguarda una sola combinazione di evento, progetto canonico, comando completo e contenuto degli script selezionati. Il record privato include versione del formato, SHA-256 dei byte degli script, digest del comando/argv normalizzato, interprete e sua identità, cwd canonico, riferimenti ai valori env consentiti e policy applicabile. Una firma del plugin o `runsCodeAccepted` non sostituisce questa conferma. Nessuna fiducia per sola cartella, nome, mtime o voce enabled.

Il futuro host calcola i digest dai file aperti e validati, prepara una preview completa e mascherata, e chiede una ricevuta `session_hook_trust`. La preview mostra evento, comando, cwd, inventario degli script, capacità file/rete e differenza dalla versione precedente. Un elenco che non entra nei limiti viene rifiutato, non troncato per poterlo approvare. La normale autorizzazione B1/ApprovalGate resta indipendente.

Il consumer consuma la ricevuta sotto lock immediatamente prima di salvare il record. Ricontrolla digest, revisione del record, identità del progetto, Stop e disponibilità del presenter. Nessuna ricevuta è riutilizzabile o serializzata. Un child, worker, hook, MCP, bearer HTTP o frame NDJSON non può creare o consumare tale capacità. Senza presenter isolato si rifiuta, anche se la configurazione dichiara enabled.

Prima di ogni esecuzione si verificano nuovamente byte/identità dei file e comando. Una mutazione invalida la fiducia e richiede una nuova decisione della persona; niente riconferma automatica. Symlink/junction e sostituzioni dei parent richiedono controllo canonico e dei descrittori. L'esecuzione deve usare gli stessi byte verificati, con una strategia provata per piattaforma. Se il programma carica script o moduli non inventariabili, il solo hash dell'entrypoint non autorizza quel codice: inventariare le dipendenze eseguibili o rifiutare quella forma. Il contenuto prodotto dal modello non diventa script fidato tramite un hook.

## Avvio, env, B1 ed egress

Riutilizzare il runner attestato e il suo inventario di processi. Su POSIX il lancio richiede una nuova sessione (`setsid` tramite detached) e nessun terminale di controllo; stdin/stdout/stderr sono pipe. Non ereditare fd del presenter, canali di conferma o bearer owner. Su Windows serve il ramo attestato e il controllo dell'albero, senza dichiarare equivalenza a setsid. Una piattaforma senza prova dell'isolamento richiesto resta indisponibile.

Usare `buildCommandEnv`, con allowlist esplicita, senza provider key, token owner o loader/runtime injection. Gli override env vengono validati e non possono reinserire variabili riservate. cwd e ogni path esplicito attraversano le regole del fork per read scope, input protetti e stato; il consenso allo script non estende tali diritti. Gli hook non ricevono il testo completo dei segreti o l'intera configurazione.

La valutazione B1 avviene sul comando effettivo e su ogni effetto delegato. Deny e limiti worker prevalgono sulla fiducia salvata. Gli eventi di file/rete non sono un'autorizzazione implicita a leggere o inviare dati. Provider/host/egress/offline valgono per ogni destinazione e redirect; un comando opaco che non può attestare le destinazioni è trattenuto o confinato senza rete. Nessun fallback fuori sandbox se la preparazione fallisce. La progettazione non importa il sandbox MCP escluso da #475.

`setsid` e pipe non impediscono a codice same-uid di aprire esplicitamente /dev/tty o di usare ptrace su un processo dumpable quando yama.ptrace_scope è 0. Prima di attivare il presenter il bootstrap deve attestare il canale fuori banda e l'isolamento OS del processo; con evidenza indeterminata nessun consumer. La separazione dei lanci è necessaria, ma da sola non certifica quel confine.

## Eventi e ordinamento

| Evento | Perimetro e limiti |
|---|---|
| SessionStart | Una volta per nascita della sessione ammessa, dopo policy e prima del primo turno; niente avvio ricorsivo di chat o recupero di autorità da una sessione precedente. |
| UserPromptSubmit | Dopo ammissione del turno nella FIFO e con segnale del turno. Testo ricevuto come dato; un risultato non riscrive il messaggio originale che fonda scope e consenso. |
| PreCompact | Solo nella compattazione posseduta dal turno; nessun nuovo flush di memoria se memory-disabled e nessuna inferenza/cloud implicita. |
| Stop | Notifica finita della terminazione, senza chiedere nuova autorizzazione e senza riaprire/riprendere il turno. Se manca un permesso, si salta il lavoro e si registra solo un codice fisso. Un deny non viene convertito in un retry. |

Chiave di esecuzione: nascita chat, identificatore del turno e specifico evento, non il nome del comando. Una ricorsione o duplicazione viene rifiutata. I latch di revoca sono per evento/turno; un successo SessionStart non abilita Stop o PreCompact. Eventi concomitanti di chat diverse non condividono input, output o grant. Un evento futuro è disabilitato finché non ha il proprio contratto e test.

## Output, timeout e cancellazione

Massimo proposto: 32 KiB di output acquisito per processo, 8 KiB di proiezione mascherata per evento, massimo quattro comandi per evento, profondità evento uno. Valori finali da convalidare nella slice di implementazione. Il runner ferma l'acquisizione al limite e mantiene un'indicazione di taglio; non accumula stdout illimitato aspettando il timeout. Prima si maschera l'intero contenuto acquisito, poi si taglia su confine UTF-8 e si racchiude in un frame con nonce completo. Output, path e nomi estranei restano dati non fidati e segnano outside-content/taint.

Un timeout monotono finito e il segnale di Stop terminano tutto l'albero attestato, con attesa di cleanup finita. Nessun output tardivo può arrivare a una nuova nascita o riaprire il turno. Il teardown chiude listener, pipe e timer. Errori non riportano comando/env/payload nei log; sono codici chiusi. Output degli hook non può risolvere ApprovalGate, installare un presenter, alterare la policy o salvare fiducia.

## Relazione con ToolHook

ToolHookEngine resta il solo wrapper attorno a una chiamata tool. I ToolHook attuali possono restringere o chiedere, mai scavalcare il gate, e i plugin richiedono runsCodeAccepted. Gli hook di sessione avranno un orchestratore separato con eventi espliciti, ma condivideranno runner, parser bounded e formato di output non fidato. Non si aggiunge un secondo percorso di esecuzione alle scorciatoie del dispatch. Una normalizzazione comune non cambia la semantica esistente «deny > ask > allow», e l'allow di un hook di sessione non è un grant tool.

## Ordine e test prima dell'attivazione

1. **#1855**, suddivisa per evento: prima trust/registro inerte e revoca; poi SessionStart; poi UserPromptSubmit/PreCompact; Stop solo quando il contratto di cancellazione è provato. Ogni sotto-PR sotto circa 1500 righe, con un commit import per sorgente upstream.
2. **#1901**, soltanto dopo #1855: autofix con scope del worktree, push sorvegliato, tetti dei tentativi e nuova decisione quando cambia il contenuto.
3. **#2024 e #2107**: ulteriori eventi separati e canale password fuori dal modello. Nessun PermissionRequest hook può conferire consenso persona.
4. **#2113**: monitor background solo con ownership/cancel/quote e nessun wake dopo Stop.

Test negativi indipendenti: script cambiato dopo preview; comando cambiato; cwd/link sostituito; ricevuta riusata; child/worker/hook/MCP con bearer; evento diverso; nuova nascita chat; env riservata; deny B1; offline/redirect; protected input; output oltre byte cap o con marcatori; doppio evento; Stop durante spawn e output tardivo; cleanup dell'albero. Fixture inerti e mutazioni per i confini logici; le osservazioni OS native devono essere dichiarate e non sostituite da mock. Nessun exploit o riproduzione operativa di aggiramento è necessario per questa progettazione.
