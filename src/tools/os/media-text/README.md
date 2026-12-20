# Media text

Status: current
Owner: src/tools/os/media-text/

PDF: non ancora collegato.

Visione locale disponibile solo su richiesta esplicita.

[media-text.ts](media-text.ts) is the existing opt-in extraction helper for photos
and audio, with its original defaults and behavior. It has no new caller.
[media-text-consumer.ts](media-text-consumer.ts) is the host function for
one human-selected project-relative audio file or static PNG/JPEG. Its [runtime caller](../../../runtime/media-text-consumer.ts)
serves the opt-in terminal command.
Il percorso OCR predefinito resta separato dalla visione.

## Visione locale su richiesta

Con `tools.mediaText.enabled` attivo, `/media-text foto.png` e
`/media-text --engine ocr foto.png` usano Tesseract. Solo
`/media-text --engine vision "sub/foto 1.jpg"` apre un processo locale
dedicato su questo computer. Nessun passaggio automatico tra motori.
La visione rifiuta audio e `--lang`.

Aggiungere facoltativamente a `tools.mediaText` il campo `vision` con
`modelPath` e `mmprojPath`, entrambi percorsi assoluti locali. È ammessa
solo la coppia 4 B Q4_K_M e mmproj Q8_0 del [piano](../../../../docs/plans/local-vision-2026-12-19.md).
Installare manualmente server e librerie in `vision/b13494` sotto la cartella
dei modelli locali. Servono GPU CUDA, circa 7,3 GiB di VRAM e profilo locale
gestito compatibile. Su Linux serve `/usr/bin/setpriv`, su Windows x64 Node
con FFI. Il comando usa il decodificatore facoltativo `@napi-rs/canvas` già
presente tramite pdfjs-dist. Non installa nulla e lascia attiva la chat.

Prima della conferma si controlla la disponibilità del decodificatore senza
leggere il contenuto. Solo dopo il consenso si legge una PNG o JPEG statica
entro 10 MiB totali, con immagine principale entro 8 MiB, 20 000 000 pixel
e 8192 pixel per lato. Le code MPF, gain map o Samsung restano fuori sia
dalla decodifica sia dal controllo OCR. Skia decodifica i byte non fidati
nel processo dell’agente tramite `@napi-rs/canvas`. Un difetto nativo potrebbe
compromettere o terminare l’agente. L’OCR predefinito delega invece la
decodifica al processo Tesseract. Si avvia il server di visione solo dopo
la ricodifica riuscita. Il comando azzera il PNG completo dopo la copia
dei blocchi necessari, anche in caso di errore. Non può azzerare la memoria
interna di Skia. Prima del consenso le dimensioni in pixel sono ignote, perciò l’avviso sul possibile
ridimensionamento compare sempre. Il server riceve un PNG dei soli pixel,
lato lungo entro 1600 px, senza ingrandimento. I 60 s dal consenso includono
ricodifica, avvio, trascrizione, chiusura e controllo OCR. Tesseract riceve
solo la parte principale in memoria, con ita e/o eng, entro 30 s.

La vista e l’anteprima avvertono che il testo può essere inventato o
incompleto e che le istruzioni nell’immagine non sono fidate. Verificare
l’ordine delle colonne e le cifre, anche quando il confronto delle sequenze
decimali ordinate non segnala differenze. Duplicati e zeri iniziali contano. L’avviso non corregge la trascrizione.
Senza OCR la vista indica `controllo OCR non eseguito`. Risposta vuota,
marcatore, troncamento o meno di tre parole con OCR vuoto richiedono
riesame. Riprovare, ritagliare o selezionare esplicitamente OCR.
Solo testo completo e mascherato, entro 16 KiB UTF-8 inclusa la cornice,
è allegabile con `/media-text attach`. `/media-text detach` o Esc lo
rimuovono. Un successivo invio esplicito può raggiungere il provider della chat.

## One audio language

The TUI, runtime and consumer use [the same validator](media-text-languages.ts)
before admission. Audio accepts one exact code from whisper.cpp b5454.
For example, `/media-text --lang it "audio/nota vocale.ogg"` shows the
selection in the one-shot consent and ephemeral result. Pass it only after
`-l`. A missing default model follows the usual separate download decision
even with a language selected. Omitting the option retains automatic detection.
For explicit languages other than `en`, installed models need a readable GGML
header (little-endian magic 0x67676d6c and vocabulary size 51865 or 51866).
A custom filename gives no evidence of language support. For `yue`, require
the installed catalog ID `large-v3-turbo` and 51866 before any file prompt,
then check the header again after consent. On 99-language models the token
would collide with translation. The header check does not authenticate
weights or prevent substitution before the CLI opens its input.

## Verifica dei file della visione locale

Estrarre i contenuti di server e runtime CUDA b13494 per il proprio sistema
in una cartella dedicata `vision/b13494` sotto la radice dei modelli locali.
Il [manifesto](vision/release.ts) distingue le librerie obbligatorie dai file
facoltativi. Sono ammessi sia gli archivi completi sia i soli file richiesti.
Su Linux conservare gli alias originali oppure copiare le librerie come file
regolari con il nome SONAME. I pesi e il proiettore possono stare altrove.
Se il server è un link, installare le librerie accanto alla destinazione.

- **cartella non protetta: scrivibile da altri utenti (chmod go-w)**. Verificare
  le directory risolte fino al primo antenato di root protetto. Togliere la
  scrittura con `chmod go-w` sulle proprie directory o spostare i file in
  una cartella privata. Non modificare permessi di directory di sistema.
  Anche pesi, proiettore, server e librerie devono appartenere all’utente o
  a root. Verificare anche i file con lo stesso criterio delle cartelle.
  La scrittura di gruppo è ammessa solo per file e cartelle propri con gruppo
  primario omonimo senza altri membri, verificato in /etc/group e /etc/passwd.
  Su volumi che mostrano 0777 usare un filesystem con permessi Unix.
- **cartella non protetta**. Con scrittura di gruppo Linux verifica gli
  attributi delle liste di accesso (ACL), comprese quelle predefinite.
  Su Linux x64 si sceglie la prima libc di sistema verificata tra i cinque
  percorsi in [host.ts](vision/host.ts). Senza FFI, come in Node 25.7,
  si può usare il lettore già installato in `/usr/bin/getfacl` (pacchetto
  acl). Entrambi devono essere file di root senza scrittura di gruppo o
  altrui. Una lista presente o non verificabile richiede di togliere la scrittura
  di gruppo o spostare i file in una posizione privata.
- **permessi di gruppo non verificabili: usa chmod g-w sulle cartelle del modello**.
  Per account di rete assenti dagli elenchi locali, applicarlo anche ai file
  propri interessati. Per le prove su Linux con gruppo privato, setfacl e
  umask 002 usare `ATOMIC_AGENT_VISION_E2E=1 node --import tsx scripts/vision-probe/permissions.mts`.
- **cartella di proprietà di un altro utente**. Installare nella propria home
  e verificare anche la destinazione dei link.
- **file estranei nella cartella del binario**. Ripartire da una cartella
  vuota e dai due archivi ufficiali. Anche licenze ed eseguibili accessori
  devono corrispondere per nome e impronta.
- **libreria diversa dall’elenco ammesso**. Ripristinare la versione esatta
  e i suoi link. Evitare di mescolare versioni CUDA.

## Local image OCR

The one-shot file prompt gives the relative name, bytes, maximum dimensions,
deadline and language selection rule. Denial or cancellation at that prompt
must cause zero content reads and zero engine invocations. Exact resolution
and language availability therefore appear with the result, after consent.

The 10 MiB limit applies to the whole file, including trailers. After consent,
[header checks](media-text-image.ts) walk PNG chunks and JPEG markers on the
verified descriptor bytes. APNG, duplicate JPEG frame headers and dimensions
over 8192 per side or 20 million pixels are rejected before recognition. The
private copy ends at the validated IEND CRC or the first top-level EOI after
scan start. APP2 MPF stays in the JPEG. Secondary images, video and padding
after the primary image stay out of the copy. Tesseract decodes the pixels
without implicit resizing.

Before asking for consent the runtime checks only executable metadata in
absolute PATH directories outside the project and the agent state directory.
A missing executable returns immediately. After consent the runtime calls
the installed executable with separate arguments in the private directory,
with a minimal environment, no user configuration files and no model access
through the audio path. The language inventory and recognition share one
30 s deadline. Without an explicit selection, only exact ita and eng inventory
entries qualify, in that order, after the image checks. With `--lang`, validate
one to three distinct text codes before admission. After consent check exact
inventory membership before opening the descriptor. A missing code returns
to the person without fallback. Pass the original validated order as one
argument after `-l`. Codes allow up to two lowercase suffixes (47 characters total
including separators). Consent mentions a nonblank TESSDATA_PREFIX without
disclosing it. Only after approval, resolve a local absolute directory outside
project, private state and protected paths for both calls, including default
ita/eng selection. Exclude ancestors as well, home and drive roots, by
spelling and real path. Invalid directories yield a warning and system defaults.
Before inventory inspect only selected traineddata entries. Missing entries
are normal. Unverifiable or protected targets return control to the human.
Image rechecks retain the original 10 MiB ceiling. Audio and image names reject
controls, bidi marks and stray ZWJ. Allow ZWNJ in words and ZWJ between
pictographs or before an emoji modifier without requiring RGI membership.

With ATOMIC_AGENT_MEDIA_TEXT_E2E=1 set ATOMIC_AGENT_MEDIA_TEXT_TEST_DATA to
an English traineddata file to test a custom directory under code qaa (20 rounds).
See the [installation guide](../../../../docs/user/local-opt-in-tools.md#estrarre-il-testo-di-unimmagine).
Language loading failures with a successful exit still withhold the result.
No download, installation or network fallback is available.

The same masked whole-line 16 KiB result and explicit attachment apply.
The sent frame attributes the source to a local image text extraction.
Only the typed words can supply names, read roots or a Fusion request.

The host must supply every capability: the real `ReadTargetCheck`, current
session roots and protected paths, owning `ApprovalGate`, live credential masker,
private temporary-directory attestation, whisper model resolution, binary lookup,
and live offline/origin policy. There are no permissive security defaults.
Binary resolution must only locate installed executables, never install them.
Model resolution can reuse `resolveWhisperModel`; both ready and missing catalog
results retain its existing shape. Missing or unverifiable capabilities return
`ask-human`, allowing a new ordinary file or installed model choice.

## Admission and consent

Both the spelling and native real destination must remain within the session's
roots and pass `checkRead` as `os.fs.read`. Protected files and directory roots
are checked in both forms. The file must have a verifiable regular-file identity
and one hard link: without scanning protected directories, additional links have
unverifiable provenance, so the person is asked for a normal standalone copy.
Protected-input and identity checks run before `checkRead`, preventing approval
questions for files this consumer must refuse. The same inspection runs after
each guard await, so changing a file or protected-input list cannot escape it.
Internal symbolic links are supported; escaping links are refused. Native
realpath handles Windows case and 8.3 aliases. Parent identities and
dev/inode/size/mtime/ctime are rechecked around consent and descriptor reads.
Windows `.` and `..` path components are ordinary relative traversal subject to
those same admission rules; other components ending in a dot or space are refused.
This is scope discipline, not isolation against compromised same-account code.

Audio file consent is explicit and one-shot at every approval level. It shows relative
file, bytes, 120 s and `trascrizione su questo computer, nessun invio al provider`.
Each consent wait expires after five minutes. It cannot authorize another file
or a model download. Approval presentation masks exposed requests, observers and
decision errors while the gate retains its semantic policy targets privately.

Only after consent does the consumer open the pinned canonical file and read
bounded bytes through that descriptor. The engine gets a random-named private
copy, never the project pathname. The supplied private folder must already exist
outside the project. Its host spelling is canonicalized first, so macOS `/var`
and Windows short TEMP aliases work; scope and privacy checks use the resolved
destination. The host must attest it, each audio request directory, and every
model staging directory created beside the model. POSIX modes alone do not attest Windows privacy:
the runtime restricts the scratch root and model stage to the owner and verifies the ACL. Copies use
exclusive creation and mode 0600; request directories and model partials are
removed on success, error, denial, timeout and cancellation. Cleanup failure has
a fixed human-recovery message. Abrupt termination of the parent can leave a
temporary copy; this function installs no persistent sweeper.

## Local audio engine and download

Input is at most 25 MiB. ffmpeg conversion also has a 25 MiB ceiling; reaching it
returns to the human instead of silently transcribing a truncated conversion.
Conversion and transcription share one 120 s processing deadline, including
descriptor read and private-copy creation. The runner implements the shared
`RunProcess` argv/result contract, with no shell, a 1 MiB raw capture safety bound
and owned process-tree termination. It normally waits for native close before cleanup.
The old `runProcess` helper's limits and behavior are unchanged.

After stop, inherited pipes cannot delay cleanup indefinitely: after the bounded
kill attempt, a one-second grace destroys stdout/stderr and returns a fixed stopped
result. The complete stop bound is six seconds on Windows (five for taskkill plus
one for pipes) and one second on POSIX. Late close/data events publish no text.

Conversion fixes a demuxer for every supported extension and allows only the
`file` protocol; it never autodetects a playlist or concat input. MOV external
tracks and absolute references are explicitly disabled, following the
[FFmpeg format contract](https://ffmpeg.org/ffmpeg-formats.html#mov_002fmp4_002f3gp).
Both child processes run in the private request directory. Monotonic deadline
checks also withhold a result if synchronous masking overran the timer.

An installed model does not start the download transport. A missing model asks
for a separate one-shot approval naming source URL, exact size and SHA-256.
Offline, forbidden origins and offers above 512 MiB return to the human before
any download. A model download has a separate ten-minute deadline.
Installed-binary lookup and the ffmpeg-or-WAV requirement run before model
resolution and before any model download consent, avoiding unusable downloads.

[media-text-download.ts](media-text-download.ts) reuses `downloadFile` through a
one-request loopback relay. The shared downloader follows redirects and has no
per-hop policy or streaming-size hook, so this private relay admits each origin,
uses manual redirects and enforces the byte bound before forwarding chunks.
No global fetch/dispatcher is replaced, ambient bearer tokens are not forwarded,
and the relay serves only this request's model, never a project file. Live policy
is checked on redirects, streaming and before publication. Downloaded bytes are
hashed through a verified descriptor, then renamed atomically into the
canonical model directory outside the project. A private `mkdtemp` stage is
created beside the destination, attested by the host and pinned by identity, so
the audio temporary directory may be on another volume. Parent and stage identity
are checked around the transfer and publication; host aliases are canonicalized
and rechecked before rename. The entire stage, including all partials, is removed
on success or failure. There is no non-atomic copy fallback.

## Result and validation

Whole transcript fields are credential-masked before line selection and control
marker neutralization. The returned text has a nonce-framed untrusted-data
label, fits 16 KiB UTF-8 including its frame, and retains only complete lines.
Results carry the masked relative file, `mode: "locale"`, `untrusted: true`,
`incomplete` and a fixed recovery reason when stopped. Oversized output may
include a bounded partial transcript with `ask-human`; timeout/cancel publishes
no transcript, including late engine responses. Process and transport errors
never become raw result text. No transcript cache, memory, project, technical
history, sidecar or trace writer is present.

Default adjacent tests use simulated filesystem, process, fetch, clock and real
in-memory approval-gate behavior. Native tests run only with explicit flags:

- `ATOMIC_AGENT_MEDIA_TEXT_HOST_TESTS=1`: 20 repetitions of descriptor identity
  checks and a real loopback server, including valid/hash/size/offline transfers,
  exact request counts, atomic publication and partial cleanup.
- `ATOMIC_AGENT_MEDIA_TEXT_E2E=1`: installed ffmpeg, whisper.cpp and an explicitly
  selected `ATOMIC_AGENT_WHISPER_MODEL`, own one-second WAV, 20 iterations, zero
  fetches, private-copy cleanup and residual-process checks. Missing prerequisites
  print `NON ESEGUITA` and skip: they are never reported as a passed native proof.

The [terminal command](../../../../docs/user/local-opt-in-tools.md#trascrivere-un-file-audio)
uses an ephemeral chat result. With ATOMIC_AGENT_MEDIA_TEXT_E2E=1 the OCR
host cases generate synthetic Italian and English PNG/JPEG pairs for 20 rounds.
The first three JPEGs exercise a Samsung-style trailer, APP2 MPF with a
second JPEG, and a simulated MP4 trailer, respectively.
They require exact text after case and whitespace normalization, check cleanup
and report nearest-rank p50 and p95 over 40 runtime calls. Missing Tesseract
is reported as not executed.

For the Linux and Windows speech comparison, use the same synthetic PCM WAVs.
Generate them locally with eSpeak NG and ffmpeg from the original test sentences
(CC0) in an empty fixture directory.

```sh
espeak-ng -v it -s 145 -w raw-it.wav "Buongiorno a tutti oggi parliamo del nostro progetto in italiano"
espeak-ng -v fr -s 145 -w raw-fr.wav "Bonjour à tous nous parlons de notre nouveau projet en français"
ffmpeg -i raw-it.wav -ar 16000 -ac 1 it.wav
ffmpeg -i raw-fr.wav -ar 16000 -ac 1 fr.wav
```

Set `ATOMIC_AGENT_MEDIA_TEXT_E2E=1`, `ATOMIC_AGENT_MEDIA_TEXT_SPEECH=1`,
`ATOMIC_AGENT_WHISPER_MODEL_IT` to an installed multilingual model and
`ATOMIC_AGENT_MEDIA_TEXT_SPEECH_DIR` to that fixture directory.
Run `npx vitest run src/tools/os/media-text/media-text-linux.test.ts -t "speech comparison"`
on each host. Each of 20 rounds per language alternates which mode runs first,
checks process exit and cleanup, and reports WER and elapsed milliseconds.

On Linux, two additional checks require `ATOMIC_AGENT_MEDIA_TEXT_E2E=1`.
Use an isolated host with no network and an explicitly installed model.

- Set `ATOMIC_AGENT_MEDIA_TEXT_SPEECH=1` and `ATOMIC_AGENT_WHISPER_MODEL`
  to the absolute path of the installed English test model. Run `npx vitest run src/tools/os/media-text/media-text-linux.test.ts`
  with espeak-ng, ffmpeg and whisper-cli on PATH. For Italian, also set
  `ATOMIC_AGENT_WHISPER_MODEL_IT` to an absolute path to a suitable installed
  multilingual model. Only the test reads this variable. Without it, Vitest
  reports the Italian cases as skipped and logs the reason. Each enabled
  voice has 20 rounds with a synthesized WAV through the runtime. A second call
  per voice aborts halfway through the preceding recognition time. The
  simulated attachment checks the slash verb and untrusted frame. Word error
  rate uses lowercase NFC letter and digit sequences and a 30% limit per
  phrase. The Italian fixture exceeds this limit on the smallest catalog
  entry in the [Linux measurements](../../../../docs/reviews/upstream-import-2026-12-31.md).
- Set `ATOMIC_AGENT_MEDIA_TEXT_OCR_LANGUAGES` to `ita+eng` or `eng` and run
  `npx vitest run src/tools/os/media-text/media-text-host.test.ts -t "OCR native"`.
  This asserts the languages selected from the installed inventory. It also
  repeats each JPEG with cancellation during recognition, outside the
  latency sample. Provision the language sets on the test host beforehand.

These tests never install packages or models. They check fetch calls and
child termination. Network namespace and syscall checks are external.

## Verifica GPU facoltativa

Con stato di prova isolato impostare `ATOMIC_AGENT_STATE_DIR`, `V_DATA`
(cartella dei modelli locali), `V_MODELS` (coppia di file) e `V_CORPUS`
(corpus verificato della notte 48). Solo con `ATOMIC_AGENT_VISION_E2E=1`,
`node --import tsx scripts/vision-probe/command-smoke.mts` esegue cinque
giri dal comando. La variante `limits` richiede una chat di prova già attiva
che occupi la memoria della GPU. Controllare separatamente il PID e la
risposta della chat. Su una sola GPU con NVML disponibile si rifiuta
l’avvio se la memoria libera è inferiore alla dimensione della coppia.
Questa soglia non garantisce spazio per l’inferenza. Senza misura univoca
restano i controlli nativi di avvio.

### Matrice dal comando

Vedi la [guida utente](../../../../docs/user/local-opt-in-tools.md#trascrivere-foto-di-testo-con-la-visione-locale).
Usare solo stato e temporanei di prova. Con le stesse variabili del banco
GPU, impostare `TSX_DISABLE_CACHE=1` e `V_PRIVATE_TEMP` uguale alla cartella
privata indicata da `TMPDIR` o `TEMP`. La cache di compilazione può contenere
le costanti del programma. Nella radice del progetto eseguire a turno
`node --import tsx scripts/vision-probe/command-matrix.mts` e
`node --import tsx scripts/vision-probe/command-refusals.mts`.
Il primo misura gli errori su tutto il corpus, conta anche i rifiuti e
cerca tracce nello stato e nei temporanei. Il secondo conta aperture del
file, avvii osservabili da Node e richieste HTTP. Su Linux usare un utente
ordinario con gruppo privato, umask 002 e setfacl. I controlli non coprono
il riavvio della macchina. Entrambi richiedono `ATOMIC_AGENT_VISION_E2E=1`.

Per la verifica della privacy eseguire
`node --import tsx scripts/vision-probe/command-matrix.mts privacy`.
Nella copia del corpus aggiungere [symbols.png](../../../../scripts/vision-probe/symbols.png) della prova supplementare
della notte 54. Il banco verifica le impronte, crea sottocartelle isolate
e usa un processo per fase, con provider chat simulato. Controlla successo,
risposta vuota e interruzione, ciascuno seguito dal riavvio del runtime.
Verifica poi i soli segni nella vista e nell’anteprima di allegato,
l’invio esplicito di una trascrizione e un ulteriore riavvio.
Prima dell’invio nessuna copia è ammessa. Dopo, la sola eccezione riguarda
il messaggio inviato nella sessione, nella traccia di quel turno e nella
richiesta al provider. I dati della prova restano nella cartella isolata.
