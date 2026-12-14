# Proposta per estrarre testo dalle immagini con media-text

Status: proposal
Owner: docs/plans/

13 dicembre 2026, Europe/Rome. Proposta per file di progetto selezionati nel
terminale. L’operazione resterebbe opt-in, eseguita dalla persona nel turno
della sessione. Le soglie sono proposte da verificare. Le stime includono
implementazione, prove e documentazione.

## OCR locale con Tesseract già installato

- **Disponibilità e qualità.** Cercare un binario già installato e interrogare le
  lingue disponibili. Partire da italiano e inglese scegliendo fra i pacchetti
  presenti. Screenshot e scansioni nitide sono il caso migliore. Corsivo, foto
  oblique, colonne e tabelle richiedono un campione di qualità separato. Per le
  scansioni, 300 dpi è un riferimento per le fixture. Binario, Leptonica e
  lingue pesano diversamente per distribuzione. Prevedere decine di MiB per
  installazione e lingue iniziali, poi misurare binario, dipendenze e dati
  separatamente su Windows e Linux. [Dati e lingue Tesseract](https://tesseract-ocr.github.io/tessdoc/Data-Files.html).
  [Qualità dell’input](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html).
- **Limiti proposti.** PNG e JPEG statici, un’immagine e una pagina logica,
  massimo 10 MiB compressi, 20 megapixel decodificati e 8.192 pixel per lato.
  Escludere PDF, TIFF multipagina, SVG e immagini animate al primo rilascio.
  Per i PDF Tesseract richiede conversione o un percorso OCR distinto.
  Tempo iniziale di 30 secondi e output mascherato entro 16 KiB UTF-8.
  [Formati di input](https://tesseract-ocr.github.io/tessdoc/InputFormats.html).
- **Consenso e dati.** La stessa conferma singola dell’audio prima della
  lettura, limitata al file verificato e al turno. Nessun invio, download o
  installazione automatica. Testo mascherato nella chat transitoria. L’invio
  esplicito come allegato lo fa entrare nella cronologia ordinaria e lo
  sottopone alle normali regole del provider del messaggio.
- **Modifica al nucleo.** Conservare in `consumeMediaText` ammissione del file,
  guardie di progetto, consenso, copia privata, cancellazione e limite di
  uscita. Diramare per formato verificato prima di cercare gli engine.
  Il backend OCR riceve un’immagine verificata e una lingua dell’inventario,
  avvia il binario con argomenti separati ed emette testo. Verificare le
  soglie di decodifica prima di consegnare l’input al processo.
- **Prove e stima.** Simulate per scope, link, sostituzione del file dopo
  il consenso, formato e dimensioni, lingue mancanti, cancellazione,
  delimitatori ostili, mascheramento e assenza di rete. Su host reale con
  flag esplicito, corpus italiano e inglese, word error rate, latenza p50/p95
  e memoria di picco, con 20 ripetizioni dei casi I/O e processo.
  Stima **3–5 giorni**. Prove **non eseguite**.

## Modello di visione locale già configurato

- **Disponibilità e costo.** Serve un modello con input immagine e un provider
  già caricato che resti sullo stesso host. Verificare destinazione e capacità
  a runtime e prima dell’invio. Una modalità denominata local o una
  destinazione LAN non attestano un’elaborazione sullo stesso host. Riutilizzare
  uno slot esistente. Modello, encoder, buffer per i pixel e cache aumentano
  RAM o VRAM e la prima richiesta può pagare il caricamento. Prevedere
  memoria addizionale nell’ordine dei GiB se bisogna caricare il modello, con
  latenza da secondi a decine di secondi su CPU come ipotesi da misurare.
  Può aiutare per layout e foto, con rischio di omissioni e testo inventato.
  [Instradamento delle immagini](../../src/tools/vision/README.md).
- **Limiti proposti.** PNG e JPEG statici, al massimo 8 MiB e 12 megapixel
  in ingresso, una pagina, riduzione controllata a 1.600 pixel sul lato
  lungo, sotto eventuali limiti più stretti del provider. Nessun contenitore
  multipagina. Finestra iniziale di 60 secondi, incluso accesso allo slot,
  e 16 KiB di output UTF-8. Misurare la perdita di qualità sui caratteri
  piccoli prima di fissare la risoluzione.
- **Consenso e dati.** Una conferma prima della lettura che nomina modello
  e destinazione sullo stesso host. Se la destinazione è incerta o il modello
  assente, chiedere alla persona. Testo mascherato nella vista transitoria,
  con invio e cronologia solo dopo l’allegato esplicito. Nessuna persistenza
  di pixel, risposta dell’engine o payload grezzo tramite il consumer.
  Verificare anche la configurazione dei log del provider.
- **Modifica al nucleo.** Dopo ammissione, consenso e verifica del file,
  chiamare un backend host-only che usa l’interfaccia immagine del provider
  locale e la gestione slot del runtime, con strumenti e fallback remoto
  disabilitati. Il risultato passa dalla stessa maschera e dallo stesso
  limite dell’audio.
- **Prove e stima.** Simulate per capacità e provider assenti, offline,
  fallback remoto escluso, perdita del pin, cancellazione e assenza di
  chiamate a tool attraverso l’output. Su host reale con flag esplicito,
  confronto OCR/visione sullo stesso corpus, latenza a freddo e a caldo,
  RAM/VRAM di picco, concorrenza per lo slot e 20 ripetizioni I/O.
  Stima **5–8 giorni**. Prove **non eseguite**.

## Provider remoto di visione

- **Limiti proposti.** PNG e JPEG statici, una pagina, massimo 5 MiB e
  8 megapixel in ingresso, lato lungo al massimo 1.600 pixel nella richiesta.
  Applicare il limite del provider se minore, verificare la rimozione dei
  metadati e la dimensione inviata, timeout di 30 secondi e testo UTF-8
  mascherato entro 16 KiB. Escludere multipagina, batching, invii in
  background, retry automatici e fallback a un altro destinatario.
- **Consensi.** Prima conferma per leggere. Seconda conferma, distinta e una
  tantum, per trasmettere i pixel selezionati a un destinatario preciso.
  Mostrare file, provider, host e risoluzione trasmessa. La conferma è
  insufficiente se offline, se la policy/provider corrente lo vieta, se
  Privacy Shield impedisce l’invio di pixel oppure se un progetto vincolato
  non ammette l’egress. Proporre la classe esplicita `media-text:vision`
  per `allowedEgress` di questo nuovo consumer. La classe non esiste oggi.
  Richiedere anche il provider in `allowedProviders` dove applicabile.
  Ricontrollare policy di progetto e taint prima di chiedere il secondo
  consenso e immediatamente prima dell’invio.
  [Policy provider ed egress](../../src/llm/docs/provider-policy.md#egress-allowedegress).
- **Dati e conservazione.** Foto, documenti e screenshot possono contenere
  dati personali o credenziali nei pixel. Rimuovere i metadati riduce
  l’esposizione. La maschera testuale agisce sulla risposta, quindi il
  destinatario riceve comunque i pixel selezionati. Chiarire la conservazione
  a partire dalle condizioni del provider e del piano scelto. Se tali
  condizioni sono incerte, chiedere alla persona di scegliere una via locale.
  Il testo mascherato resta nella chat transitoria e segue la cronologia
  ordinaria solo dopo l’invio umano dell’allegato.
- **Modifica al nucleo.** Separare consenso di lettura e ammissione del
  destinatario. Usare un backend remoto che può inviare solo il contenuto
  del descriptor ammesso, al provider espressamente confermato. Niente
  richieste in modalità offline, redirect verso host differenti o cambio di
  provider dopo il consenso. Il nucleo applica le garanzie dell’audio
  per mascheramento, output e cleanup dopo la risposta.
- **Prove e stima.** Simulate per negazione dei due consensi, cambio di
  policy o destinazione, offline, errore, annullamento, pixel e metadati
  attesi, segreti esclusi dai sink e una sola richiesta al destinatario
  approvato. Su host reale con flag esplicito, almeno 20 giri su un endpoint
  controllato e una prova distinta con un fornitore e immagini sintetiche
  dopo l’autorizzazione del proprietario. Stima **8–12 giorni**. Prove
  **non eseguite**.

## Raccomandazione

Iniziare da Tesseract installato in locale per screenshot e scansioni singole.
Due lingue di partenza e un piccolo corpus consentono di misurare subito
accuratezza, memoria e latenza. Le garanzie di lettura, cancellazione e
mascheramento dell’audio restano applicabili. Considerare la visione locale
se il corpus mostra errori sistematici su foto o layout rilevanti. La via
remota merita una decisione separata sui destinatari, sulla conservazione
e sulla policy di progetto. La scelta spetta al proprietario.
