# Proposta per il primo consumer di API importate

Status: proposal
Owner: docs/plans/

Data reale: **13 dicembre 2026**, Europe/Rome. Base esaminata: main
`09b2941de7`. Questo documento chiede una futura scelta del proprietario: non
approva un'integrazione, non registra tool e non modifica opzioni o default.
L'agente locale serve file e progetti dell'utente, secondo
[fork-scope](../user/fork-scope.md). L'[inventario delle API senza consumer](../user/imported-without-consumers.md)
descrive ciò che esiste oggi. L'ispezione del sorgente è **eseguita** su questo
host; tutti i test di integrazione proposti qui sono **non eseguiti**.

## Confronto e perimetro

| Candidata | Prima esposizione proposta | Stima futura | Revisione futura |
|---|---|---|---|
| Media-text, singolo file | Comando umano nella TUI, un file esplicito, audio locale come primo sottoinsieme | 3–4 notti per audio; altre 2–3 per immagini/provider | [sicurezza] |
| Replay browser fidato | Comando umano, scenario già presente e fidato per contenuto nella sessione | 3–5 notti | [sicurezza] |
| Lettura screen Linux nel replay | Estensione del consumer replay con selezione umana di una finestra | 2–3 notti dopo il replay, quindi 5–8 complessive | [sicurezza] |

Stime di progetto, non misure né impegni. La PR di questo documento è [doc/test].
Per tutte le candidate: nessun indice file, recorder, browser take-over, broker
persona o canale guest. Restano congelati i nove consumer persona
#1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072. #1855/#1867 restano rinviate.
UIA e renderer Windows chiusi con limite non sono dipendenze da riaprire.

## 1. Media-text su un singolo file di progetto

### Esperienza proposta

Comando umano futuro: `/media-text "assets/nota vocale.wav"`. La prima PR limita
la superficie all'audio locale; una seconda aggiunge immagini solo dopo la
revisione dell'ammissione pixel/provider. Nessun comando indicato qui esiste oggi.
L'utente vede file relativo, tipo, byte, destinazione e tetti prima dell'avvio:
«Leggere solo assets/nota vocale.wav (2 MiB) e trascriverlo su questo computer?
Durata massima 120 s; nessun invio al provider. Consenti una volta / Annulla».
Il consenso non autorizza altri file, un modello mancante o un invio remoto.

Se manca il modello: «Scaricare il modello di trascrizione scelto dalla
destinazione mostrata, dimensione e hash verificati? Il download usa la rete e
occupa spazio sul disco. Scarica una volta / Scegli un modello locale / Annulla».
Nome effettivo, origine, dimensione e digest sono dati della futura UI, senza
identificativi fissati qui. Nessun download implicito a seguito del consenso al
file. In offline si propone il modello già installato oppure si torna all'umano.

Per la successiva immagine: «Inviare questa immagine di progetto al provider e
alla destinazione indicati per estrarne testo? I pixel possono contenere segreti
che il filtro testuale non maschera. Invia una volta / Scegli elaborazione locale /
Annulla». Un sì non supera Privacy Shield, local-only, policy o offline.

Risultato: testo mascherato, delimitato come dato non fidato, file relativo,
modalità locale/remota, indicazione incompleto e ragione di arresto. Nessuna
scrittura automatica nel progetto, indice, memoria, cronologia tecnica o cache
del testo. Un'eventuale richiesta successiva di salvataggio usa i normali guard
di scrittura. La destinazione chat segue le regole ordinarie della sessione.

### Controlli presenti e lacune

- **Read scope/input protetti:** riusare `src/tools/read-scope/confine-reads.ts`,
  `read-scope-targets.ts`, `state-secrets.ts`, i protectedInputs del runtime e
  `read-admitted-file.ts`; il wrapper deve verificare sia nome sia destinazione,
  file regolare e identità prima/dopo consenso e lettura. Il helper attuale fa
  stat e poi riapre il percorso: chiamarlo dopo un solo controllo non elimina la
  race. Proporre lettura da descriptor/bytes ammessi per immagine e copia privata
  limitata dei byte audio per l'engine, con cleanup e identità coerenti.
- **Approvazione:** riusare `src/approval/dangerous-tool.ts`, `approval-gate.ts`
  e `approval-presentation.ts`; la nuova ammissione per file e download è da
  progettare, non è fornita da `enabled:true` o `allowModelDownload:true`.
- **Taint/provider:** riusare `src/tools/tool-egress.ts`,
  `src/tools/read-scope/read-taint-targets.ts`, `src/runtime/vision-route.ts`,
  `vision-local-only.ts` e `vision-request.ts` dove applicabile. Verificare nel
  futuro diff il punto esatto del guard caricato: non costruire un provider
  generico che scavalchi pin del turno, budget, Privacy Shield o destinazione.
- **Cancel:** `extractMediaText` propaga signal; conversione e trascrizione hanno
  timeout propri. Mancano un tetto totale corto per il consumer, controllo
  pre-stat/pre-download e gestione delle risposte tardive con cleanup.
- **Segreti:** riusare `src/error-reporting/secret-detector.ts`,
  `src/tools/tool-output-secrets.ts` e presentazione centrale. Il helper restituisce
  testo/error.message senza il funnel del tool: mascherare interi campi prima di
  limitare output, avvisi, sidecar, trace e storia; errori esterni diventano
  messaggi fissi. I pixel non sono mascherabili con un filtro di testo.

File futuri: nuovo `src/tools/os/media-text/media-text-consumer.ts` con test
adiacenti; adattare `media-text.ts` per input ammessi e limiti; nuovo comando in
`src/tui/` collegato da `src/tui/tui-command.ts` e composizione della sessione in
`src/runtime/`. Riusare `src/tools/audio/run-process.ts`, `whisper-models.ts` e
`src/local-llm/downloads/download-file.ts`, cambiandoli solo se il contratto
necessario non può essere imposto dal caller. Il routing immagini richiederà
lettura delle istruzioni runtime/vision prima di implementare. Nessun tool
model-callable nella prima PR: eventuale esposizione successiva deve aggiornare
di proposito inventari e pin del catalogo, schema e hash prompt.

### Limiti e rischi da chiudere

Il helper oggi ammette 200 MiB totali, immagini 20 MiB, conversione 5 minuti e
trascrizione 30 minuti. Proposta iniziale più stretta: audio 25 MiB, immagine
8 MiB, output 16 KiB UTF-8 e 120 s complessivi di elaborazione; nessun aumento
silenzioso o fallback remoto. Download separato: massimo 512 MiB/10 minuti,
limiti streaming, budget disco e digest verificato da catalogo revisionato,
pubblicazione atomica e rimozione parziali. Se il formato scelto eccede il tetto,
chiedere all'umano una scelta più piccola. Sono parametri proposti, da validare
con fixture ordinarie prima della futura PR.

Un timeout provider deve impedire pubblicazione tardiva; annullamento dei processi
locali deve chiudere anche i figli e rimuovere file temporanei. Copie audio solo
in directory privata, nessuna invocazione shell e nessun dato personale nel nome.
Per il download: policy e offline a ogni hop, origine ammessa, nessun accesso al
file utente, zero attivazioni automatiche. Una risposta remota non è attendibile
anche dopo masking. Nessun attestato di zero egress da un mock.

### Test futuri necessari

Default spento: zero stat/letture/provider/download/processi, confronto con main.
Un vincolo per test: fuori scope, input protetto, symlink/parent sostituito,
hardlink secondo il contratto scelto, file non regolare, crescita e sostituzione
durante la lettura; normale WAV e immagine nel progetto accettati, anche con
spazi/Unicode. Deny/cancel in ogni fase, consenso scaduto, cambio provider o file
durante l'attesa; nuova scelta ordinaria e retry umano funzionano.
Modello presente: zero download; assente: prima consenso distinto, poi fetch;
download negato/offline/hash errato/oversize/timeout: zero pubblicazioni e cleanup;
download valido accettato. Provider locale e remoto ammessi come controlli positivi;
policy, taint, budget, Shield e local-only negano il remoto prima di leggere/inviare.
Sentinel nei testi, nomi, errori, risultato engine e risposte tardive: assente da
risultati/avvisi/sidecar/trace/storia/log. I mock di questi sink sono **simulati**;
le prove native con fixture proprie e provider-spia sono **non eseguite** oggi.
Nuovi test con processi/filesystem reale solo dietro env esplicita, 20 giri;
mutazioni su ogni guard, inclusi controlli «uso normale accettato».

## 2. Replay browser di scenari già fidati

### Esperienza proposta

Comando umano futuro `/scenario replay verifica-progetto`. Mostra scenario,
digest di contenuto, numero passi, progetto e siti, senza parametri segreti.
Per contenuto non più fidato: «Fidarti una volta di questi esatti passi in questa
sessione? Questo non approva le azioni successive. Approva contenuto / Annulla».
Con contenuto già fidato non ripetere il trust inutilmente. Prima di un'azione
sensibile appare l'approvazione browser viva corrente, ad esempio «Confermare
l'azione Salva sul sito del progetto? Consenti / Nega»; password/pagamento
restano nel funnel browser_secret. La fiducia dello scenario non è un grant.

Risultato: passi completati e ultima vista ARIA mascherata/non fidata, o arresto
con motivo e invito a rivedere lo scenario. Nessuna ripetizione automatica di un
passo con esito incerto. Solo browser dell'agente, nessun profilo personale,
recorder, export di credenziali, download o upload.

### Riutilizzo e lavoro mancante

`src/tools/browser/scenario-store.ts` già vincola trust a digest e sessione,
controlla memoria abilitata/non-incognito, scope, input protetti e file nativi.
La prima esposizione mantiene quel limite: incognito non deve essere aggirato
passando contesti falsi. `scenario-replay.ts` richiede registry privato con
`dispatchGuard`, `checkRead`, `onDispatch` per taint e `onUntrustedOutput`,
approvazioni reali, parametro privato e signal del turno. Controlla contenuto
prima di ogni passo e dopo le attese, target semantico univoco e browser proprio.
Mantiene 200 passi, 60 s di esecuzione, 16 KiB output e 5 minuti separati per
input umano; il consumer può solo restringere. Masking centrale, contesto privato
e secret vault transitorio esistono; non passare parametri nella traccia esterna.

Manca la composizione della sessione e una UI privata per parametri:
nuovo `src/runtime/scenario-consumer.ts`, comando in `src/tui/` collegato a
`tui-command.ts`, integrazione al controller di turno e dipendenze reali di
`src/runtime/bootstrap.ts` (verificare il punto di composizione al momento
della futura PR). Il backend/browser policy si riusano, senza un registry permissivo
o un secondo loop di runtime. `src/sidecar/approval-payload.ts` va verificato
nei test di proiezione; nessun nuovo endpoint sidecar nella prima PR.

Rischi: pagina bugiarda, scenario modificato, target ambiguo, secret nei parametri,
azioni a metà e egress. Mitigazioni esistenti: ispezione live, trust per byte,
guard per passo, input privato, shutdown/cancel e risultato incerto senza retry.
Il limite #555 resta: gli attuali guard HTTP non garantiscono zero TCP/SNI;
non si riapre l'attribuzione né si promette isolamento di rete completo.

Test futuri: scenario ordinario già fidato (navigazione/click su app locale)
accettato; sessione/digest cambiati, ambiguità, input protetto e fuori scope
rifiutati con recupero umano. Deny a ogni passo impedisce i successivi; parametro
annullato/ritardato non entra in trace, payload o store. URL e redirect sotto
policy/offline/egress, browser personale rifiutato, backend proprio accettato;
200 passi/60 s/16 KiB e cleanup testati con clock/mock **simulati**, più prove
native opt-in con pagina/server propri, 20 ripetizioni e sentinel su tutti i sink.
Riutilizzare le suite `scenario-store`, `scenario-replay`,
`scenario-replay-approval`; nuova composizione testata attraverso il turno reale.

## 3. Lettura screen Linux dentro il consumer replay

### Esperienza proposta

Estensione successiva del comando replay: l'utente seleziona una finestra Linux
tramite UI del processo ospite. Lo scenario contiene solo `{kind:"screen"}`,
mai PID, app, finestra o consenso. A ogni acquisizione: «Leggere gli elementi di
questa sola finestra selezionata? Solo testo accessibile; nessun input o immagine
salvata. Leggi una volta / Cambia finestra / Annulla». Serve screen_capture
one-shot a tutti i livelli, anche per due letture consecutive della stessa finestra.

Risultato: snapshot semantico limitato e mascherato/non fidato, o richiesta di
nuova selezione se identità o finestra non sono verificabili. Nessun click,
testo/tasti, screenshot o salvataggio automatico. Il seguito CJK del click è
sicurezza del helper inerte; non è una dipendenza né autorizzazione di input.

### Riutilizzo e lavoro mancante

`src/tools/browser/scenario-replay.ts` e
[contratto screen replay](../../src/tools/browser/scenario-replay-screen.md)
già applicano scope/input/taint del registry privato, trust attorno a consenso e
capture, masked approval e cancel. `screen-linux-adapter.ts` verifica owner,
nascita/exe/processo e target dopo consenso; `screen-linux-atspi.ts` usa ambiente
ristretto, 5 s e 64 KiB. `screen-element-contract.ts` omette valori sensibili e
maschera interi campi, con 200 elementi/profondità 14 e testo bounded.
I byte non diventano permesso d'azione né prova di autenticità di provider GI
dello stesso utente.

Mancano selettore umano e presenter integrati, binding a sessione e generazione,
disponibilità AT-SPI/permessi e cancellazione durante selezione:
nuovo `src/runtime/linux-screen-selection.ts`, UI in `src/tui/` e composizione
`scenario-consumer.ts` proposta sopra. Riutilizzare adapter e replay, senza
registrare un tool globale o elevare capability. Non passare nomi grezzi della
finestra nei log della UI. Scope del progetto non restringe semanticamente tutto
il testo di una finestra: la selezione umana deve mostrare questo limite e la
policy di egress deve trattare il risultato come osservazione contaminata.

Rischi: PID riusato, cambio finestra durante consenso, provider GI bugiardo,
segreti nelle etichette, output incompleto. Recheck nativi, target live, masking
prima dei limiti e marcatura incompleto mitigano; se non verificabile si chiede
una nuova selezione umana. Nessun fallback a desktop intero o a Windows/macOS.

Test futuri: normale finestra GTK di progetto accettata, screen-only non avvia
Chromium; finestra/processo sostituito, password manager, ruolo sensibile,
identity unknown e bus assente arrestano senza acquisizione non autorizzata.
Nuova selezione ordinaria funziona. Due capture = due consensi a livelli 1–5,
Deny/cancel non acquisiscono, modifica scenario durante consenso richiede trust.
Nomi/valori/workingDir con sentinel non arrivano a risultati, avvisi, payload,
trace, storia o log; testare limiti Unicode/byte e input ordinari CJK.
Riutilizzare `screen-linux-adapter.test.ts`, `screen-linux-helper.test.ts` e
`scenario-replay-screen.test.ts` (**simulati**); futuro probe nativo su GTK/Xvfb
dedicato, gate env esplicito, 20 giri con controprova positiva e cleanup. Oggi
questa integrazione e queste prove native sono **non eseguite**.

## Raccomandazione al proprietario

Sceglierei **media-text su un solo file, iniziando dall'audio locale con modello
già presente**: l'utente indica esattamente il dato, l'utilità per il progetto è
immediata e non ci sono azioni browser irreversibili o selezione di un desktop.
La PR resta [sicurezza]: admission del file, copie temporanee, processi e sink
richiedono revisione. Download con consenso distinto può seguire nello stesso
progetto dopo i relativi test; immagini/provider sono una sotto-wave successiva,
senza riusare direttamente il helper come scorciatoia ai guard vision.
Replay browser è la seconda scelta; screen read viene dopo il suo consumer e
richiede un host Linux reale. Il proprietario può scegliere una delle tre o
rinviare tutte. Questa raccomandazione non attiva alcuna funzione.
