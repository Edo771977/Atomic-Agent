# Import upstream — notte 16

Status: current
Owner: docs/reviews/

Attività e prove reali: **11 dicembre 2026**, Europe/Rome. Il nome
upstream-import-2026-12-20.md è l'etichetta della sequenza richiesta, non la data
futura delle prove. Base aggiornata e ricontrollata: b0e84115a4. #560–#565 erano
unite prima dell'incarico; solo #437 era aperta. Nessuna PR è stata unita da questa
chat e nessun checkout preesistente è stato ripulito o sostituito.

## Proposte e ordine di revisione

Tutte partono direttamente da main, senza dipendenze impilate. Ordine suggerito:
#566 → #567 → #568 → #570 → #569 → rapporto. Sono indipendenti; il contratto
#569 precede qualunque futura implementazione input, non la lettura UIA.

| PR | Livello | Scopo | CI GitHub osservata, 20:32 UTC |
|---|---|---|---|
| [#566](https://github.com/Edo771977/Atomic-Agent/pull/566) | [sicurezza] | Replay screen-only senza prerequisiti browser | `1719174928` · al controllo dopo il push 15 job in corso, promptfoo saltato |
| [#567](https://github.com/Edo771977/Atomic-Agent/pull/567) | [normale] | App in coda, pin espliciti, indentazione | Test/Self-host/LSP: success; Bubblewrap success dopo un retry dichiarato; Prompt regression skipped |
| [#568](https://github.com/Edo771977/Atomic-Agent/pull/568) | [doc/test] | Strumentazione e misure consentite, causa TCP aperta | Test/Bubblewrap/Self-host/LSP success |
| [#570](https://github.com/Edo771977/Atomic-Agent/pull/570) | [doc/test] | UIA contratto/test, backend ritirato dopo 19/20 | Test in_progress; Self-host/Bubblewrap/LSP success; Prompt regression skipped |
| [#569](https://github.com/Edo771977/Atomic-Agent/pull/569) | [doc/test] | Contratto input e recorder, nessun codice | Test/LSP success |

La [snapshot CI e delle prove](upstream-import-2026-12-11-night16-evidence.json)
contiene SHA, link ai workflow e ora UTC. In corso e skipped non significano passati.
La CI di questo rapporto viene letta dopo il push e riportata nella descrizione
per evitare auto-riferimenti al suo stesso hash. #437 resta estranea e intatta.

## A — seguiti minori

#566 legge il contenuto fidato prima di decidere se applicare i due controlli
browser. Solo una sequenza non vuota di passi screen evita il controllo browser.
Anche uno scenario vuoto richiede il browser dell’agente. Con replay disabilitato
o profilo personale il rifiuto precede la creazione della sessione Chromium. Restano gate screenLinux.enabled, Linux, trust, masking,
consenso screen_capture per acquisizione e filtro del turno.

| Prova | Tipo | Risultato |
|---|---|---|
| #566 scenari vuoti, `ea56849c62` → `1719174928` | due rifiuti simulati e caso consentito con Chromium reale | 1 passato e 2 falliti → 3 passati. Il caso consentito apre una sessione e completa zero passi |
| #566 browser, screen, approval e prompt su Windows | eseguita con Chromium e fixture simulate | 1752 passati, 0 falliti, 7 saltati. Lint e docs:check superati |
| Test-first screen-only su main | simulata | 19 passati, 4 falliti, 0 skip |
| Screen/adapter/prompt Windows | simulata, filesystem reale | 625/0/0 |
| Screen-only + store, venti giri Windows | simulata, filesystem reale | 980/0/0; spazi, sottocartelle, junction, 8.3 e unità subst non C: |
| Replay/approval/store Chromium Windows | eseguita, consensi simulati | 90/0/0 |
| Replay/store/prompt Chromium Linux | eseguita e seam simulate | 553/0/1; caso 8.3 Windows non eseguito su Linux |

Mutazioni #566: **8 introdotte, 5 uccise**. Sopravvivono tre controlli ridondanti:
iniziale trust e gate screen/piattaforma, ancora applicati da verify/adapter.
Nessun vincolo disattivato. Nuova acquisizione AT-SPI nativa non eseguita per il
minore; nessuna affermazione di zero rete da questi test.

#567 accoda app.list/read/create/update/delete, riportando browser.navigate al
primo posto. Cerca tutti gli accessi descriptors[0]: conformance usa ora il nome
esplicito; fs-hash-contract usa il primo dopo un filtro per nome e resta invariato.
Pin intenzionali in step-main-parity, step-format-admission, conformance e inventory.
App off: hash catalogo/grammatica/prefisso identici ai byte misurati su main.
App on: nuovi hash catalogo/prefisso; grammatica e schemi invariati.
Test-first **4/1/0**, poi comando richiesto completo src/prompt + src/agent/step +
tool-contract-conformance **1099/0/63**, prove simulate su Windows. I 63 W10.2
opt-in non sono successi; job, costi, timeout e benchmark restano intatti.
Una correzione prima della chiusura conserva i fine-riga storici del benchmark e
l'indentazione del solo builder locale, senza cambi semantici ulteriori.

## B — attribuzione dei TCP #555

La causa resta **non attribuita**. #568 pubblica soltanto strumentazione e misure;
nessun flag o preferenza di Chromium cambia. Nessun Chrome personale/CDP esterno
è modificato. Il dato bloccato 40 TCP/40 casi per piattaforma, 0 HTTP/byte, è
**ereditato e non rieseguito** qui. Nessuna riproduzione operativa di aggiramento.

| Ipotesi | Esperimento/evidenza | Esito e limite |
|---|---|---|
| Speculazione del browser | Flag main ispezionati; NetLog su pagine consentite | Compatibile, non dimostrata. Job preconnect aggregati presenti anche senza riferimento allo spia; includono background/CDP. Manca catena causale per destinazione. |
| Suggerimenti preconnect della pagina | Fixture ereditata ispezionata senza rel/Link preconnect; nuovo caso consentito con hint esplicito | Gli hint sono assenti nel caso ereditato. Un hint consentito produce TCP senza HTTP/byte, ma la stessa firma non attribuisce i vecchi socket. |
| Tempistica target | Nuove fasi launch/CDP-ready/target-created/navigation/spy e dipendenze NetLog | Strumentata, non esclusa. Clock diversi; niente ritardi di interception iniettati. Il successo di un iframe consentito non determina l'ordine del socket bloccato. |

Prove **eseguite**: Chromium Windows 158 e Linux 156, server locali, venti giri
ciascuno di plain/iframe/preconnect consentiti, **60/0/0 per piattaforma**.
Controllo positivo iframe: Windows **23 TCP/80 HTTP/60480 byte**, Linux
**40/80/55600**. Preconnect consentito: **22/0/0** Windows, **20/0/0** Linux.
Pagina senza riferimenti allo spia: **0/0/0** su entrambe, con controllo positivo
separato. Non è una promessa sull'intera rete del browser.

Cache: in ogni caso **un download su quattro navigazioni**. Mediana navigazioni
calde plain/iframe/preconnect: Windows **57,40 / 83,13 / 55,98 ms**, Linux
**64,84 / 109,75 / 64,49 ms**. Before/after di una correzione: **non eseguito**,
perché nessuna correzione è giustificata. Nuova matrice blocked iframe/OOPIF/hint e
WebSocket worker dedicato: **non eseguita**; rimane lavoro aperto.

## C — UIA Windows: fallback a contratto e test simulati

Il tentativo nativo è **eseguito**, non una simulazione di Windows. Le serie
precedenti con propria WinForms erano passate, con consensi esplicitamente
simulati, campo ordinario leggibile, omissione sentinel nei sink verificati e
helper cancellati senza residui osservati. L'ultima matrice completa ha però
prodotto **19 acquisizioni riuscite e un fallimento al giro 20**: **839 test
passati / 1 fallito / 0 skip**. L'helper ha riportato il messaggio sanitizzato
refused-or-cancelled; fase e causa precise non sono attribuite. Il criterio di
venti giri stabili non è soddisfatto.

Applicato il fallback esplicitamente richiesto: **#570 è solo [doc/test]**.
Il backend e i suoi nuovi test nativi sono ritirati insieme dalla proposta;
evidenze, patch con digest e primo prototipo nella storia della PR sono conservati.
Nessun adapter/helper di produzione, API, toggle, tool, screenshot, input o replay
Windows viene fornito. Budget 5s, assert e timeout non sono attenuati. Non si
promuovono le serie precedenti verdi a certificazione di un backend stabile.

| Prova | Tipo | Esito e limite |
|---|---|---|
| Prime matrici del prototipo | eseguita + fixture/consensi simulati | 420/0/0, 640/0/0 e 780/0/0 separati; ritirati, non gate della proposta finale |
| Ultima matrice con WinForms, password e API key | eseguita, consensi simulati | 839/1/0; diciannove acquisizioni riuscite, ventesima rifiutata; stabilità non ottenuta |
| Suite ampia prototipo screen/prompt/approval/manifest | eseguita + simulata | 1128/0/1; skip POSIX persona preesistente, non una prova di stabilità |
| Specifica finale UIA + manifest | simulata, reali Gate/presentation/parser e filesystem fixture | Venti giri Windows e venti Linux: **920/0/0 per piattaforma**, nessun backend UIA chiamato |
| Intero screen/prompt/manifest finale | simulata e contratti esistenti | **648/0/0 Windows e 648/0/0 Linux** |

Il modello è interamente nel file screen-windows-contract.test.ts, escluso dalla
build. Ha identity/capture solo di fixture e include un albero UIA inerte con
IsPassword, getter di nomi/valori che lanciano se letti indebitamente, chiavi
API/access/private, processo estraneo e limiti #548. Conserva test di gate,
Deny/smart-low, cambi identità, cancellazione, mascheramento completo di workdir,
payload e composizione con il masker/wait del replay. Positivi ordinari dopo i
rifiuti. Non è un'implementazione o emulazione di UIA nativa.

Il test-first del prototipo aveva mostrato modulo assente, poi 26/2/0 → 28/0/0
per owner/identità. L'ulteriore workdir sensibile ha dato 24/1/0 → 25/0/0; anche
l'etichetta API key ha fallito prima dell'estensione della classificazione. Sono
prove sul prototipo, conservate senza chiamarle certificazione della proposta.
Mutazioni misurate prima dell'ultimo affinamento delle etichette: **23 introdotte,
22 uccise**, solo forceOneShot ridondante con askEveryLevel sopravvissuto. Il diff
finale non ha codice di produzione a cui attribuire quei risultati.

Per riaprire occorre attribuire il rifiuto e scrivere un nuovo gate nativo prima
del backend: venti acquisizioni/venti consensi, campo ordinario leggibile, zero
sentinel nei sink e zero helper residui, più cancel e percorsi/alias. Nessuna
certificazione di UI umana, Telegram, volume fisico non C: o vero symlink Windows.

## D, E — progetto e host mancante

#569 è **solo progetto**: azioni semantiche, screen_control per singola azione a
ogni livello, finestra/elemento ricontrollati immediatamente prima, nessun grant di
sessione. Regola proposta: l'agente non scrive segreti; campi password/sensibili
richiedono completamento umano e nuova ispezione/approvazione. Store solo semantico,
mai snapshot/handle/password/default/grant; annullamento e completamento incerto
non causano retry automatici. Matrice GTK/AT-SPI e WinForms/WPF/UIA da scrivere
prima del codice. Tutte le prove di input/recorder sono **non eseguite**.

#1827: nessun host macOS reale disponibile in questa sessione, solo Windows e
container Linux. I venti giri sandbox-cache-mount-proof macOS sono **non eseguiti**,
non simulati e non sostituiti dai risultati macOS di altre suite CI.

## Gate, fallimenti e non eseguiti

Prima di ogni PR: lint, imports:check (zero cicli/eccezioni), typecheck:tests
(**659 debiti invariati**, nessun errore nuovo), docs:check e tutta src/prompt.
Per il manifest UIA del prototipo passa anche tsc scripts; il fallback ha soltanto test e relativa lista CI. Nessun protocollo sidecar-event cambia;
nessun messaggio runtime viene generato. Ogni proposta resta sotto 1200 righe,
autore noreply, nessun trailer identificativo. Nessuna prova negativa senza caso
ordinario accettato. Dati personali e file preesistenti preservati.

Errori intermedi conservati: container Chromium root senza opt-in no-sandbox
(33 fallimenti ambientali; ambiente corretto 553/0/1); snapshot Linux iniziale B
senza file non tracciato (nessun test trovato; corretto 60/0/0); fixture UIA senza
state parent; ControlView/Show implicito restituiva solo root; fake helper con
stdin già chiuso; nuovo TS7053 risolto col tuple type; inserimento in testa al
manifest rompeva due fixture che usano il primo elemento, corretto preservando
l'ordine storico, assert intatti. Non sono regressioni dichiarate già su main.

CI #567: primo job Renderer network namespace **27 passati/1 timeout a 15s** nel
caso alias Chromium con spazi. Riproduzione locale eseguita su **main 1/0/27** e
su **#567 1/0/27**; 27 casi filtrati, non quarantinati. Timeout non riprodotto,
quindi non dichiarato fallimento identico su main. Un solo retry del job fallito,
nessun cambio ai timeout/test: **success** finale. Il primo fallimento resta qui.
W10.2 complete-step cost (skipped) non modificato.

Skip/selezioni dichiarati: 63 costi W10.2 opt-in locali; caso 8.3 su Linux in A;
nel prototipo sette e poi dieci casi UIA/PowerShell Windows su Linux; il fallback finale ha zero skip; il caso POSIX persona nella suite approval Windows; 24 casi filtrati nel gate mirato path browser
(3 passati) e 27 nel controllo alias renderer (1 passato per base). Nessun test
esistente disabilitato, saltato o quarantinato per far passare il lavoro. Non
eseguiti: nativo macOS, volume fisico non C:, UI umana, Telegram end-to-end,
backend renderer Windows/macOS, screen input/recorder e replay Windows.

Ricerca sentinel: 330 artefatti positivi, cinque valori, zero occorrenze.
Gate byte finale di 29 file tramite junction con spazi e 8.3, venti giri: zero differenze. Il vero
symlink file Windows è **non eseguito**: il sistema rifiuta con EPERM; non è
chiamato equivalente alla junction. Dettagli nella snapshot; fixture/sorgenti, RED e mutazioni intenzionali sono separati dai sink.
Merge-tree controllato contro main e fra tutte le nostre PR: dettagli nell'evidenza.
Non si risolvono i conflitti storici della #437 né si toccano i suoi contenuti.

## F — upstream e ledger

`npm run --silent upstream:status -- --format json`, prima e dopo con fetch reale:
main **b0e84115a4**, upstream **898d119caf**, **1034 commit**, **119 identical /
21 presente / 66 pulito / 828 conflitto**, invariati. I due JSON integrali locali
hanno lo stesso SHA-256 6518a155d0c6b804aafefe7143eb5953b487e5c6ec0f90259a202ba7d18de124.
Nessun nuovo commit sorgente da classificare e nessuna nuova sotto-wave inventata.
Questi sono confronti di commit interi, non un conteggio di funzioni concluse.

Il [ledger notte 16](upstream-import-2026-12-11-night16-ledger.json) eredita con
ref/digest il ledger notte 15: 355 identità, sette aggiornate e 348 invariate;
categorie 186/149/5 e 15 esclusioni #475 conservate. Non si promuove una PR intera
per una sola slice. Censimento e guida delle sole funzioni già su main aggiornati.
Persona congelata: consumer #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072
spenti, nessun broker; #1855/#1867 rinviate. Esclusioni #475 e project-path-rules /
preferiti cloud #437 intatti.

## Cosa manca per chiudere le importazioni

Stime di lavoro orientative dopo review, non promesse di unione. Le 149 categorie
storiche bloccate mantengono i motivi individuali ereditati, non diventano una nuova
coda autorizzata. Nessun import escluso o consumer persona viene riaperto.

| Voce | Cloud/checkout e seguito | Prova host reale, comando e criterio | Stima |
|---|---|---|---|
| Minori A | Revisionare #566/#567 indipendenti | npx vitest run src/prompt src/agent/step src/tools/tool-contract-conformance.test.ts; screen-only/browser misto e off byte-identici; gate Windows path già eseguiti | 0–1 notte review |
| #555 TCP | Revisionare #568; seguire dipendenze NetLog della destinazione senza bypass operativo; niente flag a caso | Windows/Linux: venti giri della futura matrice spia con positivo, blocked iframe/OOPIF/preconnect 0 TCP, cache 1/4 e mediane prima/dopo; comando nativo della correzione da scrivere prima del codice. Oggi solo browser-network-observation.test.ts consentito | 1–2 notti attribuzione, esito incerto |
| #1680 Windows | Revisionare il solo contratto/test #570; attribuire il rifiuto 19/20, backend ancora assente | Oggi npx vitest run src/tools/os/screen/screen-windows-contract.test.ts è simulato. Prima di produzione introdurre un nuovo test UIA nativo: venti catture/venti consensi, zero sentinel/helper, campo ordinario, spazi/Unicode/link/8.3/non-C. Nessun comando di acquisizione stabile disponibile oggi | 2–3 notti + host, esito da verificare |
| #1680 macOS e replay Windows | Contratto separato; nessun fallback a screenshot/input | Backend nativo da progettare; test attuale Windows su macOS deve rifiutare prima di capture. Per abilitare serve app propria con campo password, identità/accessibility e venti consensi senza leak | 2–3 notti per piattaforma |
| #1691 input/recorder | Revisionare #569, poi scrivere matrice nativa prima del codice | GTK/AT-SPI e WinForms/UIA: ciascuna azione una sola mutazione dopo un consenso; race/Deny/cancel non inviano input, normale ripartenza accettata. Nessun comando di input funzionante oggi | 2–3 notti Linux, Windows separato |
| #2047 | sw1–sw5 complete su main; restano renderer Windows/macOS e interattività | Linux: ATOMIC_AGENT_REQUIRE_BWRAP=1 ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH=/usr/lib/chromium/chromium npx vitest run src/tools/app/app-renderer.test.ts. Altri host: nuovo isolamento OS con spia TCP/HTTP e positivo, 20 giri 0 connessioni; oggi rifiutano | 2–4 notti per backend, fattibilità da verificare |
| #1905 | Linux TS ristretto completo, limiti Python/legacy espliciti | Windows/macOS legacy: npx vitest run src/tools/os/fs/lsp src/prompt più futuro server reale con libreria ordinaria e sentinel fratello; nessuna lettura del fratello e progetto ordinario accettato. URI masking non basta | 2–3 notti per piattaforma |
| #1827 | Implementazione su main, manca solo prova nativa macOS | Su macOS: venti volte npx vitest run src/sandbox/sandbox-cache-mount-proof.test.ts -t "macOS native cache mount isolation". Ogni giro 1 passato/0 skip/fail, shared=original shared bytes, progetto=normal project accepted, cache privata scrivibile | 1 notte/host |
| #2001/#1756 | Complete, mantenere regressioni | Nessun nuovo gate host richiesto | 0 |
| Persona/#1855/#1867/esclusioni | Nessuna costruzione o riapertura | Una prova host non autorizza lo scongelamento | Fuori stima autorizzata |
