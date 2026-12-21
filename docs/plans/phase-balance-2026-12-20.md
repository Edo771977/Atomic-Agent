# Bilancio della fase del 15 dicembre · 20 dicembre 2026

Status: proposed
Owner: docs/plans/

Quattro candidati sono chiusi nel perimetro deciso dal proprietario, uno resta sospeso. La numerazione segue la tabella del [16 dicembre](phase-balance-2026-12-16.md). **Eseguita** la verifica di main a `dc17240b4f` e delle decisioni nella [#233](https://github.com/Edo771977/Atomic-Agent/issues/233). Le misure citate appartengono ai rapporti indicati. Nessun nuovo candidato è avviato.

## Cosa si può usare oggi

### 1. Parametri tipizzati · chiuso

#621 e #623 consentono di riusare un [modulo](../user/local-opt-in-tools.md#exporting-and-reusing-a-form) con testo, codice, intero, decimale o elenco. La persona inserisce i dati in una schermata privata prima delle azioni. Tre tentativi, poi si torna alla persona. La definizione esportata non conserva le risposte. Solo i parametri segreti sono mascherati lungo tutto il replay. Restano esclusi elenchi segreti, valori predefiniti salvati e sostituzioni in URL e selettori.

### 2. Lingua audio · chiuso

#624 e #626 consentono di [scegliere la lingua di un file](../user/local-opt-in-tools.md#trascrivere-un-file-audio). Il primo download richiede un consenso distinto. Restano fuori traduzione e invio automatico. Limiti di 25 MiB, 120 s e 16 KiB, con modello compatibile già presente per il cantonese. L’intestazione non attesta l’integrità dei pesi. Sulle tre letture [eseguite nella notte 37](../reviews/upstream-import-2027-01-10.md) la scelta ha ridotto il tempo mediano, senza migliorare la precisione.

### 3. Verifica nel replay · chiuso per la v1

#610, #613, #615 e #618 coprono lo stato (`check`), #628 e #630 il testo visibile (`text`), #636 e #639 il [valore di un campo](../user/local-opt-in-tools.md#checking-a-field-after-typing) (`value`). Serve un solo bersaglio nel documento principale. Un omonimo in un frame può fermare il passo. Il testo normalizza gli spazi, il valore solo NFC. Fuori i confronti approssimati, i campi riservati o personalizzati e la registrazione. Il controllo non ripete l’azione, che potrebbe avere già avuto effetto.

### 4. PDF di una pagina · sospeso

Nessuna delle [due condizioni di riapertura](pdf-one-page-2026-12-17.md) è cambiata. Manca ancora la prova di una sola pagina senza riparazione dell’indice e manca un arresto qualificato su Windows. Nuove prove **non eseguite**.

### 5. Visione locale · chiuso

#643 e #647 isolano il processo, #648 collega il comando, #651 e #652 completano protezioni, prove e [guida](../user/local-opt-in-tools.md#trascrivere-foto-di-testo-con-la-visione-locale). Con `--engine vision` la persona trascrive foto di testo e layout, controlla gli avvisi e sceglie se allegare. OCR resta predefinito. Fuori commutazione automatica e invio remoto dei pixel. Servono GPU e file verificati, su Windows x64 anche FFI. Limite di 20 megapixel. Numeri e foto brevi richiedono riesame. Dopo l’invio il testo entra nella normale cronologia della chat.

## Debito aperto

Le priorità tengono conto del rischio per la persona e della possibilità di distinguere una regressione da un problema di misura. I costi sono stime in notti, comprese le verifiche. Gli interventi e le nuove prove sono **non eseguiti**.

| Priorità | Evidenza e intervento | Costo e beneficio atteso |
|---|---|---|
| 1 | Serie reali Windows. Nella [notte 46](../reviews/upstream-import-2027-01-19.md) su main, con assensi **simulati**, le scadenze a 30 s sono state 0/60 con una serie, 1/180 con tre, 65/300 con cinque. La mediana dei due inventari è salita da 14,66 a 21,86 s. Serializzare le serie su Windows e ripetere separatamente i quattro esiti inattesi di `value`, aggiuntivi rispetto alle scadenze. | 1–2. Aumenta il tempo totale del banco, ma si può isolare un errore di confronto senza cambiare soglie, asserzioni o inventari. |
| 1 | Visione. [Notte 55](../reviews/upstream-import-2027-01-28.md), un annullamento Windows fallito a GPU condivisa, poi 20/20 dedicati **eseguiti**. Misurare arresto e rilascio sotto contesa. Verificare a parte riavvio, paging e cache native dove accessibili. | 2–3 con host dedicato. Si distingue un processo residuo da un ritardo e si circoscrivono le garanzie di riservatezza. La cancellazione fisica resta indimostrata. |
| 2 | Replay. Il limite [#555](../../src/tools/browser/README.md) riguarda possibili contatti TCP o TLS/SNI prima del blocco HTTP. Un risultato incerto dopo una scrittura richiede verifica umana. Misurare le connessioni e provare il ritorno alla persona senza ripetere l’azione. | 2–4 per isolare i casi e valutare una difesa prima della connessione. Riduce il rischio di contatti inattesi e doppi invii. |
| 2 | CI Windows, `engine-owned-child` e `core-process-identity`. Acquisire nascita, identità e uscita dei figli su main e sulla PR nello stesso ambiente. | 1–2 per caso. Distingue ritardi di osservazione da un errore nell’identificazione del processo. |
| 2 | CI ARM64, `sandbox-git-integration` con “Premature close”, e `scenario-replay` con Chromium reale. Riprodurre il primo seguendo chiusura di pipe e figlio, il secondo distinguendo avvio, pagina pronta e verifica. | 1–2 per caso sui runner interessati. Rende attribuibili i fallimenti intermittenti senza escludere prove. |
| 3 | W10.2 usa già la mediana di tre misure. Confrontare i tre campioni e il carico del runner con main prima di intervenire. | 1 per la diagnosi. Permette di riconoscere una regressione persistente senza alzare la soglia. |
| 3 | Visione. Il confronto OCR delle cifre può mancare o sbagliare e una foto breve può richiedere riesame. Ampliare il corpus con cifre discordanti, soli segni e frasi brevi. | 1–2. Quantifica omissioni e falsi avvisi mantenendo la scelta dell’allegato alla persona. |

## Ordine proposto per i prossimi candidati

Il [perimetro del fork](../user/fork-scope.md) resta invariato. Le proposte sono locali, su richiesta, senza nuovi canali o autorizzazioni permanenti. Tutte le prove sotto sono **non eseguite**. La scelta spetta al proprietario.

| Ordine | Voce e motivo | Rischio principale | Consenso necessario | Notti |
|---|---|---|---|---:|
| 1 | Anteprima prima di `/scenario save`. La persona vede quali passi e vincoli cambierebbero prima di sostituire una definizione. | Mostrare un segreto o salvare contenuto cambiato dopo la lettura | Lettura autorizzata e conferma della versione mostrata, fiducia per il replay separata | 1–2 |
| 2 | Diagnosi locale di disponibilità della visione. La persona scopre prima della scelta di una foto se mancano FFI, lettore ACL o file richiesti. | Divulgare percorsi oppure promettere che una futura esecuzione riuscirà | Richiesta esplicita e autorizzazione prima di ispezionare file configurati | 2 |
| 3 | Intervallo audio esplicito. La persona trascrive solo il passaggio utile di una registrazione di progetto già ammessa. | Includere parole esterne all’intervallo durante la decodifica o nei temporanei | Consenso al file intero e conferma dell’intervallo, allegato separato | 3–4 |

### Prove minime e confini

1. **Anteprima.** Simulare una sostituzione fra anteprima e conferma, un segreto e un annullamento. La vecchia definizione deve restare intatta. Su un progetto reale con spazi e link interni salvare la versione confermata, controllarne il digest e richiedere nuovamente fiducia. Fuori esecuzione, fusione automatica e trasferimento di fiducia.
2. **Diagnosi.** Confrontare su Windows i due runtime con e senza FFI e su Linux una cartella privata con e senza lettore ACL. Verificare un caso pronto e un rimedio praticabile per ogni esito incerto, senza foto, percorso nei log o avvio del motore. Fuori installazioni, correzioni dei permessi e riuso dell’esito come autorizzazione.
3. **Intervallo.** Usare audio locale con marcatori prima, dentro e dopo il tratto. Verificare i campioni inviati al trascrittore, un taglio valido, estremi invertiti, annullamento e rimozione dei temporanei su Windows e Linux. Fuori aumento dei limiti del file, montaggio e allegato automatico.

Per tutte le proposte, separare fixture e prove su host con variabile esplicita, ripetere 20 volte i nuovi test su filesystem o processi e cercare il sentinel in risultati, avvisi, sidecar, tracce, cronologia e log. Ogni incertezza deve lasciare una scelta alla persona.

**Raccomandazione.** Partire dall’anteprima di `save` perché permette di riconoscere una modifica indesiderata prima di scriverla e riusa il controllo del digest già presente.
