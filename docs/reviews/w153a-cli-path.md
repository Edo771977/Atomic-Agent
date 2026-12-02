# W15.3a: PATH e consigli per le CLI subscription

Status: current
Owner: docs/reviews/

Seconda slice della prenotazione #233, iniziata dopo il merge verificato #400 `8c1fa43d82a328f7edc012efe542ccfdb05829f3`, in checkout isolato da quel main. #1970 resta separata e successiva al merge di questa slice. Nessuna chiamata a Claude o modelli reali.

## Provenienza e test prima del codice

| Sorgente upstream #1965 | Commit del fork | Contenuto |
| --- | --- | --- |
| `80d4611206653556584e021607ceb7fe3f9b186b` | `1fc506a59` | PATH toolchain, installazione per piattaforma, exit 127 e classificazione del setup mancante. |
| `1f5bd377a80c81a84c4a0025eb3fbdf8c7ac6c9e` | `10671df60` | Aspettativa del test health aggiornata al messaggio della piattaforma. |

Entrambi sono `cherry-pick -x`, con autore upstream e committer noreply. I range dei merge `75c429859ebb586852c3cedf4e9fc5dcfc33f1f5^1..^2` e `a02b91db1885302a8e6659247431a97146566995^1..^2` contengono esattamente i due sorgenti; nessun merge upstream importato.

Prima del codice, commit test `9decfc86f`: **7 FAIL / 1 PASS**. Mancano classificazione/hint di exit 127, riconoscimento delle virgolette GNU, soppressione del setup mancante e messaggi d'installazione della piattaforma. I due runner non aggiungono ancora il PATH toolchain; il controllo Windows passa già.

Dopo S1: **2 FAIL / 827 PASS**. Il nuovo test positivo Claude vede il token della propria seat perso dal wrapper upstream; il vecchio test health attende ancora la frase generica. S2 aggiorna quel test, dopo il suo RED osservato. Il fix `da6354f90` passa esplicitamente l'adapter fidato al nuovo wrapper in entrambi i runner. Dopo: **837 PASS in 29 file**, inclusi i test del manifest Windows.

## Adattamenti del fork

`cliChildEnv` mantiene intatti corpo e firma del filtro finito. Il wrapper compone il risultato con la directory del binario e poi con i soli PATH aggiuntivi del helper esistente. Non importa le sue variabili non-interattive né altre chiavi. PATH preesistente mantiene la precedenza; su Windows non viene aggiunta la toolchain. Il helper legge file di configurazione di PATH/nvm senza eseguire shell o rc.

Solo l'identità esplicita Claude può mantenere il suo CLAUDE_CODE_OAUTH_TOKEN. Codex, identità assente, owner, launch e chiavi degli altri provider mantengono le esclusioni del fork. CLAUDE_CONFIG_DIR, CODEX_HOME, CA e rinunce alla telemetria sopravvivono. Le fixture iniettano anche variabili estranee nel risultato del helper per verificare che passi soltanto PATH.

Il conflitto sul reporter conserva la conferma strutturata di #399 per autenticazione, limiti e piano; aggiunge soltanto il caso della CLI non installata. La soppressione resta nel contesto LLM, con opt-out/offline/incognito di main; fallimenti generici, timeout, spawn e codice 127 continuano a essere riportabili. I tag nuovi sono parole fisse, senza output, token o percorsi del processo. Il conflitto di status mantiene parsing prerelease e re-export dell'install command.

Nessuna installazione, login, refresh o aggiornamento viene eseguito. Scelta modello/provider W4.2, preflight #1904, cancellazione e filtri owner/launch restano in vigore. Nessuna modifica propria a shell/verify, serve-command, secret-store, .env o session-search.

## Verifiche e limiti

I quattro nuovi file di test e la suite esistente cli-child-env sono whole-file critical nel manifest Windows. I tre test W15.3 precedenti sono nel supplemental obbligatorio dello stesso gate. Nessuna quarantena, riduzione dello scope o nuova deroga ai tipi.

Gate finali, review Codex indipendente, CI Windows/Linux e SHA di merge saranno registrati nella PR e in #233. Il limite filesystem rimane quello del fork: la CLI esegue con i permessi OS dell'utente. Questa nota non dichiara anticipatamente il merge.
