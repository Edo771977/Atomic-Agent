# Import upstream del 9 dicembre 2026 — notte 5

Status: current
Owner: docs/reviews/

## Esito e perimetro

Lavoro eseguito il 7 dicembre 2026, Europe/Rome; il nome del rapporto segue la destinazione richiesta. Sei PR aperte prima di questo rapporto, nessuna PR unita dall'attività. **Il piano non è interamente esaurito:** A e B1 sono proposte complete; B2 è la primitiva isolata autorizzata, senza consumer. C e D sono import parziali esplicitamente delimitati, con i seguiti sotto. B3 non portata. E non iniziata perché A–D non sono tutte fatte o bloccate. Non si dichiara un blocco esterno per lavoro ancora da implementare.

Base iniziale `7172e2cf47a22f392fd7884d0d23ee24a3dcb1b6`; durante l'attività il proprietario ha fatto avanzare main a `d04936f0fcecf4bfce64499a9df1bfb2549c72b7`. #476/#477 sono state aggiornate a quel main; le altre proposte partono da esso. I cambiamenti riservati shell/command-job/setup-share provengono soltanto da main: nessun diff proprio delle proposte li modifica. Nessuna modifica propria a project-path-rules o preferiti cloud #437.

Il checkout atomic-nightly originale, con modifiche preesistenti, è stato conservato. Il lavoro usa un worktree isolato; un secondo worktree contiene soltanto la combinazione locale per le verifiche. La combinazione è costruita con `merge-tree` e oggetti `commit-tree`, non con merge in main o accettazione di PR su GitHub.

## Upstream prima e dopo

Tutte le misurazioni fissano lo stesso upstream corrente `20efc58611c5ac31827acd0c250da9e239e68332`, senza refetch tra prima/dopo. Il vecchio riferimento `4557b66eb` non è usato come se fosse ancora corrente.

| Fase / fork | Totale | Identiche | Presenti | Pulite | Conflitti |
|---|---:|---:|---:|---:|---:|
| Prima, main `7172e2cf4` | 1019 | 119 | 19 | 65 | 816 |
| Dopo, main corrente `d04936f0f` | 1019 | 119 | 21 | 65 | 814 |
| Dopo, sole proposte combinate `10a5834ac` | 1019 | 119 | 22 | 65 | 813 |

Il main corrente include modifiche precedenti portate dal proprietario, non merge di queste proposte. La terza riga è una simulazione locale verificata, **non** uno stato già pubblicato su main. Le metriche per intero commit sorgente non misurano il completamento funzionale di una slice. Nessuna diminuzione dei conflitti viene usata per dichiarare sicura una feature.

[Dati sintetici e comandi](upstream-import-2026-12-09-status.json). Riproduzione delle due basi pubbliche:

```powershell
npm run --silent upstream:status -- --fork-ref 7172e2cf47a22f392fd7884d0d23ee24a3dcb1b6 --upstream-ref 20efc58611c5ac31827acd0c250da9e239e68332
npm run --silent upstream:status -- --fork-ref d04936f0fcecf4bfce64499a9df1bfb2549c72b7 --upstream-ref 20efc58611c5ac31827acd0c250da9e239e68332
```

La combinazione locale `codex/night5-validation` è ricostruibile con gli head e l'ordine riportati nella [verifica](upstream-import-2026-12-09-verification.json): per ogni head si calcola `git merge-tree --write-tree`, poi si crea un commit sintetico con quel tree e i due parent. Cambia lo SHA se cambia il timestamp del commit, non il tree verificato. Il riferimento locale non è stato pubblicato né unito a main.

## PR e ordine di unione consigliato

| Ordine | PR fork | Livello | Dipende da | Upstream contenute | Perimetro |
|---:|---|---|---|---|---|
| 1 | [#476](https://github.com/Edo771977/Atomic-Agent/pull/476) | [doc/test] | Nessuna | Decisione #475 | Esclusioni e riapertura IMAP/mentions/logbook |
| 2 | [#477](https://github.com/Edo771977/Atomic-Agent/pull/477) | [doc/test] | Nessuna | Progetto B1 | Threat model, alternative, integrazioni, regole e ordine consumer |
| 3 | [#478](https://github.com/Edo771977/Atomic-Agent/pull/478) | [sicurezza] | #477 | Primitiva del fork | Consenso opaco monouso, nessuna API consumatrice |
| 4 | [#479](https://github.com/Edo771977/Atomic-Agent/pull/479) | [normale] | #476 | #2031 parziale | Solo parser puro delle mention |
| 5 | [#480](https://github.com/Edo771977/Atomic-Agent/pull/480) | [sicurezza] | #476 | #1909/#2098 parziali, #2143 sul parser | Solo settings/preferenze logbook, senza IO |
| 6 | [#481](https://github.com/Edo771977/Atomic-Agent/pull/481) | [sicurezza] | #476 | #1719 parziale | Config keychain e sonda TLS LOGIN, senza consumer |
| 7 | Questo rapporto | [doc/test] | #476; documenta #477–#481 | Censimento e ledger | Merge consigliato dopo le proposte documentate |

Ogni import ha un commit per PR upstream, con SHA e adattamenti nel corpo; i commit del fork e gli aggiornamenti di main sono separati. Tutti gli autori/committer delle modifiche pubblicate usano noreply. Le proposte restano sotto circa 1500 righe ciascuna, anche contando la documentazione della dipendenza #476. Nessun identificativo di modello è aggiunto ai commit.

## A — decisioni del proprietario

Le otto famiglie escluse sono annotate in ordine alfabetico in fork-differences e con lo stato «Esclusa: decisione del proprietario, vedi #475» nel triage/ledger. Le parti già adattate di PR miste restano distinte: #1745 esterno, #1766/#1819 subagent, #1827 MCP e #2080 indice hanno scope esclusi separati. Nessun test `*-deferred.test.ts` è rimosso o disattivato.

L'esclusione di mentions, logbook e imap-mail è revocata. I rapporti storici ricevono una nota di prevalenza della nuova decisione; il ledger dell'8 dicembre resta uno snapshot storico. `upstream:status` non marca più quelle tre directory come aree esclusive. Il nuovo test di classificazione fallisce sul main iniziale e passa dopo la correzione.

## B — consenso della persona

- **B1 proposta completa (#477):** modello di minaccia per tutti i richiedenti, confronto delle alternative, approval/B1/W5.3/canali/NDJSON, regole per ciascuna operazione e frontend, ordine dei port. Il progetto è nella PR, non già su main.
- **B2 primitiva isolata (#478):** ricevute congelate e opache in WeakMap, monouso e vincolate all'azione, 30 secondi monotoni; TTY/OS ricontrollati, timeout, abort e Stop. Lato delegato sempre rifiutato. Nessun token serializzato, log, route o consumer segreti/regole/memoria.
- **Prove:** presenter locale TUI come contratto in-process; test distinti per worker, plugin/hook/MCP, canali/NDJSON, TTY assente, replay/azione diversa, segreti e revoche. Un vero figlio registrato con bearer sintetico e marker cancellato viene rifiutato; togliere la verifica OS fa fallire la prova nativa.
- **B3 non eseguita:** prima serve un presenter locale realmente collegato a un consumer. Poi preferire #1624, con digest/versione della regola e autorizzazione ordinaria separata. #1576 è l'alternativa, non un secondo consumer simultaneo. API segreti #1671 non importata.

Il codice arbitrario nello stesso processo resta nel trusted computing base: non si pretende di isolare un plugin che abbia già capacità native arbitrarie. Il lato locale non deve essere esposto dai futuri dispatch. Desktop/serve/NDJSON restano fail-closed per questo consenso finché manca il loro canale dedicato.

## C — mentions e logbook

[Inventario completo delle sorgenti delle aree](upstream-import-2026-12-09-sources.json): SHA completi, titoli, commit sorgente/merge, stato del censimento e path di area. I merge non sono conteggiati come feature da importare due volte.

| Area | PR funzionali censite sul riferimento fissato | Esito della notte 5 |
|---|---|---|
| Mentions | #2031, #2078, #2127, #2129, #2187 | #479 importa soltanto il parser puro di #2031; tutto l'IO e la composizione restano aperti |
| Logbook | #1909, #1936, #2044, #2098, #2139, #2143 | #480 importa i soli settings/preferenze da #1909/#2098 e #2143 sul parser; cattura/store/query/CLI/runtime restano aperti |

Correzione di provenienza: `upstream:status` riporta il contenitore **#2290** per quattro commit Git/mentions della wave 12. La [PR funzionale verificata è #2187](https://github.com/AtomicBot-ai/atomic-agent/pull/2187), non #2290. Il core fix `71057e72` della review Desktop #2124 è assegnato alla catena #2098, senza secondo port Desktop. `ca1f9d2e8` è un prerequisito condiviso IMAP/Atomic Mail, non una seconda importazione.

Segue, nell'ordine:

1. Mentions: read scope e inventari dinamici prima di espansione; Git dietro i guard del fork più #2187; URL con #2078, policy/offline per hop e credenziali mai inoltrate; TUI/runtime con #2127/#2129; byte/count cap, masking prima dei tagli, nonce frame e callback outside-content. Poi integrazione e route con bearer/scope esistenti. Lotti distinti, massimo dieci PR upstream.
2. Logbook: consumer persona per opt-in e retention; stato canonico protetto e store bounded; cattura solo dopo pause/lock/incognito/worker e provider effettivo ammesso; letture sotto memory-disabled/read scope e query cloud sotto consenso/egress, con taint/frame. Poi CLI #1936/#2139 e runtime/desktop #2044/#2098. Nessuna attivazione da un enabled semplicemente parsato.

Le quattro regressioni sul parser logbook non adattato dimostrano che scartare liste invalide lasciava enabled=true. Il fork disabilita la cattura in quel caso; le preferenze rifiutano 51 app e nomi oltre 200 unità UTF-16. Non è stato aggiunto un writer per far sembrare completo il port.

## D — imap-mail

**D1 parziale (#481):** config con soli riferimenti keychain, ammissione OS/host/progetto/worker e offline, TLS verificato, sonda LOGIN con limiti e chiusura immediata. Non è una sorgente webhook attivata. Il test nativo prova zero letture credenziali/connessioni dal vero figlio con bearer; la prova TCP plaintext mostra che non riceve LOGIN o password.

| Sotto-wave restante | Lavoro necessario prima dell'attivazione |
|---|---|
| D1 completamento | Enrollment/persistenza protetta e composizione runtime; collegare la revoca offline/policy/leadership al segnale. La slice corrente supporta solo keychain e LOGIN ASCII, senza dotenv/XOAUTH2/Unicode literals |
| D2 lettura | Parser wire/MIME bounded, limiti su numero e dimensione messaggi/parti/allegati; niente scrittura allegati senza read scope; mascheramento prima di taglio e proiezione, nonce frame e callback/taint prima di prompt o task |
| D3 invio | L'upstream corrente dichiara assente SMTP. Qualsiasi futuro sender richiede TLS/host configurato/offline e approvazione esplicita per invio anche con auto/saved allow; nessun invio automatico viene aggiunto |
| D4 tasks/scheduler | #1719 e #1702: ownership/leadership, stop offline, quote attraverso reconnect/restart, email non fidata; mittente o From coincidente non attestano persona. Niente auto-start da header ambiguo |

Le prove di D1 non sono dichiarate prove dei vincoli D2–D4 ancora non implementati. Nessuna email reale viene letta o inviata, nessun allegato salvato.

## E — hook di sessione

Non iniziata: la condizione richiesta «A–D fatte o bloccate» non è raggiunta. Nessun codice hook né documento session-hooks che finga la disponibilità del consumer persona. L'ordine resta #1855, #1901, #2024/#2107, #2113; la progettazione richiesta su hash/comando, env/B1/egress, output non fidato e Stop senza nuova autorizzazione resta nella coda.

## Ledger e conteggi

[Ledger del 9 dicembre](upstream-import-2026-12-09-ledger.json), derivato da quello dell'8: **355 voci**, le 354 ereditate più #2187 ricondotta al suo numero funzionale. È lo snapshot del perimetro ereditato con l'aggiunta necessaria a C, non un audit completo di ogni PR della wave 12.

| Stato | PR |
|---|---:|
| Avviabile, rinviata per dimensione/adattamento | 8 |
| Bloccata | 65 |
| Bloccata da prerequisito preciso | 21 |
| Da importare: decisione del proprietario | 5 |
| Esclusa: decisione del proprietario, vedi #475 | 10 |
| Già nel fork | 9 |
| Già nel fork (censimento storico) | 165 |
| Già nel fork su main | 10 |
| Port parziale proposto | 5 |
| Port parziale su main | 5 |
| Proposta preesistente, non su main | 2 |
| Rinviata | 45 |
| Rinviata per sicurezza | 4 |
| Rinviata: decisione già documentata su main | 1 |
| **Totale** | **355** |

Le **otto famiglie #475** sono contate separatamente: **10 PR interamente escluse** (#1562/#1563/#1630/#1679/#1697/#1704/#1733/#1834/#1863/#2259), fuori dalla coda da importare; **5 PR miste con soli scope esclusi** (#1745/#1766/#1819/#1827/#2080), già incluse nei rispettivi stati, senza sommarle una seconda volta. Restano 345 voci non interamente escluse, non tutte mancanti. I cinque port parziali proposti sono le slice C/D di questa notte (non cinque PR distinte). Altri cinque port parziali della notte 4 sono già su main: #1569 via #466, #1623 via #470, #1694 via #469, #1766 via #471 e #1947 via #472. #1792/#467 è ora registrata su main. Stato merged e commit di merge sono verificati sia su GitHub sia come antenati del main fissato; nessun ulteriore riesame di equivalenza del residuo viene implicato. Gli stati storici non diventano una nuova certificazione di equivalenza.

## Verifiche

### Lint

`npm run lint` passa prima delle PR e sulla combinazione locale delle sei proposte.

### Import

`npm run imports:check` passa: sulla combinazione 3051 moduli, 12717 archi locali, zero cicli runtime/eccezioni.

### Tipi dei test

`npm run typecheck:tests` passa senza nuovi errori: 659 diagnostici di debito espliciti invariati. Combinazione: 6174 root, 136 file test TSX. Nessuna allowance aggiunta.

### Documenti

`npm run docs:check` passa per ogni proposta e sulla combinazione; ripetuto sul rapporto finale. Triage aggiornato soltanto nelle righe delle aree toccate; nuove divergenze #475 in ordine alfabetico.

### Test e prove prima del codice

I [risultati per PR](upstream-import-2026-12-09-verification.json) distinguono i veri fail-before dall'errore di caricamento di un modulo nuovo assente su main. #476 ha un rosso comportamentale sul main iniziale; #478/#481 aggiungono controlli negativi nativi sulla verifica OS, poi ripassano con sorgente ripristinata. Logbook ha anche rossi sul candidato upstream non adattato e sulla slice precedente a #2098/#2143.

Combinazione: `npx vitest run src/approval src/config src/mentions src/logbook src/imap-mail src/prompt scripts/upstream-import-status.test.ts scripts/run-windows-core-tests.test.ts`: **162 file, 2735 passati, 1 skip preesistente** (`src/config/agent/persona-resolve.test.ts:63`, skipIf Windows). Zero nuovi test saltati, quarantene o disattivazioni. I nuovi file sono critical whole-file nel gate Windows. Nessun hash prompt cambiato dalle proposte; suite prompt sempre eseguita.

### Compatibilità Git e limiti

21 confronti `git merge-tree --write-tree` puliti fra le sei proposte e main; più sei contro il rapporto finale e il rapporto contro main: **28 controlli puliti**. La combinazione cumulativa è pulita e verificata separatamente. I conflitti documentale #476/main e manifest IMAP/mentions osservati durante il lavoro sono stati risolti sui branch prima della verifica finale.

Non sono state eseguite nuove prove native macOS/Linux, full suite globale o eval con modelli. Nessun nuovo errore rispetto a main è apparso nei controlli richiesti. La prova del presenter TUI è in-process; il callback worker IMAP è un contratto della futura composizione, mentre il figlio registrato è provato con processi reali su Windows. Nessuna di queste prove certifica consumer ancora assenti.
