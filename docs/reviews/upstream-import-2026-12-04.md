# Import upstream del 4 dicembre 2026

Status: current
Owner: docs/reviews/

> Aggiornamento decisionale del 7 dicembre 2026 (notte 5): le precedenti esclusioni di mentions, logbook e imap-mail riportate in questo snapshot storico sono revocate. Restano i prerequisiti tecnici; per lo stato corrente vedi [triage](../user/upstream-2026-11-triage.md) e [ledger notte 5](upstream-import-2026-12-09-ledger.json).

## Confronto riproducibile

Base comune `6d1f14fcd4ae08e592a71fe52f0146c5aa7bab64`, fork `2bee6f256a9818a16e8f1691bf1e330576306608`, upstream `dc5edee2ff7ed38b06fc67c1b40d6e5760e04f0d`. Il riferimento remoto del fork è rimasto fermo. La simulazione combina i branch con merge-tree in oggetti locali. Albero risultante `dd9c7a7585203e296d08151657e957a046c3b11b`.

| Misura | Totale | Identiche | Presenti | Pulite | Conflitti |
|---|---:|---:|---:|---:|---:|
| Main prima | 810 | 116 | 16 | 46 | 632 |
| Main dopo | 810 | 116 | 16 | 46 | 632 |
| Branch proposti insieme | 810 | 119 | 16 | 43 | 632 |

Dopo il checkout della #439, eseguire `npm run --silent upstream:status -- --fork-ref 2bee6f256a9818a16e8f1691bf1e330576306608 --upstream-ref dc5edee2ff7ed38b06fc67c1b40d6e5760e04f0d`. Aggiungere `--format markdown` per le tabelle. Per ripetere la simulazione, combinare nell’ordine le teste sottoindicate con `git merge-tree --write-tree` e usare `git commit-tree` con entrambi i genitori a ogni passo. Le patch identiche sono escluse dalle tabelle per area e PR. Un commit con più aree conta una volta per area.

## Ordine di revisione

- [#439](https://github.com/Edo771977/Atomic-Agent/pull/439), `42bb89de8`. Strumento del fork, inclusa la distinzione tra commit diretti e commit di PR.
- [#440](https://github.com/Edo771977/Atomic-Agent/pull/440), `93728f4bd`. Bump mirato del lockfile, provenienza di una fixture, separazione di test e quattro diagnostiche TypeScript risolte.
- [#441](https://github.com/Edo771977/Atomic-Agent/pull/441), `7eb06e605`. Tre cataloghi TUI corretti e due equivalenze verificate.
- [#442](https://github.com/Edo771977/Atomic-Agent/pull/442), `538ca7312`. Moduli GitHub. Le scadenze di release e il canale di supporto upstream richiedono una decisione separata.
- Questo rapporto chiude la sequenza. I quattro branch partono dallo stesso main e il loro albero combinato è stato costruito senza conflitti. Nessuna dipendenza di esecuzione tra le PR.

## Stima del lavoro residuo

Dei 694 commit senza patch identica, 426 cambierebbero ancora l’albero e non hanno il trailer di provenienza su main. I 252 con un trailer e un delta residuo comprendono port adattati e port parziali. Un trailer prova la provenienza, non l’intera funzionalità. Tra i 426 possono esserci equivalenze senza trailer, refactoring e rilasci upstream intenzionalmente esclusi. La stima operativa del proprietario, circa 400 commit, resta compatibile con queste misure. Non è un conteggio di funzionalità verificate una per una. Nelle PR proposte i nuovi comportamenti sono il bump, il filtro TUI e i moduli contributori; il resto riguarda principalmente test o provenienza.

## In attesa delle PR aperte

**Rettifica del 7 dicembre 2026.** Il vincolo usato in questa ricognizione era errato: le PR del fork #307, #320, #334, #337, #339 e #341, insieme a W5.3 (#351), erano già unite in main il 1 dicembre. Le 115 PR upstream elencate nei perimetri seguenti passano alla valutazione normale, con verifica dei prerequisiti e dei requisiti di sicurezza nel codice. Il quadro di partenza indica 86 PR importate o adattate e 29 da riesaminare; questa rettifica rimuove il vincolo, senza certificare l’equivalenza integrale delle 86. Non ci sono più aree vietate per PR aperte. Restano escluse dalla decisione del proprietario solo `src/imap-mail`, `src/telephony`, `src/mentions` e `src/logbook`, quindi anche upstream #1909. Le tabelle e i conteggi sottostanti conservano la ricognizione storica, non descrivono blocchi attuali.

198 commit distinti toccano almeno un perimetro riservato. Sono elencati gli SHA non equivalenti che toccano almeno un percorso riservato. Un commit può comparire sotto più vincoli. Per #337 la scansione conserva prudenzialmente tutto `src/local-llm/server/`. Le patch identiche non richiedono un pick.

### #307/#320

| PR upstream | Commit riservati |
|---|---|
| 1591 | `f67f29834b` |
| 1630 | `93c6763d3c` |
| 1624 | `fd277ef729`, `460d67063d` |
| 1671 | `0b61319c0d` |
| 1679 | `8707933cd1` |
| 1680 | `e412bbd4d2` |
| 1686 | `5afab0e96a` |
| 1696 | `a835fb1459` |
| 1756 | `fdd2496d55` |
| 1792 | `092dc78105`, `0256d9694f`, `cd7ce7c18a`, `33568e1e71` |
| 1794 | `1bbccd17fb`, `ed7c265321` |
| 1827 | `4e705f3fdc` |
| 1817 | `b718a521fc` |
| 1828 | `84ddbe7a09` |
| 1861 | `a8cb28543c`, `4899f120b5`, `e42ae031ea`, `b09c6199f9`, `bf122e18ae` |
| 1867 | `3f903e95b6` |
| 1877 | `5a30b2b842`, `22df75fc7b` |
| 1886 | `0fe307026b`, `f7ef8ce5e5` |
| 1887 | `ab91cf71f8`, `f1b015b8d5`, `d8df67fa85` |
| 1909 | `dddaf8b998` |
| 1910 | `3c6f31f3c6`, `93f6383b13`, `d16237a298` |
| 1913 | `6955b375c3` |
| 1931 | `b4eb821490` |
| 1933 | `94a783a715` |
| 1945 | `6d70e1a2a0`, `eb284acebf`, `ac0d3d3519`, `8637e392c7`, `053be74638`, `77264e50c7`, `e9bffa718d` |
| 1975 | `6d1f8efa2c`, `2be4c10a85` |
| 1991 | `c1d902c952`, `1d40ecff27`, `aea183ef40`, `83c29d7fab` |
| 2007 | `1c54542d7b`, `3b22aa134d`, `2d55c712fd` |
| 2024 | `08233f0d53`, `2b05cb825c` |
| 2030 | `8828780946` |
| 2132 | `fb1f62050b`, `83d8de5471`, `d491bfda7b`, `181cc26212` |
| 2040 | `bd51ce0096` |
| 2061 | `1124a571ef` |
| 2069 | `7ff6be9b4d`, `09257e2f44`, `e18d5ec4ef`, `0244ec4e80` |
| 2102 | `e7e07ea747` |
| 2072 | `75fce90892`, `d448d776f3` |
| 2105 | `b20a085a6e`, `bcdc339713`, `9133f14bd9`, `a825244f38` |
| 2107 | `d395520cf4`, `508192c532`, `19a161b5e0`, `bec47ada02` |
| 2113 | `b4dbd27189` |
| 2123 | `15d2d3c14a` |

### #334

| PR upstream | Commit riservati |
|---|---|
| 1697 | `30404f00a6` |
| 1720 | `3f15af1564` |
| 1863 | `c94d36cdac`, `0679dedcec`, `8c3bfc0cbd`, `89ff5bc031` |
| 1905 | `0975e32d4f` |
| 1917 | `c77b0e9834` |
| 1925 | `49032acbc3`, `a53ef5dbb6`, `5b8f3a62d3`, `e8762af1e1` |
| 1927 | `bd86234725`, `386d7640d1`, `c359d36693`, `94209f21da` |
| 1963 | `7aea2bde30`, `e9b18e6d0e` |
| 2105 | `b20a085a6e`, `bcdc339713`, `9133f14bd9`, `d3c262b098` |
| 2130 | `8c39587b32`, `6bd4ea4878` |
| 2131 | `50674ade23` |

### #337

| PR upstream | Commit riservati |
|---|---|
| 1710 | `8e2e65b7c3` |
| 1748 | `ba8bf83430` |
| 1781 | `4c1bb6428a`, `0aae3953c1` |
| 1834 | `b664b68d1a`, `aece8392ff`, `8453444edf` |
| 1805 | `a8637cbc31` |
| 1940 | `cc2e401659` |
| 1953 | `26b27a3833` |
| 1954 | `a08bb8a03b`, `575d5f3af1` |
| 2016 | `76ec2f6080`, `a7ad5b5eea` |
| 2036 | `8930d18ac6` |
| 2062 | `ef4e7991bf`, `812599a161`, `a06c9bebd5` |

### #339

| PR upstream | Commit riservati |
|---|---|
| 1613 | `ba9503c8c7`, `76c68ba117` |
| 1623 | `64def78fcb`, `6c6841e3bf` |
| 1680 | `e412bbd4d2` |
| 1691 | `c46b687af0` |
| 1724 | `a7129ad7f2` |
| 1725 | `c2f1195ad0` |
| 1726 | `05640c2943` |
| 1733 | `c7bbe934d3`, `5ec5df7eea` |
| 1744 | `e6170c225d` |
| 1748 | `ba8bf83430` |
| 1769 | `6c05d8aa74`, `8153927f03` |
| 1799 | `bbfdab1670`, `ef40ae46c7` |
| 1806 | `927610dcba` |
| 1833 | `677af90a97` |
| 1837 | `b46f1c2c75` |
| 1849 | `218eec01e1` |
| 1854 | `e197b0cd76` |
| 1855 | `d419bd3b40`, `2d5319db54` |
| 1861 | `a8cb28543c` |
| 1862 | `26c82e3cea` |
| 1863 | `c94d36cdac` |
| 1901 | `0e311f85e1` |
| 1940 | `cc2e401659` |
| 1947 | `613b1f7ec6` |
| 1973 | `653152be67` |
| 1981 | `0db8f30dee`, `76e4b016e3` |
| 1992 | `4d34e1e492`, `957c468ed4`, `4ba9fcd432` |
| 2013 | `29fc501805` |
| 2054 | `5b9ed05dcc` |
| 2063 | `038bd89255` |
| 2081 | `06b5c6b59f` |

### #341

| PR upstream | Commit riservati |
|---|---|
| 1570 | `3178384456` |
| 1661 | `d093ba6a44`, `374fc05f57`, `6edc49563e` |
| 1595 | `550dcfb3b2` |
| 1604 | `32445981f6` |
| 1606 | `5635a685a6`, `e3bece0951` |
| 1638 | `0589969197` |
| 1639 | `348ae04fdf`, `ed2c6903b3` |
| 1694 | `3329b419f3` |
| 1715 | `061d019cc7` |
| 1722 | `69dc95c374` |
| 1642 | `a45ab29865` |
| 1744 | `e6170c225d`, `cdde50b279` |
| 1771 | `8c3ba5d8fa` |
| 1816 | `52a5b28d09` |
| 1819 | `743c53a9c0` |
| 1825 | `78e4421a27` |
| 1829 | `27feba858a`, `120028a283`, `38b53193d0` |
| 1831 | `e29f02a9dd` |
| 1863 | `dffbe11150` |
| 1868 | `ace8e9d276` |
| 1911 | `567c0e6288`, `5d51a2ba50` |
| 1935 | `ca17fdb5e1` |
| 1936 | `f817110e93` |
| 1939 | `a010427229` |
| 1983 | `ccd57f393e` |
| 1961 | `54811a2b60` |
| 1969 | `51e9f5b31f` |
| 1988 | `07d83f6f47`, `25461c1941` |
| 1992 | `957c468ed4` |
| 2132 | `9c1dbc7318`, `a0f223e45d` |
| 2001 | `f200d2482e`, `b953003b1b`, `3f9e5f0f02` |
| 2013 | `29fc501805` |
| 2051 | `68c51f77e3` |
| 2054 | `5b9ed05dcc` |

## Da decidere

- **imap-mail**. PR con percorsi o riferimenti pertinenti: 1719. Tra i file esterni: `src/runtime/composition/runtime-imap-trigger.ts`, `src/atomic-mail/README.md`, `src/config/README.md`, `src/config/imap-trigger-config.ts`, `src/config/webhook-config.ts`. Protocollo e credenziali, storage dei messaggi, attivazione dei trigger e ciclo di vita della sessione. Stima di adattamento e test: 4–7 giorni di una persona.
- **telephony**. PR con percorsi o riferimenti pertinenti: 1704. Il commit della prima slice tocca solo src/telephony. La configurazione è letta da ambiente o .env; upstream non registra ancora strumenti né pannelli TUI. Un eventuale collegamento al runtime richiede consenso per chiamata e gestione delle credenziali e dei costi. Stima di adattamento e test: 5–10 giorni di una persona.
- **mentions**. PR con percorsi o riferimenti pertinenti: 2031, 2078, 2127, 2129. Tra i file esterni: `src/tui/file-mentions/README.md`, `src/runtime/composition/runtime-mentions.ts`, `src/tui/file-mentions/mention-sender.ts`, `src/tui/tui-command.ts`, `src/http/README.md`. Risoluzione risorse, letture locali, ambiti degli utenti e inserimento nel prompt. Stima di adattamento e test: 3–6 giorni di una persona.
- **logbook**. PR con percorsi o riferimenti pertinenti: 1909, 1936, 2044, 2098, 2124, 2139, 2143, 2147. Tra i file esterni: `src/cli/logbook-command.ts`, `src/cli/README.md`, `src/runtime/bootstrap.ts`, `src/runtime/composition/runtime-logbook.ts`, `src/cli/index.ts`. Raccolta e conservazione dei dati locali, impostazioni, limiti ed esclusioni per piattaforma. Stima di adattamento e test: 5–10 giorni di una persona.

## Rinviate e riconciliazione per PR

Una riga riunisce i commit non identici di ogni PR. Le triplette indicano presenti/puliti/conflitti su main e nell’albero proposto. Il vincolo di percorso prevale su un risultato meccanicamente pulito. Per ogni PR rimasta in coda, il file è il primo conflitto rappresentativo o il primo file toccato. Le note di triage sono estratti storici della relativa riga. I dettagli completi dei percorsi sono nel JSON riproducibile della #439. Le decisioni pregresse sono nel [triage](../user/upstream-2026-11-triage.md).

| Upstream | Main | Simulazione | Decisione e punto di ripresa |
|---|---:|---:|---|
| 1540 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Già nel fork in #24: tre trailer -x; due patch equivalenti anche per git cherry. Il merge upstream cambia solo README, mentre la catena storica tocca cinque file. Non ripetere…. `README.md` |
| 1560 | 0/0/1 | 0/0/1 | Importato o adattato in #193. `src/runtime/composition/runtime-turn-service.test.ts` |
| 1561 | 0/0/1 | 0/0/1 | Importato o adattato in #193. `src/llm/run-mode/resolve-run-mode.ts` |
| 1562 | 0/0/1 | 0/0/1 | B7b3 rinviata: il candidato avvia /props senza admission provider/egress/offline, segue redirect e non limita risposta o label. Nessun codice di produzione. Prove. `src/llm/run-mode/resolve-run-mode.ts` |
| 1563 | 0/1/0 | 0/1/0 | B7b3 rinviata insieme a #1562: il blocco della scelta TUI dipende dal probe e dalla classificazione sicura del server. Prove. `src/tui/chat-orchestrator.ts` |
| 1566 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato o adattato in #202. `src/llm/fallback/should-advance.test.ts` |
| 1569 | 0/1/1 | 0/1/1 | il percorso approvazioni del fork chiama già flushHeaders; valutare gli altri endpoint separatamente. Rinviata in #236: il broker del secondo genitore non associa le domande a una sessione e le trasmette a tutti i presenter; una superficie interactive connessa non scade. Prima…. `src/cli/serve-command.ts` |
| 1570 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. W16.2 candidata parziale: versioni testuali dell'ultima domanda in SQLite con limiti per byte, nascita/revisione, lock e privacy. Le branche profonde o con strumenti restano r…. `src/http/route-rollback-last-turn.ts` |
| 1573 | 0/1/2 | 0/1/2 | Rinviata in #263: la selezione per nome accetta origini estranee sotto il marchio Monid. Prove. `src/integrations/index.ts` |
| 1574 | 2/0/2 | 2/0/2 | 4/4 con provenienza o albero invariato. Importato o adattato in #191. `docs/user/settings-reference.md` |
| 1576 | 0/1/1 | 0/1/1 | B7a4: ancora rinviata; due prove mostrano consenso persistito e config modificata da un child. Admin/owner non provano la persona con chiave ereditata (#235). Nessun codice di…. `src/tui/append-local-question/README.md` |
| 1577 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #228. Conservati perAccountEndpoint di Lemonade e hint sul porto 8000; test aggiunto. `src/tui/README.md` |
| 1578 | 0/0/2 | 0/0/2 | Rinviata in #261: token OAuth leggibili e cancellabili dai child, fuori dagli inventari protetti. Prove. `src/llm/provider/subscription-oauth/chatgpt-codex.test.ts` |
| 1579 | 0/0/1 | 0/0/1 | Rinviata in #261: token OAuth leggibili e cancellabili dai child, fuori dagli inventari protetti. Prove. `src/cli/index.ts` |
| 1588 | 1/0/1 | 1/0/1 | 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #229. `src/prompt/answer-style.test.ts` |
| 1589 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato o adattato in #188. `src/runtime/bootstrap.ts` |
| 1591 | 0/0/1 | 0/0/1 | riservati: #307/#320. 1/1 con provenienza o albero invariato. Importato o adattato in #202. `src/tools/verify/run-page-kind.ts` |
| 1595 | 0/0/2 | 0/0/2 | riservati: #341. 2/2 con provenienza o albero invariato. Importato o adattato in #194. `src/runtime/composition/runtime-session-services.ts` |
| 1598 | 0/1/0 | 0/0/0 | #440, vedi perimetro del lotto. Valutare. `scripts/bump-version.test.ts` |
| 1600 | 0/0/1 | 0/0/1 | Valutare. `src/runtime/runtime-contract.ts` |
| 1602 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. In PR (W40.2a, #233): 4d2d61d98b e 67d7320ae con -x; decode distinto dal tempo richiesta, reset per turno e soli worker attribuibili. Sette rilievi della prima review conferma…. `src/tools/fusion/README.md` |
| 1604 | 0/0/2 | 0/0/2 | riservati: #341. 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #228. `src/tui/session-rail/README.md` |
| 1606 | 0/0/3 | 0/0/3 | riservati: #341. Rinviata (C2b, #233): endpoint fuori dalla policy provider/host, richieste in offline, testo senza Privacy Shield e credenziali non validate o riflesse nei log. Esaminati anch…. `src/runtime/composition/runtime-next-step.ts` |
| 1609 | 0/0/3 | 0/0/3 | Rinviato: il proxy deve conservare egress per cartella e controlli IP (fork-differences). `docs/user/settings-reference.md` |
| 1610 | 2/0/0 | 2/0/0 | 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #225. `src/tui/signal-escalation.test.ts` |
| 1611 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #225. Nota conhost nel JSDoc sorgente e riferimenti rigenerati. `docs/user/settings-reference.md` |
| 1612 | 0/1/0 | 0/1/0 | 1/1 con provenienza o albero invariato. Importato o adattato in #198. `src/config/env-settings.ts` |
| 1613 | 1/0/1 | 1/0/1 | riservati: #339. 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #223. Framing SSE del fork conservato. `src/agent/step-executor.test.ts` |
| 1615 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Proposta W40.1: S ed97e46bb3d0f25e097e88fdd5f92a49851f8c29 con -x dopo #372; ownership client, cancel queued locale, errori chiusi, budget finiti e test sul sidecar reale. Nes…. `sdk/typescript/README.md` |
| 1616 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato o adattato in #188. `src/analytics/README.md` |
| 1618 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #239. Eccezione autorizzata per sole risorse statiche pubbliche fisse: Public read nella matrice, no-store e CSP, nessun service worker, nessun…. `src/http/route-panel.test.ts` |
| 1622 | 0/1/1 | 0/1/1 | Valutare. `src/analytics/analytics-client.test.ts` |
| 1623 | 0/1/3 | 0/1/3 | riservati: #339. Importare per serie. `src/agent/step/step-commit.ts` |
| 1624 | 0/1/2 | 0/1/2 | riservati: #307/#320. Rinviata in #235: prova avversariale sul secondo genitore dei merge originali e gate fixes: un figlio ATOMIC_AGENT_TOOL_CHILD con chiave ereditata salva una regola (201). Il b…. `src/approval/README.md` |
| 1630 | 0/0/7 | 0/0/7 | riservati: #307/#320. 1/7 con provenienza o albero invariato. Rinviata di nuovo in #276 (B6b): il client forza network:true anche senza consenso e in offline; mancano host consentiti applicati al processo e inventari protetti del fork. S…. `src/sandbox/os-sandbox.test.ts` |
| 1633 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #238. Scope chat, chiave obbligatoria, visibilita e vincoli di egress prima e dopo la risposta; test su incognito, storia e prefisso stabile, P…. `src/http/route-side-question.test.ts` |
| 1636 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. In preparazione locale W40.2b (#233), dopo #367: S 446f859b3 con -x; stima advisory per membro/modello, unknown esplicito, long-context per richiesta ipotetica e carried esclu…. `src/tools/fusion/README.md` |
| 1637 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. Importare per serie. `src/tools/fusion/README.md` |
| 1638 | 0/0/3 | 0/0/3 | riservati: #341. Rinviata in #254 (B3): tasks/get aggira la visibilita delle chat e lo scollegamento ferma solo il polling, non il task; sei prove isolate falliscono. Prima servono scope per m…. `src/cli/index.ts` |
| 1639 | 0/1/1 | 0/1/1 | riservati: #341. Rinviata in #272 (B6a): fiducia CLI senza conferma TUI o hash; child registra plugin e sostituisce shim, codice mutato eseguito senza riconferma. Nessun codice importato. Prov…. `assets/hermes-plugin-bridge/hermes_mcp_shim.py` |
| 1642 | 0/0/1 | 0/0/1 | riservati: #341. Rinviata (C3b, #233), dipende da C3a: archivi senza limiti, scope perso al salvataggio, memoria disabilitata ignorata, chiave ereditata e ownership dei job non protette; manca…. `src/import/user-facts/import-facts-model.test.ts` |
| 1643 | 0/0/1 | 0/0/1 | Gia equivalente su main: cap 16 e frase senza em dash; conservata la descrizione estesa del fork. `src/llm/run-mode/run-mode-degradation.ts` |
| 1646 | 0/0/3 | 0/0/3 | Rinviata in #255 (B3): ACP avvia il runtime anche con ATOMIC_AGENT_TOOL_CHILD=1 e attribuisce approvazioni worker non correlate alla sola chat occupata; upstream permette gran…. `src/cli/README.md` |
| 1647 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. Importato o adattato in #200. `README.md` |
| 1649 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato o adattato in #197. `docs/user/settings-reference.md` |
| 1652 | 0/0/3 | 0/0/3 | 3/3 con provenienza o albero invariato. Importato con cherry-pick -x in #224. Preservati gate di fiducia, vincoli, lesson gate e richiesta completa del worker. `src/tools/fusion/README.md` |
| 1659 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W41.2 importata** con -x: 42 stringhe en/ru dell’onboarding, risolte per istanza TUI. `docs/user/settings-reference.md` |
| 1660 | 1/1/0 | 1/1/0 | #441, port o equivalenza documentata. 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #225. `src/tui/chat/splash-fit.test.ts` |
| 1661 | 0/2/2 | 0/2/2 | riservati: #341. Rinviata (C3c, #233), dipende da C3a/C3b: selezione iniziale di tutti i fatti e Invio salva anche quelli mai mostrati. Nessun codice di produzione importato. Prove e riapertur…. `src/http/route-capabilities.ts` |
| 1662 | 0/0/1 | 0/0/1 | Gia equivalente su main: tutte le 71 chiavi completate da upstream hanno gia una descrizione non vuota nella tabella generata del fork; preservate le formulazioni del fork. `docs/user/settings-reference.md` |
| 1667 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #225. Eventi del fork conservati; fixture completata con batchIndex e batchSize. `src/tui/agent-event-reducer.test.ts` |
| 1670 | 0/1/0 | 0/1/0 | Rinviata (C3d, #233) per dipendenza da C3a/C3b/C3c: il testo rimanda al passo dei fatti assente. I controlli confermano che la schermata e solo informativa e non avvia import.…. `src/tui/onboarding/onboarding-import-chat-export-hint.test.tsx` |
| 1671 | 0/0/2 | 0/0/2 | riservati: #307/#320. Rinviata in #260: child legge e cancella chiavi; serve un confine operatore non concedibile. Prove. `src/cli/README.md` |
| 1672 | 0/0/1 | 0/0/1 | Rinviata in #268 (B5b): nuovi script di installazione Baileys/protobufjs; testo senza cornice e auth/QR fuori dagli inventari protetti. Nessun codice o dipendenza importato. P…. `package-lock.json` |
| 1673 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Port in questa PR, da rivedere e verificare in CI: nessun grant, configurazione o ruolo nuovo. #351 e budget letture effettive conservati. Prove. `AGENTS.md` |
| 1675 | 0/1/2 | 0/1/2 | Importare per serie. `src/tools/os/screen/screen-capture-win-linux.test.ts` |
| 1678 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #225. Conferme /learn del fork conservate; test aggiunto. `src/tui/chat-orchestrator.ts` |
| 1679 | 0/1/2 | 0/1/2 | riservati: #307/#320. Importare per serie. `src/tools/browser/background-browser.test.ts` |
| 1680 | 0/0/3 | 0/0/3 | riservati: #307/#320, #339. Importare per serie. `src/tools/tool-contract-conformance.test.ts` |
| 1681 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #227. Offline prevale anche su force; test di regressione aggiunto. `src/local-llm/core/core-contract.test.ts` |
| 1686 | 0/0/2 | 0/0/2 | riservati: #307/#320. 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #246; fail-closed locale e child protetti; seconda revisione: bootstrap child con intersezione locale/cache e snapshot obbligatori anche tra ge…. `AGENTS.md` |
| 1687 | 0/0/1 | 0/0/1 | Rinviata in #262: account leggibili dal child e cambio account che modifica il prefisso stabile. Prove. `src/cli/index.ts` |
| 1688 | 0/1/1 | 0/1/1 | Rinviata in #262: account leggibili dal child e cambio account che modifica il prefisso stabile. Prove. `src/tui/integrations/integrations-orchestrator-composio.test.ts` |
| 1689 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. Importato o adattato in #206. `src/llm/README.md` |
| 1691 | 0/0/3 | 0/0/3 | riservati: #339. Importare per serie. `src/tools/tool-contract-conformance.test.ts` |
| 1692 | 1/0/0 | 1/0/0 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #227. Test aggiunto sul seam Core load overrides esistente. `src/local-llm/catalog/README.md` |
| 1694 | 0/0/5 | 0/0/5 | riservati: #341. Importare per serie. `src/cli/setup-command.ts` |
| 1695 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato o adattato in #206. `src/http/README.md` |
| 1696 | 0/0/2 | 0/0/2 | riservati: #307/#320. 2/2 con provenienza o albero invariato. Importato o adattato in #201. `docs/user/settings-reference.md` |
| 1697 | 0/0/4 | 0/0/4 | riservati: #334. Rinviata (C4a, #233): stato e input protetti indicizzati, segreti in SQLite/embedding, scope della chat e ownership assenti, root sostituibile con junction, limiti incompleti …. `src/agent/tool-resource-class.ts` |
| 1700 | 0/0/1 | 0/0/1 | Rinviata (C4b, #233), dipende da C4a: loader nativo senza percorso fidato fissato; reranker LAN senza policy e mascheramento. Fallback e blocco offline verificati; nessuna dip…. `src/runtime/composition/README.md` |
| 1702 | 0/1/1 | 0/1/1 | Rinviata in #267 (B5a) con #1719: identita ambigua e auto-start senza prova della persona; nessun commit importato. Prove. `src/config/email-trigger-config.ts` |
| 1703 | 0/1/0 | 0/1/0 | Valutare. `.github/workflows/release.yml` |
| 1704 | 0/1/0 | 0/1/0 | decisione: telephony. Rinviata in #269 (B5c): solo client uscente, senza gate per chiamata/offline/child; errore puo esporre Basic codificato. Mancano ingresso e verifica firma. Nessun codice impor…. `src/telephony/README.md` |
| 1705 | 0/0/1 | 0/0/1 | Rinviata in #253 (B3): le sessioni MCP non sono legate al token e la scadenza viene controllata solo durante initialize; prove isolate riproducono riuso owner-to-member e acce…. `src/http/README.md` |
| 1707 | 0/0/8 | 0/0/8 | Rinviata in #261: token OAuth leggibili e cancellabili dai child, fuori dagli inventari protetti. Prove. `src/config/llm-config.ts` |
| 1708 | 0/1/1 | 0/1/1 | B7a1: ancora rinviata; prove del restore upstream falliscono su scope e stato del merge; la rotta reale ripristina anche con memory.notes.enabled=false. Manca inoltre una deci…. `src/http/README.md` |
| 1709 | 1/0/2 | 1/0/2 | #440, vedi perimetro del lotto. 3/3 con provenienza o albero invariato. Importato con cherry-pick -x in #225. Conservati project_gate e campi di progresso del fork. `docs/user/settings-reference.md` |
| 1710 | 0/0/1 | 0/0/1 | riservati: #337. 1/1 con provenienza o albero invariato. Importato o adattato in #190. `README.md` |
| 1712 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #239. Scope read; nessuna identita del bot, id utente, contenuto o errore grezzo; risposta no-store e test sui quattro ruoli. Revisione B2: cha…. `src/http/README.md` |
| 1713 | 1/0/0 | 1/0/0 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in #231. Guard del fork conservati. `src/tools/os/pptx/pptx-spec.test.ts` |
| 1714 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. B7b1: importati gzip e redirect con DNS verificato e consenso per hop; JavaScript rinviato: mancano controlli per tutte le subrequest e un limite di memoria. Prove. `src/tools/os/index.ts` |
| 1715 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. B7a2: importata con -x; conferma TUI esplicita per incognito, runtimeKnownSecrets per testo e nomi file, creazione esclusiva salvo --force, visibilità HTTP conservata e PDF in…. `src/cli/export-command.ts` |
| 1716 | 0/0/2 | 0/0/2 | Importato o adattato in #196. `src/http/README.md` |
| 1719 | 0/0/4 | 0/0/4 | decisione: imap-mail. Rinviata in #267 (B5a): From duplicati, Sender/Reply-To discordanti e trustFromHeader avviano task; resolver credenziali accessibile ai child. Catena completa con #1702, nessu…. `src/atomic-mail/README.md` |
| 1720 | 2/0/2 | 2/0/2 | riservati: #334. 4/4 con provenienza o albero invariato. Importato con cherry-pick -x in #231. Guard del fork conservati; test aggiunto sul read taint delle immagini Word. `src/prompt/compact-tool-forms.ts` |
| 1722 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. Importata (C1a, #233), cherry-pick -x 69dc95c37: profondita dei worker con richiesta originale e policy provider/egress/host del fork preservate. Prove. `src/session/fusion-worker-session.test.ts` |
| 1723 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato o adattato in #192. `src/agent/agent-loop.test.ts` |
| 1724 | 0/0/2 | 0/0/2 | riservati: #339. 2/2 con provenienza o albero invariato. B7b2: importati 533195f1e e a7129ad7f; risoluzione prima dei gate, ambiguità rifiutata anche nelle scorciatoie, filtri e B1 preservati. Prove. `src/agent/agent-loop-unknown-tool.test.ts` |
| 1725 | 0/0/1 | 0/0/1 | riservati: #339. 1/1 con provenienza o albero invariato. Importato o adattato in #192. `src/agent/docs/recovery.md` |
| 1726 | 0/0/1 | 0/0/1 | riservati: #339. 1/1 con provenienza o albero invariato. Importato o adattato in #192. `src/agent/step/step-inference-tool-schema-budget.test.ts` |
| 1727 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. B7a3: importati i due commit con -x; codici limitati a elenco chiuso oltre alle parole strutturali dei percorsi. Sentinelle su tag/envelope e controlli offline, opt-out e inco…. `src/error-reporting/README.md` |
| 1728 | 0/0/4 | 0/0/4 | 3/4 con provenienza o albero invariato. Importata (C1b, #233), catena di 3 cherry-pick -x: core condiviso con guard del fork preservati, origine subagent esclusa anche dalla formazione esperienze. Prove. `src/llm/run-mode/README.md` |
| 1729 | 0/0/3 | 0/0/3 | 3/3 con provenienza o albero invariato. Importato con cherry-pick -x in #224. Preservati journal/receipts, cap e contabilità; test aggiunto sugli stop incapsulati. `src/error-reporting/error-reporter.ts` |
| 1730 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. Importato con cherry-pick -x in #223. `src/error-reporting/README.md` |
| 1732 | 0/0/4 | 0/0/4 | 4/4 con provenienza o albero invariato. Importata (C1d, #233), 2 cherry-pick -x: rilettura config.json e fiducia progetto preservate. Anche gli errori di parsing riservano il basename; tools vuoto nei plugin viene r…. `src/config/agent-profiles-schema.test.ts` |
| 1733 | 0/2/13 | 0/2/13 | riservati: #339. Rinviata (C1e, #233): catena completa di 15 commit verificata; cloud senza prezzo fuori dal tetto di spesa e conteggi figli di turni attivi espulsi dal registro. Nessun codice…. `src/tools/fusion/worker-tool-policy.test.ts` |
| 1740 | 0/0/5 | 0/0/5 | 1/5 con provenienza o albero invariato. `src/config/tui-config.test.ts` |
| 1742 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. GiÃ importata in #230: trailer; conservati tunnel firmato, requiresSecret e ammissione del fork. `src/http/README.md` |
| 1743 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. GiÃ importata in #223: trailer; conservare service tier e proiezioni del fork. `src/llm/provider/openai/openai-native-messages.test.ts` |
| 1744 | 1/0/1 | 1/0/1 | riservati: #339, #341. 2/2 con provenienza o albero invariato. Entrambi i commit hanno trailer in #223 (5212f9114230106c71e4102527d2087166510f72); adattati mantenendo TOOL_RESULT_STATUS e trasporti del fork. `src/llm/provider/gemini/gemini-thought-signature.test.ts` |
| 1745 | 0/1/2 | 0/1/2 | B7b, seguito di #1562/#1563 e ato-1559: non aprire una serie concorrente. Importabile quando /props autenticato usa provider/host/egress/offline del fork, LAN resta remota e m…. `src/llm/run-mode/README.md` |
| 1746 | 0/1/3 | 0/1/3 | 2/4 con provenienza o albero invariato. Due trailer in #222; gli altri due sono adattamenti giÃ presenti: storedProviderFileEntry legge il file senza chiavi ambientali risolte e storedEntryAtBaseUrl rivaluta la dest…. `src/config/resolve-llm-api-key.test.ts` |
| 1748 | 0/0/1 | 0/0/1 | riservati: #337, #339. 1/1 con provenienza o albero invariato. Due trailer in #277 via #278; l'ultimo è anche patch-equivalente. Adattamenti managed-only e tetto 90 s in #280; non sostituirli con il ramo upstream. `src/agent/docs/recovery.md` |
| 1750 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. GiÃ importata in #227: trailer; preservare Ask the operator. `src/cli/skill.test.ts` |
| 1756 | 0/0/3 | 0/0/3 | riservati: #307/#320. Coordinare con C1, insieme a #1867. Prima servono paritÃ B1 a livelli 1-5, taint e deny invariati, grant limitato al turno e nessun comando/check implicito autorizzato da una …. `src/tools/fusion/fusion-delegate.ts` |
| 1757 | 0/0/2 | 0/0/2 | Coordinare con C1: filtrare eventi per chat/token, mascherare credenziali prima di SSE/AG-UI/TUI e mantenere i campi e l'attribuzione worker del fork. Il breve deve essere lim…. `src/tools/fusion/fusion-delegate.ts` |
| 1759 | 0/0/3 | 0/0/3 | 3/3 con provenienza o albero invariato. W34.1 porta i tre S con -x. Report locale per progetto e conteggi dei tentativi, anche falliti. La proiezione SSE dei percorsi resta parziale per assenza di una ricevuta Fusio…. `src/http/openai-chat-completions.ts` |
| 1761 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. W2.1: tre cherry-pick -x insieme dopo C1; quit distinto da Stop anche durante unwinding, task recovery e ownership del fork conservati. Prove. `src/cli/serve-command.ts` |
| 1766 | 0/1/0 | 0/1/0 | Riservata a C1 con #1774/#1824. Pubblicare i testi solo quando i profili sono realmente abilitati e possono solo restringere i permessi; il test plugin non prova l'ereditariet…. `src/agent-profiles/README.md` |
| 1769 | 0/1/1 | 0/1/1 | riservati: #339. W19 con #1792, prima di #1861: mantenere array root, accordo parser/schema/native e controlli di ownership dei job anche per le forme senza cmd. Non aumentare i limiti di disp…. `src/llm/grammar/build-grammar.test.ts` |
| 1771 | 0/0/3 | 0/0/3 | riservati: #341. 3/3 con provenienza o albero invariato. **W16.1 portata per revisione indipendente**, cinque S con -x (riconciliazione e test). W16: lettura vincolata a sessionId autentico, scope/taint e visibilitÃ invariati, budge…. `src/agent/tool-resource-class.ts` |
| 1772 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. **Importata W17** in #324 con c03d7be7 e aa1f514e, ciascuno con cherry-pick -x. Files-only sotto il lock del turno, conservando chat, checkpoint, planHash/transcriptRev, skip,…. `src/http/README.md` |
| 1773 | 0/0/1 | 0/0/1 | B7b con #1745: distinguere URL effettivo managed/esterno senza nuovi probe diretti; test su alias, LAN, scelta per turno e attribuzione nelle ricevute. `src/llm/run-mode/resolve-run-mode.ts` |
| 1774 | 0/0/1 | 0/0/1 | C1 con #1766/#1824: file/config/plugin hanno fiducia verificata; profilo e modello possono solo restringere policy B1, tool, provider e cartelle del turno padre, mai ripristin…. `src/agent-profiles/README.md` |
| 1775 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W31.1: port del fingerprint con vocabolario chiuso per reason nel raggruppamento e nel tag; mantenere vocabolari chiusi di #274/#280, nessun valore del fornitore nei tag e zer…. `src/error-reporting/README.md` |
| 1777 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in W3.1; cause OS a vocabolario chiuso, deadline separata, frasi fisse senza stderr/message/cause del processo. Architettura e porta esplicite; li…. `src/local-llm/core/core-errors.ts` |
| 1778 | 1/0/0 | 1/0/0 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in W3.2: attesa dei byte reali su disco e gate del projector, conservando fixture e asserzioni del fork. La catena #1913 rimuove il proprio duplic…. `src/local-llm/downloads/download-worker.test.ts` |
| 1779 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W29.1 portata con -x**. Solo CLI Council con selezioni e giudice espliciti, consenso operatore, budget condiviso prima di ogni invio, policy cartella/host/offline e Privacy …. `src/cli/models-command.ts` |
| 1780 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **Importata W11.1** in #309 con 74396137 (-x): ownerless recenti eliminati; owner vivo/illeggibile conservato senza modifiche. Transazione, retry/idempotenza, Fusion/spill e r…. `src/runtime/incognito-sessions.test.ts` |
| 1781 | 0/0/3 | 0/0/3 | riservati: #337. 3/3 con provenienza o albero invariato. W26: opt-in, provenienza del binario Core e supporto piattaforma verificati; niente cambio automatico di provider/egress, conservare opzioni e limiti managed del fork. Test de…. `docs/user/settings-reference.md` |
| 1784 | 0/0/1 | 0/0/1 | W24, dopo C4a/C4b: corregge costo e ripetizione della scansione, non loader nativo, ownership, read scope o mascheramento del rinvio #290. Richiedere provenienza dell'estensio…. `src/tools/files/README.md` |
| 1785 | 0/0/1 | 0/0/1 | W23, dopo C4a: migliora file cap e disponibilitÃ ; non risolve stato/input protetti, root sostituita, scope, segreti, profonditÃ e byte globali. Pretendere stato stale/partial…. `src/tools/files/README.md` |
| 1787 | 0/0/1 | 0/0/1 | W24 con #1784: pin di dipendenza e test CI non fissano il percorso caricato a runtime. Prima risolvere il loader del rinvio #290, audit del lock e delle piattaforme native, fa…. `scripts/bundle-sea.ts` |
| 1792 | 0/2/3 | 0/2/3 | riservati: #307/#320. W19 dopo la grammatica #1769: stessa autorizzazione del comando, job del solo turno/sessione, output limitato, regex/lavoro limitati e stop dell'albero. Non deve trasformare u…. `src/sandbox/command-job.ts` |
| 1793 | 0/0/1 | 0/0/1 | W12: rispettare modello fissato, prezzo/budget e projects.constraints su ogni salto; niente consenso persistente da child (#275) o endpoint separato non protetto (#283). LAN r…. `src/config/llm-config.ts` |
| 1794 | 0/0/2 | 0/0/2 | riservati: #307/#320. 2/2 con provenienza o albero invariato. W5.1a in #307, correzione finale di regressioni: nessun salto della provenienza per letture di file/ambiente; origine più argomenti dello stesso comando. q4b 40/40 one-shot; s…. `src/cli/README.md` |
| 1796 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. **W15.1 importato**: tre cherry-pick separati; token nominato dedicato, limitato alle sei rotte compatibili e legato al PID/start time di launch e al serve destinatario, revoc…. `src/cli/README.md` |
| 1798 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in W3.1: Core con diffusion caricato resta attivo; rilascio lease, shutdown dopo unload/404 e cleanup dopo morte verificati con processi temporane…. `src/local-llm/core/core-idle.ts` |
| 1799 | 0/0/2 | 0/0/2 | riservati: #339. 2/2 con provenienza o albero invariato. W4.1 importata in #305 con quattro trailer -x per #1799/#1805: prima richiesta senza credenziali quando engine gone, nessun refresh/retry sul 401, errore fisso senza body/caus…. `src/agent/docs/recovery.md` |
| 1800 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. W31, prerequisito di W31.5b: portati i quattro S con trailer. Le eccezioni fatali e gli errori degli strumenti continuano a essere segnalati. Requisito: applicare solo la sopp…. `src/error-reporting/README.md` |
| 1804 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. W8.1 importata con due cherry-pick -x adattati: fonti locali nelle bozze, conferma TUI/hash/scope/incognito di #201 invariati; detector condiviso e runtimeKnownSecrets prima d…. `src/config/docs/user-defaults.md` |
| 1805 | 0/0/2 | 0/0/2 | riservati: #337. 2/2 con provenienza o albero invariato. W4.1 importata in #305: record awaitingExit fino alla fine reale, attesa sotto lock prima di aprire Core, nessun orphan recovery o key refresh prematuro; ownership e marcatore…. `src/local-llm/core/core-pending-exit.test.ts` |
| 1806 | 0/0/1 | 0/0/1 | riservati: #339. 1/1 con provenienza o albero invariato. Port parziale W31 dopo B7b2: risoluzione canonica del fork, fonte chiusa sullo streak e tag senza nome o fingerprint nuovo. MCP resta irrisolto senza inferire server/tool dal …. `src/agent/policies/unregistered-tool-source.ts` |
| 1807 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W18.1 importata in #364, merge normale 0cdfefb8f: entrambi gli S con -x, review indipendenti e CI confermate. Budget post-layout/cancel e writer/input/read/taint del fork cons…. `src/tools/os/README.md` |
| 1810 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. W8.2 porta due S con -x dopo la base #412. Gli indicatori si applicano anche al prompt con i valori predefiniti. Prove. `src/recipes/README.md` |
| 1816 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. W15.2 importata in #336 con -x dopo W15.1/W4.2/C1: prenotazione ownership atomica e visibilita ricontrollata sotto lock prima del transcript; runtime.runTurn, rifiuto child e …. `src/cli/run-agent-headless.test.ts` |
| 1817 | 0/0/2 | 0/0/2 | riservati: #307/#320. 2/2 con provenienza o albero invariato. W6: parte PID giÃ adattata in #198, non sovrascriverla. Verificare socket filesystem/abstract e permessi su Linux reale; preservare loopback macOS e protezioni stato del fork.…. `docs/user/settings-reference.md` |
| 1819 | 0/0/1 | 0/0/1 | riservati: #341. C1: migliora il test di identitÃ ma non dimostra ereditarietÃ dei permessi. Limiti di profonditÃ /figli/spesa sull'albero, turno padre autentico e policy più restrittiva obbl…. `src/runtime/composition/runtime-tool-catalog.ts` |
| 1820 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W21: mantenere visibilitÃ , incognito, folder constraints, taint e scope nel clone; nessun contenuto privato in topic pubblici, nessuna copia di grant/consensi operatore o avv…. `src/channels/channel-fork.ts` |
| 1821 | 0/1/0 | 0/1/0 | Rinviata: la descrizione promette un host bridge non dimostrato nel fork. W18.2a A (#2081, sola diagnostica canvas) la precede perché tecnicamente indipendente. Nessun testo d…. `src/prompt/default-tool-descriptors-b.ts` |
| 1824 | 0/0/1 | 0/0/1 | C1 con #1774: validare precedenze, fiducia, allowlist che restringe e modello ammesso dal padre; nessuna refactor che aggiri i gate worker/journal del fork. `src/tools/fusion/README.md` |
| 1825 | 0/0/1 | 0/0/1 | riservati: #341. W9: leggere solo file ammessi con budget/read scope, mantenere fiducia e revisione del progetto; regole di contenuto non possono allentare B1 né mutare il prefisso stabile tr…. `src/runtime/project-instruction-files.ts` |
| 1826 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W31.2: port con trailer. Le informazioni sulla porta e sul motore sono categorie chiuse. Restano i controlli offline/opt-out/incognito e il trattamento di start_pending del fo…. `src/error-reporting/README.md` |
| 1827 | 0/0/2 | 0/0/2 | riservati: #307/#320. W6 dopo #1817: paritÃ Safe Mode spento, cache/antenati non sostituibili e casi macOS/Linux/Windows espliciti. Escludere il pezzo MCP finché B6b non applica consenso rete/host…. `docs/user/settings-reference.md` |
| 1828 | 0/0/1 | 0/0/1 | riservati: #307/#320. 1/1 con provenienza o albero invariato. W7: recuperare prima dei normali guard, poi B1, approvazioni, read scope ed egress sulla forma effettiva; mantenere i limiti sintattici #266 e test negativi senza eseguire fix…. `src/tools/os/shell/README.md` |
| 1829 | 0/0/3 | 0/0/3 | riservati: #341. 3/3 con provenienza o albero invariato. W5.1b in #308, seconda revisione: consenso anche in verify autonomo; CLI versionate/calcolate e reset ambiente; token abbonamento del solo adapter fidato. Loopback conservati …. `src/import/README.md` |
| 1830 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **Importata W10.1** in #325 con 49a6ab71 (cherry-pick -x). Neutralizzazione solo sul wire Ollama Cloud; storia e TUI conservate, round trip tool e SSE invariati. Conservati mo…. `src/llm/provider/openai/openai-build-body.ts` |
| 1831 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. W27 da sola: contare una volta costi reali e riprese/Fusion del fork, niente dati incognito persistiti, scritture atomiche con budget e protezione stato. Ãˆ report locale, non…. `src/cli/README.md` |
| 1832 | 0/0/1 | 0/0/1 | C1, dopo il codice effettivamente importato: descrivere soltanto le parti presenti e le divergenze del fork; nessuna promessa di subagent.run finché la serie non supera i con…. `src/tools/fusion/README.md` |
| 1833 | 0/0/1 | 0/0/1 | riservati: #339. 1/1 con provenienza o albero invariato. **Importata W10.1** in #325 con 677af90a (cherry-pick -x). Content usa reply-text; grammatica di produzione array e test comune con profilo, parser e trasporto. Memoria disatt…. `grammars/tool-call.gbnf` |
| 1834 | 0/1/5 | 0/1/5 | riservati: #337. W26 dopo #1781 e dopo la risoluzione B7b, senza lavorare sul suo ramo: consenso per peer, host/egress/offline prima di spawn/probe e segreti filtrati; rete RPC autenticata o i…. `docs/user/settings-reference.md` |
| 1837 | 0/0/1 | 0/0/1 | riservati: #339. 1/1 con provenienza o albero invariato. W10.2 importata in #331 con -x; prosa di repair mai eseguita senza valore JSON completo o chiamata nativa. Rewriter e rifiuti B7b preservati; tag chiusi senza testo del modell…. `src/agent/docs/recovery.md` |
| 1839 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Port W31.3, prerequisito della W31.5d. failure_owner usa solo stato HTTP, host noto e codici strutturati ammessi. L'etichetta conserva fingerprint e invio. Segnalazioni. `src/error-reporting/error-scrubber.test.ts` |
| 1840 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Requisiti conservati: firma/replay, identita verificata e allowlist per avvio, contenuto incorniciato/taint, consenso a pubblicare e B1/egress; token protetti anche dai child,…. `src/channels/README.md` |
| 1841 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W2.1 con #1761, cherry-pick -x: segnale nuovo prima dei listener, anche riprendendo un progetto; runTurn/executeTurn, una sola coda e cancel al dispatch conservati. Prove. `sdk/typescript/README.md` |
| 1843 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Candidata W21.2 parziale: replay del testo nei soli DM verificati per owner, bot, sessione e nascita. Cursore durevole e limiti per READY, nessun replay offline; gruppi, coman…. `src/channels/discord/discord-api.ts` |
| 1849 | 0/0/2 | 0/0/2 | riservati: #339. 2/2 con provenienza o albero invariato. Importata W5.2 con due cherry-pick -x separati; registro condiviso con #281, scope del server conservato, sentinelle step/compressore/log/trace e avvii reali anche con .env e …. `docs/user/settings-reference.md` |
| 1854 | 0/0/1 | 0/0/1 | riservati: #339. 1/1 con provenienza o albero invariato. W31: campi enumerati e count-only, nessun testo di completion o nome arbitrario; rispetto offline/opt-out/incognito e vocabolario del fork #280. `src/agent/step-executor-completion-facts.test.ts` |
| 1855 | 0/0/3 | 0/0/3 | riservati: #339. W25 da sola: fiducia legata al contenuto, nessuna registrazione/escalation da child, env filtrato e sandbox/egress/B1 per i processi; output non fidato, stabile per sessione e…. `src/prompt/docs/assembly.md` |
| 1856 | 0/0/2 | 0/0/2 | W13 da sola: decisione operatore non falsificabile (#235), token minimo separato dalla serve key, scope/quote/body/timeout e revoca; nessun proxy remoto che aggiri B1, read ta…. `src/cli/models-command.ts` |
| 1857 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W11.2 importata in #332 con -x dopo W11.1: con requireSharedTag=true entrambi i passaggi (link e tag) usano la coppia tag/workingDir dentro constraintKey; note globali separat…. `src/memory/consolidator/clustering.test.ts` |
| 1858 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W28.3 parziale.** Da b53a2f204 lettura bounded dei soli campi sampling nell'header GGUF del modello di catalogo attestato sul listener chat di Atomic Core. Opt-in, precedenz…. `docs/user/settings-reference.md` |
| 1860 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. Port W31 dopo #1806: suggerisce /model solo su streak verificato senza nome noto al prompt/catalogo, dubbio MCP o ambiguità di risoluzione. In caso di evidenza assente conserv…. `src/llm/reliability/classify-failure-cause.ts` |
| 1861 | 0/0/6 | 0/0/6 | riservati: #307/#320, #339. W19, sottoserie successiva a until: riapplicare policy/approvazione/read scope/egress a ogni input, non solo all'avvio; ownership del job, budget di output, safe-mode refusal …. `grammars/tool-call.gbnf` |
| 1862 | 0/0/2 | 0/0/2 | riservati: #339. 2/2 con provenienza o albero invariato. W10: sintesi senza tool/escalation dopo il limite, budget/stop rispettati e nessun fallback fuori policy; frame filtrato per token/chat e sanificato come gli altri eventi. **P…. `src/agent/agent-loop-breaker-summary.test.ts` |
| 1863 | 0/1/7 | 0/1/7 | riservati: #334, #339, #341. W22, sottoserie separata da Linear: identitÃ ospite, scope canonico e protezione file/stato anche via Git rev:path/junction; niente segreti/memoria privata o permessi ereditat…. `src/channels/telegram/telegram-channel.ts` |
| 1864 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Importato con cherry-pick -x in W1.2: solo test adattato a model/pinModel del routing #193, selezione membri e ricevute conservate. Compila e passa su main; fallisce con asser…. `src/tools/fusion/escalation.test.ts` |
| 1866 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W34.1 porta il S con -x. Il checkpoint conserva osservazioni limitate della sessione e le restituisce alla ripresa della stessa nascita e directory. Prove. `src/tools/fusion/README.md` |
| 1867 | 0/0/1 | 0/0/1 | riservati: #307/#320. C1 con #1756: risolve il reset incrociato, non l'intero confine dei figli. Grant legato a turno e cartelle del padre, revoca su fine/abort, B1/deny sempre applicati e nessuna …. `src/approval/fanout-scope.ts` |
| 1868 | 0/0/2 | 0/0/2 | riservati: #341. 2/2 con provenienza o albero invariato. W2.2 portata in #300: entrambi i commit con -x; attesa di un tick e leadership owner #1737 conservata. Il packer riduce solo la proiezione già visibile e mantiene i puntatori …. `src/scheduler/README.md` |
| 1869 | 0/0/1 | 0/0/1 | W14: solo dati minimi ammessi, mai username/path/credenziali a provider remoto; endpoint effettivo loopback verificato e nessuna mutazione del prefisso stabile dentro il turno…. `src/cli/trace-command.ts` |
| 1870 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W4.2 importata in #306 con -x: un solo resend senza temperature rifiutata, stesso provider/endpoint/credenziale e budget fisico; policy/host, projects.constraints, offline e a…. `src/llm/provider/openai/allowed-temperature.ts` |
| 1872 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W28.1 parziale.** Da 408a3c68f il detector per tre URL di metadati su 127.0.0.1, solo da comando esplicito W28.1a. GET senza segreti, deadline unica, risposta limitata e pol…. `src/llm/provider/presets/detect-local-servers.test.ts` |
| 1873 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Port W31.4 in 1c5ccb2985da17c6e8c98a7d98e73b44b99f6614 con -x. Le due route conservano conteggi validi per rifiuti di contesto riconosciuti. Dopo output già emesso, i conteggi…. `src/error-reporting/README.md` |
| 1875 | 0/0/6 | 0/0/6 | W13, seconda sottoserie dopo model share: prova della persona locale non falsificabile tramite tunnel/owner ereditato; token digest e scadenza, ruoli/scopes e visibilitÃ incog…. `docs/user/self-host.md` |
| 1876 | 0/0/1 | 0/0/1 | W30 da sola: input/azioni legati alla chat e al turno correnti, scelta modello sotto policy provider/host e prezzo del fork; niente attivazione implicita di CLI/OAuth #261, fi…. `src/tui/commands/slash-command-handler.ts` |
| 1877 | 0/1/4 | 0/1/4 | riservati: #307/#320. W5, sottoserie autonoma dopo #1794/#1829/#1849 e dopo #281 per il masker condiviso: fonti e helper protetti, consenso non delegabile per valore e comando effettivo, child senz…. `src/config/docs/compatibility.md` |
| 1882 | 0/1/0 | 0/1/0 | W32: non aggiornare binari in questo triage. Verificare provenienza/hash e supporto Windows/CPU/GPU, compatibilitÃ delle sessioni e rollback prima del pin del fork. `src/local-llm/core/core-contract.test.ts` |
| 1883 | 0/0/1 | 0/0/1 | W23, sottoserie dopo C4a e #1785: limiti pixel/pagine/byte/lavoro e cancel prima di decode/OCR; solo modello sul computer ammesso da policy/privacy, filtrare hit/citazioni e i…. `src/tools/files/README.md` |
| 1884 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W27.2 passiva portata in questa PR** dopo #423. Lista globale owner-only, patch su task autorizzato con scope admin, nascita verificata e scrittura atomica. Note in testo pi…. `src/http/http-scopes.ts` |
| 1886 | 0/0/2 | 0/0/2 | riservati: #307/#320. 2/2 con provenienza o albero invariato. W7 dopo B1: mantenere deny/ask e parser personali del fork, includere verify e stream per comando; matrice GNU/BSD/Windows e limiti espliciti #266. Regex e confidence non sost…. `src/approval/README.md` |
| 1887 | 0/0/3 | 0/0/3 | riservati: #307/#320. W7, sottoserie dopo #1886 e B7b: intersecare B1/projects.constraints con i grant, riesaminare redirect/URL-data e nomi risolti; script e destinazioni opache restano prudenti. …. `src/approval/README.md` |
| 1889 | 0/1/2 | 0/1/2 | W28, sottoserie dopo detection: confine operatore non concedibile, path canonici e niente stato/config protetti, stop durante uso e rollback atomico su errore; nessun child pu…. `src/cli/models-command.ts` |
| 1892 | 0/0/2 | 0/0/2 | C1: retry/cancel non può aumentare profonditÃ , figli, spesa, scope o provider del padre; conservare liveness managed e non riavviare un server esterno B7b. Il rinnovo tecnic…. `src/runtime/composition/runtime-tool-catalog.ts` |
| 1895 | 0/0/4 | 0/0/4 | 3/4 con provenienza o albero invariato. **W29.2 parziale.** Tool runtime con fonti statiche esplicite tramite B7b, modello fissato con consenso, Privacy Shield per chiamata, budget aggregato e writer #281. Rimangono…. `src/agent/tool-resource-class.test.ts` |
| 1896 | 0/0/5 | 0/0/5 | W12, sottoserie autonoma: endpoint effettivo loopback, nessun fallback cloud, consenso/budget; mantenere identitÃ interne e archivi per chiamata di #245/#250/#257/#259, cleanu…. `docs/user/settings-reference.md` |
| 1901 | 0/0/3 | 0/0/3 | riservati: #339. W25, sottoserie dopo hook: revisione log come dati non fidati, consenso persona per push/branch esatto e difesa stato/autorizzazioni contro riscrittura da child; B1, scope rep…. `src/tools/docs/contracts.md` |
| 1903 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W31.1: port dei due commit con trailer. Le condizioni di account vengono escluse prima della cattura; gli altri errori mantengono tassonomia e scrubbing #274/#280; niente cred…. `src/error-reporting/README.md` |
| 1904 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W15.3 unita in #400**, entrambi gli S con -x dopo #351; prove e adattamenti. Binario/argv attendibili, probe con env filtrato e tetto 3 s, zero login/refresh implicito; pres…. `src/error-reporting/subscription-cli-failure-tag.ts` |
| 1905 | 0/0/2 | 0/0/2 | riservati: #334. W18, sottoserie separata dai documenti: fiducia al comando server e pacchetti, consenso avvio, env/sandbox/egress/B1; read scope e input protection su file e risultati, limiti…. `grammars/tool-call.gbnf` |
| 1906 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. W4.2 importata in #306 con due trailer -x: il modello client per turno viene rifiutato prima del processo; default della voce e modelli dei team/ruoli Fusion restano ammessi. …. `src/runtime/per-turn-model.test.ts` |
| 1907 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **Importata W12.1** in #326 con 9dce21d6 e fe938c39, ciascuno con cherry-pick -x. Modello effettivamente servito verificato con runTurn unary/stream. URL e origine della postu…. `src/runtime/bootstrap.ts` |
| 1909 | 0/0/6 | 0/0/6 | riservati: #307/#320. decisione: logbook. W30, sottoserie autonoma dopo preferiti: opt-in persona, pause/incognito e esclusioni per app, retention/byte/pixel bounded; nessuno screenshot o nota a cloud senza consenso e…. `src/agent/tool-resource-class.ts` |
| 1910 | 0/0/3 | 0/0/3 | riservati: #307/#320. W7, sottoserie dopo #1887: B1 resta vincolo deterministico superiore; regole fidate/hash e child write protection, provider reviewer sotto egress/offline/Privacy Shield, ask n…. `src/approval/README.md` |
| 1911 | 0/0/2 | 0/0/2 | riservati: #341. 2/2 con provenienza o albero invariato. W14.3 importata in #335 con due -x dopo W14.2: filtro Trash, stamp monotoni e conservazione su save/checkpoint; admin, visibilita prima del transcript e lock turno. Invalidazi…. `src/cli/serve-args.ts` |
| 1913 | 0/0/3 | 0/0/3 | riservati: #307/#320. 3/3 con provenienza o albero invariato. Intera catena di quattro cherry-pick -x in W3.2, dopo #1778. Conservate le date già fissate dal fork; setup bulk dei voti in transazione. Retry verify solo su EADDRINUSE, mass…. `src/local-llm/downloads/download-worker.test.ts` |
| 1914 | 0/0/1 | 0/0/1 | Vietato usarlo come scorciatoia per riabilitare voci rinviate: port per serie dopo i requisiti. `src/tools/os/fs/fs-approval-scope.test.ts` |
| 1916 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W22.2a**. Dopo #1863: negare memoria privata prima della costruzione del prompt; nessun riuso di vault, summary o scope owner. Conservare C1…. `src/channels/docs/adapters.md` |
| 1917 | 0/0/1 | 0/0/1 | riservati: #334. 1/1 con provenienza o albero invariato. **W33.1 importato** con cherry-pick -x c77b0e983: guardia unica su tutti i 15 tool prima dei probe; pathspec dopo --, percorsi con trattino nudo rifiutati (usare ./-x); NUL, L…. `src/tools/os/git/README.md` |
| 1918 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W34.1 porta il S con -x. Il retry aggiorna i conteggi della riga conclusa senza addebitare di nuovo il tentativo. Prove. `src/tools/fusion/README.md` |
| 1919 | 0/0/3 | 0/0/3 | 3/3 con provenienza o albero invariato. W8.3 porta tre S con -x. Il checker riconosce ulteriori forme di indirizzo nel testo. Permessi e controlli URL restano responsabilità del runtime. Prove. `src/recipes/README.md` |
| 1920 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W35.1 importata** con cherry-pick -x. Il replay e il runtime condividono la regola per l’indirizzo; il test CLI verifica la variazione dell’hash solo con una chiave disponib…. `src/cli/trace-command.test.ts` |
| 1921 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W36.1**. Rinviare con OAuth #261: JSON non rende umano il caller e non protegge token/cache dai figli. Richiedere confine operatore, inventa…. `src/cli/login-command.ts` |
| 1922 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W20.1 parziale**. Etichette abbreviate al centro, scope visibile e binding owner precedente all’offerta. /fork rimane nel DM del proprietario (#405); il suggerimento upstrea…. `src/channels/docs/adapters.md` |
| 1923 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W5.4a**. Dopo W5.3: non riabilitare CLI/API #260; input nascosto e nomi dei riferimenti non chiudono lettura/cancellazione child. One-shot e…. `src/cli/README.md` |
| 1925 | 0/0/4 | 0/0/4 | riservati: #334. 4/4 con provenienza o albero invariato. **W33.2**. Portati i quattro S con -x: inventario condiviso con chiave owner e registro launch, controlli per directory di accesso, lettori ricorsivi, path con spazi e cwd ome…. `src/config/config-file.test.ts` |
| 1926 | 0/0/1 | 0/0/1 | #442, moduli importati; politica di release rinviata. `docs/development.md` |
| 1927 | 0/0/4 | 0/0/4 | riservati: #334. Nessun -x/patch equivalente w11. **W22.2b**. Dopo W22.2a: scope su revision:path e pathspec dalla root reale, niente external diff/config eseguibile; mantenere input protectio…. `src/tools/os/git/git-diff.ts` |
| 1928 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W2.3 importata** con due cherry-pick -x; adattamento atomico in tasks.sqlite, ricevute hash con TTL di 24 ore e rimozione con file/task e nessun fail-open. Prove W2.3. Segue…. `src/runtime/composition/runtime-file-triggers.ts` |
| 1930 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W15.4a**. Dopo #316/#320/#323 e basi W13.1/W13.2: portare soltanto il formato realmente supportato; non stampare bearer owner/launch in argv…. `src/cli/README.md` |
| 1931 | 0/1/1 | 0/1/1 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W7.5a**. Dopo W7.3: conferma legata alla stessa richiesta e persona, azzerata a ogni cambio; one-shot credenziali/import/launch resta non pe…. `src/approval/README.md` |
| 1933 | 0/0/4 | 0/0/4 | riservati: #307/#320. 4/4 con provenienza o albero invariato. Nessun -x/patch equivalente w11. **W6.1b**. Dopo W6.1/#1817 e #307: prove Linux x64/arm64 con bwrap reale, fd3 preservato anche nei job; conservare PID namespace del fork. Non…. `docs/user/settings-reference.md` |
| 1934 | 0/0/3 | 0/0/3 | 3/3 con provenienza o albero invariato. Port W11.2b: tutti i tre S con -x (504244ae7, 3f726012c, c2e4d965a), adattati agli scope esatti e ai lease per chiamata. Correzione delle corse edit/abstain e cluster successi…. `src/memory/consolidation-backoff-columns.ts` |
| 1935 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. **W14.1a importata** con cherry-pick -x; conteggi del progetto local/cloud e riga fissa in /context, senza nuove sezioni del prompt. Prove. Segue W14.1 già importata: mantener…. `src/prompt/build-cloud-prompt.ts` |
| 1936 | 0/0/1 | 0/0/1 | riservati: #341. Nessun -x/patch equivalente w11. **W30.2a**. Dopo base logbook #1909 sicura: conferma operatore su cancellazione globale, niente child; conservare writer/export #281. PR mista…. `src/cli/README.md` |
| 1938 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. **Candidata W20.2**, tre -x su #426. Discord, Slack e Teams verificano operatore, messaggio, rotta, nascita e richiesta corrente. Su Teams la scelta di sessione richiede una r…. `src/channels/README.md` |
| 1939 | 0/0/1 | 0/0/1 | riservati: #341. Nessun -x/patch equivalente w11. **W5.1c**. Parzialmente già coperta da #308/#319 per stdio, non per tutta la PR: estendere solo dopo #320, test anche server remoti e trustedR…. `src/import/atomic-agent/atomic-agent-importer.ts` |
| 1940 | 0/0/1 | 0/0/1 | riservati: #337, #339. 1/1 con provenienza o albero invariato. **W31.5a portata con trailer**: la diagnosi e il tag accettano la sola nuova ragione chiusa model_unsupported. Valutare diagnosi e analytics separatamente: ragione chiusa, nie…. `src/agent/docs/recovery.md` |
| 1942 | 0/0/3 | 0/0/3 | 3/3 con provenienza o albero invariato. **W31.5b portata con tre S e lo split INT dei test**, dopo il prerequisito #1800. Dopo #316/#323: sopprimere soltanto il reset atteso, mantenere errori delle richieste reali, …. `src/error-reporting/README.md` |
| 1944 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W36.2**. Resta rinviata con #1705: CORS non vincola sessione a token né chiude stream scaduti; prima ownership/quote/scope/timeout B3. Non e…. `docs/user/settings-reference.md` |
| 1945 | 0/0/7 | 0/0/7 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W7.2b**. Dopo W7.2a/#1886 e #307/#320: matrice argv/PowerShell/UNC/Join-Path e verify, con decisioni sintetiche prima del codice; B1 e parse…. `src/tools/os/shell/README.md` |
| 1947 | 0/0/2 | 0/0/2 | riservati: #339. 1/2 con provenienza o albero invariato. **W10.2b, port parziale del repair con -x**; S 613b1f7ec640b7e32ec0a9d7ecd0b2af38c820d5. Notice anche nel chat template e nel rebuild del link del fork; analytics non importat…. `src/agent/step/step-parsing.ts` |
| 1948 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W12.2e**. Dopo consenso fallback riprogettato: hotkey non prova la persona e non chiude #275; decisione per chat e testo invariati, child ri…. `src/tui/append-local-question/README.md` |
| 1949 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. **W34.2**, due cherry-pick con trailer -x dopo #417. Il port aggiunge pin per ruolo, comandi TUI e breaker per provider/modello al routing del fork #193. Il team vincola i mem…. `README.md` |
| 1950 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W34.3**. Solo dopo audit #1756/#1867 e C1a-d: riusare runner del fork, grant per turno revocabile, deny B1 e budget dell'albero; subagent.ru…. `src/tools/fusion/README.md` |
| 1951 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W35.2 importata** con cherry-pick -x. Il fork mantiene Ctrl+R per modello e run mode, /fusion report e le righe del progetto in /context. Dopo i rispettivi controlli esisten…. `docs/user/tui.md` |
| 1953 | 0/0/1 | 0/0/1 | riservati: #337. 1/1 con provenienza o albero invariato. **W4.3a importata** con cherry-pick -x; identità registrata PID/start/eseguibile, unknown sempre senza segnali e prove native Windows/Linux. Prove. Dopo #323: integrare con id…. `src/local-llm/server/README.md` |
| 1954 | 0/0/2 | 0/0/2 | riservati: #337. 2/2 con provenienza o albero invariato. **W4.3b importata in questa PR**, entrambi gli S con cherry-pick -x; prove e adattamenti. Dopo W4.3a: port owner e identità devono coincidere prima di signal/probe autenticato…. `src/cli/models-handlers.test.ts` |
| 1961 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. W16.2 candidata parziale: versioni testuali dell'ultima domanda in SQLite con limiti per byte, nascita/revisione, lock e privacy. Le branche profonde o con strumenti restano r…. `src/http/README.md` |
| 1962 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W15.4b**. Dopo #320/#323 e W15.4a: binario e scelta operatore attendibili; conservare sei rotte, identità serve/processo, revoca e ambiente …. `src/cli/README.md` |
| 1963 | 0/0/3 | 0/0/3 | riservati: #334. Nessun -x/patch equivalente w11. **W22.2c**. Dopo W22.2b: filtrare prima dei risultati e dei conteggi, radici reali e cwd omessa, alias/junction e inventari condivisi; files.s…. `src/tools/files/files-search-tool.ts` |
| 1965 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W15.3a portata in questa PR**, entrambi gli S con -x dopo #400; prove e adattamenti. Dopo #320 e W15.2: non sostituire cliChildEnv del fork né CLAUDE_CONFIG_DIR/CODEX_HOME/C…. `src/error-reporting/README.md` |
| 1966 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W12.2a**. Dopo #326 e W12.2/#1793: capacità effettiva, modello pin e policy/egress su ogni salto; nessun cloud implicito per local-only, bud…. `src/llm/docs/fallback.md` |
| 1969 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. **W14.3a preparata**, S importato con -x in db18a448c: 21 file mancanti; tre file CLI già equivalenti e più completi nella #341, conservati senza falso import. Filtri prima di…. `src/cli/export-command.ts` |
| 1970 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W15.3b portata in questa PR**, entrambi gli S con trailer dopo #400 e #413. Il probe conserva selezione del binario, env filtrato, timeout, limite output e scelta del modell…. `src/agent/agent-contract.ts` |
| 1972 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W8.1a**. Consegnare a #323 per sovrapposizione fonti, poi port unico: taint prima di riuso/persistenza e merge col runner C1/Fusion; conserv…. `src/tools/docs/contracts.md` |
| 1973 | 0/0/2 | 0/0/2 | riservati: #339. 2/2 con provenienza o albero invariato. **W4.3c importata in questa PR**, entrambi gli S con cherry-pick -x; prove e adattamenti. Dopo W4.3a/b e #323: verificare proprietà prima dell'invio, niente refresh owner a po…. `src/agent/docs/recovery.md` |
| 1975 | 0/0/2 | 0/0/2 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W7.2c**. Dopo W7.2b e #307: non sovrascrivere provenienza stdin/B1 o il seguito marcatore #320; decisioni su forma effettiva, GNU/BSD/Window…. `src/tools/os/shell-command-guard/rules-dangerous.ts` |
| 1976 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W18.1a unita in #384 (b30429a07): S con -x dopo #364; ricevute solo da pubblicazioni builtin reali, scope per richiesta/chat/birth/call, masking bounded e visibilità SSE verif…. `src/http/office-file-frame.test.ts` |
| 1977 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W2.4 portata con entrambi i trailer**. Snapshot per turno sotto il lock e risposta health con vocabolario chiuso. Dopo #323: snapshot unico sotto ownership W2.1, soli enum a…. `src/http/README.md` |
| 1981 | 1/0/1 | 1/0/1 | riservati: #339. 2/2 con provenienza o albero invariato. **Port W10.3a dei tre S con -x**, dopo #375. Mappa, adattamenti e prove. Dopo #1862/#1879 e W10.2: retry limitati, zero tool dalla sintesi o prosa, corretta prova grammar e bu…. `src/agent/docs/recovery.md` |
| 1982 | 0/0/1 | 0/0/1 | Obiettivo già portato dal fork, senza questo trailer: serve-args.ts e lettore bounded di serve-command.ts già presenti prima di #321. Non sostituire file/stdin, chiusura fd e …. `README.md` |
| 1983 | 0/0/2 | 0/0/2 | riservati: #341. 2/2 con provenienza o albero invariato. **W17.1 candidata**: S importati separatamente con -x; servizio condiviso HTTP/TUI con guard e lock del fork, revisioni legate anche alla nascita, skip/copie danneggiate/resto…. `src/http/README.md` |
| 1984 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W28.1a parziale.** Da 20f3d5561 comando operatore atag local-servers [--json] con il detector W28.1. Riporta liste non verificate. Stato dei modelli caricati, suggerimento p…. `src/cli/README.md` |
| 1985 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W31.5c portato con -x dopo #413/#421**. Un exit riuscito senza risultato finale diventa no_result_envelope con prossimo passo fisso. Un abort tardivo mantiene la cancellazio…. `src/error-reporting/README.md` |
| 1986 | 0/0/3 | 0/0/3 | Nessun -x/patch equivalente w11. **W12.3a**. Dopo #1896 e W12.2: primo passaggio timeout non consuma vecchie risposte; solo loopback effettivo, vault per chiamata/interni sepa…. `src/http/README.md` |
| 1987 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W22.2d**. Dopo W22.2c: solo owner autenticato del gruppo, cancellazione dei turni/monitor e grant, conservazione del taint su dati riutilizz…. `src/channels/docs/adapters.md` |
| 1988 | 0/0/2 | 0/0/2 | riservati: #341. 1/2 con provenienza o albero invariato. W9.1a parziale: warning comandi da 07d83f6f4. Parsing dei riferimenti modello e 25461c194 esclusi. `src/plugins/docs/user-commands.md` |
| 1989 | 0/0/2 | 0/0/2 | 2/2 con provenienza o albero invariato. Port W31.5d dopo #1839. Due cherry-pick con -x. Soppressione limitata ai rifiuti personali provati, distinta dalla spiegazione nel TUI. Resta la classificazione del fallback d…. `src/error-reporting/README.md` |
| 1991 | 0/0/7 | 0/0/7 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W6.3**. Dopo W6.2 e #307/#320: percorsi reali/worktree/core.hooksPath, nuovo repo macOS e fd3 seccomp conservati; prove OS reali e parità sa…. `docs/user/settings-reference.md` |
| 1992 | 0/0/3 | 0/0/3 | riservati: #339, #341. 3/3 con provenienza o albero invariato. **W2.5 portata con i tre S e trailer di provenienza**. Il fork conserva la riserva verificata in #361 e il dettaglio degli schemi di #371. Dopo W2.2 e W10.3: il packer può sol…. `src/agent/step/step-inference.ts` |
| 1993 | 0/0/1 | 0/0/1 | **B, W28.2a**, dopo #1889/#2036: ignora junk di sistema anche senza distinzione di maiuscole in source/target. Verificare che non salti file reali o link durante copia/rollbac…. `src/local-llm/models-dir-move.test.ts` |
| 1994 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **Importata W14.1b** in #361: c913d72a e d2f4b008, separati con -x, più INT a0f223e45. Riserva unica finita/non negativa da budget local/cloud, zero ammesso, fallback legacy; …. `src/http/route-context-preview.test.ts` |
| 1995 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Portato con -x. Il riordino verifica la sessione selezionata e il contenuto della coda prima di muovere un messaggio. **W35.3**. Ordine solo della chat proprietaria, conservar…. `src/tui/chat-orchestrator.test.ts` |
| 1999 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W30.1a**. Dopo #1876 e W28: niente cambio del modello in un turno avviato, lista bounded/protetta e provider/modello ammessi. Token/OAuth no…. `src/cli/index.ts` |
| 2001 | 0/0/3 | 0/0/3 | riservati: #341. Nessun -x/patch equivalente w11. **W15.2a**. Dopo #1816 e #307/#320/#323: allowlist solo restrittiva anche nei worker C1, modello/turno W4.2, lock W2.1, incognito senza persis…. `src/cli/run-agent-headless.test.ts` |
| 2002 | 0/0/3 | 0/0/3 | Nessun -x/patch equivalente w11. **W13.1a**. Dopo #316 e W13.1/#1856: owner key mai al client, token dedicato minimo e decisione persona prima del bind; quota byte/tempo/conco…. `src/cli/README.md` |
| 2003 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W12.2b**. Dopo W12.2a: cooldown per provider/modello e sessione, nessun retry che cambi policy/prezzo senza consenso; cancellazione e budget…. `src/llm/docs/fallback.md` |
| 2005 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W26.2a**. Dopo #1834 e B7b3: binario autentico/pinnato e percorso fidato, consenso per peer e rete, env senza owner/provider segreti; nessun…. `src/cli/README.md` |
| 2007 | 0/0/3 | 0/0/3 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W19.3**. Dopo W19.2 e #307/#320/#323: proprietà chat/job e scope espliciti anche contro launch token, output masked/bounded, revisione a ogn…. `src/http/README.md` |
| 2013 | 0/0/1 | 0/0/1 | riservati: #339, #341. 1/1 con provenienza o albero invariato. **W14.1c importata** in #371 con due -x. Nomi completi autorizzati dai descrittori, mai testo skill/schema o env/header/argv MCP. Riserva locale per ruolo e zero per schemi vu…. `src/agent/step/step-inference.ts` |
| 2016 | 1/0/4 | 1/0/4 | riservati: #337. 5/5 con provenienza o albero invariato. Nessun -x/patch equivalente w11. **W26.1a**. Dopo #1781: pin Core compatibile, fit RAM reale e limiti di contesto/spesa del fork; impostazioni persona prioritarie e retry cont…. `src/cli/models-recommend.test.ts` |
| 2022 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. **W33.3**. Portato con -x: IPv4 incorporato e fetch senza browser nei contesti guest. Restano il blocco integrale NAT64/6to4, il pin DNS per hop e la rotazione DNS pubblica. I…. `src/tools/os/web/README.md` |
| 2023 | 0/0/5 | 0/0/5 | 3/5 con provenienza o albero invariato. **W21.1a parziale**. a273fe9c4 limitata al fork numerato nel DM Telegram verificato; 1f8ca2077 e c49ba786b adattano il parsing delle menzioni. 47c395ceb (documentazione thread…. `src/channels/README.md` |
| 2024 | 0/0/2 | 0/0/2 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W25.1a**. Dopo #1855 e #307/#320/#323: hook fidati per contenuto, env filtrato, timeout/cancel e B1/egress; nessun hook può approvare al pos…. `src/approval/README.md` |
| 2026 | 0/0/3 | 0/0/3 | Nessun -x/patch equivalente w11. **W15.5a**. Dopo #316/#320/#323 e W13.1a: nuova rotta richiede ammissione, quota e token minimo; negoziare supporto senza allargare le sei rot…. `src/cli/README.md` |
| 2030 | 0/0/1 | 0/0/1 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W19.2a**. Dopo #1861 e W6/W7: audit dipendenza/hook/build, binari e path fidati, rifiuto Safe Mode esplicito senza fallback meno protetto. E…. `package-lock.json` |
| 2031 | 0/0/5 | 0/0/5 | decisione: mentions. Nessun -x/patch equivalente w11. **W37.1**. Dopo W18.3 e W9.1 sicura: read scope/input protection e segreti prima dell'espansione, Git senza helper/config esterni, framing/tai…. `AGENTS.md` |
| 2035 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Portato con -x. Il pet locale riparte al cambio di sessione e resta spento per impostazione predefinita. **W35.4**. Funzione locale separata: schema/config e catalogo stabili,…. `src/config/tui-config.test.ts` |
| 2036 | 0/0/3 | 0/0/3 | riservati: #337. Nessun -x/patch equivalente w11. **W28.2a**. Dopo #1889 e #323: confine persona per destinazioni, nessun overwrite stato/eseguibili, identità disco e copia/rollback atomici co…. `src/cli/models-dir-command.test.ts` |
| 2037 | 0/0/3 | 0/0/3 | Solo S da22aeffd portato con W2.4 per /health. Pairing e sessioni device restano da valutare. **W13.2a**. Dopo #1875, W13.1a e #316: rate limit per tentativo/indirizzo affidab…. `docs/user/self-host.md` |
| 2040 | 0/0/2 | 0/0/2 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W19.4**. Dopo W19.3 e #323: output esterno incorniciato, match/lavoro/turni bounded, medesimo lock W2.1 e taint/provider/egress all'avvio; n…. `src/agent/batch-executor.test.ts` |
| 2041 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W9.1b parziale: chiave path/hash della sorgente; decisione TUI individuale sul messaggio completo in memoria. Nessuna fiducia comandi in blocco su CLI/HTTP. `src/cli/skill.ts` |
| 2044 | 0/0/1 | 0/0/1 | decisione: logbook. Nessun -x/patch equivalente w11. **W30.2b**. Dopo #1909 e W30.2a: l'indicatore non è consenso verificato; opt-in persona, TTL della marca, pause/incognito, no worker, retentio…. `src/cli/README.md` |
| 2045 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W23.2a**. Dopo C4a sicura, #1883 e #326: ora è integrazione runtime, quindi cambia il requisito del vecchio solo plumbing. Pixel/pagine/audi…. `docs/user/settings-reference.md` |
| 2047 | 0/0/4 | 0/0/4 | Nessun -x/patch equivalente w11. **W38.1**. Nuova serie autonoma dopo #320/#323: scritture protette, nomi/path/byte/versioni bounded, nessun app HTML/JS fidato dal modello; co…. `docs/architecture.md` |
| 2048 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Candidata W21.3 dopo W21.2: solo username verificato del bot attivo per il proprietario autenticato; status dei token nominativi e launch invariato. Prove. `src/http/README.md` |
| 2049 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W25.2a**. Dopo #1901 e #1972: commenti/log non fidati, consenso vincolato repo/branch/push a ogni tentativo, quote e revoca watcher; lock W2…. `src/github/README.md` |
| 2051 | 0/0/1 | 0/0/1 | riservati: #341. 1/1 con provenienza o albero invariato. W27.1a unita in #423 al merge 98f6cfbae con due trailer -x dopo #366. Globali solo owner autenticato, tutti i token nominativi/launch negati; niente filtro post-aggregazione. …. `src/cli/README.md` |
| 2052 | 0/0/3 | 0/0/3 | 2/3 con provenienza o albero invariato. **W29.1a, port CLI parziale**. Core ranking/chairman/Self‑MoA/forecast e CLI adattati sull'ammissione W29.1. 9c46d9d0 parziale e 674ecdf7 per il rifiuto a prezzo sconosciuto. …. `src/cli/README.md` |
| 2054 | 0/0/1 | 0/0/1 | riservati: #339, #341. Nessun -x/patch equivalente w11. **W9.2a**. Dopo #1825 e W9.1b sicura: file fidati/read scope e budget, path canonici inclusi patch target, nessuna regola modifica B1; non esp…. `src/agent/step/step-inference.ts` |
| 2055 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W15.5b**. Rinviare finché esiste solo token effimero del fork: consenso persona per file/byte esatti, protezione backup/helper e revoca senz…. `src/cli/README.md` |
| 2061 | 0/0/2 | 0/0/2 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W19.5**. Dopo W19.4: sessione/turno e identità processo autentici, no stop inter-chat o riuso PID; output/argv sanificati e revoca monitor. …. `src/tools/os/shell/README.md` |
| 2062 | 0/0/4 | 0/0/4 | riservati: #337. Nessun -x/patch equivalente w11. **W26.1b**. Dopo W26.1a e W28.3: provenienza/compatibilità Core e modelli, memoria reale e opzioni persona, fallback controllato senza downloa…. `docs/user/settings-reference.md` |
| 2063 | 0/0/3 | 0/0/3 | riservati: #339. 3/3 con provenienza o albero invariato. **Port parziale W27.2a**. I quattro S con -x portano review, blocco visivo e commento sulla card attestata. Il claim SQLite, la nascita della sessione e il turno FIFO vincolan…. `src/prompt/default-tool-descriptors-b.ts` |
| 2065 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W9.1c**. Dopo W9.1b sicura: shell slot e argomenti separati prima dell'espansione, B1/verify/egress su ogni comando; scope/ownership e segre…. `src/http/README.md` |
| 2066 | 0/0/3 | 0/0/3 | Nessun -x/patch equivalente w11. **W28.1b**. Dopo W28.1a e B7b3 risolta: binario/server autenticati, comandi ammessi da persona, env filtrato e policy host/egress/offline per …. `src/cli/README.md` |
| 2067 | 0/1/1 | 0/0/1 | #440, vedi perimetro del lotto. Nessun -x/patch equivalente w11. **W12.2d**. Dopo W12.2c: scelta persona su configurazione, modello/policy/budget e rifiuto child, niente consenso B7a4 persistito in automatic…. `src/config/llm-provider-commands.ts` |
| 2068 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W15.5c**. Dopo W15.5a/b sicure: audit argv/env di ciascuna CLI e piattaforma, sei rotte compatibili e revoca process-bound del fork; nessun …. `src/cli/README.md` |
| 2069 | 0/2/5 | 0/2/5 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W7.2d**. Dopo W7.2c e #307/#316/#320/#323: soglia solo più stretta, forme ignote prudenti e inventari owner/launch del fork; HTTP body e ver…. `docs/user/settings-reference.md` |
| 2070 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. W18.1b unita in #392 (ea9fdf9cd): S con vero -x (03b265a3e), scope esplicito, layout privati fino al consenso, masking prima clipping e limiti count/UTF-8/byte. Review indipen…. `src/http/tool-update-slide-frame.test.ts` |
| 2071 | 0/0/3 | 0/0/3 | 3/3 con provenienza o albero invariato. W18.1c candidata dopo #392: tre veri -x (3193c8f33, a61784907, 89e9d7c59), adattamenti distinti per preview privata e font effettivo delle caption table. Quattro opzioni del t…. `src/tools/os/README.md` |
| 2072 | 0/1/5 | 0/1/5 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W5.4c**. Dopo W5.4b e #307/#316/#320: consenso per destinazione/valore/programma effettivi, provider/egress prima della risoluzione; niente …. `src/config/docs/compatibility.md` |
| 2076 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Solo provenienza della review health/LAN. W13.2a considera il fix già attribuito a #2037; nessun import della UI, bind 0.0.0.0 o API Desktop in main del fork. `src/http/README.md` |
| 2077 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W15.5d**. Dopo W15.5c: sì della persona sul comando esatto, artefatto/origine/pin e hook auditati, env filtrato e B1/egress/offline; install…. `src/cli/README.md` |
| 2078 | 0/0/6 | 0/0/6 | decisione: mentions. Nessun -x/patch equivalente w11. **W37.2**. Prerequisito di attivazione W37.1: DNS/IP/pinning anche host uguale, cross-origin senza credenziali e consenso URL-data per hop; no…. `src/mentions/README.md` |
| 2080 | 0/1/1 | 0/1/1 | 1/2 con provenienza o albero invariato. **W29.2a parziale.** Da fbfe5bbb0 solo giudice facoltativo delle contraddizioni e limite più stretto, applicati alle fonti web statiche di W29.2. Stesso modello fissato, conse…. `src/http/openai-chat-completions.ts` |
| 2081 | 0/0/3 | 0/0/3 | riservati: #339. 1/3 con provenienza o albero invariato. **W18.2a A — PARZIALE preparata**: solo tre file canvas di S1 (5 hunks; 21 file/26 hunks omessi) e i fix test b441/a170, con -x separati. Limiti UTF-8/lavoro, compile-only, ca…. `grammars/tool-call.gbnf` |
| 2082 | 0/1/2 | 0/1/2 | Nessun -x/patch equivalente w11. **W28.2b**. Dopo W28.2a: lock solo sul daemon/modelli coinvolti, cancel/rollback e confine persona per root; nessuna scrittura protetta o race…. `src/tui/local-models/README.md` |
| 2083 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W22.1a**. Dopo #1840 sicura: firma/replay e identità autorizzata prima della coda, allegati bounded/tainted e upload con consenso; lock W2.1…. `src/channels/linear/README.md` |
| 2087 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W22.1b**. Dopo W22.1a: cursore/dedup/claim durevoli, quote/backoff/offline, credenziali protette e revoca; collegamento approvazioni a issue…. `src/channels/README.md` |
| 2089 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W22.1c**. Dopo W22.1b: mapping session/task/token non ambiguo, scope e cancellazione, niente allow-always persistente via canale; review con…. `src/channels/linear/README.md` |
| 2090 | 0/0/3 | 0/0/3 | Nessun -x/patch equivalente w11. **W22.1d**. Dopo W22.1c e #316/#320: scrittura solo persona, token in store validato protetto, endpoint verificato prima della chiave e env se…. `src/channels/linear/README.md` |
| 2097 | 0/0/4 | 0/0/4 | Nessun -x/patch equivalente w11. **W28.3a**. Dopo #1858: precedenze scelte persona/W4.2, metadata bounded e destinazione HF ammessa/offline; nessuna chiave a origine derivata …. `src/cli/README.md` |
| 2098 | 0/0/4 | 0/0/4 | decisione: logbook. Nessun -x/patch equivalente w11. **W30.2c**. Dopo W30.2b: consenso per app/retention e standup separato, niente cattura lock/incognito/worker, liste rifiutate anziché troncate…. `src/cli/README.md` |
| 2099 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W12.2c**. Dopo W12.2b: prezzo noto e budget totale, provider/host/local-only/Privacy Shield verificati a ogni salto; nessuna escalation per …. `src/config/config-schema.ts` |
| 2102 | 0/0/4 | 0/0/4 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W5.4b**. Dopo W5.4a: confine persona #260/#261 prima di read/save/refresh, helper/Vault sotto B1/egress/offline con byte/tempo bounded e inv…. `src/agent/tool-resource-class.ts` |
| 2104 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W23.2b**. Dopo W23.2a: audit dipendenza/lingue/artefatti, consenso prima del download, size più hash/provenienza e decoder bounded/cancel; o…. `src/runtime/composition/README.md` |
| 2105 | 0/0/5 | 0/0/5 | riservati: #307/#320, #334. Nessun -x/patch equivalente w11. **W7.3a**. Dopo #1887, W7.2d e #316/#320: consenso host non amplia B1/projects.constraints, config Git effettiva e ogni push URL/redirect riva…. `docs/user/settings-reference.md` |
| 2106 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W15.5e**. Obiettivo effimero già più ristretto in #321/#327; non sostituirlo: upstream member apre read/chat e lastingToken crea launch-clie…. `src/cli/README.md` |
| 2107 | 0/0/4 | 0/0/4 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W19.6**. Dopo W19.5 e #307/#316/#320/#323: origine umana indipendente da owner bearer, job/chat/categoria verificati, valore mai in history/…. `src/agent/batch-executor.test.ts` |
| 2109 | 0/0/4 | 0/0/4 | 4/4 con provenienza o albero invariato. **Port parziale W27.2b**. Dipendenze attive fra task one-shot della stessa chat e nascita. Barriera dal v5 nel claim e nuova attestazione alla FIFO. Hold e fuse di #2063 esten…. `src/cli/task-board-command.test.ts` |
| 2113 | 0/1/2 | 0/1/2 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W19.7**. Dopo W19.6 e W25.1a: fiducia per hash del plugin/comando, env/marcatore protetti, B1/egress/sandbox per spawn e wake; no guest, quo…. `src/plugins/README.md` |
| 2114 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. Port W39.1 con due cherry-pick -x. Installazione esplicita, verifica del manifest per piattaforma, letture limitate e processo senza credenziali. Verifica. `src/cli/diarize-command.test.ts` |
| 2121 | 0/0/2 | 0/0/2 | Nessun -x/patch equivalente w11. **W28.3b**. Dopo W28.3a: migrazione del fork non sostituita dal numero versione upstream; mantenere scelte esplicite, prezzi/pin/Codex W4.2 e …. `docs/user/settings-reference.md` |
| 2123 | 0/0/1 | 0/0/1 | riservati: #307/#320. Nessun -x/patch equivalente w11. **W7.4a**. Dopo #1910 e W7.3a: B1 deterministica superiore, reviewer sotto policy/offline/Privacy Shield, nessun allow su errore o da child. L…. `docs/user/security-rules.md` |
| 2124 | 0/0/1 | 0/0/1 | decisione: logbook. Solo provenienza della review cap 50 app. W30.2c tratta rifiuto anziché troncamento; nessuna seconda assegnazione, UI Desktop o nuovo consenso implicito. `src/http/README.md` |
| 2125 | 0/0/1 | 0/0/1 | Nessun -x/patch equivalente w11. **W22.1e**. Dopo W22.1d: mostrare solo canale effettivamente abilitato, identità/config protette e nessun collegamento child o promessa di API…. `src/channels/linear/README.md` |
| 2127 | 0/0/1 | 0/0/1 | decisione: mentions. Nessun -x/patch equivalente w11. **W37.3**. Prerequisito di attivazione W37.1: stesso inventario path reali/protetti e budget su entrambe le strade, no fallback che aggira rea…. `src/tui/file-mentions/README.md` |
| 2129 | 0/0/2 | 0/0/2 | decisione: mentions. Nessun -x/patch equivalente w11. **W37.4**. Dopo W33.2, prerequisito di W37.1: non fotografare una sola volta le radici, filtrare alias/junction/cwd omessa e inventari del for…. `src/mentions/README.md` |
| 2130 | 0/0/4 | 0/0/4 | riservati: #334. Nessun -x/patch equivalente w11. **W22.2e**. Dopo W22.2d e W33.4: formato da magic completo, byte/entry/depth/cancel bounded e path reali prima dei reader, blocco prudente sug…. `src/tools/README.md` |
| 2131 | 0/0/1 | 0/0/1 | riservati: #334. 1/1 con provenienza o albero invariato. **W33.4 portata** con provenienza -x dopo W33.2 e W33.3. Verificati stringa/array/trim e percorso effettivamente aperto, input protetti, outside-folder, stato e guest prima de…. `src/tools/read-scope/reply-attachments.test.ts` |
| 2132 | 0/1/13 | 0/0/13 | #440, vedi perimetro del lotto. riservati: #307/#320, #341. 1/14 con provenienza o albero invariato. Non importare il contenitore: includerebbe funzioni rinviate e riscriverebbe adattamenti del fork. Scegliere sottoserie e prerequisiti sotto. `package-lock.json` |
| 2139 | 0/0/1 | 0/0/1 | decisione: logbook. **B, in coda con W30.2c.** La CLI deve rifiutare l’aggiunta della 51ª app e i nomi oltre 200 unità UTF-16 in entrambe le liste, esclusioni e solo titolo. Verificare che un rif…. `src/cli/logbook-command-more.ts` |
| 2143 | 0/0/1 | 0/0/1 | decisione: logbook. **B, dopo #2139.** Il parser delle preferenze rifiuta l’intera modifica se un nome supera 200 unità UTF-16 dopo il trim. Provare 200 e 201 per entrambe le liste, compresa una …. `src/logbook/logbook-preferences.test.ts` |
| 2147 | 0/0/1 | 0/0/1 | da confrontare con il comportamento del fork prima del port. `src/cli/index-help.test.ts` |
| 2149 | 0/0/1 | 0/0/1 | 1/1 con provenienza o albero invariato. `src/cli/models-search-command.test.ts` |
| 2153 | 0/0/2 | 0/0/2 | #441, port o equivalenza documentata. `src/tui/rail-session-list.test.ts` |
| 2154 | 0/0/1 | 0/0/1 | #441, port o equivalenza documentata. `src/tui/providers/providers-orchestrator.ts` |
| diretto | 0/2/2 | 0/2/2 | release e distribuzione dell’originale; mantenere la versione del fork. `package-lock.json` |

## Esito dei commit puliti fuori dalle aree riservate

| SHA | Upstream | Esito |
|---|---|---|
| `4ac920e76a` | 1563 | Attende il probe di identità del server della serie B7b3. |
| `cb16265b4a` | 1573 | Integrazione sospesa dal triage #263; la selezione del servizio richiede convalida dell’origine. |
| `f72e0a3844` | 1576 | Il consenso persistito per il fallback resta rinviato nella serie B7a4. |
| `540496bb2b` | 1598 | #440, commit eddff23e7. |
| `314a4598d6` | 1622 | Estende i metadati a ogni evento analytics. Richiede revisione separata degli eventi trasmessi e dell’opt-out. |
| `8e0c95796a` | 1660 | #225 contiene il comando /runmode; il delta meccanico residuo è nella fixture della pagina iniziale. #441 registra la verifica. |
| `e0d2d6dfc6` | 1661 | Dipende dalle schermate di import e consenso C3a/C3b. |
| `89aecbec04` | 1670 | Il testo indirizza a un passo del wizard C3 ancora assente. |
| `44b9ddd2e3` | 1675 | Screen capture introduce processi host e una nuova superficie di acquisizione. Richiede il gruppo sicurezza e verifiche su piattaforme reali. |
| `ad4080f058` | 1688 | La separazione delle credenziali tra account Composio è rinviata in #262. |
| `046e038228` | 1703 | Imporrebbe la politica di aggiornamento dell’originale e sospenderebbe la distribuzione Windows del fork. |
| `58ced8698d` | 1704 | Area esclusiva telephony. Vedi [Da decidere](#da-decidere). |
| `262c5d6522` | 1733 | Cambia delega e filtri degli strumenti dei worker. Confrontare con C1 e l’ammissione dei processi del fork. |
| `43ed53606c` | 1733 | Cambia delega e filtri degli strumenti dei worker. Confrontare con C1 e l’ammissione dei processi del fork. |
| `eb55ac178e` | 1569 | La rotta approvazioni del fork chiama già flushHeaders. Nel port parziale verificare separatamente il momento di apertura degli altri flussi. |
| `3296004ef0` | 1612 | Provenienza già registrata; conservare la documentazione della sandbox specifica del fork. |
| `1fb57d01aa` | 1623 | Documenta un flag del desktop che presuppone il bridge per le pagine MCP. |
| `7b38db07fe` | 1702 | La fixture richiede il campo startPaused delle attività create dal trigger mail; verificare prima la funzione della serie. |
| `5fa2a2dec6` | 1708 | Test del filtro della cronologia memoria. Valutare insieme all’implementazione e ai suoi ambiti di lettura. |
| `eb811a1301` | 1745 | La politica di budget sul modello del turno attraversa agent-loop e routing; riesaminare insieme ai pin e ai fallback del fork. |
| `70d4dca36f` | 1746 | Il fork ha già adattato il cambio di indirizzo in #222. Riesaminare il residuo in providers-wizard-target prima di cambiare il binding delle credenziali. |
| `3144ea3145` | diretto | Rilascio o workflow binari dell’originale; mantenere le versioni e distribuzioni del fork. |
| `315d8b53c9` | diretto | Rilascio o workflow binari dell’originale; mantenere le versioni e distribuzioni del fork. |
| `ece2b0a0e7` | 1834 | Modifica il controllo degli import per il validatore dei peer RPC. Portare solo insieme al supporto RPC pertinente. |
| `cd935c761a` | 1821 | La descrizione promette il bridge Canvas, che il fork non ha attivato. |
| `fc15acf31d` | 1882 | Aggiornamento binario Core. Attende la verifica di provenienza e compatibilità di W32. |
| `b3adea58e5` | 1792 | La fixture richiede il protocollo dello strumento shell, area riservata. |
| `7ce42118ed` | 1863 | Eccezione nel controllo degli import per il validatore Telegram della serie guest. |
| `5a9f2c2423` | 1877 | La variabile documentata appartiene al risolutore dei segreti tramite processo figlio. |
| `4e7077375b` | 1889 | La forma config include override della directory modelli e adattatori. Importare insieme a parsing, persistenza e caricamento. |
| `4b6e3b8219` | 1766 | Presuppone che profili e worker condividano realmente la stessa superficie di esecuzione. |
| `a721dded3b` | 1931 | Documenta la doppia conferma delle approvazioni, area riservata. |
| `4446174371` | 2069 | Presuppone la nuova configurazione di sicurezza e il relativo motivo di approvazione. |
| `bf9ce5607c` | 2082 | Il pannello richiede il port completo dello spostamento della directory modelli. |
| `9120043445` | 2072 | La fixture richiede il nuovo controllo dei segreti per server registrato. Revisione di sicurezza separata. |
| `5d47d17a1c` | 2132 | #440, solo la separazione dei test, 5aca07f79. |
| `dc74427592` | 2069 | Presuppone la nuova configurazione di sicurezza e il relativo motivo di approvazione. |
| `af7569cf20` | 2080 | La fixture usa GATED_TOOL_NAMES.research, gruppo assente dal registro del fork. |
| `79c5a5904d` | 2113 | La fixture presuppone il permesso monitors e il contratto dei plugin della relativa serie. |
| `cf3a3f8c8d` | 2067 | #440, sole fixture e debito dei tipi, ddf88ef59. |

## Conteggi per area

| Area | Main P/Pu/C | Simulazione P/Pu/C |
|---|---:|---:|
| .github | 0/2/2 | 0/2/2 |
| agent | 2/2/62 | 2/2/62 |
| agent-profiles | 0/1/3 | 0/1/3 |
| analytics | 0/1/3 | 0/1/3 |
| approval | 0/2/30 | 0/2/30 |
| assets | 0/1/1 | 0/1/1 |
| atomic-mail | 0/1/3 | 0/1/3 |
| channels | 0/1/32 | 0/1/32 |
| cli | 0/1/105 | 0/1/105 |
| composio | 0/0/1 | 0/0/1 |
| compressor | 0/0/1 | 0/0/1 |
| config | 0/5/95 | 0/5/95 |
| docs | 0/1/47 | 0/0/47 |
| error-reporting | 0/1/37 | 0/0/37 |
| eval | 0/0/3 | 0/0/3 |
| fit-test | 0/0/2 | 0/0/2 |
| github | 0/0/4 | 0/0/4 |
| grammars | 0/1/12 | 0/1/12 |
| hooks | 0/1/4 | 0/1/4 |
| http | 0/4/91 | 0/4/91 |
| i18n | 0/0/2 | 0/0/2 |
| imap-mail | 0/0/4 | 0/0/4 |
| import | 0/2/9 | 0/2/9 |
| integrations | 0/2/3 | 0/2/3 |
| llm | 1/1/54 | 1/1/54 |
| llm/provider | 1/0/44 | 1/0/44 |
| local-llm | 3/1/38 | 3/1/38 |
| logbook | 0/0/10 | 0/0/10 |
| mcp | 0/0/12 | 0/0/12 |
| memory | 0/1/10 | 0/1/10 |
| mentions | 0/0/13 | 0/0/13 |
| native | 0/0/1 | 0/0/1 |
| packaging | 0/1/1 | 0/1/1 |
| plugins | 0/2/7 | 0/2/7 |
| policy | 0/0/2 | 0/0/2 |
| privacy | 0/0/10 | 0/0/10 |
| prompt | 2/3/43 | 2/3/43 |
| recipes | 0/0/7 | 0/0/7 |
| replay | 0/0/1 | 0/0/1 |
| root | 0/3/24 | 0/3/24 |
| runtime | 0/3/126 | 0/3/126 |
| sandbox | 0/0/25 | 0/0/25 |
| scheduler | 0/0/4 | 0/0/4 |
| scripts | 0/6/5 | 0/5/5 |
| sdk | 0/0/2 | 0/0/2 |
| session | 1/0/26 | 1/0/26 |
| setup-share | 0/0/6 | 0/0/6 |
| sidecar | 0/0/8 | 0/0/8 |
| skills | 0/0/10 | 0/0/10 |
| starter-skills | 0/0/3 | 0/0/3 |
| tasks | 0/0/7 | 0/0/7 |
| telephony | 0/1/0 | 0/1/0 |
| test-setup.ts | 0/0/2 | 0/0/2 |
| tools/README.md | 0/0/12 | 0/0/12 |
| tools/app | 0/0/3 | 0/0/3 |
| tools/audio | 0/0/1 | 0/0/1 |
| tools/browser | 0/1/7 | 0/1/7 |
| tools/canvas | 0/1/1 | 0/1/1 |
| tools/conversation | 0/0/1 | 0/0/1 |
| tools/describe-tool-call.test.ts | 0/1/1 | 0/1/1 |
| tools/describe-tool-call.ts | 0/1/5 | 0/1/5 |
| tools/docs | 0/0/4 | 0/0/4 |
| tools/files | 0/0/14 | 0/0/14 |
| tools/fusion | 0/1/60 | 0/1/60 |
| tools/github | 0/0/4 | 0/0/4 |
| tools/logbook | 0/0/2 | 0/0/2 |
| tools/memory | 0/0/2 | 0/0/2 |
| tools/os | 5/3/112 | 5/3/112 |
| tools/read-scope | 0/0/15 | 0/0/15 |
| tools/research | 0/0/4 | 0/0/4 |
| tools/skill | 0/0/1 | 0/0/1 |
| tools/subagent | 0/0/14 | 0/0/14 |
| tools/tasks | 0/0/2 | 0/0/2 |
| tools/tool-contract-conformance.test.ts | 0/2/16 | 0/2/16 |
| tools/tool-output-spill.test.ts | 0/0/1 | 0/0/1 |
| tools/tool-registry.ts | 0/0/4 | 0/0/4 |
| tools/tool-roles.test.ts | 0/0/2 | 0/0/2 |
| tools/tool-roles.ts | 0/0/2 | 0/0/2 |
| tools/tool-search | 0/0/2 | 0/0/2 |
| tools/tool-secret-use.test.ts | 0/0/1 | 0/0/1 |
| tools/tool-secret-use.ts | 0/0/1 | 0/0/1 |
| tools/ui | 0/0/2 | 0/0/2 |
| tools/unknown-argument-guard.test.ts | 0/0/4 | 0/0/4 |
| tools/verify | 0/0/5 | 0/0/5 |
| tools/video | 0/0/1 | 0/0/1 |
| tools/vision | 0/0/1 | 0/0/1 |
| tracing | 0/0/2 | 0/0/2 |
| tui | 4/12/89 | 4/11/89 |
| types | 0/0/1 | 0/0/1 |
| update | 0/1/1 | 0/1/1 |

## Seconda ricognizione del 4 dicembre

**Rettifica del 7 dicembre 2026 (notte 2).** Anche questa ricognizione ereditava il vincolo errato: #307/#320/#334/#337/#339/#341 e W5.3 (#351) erano già unite il 1 dicembre. Le 115 PR upstream non erano bloccate da PR aperte e passano alla valutazione normale; la coda storica «Bloccate dai perimetri» e il rinvio W18.3 per #334 non costituiscono prerequisiti attuali. Restano validi i requisiti funzionali e di sicurezza da verificare su main e la scelta del proprietario sulle sole aree esclusive `src/imap-mail`, `src/telephony`, `src/mentions`, `src/logbook`. I numeri e le note originarie sono mantenuti come storia.

Le proposte seguenti partono da `c8ab3a18f84adf371765311b367b73895ae268c1`. Il confronto usa upstream `dc5edee2ff7ed38b06fc67c1b40d6e5760e04f0d`. Per ripeterlo eseguire `npm run --silent upstream:status -- --fork-ref c8ab3a18f84adf371765311b367b73895ae268c1 --upstream-ref dc5edee2ff7ed38b06fc67c1b40d6e5760e04f0d`.

| Misura dei commit | Totale | Identici | Presenti | Puliti | Conflitti |
|---|---:|---:|---:|---:|---:|
| Prima delle proposte | 810 | 119 | 16 | 43 | 632 |
| Dopo le proposte, sullo stesso main | 810 | 119 | 16 | 43 | 632 |

### Seguiti presenti su main

| Seguito | Merge | Verifica |
|---|---|---|
| A1, [#348](https://github.com/Edo771977/Atomic-Agent/pull/348) | `d34521911` | L’apertura del watcher e lo stat iniziale condividono la grace. Il manager ferma in parallelo i watcher cambiati. I test di handover coprono release e radice sana. |
| A2, [#350](https://github.com/Edo771977/Atomic-Agent/pull/350) | `d49bfea1a` | Mediana di cinque chiamate per percorso e rapporto inferiore a 6. Nella prova di mutazione della PR il ripristino del costo precedente ha fatto fallire 36 casi su 54. |
| A3, [#349](https://github.com/Edo771977/Atomic-Agent/pull/349) | `ae7115567` | I due comparatori invertiti nella PR hanno fatto fallire due casi ciascuno, uno per ordine di inserimento. La regola completa rimane in formation.md. |

La nuova esecuzione combinata di scheduler, runtime, tasks, LLM, memory e manifest Windows ha dato **7.928 passati, 4 falliti e 2 saltati**. La ripetizione su codice main ha riprodotto gli stessi quattro fallimenti. Tre sono errori Windows EPERM nella creazione dei link simbolici. Il quarto è un valore non definito nella verifica della regola write-out per il worker Fusion. Per ripetere: `npx vitest run src/runtime/project-instructions.test.ts src/runtime/project-trust.test.ts src/runtime/composition/runtime-egress-guard.test.ts`.

### Ordine di revisione delle nuove PR

| PR | Livello | Perimetro e dipendenze |
|---|---|---|
| [#445](https://github.com/Edo771977/Atomic-Agent/pull/445) | Solo CI | Decisione #1600. Il controllo predefinito usa il canale di release dell’originale. |
| [#447](https://github.com/Edo771977/Atomic-Agent/pull/447) | Solo CI | Decisione #1675. Backend e permessi di cattura e input da distinguere per piattaforma. |
| [#448](https://github.com/Edo771977/Atomic-Agent/pull/448) | Solo CI | Decisione #1703. Serve la politica di distribuzione del proprietario. |
| [#446](https://github.com/Edo771977/Atomic-Agent/pull/446) | Sensibile | #1622. Vocabolario della superficie analytics anche senza identificatori di installazione, trasporto finto nei test. Indipendente da #1600. |
| [#449](https://github.com/Edo771977/Atomic-Agent/pull/449) | Sensibile | W21.3/#2048. Verifica dell’identità Telegram già in #432, dopo il replay Discord limitato alle DM. |
| [#450](https://github.com/Edo771977/Atomic-Agent/pull/450) | Normale | W28.3a/#2097. Consigli locali nel catalogo e nel pannello dopo W28.3/#1858. Il port completo richiede anche impostazioni, routing e provenienza dei metadati remoti. |
| [#451](https://github.com/Edo771977/Atomic-Agent/pull/451) | Sensibile | W20.2/#1938. Offerte, nascita della sessione e richiesta nei bridge Discord, Slack e Teams già presenti in #426. |

Su 21 coppie di branch, git merge-tree trova tre conflitti esclusivamente documentali. Nella #446 conservare le decisioni adiacenti del triage per #1600 (#445), #1622 e #1703 (#448). Fra #446 e #450 conservare entrambi i paragrafi aggiunti a fork-differences.md. I file di codice e il manifest Windows si combinano automaticamente. Le suite mirate e i quattro controlli statici sono riportati nelle rispettive descrizioni.

### Prerequisiti e scelte per la ripresa

| Wave | Stato verificato sulla base | Prossimo lavoro |
|---|---|---|
| W9.2, W30.1, W30.1a | La [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) contiene già regole per percorso e preferiti. | Revisionare la PR esistente prima del port #1999. |
| W12.2 e sotto-wave, W12.3 | W12.1 è presente. `fallback-local-question-deferred.test.ts` mantiene assente la rotta di consenso e `no-silent-local-fallback.integration.test.ts` protegge il fallback attuale. | Completare il consenso locale non delegabile B7a4 prima di #1793, poi #1966, #2003, #2099, #2067, #1948 e separatamente #1896/#1986. |
| W13.1–2 | La gestione owner del server è presente. La condivisione richiede un listener e token dedicati ai dispositivi. | Separare ammissione dell’operatore, token di condivisione e revoca prima di #1856, #2002, #1875, #2037. |
| W18.3 | Il backend LSP di #1905 richiede modifiche a `read-scope-targets.ts`, nel perimetro #334. | Riprendere dopo la riapertura di quel perimetro e la verifica del processo server. |
| W20–21 | #426 contiene già i grant per i tre canali. #432 contiene lo stato Telegram e replay Discord solo nelle DM autorizzate. | Il fork di Slack e il replay nei gruppi richiedono ancora prova della provenienza e del pubblico. |
| W22.1 e W22.2 | `linear-activation-held.test.ts` verifica l’assenza del listener, delle route e del dispatcher. In produzione sono presenti firma e ammissione pura. | Integrare credenziali, sessione, taint e consenso prima dei seguiti Linear o dei permessi guest. |
| W23 e W24 | Il catalogo degli strumenti non espone l’indice C4a. Il file-index della TUI serve i riferimenti locali. | [C4a](c4a-files-index.md) precede #1785 e OCR; C4b e W23.1 precedono il mirror e il loader nativo. |
| W28.2 | Il detector di W28.1 è presente. #1889 tocca 17 file. Il port deve coordinare CLI, handler, parser, shape/config, backend paths e gestione degli spostamenti. | Avviabile per progettazione, rinviata oltre il limite di cinque file specifici. Separare scelta canonica dell’operatore e transazione di copia/rollback prima di #2036/#2082. |
| W28.3a/b | #450 porta la parte consultiva. Il runtime usa l’identità del file locale verificata da `readManagedModelSampling`. | La parte configurabile di #2097 e la migrazione #2121 richiedono precedenze e consenso per eventuali accessi remoti. |
| W30.2 | Il logbook è una delle quattro aree riservate alla decisione del proprietario. | Attendere la decisione e i prerequisiti C4a, #281 e W30.1. |
| C1 e Fusion | `run-checkpoint.ts` e la ripresa per nascita coprono la parte locale di #1759/#1866/#1918. #1949 è già adattata. | Per lo streaming dei percorsi serve la ricevuta per chiamata. C1e richiede ancora prezzo e limite dei figli attivi; la patch coinvolge anche gli step riservati. |

### Conteggio operativo delle PR upstream

La tabella assegna ogni PR con almeno un commit sorgente nella storia confrontata a una sola coda. I commit diretti restano nel conteggio Git sopra. Sono incluse le PR di cui tutte le patch sono identiche. Per i casi non rivisti manualmente si tratta di una classificazione di lavoro. Si considerano prima equivalenza/provenienza integrale senza riserva documentata, poi percorsi riservati nelle patch residue, rinvii espliciti o aree esclusive, infine il piano. Il conteggio grezzo delle PR con almeno una patch non identica su percorsi riservati è 115. La coda esclusiva ne contiene 59 dopo aver tenuto conto dei commit con provenienza e delle equivalenze documentate. I port indicati come parziali rimangono in coda. La colonna proposta presuppone l’accettazione delle decisioni B, con W28.3a ancora parziale.

| Stato | Main | Dopo accettazione delle proposte |
|---|---:|---:|
| Già nel fork | 175 | 176 |
| Bloccate dai perimetri | 59 | 59 |
| Rinviate | 36 | 39 |
| Pianificate | 79 | 79 |
| Da valutare | 4 | 0 |
| Totale | 353 | 353 |

**Già nel fork su main**. 1540, 1560, 1561, 1566, 1574, 1577, 1585, 1586, 1588, 1589, 1590, 1591, 1594, 1595, 1596, 1598, 1602, 1604, 1608, 1610, 1611, 1612, 1613, 1615, 1616, 1618, 1621, 1626, 1633, 1634, 1635, 1636, 1637, 1640, 1643, 1647, 1649, 1652, 1659, 1660, 1662, 1667, 1673, 1678, 1681, 1685, 1686, 1689, 1692, 1695, 1696, 1709, 1710, 1711, 1712, 1713, 1715, 1716, 1720, 1722, 1723, 1724, 1725, 1726, 1727, 1728, 1729, 1730, 1732, 1737, 1742, 1743, 1744, 1748, 1750, 1761, 1771, 1772, 1775, 1776, 1777, 1778, 1779, 1780, 1781, 1788, 1794, 1796, 1798, 1799, 1800, 1804, 1805, 1807, 1810, 1814, 1816, 1817, 1820, 1826, 1828, 1829, 1830, 1831, 1833, 1837, 1839, 1841, 1847, 1848, 1849, 1854, 1857, 1859, 1860, 1862, 1864, 1866, 1868, 1870, 1873, 1879, 1884, 1903, 1904, 1906, 1907, 1908, 1911, 1913, 1917, 1918, 1919, 1920, 1925, 1928, 1933, 1934, 1935, 1938, 1940, 1942, 1949, 1951, 1953, 1954, 1955, 1965, 1969, 1970, 1973, 1976, 1977, 1981, 1982, 1983, 1985, 1989, 1992, 1994, 1995, 2013, 2016, 2022, 2035, 2048, 2051, 2070, 2071, 2076, 2114, 2131, 2149, 2153, 2154.

**Pianificate su main**. 1570, 1630, 1646, 1670, 1672, 1700, 1702, 1705, 1708, 1714, 1740, 1745, 1746, 1757, 1759, 1766, 1773, 1774, 1806, 1824, 1832, 1840, 1843, 1856, 1858, 1869, 1872, 1875, 1876, 1882, 1889, 1892, 1895, 1916, 1922, 1923, 1926, 1930, 1947, 1948, 1950, 1961, 1962, 1966, 1972, 1984, 1986, 1987, 1993, 1999, 2002, 2003, 2005, 2023, 2026, 2037, 2041, 2045, 2047, 2049, 2052, 2063, 2065, 2066, 2067, 2068, 2077, 2080, 2082, 2083, 2087, 2089, 2090, 2097, 2104, 2109, 2121, 2125, 2147.

**Rinviate su main**. 1562, 1563, 1569, 1573, 1576, 1578, 1579, 1609, 1687, 1688, 1704, 1707, 1719, 1784, 1785, 1787, 1793, 1821, 1883, 1886, 1896, 1914, 1921, 1944, 2031, 2044, 2055, 2078, 2098, 2099, 2106, 2124, 2127, 2129, 2139, 2143.

**Bloccate dai perimetri su main**. 1606, 1623, 1624, 1638, 1639, 1642, 1661, 1671, 1679, 1680, 1691, 1694, 1697, 1733, 1756, 1769, 1792, 1819, 1825, 1827, 1834, 1855, 1861, 1863, 1867, 1877, 1887, 1901, 1905, 1909, 1910, 1927, 1931, 1936, 1939, 1945, 1963, 1975, 1988, 1991, 2001, 2007, 2024, 2030, 2036, 2040, 2054, 2061, 2062, 2069, 2072, 2081, 2102, 2105, 2107, 2113, 2123, 2130, 2132.

**Da valutare su main**. 1600, 1622, 1675, 1703.

### Indice di ripresa delle PR pianificate

La colonna centrale riporta il prerequisito o perimetro del triage. Il percorso a destra localizza sul main esaminato la prima intersezione di produzione con la patch. La sua presenza da sola non attesta che una feature sia completa. Le decisioni verificate in questa tornata sono nella tabella delle wave qui sopra.

| PR upstream | Perimetro da verificare prima del port | File di produzione comune |
|---|---|---|
| 1570 | W16.2 candidata parziale: versioni testuali dell'ultima domanda in SQLite con limiti per byte, nascita/revisione, lock e privacy. Le branche profonde o con strumenti restano rinviate. Contratto e fonti. | `src/http/route-rollback-last-turn.ts` |
| 1630 | Rinviata di nuovo in #276 (B6b): il client forza network:true anche senza consenso e in offline; mancano host consentiti applicati al processo e inventari protetti del fork. Sei commit MCP esaminati, nessun codice importato. Prove. | `src/sandbox/os-sandbox.ts` |
| 1646 | Rinviata in #255 (B3): ACP avvia il runtime anche con ATOMIC_AGENT_TOOL_CHILD=1 e attribuisce approvazioni worker non correlate alla sola chat occupata; upstream permette grant always dall'editor. Tre prove isolate falliscono. Rivedere tutti e tre i commit del ramo, non solo il secondo genitore del merge finale. Nessun commit importato. | `src/cli/index.ts` |
| 1670 | Rinviata (C3d, #233) per dipendenza da C3a/C3b/C3c: il testo rimanda al passo dei fatti assente. I controlli confermano che la schermata e solo informativa e non avvia import. Nessun codice di produzione importato. Prove. | `src/tui/onboarding/onboarding-import-step.tsx` |
| 1672 | Rinviata in #268 (B5b): nuovi script di installazione Baileys/protobufjs; testo senza cornice e auth/QR fuori dagli inventari protetti. Nessun codice o dipendenza importato. Prove. | `src/channels/channel-catalog.ts` |
| 1700 | Rinviata (C4b, #233), dipende da C4a: loader nativo senza percorso fidato fissato; reranker LAN senza policy e mascheramento. Fallback e blocco offline verificati; nessuna dipendenza nuova. Il commit non integra la ricerca della memoria. Nessun codice importato. Prove e riapertura. | `src/config/env-settings.ts` |
| 1702 | Rinviata in #267 (B5a) con #1719: identita ambigua e auto-start senza prova della persona; nessun commit importato. Prove. | `src/atomic-mail/atomic-mail-trigger.ts` |
| 1705 | Rinviata in #253 (B3): le sessioni MCP non sono legate al token e la scadenza viene controllata solo durante initialize; prove isolate riproducono riuso owner-to-member e accesso dopo un'ora di inattivita. Prima servono ownership, quote per token/globali, chiusura temporizzata degli stream e scope read espliciti. Nessun commit importato. | `src/cli/serve-args.ts` |
| 1708 | B7a1: ancora rinviata; prove del restore upstream falliscono su scope e stato del merge; la rotta reale ripristina anche con memory.notes.enabled=false. Manca inoltre una decisione della persona non delegabile al processo agente. Nessun codice di produzione importato; test di assenza e prove. | `src/http/route-memory-history.ts` |
| 1714 | B7b1: importati gzip e redirect con DNS verificato e consenso per hop; JavaScript rinviato: mancano controlli per tutte le subrequest e un limite di memoria. Prove. | `src/tools/os/index.ts` |
| 1740 | Verificare il delta specifico rispetto alla riga del rapporto precedente. | `src/config/settings-docs.generated.ts` |
| 1745 | B7b, seguito di #1562/#1563 e ato-1559: non aprire una serie concorrente. Importabile quando /props autenticato usa provider/host/egress/offline del fork, LAN resta remota e modello, prezzo, grammar e ricevuta coincidono; separare eventualmente il primo fix sul modello senza attivare il probe. | `src/llm/run-mode/resolve-run-mode.ts` |
| 1746 | Due trailer in #222; gli altri due sono adattamenti giÃ  presenti: storedProviderFileEntry legge il file senza chiavi ambientali risolte e storedEntryAtBaseUrl rivaluta la destinazione. #241 estende il vincolo alle chiavi native. Nessun - per gli ultimi due in git cherry: equivalenza comportamentale documentata, non identitÃ  di patch. | `src/tui/providers/providers-wizard-target.ts` |
| 1757 | Coordinare con C1: filtrare eventi per chat/token, mascherare credenziali prima di SSE/AG-UI/TUI e mantenere i campi e l'attribuzione worker del fork. Il breve deve essere limitato e dato non fidato. | `src/agent/agent-contract.ts` |
| 1759 | W34.1 porta i tre S con -x. Report locale per progetto e conteggi dei tentativi, anche falliti. La proiezione SSE dei percorsi resta parziale per assenza di una ricevuta Fusion legata alla chiamata. Prove. | `src/http/openai-chat-completions.ts` |
| 1766 | Riservata a C1 con #1774/#1824. Pubblicare i testi solo quando i profili sono realmente abilitati e possono solo restringere i permessi; il test plugin non prova l'ereditarietÃ  delle autorizzazioni. | `src/plugins/plugin-bundle.ts` |
| 1773 | B7b con #1745: distinguere URL effettivo managed/esterno senza nuovi probe diretti; test su alias, LAN, scelta per turno e attribuzione nelle ricevute. | `src/llm/run-mode/resolve-run-mode.ts` |
| 1774 | C1 con #1766/#1824: file/config/plugin hanno fiducia verificata; profilo e modello possono solo restringere policy B1, tool, provider e cartelle del turno padre, mai ripristinare permessi negati. | `src/runtime/composition/runtime-tool-catalog.ts` |
| 1806 | Port parziale W31 dopo B7b2: risoluzione canonica del fork, fonte chiusa sullo streak e tag senza nome o fingerprint nuovo. MCP resta irrisolto senza inferire server/tool dal testo; suppression near-miss invariata, nessun cambio al riconoscitore. | `src/agent/policies/unregistered-tool-source.ts` |
| 1824 | C1 con #1774: validare precedenze, fiducia, allowlist che restringe e modello ammesso dal padre; nessuna refactor che aggiri i gate worker/journal del fork. | `src/tools/fusion/fusion-delegate.ts` |
| 1832 | C1, dopo il codice effettivamente importato: descrivere soltanto le parti presenti e le divergenze del fork; nessuna promessa di subagent.run finchÃ© la serie non supera i controlli dell'albero. | Nessun file TS di produzione in comune. |
| 1840 | Requisiti conservati: firma/replay, identita verificata e allowlist per avvio, contenuto incorniciato/taint, consenso a pubblicare e B1/egress; token protetti anche dai child, nessun child capace di approvare tramite commento. W22.1, **base parziale di ammissione pura**: tre S con -x, firma/identita/dedup bounded e frame verificati; canale, credenziali, turni e pubblicazione restano disattivi. Non completa #1840 e non sblocca i seguiti. Prove e gate. | `src/channels/channel-catalog.ts` |
| 1843 | Candidata W21.2 parziale: replay del testo nei soli DM verificati per owner, bot, sessione e nascita. Cursore durevole e limiti per READY, nessun replay offline; gruppi, comandi e allegati rinviati. Prove. | `src/channels/discord/discord-api.ts` |
| 1856 | W13 da sola: decisione operatore non falsificabile (#235), token minimo separato dalla serve key, scope/quote/body/timeout e revoca; nessun proxy remoto che aggiri B1, read taint, egress, offline o Privacy Shield. Non implementa A2A/ACP. | `src/cli/models-command.ts` |
| 1858 | **W28.3 parziale.** Da b53a2f204 lettura bounded dei soli campi sampling nell'header GGUF del modello di catalogo attestato sul listener chat di Atomic Core. Opt-in, precedenze richiesta/ambiente e pin di turno preservati. Indipendente da W28.2: il percorso dei pesi di catalogo esiste e non viene modificato. File sibling, esterni e ramo legacy restano fuori. | `src/config/config-schema.ts` |
| 1869 | W14: solo dati minimi ammessi, mai username/path/credenziali a provider remoto; endpoint effettivo loopback verificato e nessuna mutazione del prefisso stabile dentro il turno. LAN e llama esterno seguono B7b. | `src/cli/trace-command.ts` |
| 1872 | **W28.1 parziale.** Da 408a3c68f il detector per tre URL di metadati su 127.0.0.1, solo da comando esplicito W28.1a. GET senza segreti, deadline unica, risposta limitata e policy prima della rete. Onboarding e salvataggio rinviati: le voci llm.providers entrano nel registro normale delle inferenze. Vincolo origine #241 e rinvio B7b3 preservati. | `src/i18n/en.ts` |
| 1875 | W13, seconda sottoserie dopo model share: prova della persona locale non falsificabile tramite tunnel/owner ereditato; token digest e scadenza, ruoli/scopes e visibilitÃ  incognito del fork su tutte le rotte. Non riattivare /api/secrets o approvazioni persistenti #235/#260. | `src/http/auth-throttle.ts` |
| 1876 | W30 da sola: input/azioni legati alla chat e al turno correnti, scelta modello sotto policy provider/host e prezzo del fork; niente attivazione implicita di CLI/OAuth #261, file preferiti con dimensioni e scritture controllate. | `src/tui/app-key-bindings.ts` |
| 1882 | W32: non aggiornare binari in questo triage. Verificare provenienza/hash e supporto Windows/CPU/GPU, compatibilitÃ  delle sessioni e rollback prima del pin del fork. | `src/local-llm/core/core-sessions.ts` |
| 1889 | W28, sottoserie dopo detection: confine operatore non concedibile, path canonici e niente stato/config protetti, stop durante uso e rollback atomico su errore; nessun child puÃ² cambiare destinazione eseguibili/modelli. | `src/config/config-shape.ts` |
| 1892 | C1: retry/cancel non puÃ² aumentare profonditÃ , figli, spesa, scope o provider del padre; conservare liveness managed e non riavviare un server esterno B7b. Il rinnovo tecnico non risolve i permessi dell'albero. | `src/runtime/composition/runtime-tool-catalog.ts` |
| 1895 | **W29.2 parziale.** Tool runtime con fonti statiche esplicite tramite B7b, modello fissato con consenso, Privacy Shield per chiamata, budget aggregato e writer #281. Rimangono fuori pianificazione/ricerca automatica, render, documenti e frame HTTP/TUI. Provenienza nella riga W29.2. | `src/tools/research/evidence-check.ts` |
| 1916 | Nessun -x/patch equivalente w11. **W22.2a**. Dopo #1863: negare memoria privata prima della costruzione del prompt; nessun riuso di vault, summary o scope owner. Conservare C1 e W11.1. | `src/agent/turn/turn-memory-context.ts` |
| 1922 | **W20.1 parziale**. Etichette abbreviate al centro, scope visibile e binding owner precedente all’offerta. /fork rimane nel DM del proprietario (#405); il suggerimento upstream sui permessi dei forum non si applica. | `src/channels/telegram/approval-bridge.ts` |
| 1923 | Nessun -x/patch equivalente w11. **W5.4a**. Dopo W5.3: non riabilitare CLI/API #260; input nascosto e nomi dei riferimenti non chiudono lettura/cancellazione child. One-shot e masker condiviso dopo #307/#316/#320. B4a. | `src/cli/config-secrets-command.ts` |
| 1926 | Verificare il delta specifico rispetto alla riga del rapporto precedente. | Nessun file TS di produzione in comune. |
| 1930 | Nessun -x/patch equivalente w11. **W15.4a**. Dopo #316/#320/#323 e basi W13.1/W13.2: portare soltanto il formato realmente supportato; non stampare bearer owner/launch in argv o helper. La sola quotatura non maschera token incorporati; conservare #327 e i suoi filtri. | `src/cli/cloudflared.ts` |
| 1947 | **W10.2b, port parziale del repair con -x**; S 613b1f7ec640b7e32ec0a9d7ecd0b2af38c820d5. Notice anche nel chat template e nel rebuild del link del fork; analytics non importati. Prove e perimetro. Dopo W10.2a/#1837: repair di sola prosa senza dispatch né format proof, array/GBNF/native coerenti e cancel/budget preservati. Analytics separati sotto W31, senza seconda assegnazione della PR. W10.1. | `src/agent/step/step-parsing.ts` |
| 1948 | Nessun -x/patch equivalente w11. **W12.2e**. Dopo consenso fallback riprogettato: hotkey non prova la persona e non chiude #275; decisione per chat e testo invariati, child rifiutato e nessuna persistenza implicita. B7a4. | `src/tui/tui-app.tsx` |
| 1950 | Nessun -x/patch equivalente w11. **W34.3**. Solo dopo audit #1756/#1867 e C1a-d: riusare runner del fork, grant per turno revocabile, deny B1 e budget dell'albero; subagent.run/C1e resta assente. C1e. | `src/tools/fusion/fusion-delegate.ts` |
| 1961 | W16.2 candidata parziale: versioni testuali dell'ultima domanda in SQLite con limiti per byte, nascita/revisione, lock e privacy. Le branche profonde o con strumenti restano rinviate. Contratto e fonti. | `src/http/http-scopes.ts` |
| 1962 | Nessun -x/patch equivalente w11. **W15.4b**. Dopo #320/#323 e W15.4a: binario e scelta operatore attendibili; conservare sei rotte, identità serve/processo, revoca e ambiente #321/#327, senza login o installazione automatici. | `src/cli/launch-command.ts` |
| 1966 | Nessun -x/patch equivalente w11. **W12.2a**. Dopo #326 e W12.2/#1793: capacità effettiva, modello pin e policy/egress su ogni salto; nessun cloud implicito per local-only, budget condiviso e incognito. Non risolve consenso B7a4. | `src/runtime/bootstrap.ts` |
| 1972 | Nessun -x/patch equivalente w11. **W8.1a**. Consegnare a #323 per sovrapposizione fonti, poi port unico: taint prima di riuso/persistenza e merge col runner C1/Fusion; conservare bozze/hash/conferma #201 e W8.1. Non riattivare C1e. W8.1. | `src/skills/learning/local-content-sources.ts` |
| 1984 | **W28.1a parziale.** Da 20f3d5561 comando operatore atag local-servers [--json] con il detector W28.1. Riporta liste non verificate. Stato dei modelli caricati, suggerimento preset, attivazione, /props e attribuzione di inferenza restano fuori. B7b3. | `src/cli/index.ts` |
| 1986 | Nessun -x/patch equivalente w11. **W12.3a**. Dopo #1896 e W12.2: primo passaggio timeout non consuma vecchie risposte; solo loopback effettivo, vault per chiamata/interni separati e cleanup incognito del fork. Non riusare la vault globale upstream. Isolamento. | `src/llm/provider/openai/openai-privacy-shield.ts` |
| 1987 | Nessun -x/patch equivalente w11. **W22.2d**. Dopo W22.2c: solo owner autenticato del gruppo, cancellazione dei turni/monitor e grant, conservazione del taint su dati riutilizzati; nessun reset di altre chat o copia dei permessi owner. | `src/channels/telegram/inbound-handler.ts` |
| 1993 | **B, W28.2a**, dopo #1889/#2036: ignora junk di sistema anche senza distinzione di maiuscole in source/target. Verificare che non salti file reali o link durante copia/rollback; non importare i 19 file Desktop come prerequisito. Nessun trailer/patch equivalente del port nel fork. | Nessun file TS di produzione in comune. |
| 1999 | Nessun -x/patch equivalente w11. **W30.1a**. Dopo #1876 e W28: niente cambio del modello in un turno avviato, lista bounded/protetta e provider/modello ammessi. Token/OAuth non vengono attivati dalla scelta; rispettare W4.2. | `src/tui/app-key-bindings.ts` |
| 2002 | Nessun -x/patch equivalente w11. **W13.1a**. Dopo #316 e W13.1/#1856: owner key mai al client, token dedicato minimo e decisione persona prima del bind; quota byte/tempo/concorrenza, no media URL e policy del turno. #321/#327 non autorizzano automaticamente nuove rotte. | `src/cli/serve-command.ts` |
| 2003 | Nessun -x/patch equivalente w11. **W12.2b**. Dopo W12.2a: cooldown per provider/modello e sessione, nessun retry che cambi policy/prezzo senza consenso; cancellazione e budget condivisi, modello per turno rispettato. Non chiude #275/#283. | `src/llm/fallback/partition-state.ts` |
| 2005 | Nessun -x/patch equivalente w11. **W26.2a**. Dopo #1834 e B7b3: binario autentico/pinnato e percorso fidato, consenso per peer e rete, env senza owner/provider segreti; nessun servizio RPC esposto dal solo ritrovamento. | Nessun file TS di produzione in comune. |
| 2023 | **W21.1a parziale**. a273fe9c4 limitata al fork numerato nel DM Telegram verificato; 1f8ca2077 e c49ba786b adattano il parsing delle menzioni. 47c395ceb (documentazione thread Discord) e b66cf0e04 (mock createThread) rinviate con la feature. Puntatori Slack nuovi con destinatario e birth persistenti; serve ancora provenienza attestata per tutte le righe. Niente fork/switch Slack o creazione thread/topic. | `src/channels/slack/slack-inbound-handler.ts` |
| 2026 | Nessun -x/patch equivalente w11. **W15.5a**. Dopo #316/#320/#323 e W13.1a: nuova rotta richiede ammissione, quota e token minimo; negoziare supporto senza allargare le sei rotte del fork né passare owner. Identità del listener verificata prima del probe, no key a porta estranea (#327). | `src/config/env-settings.ts` |
| 2037 | Solo S da22aeffd portato con W2.4 per /health. Pairing e sessioni device restano da valutare. **W13.2a**. Dopo #1875, W13.1a e #316: rate limit per tentativo/indirizzo affidabile, binding token/device e revoca reale; mai owner o API #235/#260 via device. Health/tunnel senza workingDir/URL/attività. Non ripara ownership MCP/A2A. | `src/http/route-health.ts` |
| 2041 | W9.1b parziale: chiave path/hash della sorgente; decisione TUI individuale sul messaggio completo in memoria. Nessuna fiducia comandi in blocco su CLI/HTTP. | `src/cli/skill.ts` |
| 2045 | Nessun -x/patch equivalente w11. **W23.2a**. Dopo C4a sicura, #1883 e #326: ora è integrazione runtime, quindi cambia il requisito del vecchio solo plumbing. Pixel/pagine/audio/byte/tempo bounded, read scope e mascheramento prima della persistenza, LAN non locale. C4a. | `src/config/load-config.ts` |
| 2047 | Nessun -x/patch equivalente w11. **W38.1**. Nuova serie autonoma dopo #320/#323: scritture protette, nomi/path/byte/versioni bounded, nessun app HTML/JS fidato dal modello; consenso per esecuzione e rete, B1/worker filter e incognito. Non alzare auto-threshold per eludere il budget catalogo del fork. | `src/tools/tool-search/tool-search-policy.ts` |
| 2049 | Nessun -x/patch equivalente w11. **W25.2a**. Dopo #1901 e #1972: commenti/log non fidati, consenso vincolato repo/branch/push a ogni tentativo, quote e revoca watcher; lock W2.1 e credenziali protette. Nessun merge/push automatico da commento agente. | `src/github/index.ts` |
| 2052 | **W29.1a, port CLI parziale**. Core ranking/chairman/Self‑MoA/forecast e CLI adattati sull'ammissione W29.1. 9c46d9d0 parziale e 674ecdf7 per il rifiuto a prezzo sconosciuto. 8b5c5e60 rinviata con la palette TUI. API e TUI rinviate per i prerequisiti descritti sotto. | `src/llm/toolcall-bench/council-cost.ts` |
| 2063 | **Port parziale W27.2a**. I quattro S con -x portano review, blocco visivo e commento sulla card attestata. Il claim SQLite, la nascita della sessione e il turno FIFO vincolano la capability host; corsia e commento si scrivono atomicamente. Hold e fuse attivi come seguito locale dopo la barriera v6 di #2109. L'esecuzione come assignee resta rinviata. Ruoli C1, gate progetto e C1e invariati. | `src/agent/step/prompt-only-tool-filter.ts` |
| 2065 | Nessun -x/patch equivalente w11. **W9.1c**. Dopo W9.1b sicura: shell slot e argomenti separati prima dell'espansione, B1/verify/egress su ogni comando; scope/ownership e segreti per rotte, fiducia bytes delle nuove root e no script eseguito durante listing. Non chiude da sola #312. | `src/http/http-scopes.ts` |
| 2066 | Nessun -x/patch equivalente w11. **W28.1b**. Dopo W28.1a e B7b3 risolta: binario/server autenticati, comandi ammessi da persona, env filtrato e policy host/egress/offline per probe e download. Symlink e modello adottato non possono cambiare identità o prezzo del turno. | `src/llm/provider/presets/detect-local-servers.ts` |
| 2067 | Nessun -x/patch equivalente w11. **W12.2d**. Dopo W12.2c: scelta persona su configurazione, modello/policy/budget e rifiuto child, niente consenso B7a4 persistito in automatico; solo allowance realmente risolte nel fork. B7a4. Lotto #440: solo fixture dei callback e quattro voci di debito TypeScript (ddf88ef59); il comportamento fallback resta in W12.2d. | `src/config/llm-provider-commands.ts` |
| 2068 | Nessun -x/patch equivalente w11. **W15.5c**. Dopo W15.5a/b sicure: audit argv/env di ciascuna CLI e piattaforma, sei rotte compatibili e revoca process-bound del fork; nessun token owner, login/refresh o config persistente impliciti. | `src/cli/index.ts` |
| 2077 | Nessun -x/patch equivalente w11. **W15.5d**. Dopo W15.5c: sì della persona sul comando esatto, artefatto/origine/pin e hook auditati, env filtrato e B1/egress/offline; installazione non suggerita/eseguita dal tool child come nuova autorità. | `src/cli/launch-command.ts` |
| 2080 | **W29.2a parziale.** Da fbfe5bbb0 solo giudice facoltativo delle contraddizioni e limite più stretto, applicati alle fonti web statiche di W29.2. Stesso modello fissato, consenso esplicito, budget e tempo del turno. af7569cf2 non portata: prova il gate combinato ricerca web/indice, assente nel percorso a URL espliciti del fork. Documenti, scope/citazioni/taint dell'indice e frame HTTP/TUI restano rinviati con C4a/C4b. Writer #281 e assenza di crawl JS preservati. | `src/http/openai-chat-completions.ts` |
| 2082 | Nessun -x/patch equivalente w11. **W28.2b**. Dopo W28.2a: lock solo sul daemon/modelli coinvolti, cancel/rollback e confine persona per root; nessuna scrittura protetta o race con download/adoption. INT bf0d3695 sui file junk va riesaminato nello stesso lavoro. | `src/tui/local-models/local-models-orchestrator.ts` |
| 2083 | Nessun -x/patch equivalente w11. **W22.1a**. Dopo #1840 sicura: firma/replay e identità autorizzata prima della coda, allegati bounded/tainted e upload con consenso; lock W2.1 e isolamento issue/token, nessuna approvazione dal testo dei commenti. | Nessun file TS di produzione in comune. |
| 2087 | Nessun -x/patch equivalente w11. **W22.1b**. Dopo W22.1a: cursore/dedup/claim durevoli, quote/backoff/offline, credenziali protette e revoca; collegamento approvazioni a issue/sessione autentica e non a un messaggio non verificato. | `src/channels/linear/linear-types.ts` |
| 2089 | Nessun -x/patch equivalente w11. **W22.1c**. Dopo W22.1b: mapping session/task/token non ambiguo, scope e cancellazione, niente allow-always persistente via canale; review contenuti esterni e B1 prima di ogni dispatch. | `src/channels/linear/linear-types.ts` |
| 2090 | Nessun -x/patch equivalente w11. **W22.1d**. Dopo W22.1c e #316/#320: scrittura solo persona, token in store validato protetto, endpoint verificato prima della chiave e env senza owner; rollback su errore, nessuna attivazione da child. | `src/cli/index.ts` |
| 2097 | Nessun -x/patch equivalente w11. **W28.3a**. Dopo #1858: precedenze scelte persona/W4.2, metadata bounded e destinazione HF ammessa/offline; nessuna chiave a origine derivata dal file. Retest retry reale, modello per turno e cache/prefisso del fork. | `src/config/config-shape.ts` |
| 2104 | Nessun -x/patch equivalente w11. **W23.2b**. Dopo W23.2a: audit dipendenza/lingue/artefatti, consenso prima del download, size più hash/provenienza e decoder bounded/cancel; offline senza fetch implicito. Non ripara scope/persistenza C4a o loader C4b. | `src/tools/os/read-document/extractors/ocr-engine.ts` |
| 2109 | **Port parziale W27.2b**. Dipendenze attive fra task one-shot della stessa chat e nascita. Barriera dal v5 nel claim e nuova attestazione alla FIFO. Hold e fuse di #2063 estendono la barriera nel v6. Esecuzione come assignee rinviata. CLI via serve autenticato e commenti umani sulla rotta di W27.2a. C1e resta fuori. | `src/tasks/task-runner.ts` |
| 2121 | Nessun -x/patch equivalente w11. **W28.3b**. Dopo W28.3a: migrazione del fork non sostituita dal numero versione upstream; mantenere scelte esplicite, prezzi/pin/Codex W4.2 e profili eval. Test upgrade/downgrade e default senza cambiare destinazioni/provider. | `src/cli/models-fit-test-command.ts` |
| 2125 | Nessun -x/patch equivalente w11. **W22.1e**. Dopo W22.1d: mostrare solo canale effettivamente abilitato, identità/config protette e nessun collegamento child o promessa di API ancora assenti; non chiude requisiti di ingresso/consenso della catena. | `src/integrations/integration-registry.ts` |
| 2147 | Verificare il delta specifico rispetto alla riga del rapporto precedente. | `src/cli/index.ts` |
