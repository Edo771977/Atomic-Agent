# Censimento operativo completo — notte 20

Status: current
Owner: docs/reviews/

Ispezione statica **eseguita** il 12 dicembre 2026. Questa tabella copre tutte le
340 identità non interamente escluse, comprese le righe storicamente importate e
quelle con residui rinviati. Non certifica una nuova equivalenza di 340 port.
Le 184 righe «già nel fork» della fonte storica sono chiuse per quel solo
perimetro; dove manca un limite tecnico, la lacuna viene dichiarata, non inventata.
Le note di residui ereditate descrivono la classificazione storica: un vecchio
«proposto» non attesta che una PR sia ancora aperta. Lo stato GitHub attuale delle
PR aperte è nel rapporto. Le sotto-wave e le piattaforme della tabella operativa
del rapporto prevalgono sulla riga aggregata #1680/#1905/#2047.

Fonte completa immutabile: [docs/reviews/upstream-import-2026-12-12-ledger.json](https://github.com/Edo771977/Atomic-Agent/blob/7707e7b6d2e295665d5f2a72afc725955bee560c/docs/reviews/upstream-import-2026-12-12-ledger.json),
SHA-256 `c3b1b8973ec725da02bd0b6dc58b0929f94281e192fd19b0d073c625d210eb07`. Metadati delta notti 14–19: 186/149/5; conteggio reale della fonte:
184/149/7. La discrepanza storica è esplicita e non altera nessuna identità.

| Voce upstream | Stato operativo | Limite noto / ragione del rinvio |
|---|---|---|
| #1540 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1560 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1561 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1566 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1569 | rinviata | Residui fuori dalla notte 20. #466 importa soltanto il flush delle intestazioni SSE generiche, non elicitation. Il broker MCP resta rinviato: correlazione chiamata/chat, presenter filtrati e scadenza remote/serve ancora necessari. Verificata unita dal proprietario, merge 8f7d566aca660d506dbf5b500c8f00a5f06cfc75 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1570 | rinviata | Residui fuori dalla notte 20. Versioni testuali bounded dell'ultima domanda W16.2 già adattate insieme a #1961; rigenerazione su branche profonde o con tool resta rinviata per lock, nascita/revisione, privacy e transazione rewind. Non è il port conversation.history W16.1 e non va contato due volte. |
| #1573 | rinviata | Residui fuori dalla notte 20. Monid hub resta assente: il marchio non può selezionare un'origine estranea. Manca binding all'origine ufficiale nel flusso di sign-in e protezione delle sue credenziali. |
| #1574 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1576 | rinviata | Residui fuori dalla notte 20. Domanda fallback e persistenza consenso restano assenti. W5.3 non rende umano un bearer owner ereditato né protegge una decisione persistente dall'autorità sbagliata. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1577 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1578 | rinviata | Residui fuori dalla notte 20. OAuth sperimentale resta escluso: token/cache richiedono inventari protetti e origine operatore non delegabile, non il solo rifiuto CLI del child. |
| #1579 | rinviata | Residui fuori dalla notte 20. Login/logout ChatGPT dipende dalla stessa isolamento OAuth #1578/#261; nessun token/cache o refresh nuovo. |
| #1585 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1586 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1588 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1589 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1590 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1591 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1594 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1595 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1596 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1598 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1602 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1604 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1606 | rinviata | Residui fuori dalla notte 20. Rinvio di sicurezza confermato: endpoint separato assente e nessuna integrazione con provider/host/Privacy Shield. W5.3 attesta processi, non applica policy a una fetch ausiliaria. next-step-endpoint-deferred passa; riaprire solo con admission e mascheramento per ogni retry. |
| #1608 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1609 | rinviata | Residui fuori dalla notte 20. Proxy deve preservare IP policy ed egress per cartella per fetch/curl/browser; non basta sostituire il dispatcher globale. Manca un contratto di destinazione effettiva e redirect attraverso il proxy. |
| #1610 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1611 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1612 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1613 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1615 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1616 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1618 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1621 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1622 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1623 | rinviata | Residui fuori dalla notte 20. #470: sotto-wave 1/3, solo visibilità model/app al discovery. HTML/fetch/trasporto e renderer restano rinviati alle wave 2/3 e 3/3. Verificata unita dal proprietario, merge dfc7d340e1f6f9dc1fa41965a7274ee537b3e963 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1624 | rinviata | Residui fuori dalla notte 20. La route di regole manuali resta assente: serve provenienza persona non delegabile prima della scrittura persistente. B1 e runner W5.3 non rendono umano un bearer owner ereditato. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1626 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1633 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1634 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1635 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1636 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1637 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1638 | rinviata | Residui fuori dalla notte 20. A2A resta assente. Mancano ancora scope per metodo, visibilità condivisa task/eventi, ownership, quote e cancel del task alla disconnessione; il solo runner W5.3 non aggiunge queste garanzie. a2a-deferred passa. |
| #1639 | rinviata | Residui fuori dalla notte 20. Bridge Hermes richiede trust della persona vincolato a path/hash e riconferma dopo modifiche; CLI-only trust e shim sostituibile non sono risolti dal runner W5.3. |
| #1640 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1642 | rinviata | Residui fuori dalla notte 20. Import fatti assente: prerequisito C3a non sicuro, limiti degli archivi, scope al salvataggio, memory-disabled e ownership dei job ancora da integrare. W5.3 non risolve il modello dei job. import-facts-deferred passa. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1643 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1646 | rinviata | Residui fuori dalla notte 20. ACP resta assente; mancano provenienza operatore non delegabile e correlazione approvazioni worker/chat, oltre al divieto di grant always dall'editor. |
| #1647 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1649 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1652 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1659 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1660 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1661 | rinviata | Residui fuori dalla notte 20. Review dei fatti dipende da C3a/C3b ancora assenti; selezione iniziale totale e Invio possono approvare righe mai mostrate. Manca review esplicita bounded della persona prima del salvataggio. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1662 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1667 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1670 | rinviata | Residui fuori dalla notte 20. Lo schermo informativo dipende da estrazione e review fatti C3a/C3b/C3c ancora assenti; non mostrare un flusso non disponibile. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1671 | rinviata | Residui fuori dalla notte 20. CLI/API secrets restano assenti. W5.3 restringe il processo child, ma non costituisce consenso persona per read/delete/save/refresh; #260/#261 non sono riaperte. secrets-api-deferred passa. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1673 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1675 | rinviata | Residui fuori dalla notte 20. Decisione #447 già su main: backend di cattura e input Windows/Linux richiedono permessi reali e conformance per piattaforma. Non abilitare dal solo cherry-pick pulito. |
| #1678 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1680 | rinviata a macOS | Windows chiusa con limite 60/60 non raggiunto; macOS rinviata, nessun consumer nuovo. |
| #1681 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1685 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1686 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1687 | rinviata | Residui fuori dalla notte 20. Account Composio e scelta default richiedono stato non leggibile/cambiabile dai child e prefisso stabile nel turno; il CLI account management resta assente. |
| #1688 | rinviata | Residui fuori dalla notte 20. TUI account Composio dipende dal backend protetto #1687; non introdurre lo schermo in assenza del confine credenziali/prefisso. |
| #1689 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1691 | rinviata | Click Linux API senza consumer; testo/tasti/recorder rinviati, CJK fuori dal Percorso 1. |
| #1692 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1694 | rinviata | Residui fuori dalla notte 20. #469: sotto-wave 1/3, solo redazione/formato bounded senza export/import. Wave 2/3 export con IO protetto e review; 3/3 import transazionale persona-only con rollback e disarmo MCP. Verificata unita dal proprietario, merge 06a25a9089caedace75daa68cd6b9070a5ba4227 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1695 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1696 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1700 | rinviata | Residui fuori dalla notte 20. Manca C4a sicura; loader vec nativo con percorso fidato e reranker ammesso da policy/Shield ancora da integrare. Nessuna dipendenza aggiunta. |
| #1703 | rinviata | Residui fuori dalla notte 20. Decisione del proprietario #448 già su main: versioni supportate, canali e policy release del fork ancora da decidere; non cambiare Scoop/winget o pubblicazione. |
| #1705 | rinviata | Residui fuori dalla notte 20. Transport MCP HTTP assente; mancano ownership sessione/token, quote, scadenza degli stream e scope read. Il test di assenza ha un errore HTTP parser già su main, registrato separatamente. |
| #1707 | rinviata | Residui fuori dalla notte 20. Copilot sign-in dipende dall'isolamento token OAuth #261, ancora non attivato; nessun login/refresh aggiunto. |
| #1708 | rinviata | Residui fuori dalla notte 20. Resta assente il restore esteso: scope e metadata dei merge, memory-disabled e consenso non delegabile non sono aggiunti dal runner W5.3. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1709 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1710 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1711 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1712 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1713 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1714 | rinviata | Residui fuori dalla notte 20. Gzip e redirect sono già adattati; il residuo crawl JavaScript richiede policy per tutte le subrequest e limite memoria del browser. |
| #1715 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1716 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1720 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1722 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1723 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1724 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1725 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1726 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1727 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1728 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1729 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1730 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1732 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1737 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1740 | rinviata | Residui fuori dalla notte 20. Contenitore w6 di 113 PR: non è un feature port indipendente. Si importano le sottoserie, evitando reintroduzione dei rinvii e sostituzione del fork. |
| #1742 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1743 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1744 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1745 | rinviata | Residui fuori dalla notte 20. Le parti di routing pin del fork non autorizzano il probe/label esterno; manca B7b3 con endpoint effettivo, autenticazione, policy e attribuzione della richiesta. |
| #1746 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1748 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1750 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1756 | chiusa | Grant limitati al turno; #1867 rinviata e subagent.run escluso. |
| #1757 | rinviata | Residui fuori dalla notte 20. Brief/modello negli eventi worker richiedono proiezione bounded e mascherata prima di SSE/AG-UI/TUI con provenienza sessione; la superficie di pubblicazione non è equivalente al solo callback C1. Nessun campo grezzo importato. |
| #1759 | rinviata | Residui fuori dalla notte 20. W34.1 locale già presente per tentativi/split/fallimenti; il residuo dei percorsi SSE richiede ricevuta Fusion legata alla chiamata e proiezione autorizzata. |
| #1761 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1766 | rinviata | Residui fuori dalla notte 20. #471: solo nota bundle corretta per Fusion già presente, con fail-before. Testi e supporto subagent.run restano rinviati con C1e. Verificata unita dal proprietario, merge 811dfff0009881c8987cb3d32a184e79a76903d4 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1769 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1771 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1772 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1773 | rinviata | Residui fuori dalla notte 20. L'etichetta del modello servito su daemon/llama esterno dipende da B7b3 e #1745; non basta il modello configurato per attestare i pesi realmente serviti. |
| #1774 | rinviata | Residui fuori dalla notte 20. I profili nelle impostazioni sono già usati da Fusion, ma la parte nuova è subagent.run, ancora assente per C1e. Non attivarlo per questa correzione. |
| #1775 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1776 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1777 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1778 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1779 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1780 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1781 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1784 | rinviata | Residui fuori dalla notte 20. Resync vec0 dipende da C4a/C4b sicure e loader nativo fidato; migliorare costo scansione non risolve ownership/read scope/segreti. |
| #1785 | rinviata | Residui fuori dalla notte 20. Indice cartella vuota/file cap dipende da C4a: root sostituibili, input/stato protetti, scope e budget globali restano da integrare prima di uno scan nuovo. |
| #1787 | rinviata | Residui fuori dalla notte 20. Pin sqlite-vec solo CI non rende fidato il path runtime; resta bloccato da loader C4b e matrice artefatti nativi. Nessuna dipendenza aggiunta. |
| #1788 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1792 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1793 | rinviata | Residui fuori dalla notte 20. Local-first automatico richiede consenso B7a4 e policy/prezzo/budget per ogni salto; il fallback manuale del fork non concede questa nuova escalation. |
| #1794 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1796 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1798 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1799 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1800 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1804 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1805 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1806 | rinviata | Residui fuori dalla notte 20. Il port W31 con origine chiusa è già presente. Il residuo di inferenza origine MCP dal testo resta escluso: serve provenienza strutturata affidabile, non euristica sul nome. |
| #1807 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1810 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1814 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1816 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1817 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1819 | rinviata | Residui fuori dalla notte 20. #465 unita porta il rifiuto Fusion da identità/depth fidata; preferred worker non è identità. Il residuo subagent.run resta bloccato da C1e. |
| #1820 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1821 | rinviata | Residui fuori dalla notte 20. Il bridge host per widget live resta assente. #2081 ha portato solo diagnostica compile-only; testo descrittivo non autorizza un renderer o fetch. |
| #1824 | rinviata | Residui fuori dalla notte 20. Il fork applica già profili e allowlist Fusion con loader C1d. La refactor comune introduce fallback ai built-in e una seconda API assente; prima conservare reservation/diagnostica e C1e, senza nuovo subagent.run. |
| #1825 | rinviata | Residui fuori dalla notte 20. Proposta esistente nella PR fork #437, ancora aperta: source 78e4421a / commit fork 6bb09f7b4. Su main mancano project-path-rules e path-rule-sections. Non duplicata e non dichiarata importata; revisionare il contratto TUI per singolo turno già proposto. |
| #1826 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1827 | rinviata a macOS | Implementazione non-MCP presente; venti prove native cache mount macOS mancanti. |
| #1828 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1829 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1830 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1831 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1832 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1833 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1837 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1839 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1840 | rinviata | Residui fuori dalla notte 20. Ammissione pura W22.1 già presente; canale attivo, credenziali, turni e pubblicazione restano disabilitati. Mancano attivazione persona e consenso alla pubblicazione, non firma/dedup già portati. |
| #1841 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1843 | rinviata | Residui fuori dalla notte 20. Replay Discord nei soli DM verificati già adattato W21.2; gruppi, comandi e allegati richiedono nuova identità/binding e non sono abilitati da questo residuo. |
| #1847 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1848 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1849 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1854 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1855 | rinviata | Hook di sessione rinviati; consenso persona congelato. |
| #1856 | rinviata | Residui fuori dalla notte 20. Model-share manca di decisione operatore non falsificabile, token dedicato minimo, quote/revoca e policy su bind/media; il token launch del fork non concede questa autorità. |
| #1857 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1858 | rinviata | Residui fuori dalla notte 20. W28.3 legge già header sampling bounded del GGUF di catalogo attestato. Sibling, file esterni e ramo legacy non hanno la stessa provenienza e restano fuori; non ripetere il port parziale. |
| #1859 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1860 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1861 | rinviata | Residui fuori dalla notte 20. Bloccata da #1792/until e completamento W6/W7. Mancano input TTY rivalutati a ogni write/eof, ownership/output/cancel e refusal Safe Mode. Nessuna session grant può autorizzare programmi futuri invisibili. |
| #1862 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1864 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1866 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1867 | rinviata | Seguito fan-out rinviato; subagent.run escluso. |
| #1868 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1869 | rinviata | Residui fuori dalla notte 20. Nuova riga hardware attraversa 13 file e replay/prefisso: prima prova che l'endpoint effettivo del trasporto, anche dopo switch/fallback, sia loopback e che nessun dato macchina raggiunga cloud/LAN. Il comportamento local del provider non lo attesta. |
| #1870 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1872 | rinviata | Residui fuori dalla notte 20. Detector loopback esplicito W28.1 già presente; onboarding/salvataggio richiedono B7b3 perché la registrazione abilita inferenze ordinarie. Nessun probe /props aggiunto. |
| #1873 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1875 | rinviata | Residui fuori dalla notte 20. Pairing telefono richiede prova persona indipendente da owner/tunnel, binding device/token, scope, quote e revoca; W13.1 model-share è ancora assente. |
| #1876 | rinviata | Residui fuori dalla notte 20. La parte preferiti cloud/lista comune è già nella #437 aperta e non va duplicata. Coordinare la lista bounded/protetta e la selezione turno prima del residuo locale. |
| #1877 | rinviata | Residui fuori dalla notte 20. Secret references/helper richiedono il confine persona per read/save/refresh e inventari condivisi; ATOMIC_AGENT_SECRET_KEY da sola non abilita la fonte. Nessuna API secrets. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #1879 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1882 | rinviata | Residui fuori dalla notte 20. Il fork resta su Core 0.18.6. Il salto 0.24.10 richiede artefatti/hash, matrice piattaforme e compatibilità sessioni/rollback; nessun binario o pin aggiornato come scorciatoia. |
| #1883 | rinviata | Residui fuori dalla notte 20. OCR PDF non collegato: servono limiti prima di decode/render, modello locale ammesso, cancel e scope/citazioni dell'indice C4a; #326 non concede invio di pixel. |
| #1884 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1886 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1887 | rinviata | Residui fuori dalla notte 20. Bloccata da W7.2a/#1886 e audit B7b residuo. Egress-hold assente; merge B1 e runner non rendono completa una scansione di URL/script/redirect. Prima corpus argv/verify e intersezione projects.constraints; GET con dati rimane egress. |
| #1889 | rinviata | Residui fuori dalla notte 20. Mancano move modelli e transazione canonica con rollback, stop dei soli processi attestati e confine operatore; i campi config da soli non creano un move sicuro. |
| #1892 | rinviata | Residui fuori dalla notte 20. Il rinnovo locale dopo subagente richiede C1e, tuttora assente; retry/cancel non deve espandere budget/profondità né riavviare un server esterno. |
| #1895 | rinviata | Residui fuori dalla notte 20. W29.2 con URL statici espliciti già presente. Pianificazione/ricerca automatica, documenti e frame richiedono ammissione separata e C4a/C4b per indice/scope/taint; non attivarli col report writer. |
| #1896 | rinviata | Residui fuori dalla notte 20. Detector nomi locale/cache richiede endpoint effettivo loopback senza fallback cloud, consenso/budget e vault per chiamata; il fork conserva #245/#250/#257/#259 e non adotta la vault globale upstream. |
| #1901 | rinviata | Residui fuori dalla notte 20. Bloccata dagli hook sicuri #1855. pr-autofix-tool/store assenti. Prima consenso persona per repo/branch/push esatti e a ogni tentativo, stato protetto dal child e log non fidati; nessun push o merge da commenti. |
| #1903 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1904 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1905 | in corso | Windows A1 praticabile ma A2 assente; macOS rinviata; Linux conserva i limiti documentati. |
| #1906 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1907 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1908 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1909 | rinviata | Residui fuori dalla notte 20. Notte 5: impostazioni/preferenze pure e limiti 50 app/200 unità UTF-16; nessuna cattura, stato, lettura memoria, rete, route, CLI o scheduler. #1909/#2098 restano parziali; #2143 applicata al parser privo di consumer. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. Notte 6, #487 proposta: reader canonico owner-only, limitato, memory-disabled/read scope, masking e frame non fidato; inventario state-dir protetto. Nessuna cattura, writer, query cloud o CLI. Restano consenso persona, capability privata di read scope per frontend e query sotto egress. |
| #1910 | rinviata | Residui fuori dalla notte 20. Bloccata da #1887. guard-rules/review assenti: reviewer deve restare sotto B1 deterministica, provider/egress/offline/Shield, con regole fidate e child protection. Richiesti deny/allow/timeout su GET/trusted shell/worker senza persona. |
| #1911 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1913 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1914 | rinviata | Residui fuori dalla notte 20. Contenitore w10 (95 PR, 374 commit) non importabile come scorciatoia: include superfici rinviate e adattamenti del fork da conservare. Continuare per sottoserie. |
| #1916 | rinviata | Residui fuori dalla notte 20. Esclusione memoria owner per ospiti dipende da identità/sessione guest #1863; il canale guest completo non è attivo. Non introdurlo come dipendenza di un filtro. |
| #1917 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1918 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1919 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1920 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1921 | rinviata | Residui fuori dalla notte 20. Avanzamento JSON del login richiede OAuth #261 sicura; formato output non rende umano il caller e non protegge token/cache o refresh. |
| #1922 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1923 | rinviata | Residui fuori dalla notte 20. W5.3 è su main, ma config-secrets-command/secret-ref-resolver del fork non esistono. Input nascosto e lista refs non risolvono il confine persona #260/#261; bloccata dalla base secrets sicura, non dal merge #351. Non aggiungere un comando segreti inattivo. |
| #1925 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1927 | rinviata | Residui fuori dalla notte 20. Git guest dipende dall'identità/scoping #1863/#1916 e da protezione rev:path/pathspec/alias; il solo filtro di stringhe non abilita lettori guest sicuri. |
| #1928 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1930 | rinviata | Residui fuori dalla notte 20. #465 unita porta solo launch --print-env POSIX/PowerShell e masking. Share/pair e CMD restano fuori; #458 è poi integrata da #468 per il picker launch, senza abilitare questi residui. |
| #1931 | rinviata | Residui fuori dalla notte 20. Doppio ctrl+n always-allow dipende da W7.3/#1887; il testo README deve seguire un gesto effettivamente correlato e non persistibile per credenziali/import/launch. |
| #1933 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1934 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1935 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1936 | rinviata | Residui fuori dalla notte 20. Logbook escluso dal proprietario; la PR mista non autorizza cancellazione globale o aiuti CLI per funzioni assenti. |
| #1938 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1939 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1940 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1942 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1944 | rinviata | Residui fuori dalla notte 20. CORS esatto /mcp dipende dal trasporto #1705 ancora assente; non risolve binding token/sessione, scope/quote o scadenza stream e non giustifica esporre la rotta. |
| #1945 | rinviata | Residui fuori dalla notte 20. #307/#320 presenti; manca il port/adattamento verificato W7.2a/#1886. Conservare normalizzatore e matrice personale B1; prima differenziale PowerShell/UNC/Join-Path/argv/verify, non una sostituzione del parser. |
| #1947 | rinviata | Residui fuori dalla notte 20. Repair già su main. Residuo proposto in #472: soppressione runtime dei soli due native-tools initial vuoti, prima causa LLM pertinente, trace/eventi invariati; nessun nuovo tag o fingerprint. Verificata unita dal proprietario, merge 7172e2cf47a22f392fd7884d0d23ee24a3dcb1b6 antenato di main d04936f0fcecf4bfce64499a9df1bfb2549c72b7. Riconciliazione del ledger storico, non un nuovo port di notte 5. |
| #1948 | rinviata | Residui fuori dalla notte 20. La hotkey della domanda fallback dipende dal consenso B7a4 ancora assente; una scorciatoia non prova la persona e non autorizza persistenza. |
| #1949 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1950 | rinviata | Residui fuori dalla notte 20. Fan-out condiviso dipende da #1756/#1867 e C1e; il grant turn-bound non autorizza implicitamente il secondo tool o nuovi comandi. |
| #1951 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1953 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1954 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1955 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1961 | rinviata | Residui fuori dalla notte 20. Versioni testuali bounded dell'ultima domanda W16.2 già presenti; branche profonde o con tool richiedono transazione rewind e protezione degli input, non un port della history upstream completa. |
| #1962 | rinviata | Residui fuori dalla notte 20. Port parziale già nel fork: #458 integrata da #468 porta picker launch, risoluzione e rifiuto dei binari non affidabili. Share/pair resta assente e richiede origine persona, consenso e configurazione protetta; nessun nuovo port launch in questa attività. |
| #1963 | rinviata | Residui fuori dalla notte 20. Letture guest dipendono da #1863/#1916/#1927; radici reali, conteggi prima del filtro e protezione archivi richiedono anche #2130. Nessun file index introdotto. |
| #1965 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1966 | rinviata | Residui fuori dalla notte 20. #326 presente, ma manca W12.2/#1793 e consenso locale non delegabile B7a4. fallback-local-question-deferred e no-silent-local-fallback restano verdi: nessun cloud implicito per local-only, niente aggiramento prezzo/budget/pin. |
| #1969 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1970 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1972 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1973 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1975 | rinviata | Residui fuori dalla notte 20. Bloccata da W7.2b/#1945, a sua volta dopo #1886. Conservare provenienza stdin/marcatore e B1 del fork; test nested shell/eval/archive reali prima del codice. |
| #1976 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1977 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1981 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1982 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1983 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1984 | rinviata | Residui fuori dalla notte 20. Comando local-servers W28.1a già presente. Stato caricato, suggerimenti, attivazione e attribuzione inferenza restano bloccati da B7b3, non dalla sola scoperta dei nomi. |
| #1985 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1986 | rinviata | Residui fuori dalla notte 20. Dipende da detector nomi #1896 e consenso fallback W12.2; manca il contratto locale effettivo e vault per chiamata, senza riuso globale né output vecchio dopo timeout. |
| #1987 | rinviata | Residui fuori dalla notte 20. Reset guest nel gruppo richiede prima la catena guest #1863/#1963 e revoca dei turni/monitor; non trasferire autorità owner a sessioni ospite. |
| #1988 | rinviata | Residui fuori dalla notte 20. Warning comandi W9.1a già presenti. Parsing provider/model o provider:model richiede verifica della selezione reale/policy/pin del fork e coordinamento con l'UI esistente; non confonderlo con i warning già portati. |
| #1989 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1991 | rinviata | Residui fuori dalla notte 20. Bloccata dalla sotto-wave cache/root W6.2/#1827. Il fork ha già maschere Git e fd3 propri; prima root reali, hooksPath e parità sandbox off con prove OS native. Non sostituire i mount del fork con quelli upstream. |
| #1992 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1993 | rinviata | Residui fuori dalla notte 20. Il fix junk file richiede models-dir-move #1889/#2036 assente; ignorare file di sistema senza una transazione copia/rollback non serve al fork. Nessun file Desktop portato. |
| #1994 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1995 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #1999 | rinviata | Residui fuori dalla notte 20. Dipende da preferiti/lista comune #1876 e #437 aperta; non duplicare parti cloud o mutare un modello di turno già avviato. |
| #2001 | chiusa | Allowlist headless solo restrittive, output bounded e consenso necessario; nessuna TTY nuova. |
| #2002 | rinviata | Residui fuori dalla notte 20. Mancano model-share #1856 e decisione persona prima del bind; body raw 32 MiB richiede quote byte/tempo/concorrenza e nessun bearer owner al client. |
| #2003 | rinviata | Residui fuori dalla notte 20. Cooldown local-first dipende da W12.2a/#1793 e consenso B7a4; nessun retry può scegliere nuova policy/prezzo o sfuggire al budget del turno. |
| #2005 | rinviata | Residui fuori dalla notte 20. RPC executable discovery dipende da #1834 e B7b3; servono binario pinnato/fidato, consenso peer, egress e isolamento rete prima dello spawn. |
| #2007 | rinviata | Residui fuori dalla notte 20. Bloccata da W19.2/#1861. Rotte shell-job assenti: ownership chat/job e scope anche contro launch token, revisione a ogni input e output masked/bounded prima di esporle. |
| #2013 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2016 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2022 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2023 | rinviata | Residui fuori dalla notte 20. Fork numerato Telegram DM e parsing menzioni già adattati W21.1a. Creazione thread Discord e fork/switch Slack attendono provenienza/birth persistenti e identità del destinatario; non ripetere la parte owner DM. |
| #2024 | rinviata | Residui fuori dalla notte 20. #307/#320/#323 presenti, ma manca la base hook #1855. Nessun hook può approvare per la persona o riaprire il turno dopo Stop; FileChanged e nuovi eventi attendono trust/env/timeout/cancel della base. |
| #2026 | rinviata | Residui fuori dalla notte 20. Bloccata da W13.1a/raw-model sicuro. Sei rotte launch attuali rimangono il limite; nessun endpoint aggiunto dal nuovo picker e nessun owner inviato a porta non verificata. |
| #2030 | rinviata | Residui fuori dalla notte 20. node-pty/ConPTY dipende da TTY #1861 e W6/W7. Il port until non abilita input TTY né auditoria dei binari/hook nativi. |
| #2031 | rinviata | Residui fuori dalla notte 20. Notte 5: solo parser puro mention-kinds e test da 75b8d4c4; nessuna espansione/route/read o rete. Restano i seguiti #2078/#2127/#2129/#2187 (contenitore #2290) e la composizione con scope, inventari, taint e frame. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. Notte 6, #488 proposta: file/range/cartelle sotto scope e inventari dinamici, limiti, masking prima dei tagli, nonce e taint. Restano @problems/LSP e rotte HTTP di espansione separate; non è il port integrale upstream. |
| #2035 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2036 | rinviata | Residui fuori dalla notte 20. #323 presente; manca #1889/W28.2 (scelta canonica operatore e transazione copia/rollback). Nessun move modelli nel daemon senza identità disco, input/state protection, cancel e prova di non uccidere Core estraneo. |
| #2037 | rinviata | Residui fuori dalla notte 20. Health ridotto già presente da da22aeffd/W2.4; pairing e sessioni device richiedono #1875/#1856, binding e revoca con scope minimo. Nessuna API device aggiunta. |
| #2040 | rinviata | Residui fuori dalla notte 20. Bloccata da W19.3/#2007. Nessun wake watcher persistente per guest/incognito; prima ownership, lock W2.1, output esterno bounded/framed, masker prima del taglio e revoca al reset. |
| #2041 | rinviata | Residui fuori dalla notte 20. W9.1b path/hash e preview TUI individuale già presenti. Fiducia CLI/HTTP in blocco rimane esclusa: manca conferma del messaggio completo dalla persona. |
| #2044 | rinviata | Residui fuori dalla notte 20. Logbook escluso dal proprietario; indicatore visibile non è consenso, e TTL/incognito/retention devono precedere la cattura. |
| #2045 | rinviata | Residui fuori dalla notte 20. #326 presente; mancano C4a sicura/#1697 e base OCR #1883. Non inviare/persistire pixel o testo prima di scope/mask/budget; LAN resta remota. |
| #2047 | in corso | sw1–sw5 chiuse opt-in senza bridge runtime; renderer Windows fermo, macOS rinviato. |
| #2048 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2049 | rinviata | Residui fuori dalla notte 20. Autofix review/watch dipende da hook sicuri #1855 e base #1901; consenso repo/branch/push per tentativo, revoca watcher e contenuti esterni non fidati non derivano da #1972. |
| #2051 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2052 | rinviata | Residui fuori dalla notte 20. Council ranking/chairman/Self-MoA/forecast e CLI già adattati W29.1a; API/TUI richiedono ammissione persona e proiezioni autorizzate separate. Nessuna palette introdotta per importare test. |
| #2054 | rinviata | Residui fuori dalla notte 20. Port parziale già proposto nella PR #437, commit fork 6e5f2384f. Non è su main e non va duplicato. Il resto richiede #1825/W9.1b sicura e regole per patch/modelli locali senza allentare B1 o modificare il prefisso stabile. |
| #2055 | rinviata | Residui fuori dalla notte 20. Config launch durevole resta distinta dal token effimero: mancano consenso persona per file/byte esatti, backup/helper protetti e revoca senza leak. #458/#468 abilita il picker, non la scrittura persistente. |
| #2061 | rinviata | Residui fuori dalla notte 20. /ps e /stop dipendono dai monitor W19.4/#2040 e prima dal TTY #1861. Until qui proposto non crea watcher persistenti o nuove autorità di stop. |
| #2062 | rinviata | Residui fuori dalla notte 20. Draft model speculative dipende da W26.1a e sampling completo W28.3; richiede compatibilità Core/modelli e consenso download, non un pin binario automatico. |
| #2063 | rinviata | Residui fuori dalla notte 20. Review/blocco/commento sulla card attestata e hold/fuse già adattati W27.2a. L'esecuzione come assignee resta distinta dai vincoli del task/turno, ancora da autorizzare; C1e assente. |
| #2065 | rinviata | Residui fuori dalla notte 20. Slot shell e nuove root comandi richiedono W9.1b completa: fiducia bytes, argomenti separati ed ogni esecuzione sotto B1/egress. Il listing non deve eseguire script. |
| #2066 | rinviata | Residui fuori dalla notte 20. Gestione/adozione server locali dipende da B7b3 oltre al detector già presente: identità binario/listener, consenso, ambiente filtrato e policy prima di probe/download. |
| #2067 | rinviata | Residui fuori dalla notte 20. Solo fixture callback e riduzione debito da #440 già presenti. La UI cascade dipende dall'intera W12.2c e dal consenso fallback B7a4 ancora assente. |
| #2068 | rinviata | Residui fuori dalla notte 20. Nuovi client launch richiedono W15.5a/b sicure, raw-model e configurazione durevole ancora assenti; #458/#468 porta il picker esistente, non questa autorità. Audit argv/env per CLI e piattaforma, nessun login o config implicita. |
| #2069 | rinviata | Residui fuori dalla notte 20. Soglia guard/body-secret dipende da W7.2c/#1975; import-check e fixture non vanno portati senza i gate su verify/body/stream e B1 superiore. |
| #2070 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2071 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2072 | rinviata | Residui fuori dalla notte 20. Own-server secret wiring dipende da W5.4b/#2102 e dal confine persona #260/#261; il test catalog non può attivare helper o risoluzione segreti assenti. Bloccata: consenso persona congelato, decisione del proprietario (8/12/2026). Progetto desktop solo di riferimento; nessun consumer o infrastruttura da costruire. Riapertura solo se cambia il bisogno. |
| #2076 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2077 | rinviata | Residui fuori dalla notte 20. Installazione CLI dipende da #2068 ancora assente e dal consenso sul comando esatto con audit origine/pin/hook/ambiente. Il merge #468 non autorizza installazione automatica. |
| #2078 | rinviata | Residui fuori dalla notte 20. Esclusione revocata il 7 dicembre 2026; import autorizzato per sotto-wave con test dei vincoli. fix redirect @URL ha senso solo con W37.1 sicura e policy DNS/IP/egress per hop. Il crawl del fork conserva già i propri gate. Notte 6, #488 proposta: URL attraverso os.web.fetch decorato, guard DNS/IP/egress per hop, offline e rifiuto user-info; fixture di redirect pubblico verso privato senza rete reale. Attende revisione del port adattato. |
| #2080 | rinviata | Residui fuori dalla notte 20. Giudice contraddizioni e limite più stretto su URL statici già presenti W29.2a; documenti/indice e test del gate combinato attendono C4a/C4b e proiezioni autorizzate. |
| #2081 | rinviata | Residui fuori dalla notte 20. Diagnostica canvas bounded compile-only già adattata W18.2a A. UI/cards/form, renderer e frame sono residui non autorizzati dal solo check sintattico; manca bridge host isolato. |
| #2082 | rinviata | Residui fuori dalla notte 20. UI cartella modelli dipende da move canonico #1889/#2036 e lock/rollback per il daemon effettivo. Non importare lo schermo con backend assente. |
| #2083 | rinviata | Residui fuori dalla notte 20. Comandi/coda/allegati Linear richiedono canale #1840 attivo sicuro, identità verificata e consenso pubblicazione; sola ammissione pura non basta. |
| #2087 | rinviata | Residui fuori dalla notte 20. Polling Linear dipende da #2083 e canale attivo; mancano cursore/claim durevole, quote/backoff/revoca e binding approvazioni autenticato. |
| #2089 | rinviata | Residui fuori dalla notte 20. Agents API Linear dipende da #2087; session/task/token e cancellazione non possono essere inferiti dai commenti o da un bearer owner ereditato. |
| #2090 | rinviata | Residui fuori dalla notte 20. #316/#320 presenti; manca W22.1c e la catena Linear attiva sicura. linear-activation-held passa: nessun listener/dispatcher abilitato. Credenziali e attivazione restano solo persona con rollback e endpoint verificato. |
| #2097 | rinviata | Residui fuori dalla notte 20. Catalogo statico W28.3a già nel fork tramite #450, commit d0b57fc70, seguito corretto #454. Restano config per modello, metadata HF remoti e applicazione con precedenze/pin/policy. #449 è invece riconciliazione Telegram, non catalogo. |
| #2098 | rinviata | Residui fuori dalla notte 20. Notte 5: impostazioni/preferenze pure e limiti 50 app/200 unità UTF-16; nessuna cattura, stato, lettura memoria, rete, route, CLI o scheduler. #1909/#2098 restano parziali; #2143 applicata al parser privo di consumer. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. |
| #2099 | rinviata | Residui fuori dalla notte 20. Bloccata da W12.2b/#2003 e prima da #1793/B7a4. #326 non abilita escalation cloud da testo esterno; prezzo noto, budget totale, pin, policy e Shield su ogni salto. |
| #2102 | rinviata | Residui fuori dalla notte 20. Bloccata da W5.4a/#1923 e confine persona #260/#261. Nessuna route-secrets nel fork: Vault/helper richiedono consenso prima di read/save/refresh, inventario masker e limiti byte/tempo/egress/offline. |
| #2104 | rinviata | Residui fuori dalla notte 20. Tesseract dipende da OCR #1883/#2045 e C4a; servono decoder/pixel/pagine/bytes/cancel, consenso download e artefatti/lingue con hash. Nessuna dipendenza nuova. |
| #2105 | rinviata | Residui fuori dalla notte 20. Bloccata da #1887 e W7.2d/#2069. Host store deve essere protetto dal child; consenso host non amplia B1/projects.constraints. Riesaminare config Git effettiva, pushURL/submodule/redirect e non riportare URL segrete. |
| #2106 | rinviata | Residui fuori dalla notte 20. Capability launch effimera già più stretta nelle #321/#327; member token e lastingToken upstream allargherebbero rotte/lifetime. Nuova config e token durevoli restano rinviati anche dopo #458/#468. |
| #2107 | rinviata | Residui fuori dalla notte 20. Bloccata da W19.5/#2061 e dall’intera catena TTY. Origine umana indipendente dal bearer, job/chat/categoria vincolati e valore fuori da history/trace/SSE; nessuna API password dal solo merge W5.3. |
| #2109 | rinviata | Residui fuori dalla notte 20. Dipendenze task e barriera v6/claim/FIFO già adattate W27.2b; l'esecuzione come assignee resta rinviata e non può sostituire i vincoli effettivi del task. |
| #2113 | rinviata | Residui fuori dalla notte 20. Monitor plugin dipende da W19.6/#2107 e hook #1855/#2024. Spawn/wake richiedono trust hash/comando, quote, revoca e no guest; non importare la sola fixture monitors. |
| #2114 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2121 | rinviata | Residui fuori dalla notte 20. Sampling default/migrazione 79→80 dipende dai residui #2097. Il fork ha schema e precedenze propri: occorrono prove upgrade/downgrade senza sostituire versioni o scelte della persona. |
| #2123 | rinviata | Residui fuori dalla notte 20. Guard reviewer dipende da #1910/#1887; deve restare sotto B1 deterministica, policy/offline/Shield, senza allow su errore e con ledger bounded. I limiti #266 non sono risolti dal reviewer. |
| #2124 | rinviata | Residui fuori dalla notte 20. Richiamo Desktop Logbook, non un feature port core. Area esclusa; nessuna UI o consenso implicito derivato dalla review del cap 50 app. |
| #2125 | rinviata | Residui fuori dalla notte 20. Riga Linear TUI dipende da canale #2090 effettivamente attivo; al momento l'activation-held resta in vigore, non mostrare un servizio inesistente. |
| #2127 | rinviata | Residui fuori dalla notte 20. Esclusione revocata il 7 dicembre 2026; import autorizzato per sotto-wave con test dei vincoli. fallback TUI deve usare gli stessi inventari e read scope del runtime, non aggirare un'espansione rifiutata. Notte 6, #488 proposta: TUI invia il testo digitato; espansione nel turno runtime, nessun fallback di lettura raw. Palette usa la capability privata e gli stessi inventari dinamici. Attende revisione. |
| #2129 | rinviata | Residui fuori dalla notte 20. Esclusione revocata il 7 dicembre 2026; import autorizzato per sotto-wave con test dei vincoli. radici dinamiche, alias/junction e directory sign-in richiedono inventari real-time del fork prima di W37.1. Notte 6, #488 proposta: radici e inventari letti al momento, alias canonici e junction, protezione anche delle directory di stato e dopo startup. Attende revisione. |
| #2130 | rinviata | Residui fuori dalla notte 20. Guest archives dipendono da identità guest e W33.4: formati da magic, root reali, entry/depth/bytes/cancel e protezione prima dei reader. Non introdurre guest/file index come dipendenza. |
| #2131 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2132 | rinviata | Residui fuori dalla notte 20. Contenitore w11 da 527 commit/1.492 file: vietato importarlo in blocco. Le sottoserie già adattate e i residui si classificano per PR, non tramite merge generale. |
| #2139 | rinviata | Residui fuori dalla notte 20. Logbook escluso; cap 51a app e nomi oltre 200 UTF-16 restano requisiti di una futura CLI, senza abilitare la cattura. |
| #2143 | rinviata | Residui fuori dalla notte 20. Notte 5: impostazioni/preferenze pure e limiti 50 app/200 unità UTF-16; nessuna cattura, stato, lettura memoria, rete, route, CLI o scheduler. #1909/#2098 restano parziali; #2143 applicata al parser privo di consumer. Notte 6: #479/#480 unite dal proprietario, antenate di main 02e474a61; residui invariati. |
| #2147 | rinviata | Residui fuori dalla notte 20. Help logbook riaperto dalla #475: attende store/CLI di sola lettura coerenti; nessuna cattura disponibile. |
| #2149 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2153 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2154 | chiusa | Perimetro storico già nel fork; limite tecnico non censito per questa riga, equivalenza non riesaminata. |
| #2187 | rinviata | Residui fuori dalla notte 20. Feature Git/mentions ATO-2806 verificata su GitHub; upstream:status attribuisce queste sorgenti al contenitore wave 12 #2290. Necessaria prima di attivare @diff; nessun port in notte 5. Notte 6, #488 proposta: @diff/@log solo via registry decorato e guard Git del fork; log limitato a metadati commit. Rifiuto capture troncata; fix del relativo flag os.git.log. Attende revisione. |

Escluse definitivamente dalla #475, fuori dalla coda (15 identità): #1562, #1563, #1600, #1630, #1672, #1679, #1697, #1702, #1704, #1719, #1733, #1834, #1863, #1926, #2259. Nessuna è riaperta; gli scope esclusi delle PR miste restano esclusi. Le quattro PR analytics #2302/#2304/#2305/#2306 sono inoltre escluse, registrate come nuovi sorgenti e non sommate di nuovo alle 355 identità.
