# Notte 76 · Processi, verifiche delle skill e lettura cloud

Status: current
Owner: docs/reviews/

Rilievi del **29 dicembre 2026**, ora italiana, Windows x64 e Node 26.13.1. Il nome del file segue la sequenza convenzionale. **Eseguiti** fetch di origin/main e controllo di ascendenza per #713 `38ef72fc92`, #714 `2ef6a11a42` e #715 `e632fb5a89`. I quattro rami sono partiti dalla testa della #715. Il 30 dicembre la #718 ha integrato `main` a `7226fe5a79`, con #716 e #717 già unite. Nessun candidato avviato.

## A. Processi e permessi

**Simulate** le condizioni limite di tasklist, ps e taskkill. Sulla base 26 fallimenti in 27 casi iniziali. Nella selezione finale 30/30, compresi usi normali su tre piattaforme. **Eseguita** la prova ACL inizialmente rossa da PowerShell moderno.

| Caso | Prima | Con la #716 |
| --- | --- | --- |
| Elenco annullato | Poteva mostrare righe già catturate | Prevale l'annullamento |
| Scadenza, uscita nulla o 1 | Solo il codice del comando | Elenco non ottenuto in 15 secondi, si può riprovare |
| Scadenza con uscita 0 | Lista vuota o parziale accettata | Stesso errore, nessuna riga |
| Limite di cattura superato | Possibile lista parziale | Elenco incompleto anche se il comando è uscito con errore. Rimane distinto il limite di righe scelto dalla persona |
| Processo presente e invariato | Anteprima e segnale dopo il consenso | Una sola approvazione, verifica immediata prima del segnale. La variazione di memoria non cambia l'identità |
| Avviso di assenza italiano o inglese | Avviso scambiato per il processo | Assenza confermata con controllo di esistenza senza segnale. Nessun invio al PID eventualmente ricomparso |
| Scadenza, riga malformata, PID diverso, errore della sonda | Possibile falso “non trovato” o riga del processo sbagliato | Avviso evidente di identità non verificata. La persona può autorizzare il PID consapevolmente |
| Nuova istanza anche omonima, processo scomparso | Il segnale raggiungeva il PID disponibile | Nessun invio, motivo esplicito |
| Ricontrollo scaduto o incerto | Mancava il controllo | Nessun invio. Indicazione di controllare il PID e riprovare |
| taskkill scaduto | Successo o errore in base al codice | Esito sconosciuto. Controllare l'elenco prima di riprovare |
| Verifica ACL avviata da PowerShell 7 | Get-Acl indisponibile, aggiornamento dei token HTTP rifiutato | Moduli di sistema nel solo figlio. Scrittura possibile quando la verifica riesce, rifiuto conservato altrimenti |

**Eseguite** 20 terminazioni del solo figlio Node di prova, con anteprima verificata. **Simulata** la riassegnazione durante la decisione. Windows confronta percorso dell'eseguibile e avvio in millisecondi tramite la sonda nativa, senza mostrare il percorso. Se manca la sonda compare l'avviso. Su POSIX si confrontano PID, avvio al secondo, utente e comando. Una sostituzione indistinguibile entro la risoluzione disponibile o fra verifica e invio per PID resta possibile. I PID frazionari sono respinti prima di poter diventare zero.

**Eseguite** 20 verifiche ACL da ciascuna shell, PowerShell 7, Windows PowerShell e cmd. Altri 20 giri su sottoprogetto con spazi, junction, nome corto 8.3 e unità V temporanea con subst. **Non eseguita** la prova con symlink nativo, creazione negata con EPERM. La selezione Windows dei processi, ACL, registro HTTP, autorizzazioni e CLI ha dato 106 verdi e un condizionale preesistente. Per ripetere i nuovi casi reali impostare `ATOMIC_AGENT_ACL_HOST=1` e `ATOMIC_AGENT_PROCESS_HOST=1`, poi eseguire Vitest su `src/config/windows-acl-host.test.ts` e `src/tools/os/proc/process-host.test.ts`.

## B. Comandi delle verifiche

**Eseguita** la riproduzione su main con `ATOMIC_AGENT_SKILL_TREE_HOST=1`, Vitest su `src/skills/eval/checks-tree-host.test.ts`, in directory con spazi. Il processo di prova registra subito la partenza, ignora SIGTERM e prova a scrivere il secondo file a 1.300 ms. Con scadenza a 500 ms la scrittura è avvenuta in tutte e tre le topologie. **Simulate** altre tre regressioni su attesa, stato incerto e pulizia.

**Eseguita** una prima correzione con `killProcessTree` e verifica dei canali chiusi. Due serie di tre esiti incerti fra 2.295 e 2.527 ms dall'avvio. Anche un'uscita 128 di taskkill non proverebbe la chiusura dei discendenti. La #717 riusa il Job Object della sandbox, assegnato alla creazione di cmd. Il supervisore è il solo proprietario dell'handle. Alla scadenza si termina il supervisore e si attende `close` fino a 2 secondi. Il limite di avvio del supervisore è separato, 5 secondi. Il timer del comando parte subito prima della creazione della shell.

**Eseguiti** 20 giri consecutivi su Windows dei tre file `checks.test.ts`, `checks-stop.test.ts` e `checks-tree-host.test.ts`, 27 casi per giro fra reali e simulati. Zero secondi file al ritorno e dopo altri due secondi in **60 scadenze**. Tempi in ms dall'avvio al ritorno, esclusa la successiva osservazione.

| Comando | Giri | Minimo | Mediana | Massimo |
| --- | ---: | ---: | ---: | ---: |
| Normale | 20 | 555 | 634,5 | 927 |
| Node | 20 | 988 | 1051 | 1167 |
| Node con figlio | 20 | 961 | 1052 | 1243 |
| Node con nipote | 20 | 978 | 1053 | 1228 |

**Eseguite** altre 20 misure temporizzando la chiamata di arresto del supervisore. Dall'arresto al ritorno, inclusa la pulizia, 10–12 ms, mediana 11. Avvio stimato sottraendo i 500 ms del comando, 458–523 ms, mediana 492. È un costo anche per i comandi Windows normali. Su main il singolo controllo normale della serie rossa ha richiesto 68 ms. Un processo lasciato in background dal comando Windows non può sopravvivere alla chiusura del job.

**Simulati** chiusura non confermata e file in uso. L'esito avverte che il comando potrebbe essere ancora attivo, segnala la pulizia fallita senza percorsi e lascia proseguire il controllo seguente. **Simulati** anche Linux e macOS con spawn e filesystem sostituiti. Per ciascuno, 20 scadenze inviano SIGKILL al gruppo e 20 coppie normali non attendono il timer di chiusura. Mediane prima e dopo di 0,421 e 0,425 ms, 0,317 e 0,324 ms. **Non eseguite** misure native POSIX. Docker locale spento.

**Eseguita** la ricerca in src. Altro caso in `src/hooks/hook-runner.ts`, con segnali diretti su Windows. `src/tui/editor/external-editor.ts` può usare la shell ma non ha lo stesso arresto. Le chiavi shell in approval sono dati. Nessun intervento in questi file.

## C. Recupero di una richiesta cloud

**Eseguite** letture su file Windows con strumenti, ciclo, registro dei messaggi e compattazione reali. **Simulato** il fornitore. Conteggio offline `cl100k_base` con `encode_ordinary` sul corpo JSON serializzato più 16.384 token di riserva. Stesso metodo e mescolamento della [notte 75](upstream-import-2027-02-17.md), diagnostica TypeScript 5.9.3 in zh-tw e zh-cn, intera o filtrata al 70% di ideogrammi, liste rimescolate con seme 75 a ogni serie e generatore mantenuto fra i cicli. 600.000 caratteri a 128.000 e 1.000.000 a 200.000. Catalogo completo. Nessuna chiamata a pagamento.

### Matrice a finestra nota, ripetuta il 30 dicembre

**Eseguito** il confronto fra `main` a `7226fe5a79` e la #718 corretta. **Simulati** il fornitore e i riassunti. Le quadruple indicano **parti accettate / rifiuti / nuovi tentativi / picco totale**. Il picco totale include il rifiuto. L'ultima colonna considera soltanto le richieste accettate dopo la modifica. Le variazioni di pochi token fra serie dipendono anche dai percorsi temporanei. In ogni lotto misto una chiamata a `os.fs.list` precede le letture. Per tre documenti si sommano le parti.

| Testo | Finestra | Main | Correzione | Picco accettato |
| --- | ---: | --- | --- | ---: |
| Tradizionale, prosa | 128000 | 0 / 1 / 0 / 139171 | 16 / 1 / 1 / 139172 | 104972 |
| Tradizionale, prosa | 200000 | 0 / 1 / 0 / 230308 | 14 / 1 / 1 / 230308 | 153642 |
| Tradizionale | 128000 | 0 / 1 / 0 / 137262 | 12 / 1 / 1 / 137262 | 104695 |
| Tradizionale | 200000 | 0 / 1 / 0 / 226355 | 10 / 1 / 1 / 226355 | 153141 |
| Semplificato, prosa | 128000 | 10 / 0 / 0 / 114846 | 10 / 0 / 0 / 114848 | 114848 |
| Semplificato, prosa | 200000 | 8 / 0 / 0 / 179867 | 8 / 0 / 0 / 179865 | 179865 |
| Semplificato | 128000 | 6 / 1 / 0 / 128292 | 8 / 1 / 1 / 128294 | 119208 |
| Semplificato | 200000 | 6 / 0 / 0 / 188675 | 6 / 0 / 0 / 188676 | 188676 |
| Tradizionale, prosa e lista | 128000 | 0 / 1 / 0 / 139264 | 16 / 1 / 1 / 139262 | 105411 |
| Tradizionale, prosa e lista | 200000 | 0 / 1 / 0 / 230329 | 14 / 1 / 1 / 230329 | 153956 |
| Tre tradizionali, prosa e lista | 128000 | 0 / 1 / 1 / 139060 | 144 / 1 / 1 / 139058 | 105296 |
| Tre tradizionali, prosa e lista | 200000 | 0 / 1 / 1 / 230350 | 123 / 1 / 1 / 230349 | 153822 |

**Eseguita** la verifica di ogni offset e del testo completo ricevuto dal fornitore simulato. Su main 3/8 singoli senza lista arrivavano in fondo. A 128.000 il semplificato completo si fermava dopo sei parti. Nei due lotti tripli il riassunto lasciava solo due risultati, rilevati dalla prova di integrità. Ora tutte e dodici le letture della tabella si concludono con uguaglianza esatta, compresi 48 e 41 segmenti per file nei lotti tripli. **Simulata** anche la risposta senza conteggi, stessa finestra indicata. Tradizionale in prosa in 19 e 16 parti, intero in 14 e 12, un rifiuto e un tentativo in ciascun caso.

### Due letture nella stessa sessione con finestra sovrastimata

Alla testa `0b2f3d813a` la riduzione del documento impediva la chiamata a `onContextWindowObserved`. A 90.000 token la prima lettura terminava, ma la successiva ripartiva da 128.000 e falliva. A 64.000 la finestra veniva imparata soltanto al secondo turno. Rimuovere il solo vincolo avrebbe applicato di nuovo alla quota ridotta il fattore calcolato sul primo rifiuto.

La #718 ora registra la finestra dichiarata quando è inferiore a quella del collegamento che ha rifiutato. Il primo nuovo tentativo riserva spazio a catalogo, cronologia e risposta e usa al massimo l'80% del residuo per i documenti. Le continuazioni partono dalla finestra aggiornata. Sottratti i costi fissi stimati dal conteggio, il rapporto fra stima e costo osservato dei documenti è limitato a 1. Vale per gli stessi percorsi fino a fine turno. Il rapporto è risultato pari a 1 sull'italiano. Senza conteggio resta il fattore prudenziale di 0,5.

**Eseguite** il 30 dicembre due letture dello stesso file per caso, salvando e ricaricando la sessione fra turni. Italiano di 600.000 caratteri e cinese tradizionale di 1.000.000, con lo stesso mescolamento della matrice. **Simulato** il fornitore con lo stesso conteggio offline. Ogni cella indica **parti accettate / rifiuti**. Tutte le letture della colonna corretta coincidono con il file originale. I picchi accettati includono la riserva.

| Testo | Creduta → reale | Turno | Main | #718 iniziale | #718 corretta | Picco accettato |
| --- | ---: | ---: | --- | --- | --- | ---: |
| Italiano | 128000 → 90000 | 1 | fallita / 1 | 6 / 1 | 7 / 1 | 82695 |
| Italiano | 128000 → 90000 | 2 | 8 / 0 | fallita / 2 | 8 / 0 | 77938 |
| Italiano | 128000 → 64000 | 1 | fallita / 1 | fallita / 2 | 17 / 1 | 56902 |
| Italiano | 128000 → 64000 | 2 | 16 / 0 | 16 / 1 | 16 / 0 | 56239 |
| Tradizionale, prosa | 200000 → 128000 | 1 | fallita / 2 | 21 / 1 | 25 / 1 | 110690 |
| Tradizionale, prosa | 200000 → 128000 | 2 | fallita / 1 | 23 / 1 | 28 / 1 | 111269 |
| Tradizionale | 200000 → 128000 | 1 | fallita / 2 | 16 / 1 | 18 / 1 | 110564 |
| Tradizionale | 200000 → 128000 | 2 | fallita / 1 | 16 / 1 | 21 / 1 | 108737 |

Ogni coppia sulla #718 corretta ha registrato una sola finestra al primo rifiuto. In italiano il primo nuovo tentativo ha richiesto 79.135 e 49.008 token rispettivamente. A 90.000 il secondo turno su `main` ha richiesto otto parti, contro le sette della segnalazione iniziale. Il cinese richiede più parti e un rifiuto per turno perché la correzione della stima scade a fine turno.

**Eseguiti** nella suite ordinaria tre casi su due turni in `cloud-document-loop.test.ts` con costi simulati per carattere, più un caso di riserva in `cloud-document-retry.test.ts`. Tutti e quattro rossi su `0b2f3d813a` e verdi dopo la correzione. Con principale da 200.000 e riserva da 160.000, una dichiarazione di 160.000 lascia invariata la finestra. Una di 128.000 aggiorna solo la riserva. Rimane un solo nuovo tentativo per turno.

### Continuità, costi e limiti

Quando il collegamento cloud ha visto il lotto e il rifiuto precede il contenuto, si riusa la sola estrazione già mascherata. Se la finestra non diminuisce, con conteggi si limita la parte al 65% del rapporto finestra/conteggio, al massimo 65%, altrimenti alla metà. Il margine lascia spazio alle parti fisse. `documentPart` ricostruisce la continuazione alla fine esatta del prefisso, in punti di codice. Il fattore resta in memoria per i percorsi del turno e non viene salvato. È una taratura empirica. Una parte più corta può richiedere più passi ordinari e più riassunti.

Il giornale conserva le voci originali e riceve in coda una correzione per risultato ridotto. La vista sostituisce il corpo nella posizione della coppia originaria, con lo stesso identificativo. Salva insieme la coda attiva della trascrizione, l'ultimo risultato pertinente e l'impronta di confine. La compattazione può coprire solo la cronologia precedente al lotto. Con la sola domanda iniziale manca materiale da ridurre. Tentare di riassumerla aveva sospeso la compattazione automatica delle parti successive nella prima versione.

**Simulati** conteggi presenti e assenti, errore generico, sola riserva della risposta, contenuto già emesso, lettura ordinaria, cancellazione, doppio rifiuto, perdita di spazio sul collegamento di riserva, mascheramento di un sentinel e compattazione insieme al nuovo tentativo. Due completamenti da 1 e un riassunto da 0,25 danno 2,25 nel contatore di spesa di prova. Nessuna doppia invocazione degli strumenti. Al secondo rifiuto resta l'errore di finestra. **Ripetuto il 30 dicembre** il confronto in byte di prefisso, prompt, messaggi, corpo e conteggi su 40 documenti latini in otto famiglie e cinque dimensioni e un caso locale cinese, identici alla base.

**Ripetuto il 30 dicembre** il confronto con `main` a `7226fe5a79` sul ciclo completo, con fornitore **simulato**. 40 documenti naturali senza rifiuto, **95 richieste su 95 identiche byte per byte** a main, comprese le continuazioni. Stesso percorso, data dei file fissata e stesso catalogo. Confronto di ogni corpo JSON prima dell'invio e del numero di invii per documento. Diagnostica it, fr, es, pt-br e de rimescolata per ogni ciclo con Fisher–Yates e generatore Park–Miller inizializzato a 137 più la lunghezza. Lunghezze 302000, 309000, 316500, 326000, 348000, 360000, 375000, 395000 caratteri. Finestra 200000 quando la lunghezza è divisibile per tre, altrimenti 128000.

**Simulata il 29 dicembre** anche una serie esplorativa su otto lingue e cinque dimensioni (302000, 326000, 348000, 375000, 395000). La prima prova su main si è fermata al controllo del limite sul ceco di 302000 caratteri, 135486 token su 128000. Con il contatore in sola osservazione, 104 richieste su 104 identiche fra i due rami. Dieci documenti superavano il limite. Ripetendo le 15 letture in cs, pl e tr sulla #718 con rifiuto effettivo del simulatore, cinque ceche, una polacca e quattro turche hanno richiesto un tentativo aggiuntivo ciascuna. Le altre cinque non hanno avuto rifiuti. Testo ricostruito esattamente in 15 casi su 15. Le matrici di misura usano un adattamento locale di `cloud-document-loop.test.ts` e un contatore esterno, senza aggiungere dipendenze alla suite.

**Eseguite il 29 dicembre** 20 riaperture consecutive con nuovo SessionStore e nuovo ciclo, con SQLite reale nello stesso processo e fornitore simulato. La ripresa presenta una sola volta la parte corretta. Per riprodurre usare `ATOMIC_AGENT_DOCUMENT_RESTART_HOST=1` e Vitest su `src/agent/cloud-document-retry.test.ts`. Nella selezione del 29 dicembre 142/142 prove fra reali e simulate. **Non eseguiti** arresto forzato durante la scrittura, chiamate cloud reali e acquisizione integrale di sidecar e trace esterni.

## D. Upstream del 29 dicembre

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## E. Verifiche e stato delle PR

**Eseguiti il 29 dicembre** sui quattro rami lint, imports:check, typecheck:tests e docs:check, tutti superati. Il controllo con `git merge-tree --write-tree` sulle dieci coppie fra i quattro rami e main non aveva rilevato conflitti.

**Eseguite il 30 dicembre** sulla #718 177 prove mirate in 12 file, tutte superate, incluse estrazione HTML e riapertura di SQLite. Su #718 e #719 superati `lint`, `imports:check`, `typecheck:tests` e `docs:check` con `NODE_OPTIONS` rimosso. Restano 659 diagnostiche note, nessuna nuova. **Non eseguite** la suite locale integrale, inferenze cloud reali o nuove prove native POSIX.

**Verificato il 30 dicembre** lo stato su GitHub. #716 e #717 sono unite. #718 e #719 restano aperte. Il merge di `main` nella #718 è `814517fbf3`. Nessun nuovo candidato.

| PR | Stato | Riferimento |
| --- | --- | --- |
| #716 processi e ACL | Unita | Merge `ce9c3f00d1` |
| #717 verifiche skill | Unita | Merge `7226fe5a79` |
| #718 documenti | Aperta | `night76-c` a `34c1334535` |
| #719 rapporto | Aperta | `night76-e` |

**CI GitHub** verificata prima del nuovo push del rapporto. Sulle teste unite della #716 e della #717 sono riusciti rispettivamente 26 e 22 controlli. Sulla #718 a `34c1334535` le verifiche erano in corso. Sulla #719 a `36e73f607b` erano riusciti 21 controlli, uno saltato. Il push del rapporto avvia una nuova esecuzione. Gli esiti aggiornati sono nelle [verifiche della #718](https://github.com/Edo771977/Atomic-Agent/pull/718/checks) e nelle [verifiche della #719](https://github.com/Edo771977/Atomic-Agent/pull/719/checks).
