# Import upstream — notte 18

Status: current
Owner: docs/reviews/

Attività e prove reali: **12 dicembre 2026**, Europe/Rome. Il nome richiesto
2026-12-22 identifica la consegna nella sequenza, non la data delle prove; tutti
i nuovi file di evidenza portano la data reale. Partenza da main aggiornata
**179e99ea02**, ricontrollata dopo il lavoro e invariata. Le notti 16/17 sono
unite; inizialmente l'unica PR aperta era #437, confermato via GitHub. Nessuna PR
unita, nessuna modifica a project-path-rules o preferiti cloud.

## PR e ordine di revisione/unione

Ogni tema parte direttamente da main, senza dipendenze impilate. Ordine proposto
**#578 → #580 → #579 → questo rapporto**: priorità A/B/C, anche se il fix C è
stato pubblicato mentre le tre serie native B terminavano. Sono indipendenti.

| PR | Livello / base | CI GitHub osservata, 2026-12-12 13:00:35 UTC |
|---|---|---|
| [#578](https://github.com/Edo771977/Atomic-Agent/pull/578) | [doc/test], main | Test: in_progress; LSP read isolation: success |
| [#579](https://github.com/Edo771977/Atomic-Agent/pull/579) | [sicurezza], main | Test: in_progress; LSP read isolation: success; Self-host image: success; Bubblewrap isolation: success |
| [#580](https://github.com/Edo771977/Atomic-Agent/pull/580) | [doc/test], main | LSP read isolation: in_progress; Test: in_progress |

Il rapporto è una PR **[doc/test] su main**, aperta dopo questi gate; il suo numero
e la CI dopo il push sono riportati nella descrizione della PR per evitare un
riferimento circolare al proprio hash. #437 rimane aperta e intatta, fuori da
questo ordine. La [snapshot CI con SHA, job e link](upstream-import-2026-12-12-night18-ci.json)
è una lettura reale, non una previsione: in_progress non significa successo.
Su #578 i due job test default/no-canvas, smoke, diagnosi Windows e browser macOS
sono success; proseguono Windows core e due W10.2. Su #579 Bubblewrap/renderer,
Self-host e LSP sono success, Test è ancora in corso. Su #580 Test/LSP sono
appena partiti. Nessun retry o modifica dei job W10.2 o sandbox-git-integration.
Il suffisso del nome W10.2 '(skipped)' non è la conclusione del job.

## A — #1905 Windows: fallback doc/test

**Eseguita**: venti profili AppContainer senza capability, venti tentativi di
aggiungere solo l'ACE RX del relativo SID al Node risolto, **20/20 rifiuti** senza
elevazione. Node è in Program Files, proprietario SYSTEM. Descrittori originali
byte-identici prima/dopo **20/20**, profili rimossi **20/20**; questo preflight
non avvia server. Nessuna ACL sostituita da una copia salvata, nessun privilegio
o installazione. [Studio/prove della PR #578](https://github.com/Edo771977/Atomic-Agent/pull/578).

Un'esplorazione del protocollo con Node copiato è **eseguita**, ma il positivo
hover/diagnostica fallisce e l'AppContainer non produce risultato entro 18 s:
non prova isolamento e non sostituisce il runtime risolto. Anche il secondo
tentativo di debug conserva quel limite; non è un successo o una matrice stabile.
Sono **non eseguiti** per un launcher di produzione: lifecycle completo,
home reale/fratello, normali/errori/cancel ACL, symlink/8.3/non-C e audit dei
discendenti. Nessuna opzione, warning di fallback o launcher di produzione è
aggiunto. #1905 Windows rimane in corso, **2–3 notti** stimate per il contratto
del runtime risolto e la matrice completa. Renderer Windows segue, fuori notte.

## B — #1680 Windows: ultimo tentativo e limite definitivo

**Eseguita** sulla sola WinForms propria: **0/20, 0/20, 0/20**. Nessun giro
fallito omesso. Decisioni esplicite **simulate tramite il vero ApprovalGate**
quando raggiunte; 60 consensi non sono attestati dalle righe fallite. Il budget
originario comprende anche startup e consegna al padre; tre tentativi nativi
strumentati con quel budget falliscono anch'essi. Il segnale ready dopo il setup
consente di separare le fasi. La correzione nei soli script di prova assegna
15 s a startup, mantiene **5 s al lavoro UIA**, controlla anche il clock nativo
e impone 5 s separati a exit/close; taskkill resta 2 s e gli altri limiti invariati.

| Fase, tutte le 179 invocazioni dei 60 giri | Min / mediana / max ms |
|---|---|
| Spawn/spawned nel padre | 8 / 11 / 18 |
| Ready nel clock helper | 73 / 84 / 118 |
| Ricezione ready nel padre | 371 / 419 / 543 |
| Lavoro ready→exit, solo 119 helper con entrambi i marker | 3256 / 3848 / 4758 |
| Exit nel clock helper, stessi 119 | 3332 / 3940 / 4842 |
| Ricezione exit nel padre, stessi 119 | 3637 / 4291 / 5192 |
| Ricezione process-exit nel padre | 3656 / 4565 / 9081 |
| Ricezione close nel padre | 3656 / 4565 / 9082 |

I 119 completamenti sono soprattutto identity probe, **non 119 catture**. Nei
timeout senza exit la durata nativa finale è ignota. I due clock hanno origini
diverse: non si sottraggono per inventare una latenza pura di consegna. L'ipotesi
giustifica separare le fasi ma non risolve la stabilità né attribuisce il vecchio
giro 8; anche comandi/gate concorrenti gravavano sull'host. [Ogni fase e limite
nella PR #580](https://github.com/Edo771977/Atomic-Agent/pull/580).

**Eseguite separatamente** 20/20 cancellazioni a ready, output vuoto, zero helper
in ogni audit. Audit finale globale delle due forme LF/CRLF del sorgente: zero.
Sono **non certificati** dal criterio fallito: campo ordinario, sentinel in tutti
i sink, 60 consensi e accettazione dei percorsi. I runner tentano spazi/Unicode,
junction, 8.3 e subst; vero symlink e volume fisico non C sono **non eseguiti**,
come UI/Telegram/consumer e cancellazione in ogni fase UIA. Nessun backend entra.
Il contratto registra **chiusa con il limite per decisione del proprietario**.

Prove **simulate** budget/parser: main 1/5/0; readiness con watchdog originario
3/3/0; finale **11/0/0**, ripetuto **20/20**. I runner nativi richiedono la
variabile esplicita, i test di default usano timer/subprocessi finti.

## C — correzioni click Linux

[#579](https://github.com/Edo771977/Atomic-Agent/pull/579), **simulata**: completed
solo dopo i ricontrolli; eccezione post-click, identità cambiata o risultato false
restano uncertain senza retry. NFKC, rimozione Cf, comuni omoglifi cirillici e parole
tedesche/francesi/russe/spagnole/portoghesi/italiane condivise con il helper Python.
Ogni rifiuto ha Salva accettato; anche normali nomi Unicode e frammenti di parola
restano accettati. Mapping finito, nessuna pretesa universale sui confusabili.

Test-first su main: host **38/11/0**, helper **0/9/0**. Finale **58/0/0** per
giro, **20/20** giri; Python reale con GI/processi finti, quindi prova **simulata**.
Mutazioni **9 introdotte, 9 uccise**, mappate ai vincoli nella PR. Screen/prompt
**694/0/0**. GTK/AT-SPI nativo, consensi UI/Telegram e consumer produzione sono
**non eseguiti** in questa notte. Il default-off e catalogo/schema/grammatica/
prefisso restano quelli di main; nessun tool o pin aggiunto/allentato.

## D — stati finali e consumer

Decisioni del proprietario, applicate a [censimento](upstream-import-2026-12-10-census.md),
[fork differences](../user/fork-differences.md) e [ledger](upstream-import-2026-12-12-night18-ledger.json).
Le proposte nuove restano da revisionare: la tabella non le chiama codice su main.

| Voce | Stato | Limite / motivo |
|---|---|---|
| #2001 | chiusa | Headless conserva allowlist solo restrittive, output bounded e rifiuto quando manca il consenso; non aggiunge una TTY. |
| #1756 | chiusa | I grant restano vincolati al turno; #1867 resta rinviata e subagent.run escluso. |
| #2047 sw1–sw5 | chiusa | Store/catalogo/UI restano opt-in; il renderer isolato disponibile è Linux, senza bridge runtime. |
| #555 TCP iframe | chiusa | 0 HTTP e 0 byte nei casi bloccati, ma TCP possibile e causa non attribuita; nessun altro lavoro di attribuzione per decisione del proprietario. |
| #1680 Windows | chiusa | Ultimo tentativo sotto 60/60: backend di produzione assente, conservati soltanto contratto, test e misure. |
| #1680 macOS | rinviata a macOS | Serve un host macOS reale con accessibility e fixture propria. |
| #1827 | rinviata a macOS | Le venti prove native del cache mount su macOS non sono eseguite. |
| #1905 Windows | in corso | AppContainer language service positivo nello studio, ma il runtime risolto nega le ACE senza elevazione; lifecycle completo non certificato. |
| #1905 macOS | rinviata a macOS | Confine letture legacy non provato su un host macOS reale. |
| #2047 renderer Windows | in corso | Backend Windows assente; segue #1905 riusandone AppContainer e non viene implementato in questa notte. |
| #2047 renderer macOS | rinviata a macOS | Isolamento renderer da verificare su un host macOS reale. |
| #1691 click Linux | rinviata | API host #572 presente su main e fix #579 proposto; esposizione a un consumer resta una decisione futura. |
| #1691 testo/tasti/recorder | rinviata | Nessun consumer del click deciso; nessuna implementazione aggiunta. |
| #1855 / #1867 | rinviata | Hook di sessione e seguito fan-out restano rinviati; consenso persona congelato. |

Stime solo per le due voci in corso: #1905 Windows **2–3 notti**; renderer
#2047 Windows **2–4 notti dopo #1905**, riusando AppContainer, non in questa notte.
Esclusioni #475 definitive e 9 consumer persona congelati conservati; broker
non costruito. Nessuna nuova attribuzione TCP: dati #555 ereditati **eseguiti**
Windows 25/0/0 e 23/0/0, Linux 20/0/0 e 20/0/0 (TCP/HTTP/byte nei due casi).

L'[inventario senza consumer](../user/imported-without-consumers.md) elenca opzione,
punto di aggancio mancante e approvazione futura per replay, screen Linux, click,
contratto UIA, logbook e media helper. Ispezione statica **eseguita**, consumer/UI
**non eseguiti**; nulla è abilitato e l'indice file resta escluso.

## Gate, upstream, salti e limiti delle prove

Per tutte le PR: lint, imports:check, typecheck:tests (**659 debiti invariati,
zero nuovi errori**), docs:check e tutta src/prompt verdi; A/B prompt **467/0/0**,
C screen/prompt 694/0/0. Controlli CLI **eseguiti**, comportamento di fixture
**simulato**. Il rapporto ripete i propri gate. Suite Vitest intera locale **non
eseguita**: basi tutte main, nessuna PR impilata; stato suite completa nella CI
GitHub, senza dichiararla verde prima della conclusione. Nessun test disattivato,
saltato ad hoc o messo in quarantena, nessun timeout/assert allentato per passare.

Passi CI condizionali già saltati: rimozione canvas nel job default; nel no-canvas
doc/import/type-debt, browser-report ed eval duplicati. Sono passi esistenti della
matrice, non nuovi skip di test. Non trasformati in passati. Nessun nuovo errore
locale finale da attribuire a main; RED e mutazioni sono fallimenti intenzionali.
L'errore iniziale del fixture Python non UTF-8 è corretto prima di RED/mutazioni/
loop finali, senza toccare il filtro per far passare il test.

Voci non eseguite: macOS per #1827/#1680/#1905/renderer (host specifico rinviato),
renderer Windows (ordine del proprietario), consumer click/testo/tasti/recorder
(decisione rinviata), launcher LSP stabile (preflight negato), ulteriori prove
TCP (chiusa), ogni superficie esclusa o congelata. Motivi e distinzioni di alias
sono conservati; nessun successo simulato vale come prova del backend nativo.

upstream:status **eseguito prima e dopo** fetch reale: fork 179e99ea02,
upstream **898d119caf**, **1034** commit, **119 identical / 21 presente / 66 pulito /
828 conflitto**, invariati. **Zero nuovi commit da classificare**. Le snapshot
complete locali sono vincolate per digest nell'[evidenza compatta](upstream-import-2026-12-12-night18-evidence.json).
Il ledger eredita **355 identità** dal ref/digest immutabile della notte 17,
con categorie storiche 186/149/5 e 15 esclusioni conservate; gli stati operativi
aggiornati non sono un nuovo audit di equivalenza di tutte le identità.

Ricerca **eseguita** dei cinque sentinel negli artefatti locali JSON/log generati:
**138 file, 4392310 byte, 0 occorrenze**. Sorgenti, RED, mutazioni e debug
sono separati. Non sono scansionate cronologie personali o route mai esercitate.
merge-tree --write-tree è verificato con main e fra ogni coppia delle nostre PR;
nessun conflitto. Diff sotto 1200 righe, autore noreply, nessun trailer di modello.
Le evidenze non sostituiscono le ACL o contenuti integri dell'utente.
