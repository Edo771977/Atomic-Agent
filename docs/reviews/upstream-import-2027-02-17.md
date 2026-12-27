# Notte 75 · Stima cloud e concorrenza Windows

Status: current
Owner: docs/reviews/

Rilievi del 27 e 28 dicembre 2026 su Windows, ora italiana. Il nome del rapporto prosegue la numerazione convenzionale. **Eseguita** la verifica dopo fetch di origin/main, base 873702dc29 con #711, #709, #710 e #712. Nessun candidato avviato.

## A. Inventario prima delle modifiche

**Eseguita** la ricerca delle chiamate a `estimateTokens` e `estimateTokensFromCounts`. Righe di main sotto `src/`, incluse le chiamate multiple sulla stessa riga. La classe riguarda il percorso della sessione.

| File e righe | Classe | Uso |
| --- | --- | --- |
| agent/cloud-document.ts 22,26,30 | cloud | Passo, corpo, quota in chiaro e JSON, anche sul collegamento di riserva |
| llm/provider/context-capacity.ts 7 | cloud | Verifica prima dell'invio |
| llm/provider/openai/openai-build-body.ts 466 | cloud | Spazio residuo per il ragionamento |
| llm/provider/openai/openai-native-messages.ts 125,144 | entrambi | Costo e coda del ragionamento |
| prompt/build-cloud-prompt.ts 46–48,55,57–59,64 | cloud | Registro, riassunto, parti fisse, coppie, sezioni e totale |
| prompt/build-prompt.ts 304,309,360,377,391,404,417,431–432,444,446,464,499,516,737,740 | locale | Dopo il ritorno cloud |
| prompt/build-prompt-world-conversation.ts 49–50,53 | locale | Taglio del mondo |
| prompt/clip-profile-section.ts 75,97,135 | locale | Profilo |
| prompt/fit-pinned-conversation.ts 66 | locale | Conversazione obbligatoria |
| prompt/render-loaded-tools.ts 45 | locale | Strumenti caricati |
| prompt/plan-compaction.ts 168 / 179–180 / 194,201–202 | entrambi / cloud / locale | Riassunto esistente, coda e vincoli da conservare |
| prompt/prompt-part-shares.ts 73,94 | entrambi | Ripartizione numerica nel pannello |
| prompt/tool-schema-parts.ts 57 | entrambi | Schema degli strumenti, inclusa anteprima |
| prompt/token-budget.ts 37,39,47 / 533–537 / 560,567 | entrambi / non pertinente / locale | Definizioni e formula da conteggi, verifica generica, troncamento |
| runtime/compaction-background.ts 119 | entrambi | Minimo di testo in background |
| runtime/compaction-extractive.ts 31,179,181 | entrambi | Righe e limite estrattivo |
| runtime/compaction-memory-flush.ts 304,316 | entrambi | Spazio per le osservazioni e singoli record |
| runtime/compaction-rolling.ts 30,37,75,112,119 | entrambi | Copertura, taglio, gruppi, riassunto e coda |
| runtime/context-compaction-chunks.ts 39,53 | entrambi | Identità dei record e blocchi |
| runtime/context-compaction-model.ts 126,128,130,135,141,206 | entrambi | Istruzioni, blocchi, avanzamento, verifica input e risposta |
| runtime/context-compaction-runner.ts 129 | entrambi | Scelta del metodo |
| session/conversation-turn.ts 1264,1306 | locale | Impacchettamento locale |
| import/handoff/fit-context.ts 80,82,84,86,132 | non pertinente | Preparazione dell'importazione fuori sessione |
| tools/os/code-map/code-map-render.ts 23,31 | non pertinente | Limite interno della mappa da conteggi |

Non pertinenti anche le asserzioni e fixture, i commenti, le riesportazioni e l'omonimo indipendente in `scripts/smoke-anthropic.ts` (120). Il contatore in byte resta una stima separata. Il pianificatore esclude già il registro cloud dal percorso di conteggio esatto.

<details>
<summary>Chiamate di test, tutte non pertinenti al percorso di produzione</summary>

| File sotto src | Righe su main |
| --- | --- |
| agent/step/step-repair-context-capacity.test.ts | 48 |
| agent/step/step-repair-template-split.test.ts | 81 |
| llm/provider/openai/openai-build-body.test.ts | 863, 867, 868, 882, 883 |
| llm/provider/openai/openai-native-messages.test.ts | 229, 235, 248, 255, 271, 322, 381 |
| prompt/answer-style.test.ts | 157, 158 |
| prompt/build-prompt.test.ts | 1685, 2023, 2024 |
| prompt/clip-profile-section.test.ts | 77, 111, 168, 206, 207, 208, 224, 259 |
| prompt/compact-prompt.test.ts | 57, 58 |
| prompt/fit-pinned-conversation.test.ts | 43 |
| prompt/plan-compaction.test.ts | 41, 69 |
| prompt/project-instruction-counts.test.ts | 44, 56, 67 |
| prompt/prompt-breakdown.test.ts | 57, 76, 84, 101 |
| prompt/stable-prefix.test.ts | 72, 73, 74 |
| prompt/token-budget.test.ts | 406 |
| prompt/tool-schema-parts.test.ts | 30 |
| prompt/tool-schema-privacy.test.ts | 24 |
| runtime/compaction-extractive.test.ts | 32, 36, 55, 74, 84 |
| runtime/compaction-rolling.test.ts | 42, 62, 69, 77, 101 |
| runtime/context-compaction-extractive.test.ts | 72 |
| runtime/context-compaction-rolling.test.ts | 185 |
| runtime/context-compaction.test.ts | 485, 493, 536, 592 |
| session/conversation-pack-bound.test.ts | 25 |
| session/conversation-pack-fork.test.ts | 98, 112 |
| session/conversation-pack-start.test.ts | 70 |
| session/conversation-turn.test.ts | 888, 922 |
| session/session-project.test.ts | 888 |

</details>

### Calibrazione

**Eseguita** la tokenizzazione offline dei campioni della notte 74, ripetuti fino a 4.096 punti di codice, senza token iniziale o interpretazione dei token speciali. Errore = 100 × (stima / riferimento − 1). La stima tiene il massimo tra costo ponderato, lunghezza UTF-16 divisa per 3,6 e parole per 1,4. I pesi sostituiscono il costo delle sole unità interessate. L'arrotondamento avviene una volta per testo.

| Campione | Main | Cloud | T1 | Errore T1 | T2 | Errore T2 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Italiano | 1138 | 1138 | 1110 | 2,52% | 1110 | 2,52% |
| Inglese | 1138 | 1138 | 811 | 40,32% | 811 | 40,32% |
| Codice | 1138 | 1138 | 1085 | 4,88% | 997 | 14,14% |
| Cinese | 1138 | 2552 | 2642 | -3,41% | 2378 | 7,32% |
| Giapponese | 1138 | 2272 | 1971 | 15,27% | 1971 | 15,27% |
| Arabo | 1138 | 1546 | 1333 | 15,98% | 1288 | 20,03% |
| Hangul | 1316 | 2459 | 1962 | 25,33% | 2133 | 15,28% |
| Emoji | 1821 | 7946 | 3891 | 104,21% | 8807 | -9,78% |
| ZWJ | 1821 | 9231 | 4096 | 125,37% | 10240 | -9,85% |
| Bandiere | 2276 | 11060 | 4096 | 170,02% | 12288 | -9,99% |
| Modificatori | 2276 | 11060 | 4096 | 170,02% | 12288 | -9,99% |
| Misto | 1138 | 1780 | 1805 | -1,39% | 1685 | 5,64% |
| Han supplementari | 2276 | 14746 | 16384 | -10,00% | 15018 | -1,81% |

**Simulata** la scelta dei pesi. Partenza a 0,72 per Han, kana e hangul. Con il catalogo completo le fixture numerate di main in `cloud-document-loop.test.ts` davano sette parti a 128.000 per cinese e giapponese e sei a 200.000 per giapponese, contro il massimo di cinque imposto da quei test su quei testi. Scendere a 0,55 per Han ha prodotto un rifiuto a 200.000. La versione finale usa 0,66 per Han, 0,55 per kana, 0,72 per hangul e 0,40 per arabo. Il campione supplementare `𠀀𠮷𪚥` ha richiesto 3,60 per punto, anche se rappresentato da due unità UTF-16.

Il campione misto di emoji è `🙂🚀🧑🏽‍💻🌍✅🧪📁🔍⚙️❤️🇮🇹🍎✨` con LF. Misurati separatamente `👨‍👩‍👧‍👦👩‍💻`, `🇮🇹🇬🇧🇯🇵` e `👍🏽👏🏻👋🏿`. A passi di 0,01, con 2,70 per indicatore regionale, 3,35 per modificatore e 2,56 per ZWJ fra emoji, il minimo per il simbolo ordinario è 2,05. A 2,04 il campione misto perde oltre 26 token, scendendo sotto 7.927, e fallisce anche il controllo sui modificatori. Il correttivo resta conservativo per T1. La soglia del 10% riguarda questi campioni, senza garanzia per sequenze arbitrarie.

### Invio e letture

**Simulate** le risposte e i rifiuti. **Eseguiti** sul PC il ciclo, il registro strumenti, la lettura di file reali in un percorso con spazi, la sessione con archivio in memoria, il giornale append-only, la compattazione e la tokenizzazione offline T1. Il fornitore riceve il corpo nativo serializzato, aggiunge la riserva di 16.384 e risponde con errore di finestra se il totale supera il limite. Nessun servizio esterno. Il controllo riguarda il corpo JSON e non riproduce il template privato di un servizio.

Riproduzione con la struttura di `src/agent/cloud-document-loop.test.ts`, strumenti di lettura e risposta, 600.000 punti di codice per file. Riga cinese `打开项目文件并检查数值是否发生了变化。请保留空行和标点符号。` con LF. Nel misto una riga italiana e tre cinesi. Risposta di sintesi simulata e fissa. Il ciclo legge a partire dal primo offset e continua fino alla fine del file. A ogni passo si applicano gli argomenti del suggerimento ricevuto, verificando l'offset in punti di codice e l'uguaglianza finale con la sorgente. La colonna L/R/C conta letture di file incluse quelle rifiutate, rifiuti del fornitore e compattazioni. I tempi includono gli avvii del tokenizzatore. Un fallimento alla prima parte interrompe presto la misura.

| Documento | Finestra | Main L/R/C | ms | Modifica L/R/C | ms | Picco con riserva |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cinese | 128000 | 1/1/0 | 2162 | 4/0/3 | 5487 | 125621 |
| Giapponese | 128000 | 1/1/0 | 1903 | 4/0/3 | 5923 | 108825 |
| Hangul | 128000 | 1/1/0 | 1971 | 4/0/3 | 6005 | 101742 |
| Arabo | 128000 | 2/0/1 | 3373 | 3/0/2 | 4673 | 108658 |
| Emoji | 128000 | 1/1/0 | 2139 | 12/0/11 | 16208 | 70156 |
| Misto | 128000 | 1/1/0 | 2105 | 3/0/2 | 4325 | 123741 |
| Cinese | 200000 | 1/1/0 | 2098 | 3/0/2 | 4385 | 196920 |
| Giapponese | 200000 | 1/1/0 | 2021 | 2/0/1 | 3843 | 168800 |
| Hangul | 200000 | 1/1/0 | 2223 | 3/0/2 | 5147 | 156964 |
| Arabo | 200000 | 1/1/0 | 2147 | 2/0/1 | 3650 | 168530 |
| Emoji | 200000 | 1/1/0 | 2020 | 7/0/6 | 10573 | 104112 |
| Misto | 200000 | 1/1/0 | 1996 | 2/0/1 | 3375 | 193786 |
| Cinese × 3 | 128000 | 6/2/1 | 3004 | 33/0/10 | 14324 | 126900 |

**Simulati** su main 12 casi falliti e uno riuscito. Dopo, 13/13 ricostruzioni identiche, ripetute per 20 giri (260/260 senza rifiuti o avvisi), compresi 1.800.000 punti nel turno triplo. A 128.000 la prima parte cinese su main richiedeva 212.321 token con riserva. La quota storica dell'80% resta un tetto nella metrica originale. Nel costo corretto la maggiorazione può assorbire parte del margine fino al 97% del libero, con nuovo controllo del candidato effettivo. È una scelta di calibrazione per conservare le attese sul numero di letture delle fixture storiche. Nessuna modifica al tetto fisso dei file. Il documento finale viene ricontrollato con i suggerimenti e gli escape. Un collegamento più piccolo può omettere la coppia già registrata con avviso esplicito, conservandola per il ritorno al collegamento grande.

**Simulata** anche la variante con tutto il catalogo di schemi, stessa sessione di prova e unico giro supplementare per ramo. I descrittori occupano più spazio e aumentano le letture. Stesse colonne della tabella precedente. L'ultima riga conta tre letture per chiamata multipla.

| Documento | Finestra | Main L/R/C | ms | Modifica L/R/C | ms | Picco con riserva |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cinese | 128000 | 1/1/0 | 2111 | 6/0/5 | 8444 | 122156 |
| Giapponese | 128000 | 1/1/0 | 2072 | 6/0/5 | 8845 | 111614 |
| Hangul | 128000 | 1/1/0 | 2090 | 6/0/5 | 8802 | 107165 |
| Arabo | 128000 | 3/0/2 | 4403 | 4/0/3 | 6103 | 111514 |
| Emoji | 128000 | 1/1/0 | 2119 | 19/0/18 | 26865 | 87343 |
| Misto | 128000 | 1/1/0 | 2158 | 5/0/4 | 7265 | 120952 |
| Cinese | 200000 | 1/1/0 | 2131 | 3/0/2 | 4893 | 193434 |
| Giapponese | 200000 | 1/1/0 | 2128 | 3/0/2 | 5109 | 171591 |
| Hangul | 200000 | 1/1/0 | 2257 | 3/0/2 | 5337 | 162388 |
| Arabo | 200000 | 2/0/1 | 3377 | 2/0/1 | 3862 | 171364 |
| Emoji | 200000 | 1/1/0 | 2178 | 9/0/8 | 13758 | 121316 |
| Misto | 200000 | 1/1/0 | 2305 | 2/0/1 | 3521 | 190994 |
| Cinese × 3 | 128000 | 6/2/1 | 3145 | 54/0/17 | 24226 | 122147 |

Campioni per riprodurre le altre letture, ciascuno seguito da LF prima della ripetizione. Per le emoji si usa il campione misto indicato sopra.

- Italiano «Apri il file del progetto e controlla se il valore è cambiato. Conserva le righe vuote e la punteggiatura.»
- Giapponese «プロジェクトのファイルを開き、値が変更されたか確認してください。空行と句読点はそのまま残してください。»
- Hangul «프로젝트 파일을 열고 값이 변경되었는지 확인하세요. 빈 줄과 문장 부호를 유지하세요.»
- Arabo «افتح ملف المشروع وتحقق مما إذا كانت القيمة قد تغيرت. احتفظ بالأسطر الفارغة وعلامات الترقيم.»

**Simulata** la conversazione senza documenti con 200 righe cinesi per passo, risposta breve e riassunto cinese di 500 caratteri. **Eseguita** la tokenizzazione T1 di ogni corpo JSON, con riserva di 16.384 token e finestra di 128.000. Main riceve il primo rifiuto al passo 28, 130.531 token e nessuna compattazione in 25.680 ms. Dopo, 80 passi, picco 118.510 e zero rifiuti in 74.781 ms. Compattazioni ai passi 26, 34, 42, 50, 58, 66 e 74. La simulazione rapida con 20 token per riga e 0,8 per unità residua anticipa il rifiuto di main al passo 27, con gli stessi sette checkpoint dopo il correttivo. Nessuna misura di qualità semantica.

**Simulati** anche messaggio, risultato `os.fs.read`, riassunto, taglio in blocchi, collegamento 200.000 → 128.000 e ritorno. Per evitare un rifiuto nuovo, al controllo finale una stima corretta oltre soglia può provocare compattazione anticipata ma non basta da sola a respingere un input che passava. Decide il fornitore. A 128.000, 5.800, 5.900, 6.100, 6.150 e 6.190 righe cinesi superano lo spazio stimato disponibile. T2 sul corpo, inclusa la riserva, dà rispettivamente 120.809, 122.609, 126.209, 127.109 e 127.829 token. Il controllo del passo e quello del corpo li accettano tutti in 20 giri. Il limite storico continua a rifiutare l'input ordinario fuori misura. Restano possibili rifiuti reali su testi più densi o con un altro vocabolario.

**Simulato** il confronto byte per byte con main su 40 documenti latini cloud e una sessione locale cinese, 20 giri. Otto famiglie senza gli alfabeti selezionati, fra cui italiano, inglese, JSON, tabulazioni, virgolette e spazi, in cinque dimensioni ciascuna. Anche una variante con cinque testi greci e cirillici dà lo stesso esito. Identici prefisso, testo piatto, messaggi, corpo e conteggi. Il prefisso stabile non cambia. Per testo denso cloud possono cambiare i numeri del pannello, i tagli, la quantità di ragionamento conservato e i checkpoint.

**Eseguiti** i tempi in processo sul taglio di 600.000 caratteri con fixture sintetiche. Mediana di 21 coppie a ordine alternato dopo tre riscaldamenti. In `prefixCap` si accumulano parole, unità e caratteri serializzati della parte già accettata. Si ricontrolla solo il nuovo intervallo con la giunzione.

| Misura in ms | Main | Modifica |
| --- | ---: | ---: |
| Taglio italiano | 86,70 | 75,00 |
| Solo prefixCap italiano, quota 80.000 | 45,63 | 6,16 |
| Taglio cinese | 47,30 | 61,71 |
| Solo prefixCap cinese, quota 80.000 | 26,28 | 5,25 |

**Simulati** i 16 nuovi test, rossi su main e verdi dopo. **Eseguita** la selezione di 89 file, 1.276 superati e 24 condizionati al worker web. Con worker esplicito, 52/52 nei primi due file e 3/3 nel terzo.

## B. Blocco del progetto

**Eseguita** su Windows la riproduzione controllata in una cartella temporanea con spazi. Si mantiene aperto un handle che ammette l'eliminazione, si imposta FileDispositionInfo con SetFileInformationByHandle e si tenta l'apertura esclusiva da un altro processo. Mentre il riferimento è aperto, sia l'apertura diretta sia main danno EPERM. Rilascio dopo 150 ms, acquisizione corretta a 164 ms, 20/20 giri riusciti con la correzione. Dimostrata una finestra di eliminazione pendente. **Non dimostrato** che fosse questa la causa del singolo episodio della notte 74. Nessuna riproduzione spontanea nei 30 giri iniziali.

**Eseguite** 55 ripetizioni verdi consecutive di tre file, incluse due scritture concorrenti da 150 tentativi ciascuna per giro. Ogni figlio deve uscire con zero e stampare un intero. Si attendono entrambi anche in caso di errore. Rimane l'uguaglianza fra somma delle conferme e sequenza finale. I 55 giri precedono l’ultima asserzione simulata sulla sostituzione del file. La selezione finale di cinque file passa 62/62. Aggiunti alla CI Windows i test delle decisioni e quelli simulati dei tentativi, senza modificare il limite del job.

**Simulati** EPERM, EACCES, EBUSY, indisponibilità della directory, errore permanente e scrittura parziale. Cinque fallimenti su main, tutti verdi dopo. L'attesa riguarda solo l'apertura esclusiva Windows, entro waitMs. Si mantiene l'errore iniziale, con uscita immediata quando la directory risulta sicuramente non scrivibile. Il controllo di accesso non dimostra tutte le ACL. Chiusura in finally, rimozione del file parziale solo a identità verificata, nessuna ripetizione del lavoro o cancellazione del sostituto. Se anche il filesystem impedisce la verifica dell'identità o la rimozione, il recupero del lock obsoleto rimane necessario. **Non eseguita** la modifica delle ACL dell'host.


**Eseguiti** 20 giri di acquisizione, scrittura e rilascio in un sottoprogetto con spazi, anche tramite junction, alias corto Windows 8.3 e unità diversa da C: mappata con subst. **Non eseguita** la prova end-to-end con symlink nativo, creazione negata con EPERM. La junction è stata verificata separatamente. Il [job Windows della #713](https://github.com/Edo771977/Atomic-Agent/actions/runs/52182727414/job/161363765911) è verde in 24 min 40 s su 45 disponibili.

## C. Resto di src su Windows

**Eseguita** la misura su main, fuori dalla sandbox, con Node 26.13.1 e installazione pulita da lockfile (`npm ci --no-audit --no-fund`). Sei esecuzioni in serie di `node node_modules/vitest/vitest.mjs run --maxWorkers=1` con i percorsi indicati. Per riprodurre un rosso usare come filtro il file indicato, con suffisso `.test.ts` sotto `src/`. Nel caso di `serve-command` mantenere l'ordine del file. I conteggi sono del primo giro, inclusi i fallimenti risolti nelle prove di controllo. H = host, T = test non portabile, P = prodotto, I = intermittente. La classificazione riguarda singole asserzioni di test fallite. I condizionali sono quelli già previsti dalla suite.

| Blocco | File | Verdi | Rossi | Condizionali | H | T | P | I |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tools, skills, llm residui | 504 | 7156 | 26 | 538 | 11 | 11 | 1 | 3 |
| runtime, memory, config | 329 | 4801 | 4 | 807 | 3 | 1 | 0 | 0 |
| http, sidecar, sandbox | 221 | 1738 | 17 | 55 | 8 | 9 | 0 | 0 |
| local-llm, channels, cli | 406 | 4936 | 12 | 56 | 7 | 5 | 0 | 0 |
| tui | 528 | 5836 | 0 | 13 | 0 | 0 | 0 | 0 |
| Altre cartelle | 404 | 8141 | 1 | 13 | 1 | 0 | 0 | 0 |
| **Totale** | **2392** | **32608** | **60** | **1482** | **30** | **26** | **1** | **3** |

Ultimo blocco con analytics, approval, atomic-mail, bundling, composio, error-reporting, fit-test, github, hooks, i18n, import, integrations, logbook, mcp, mentions, native, notifications, plugins, policy, privacy, recipes, replay, scheduler, setup-share, tasks, tracing, types, uninstall e update. Nessun file di test in types.

**Eseguito** il confronto delle identità dei file con i sei resoconti JSON. Presenti tutti i 2.392 file residui una volta ciascuno, 2.372 con almeno un test attivo. **Non rieseguiti integralmente** i gruppi già coperti la notte 74, ossia agent, agent-profiles, compressor, prompt, session, tools/os, tools/verify, llm/provider e skills/learning. Su alcuni di questi sono state fatte le prove mirate di A e B. **Non eseguiti** i casi condizionati da piattaforma, dipendenze o adesione esplicita, senza modificare alcuna condizione. In particolare `tui/pty` è l'unica cartella del residuo con file di test ma senza casi attivi.

<details>
<summary>Venti file interamente condizionali</summary>

- `hooks/hook-runner.test.ts`
- `native/windows-process-host.test.ts`
- `runtime/scenario-consumer-e2e.test.ts`
- `runtime/scenario-consumer-files.test.ts`
- `runtime/scenario-replacement.test.ts`
- `sandbox/command-job.test.ts`
- `sandbox/os-sandbox-runtime.test.ts`
- `sandbox/os-sandbox-sockets.test.ts`
- `tools/browser/browser-network-causality.test.ts`
- `tools/browser/browser-network-observation.test.ts`
- `tools/browser/final-launch-windows.test.ts`
- `tools/browser/macos-chrome-session.test.ts`
- `tools/browser/scenario-browser-link.test.ts`
- `tools/local-read-preview-host.test.ts`
- `tools/read-scope/read-scope-roots.test.ts`
- `tools/read-scope/read-scope-shell.test.ts`
- `tools/read-scope/skill-write-targets.test.ts`
- `tui/debug-bundle/write-private-file.test.ts`
- `tui/pty/tui-real-terminal.test.ts`
- `uninstall/resolve-uninstall-plan.test.ts`

</details>

### Cause e controlli

- **Eseguita, H**. EPERM alla creazione di symlink in `skills/workspace-skills` (5), `skills/skill-loader`, `skills/install-local-skill`, `skills/hub/skill-lock`, `skills/hub/scan-skill-dir` (2), `runtime/project-instructions` (2), `runtime/project-trust` e `local-llm/core/core-contract`. In `local-llm/backend/backend-installer-stable-repo` il file della libreria Linux estratto dal campione non risulta un collegamento. Attribuzione al vincolo dell'host per inferenza. In `skills/skill-script-runner` Bash di sistema esce con 1 sullo script shell.
- **Eseguita, H**. Con il percorso moduli ereditato da PowerShell moderno, Windows PowerShell non carica il modulo Security per `Get-Acl`. Il registro dei token rifiuta l'aggiornamento. Falliscono `http/http-token-store` (7), `http/scoped-auth`, `cli/http-command` (4) e la prova ACL di `cli/memory-backup`. Su file temporanei nuovi, protezione applicata ma verifica negativa 20/20. Con `PSModulePath` impostato per il solo processo di prova su `%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules`, verifica positiva 20/20, HTTP 45 verdi e un condizionale, CLI HTTP 17/17 e prova ACL del backup verde. Proposta per il figlio di verifica, usare il percorso dei moduli di sistema come nel controllo d'identità del blocco dell'applicazione. Mantenere il rifiuto se la protezione è incerta.
- **Simulate, T**, con percorsi e piattaforme di fixture. `tools/coerce-tool-args` (2) usa percorsi assoluti Unix ambigui. `tools/read-scope/state-secrets` (9) presuppone procfs in sette casi e la grafia Unix di due percorsi correttamente individuati in forma Windows. `runtime/composition/runtime-egress-guard` usa una radice Unix. **Eseguiti** 20 giri con sottocartelle Windows e politica simulata, rispettati sia i divieti sia gli usi ammessi. `sandbox/os-sandbox` simula Linux e macOS con percorsi Windows, sette differenze sui percorsi e due sovrapposizioni con lo stato protetto. Differenze sui separatori anche in `channels/build-extra-channels`, `cli/memory-backup` e `cli/skill-history-command`.
- **Eseguita con runtime simulato, T**. In `cli/serve-command` il test del tunnel azzera sia PATH sia Path. Su Windows sono la stessa variabile. Viene meno anche `icacls` e dopo il ripristino del mock il percorso resta vuoto. Il primo caso si ferma prima del messaggio sul tunnel, il secondo interroga la lista di mascheramento di un avvio precedente. In isolamento i due casi di mascheramento passano. In 20 sequenze controllate il servizio si è sempre fermato prima dell'avvio a percorso vuoto. Ripristinando il percorso, la chiave temporanea è stata sempre mascherata. Proposta per il test, isolare la ricerca dell'eseguibile del tunnel e azzerare lo stato della spia a ogni caso.
- **Eseguita, I**. Chromium reale supera il tempo utile durante le prove che escludono l'attesa umana, una in `tools/browser/scenario-replay`, due in `tools/browser/scenario-replay-approval`. Instabilità già segnalata nella consegna per scenario-replay. Localmente i tre casi sono rimasti rossi in tutti e tre i giri isolati con il filtro `-t "excludes human"`. L'attribuzione dei due casi di approvazione alla stessa sensibilità temporale è un'ipotesi. Non ho osservato alternanza sul PC in questa misura. Nessuna modifica delle soglie.

- **Eseguita, H**. In `plugins/plugin-install` fallisce la creazione del symlink con EPERM, unico rosso dell'ultimo blocco.

### Prodotto

**Eseguita, P**. Su Windows `skills/eval/checks.test.ts` fallisce nella pulizia con EPERM dopo la scadenza del comando. In `skills/eval/checks.ts` il timer termina la shell e restituisce subito l'esito. Riproduzione indipendente con `runCheck`, tipo command, scadenza 500 ms e comando `node probe.cjs` in una cartella temporanea. Lo script scrive un indicatore subito e un secondo dopo 1.300 ms. In 20/20 giri il secondo file mancava al ritorno per timeout ed era presente due secondi dopo. La verifica può modificare i file dopo l'esito, interferire con quella successiva e bloccare la pulizia. I comandi di valutazione sono autorizzati come codice fidato. Non è stato dimostrato un superamento dei permessi. Proposta, gestire l'albero dei processi con un Job Object Windows e attenderne la chiusura con limite esplicito, segnalando quando non è confermata.

### Se tasklist impiega 30 secondi

**Eseguita** sul PC una prova con il processo di misura come bersaglio dell'anteprima e approvazione negata da un mock. Primo campione, 514 righe in 812 ms per la lista, PID risolto in 322 ms. Altri 20 giri, liste fra 716 e 877 ms, anteprime fra 263 e 366 ms. **Non eseguita** alcuna terminazione di processi. La lentezza di 30 secondi non è stata osservata durante questa prova.

**Simulata** la scadenza restituendo `timedOut: true` dal comando. La chiusura del processo può prolungare l'attesa oltre il timer. Entrambi gli strumenti ignorano il flag.

| Strumento | Timer | Cosa vede la persona |
| --- | ---: | --- |
| `os.proc.list` | 15 s | Con codice nullo o 1, messaggio di uscita di tasklist privo di spiegazione del timeout. Con codice 0, lista vuota accettata. Con dati parziali e codice 0, per lettura del codice, lista potenzialmente incompleta. |
| `os.proc.kill` | 5 s | Nell'anteprima, se manca una riga, PID dichiarato inesistente senza averlo accertato. Con output parziale può essere usata la prima riga. La richiesta di approvazione rimane. |

Proposta per entrambi, trattare la scadenza prima di leggere codice e output, scartare i dati parziali, mostrare il tempo scaduto e offrire un nuovo tentativo. Per la terminazione distinguere identità non verificata da processo assente, permettere la verifica umana e riconfermare l'identità prima del segnale. **Non realizzata** alcuna modifica di C.

## D. Upstream

**Eseguiti** fetch reale di upstream/main e `npm run upstream:status`. Nessun nuovo commit rispetto alla notte 74. Nessun import.

## E. Limiti, pubblicazione e ordine di unione

**Non eseguite** chiamate cloud a pagamento, prove su un fornitore remoto, né una nuova campagna su altre piattaforme locali. T1 e T2 sono riferimenti offline, senza tokenizer aggiunto al prodotto. I tempi dipendono da questa macchina. I protocolli estesi con processi e filesystem sono prove esterne su richiesta esplicita, fuori dalla suite predefinita. Nessuna nuova dipendenza di produzione. Nessuna importazione o modifica dei percorsi esclusi.

**Eseguiti** su ogni ramo `lint`, `imports:check`, `typecheck:tests` (659 diagnostici già registrati, nessuno nuovo) e `docs:check`. **Eseguito** `git merge-tree --write-tree` con main e fra ogni coppia senza conflitti. Rami indipendenti da main. Nessun ramo di prova, checkout di misura con HEAD scollegata. Nessuna PR unita.

**Eseguita** la lettura delle PR aperte il 28/12/2026 alle 00:31 CET. Ordine proposto per priorità. La #437 resta fuori incarico.

| Ordine e livello | PR | Testa | Verdi | In corso | Esclusi | Errori |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 · normale | [#714](https://github.com/Edo771977/Atomic-Agent/pull/714) | `3443df7b33` | 22 | 0 | 0 | 0 |
| 2 · normale | [#713](https://github.com/Edo771977/Atomic-Agent/pull/713) | `513facf40e` | 22 | 0 | 0 | 0 |
| 3 · doc/test | [#715](https://github.com/Edo771977/Atomic-Agent/pull/715) | `936ca1ee6c` | 0 | 18 | 0 | 0 |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | `56ab053911` | 14 | 0 | 0 | 1 |

La fotografia della PR del rapporto riguarda il commit indicato. Il commit che la registra avvia nuovi controlli. [Windows core reliability della #437](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) è rosso.
