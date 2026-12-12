# Censimento filtrato per identità — notte 6

Status: current
Owner: docs/reviews/


## Stato verificato notte 16 — 11 dicembre 2026

Main aggiornato b0e84115a4: #560–#565 unite esternamente prima dell'incarico; solo #437 aperta all'inizio. Nessuna unione da questa chat. Proposte indipendenti da main: #566 [sicurezza] screen-only, #567 [normale] ordine app, #568 [doc/test] misure browser consentite, #570 [doc/test] solo contratto e fixture UIA Windows, #569 [doc/test] contratto input/recorder. Il [rapporto richiesto notte 16](upstream-import-2026-12-20.md) distingue prove eseguite, simulate e non eseguite; [ledger ereditato con digest](upstream-import-2026-12-11-night16-ledger.json). UIA: ultimo gate nativo 19/20, backend ritirato dalla proposta; restano contratto e test simulati, nessuna lettura Windows abilitata; macOS #1827 non eseguita. Causa dei TCP #555 ancora non attribuita, nessuna correzione speculativa. Upstream prima/dopo 898d119caf: 1034 commit, 119 identical/21 presente/66 pulito/828 conflitto; zero nuovi sorgenti e nessuna nuova sotto-wave. Conservate 355 identità, categorie 186/149/5 e 15 esclusioni #475; persona/broker/consumer congelati. Lo snapshot notte 15 sotto rimane storico, non è lo stato attuale.

## Decisioni del proprietario — notte 18

Attività reale **12 dicembre 2026**, base main `179e99ea02`. Questi stati operativi
sostituiscono le proposte della notte 17 e i residui storici riportati più sotto.
Le categorie del censimento per identità restano storiche: non certificano la
completezza di un backend o la disponibilità di un consumer. Le nuove PR sono
proposte da revisionare, nessuna viene unita da questa attività.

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

Stime residue solo per le voci in corso: #1905 Windows **2–3 notti** per contratto
del runtime risolto, lifecycle e matrice nativa; renderer #2047 Windows **2–4 notti**
dopo #1905. Sono stime, non promesse. Nessuna stima per voci chiuse o rinviate.
Persona #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072: consumer spenti e
broker non costruito. Le 15 esclusioni #475 restano definitive; #437,
project-path-rules e preferiti cloud non sono modificati.

## Stato verificato notte 15

Attività reale 10–11 dicembre 2026; [rapporto richiesto notte 15](upstream-import-2026-12-19.md), [prove/CI](upstream-import-2026-12-11-night15-evidence.json) e [ledger ereditato con digest](upstream-import-2026-12-11-night15-ledger.json). Main a7252b93a7: #554/#557/#558 unite esternamente, nessuna unione da questa chat. Replay screen #560 e sw5 app #564 (dipende da #563) restano proposte, inventario #561 e guida main #562 separati. Upstream invariato 898d119caf: 1034 commit, 119 identical/21 presente/66 pulito/828 conflitto; zero nuovi sorgenti da classificare. Conservate 355 identità, categorie storiche 186/149/5 e 15 esclusioni #475; persona congelata. Piano di chiusura cloud/host reale e limiti misurati nel rapporto.


Il filtro applica fork-scope.md della #476. Non è un nuovo audit di equivalenza del codice storico. Le proposte fuori tema sono decise: esclusioni del proprietario #475, 8/12/2026. Le 340 voci non interamente escluse sono tutte classificate; le 15 esclusioni integrali #475 rimangono nel ledger e fuori dalla coda. Cinque PR miste conservano gli scope esclusi separati.

Upstream fissato `20efc58611c5ac31827acd0c250da9e239e68332`; precedente limite `4557b66ebc9795f47041322a4cbf31c23e278185`. Il fetch della notte 6 non sposta upstream/main rispetto alla notte 5. Fra il limite precedente e quello corrente ci sono 14 commit sorgente senza merge: sono elencati sotto, non sommati di nuovo alle voci ereditate. Main iniziale `d04936f0fcecf4bfce64499a9df1bfb2549c72b7`, successivamente avanzato dal proprietario a `02e474a61dc47f7e86e2c6e8d37fd4556f31b641`.

## Conteggi per area

| Area | Importabile | Bloccata | Fuori tema proposta | Già nel fork |
|---|---:|---:|---:|---:|
| Contenitori e integrazione | 0 | 3 | 0 | 0 |
| Diagnostica e telemetria | 0 | 1 | 0 | 6 |
| File, web e artefatti | 4 | 8 | 0 | 10 |
| Fusion e worker | 1 | 15 | 0 | 23 |
| Hook e automazione progetto | 0 | 5 | 0 | 0 |
| Logbook | 0 | 8 | 0 | 0 |
| MCP, protocolli e canali | 0 | 17 | 0 | 11 |
| Memoria | 0 | 8 | 0 | 9 |
| Mentions | 0 | 5 | 0 | 0 |
| Modelli e provider | 0 | 32 | 0 | 42 |
| Runtime, TUI e CLI | 1 | 17 | 0 | 42 |
| Sicurezza e configurazione | 1 | 26 | 0 | 18 |
| Supporto, test e distribuzione | 0 | 4 | 0 | 23 |

Stima storica precedente alle esclusioni del proprietario 8/12/2026 (non aggiornata per queste decisioni): **361–554**. Il limite inferiore conta SHA pendenti mappati a voci dentro tema; il superiore aggiunge 193 candidati senza assegnazione funzionale precisa. È una stima di lavoro per commit intero, non il numero di cherry-pick automaticamente importabili, e può includere residui di port già adattati. I merge contenitore non sono feature e non si sommano ai figli.

## Tutte le voci non interamente escluse

La colonna motivo riporta il prerequisito per ogni voce bloccata. «Già nel fork» eredita il censimento storico, con lo stesso limite di evidenza. «Importabile» richiede comunque adattamenti e test per sotto-wave.

| PR upstream | Area | Categoria | Motivo / prerequisito |
|---|---|---|---|
| #1540 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1560 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1561 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1566 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1569 | MCP, protocolli e canali | Dentro tema, bloccata | #466 importa soltanto il flush delle intestazioni SSE generiche, non elicitation. Il broker MCP resta rinviato: correlazione chiamata/chat, presenter filtrati e scadenza remote/serve ancora necessari. Verificata unita dal proprietario, merge 8f7d566aca660d506dbf5b500c8f00a5f06cfc75 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1570 | Supporto, test e distribuzione | Dentro tema, bloccata | Versioni testuali bounded dell'ultima domanda W16.2 già adattate insieme a #1961; rigenerazione su branche profonde o con tool resta rinviata per lock, nascita/revisione, privacy e transazione rewind. Non è il port conversation.history W16.1 e non va contato due volte. |
| #1573 | File, web e artefatti | Dentro tema, bloccata | Monid hub resta assente: il marchio non può selezionare un'origine estranea. Manca binding all'origine ufficiale nel flusso di sign-in e protezione delle sue credenziali. |
| #1574 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1576 | Modelli e provider | Dentro tema, bloccata | Domanda fallback e persistenza consenso restano assenti. W5.3 non rende umano un bearer owner ereditato né protegge una decisione persistente dall'autorità sbagliata. |
| #1577 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1578 | Modelli e provider | Dentro tema, bloccata | OAuth sperimentale resta escluso: token/cache richiedono inventari protetti e origine operatore non delegabile, non il solo rifiuto CLI del child. |
| #1579 | Runtime, TUI e CLI | Dentro tema, bloccata | Login/logout ChatGPT dipende dalla stessa isolamento OAuth #1578/#261; nessun token/cache o refresh nuovo. |
| #1585 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1586 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1588 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1589 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1590 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1591 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1594 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1595 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1596 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1598 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1600 | Diagnostica e telemetria | Esclusa #475 | Esclusa per decisione del proprietario #475, 8/12/2026: fuori dallo scope locale file/progetti. Nessuna riapertura automatica. |
| #1602 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1604 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1606 | Modelli e provider | Dentro tema, bloccata | Rinvio di sicurezza confermato: endpoint separato assente e nessuna integrazione con provider/host/Privacy Shield. W5.3 attesta processi, non applica policy a una fetch ausiliaria. next-step-endpoint-deferred passa; riaprire solo con admission e mascheramento per ogni retry. |
| #1608 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1609 | File, web e artefatti | Dentro tema, bloccata | Proxy deve preservare IP policy ed egress per cartella per fetch/curl/browser; non basta sostituire il dispatcher globale. Manca un contratto di destinazione effettiva e redirect attraverso il proxy. |
| #1610 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1611 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1612 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork. Le variabili sandbox sono già documentate con policy del fork più stretta: consenso network per comando, seccomp Unix e refusal Windows. Il testo upstream che promette loopback sempre disponibile non va sovrapposto. |
| #1613 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1615 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1616 | Diagnostica e telemetria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1618 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1621 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1622 | Diagnostica e telemetria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Port #446 integrato da #453; A0/#454 ora unita |
| #1623 | MCP, protocolli e canali | Dentro tema, bloccata | #470: sotto-wave 1/3, solo visibilità model/app al discovery. HTML/fetch/trasporto e renderer restano rinviati alle wave 2/3 e 3/3. Verificata unita dal proprietario, merge dfc7d340e1f6f9dc1fa41965a7274ee537b3e963 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1624 | Sicurezza e configurazione | Dentro tema, bloccata | La route di regole manuali resta assente: serve provenienza persona non delegabile prima della scrittura persistente. B1 e runner W5.3 non rendono umano un bearer owner ereditato. |
| #1626 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1633 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1634 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1635 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1636 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1637 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1638 | MCP, protocolli e canali | Dentro tema, bloccata | A2A resta assente. Mancano ancora scope per metodo, visibilità condivisa task/eventi, ownership, quote e cancel del task alla disconnessione; il solo runner W5.3 non aggiunge queste garanzie. a2a-deferred passa. |
| #1639 | MCP, protocolli e canali | Dentro tema, bloccata | Bridge Hermes richiede trust della persona vincolato a path/hash e riconferma dopo modifiche; CLI-only trust e shim sostituibile non sono risolti dal runner W5.3. |
| #1640 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1642 | Memoria | Dentro tema, bloccata | Import fatti assente: prerequisito C3a non sicuro, limiti degli archivi, scope al salvataggio, memory-disabled e ownership dei job ancora da integrare. W5.3 non risolve il modello dei job. import-facts-deferred passa. |
| #1643 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1646 | MCP, protocolli e canali | Dentro tema, bloccata | ACP resta assente; mancano provenienza operatore non delegabile e correlazione approvazioni worker/chat, oltre al divieto di grant always dall'editor. |
| #1647 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1649 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1652 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1659 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1660 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork. /runmode è già nella pagina iniziale, dopo /model, con il comando che apre lo switch. Nessun secondo port del commit 8e0c95796a. |
| #1661 | Runtime, TUI e CLI | Dentro tema, bloccata | Review dei fatti dipende da C3a/C3b ancora assenti; selezione iniziale totale e Invio possono approvare righe mai mostrate. Manca review esplicita bounded della persona prima del salvataggio. |
| #1662 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1667 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1670 | Runtime, TUI e CLI | Dentro tema, bloccata | Lo schermo informativo dipende da estrazione e review fatti C3a/C3b/C3c ancora assenti; non mostrare un flusso non disponibile. |
| #1671 | Sicurezza e configurazione | Dentro tema, bloccata | CLI/API secrets restano assenti. W5.3 restringe il processo child, ma non costituisce consenso persona per read/delete/save/refresh; #260/#261 non sono riaperte. secrets-api-deferred passa. |
| #1672 | MCP, protocolli e canali | Esclusa #475 | Esclusa per decisione del proprietario #475, 8/12/2026: fuori dallo scope locale file/progetti. Nessuna riapertura automatica. |
| #1673 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1675 | File, web e artefatti | Dentro tema, bloccata | Decisione #447 già su main: backend di cattura e input Windows/Linux richiedono permessi reali e conformance per piattaforma. Non abilitare dal solo cherry-pick pulito. |
| #1678 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1680 | File, web e artefatti | Dentro tema, importabile | Importabile per sotto-wave, non come delta unico. Avviabile con #1691 nella stessa PR, rinviata per dimensione: circa 2.966 righe nei due delta iniziali, prima dei gate fix. Screen è JXA/macOS, il fork richiede backend e permessi reali per piattaforma. Incrocia screen-host, runtime filter, worker policy, approvazioni, schema/grammatica e tool-contract-conformance. Proposta: progettare sotto-wave sotto 1.500 righe che conservino conformance comune e guard per ogni replay. |
| #1681 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1685 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1686 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1687 | MCP, protocolli e canali | Dentro tema, bloccata | Account Composio e scelta default richiedono stato non leggibile/cambiabile dai child e prefisso stabile nel turno; il CLI account management resta assente. |
| #1688 | MCP, protocolli e canali | Dentro tema, bloccata | TUI account Composio dipende dal backend protetto #1687; non introdurre lo schermo in assenza del confine credenziali/prefisso. |
| #1689 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1691 | File, web e artefatti | Dentro tema, importabile | Importabile per sotto-wave, non come delta unico. Stessa PR obbligatoria di #1680; nessun port separato di tool-contract-conformance. Manca l’adattamento di consenso/B1/egress/read scope per ciascuno step replay e dello store scenario protetto. Dimensione combinata oltre 1.500 righe; nessun codice importato, proposta di sotto-wave nella riga #1680. |
| #1692 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1694 | Modelli e provider | Dentro tema, bloccata | #469: sotto-wave 1/3, solo redazione/formato bounded senza export/import. Wave 2/3 export con IO protetto e review; 3/3 import transazionale persona-only con rollback e disarmo MCP. Verificata unita dal proprietario, merge 06a25a9089caedace75daa68cd6b9070a5ba4227 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1695 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1696 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1700 | Memoria | Dentro tema, bloccata | Manca C4a sicura; loader vec nativo con percorso fidato e reranker ammesso da policy/Shield ancora da integrare. Nessuna dipendenza aggiunta. |
| #1703 | Sicurezza e configurazione | Dentro tema, bloccata | Decisione del proprietario #448 già su main: versioni supportate, canali e policy release del fork ancora da decidere; non cambiare Scoop/winget o pubblicazione. |
| #1705 | Memoria | Dentro tema, bloccata | Transport MCP HTTP assente; mancano ownership sessione/token, quote, scadenza degli stream e scope read. Il test di assenza ha un errore HTTP parser già su main, registrato separatamente. |
| #1707 | Modelli e provider | Dentro tema, bloccata | Copilot sign-in dipende dall'isolamento token OAuth #261, ancora non attivato; nessun login/refresh aggiunto. |
| #1708 | Memoria | Dentro tema, bloccata | Resta assente il restore esteso: scope e metadata dei merge, memory-disabled e consenso non delegabile non sono aggiunti dal runner W5.3. |
| #1709 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1710 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1711 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1712 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1713 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1714 | Supporto, test e distribuzione | Dentro tema, bloccata | Gzip e redirect sono già adattati; il residuo crawl JavaScript richiede policy per tutte le subrequest e limite memoria del browser. |
| #1715 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1716 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1720 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1722 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1723 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1724 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1725 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1726 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1727 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1728 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1729 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1730 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1732 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1737 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1740 | Contenitori e integrazione | Dentro tema, bloccata | Contenitore w6 di 113 PR: non è un feature port indipendente. Si importano le sottoserie, evitando reintroduzione dei rinvii e sostituzione del fork. |
| #1742 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1743 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1744 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1745 | Modelli e provider | Dentro tema, bloccata | Le parti di routing pin del fork non autorizzano il probe/label esterno; manca B7b3 con endpoint effettivo, autenticazione, policy e attribuzione della richiesta. |
| #1746 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork. Due trailer #222 e equivalenza degli adattamenti: storedProviderFileEntry non risolve chiavi ambientali, storedEntryAtBaseUrl rivaluta l'origine; #241 estende il vincolo alle chiavi native. |
| #1748 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1750 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1756 | Fusion e worker | Dentro tema, importabile | Importabile per sotto-wave, non come delta unico. C1a-d sono su main: avviabile per audit, rinviata oltre cinque file specifici fra fanout-scope, approval-gate, worker-tool-policy, worker-runner, fusion-delegate e cleanup runtime. grantForTurn/clearTurnGrant esistono, ma non attestano quiet fan-out né la nota di comando rifiutato. Prima matrice B1 livelli 1-5, taint, revoca e nessun comando implicito; poi #1867. |
| #1757 | Fusion e worker | Dentro tema, bloccata | Brief/modello negli eventi worker richiedono proiezione bounded e mascherata prima di SSE/AG-UI/TUI con provenienza sessione; la superficie di pubblicazione non è equivalente al solo callback C1. Nessun campo grezzo importato. |
| #1759 | Fusion e worker | Dentro tema, bloccata | W34.1 locale già presente per tentativi/split/fallimenti; il residuo dei percorsi SSE richiede ricevuta Fusion legata alla chiamata e proiezione autorizzata. |
| #1761 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1766 | Fusion e worker | Dentro tema, bloccata | #471: solo nota bundle corretta per Fusion già presente, con fail-before. Testi e supporto subagent.run restano rinviati con C1e. Verificata unita dal proprietario, merge 811dfff0009881c8987cb3d32a184e79a76903d4 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1769 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork. #456 già unita: grammatica per i job esistenti senza cmd; sblocca il port until #467 proposto in questa tornata. |
| #1771 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1772 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1773 | Fusion e worker | Dentro tema, bloccata | L'etichetta del modello servito su daemon/llama esterno dipende da B7b3 e #1745; non basta il modello configurato per attestare i pesi realmente serviti. |
| #1774 | Fusion e worker | Dentro tema, bloccata | I profili nelle impostazioni sono già usati da Fusion, ma la parte nuova è subagent.run, ancora assente per C1e. Non attivarlo per questa correzione. |
| #1775 | Diagnostica e telemetria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1776 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1777 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1778 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1779 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1780 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1781 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1784 | Memoria | Dentro tema, bloccata | Resync vec0 dipende da C4a/C4b sicure e loader nativo fidato; migliorare costo scansione non risolve ownership/read scope/segreti. |
| #1785 | Supporto, test e distribuzione | Dentro tema, bloccata | Indice cartella vuota/file cap dipende da C4a: root sostituibili, input/stato protetti, scope e budget globali restano da integrare prima di uno scan nuovo. |
| #1787 | Memoria | Dentro tema, bloccata | Pin sqlite-vec solo CI non rende fidato il path runtime; resta bloccato da loader C4b e matrice artefatti nativi. Nessuna dipendenza aggiunta. |
| #1788 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1792 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork su main. #467: until bounded, approvazione comando, ownership, output/regex limitati, kill albero e nessun TTY; #456 è già su main. Verificata unita dal proprietario, merge ed307327bb26f35cf63677e846a90b7e46106f58 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1793 | Modelli e provider | Dentro tema, bloccata | Local-first automatico richiede consenso B7a4 e policy/prezzo/budget per ogni salto; il fallback manuale del fork non concede questa nuova escalation. |
| #1794 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork su main. Già su main: #307/#320 e shell-command-guard applicano one-shot credenziali e precedenza B1; W5.3 aggiunge il confine runtime, senza riaprire #260/#261. Restano i limiti #266. |
| #1796 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1798 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1799 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1800 | Diagnostica e telemetria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1804 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1805 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1806 | Diagnostica e telemetria | Dentro tema, bloccata | Il port W31 con origine chiusa è già presente. Il residuo di inferenza origine MCP dal testo resta escluso: serve provenienza strutturata affidabile, non euristica sul nome. |
| #1807 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1810 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1814 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1816 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1817 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1819 | Fusion e worker | Dentro tema, bloccata | #465 unita porta il rifiuto Fusion da identità/depth fidata; preferred worker non è identità. Il residuo subagent.run resta bloccato da C1e. |
| #1820 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1821 | File, web e artefatti | Dentro tema, bloccata | Il bridge host per widget live resta assente. #2081 ha portato solo diagnostica compile-only; testo descrittivo non autorizza un renderer o fetch. |
| #1824 | Fusion e worker | Dentro tema, bloccata | Il fork applica già profili e allowlist Fusion con loader C1d. La refactor comune introduce fallback ai built-in e una seconda API assente; prima conservare reservation/diagnostica e C1e, senza nuovo subagent.run. |
| #1825 | Runtime, TUI e CLI | Dentro tema, bloccata | Proposta esistente nella PR fork #437, ancora aperta: source 78e4421a / commit fork 6bb09f7b4. Su main mancano project-path-rules e path-rule-sections. Non duplicata e non dichiarata importata; revisionare il contratto TUI per singolo turno già proposto. |
| #1826 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1827 | Sicurezza e configurazione | Dentro tema, importabile | Importabile per sotto-wave, non come delta unico. Prerequisito #1817 su main, avviabile senza il pezzo MCP. Rinviata per adattamento di os-sandbox, ambiente cache, shell, runner attestato, verify e policy mount: il fork non rende già scrivibili le cache condivise, ma permette ancora home fra le workspaceRoots e reindirizza solo parte delle cache. Servono root/antenati non sostituibili, parità sandbox off e prove native macOS/Linux oltre a refusal Windows. MCP resta bloccato da B6b/#1630; non importarlo per dipendenza. |
| #1828 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1829 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1830 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1831 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1832 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork. README contiene già la sezione Shared runner core and Fusion add-ons e descrive i contratti effettivi del fork. Non aggiungere la falsa promessa del secondo tool assente. |
| #1833 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1837 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1839 | Diagnostica e telemetria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1840 | MCP, protocolli e canali | Dentro tema, bloccata | Ammissione pura W22.1 già presente; canale attivo, credenziali, turni e pubblicazione restano disabilitati. Mancano attivazione persona e consenso alla pubblicazione, non firma/dedup già portati. |
| #1841 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1843 | MCP, protocolli e canali | Dentro tema, bloccata | Replay Discord nei soli DM verificati già adattato W21.2; gruppi, comandi e allegati richiedono nuova identità/binding e non sono abilitati da questo residuo. |
| #1847 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1848 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1849 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1854 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1855 | Hook e automazione progetto | Dentro tema, bloccata | Solo progetto in session-hooks.md: trust per contenuto e consumer persona precedono gli hook. Consenso persona congelato per decisione del proprietario 8/12/2026; nessun codice autorizzato. |
| #1856 | Sicurezza e configurazione | Dentro tema, bloccata | Model-share manca di decisione operatore non falsificabile, token dedicato minimo, quote/revoca e policy su bind/media; il token launch del fork non concede questa autorità. |
| #1857 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1858 | Modelli e provider | Dentro tema, bloccata | W28.3 legge già header sampling bounded del GGUF di catalogo attestato. Sibling, file esterni e ramo legacy non hanno la stessa provenienza e restano fuori; non ripetere il port parziale. |
| #1859 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1860 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1861 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata da #1792/until e completamento W6/W7. Mancano input TTY rivalutati a ogni write/eof, ownership/output/cancel e refusal Safe Mode. Nessuna session grant può autorizzare programmi futuri invisibili. |
| #1862 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1864 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1866 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1867 | Fusion e worker | Dentro tema, bloccata | Bloccata dalla sotto-wave #1756 e dal contratto turn-bound condiviso. FanoutScopeRegistry del fork ha grant/clear di turno ma non enterTurn/commandsRefusedInTurn; subagent.run assente. Non introdurre il secondo tool per risolvere un reset fra tool non entrambi presenti. |
| #1868 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1869 | Modelli e provider | Dentro tema, bloccata | Nuova riga hardware attraversa 13 file e replay/prefisso: prima prova che l'endpoint effettivo del trasporto, anche dopo switch/fallback, sia loopback e che nessun dato macchina raggiunga cloud/LAN. Il comportamento local del provider non lo attesta. |
| #1870 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1872 | Modelli e provider | Dentro tema, bloccata | Detector loopback esplicito W28.1 già presente; onboarding/salvataggio richiedono B7b3 perché la registrazione abilita inferenze ordinarie. Nessun probe /props aggiunto. |
| #1873 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1875 | MCP, protocolli e canali | Dentro tema, bloccata | Pairing telefono richiede prova persona indipendente da owner/tunnel, binding device/token, scope, quote e revoca; W13.1 model-share è ancora assente. |
| #1876 | Modelli e provider | Dentro tema, bloccata | La parte preferiti cloud/lista comune è già nella #437 aperta e non va duplicata. Coordinare la lista bounded/protetta e la selezione turno prima del residuo locale. |
| #1877 | Sicurezza e configurazione | Dentro tema, bloccata | Secret references/helper richiedono il confine persona per read/save/refresh e inventari condivisi; ATOMIC_AGENT_SECRET_KEY da sola non abilita la fonte. Nessuna API secrets. |
| #1879 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1882 | Modelli e provider | Dentro tema, bloccata | Il fork resta su Core 0.18.6. Il salto 0.24.10 richiede artefatti/hash, matrice piattaforme e compatibilità sessioni/rollback; nessun binario o pin aggiornato come scorciatoia. |
| #1883 | File, web e artefatti | Dentro tema, bloccata | OCR PDF non collegato: servono limiti prima di decode/render, modello locale ammesso, cancel e scope/citazioni dell'indice C4a; #326 non concede invio di pixel. |
| #1884 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1886 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork. Port W7.2a già unito nella #409 (f34271a17): credenziali/encoded chiedono anche ai livelli alti e in verify. I limiti testuali #266 restano documentati; non ripetere il port. |
| #1887 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata da W7.2a/#1886 e audit B7b residuo. Egress-hold assente; merge B1 e runner non rendono completa una scansione di URL/script/redirect. Prima corpus argv/verify e intersezione projects.constraints; GET con dati rimane egress. |
| #1889 | Modelli e provider | Dentro tema, bloccata | Mancano move modelli e transazione canonica con rollback, stop dei soli processi attestati e confine operatore; i campi config da soli non creano un move sicuro. |
| #1892 | Fusion e worker | Dentro tema, bloccata | Il rinnovo locale dopo subagente richiede C1e, tuttora assente; retry/cancel non deve espandere budget/profondità né riavviare un server esterno. |
| #1895 | Runtime, TUI e CLI | Dentro tema, bloccata | W29.2 con URL statici espliciti già presente. Pianificazione/ricerca automatica, documenti e frame richiedono ammissione separata e C4a/C4b per indice/scope/taint; non attivarli col report writer. |
| #1896 | Modelli e provider | Dentro tema, bloccata | Detector nomi locale/cache richiede endpoint effettivo loopback senza fallback cloud, consenso/budget e vault per chiamata; il fork conserva #245/#250/#257/#259 e non adotta la vault globale upstream. |
| #1901 | Hook e automazione progetto | Dentro tema, bloccata | Bloccata dagli hook sicuri #1855. pr-autofix-tool/store assenti. Prima consenso persona per repo/branch/push esatti e a ogni tentativo, stato protetto dal child e log non fidati; nessun push o merge da commenti. |
| #1903 | Diagnostica e telemetria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1904 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1905 | File, web e artefatti | Dentro tema, importabile | Importabile per sotto-wave, non come delta unico. #334 è già su main, nessun perimetro vietato. Avviabile, rinviata oltre cinque file specifici tra registry OS, server pool/client/diagnostics, read-scope-targets, filter-disabled-tools, worker policy e grammars/schema. os.code.lsp assente. Separare lifecycle server con consenso/env/B1/egress, poi operazioni con scope/URI/output/input protection bounded e cancel. |
| #1906 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1907 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork su main. Già su main: fork #326 unita, modello vision del turno e admission prima dei byte in runtime/vision-request e vision-text-main-parity; non equivale al consenso fallback locale B7a4. |
| #1908 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1909 | Logbook | Dentro tema, bloccata | Notte 5: impostazioni/preferenze pure e limiti 50 app/200 unità UTF-16; nessuna cattura, stato, lettura memoria, rete, route, CLI o scheduler. #1909/#2098 restano parziali; #2143 applicata al parser privo di consumer. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. Notte 6, #487 proposta: reader canonico owner-only, limitato, memory-disabled/read scope, masking e frame non fidato; inventario state-dir protetto. Nessuna cattura, writer, query cloud o CLI. Restano consenso persona, capability privata di read scope per frontend e query sotto egress. |
| #1910 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata da #1887. guard-rules/review assenti: reviewer deve restare sotto B1 deterministica, provider/egress/offline/Shield, con regole fidate e child protection. Richiesti deny/allow/timeout su GET/trusted shell/worker senza persona. |
| #1911 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1913 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1914 | Contenitori e integrazione | Dentro tema, bloccata | Contenitore w10 (95 PR, 374 commit) non importabile come scorciatoia: include superfici rinviate e adattamenti del fork da conservare. Continuare per sottoserie. |
| #1916 | Memoria | Dentro tema, bloccata | Esclusione memoria owner per ospiti dipende da identità/sessione guest #1863; il canale guest completo non è attivo. Non introdurlo come dipendenza di un filtro. |
| #1917 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1918 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1919 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1920 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1921 | Runtime, TUI e CLI | Dentro tema, bloccata | Avanzamento JSON del login richiede OAuth #261 sicura; formato output non rende umano il caller e non protegge token/cache o refresh. |
| #1922 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork. W20.1 ha etichette Telegram abbreviate al centro, scope visibile e binding owner. Il fork resta nel DM owner; il suggerimento forum/topic non è applicabile e non va importato. |
| #1923 | Sicurezza e configurazione | Dentro tema, bloccata | W5.3 è su main, ma config-secrets-command/secret-ref-resolver del fork non esistono. Input nascosto e lista refs non risolvono il confine persona #260/#261; bloccata dalla base secrets sicura, non dal merge #351. Non aggiungere un comando segreti inattivo. |
| #1925 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1926 | Supporto, test e distribuzione | Esclusa #475 | Esclusa per decisione del proprietario #475, 8/12/2026: fuori dallo scope locale file/progetti. Nessuna riapertura automatica. I moduli GitHub già importati restano storici; è esclusa la politica di rilascio upstream. |
| #1927 | Sicurezza e configurazione | Dentro tema, bloccata | Git guest dipende dall'identità/scoping #1863/#1916 e da protezione rev:path/pathspec/alias; il solo filtro di stringhe non abilita lettori guest sicuri. |
| #1928 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1930 | Modelli e provider | Dentro tema, bloccata | #465 unita porta solo launch --print-env POSIX/PowerShell e masking. Share/pair e CMD restano fuori; #458 è poi integrata da #468 per il picker launch, senza abilitare questi residui. |
| #1931 | Sicurezza e configurazione | Dentro tema, bloccata | Doppio ctrl+n always-allow dipende da W7.3/#1887; il testo README deve seguire un gesto effettivamente correlato e non persistibile per credenziali/import/launch. |
| #1933 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork su main. Già adattata nel fork: sandbox/seccomp-unix-block, os-sandbox-seccomp, seccomp-unix-block e os-sandbox-sockets tests; fd3 al runner/Git/verify, PID namespace conservato, CI bwrap x64/arm64. Non dichiara test nativi Linux rieseguiti su questo host Windows, né abilita MCP. |
| #1934 | Memoria | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1935 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1936 | Logbook | Dentro tema, bloccata | Logbook escluso dal proprietario; la PR mista non autorizza cancellazione globale o aiuti CLI per funzioni assenti. |
| #1938 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1939 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork. #460/#464 già unite: tutti i trasporti MCP importati restano disabilitati e senza trust/approval/localOnlyEgress ereditati. |
| #1940 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1942 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork su main. Già su main: tre sorgenti e split test INT nel port socket-error; soppressione del solo reset atteso con errori reali, proxy/egress e tassonomia del fork preservati. #316/#323 non richiedono un altro trasporto. |
| #1944 | Sicurezza e configurazione | Dentro tema, bloccata | CORS esatto /mcp dipende dal trasporto #1705 ancora assente; non risolve binding token/sessione, scope/quote o scadenza stream e non giustifica esporre la rotta. |
| #1945 | Sicurezza e configurazione | Dentro tema, bloccata | #307/#320 presenti; manca il port/adattamento verificato W7.2a/#1886. Conservare normalizzatore e matrice personale B1; prima differenziale PowerShell/UNC/Join-Path/argv/verify, non una sostituzione del parser. |
| #1947 | Runtime, TUI e CLI | Dentro tema, bloccata | Repair già su main. Residuo proposto in #472: soppressione runtime dei soli due native-tools initial vuoti, prima causa LLM pertinente, trace/eventi invariati; nessun nuovo tag o fingerprint. Verificata unita dal proprietario, merge 7172e2cf47a22f392fd7884d0d23ee24a3dcb1b6 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1948 | Modelli e provider | Dentro tema, bloccata | La hotkey della domanda fallback dipende dal consenso B7a4 ancora assente; una scorciatoia non prova la persona e non autorizza persistenza. |
| #1949 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1950 | Fusion e worker | Dentro tema, bloccata | Fan-out condiviso dipende da #1756/#1867 e C1e; il grant turn-bound non autorizza implicitamente il secondo tool o nuovi comandi. |
| #1951 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1953 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork su main. Già su main: registered PID/start/executable, core-process-identity e port-reclaim tests. #337 è unita; identità ignota o riusata non autorizza kill. |
| #1954 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1955 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1961 | Runtime, TUI e CLI | Dentro tema, bloccata | Versioni testuali bounded dell'ultima domanda W16.2 già presenti; branche profonde o con tool richiedono transazione rewind e protezione degli input, non un port della history upstream completa. |
| #1962 | Runtime, TUI e CLI | Dentro tema, bloccata | Port parziale già nel fork: #458 integrata da #468 porta picker launch, risoluzione e rifiuto dei binari non affidabili. Share/pair resta assente e richiede origine persona, consenso e configurazione protetta; nessun nuovo port launch in questa attività. |
| #1963 | Sicurezza e configurazione | Dentro tema, bloccata | Letture guest dipendono da #1863/#1916/#1927; radici reali, conteggi prima del filtro e protezione archivi richiedono anche #2130. Nessun file index introdotto. |
| #1965 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork su main. Già su main: cli-install-hint/cli-launcher-failures e cli-child-env, con finite filter del fork e nessun login/update automatico. I merge #320/#323 non richiedono un secondo port. |
| #1966 | Modelli e provider | Dentro tema, bloccata | #326 presente, ma manca W12.2/#1793 e consenso locale non delegabile B7a4. fallback-local-question-deferred e no-silent-local-fallback restano verdi: nessun cloud implicito per local-only, niente aggiramento prezzo/budget/pin. |
| #1969 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork su main. Già su main secondo il port db18a448c e riconciliazione w143a-trash-followup; lookup/cache/picker/export/handoff conservano tombstone/birth/incognito e restore sotto lock. #341 unita: nessun nuovo blocco di perimetro. |
| #1970 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1972 | Fusion e worker | Già nel fork | Stato ereditato: Già nel fork. #461/#464 già unite: liste GitHub framed/tainted e followTaint live del fork conservato. |
| #1973 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork su main. Già su main: core-record-read, llama-own-engine-state e foreign-401 tests, verifica prima del bearer e refresh sotto lock. #323/#337 unite, limiti del turno e errori chiusi preservati. |
| #1975 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata da W7.2b/#1945, a sua volta dopo #1886. Conservare provenienza stdin/marcatore e B1 del fork; test nested shell/eval/archive reali prima del codice. |
| #1976 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1977 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork su main. Già su main: runtime/health snapshot sotto lock e vocabolario chiuso; health pubblico senza attività/percorsi. Non usare liveness HTTP come identità del listener. |
| #1981 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1982 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1983 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1984 | Runtime, TUI e CLI | Dentro tema, bloccata | Comando local-servers W28.1a già presente. Stato caricato, suggerimenti, attivazione e attribuzione inferenza restano bloccati da B7b3, non dalla sola scoperta dei nomi. |
| #1985 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1986 | Modelli e provider | Dentro tema, bloccata | Dipende da detector nomi #1896 e consenso fallback W12.2; manca il contratto locale effettivo e vault per chiamata, senza riuso globale né output vecchio dopo timeout. |
| #1987 | MCP, protocolli e canali | Dentro tema, bloccata | Reset guest nel gruppo richiede prima la catena guest #1863/#1963 e revoca dei turni/monitor; non trasferire autorità owner a sessioni ospite. |
| #1988 | Modelli e provider | Dentro tema, bloccata | Warning comandi W9.1a già presenti. Parsing provider/model o provider:model richiede verifica della selezione reale/policy/pin del fork e coordinamento con l'UI esistente; non confonderlo con i warning già portati. |
| #1989 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1991 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata dalla sotto-wave cache/root W6.2/#1827. Il fork ha già maschere Git e fd3 propri; prima root reali, hooksPath e parità sandbox off con prove OS native. Non sostituire i mount del fork con quelli upstream. |
| #1992 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1993 | Modelli e provider | Dentro tema, bloccata | Il fix junk file richiede models-dir-move #1889/#2036 assente; ignorare file di sistema senza una transazione copia/rollback non serve al fork. Nessun file Desktop portato. |
| #1994 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1995 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #1999 | Modelli e provider | Dentro tema, bloccata | Dipende da preferiti/lista comune #1876 e #437 aperta; non duplicare parti cloud o mutare un modello di turno già avviato. |
| #2001 | Runtime, TUI e CLI | Dentro tema, importabile | Importabile per sotto-wave, non come delta unico. #1816/#307/#320/#323 presenti: avviabile per suddivisione, rinviata oltre cinque file specifici e 30 file sorgenti. Batch-scheduler, CLI run/ephemeral/schema/stdin, runtime, registry e Fusion condividono il contratto: isolare allowlist solo restrittiva, poi schema risposta e accounting; niente C1e implicito. |
| #2002 | Modelli e provider | Dentro tema, bloccata | Mancano model-share #1856 e decisione persona prima del bind; body raw 32 MiB richiede quote byte/tempo/concorrenza e nessun bearer owner al client. |
| #2003 | Modelli e provider | Dentro tema, bloccata | Cooldown local-first dipende da W12.2a/#1793 e consenso B7a4; nessun retry può scegliere nuova policy/prezzo o sfuggire al budget del turno. |
| #2005 | Fusion e worker | Dentro tema, bloccata | RPC executable discovery dipende da #1834 e B7b3; servono binario pinnato/fidato, consenso peer, egress e isolamento rete prima dello spawn. |
| #2007 | Supporto, test e distribuzione | Dentro tema, bloccata | Bloccata da W19.2/#1861. Rotte shell-job assenti: ownership chat/job e scope anche contro launch token, revisione a ogni input e output masked/bounded prima di esporle. |
| #2013 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2016 | Modelli e provider | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2022 | Sicurezza e configurazione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2023 | MCP, protocolli e canali | Dentro tema, bloccata | Fork numerato Telegram DM e parsing menzioni già adattati W21.1a. Creazione thread Discord e fork/switch Slack attendono provenienza/birth persistenti e identità del destinatario; non ripetere la parte owner DM. |
| #2024 | Hook e automazione progetto | Dentro tema, bloccata | #307/#320/#323 presenti, ma manca la base hook #1855. Nessun hook può approvare per la persona o riaprire il turno dopo Stop; FileChanged e nuovi eventi attendono trust/env/timeout/cancel della base. |
| #2026 | Modelli e provider | Dentro tema, bloccata | Bloccata da W13.1a/raw-model sicuro. Sei rotte launch attuali rimangono il limite; nessun endpoint aggiunto dal nuovo picker e nessun owner inviato a porta non verificata. |
| #2030 | Sicurezza e configurazione | Dentro tema, bloccata | node-pty/ConPTY dipende da TTY #1861 e W6/W7. Il port until non abilita input TTY né auditoria dei binari/hook nativi. |
| #2031 | Mentions | Dentro tema, bloccata | Notte 5: solo parser puro mention-kinds e test da 75b8d4c4; nessuna espansione/route/read o rete. Restano i seguiti #2078/#2127/#2129/#2187 (contenitore #2290) e la composizione con scope, inventari, taint e frame. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. Notte 6, #488 proposta: file/range/cartelle sotto scope e inventari dinamici, limiti, masking prima dei tagli, nonce e taint. Restano @problems/LSP e rotte HTTP di espansione separate; non è il port integrale upstream. |
| #2035 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2036 | Modelli e provider | Dentro tema, bloccata | #323 presente; manca #1889/W28.2 (scelta canonica operatore e transazione copia/rollback). Nessun move modelli nel daemon senza identità disco, input/state protection, cancel e prova di non uccidere Core estraneo. |
| #2037 | MCP, protocolli e canali | Dentro tema, bloccata | Health ridotto già presente da da22aeffd/W2.4; pairing e sessioni device richiedono #1875/#1856, binding e revoca con scope minimo. Nessuna API device aggiunta. |
| #2040 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata da W19.3/#2007. Nessun wake watcher persistente per guest/incognito; prima ownership, lock W2.1, output esterno bounded/framed, masker prima del taglio e revoca al reset. |
| #2041 | Sicurezza e configurazione | Dentro tema, bloccata | W9.1b path/hash e preview TUI individuale già presenti. Fiducia CLI/HTTP in blocco rimane esclusa: manca conferma del messaggio completo dalla persona. |
| #2044 | Logbook | Dentro tema, bloccata | Logbook escluso dal proprietario; indicatore visibile non è consenso, e TTL/incognito/retention devono precedere la cattura. |
| #2045 | File, web e artefatti | Dentro tema, bloccata | #326 presente; mancano C4a sicura/#1697 e base OCR #1883. Non inviare/persistire pixel o testo prima di scope/mask/budget; LAN resta remota. |
| #2047 | File, web e artefatti | Dentro tema, importabile | Importabile per sotto-wave, non come delta unico. #320/#323 presenti: avviabile per progettazione, rinviata oltre cinque file specifici e 32 file sorgenti. Registry/class/resource, prompt/grammar, runtime, tool-search, Fusion e nuovo store app richiedono sottoserie bounded. Non fidarsi di HTML/JS del modello né alzare auto-threshold per il catalogo. |
| #2048 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2049 | Hook e automazione progetto | Dentro tema, bloccata | Autofix review/watch dipende da hook sicuri #1855 e base #1901; consenso repo/branch/push per tentativo, revoca watcher e contenuti esterni non fidati non derivano da #1972. |
| #2051 | Runtime, TUI e CLI | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2052 | Fusion e worker | Dentro tema, bloccata | Council ranking/chairman/Self-MoA/forecast e CLI già adattati W29.1a; API/TUI richiedono ammissione persona e proiezioni autorizzate separate. Nessuna palette introdotta per importare test. |
| #2054 | Modelli e provider | Dentro tema, bloccata | Port parziale già proposto nella PR #437, commit fork 6e5f2384f. Non è su main e non va duplicato. Il resto richiede #1825/W9.1b sicura e regole per patch/modelli locali senza allentare B1 o modificare il prefisso stabile. |
| #2055 | Runtime, TUI e CLI | Dentro tema, bloccata | Config launch durevole resta distinta dal token effimero: mancano consenso persona per file/byte esatti, backup/helper protetti e revoca senza leak. #458/#468 abilita il picker, non la scrittura persistente. |
| #2061 | Runtime, TUI e CLI | Dentro tema, bloccata | /ps e /stop dipendono dai monitor W19.4/#2040 e prima dal TTY #1861. Until qui proposto non crea watcher persistenti o nuove autorità di stop. |
| #2062 | Memoria | Dentro tema, bloccata | Draft model speculative dipende da W26.1a e sampling completo W28.3; richiede compatibilità Core/modelli e consenso download, non un pin binario automatico. |
| #2063 | Fusion e worker | Dentro tema, bloccata | Review/blocco/commento sulla card attestata e hold/fuse già adattati W27.2a. L'esecuzione come assignee resta distinta dai vincoli del task/turno, ancora da autorizzare; C1e assente. |
| #2065 | Runtime, TUI e CLI | Dentro tema, bloccata | Slot shell e nuove root comandi richiedono W9.1b completa: fiducia bytes, argomenti separati ed ogni esecuzione sotto B1/egress. Il listing non deve eseguire script. |
| #2066 | Modelli e provider | Dentro tema, bloccata | Gestione/adozione server locali dipende da B7b3 oltre al detector già presente: identità binario/listener, consenso, ambiente filtrato e policy prima di probe/download. |
| #2067 | Modelli e provider | Dentro tema, bloccata | Solo fixture callback e riduzione debito da #440 già presenti. La UI cascade dipende dall'intera W12.2c e dal consenso fallback B7a4 ancora assente. |
| #2068 | Runtime, TUI e CLI | Dentro tema, bloccata | Nuovi client launch richiedono W15.5a/b sicure, raw-model e configurazione durevole ancora assenti; #458/#468 porta il picker esistente, non questa autorità. Audit argv/env per CLI e piattaforma, nessun login o config implicita. |
| #2069 | Sicurezza e configurazione | Dentro tema, bloccata | Soglia guard/body-secret dipende da W7.2c/#1975; import-check e fixture non vanno portati senza i gate su verify/body/stream e B1 superiore. |
| #2070 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2071 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2072 | Sicurezza e configurazione | Dentro tema, bloccata | Own-server secret wiring dipende da W5.4b/#2102 e dal confine persona #260/#261; il test catalog non può attivare helper o risoluzione segreti assenti. |
| #2076 | MCP, protocolli e canali | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2077 | Runtime, TUI e CLI | Dentro tema, bloccata | Installazione CLI dipende da #2068 ancora assente e dal consenso sul comando esatto con audit origine/pin/hook/ambiente. Il merge #468 non autorizza installazione automatica. |
| #2078 | Mentions | Dentro tema, bloccata | Esclusione revocata il 7 dicembre 2026; import autorizzato per sotto-wave con test dei vincoli. fix redirect @URL ha senso solo con W37.1 sicura e policy DNS/IP/egress per hop. Il crawl del fork conserva già i propri gate. Notte 6, #488 proposta: URL attraverso os.web.fetch decorato, guard DNS/IP/egress per hop, offline e rifiuto user-info; fixture di redirect pubblico verso privato senza rete reale. Attende revisione del port adattato. |
| #2080 | File, web e artefatti | Dentro tema, bloccata | Giudice contraddizioni e limite più stretto su URL statici già presenti W29.2a; documenti/indice e test del gate combinato attendono C4a/C4b e proiezioni autorizzate. |
| #2081 | Fusion e worker | Dentro tema, bloccata | Diagnostica canvas bounded compile-only già adattata W18.2a A. UI/cards/form, renderer e frame sono residui non autorizzati dal solo check sintattico; manca bridge host isolato. |
| #2082 | Modelli e provider | Dentro tema, bloccata | UI cartella modelli dipende da move canonico #1889/#2036 e lock/rollback per il daemon effettivo. Non importare lo schermo con backend assente. |
| #2083 | MCP, protocolli e canali | Dentro tema, bloccata | Comandi/coda/allegati Linear richiedono canale #1840 attivo sicuro, identità verificata e consenso pubblicazione; sola ammissione pura non basta. |
| #2087 | Sicurezza e configurazione | Dentro tema, bloccata | Polling Linear dipende da #2083 e canale attivo; mancano cursore/claim durevole, quote/backoff/revoca e binding approvazioni autenticato. |
| #2089 | Sicurezza e configurazione | Dentro tema, bloccata | Agents API Linear dipende da #2087; session/task/token e cancellazione non possono essere inferiti dai commenti o da un bearer owner ereditato. |
| #2090 | MCP, protocolli e canali | Dentro tema, bloccata | #316/#320 presenti; manca W22.1c e la catena Linear attiva sicura. linear-activation-held passa: nessun listener/dispatcher abilitato. Credenziali e attivazione restano solo persona con rollback e endpoint verificato. |
| #2097 | Modelli e provider | Dentro tema, bloccata | Catalogo statico W28.3a già nel fork tramite #450, commit d0b57fc70, seguito corretto #454. Restano config per modello, metadata HF remoti e applicazione con precedenze/pin/policy. #449 è invece riconciliazione Telegram, non catalogo. |
| #2098 | Logbook | Dentro tema, bloccata | Notte 5: impostazioni/preferenze pure e limiti 50 app/200 unità UTF-16; nessuna cattura, stato, lettura memoria, rete, route, CLI o scheduler. #1909/#2098 restano parziali; #2143 applicata al parser privo di consumer. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. |
| #2099 | Modelli e provider | Dentro tema, bloccata | Bloccata da W12.2b/#2003 e prima da #1793/B7a4. #326 non abilita escalation cloud da testo esterno; prezzo noto, budget totale, pin, policy e Shield su ogni salto. |
| #2102 | Fusion e worker | Dentro tema, bloccata | Bloccata da W5.4a/#1923 e confine persona #260/#261. Nessuna route-secrets nel fork: Vault/helper richiedono consenso prima di read/save/refresh, inventario masker e limiti byte/tempo/egress/offline. |
| #2104 | File, web e artefatti | Dentro tema, bloccata | Tesseract dipende da OCR #1883/#2045 e C4a; servono decoder/pixel/pagine/bytes/cancel, consenso download e artefatti/lingue con hash. Nessuna dipendenza nuova. |
| #2105 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata da #1887 e W7.2d/#2069. Host store deve essere protetto dal child; consenso host non amplia B1/projects.constraints. Riesaminare config Git effettiva, pushURL/submodule/redirect e non riportare URL segrete. |
| #2106 | Runtime, TUI e CLI | Dentro tema, bloccata | Capability launch effimera già più stretta nelle #321/#327; member token e lastingToken upstream allargherebbero rotte/lifetime. Nuova config e token durevoli restano rinviati anche dopo #458/#468. |
| #2107 | Sicurezza e configurazione | Dentro tema, bloccata | Bloccata da W19.5/#2061 e dall’intera catena TTY. Origine umana indipendente dal bearer, job/chat/categoria vincolati e valore fuori da history/trace/SSE; nessuna API password dal solo merge W5.3. |
| #2109 | Runtime, TUI e CLI | Dentro tema, bloccata | Dipendenze task e barriera v6/claim/FIFO già adattate W27.2b; l'esecuzione come assignee resta rinviata e non può sostituire i vincoli effettivi del task. |
| #2113 | Hook e automazione progetto | Dentro tema, bloccata | Monitor plugin dipende da W19.6/#2107 e hook #1855/#2024. Spawn/wake richiedono trust hash/comando, quote, revoca e no guest; non importare la sola fixture monitors. |
| #2114 | File, web e artefatti | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2121 | Modelli e provider | Dentro tema, bloccata | Sampling default/migrazione 79→80 dipende dai residui #2097. Il fork ha schema e precedenze propri: occorrono prove upgrade/downgrade senza sostituire versioni o scelte della persona. |
| #2123 | Sicurezza e configurazione | Dentro tema, bloccata | Guard reviewer dipende da #1910/#1887; deve restare sotto B1 deterministica, policy/offline/Shield, senza allow su errore e con ledger bounded. I limiti #266 non sono risolti dal reviewer. |
| #2124 | Logbook | Dentro tema, bloccata | Richiamo Desktop Logbook, non un feature port core. Area esclusa; nessuna UI o consenso implicito derivato dalla review del cap 50 app. |
| #2125 | MCP, protocolli e canali | Dentro tema, bloccata | Riga Linear TUI dipende da canale #2090 effettivamente attivo; al momento l'activation-held resta in vigore, non mostrare un servizio inesistente. |
| #2127 | Mentions | Dentro tema, bloccata | Esclusione revocata il 7 dicembre 2026; import autorizzato per sotto-wave con test dei vincoli. fallback TUI deve usare gli stessi inventari e read scope del runtime, non aggirare un'espansione rifiutata. Notte 6, #488 proposta: TUI invia il testo digitato; espansione nel turno runtime, nessun fallback di lettura raw. Palette usa la capability privata e gli stessi inventari dinamici. Attende revisione. |
| #2129 | Mentions | Dentro tema, bloccata | Esclusione revocata il 7 dicembre 2026; import autorizzato per sotto-wave con test dei vincoli. radici dinamiche, alias/junction e directory sign-in richiedono inventari real-time del fork prima di W37.1. Notte 6, #488 proposta: radici e inventari letti al momento, alias canonici e junction, protezione anche delle directory di stato e dopo startup. Attende revisione. |
| #2130 | MCP, protocolli e canali | Dentro tema, bloccata | Guest archives dipendono da identità guest e W33.4: formati da magic, root reali, entry/depth/bytes/cancel e protezione prima dei reader. Non introdurre guest/file index come dipendenza. |
| #2131 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2132 | Contenitori e integrazione | Dentro tema, bloccata | Contenitore w11 da 527 commit/1.492 file: vietato importarlo in blocco. Le sottoserie già adattate e i residui si classificano per PR, non tramite merge generale. |
| #2139 | Logbook | Dentro tema, bloccata | Logbook escluso; cap 51a app e nomi oltre 200 UTF-16 restano requisiti di una futura CLI, senza abilitare la cattura. |
| #2143 | Logbook | Dentro tema, bloccata | Notte 5: impostazioni/preferenze pure e limiti 50 app/200 unità UTF-16; nessuna cattura, stato, lettura memoria, rete, route, CLI o scheduler. #1909/#2098 restano parziali; #2143 applicata al parser privo di consumer. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. |
| #2147 | Logbook | Dentro tema, bloccata | Help logbook riaperto dalla #475: attende store/CLI di sola lettura coerenti; nessuna cattura disponibile. |
| #2149 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2153 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2154 | Supporto, test e distribuzione | Già nel fork | Stato ereditato: Già nel fork (censimento storico). Rapporto notte 2; coda storica, non nuovo audit di equivalenza |
| #2187 | Mentions | Dentro tema, bloccata | Feature Git/mentions ATO-2806 verificata su GitHub; upstream:status attribuisce queste sorgenti al contenitore wave 12 #2290. Necessaria prima di attivare @diff; nessun port in notte 5. Notte 6, #488 proposta: @diff/@log solo via registry decorato e guard Git del fork; log limitato a metadati commit. Rifiuto capture troncata; fix del relativo flag os.git.log. Attende revisione. |

## Proposte fuori tema da confermare — decisione registrata

Decisione definitiva del proprietario #475, 8/12/2026: #1600 (telemetria quote), #1672 (WhatsApp), #1926 (politica di rilascio upstream) e #2302/#2304/#2305/#2306 (tutti i 14 commit sotto) sono esclusi. Nessuna conferma resta pendente e nessuna voce viene riaperta. La #498 aggiorna già README e fork-scope.md; qui quei file non sono modificati. I moduli GitHub storici della #1926 non vengono rimossi.

## Nuovi commit sorgente fino al riferimento dichiarato

Attribuzione alle quattro PR funzionali verificata con GitHub commits; #2307 è il contenitore.

| SHA | PR funzionale | Categoria e motivo |
|---|---|---|
| `7f66261433f8317bd1777d67757d43961a6bf3ad` | #2302 | Esclusa #475 (decisione proprietario 8/12/2026): feat(analytics): send error_category on a failed message_sent (ATO-4753). Strumentazione prodotto esclusa; decisione definitiva. |
| `2cb33c44a1330b7256f6d39c91cb8c47e151af51` | #2304 | Esclusa #475 (decisione proprietario 8/12/2026): feat(tui): send model_download_started and model_download_finished (ATO-4754). Strumentazione prodotto esclusa; decisione definitiva. |
| `55b4de26c91022fe5c290e0f19402cf8953bc53b` | #2305 | Esclusa #475 (decisione proprietario 8/12/2026): feat(tui): count navigation as ui_action (ATO-4756). Strumentazione prodotto esclusa; decisione definitiva. |
| `a8830327c7f9a3f85381fb8795e4f1bd3eddffad` | #2306 | Esclusa #475 (decisione proprietario 8/12/2026): feat(tui): send app_closed with how and last_actions (ATO-4755). Strumentazione prodotto esclusa; decisione definitiva. |
| `78555bdb6d52eca25af2762158373a19d4e2eaf2` | #2304 | Esclusa #475 (decisione proprietario 8/12/2026): fix(tui): one started and one finished per download job (ATO-4754). Strumentazione prodotto esclusa; decisione definitiva. |
| `0b2e9fa4d42b36c8d73227bf00d5293b48daefec` | #2305 | Esclusa #475 (decisione proprietario 8/12/2026): fix(analytics): cap only navigation ui_action, export the new words (ATO-4756). Strumentazione prodotto esclusa; decisione definitiva. |
| `a4c7e56a78999eeb4fb91d9bb3f219a86e52f822` | #2302 | Esclusa #475 (decisione proprietario 8/12/2026): fix(analytics): a stopped thrown turn is cancelled; category only from typed failures (ATO-4753). Strumentazione prodotto esclusa; decisione definitiva. |
| `bed6c90204db15c4ebd5d0a5051a092a0712999c` | #2304 | Esclusa #475 (decisione proprietario 8/12/2026): fix(tui): name the download trigger for HF adds, the composer selector and /model use (ATO-4754). Strumentazione prodotto esclusa; decisione definitiva. |
| `b91bafd869314542a19dfcf8819a0537bf29853f` | #2306 | Esclusa #475 (decisione proprietario 8/12/2026): fix(analytics): app_closed on the spot, TUI turns only, the desktop's last_actions words (ATO-4755). Strumentazione prodotto esclusa; decisione definitiva. |
| `f9eaf195a82618a8397a0cc692603c28aac89519` | #2302 | Esclusa #475 (decisione proprietario 8/12/2026): test(analytics): a turn stopped while queued is sent as cancelled at the service level (ATO-4753). Strumentazione prodotto esclusa; decisione definitiva. |
| `51f754c010567d3a6ec4e6ee30e0058e53e5dc09` | #2304 | Esclusa #475 (decisione proprietario 8/12/2026): fix(tui): a not-downloaded model picked in the composer reports trigger selector (ATO-4754). Strumentazione prodotto esclusa; decisione definitiva. |
| `a42c4a065f834b882144e468f5c8e14be3e5aac0` | #2306 | Esclusa #475 (decisione proprietario 8/12/2026): fix(analytics): a TUI turn's app_closed token is always released (ATO-4755). Strumentazione prodotto esclusa; decisione definitiva. |
| `3f632951a6aaa4732bd4e858b5e772b110ebd8d2` | #2305 | Esclusa #475 (decisione proprietario 8/12/2026): fix(tui): a typed slash command suppresses the tab change it causes, whatever the listener order (ATO-4756). Strumentazione prodotto esclusa; decisione definitiva. |
| `82ac22eb0239a8a63cd3ee013f3a3c0e2e4c0bc9` | #2306 | Esclusa #475 (decisione proprietario 8/12/2026): test(analytics): type the throwing capture mock with its properties argument (ATO-4755). Strumentazione prodotto esclusa; decisione definitiva. |

## Suddivisione delle otto voci avviabili

Ogni sotto-PR ha obiettivo inferiore a 1200 righe, lasciando margine per i test e il rapporto, e un commit import per PR upstream contenuta. I limiti sono preventivi, non misure di codice già importato.

| Voci | Sotto-wave, ordine e vincoli |
|---|---|
| #1680 + #1691 | 1: contratti/capability screen e scenario inerti insieme; 2: backend screen e permessi reali per piattaforma; 3: store scenario canonico bounded con trust per contenuto; 4: replay per step sotto B1/egress/read scope/cancel. Non separare i due numeri quando cambiano conformance e catalogo condivisi. |
| #1756 | 1: matrice test livelli 1–5, taint e deny; 2: grant scritture solo per turno e revoca; 3: retry/notifiche dopo rifiuto. #1867 segue, C1e non si importa. |
| #1827 senza MCP | 1: rifiuto workspace home/root/antenati; 2: cache env e parità sandbox off; 3: mount e prove native macOS/Linux; 4: runner/verify e cleanup. MCP escluso #475. |
| #1855 | Hook e automazione progetto | Dentro tema, bloccata | Solo progetto in session-hooks.md: trust per contenuto e consumer persona precedono gli hook. Consenso persona congelato per decisione del proprietario 8/12/2026; nessun codice autorizzato. |
| #1905 | 1: lifecycle LSP con env/consenso/egress; 2: URI e operazioni read-only sotto read scope/input protection; 3: diagnostica/output/cancel; 4: registrazione/schema e worker policy insieme, con hash prompt deliberati. |
| #2001 | 1: allowlist solo restrittiva CLI/runtime/Fusion; 2: stdin ed ephemeral con FIFO/privacy; 3: schema risposta; 4: accounting e output JSON mascherato. Ogni slice mantiene headless fail-closed. |
| #2047 | 1: formato/store canonico versionato inerte; 2: list/read sotto scope e memory-disabled dove applicabile; 3: write/update/delete con consenso; 4: renderer isolato e rete separata; 5: catalogo e UI. HTML/JS non fidati e soglie approval invarianti. |

## Stato verificato notte 14

Attività reale 10 dicembre 2026. Main `2269cbfc`; upstream `898d119c` invariato prima/dopo. Questa tabella aggiorna lo stato operativo; le categorie di identità storiche sopra non sono un conteggio di sotto-wave complete. Nessuna PR è stata unita dall'attività.

| Voce | Main verificato | Proposta e residui |
|---|---|---|
| #2001 | completa | nessun nuovo port |
| #1756 | completa | #1867 rinviata |
| #1827 senza MCP | implementazione completa | prova nativa macOS non eseguita |
| #1905 | completa con limite #549 documentato | #556 restringe le letture Linux di entrambi i client; revisione/unione pendenti, limite legacy sulle altre piattaforme |
| #2047 | sw1-sw3 e sola policy renderer | #554 renderer Linux isolato, #558 recupero app; sw5 catalogo/UI non avviata e renderer non esposto |
| #1680 + #1691 | contratti, adapter Linux inerte con limiti, store/versione futura, replay #543 | #555 guard richieste con limite TCP iframe documentato, #557 regressione UA; restano replay screen, altri backend e recorder/UI |
| #1855 / #1867 | rinviate | consenso persona congelato e nessuna riapertura |

Dettagli, tipo delle prove, conteggi degli spia e CI effettiva nel [rapporto richiesto](upstream-import-2026-12-18.md) e nel [ledger con eredità esplicita](upstream-import-2026-12-10-night14-ledger.json).
