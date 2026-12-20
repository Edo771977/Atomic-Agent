# Bilancio della fase del 15 dicembre · 16 dicembre 2026

Status: proposed
Owner: docs/plans/

La [proposta iniziale](next-phase-proposal-2026-12-15.md) ha prodotto tre funzionalità utilizzabili su main. Le sezioni datate conservano le decisioni successive. Al 19 dicembre il candidato 3 è chiuso per la v1, il 4 resta sospeso e il 5 è in misura.

Per la chiusura della fase e le nuove proposte vedi il [bilancio del 20 dicembre](phase-balance-2026-12-20.md).

## Cosa si può usare

### 1. OCR con lingua esplicita

Su main, #607 (`1b498c0d00`) ha introdotto la scelta per una singola immagine. #609 (`5ff57c641a`) ha corretto inventario e cartella dati, #612 (`117c66c09c`) i nomi multilingue e i confini di lettura, #615 (`2982ec7bcf`) il caso degli antenati della home. Il comando ammette fino a tre lingue installate. Senza scelta resta ita/eng. L’inventario segue il consenso al file e condivide il limite di 30 secondi. Una lingua assente rimanda alla persona prima di leggere i byte dell’immagine.

Fuori per scelta restano installazione, rete, selezione per l’audio e invio automatico del risultato. La scelta del testo da allegare e inviare resta umana. Un inventario lento può scadere. Fra la verifica dei dati e l’avvio del motore resta una finestra di sostituzione. Le [misure su immagini sintetiche](../reviews/upstream-import-2027-01-03.md) non predicono la precisione su un nuovo documento.

### 2. Verifica di stato nel replay

Su main, #610 (`0249a7eb5f`) ha introdotto `check`, #613 (`6f3da48ace`) ha esteso attesa, controllo di unicità e avviso dopo un’azione, #615 (`2982ec7bcf`) ha vincolato la lettura al documento. La [PR #618](https://github.com/Edo771977/Atomic-Agent/pull/618) (`d90952c59b`, in revisione) confronta gli identificativi e legge i frame isolati in sessioni dedicate. Solo il controllo nel documento principale fornisce lo stato. Un omonimo in un iframe rende ambiguo il passo. Se manca la prova di unicità, occorre la persona.

Sono ammessi checkbox, radio, switch e menuitemcheckbox per ruolo e nome esatti. Il limite è di 32 frame totali e 30 secondi per passo, 10 se omesso. Mixed non soddisfa nessuno dei due stati. Esclusi ripetizione del click, scelta per somiglianza, verifica su testo o valori, registrazione del risultato e combinazione con screen. Un’azione precedente può aver già avuto effetto. Restano il browser dell’agente, il trust sul digest, le approvazioni vive e il [limite TCP #555](../../src/tools/browser/README.md).

### 3. Scambio di definizioni nel progetto

**Completo per lo scambio v1.** #591 (`60e70253a0`) aveva già introdotto `save`. #616 (`94c025d1df`) aggiunge l’esportazione del JSON canonico e l’anteprima esatta prima del gate. #618 (`d90952c59b`, in revisione) rifinisce spazi, nomi brevi Windows e lingua. Il ciclo export → save conserva il digest e azzera la fiducia. Parametri risolti, grant, cronologia ed esiti non viaggiano. Non sono previsti sovrascrittura, trasferimento in rete o replay all’importazione.

I letterali possono contenere dati privati che il mascheramento non riconosce. Verificare l’anteprima. La creazione può essere automatica secondo il livello di approvazione. Una sostituzione del padre fra controllo e apertura può lasciare un file vuoto fuori dal progetto con errore. Dopo un errore il file rimane da ispezionare.

**Miglioria facoltativa, una notte stimata.** Oggi il gate di `save` riceve il digest, il contenuto completo viene mostrato per `trust`. Un’anteprima prima del salvataggio permetterebbe di valutare anche un eventuale aggiornamento dello stesso nome. Servirebbero una vista transitoria protetta, verifica del digest fra anteprima e scrittura e prove su rifiuto, annullamento e dati riservati. Il consenso sul contenuto prima del replay resta separato.

## Ordine proposto per i seguiti

Propongo solo le prime tre voci come candidati. Le stime includono prove e revisione. Ogni avvio richiede una decisione del proprietario e rispetta il [perimetro del fork](../user/fork-scope.md). Le prove delle proposte sono **non eseguite**.

| Ordine | Voce e motivo | Rischio principale | Consenso necessario | Notti |
|---|---|---|---|---:|
| 1 | Parametri tipizzati per riusare i flussi esportati con codici e quantità validati | Valori nei log o sostituiti in URL e selettori | Nuovo trust del contratto, input privato a ogni uso, approvazione dei campi sensibili | 2–3 |
| 2 | Lingua audio per correggere il riconoscimento su note brevi con motore locale multilingue | Modello incompatibile, lingua sbagliata, trascrizione privata | Lingua esplicita per quel file, conferma prima della lettura e scelta separata dell’allegato | 2–3 |
| 3 | Verifica nel replay, v1 chiusa con `check`, `text` e `value` | Falso positivo su pagina cambiata, confronto o registrazione di un segreto | Trust del nuovo digest, lettura autorizzata, esclusione dei campi privati e delle eco nei risultati | 3–4 |
| 4 | PDF di una pagina, [sospeso il 17 dicembre](pdf-one-page-2026-12-17.md) dopo le notti 42 e 43 | Decompressione, script, riferimenti esterni | Consenso monouso al file e alla rasterizzazione isolata, allegato separato | 4–6 |
| 5 | [Visione locale](local-vision-2026-12-19.md), prima notte di misura con OCR | Testo inventato, memoria, log del provider | Scelta esplicita del file e del modello locale già disponibile, nessun invio remoto | 5–8 |

I primi due interventi riutilizzano ingressi privati o motori disponibili. Il terzo richiede prima una regola verificabile per i dati sensibili. PDF e visione aggiungono superfici di elaborazione che richiedono prove di isolamento o accuratezza proprie.

## Aggiornamento della notte 37 · 16 dicembre 2026

La numerazione segue la tabella dei candidati. Le [prove della notte 37](../reviews/upstream-import-2027-01-10.md) distinguono i controlli simulati dalle misure eseguite.

**1. Parametri tipizzati, completo per la versione 1.** Su main #621 (`8a00a34d49`) e #623 (`bae88452fc`) coprono testo, intero, decimale, codice ed elenco, con validazione prima di creare il browser e schermata privata. Restano fuori per scelta i valori predefiniti salvati, gli elenchi segreti, l’interpolazione in URL o selettori e l’esportazione delle risposte. Solo un passo `type` riceve il parametro. Il limite è di tre tentativi. I parametri senza tipo restano richiesti al passo.

**2. Lingua audio, implementazione completa per il perimetro concordato nella [#626](https://github.com/Edo771977/Atomic-Agent/pull/626) (`45908c5876`), ancora da integrare.** Su main la [#624](https://github.com/Edo771977/Atomic-Agent/pull/624) (`bc642d3820`, merge `6582d59598`) sceglie una lingua per un file, con conferma e allegato separati. La #626 completa primo download con consenso distinto, controllo GGML e compatibilità di yue. Per il cantonese occorre large-v3-turbo già installato e selezionato dal catalogo. Il controllo dei primi otto byte non garantisce autenticità o stabilità dei pesi. Restano i limiti di 25 MiB, 120 secondi e 16 KiB, senza traduzione né invio automatico.

**Eseguite** con base le misure su tre letture umane. Nessun guadagno di precisione. Con auto e con lingua esplicita il WER italiano è 29,17% su Linux e 20,83% su Windows, quello francese 30% e quello tedesco 33,33% su entrambi. Anche il CER è invariato. Il rilevatore ha scelto la lingua corretta 120 volte su 120. Il beneficio osservato è di tempo, con mediane inferiori di 837–952 ms su Linux e 527–704 ms su Windows. Una sola voce per lingua non permette di prevedere l’esito su note nuove.

**3. Proposta al proprietario, verifica di testo nel replay.** Partire dal confronto esatto di testo visibile dopo la prova di unicità. Prima di procedere occorre definire come escludere campi privati e impedire che il testo compaia negli esiti e nelle tracce. Servono nuovo trust del digest e lettura autorizzata. Valori e confronti approssimati restano fuori dalla proposta iniziale. Nessun avvio deciso, prove **non eseguite**.

## Candidato 3 · notti 38 e 39

La [notte 38](../reviews/upstream-import-2027-01-11.md) ha portato su main il passo `text` con [#628](https://github.com/Edo771977/Atomic-Agent/pull/628) (`9ad947de42`). Dopo una lettura autorizzata il replay verifica un solo nodo di testo visibile esatto nel frame principale. Il testo pubblico fa parte del digest. I segreti conosciuti sono esclusi e il risultato omette il contenuto della pagina.

Per decisione del proprietario, la [notte 39](../reviews/upstream-import-2027-01-12.md) prosegue con [#630](https://github.com/Edo771977/Atomic-Agent/pull/630), in revisione. Il confronto include anche contenitori generici, elenchi, link, pulsanti e dialoghi. Esclude il testo ritagliato sotto 2 × 2 px CSS o interamente fuori dal documento. Lo stesso criterio si applica al veto degli iframe. Versione 1, digest e trust della sessione restano invariati. Un testo prima assente può essere riconosciuto e una verifica prima superata può diventare ambigua.

Alla fine della notte 39 restavano da decidere la verifica dei campi e i confronti approssimati.

## Decisioni del 17 dicembre · notte 44

**Candidato 3, verifica dei valori avviata.** La [prima notte delle 2–3 stimate](../reviews/upstream-import-2027-01-17.md) riguarda il passo `value` dopo la compilazione. Si verifica un campo nativo univoco nel frame principale. Il confronto esatto applica solo NFC. Campi riservati, confronti approssimati e replay a schermo restano esclusi.

**Candidato 4 sospeso.** Lo [studio della notte 42](../reviews/upstream-import-2027-01-15.md) ha individuato due requisiti per la lettura confinata. Le [prove della notte 43](../reviews/upstream-import-2027-01-16.md) hanno mostrato che PDF.js 4.10.38 può accettare un conteggio errato o ricostruire un indice e che su Windows l’arresto supera il limite anche senza discendenti. Per riaprire il lavoro servono la prova di una sola pagina senza riparazioni e un arresto qualificato su Windows. Nel frattempo si può esportare manualmente la pagina come immagine e usare `/media-text`.

## Candidato 3 · decisione proposta il 18 dicembre, notte 46

Su main, con gli scenari abilitati, la v1 verifica lo stato di un controllo con `check`, un nodo intero di testo visibile con `text` e il valore di un campo nativo con [`value` (#636)](https://github.com/Edo771977/Atomic-Agent/pull/636). Serve un risultato univoco nella pagina principale. Un omonimo in un frame ferma la verifica. Il testo normalizza gli spazi, il valore conserva la grafia dopo NFC. Le verifiche non ripetono l’azione e un esito incerto richiede la persona.

La [#639](https://github.com/Edo771977/Atomic-Agent/pull/639) completa i casi misurati di etichette HTML, email singola e textarea su più righe. Le [prove della notte 46](../reviews/upstream-import-2027-01-19.md) distinguono host reali e simulazioni. **Propongo di chiudere il candidato 3 per la v1 dopo la revisione e l’unione della #639.** La stabilità del banco Windows sotto carico va seguita separatamente. Con cinque serie contemporanee su main sono scaduti anche giri del solo check. Quattro verifiche del valore hanno dato un esito inatteso, da approfondire.

Restano fuori per scelta i confronti approssimati, il testo ottenuto concatenando nodi, i campi riservati o personalizzati, le selezioni multiple, i bersagli negli iframe, il replay a schermo e la registrazione. Nessuna interpretazione del valore atteso. Il candidato 4 resta sospeso.

## Decisioni del 19 dicembre · notte 47

**Candidato 3 chiuso per la v1** su decisione del proprietario. Main comprende #639 (`68a5ff75e3`) e #640 (`9bceafdf26`). Il perimetro è `check`, `text` e `value`. Restano documentate le anomalie sotto carico della notte 46.

**Candidato 5 avviato, prima notte di misura.** [Confronto eseguito](../reviews/upstream-import-2027-01-20.md) su immagini pubbliche e sintetiche con Tesseract e un modello locale. L’integrazione è **non eseguita**. Il proprietario decide se proseguire dopo il rapporto. Il PDF resta sospeso.

## macOS

**Non eseguite** su un host macOS le quattro verifiche rinviate nel [ledger](../reviews/upstream-import-2026-12-16-night34-ledger.json).

- #1680 richiede permessi di accessibilità e una fixture propria.
- #1827 richiede 20 prove native del cache mount nella sola parte non MCP.
- #1905 richiede verifica del confine di lettura LSP legacy.
- #2047 richiede verifica dell’isolamento del renderer.

**Non eseguite** su macOS anche le prove della fase con Tesseract e dati lingua, Chromium con controlli e OOPIF, scambio su filesystem nativo con link, nomi Unicode e collisioni. I job generici del browser non dimostrano queste proprietà. Le prove **eseguite** su Windows e Linux e quelle **simulate** sono distinte nei rapporti delle [notti 31](../reviews/upstream-import-2027-01-04.md), [32](../reviews/upstream-import-2027-01-05.md), [33](../reviews/upstream-import-2027-01-06.md) e [34](../reviews/upstream-import-2027-01-07.md).
