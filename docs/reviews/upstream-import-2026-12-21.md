# Import upstream — notte 17

Status: current
Owner: docs/reviews/

Attività e prove reali: **11–12 dicembre 2026**, Europe/Rome. Il nome richiesto
2026-12-21 è l'etichetta della sequenza, non la data delle prove. Tutte le nuove
evidenze hanno la data reale. Base aggiornata e ricontrollata: **9fb46d0404**.
#567/#568/#569/#570 erano già su main. #566 e #571 restano riservate alla chat di
coordinamento: letti soltanto i loro riferimenti remoti, nessun branch modificato.
Nessuna PR unita; nessun contenuto integro dell'utente sostituito o cancellato.

## PR e ordine di unione proposto

Ogni tema parte direttamente da main, senza PR impilate. Ordine di revisione/unione
proposto: **#573 → #572 quando esce dalla bozza → #574 → #575 → rapporto**.
Le proposte sono indipendenti; la revisione delle sole misure non deve attendere
la bozza Linux. #566/#571 restano nella coda della coordinazione. Non essendo #566
su main, nessun nuovo consumer che dipende dal replay screen-only è implementato.

| PR | Livello / base | Esito e CI reale osservata, 23:44:26 UTC |
|---|---|---|
| [#573](https://github.com/Edo771977/Atomic-Agent/pull/573) | [doc/test], main | UIA 59/60, solo diagnostica. Test in corso; LSP, Self-host e Bubblewrap success |
| [#572](https://github.com/Edo771977/Atomic-Agent/pull/572) | [sicurezza], main, **bozza** | Primo click Linux host-only. Test in corso; LSP/Self-host success; Bubblewrap success dopo un retry dichiarato |
| [#574](https://github.com/Edo771977/Atomic-Agent/pull/574) | [doc/test], main | NetLog per destinazione, causa incompleta. Test in corso; LSP/Self-host/Bubblewrap success |
| [#575](https://github.com/Edo771977/Atomic-Agent/pull/575) | [doc/test], main | Studio AppContainer. Test in corso; LSP success |
| [#566](https://github.com/Edo771977/Atomic-Agent/pull/566) | [sicurezza], riservata | Head 1719174928: Test/LSP/Self-host/Bubblewrap success; Prompt regression skipped |
| [#571](https://github.com/Edo771977/Atomic-Agent/pull/571) | [doc/test], riservata | Head 0f91e0b2ec: Test in corso; LSP success; Prompt regression skipped |

[Snapshot con SHA e link ai workflow](upstream-import-2026-12-12-night17-ci.json).
In corso e skipped non significano passati. La CI del rapporto è letta dopo il
push e riportata nella descrizione per evitare un riferimento al proprio hash.
#437 resta estranea: nessuna modifica a project-path-rules o preferiti cloud.

## A — UIA Windows: secondo tentativo, backend ancora assente

Prova **eseguita** sulla sola WinForms inerte propria; consensi espliciti **simulati
attraverso il vero ApprovalGate**. Il prototipo conservato di #570 diventa soltanto
fixture/script diagnostico, senza codice di produzione o nuovo toggle/tool.
Fasi finite: startup, window, identity, tree, serialization, exit; solo durate,
codici, conteggi e motivi finiti, senza nomi/valori/identità native. Budget 5 s.

Tre serie complete: **20/20, 20/20, 19/20**. Totale 59 acquisizioni e 59 consensi
riusciti; campo ordinario leggibile, zero sentinel nei sink effettivamente
esercitati e 59 cancellazioni con zero matching helper residui. La serie fallita
non è omessa o trasformata in verde. Un'esplorativa precedente, separata, aveva
9 successi e un rifiuto al giro 10, codice 1 in 840 ms prima della prima fase.

| Ipotesi | Esperimento / tipo | Esito |
|---|---|---|
| Avvio PowerShell/.NET oltre 5 s | Eseguita: ogni helper a processo nuovo, primo evento parent confrontato col clock script | Nel giro 8 della terza serie: script exit riuscito a 1623 ms, primo evento parent 3227 ms, close parent 12408 ms, code 0, watchdog già scaduto. Avvio/chiusura/scheduling non attribuiti; nessun timeout aumentato o warm-up aggiunto |
| Focus/finestra non pronta | Eseguita: stessa finestra costruita senza Show/message pump, poi rilasciata; altra propria form invitata ad attivarsi | Non pronta: timeout; mostrata: ordinario leggibile. Rischio dimostrato, causa del vecchio giro 20 non dimostrata. Foreground effettivo non attestato, focus non escluso |
| Handle riciclato | Eseguita: PID/finestra incoerenti; simulate le race del contratto già su main | Incoerenza rifiutata. Vero riciclo HWND non eseguito |
| Antivirus | Eseguita: sola disponibilità/conteggio registri, nessun messaggio conservato | Defender abilitato, 31 record; nessun evento restituito nell'ora interrogata. Nessuna attribuzione all'helper; antivirus invariato |
| Corsa cancellazione | Eseguita: 59 cancel a 100 ms con audit, più immediate/startup/tree | Cancellazioni rifiutate; non attribuiscono il watchdog/close tardivo. Aggiunti timestamp host stdout-end/process-exit/close per il seguito |

Il criterio **60/60 non è raggiunto**. La causa del giro 20 della notte 16 è
**non trovata**, perché mancava la telemetria di fase. Solo [diagnostica e misure #573](https://github.com/Edo771977/Atomic-Agent/pull/573),
contratto aggiornato; nessun backend riabilitato. Parser/prompt 472/0/0, tipi
scripts puliti. Dati di fixture/parser sono **simulati**, non catture native.

## B — primo click Linux

[#572](https://github.com/Edo771977/Atomic-Agent/pull/572) introduce solo
createLinuxScreenControl, host-only e con enabled separato dalla lettura, spento
di default. Nessun tool del modello, consumer runtime/Fusion, testo, tasto,
recorder o replay. Catalogo/grammatica/prefisso/configurazione e pin invariati.

Prova **simulata**: 30 specifiche AT-SPI, livelli 1–5, one-shot, Deny/smart-low,
identità processo/finestra/elemento e sensibilità ricontrollate dopo il consenso,
cancel immediatamente prima della mutazione, nessun retry su esito incerto,
mascheramento e uso normale accettato. Il helper ripete processo/oggetto appena
prima dell'unico do_action(0). Password e sensibili chiedono all'umano. Risultato
solo semantico, senza handle, snapshot o valori; nessuna scrittura automatica store.

Prova **eseguita**: GTK3/Xvfb/AT-SPI reali, 20 giri sul codice finale, decisioni
esplicite simulate attraverso il vero gate. Un incremento esatto per click
approvato; contatore invariato con Deny e suo retry smart-low, cancel, finestra
ricreata, password, elemento/processo nativi stale. Etichetta ordinaria contenente
secretary accettata. Sentinel assente da richieste/payload/risultato/store fixture.
UI umana, Telegram e un futuro consumer runtime sono **non eseguiti**.

Test-first su main: modulo assente; native harness fermo prima di GTK, quindi quel
RED non è una prova desktop eseguita. Successivi falsi rifiuti di ordine proprietà
e frammenti di parole sono riprodotti prima della correzione. Intero screen/prompt:
**666/0/0 Windows e 666/0/0 Linux**. Mutazioni finali: **12 introdotte, 11 uccise**;
forceOneShot sopravvive perché askEveryLevel forza indipendentemente one-shot.
Bozza per il gate vero file symlink Windows non eseguito (EPERM); junction non
chiamata equivalente. Nessun pin allentato e nessuna mutazione automatica ripetuta.

## C — TCP iframe: catena ancora incompleta

[#574](https://github.com/Edo771977/Atomic-Agent/pull/574): prove **eseguite** su
Chromium Windows 158/Linux 156, server spia locali e sole pagine inerti proprie.
Venti ripetizioni dei tre casi per piattaforma. Nessun Chrome personale modificato.

| Caso | Windows TCP/HTTP/byte | Linux TCP/HTTP/byte | Cache |
|---|---:|---:|---|
| Positivo iframe leggibile | 27/80/60480 | 40/80/55600 | 1 download su 4 navigazioni in ogni giro |
| Bloccato, nessun hint | 25/0/0 | 20/0/0 | invariata |
| Bloccato, feature predizione off | 23/0/0 | 20/0/0 | invariata |

| Ipotesi | Esperimento distinto / tipo | Esito |
|---|---|---|
| Predizione | Eseguita: quattro sole feature loading-predictor aggiunte al disable-features del Chromium agente temporaneo, resto invariato | TCP persiste; nessun flag promosso |
| Aggancio target | Eseguita: veri bind/activate/target/spy con timestamp, nessun ritardo o guard disabilitato | Parent bind prima del TCP in tutti i casi; primo child-activate Windows prima del TCP, non legato all'esatto iniziatore; Linux nessuno osservato nei casi bloccati. Timing non prova la causa |
| Hint della pagina | Eseguita: iframe senza rel/preconnect, Link o speculation rule | TCP persiste: hint authored escluso per questa fixture |

Socket della destinazione → connect job è registrato. Matching destinazione,
group e tempo suggeriscono stream job/controller preconnect, ma manca il relativo
source_dependency: **zero percorsi completi registrati** nei casi bloccati.
Tentativi IPv6 falliti sono distinti dai TCP accettati dallo spia. Causa incompleta,
nessuna correzione. Mediane calde positivo/no-hint/off: Windows 84.70/87.60/85.32 ms;
Linux 104.01/96.86/96.17. Prima/dopo una correzione **non eseguito**. Totale per
piattaforma 120/0/0: 60 browser reali + 60 parser **simulati**. Prompt/parser 470/0/0.

## D, E — fattibilità Windows e host macOS mancante

[Studio #575](https://github.com/Edo771977/Atomic-Agent/pull/575), **eseguito** su
Windows senza installazioni o privilegi abilitati: venti tentativi per candidato.
Node/TypeScript copiati solo nelle nuove fixture; ACL cambiate soltanto lì.
AppContainer senza capabilities: progetto ordinario e vero language service
20/20, sentinel fratello leggibile **0/20**, exit 0. Confronto positivo baseline,
job prima del resume e token con soli privilegi rimossi: ordinario 20/20 e fratello
leggibile 20/20. Token più restricting SID: error 87 prima dello spawn, misura
non ottenuta. LPAC: 0x80000003 senza risultato; non contato come lettura bloccata.
Compatibilità Node con preserve-symlinks/main isolata e poi ripetuta venti volte.
Profilo temporaneo eliminato (codice 0), directory rimossa, sentinel assente dai
risultati. **Non eseguito** il protocollo/lifecycle completo del server legacy:
raccomandato continuare AppContainer, 2–3 notti; nessun codice di produzione.

#1827: nessun host macOS reale disponibile. Prova **non eseguita**, stesso comando:
venti volte `npx vitest run src/sandbox/sandbox-cache-mount-proof.test.ts -t "macOS native cache mount isolation"`.
Ogni giro dovrà avere 1 passato/0 fail/skip, shared originale, progetto ordinario
accettato e cache privata scrivibile. Windows/Linux e CI macOS di altre suite non
sono un sostituto della prova richiesta.

## Gate, fallimenti e non eseguiti

Per ciascuna proposta passano lint, imports:check, typecheck:tests (**659 debiti
invariati**, zero nuovi errori), docs:check e tutta src/prompt. I tipi scripts dei
parser passano. Nessuna nuova esclusione/quarantena o timeout/assert allentato.
Nessuna suite intera impilata richiesta: tutte le basi sono main. Non è dichiarata
eseguita l'intera suite Vitest locale; la CI completa è indicata col suo stato reale.

Gate filesystem Windows: venti giri sui file toccati tramite spazi/Unicode,
junction, forma 8.3 e unità logica subst non C.; zero differenze di byte. Vero file
symlink **non eseguito: EPERM**; volume fisico non C. **non eseguito**. Il relativo
limite mantiene #572 in bozza. [Evidenza dei gate](upstream-import-2026-12-12-night17-evidence.json).
Ricerca di cinque sentinel su 98 artefatti positivi (7.116.393 byte): **0 occorrenze**;
fixture/sorgenti, RED e mutazioni intenzionali separati. Nessuna storia personale
o route Telegram non esercitata viene chiamata verificata.

CI #572: primo Renderer network namespace **27 passati/1 timeout a 15 s** sul caso
alias Chromium con spazi. Riproduzione nativa main **1/0/27 filtrati** e candidato
**1/0/27 filtrati**: timeout non riprodotto, non dichiarato fallimento identico su
main. Un solo retry del job, stesso codice/test/timeout: **success** finale. Il
primo fallimento resta nella snapshot. W10.2 complete-step cost (skipped) invariato.
Gli altri 27 casi filtrati nella riproduzione non sono successi né nuove quarantene.

Saltate/non eseguite: vero symlink, volume fisico non C., vero HWND recycling,
foreground attestato/scan antivirus attribuito, UI umana/Telegram, zero-TCP dopo
una correzione, protocollo legacy completo e tutte le prove native macOS. Motivi
e singoli esiti sono dichiarati sopra; nessun test esistente disabilitato.

Merge-tree --write-tree è pulito con main e fra tutte le nostre proposte. I nuovi
head della coordinazione sono ricontrollati prima del rapporto. #437 conserva
solo i tre conflitti già presenti contro main: docs/user/upstream-2026-11-triage.md,
src/agent/agent-loop.ts e src/tui/tui-command.ts. Nessun nuovo conflitto introdotto
e nessuna risoluzione nei branch riservati. Tutti i diff restano sotto 1200 righe,
autore noreply e nessun trailer identificativo.

## F — upstream e ledger

`npm run --silent upstream:status -- --format json --upstream-ref upstream/main`,
prima e dopo fetch reale: main **9fb46d0404**, upstream **898d119caf**, **1034 commit**,
**119 identical / 21 presente / 66 pulito / 828 conflitto**, invariati. Entrambi i
JSON hanno SHA-256 ceec865631221c01182d23a58f511a29268c4154981aff7809eefc4fbcc39a6b.
Zero nuovi sorgenti e nessuna nuova sotto-wave da classificare.

Il [ledger notte 17](upstream-import-2026-12-12-night17-ledger.json) eredita con
ref/digest immutabile il ledger corrente #571: **355 identità**, 4 aggiornate e
351 invariate; categorie storiche 186/149/5 e 15 esclusioni #475 conservate.
Nessuna proposta non unita diventa una funzione su main. Broker non costruito;
consumer persona #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072 spenti;
#1855/#1867 rinviate. Esclusioni e #437 intatte, nessuna riapertura automatica.

## Cosa manca per chiudere le importazioni

Restano: stabilità e attribuzione UIA Windows; revisione/gate symlink del click
Linux e futuri consumer separati; catena TCP completa prima di una correzione;
server legacy Windows reale sopra AppContainer; renderer Windows/macOS e backend
screen macOS; nativo cache macOS. Nessuno di questi limiti è cancellato da un test
simulato, da una prova del language service o da una PR ancora aperta.

## Proposta di chiusura

Proposte per il proprietario, **non decisioni**. Ogni residuo della coda autorizzata
ha una sola strada. Voci congelate/escluse conservano la decisione già presa e non
sono riaperte; le 149 categorie storiche bloccate mantengono i motivi ereditati.

| Voce | Una strada proposta | Motivo / stima |
|---|---|---|
| #2001/#1756 | chiudere con limiti documentati | Complete; #1867 resta rinviata |
| #2047 sw1–sw5 | chiudere con limiti documentati | Complete su main; renderer separati sotto |
| #566/#571 | continuare, con stima | 0–1 notte review della coordinazione, branch riservati |
| #1680 Windows | continuare, con stima | 2–3 notti: causa non trovata e 59/60, backend assente |
| #1680 macOS | rinviare a un host specifico | macOS reale con accessibility e fixture propria |
| #1691 primo click Linux | continuare, con stima | 0–1 notte review più host Windows con symlink; #572 bozza |
| #1691 recorder/testo/tasti | continuare, con stima | 2–3 notti in wave Linux separate secondo contratto, non implementate qui |
| #555 TCP | continuare, con stima | 1–2 notti attribuzione, esito incerto; mancano dipendenze generatrici e zero-TCP |
| #1905 Windows | continuare, con stima | 2–3 notti per server/lifecycle e asset/ACL reali; AppContainer motore promettente |
| #1905 macOS | rinviare a un host specifico | macOS reale per confine letture legacy |
| #1827 | rinviare a un host specifico | macOS reale, venti prove cache mount richieste |
| #2047 renderer Windows | continuare, con stima | 2–4 notti fattibilità/isolamento; host esiste, backend assente |
| #2047 renderer macOS | rinviare a un host specifico | macOS reale per isolamento renderer |
