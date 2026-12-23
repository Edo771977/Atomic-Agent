# Local opt-in tools and host APIs

Status: current
Owner: docs/user/

This guide describes the source tree, updated on 14 December 2026.
An open pull request does not enable a feature in an installed build. Host APIs below require an embedding
application to supply its live approval, scope, cancellation and ownership dependencies.

| Feature | How it is enabled on main | Approval and platform limits |
|---|---|---|
| Read-only LSP, os.code.lsp | tools.lsp.enabled=true; default false. Restart to rebuild registration/catalog. | Isolated launch asks explicit one-shot trust_config for the resolved binary/project. Model-callable isolated lifecycle is Linux/Bubblewrap only; Windows/macOS refuse. |
| Linux accessibility elements | Host calls createLinuxScreenAdapter with enabled:true; absent/false is inert. No config key or model tool. | Linux AT-SPI/GI, session accessibility bus and host-selected process/window are required. Every capture asks human one-shot screen_capture at every level. No input or screenshot. |
| Scenario replay | `browser.scenarios.enabled=true`; default false. The menu and commands follow the current configuration. No model tool or sidecar endpoint. | Notes memory must be enabled and the session ordinary (non-incognito). Exact-content, session-only trust does not approve actions: each sensitive step keeps the live browser approval funnel, including browser_secret for passwords/payments. Agent-owned Chromium only. |
| Local app tools | tools.apps.enabled=true; default false. Restart. Registers app.list/read/create/update/delete. | Requires notes memory enabled and non-incognito state; reads keep scope/protected-input checks, mutations keep write/Trash funnel. Fusion workers and unreviewed runtime continuations do not receive app tools. Restrictive headless allowlists require exact names. |
| Local app preview | Sidecar app_open for the owning active session, after app enable/restart. | Explicit one-shot trust_config for opening; only Linux Chromium in verified Bubblewrap network isolation, CDP pipe, restrictive CSP, no runtime bridge. Windows/macOS and unverifiable isolation refuse with a human retry path. |

For example, the persisted choices are:

```json
{"tools":{"lsp":{"enabled":true},"apps":{"enabled":true}}}
```

Disabled apps preserve the filtered catalog, grammar and prefix bytes. The preview
is a bounded JPEG (1280×720, at most 512 KiB before base64), not an interactive app
or an HTML response. Storage approval does not authorize renderer execution.
Opening rechecks ownership, cancellation and approved content after the decision.
A category grant or smart-low result cannot reverse a human Deny in the same turn.

The LSP tool offers bounded read-only definition, references, hover and diagnostics.
It excludes Fusion workers and unreviewed runtime continuations. A restrictive
headless allowlist must name os.code.lsp exactly; os.* and os.code.* do not enable it.
Interactive reviewed TUI submissions retain ordinary policy admission.

Linux TypeScript uses the chosen read-only root and exact resolved server, Node,
TypeScript and library paths; it has no general toolchain-parent mount or open-read
fallback. Siblings and hoisted user packages remain unavailable. A missing dependency
may require a self-contained project. Server shims resolve to a real script; the
host can set ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT. If resolution fails, the isolated
model tool refuses. Legacy after-edit diagnostics preserve their separate warning
and unsandboxed fallback; they do not establish confidentiality. Python keeps its
existing interpreter/import limits, and Windows/macOS legacy server reads still
lack this OS boundary. URI filtering and masking do not prove text provenance.
Keep those diagnostics off when that confidentiality boundary is required.

## Browser scenarios in the TUI

Save `{"browser":{"scenarios":{"enabled":true}}}` in your config. The switch takes effect when the TUI reloads configuration.
With the option off, the built-in command is absent and does not read or
write scenarios or start the browser.

| Command | What it does |
|---|---|
| `/scenario list` | Names, step counts, sites and trust in this session. |
| `/scenario save "examples/check-project.json"` | Imports a bounded regular UTF-8 JSON file from this project, with scope/protected-input, link and identity checks. For a replacement, compare the old and new SHA-256 digests, numbered steps, changed fields and typed parameter constraints. Secret parameters stay masked. Check literal values in the source. Approve once through the write gate or cancel to keep the current definition. If the file or archive changes, start again. Even an identical import needs fresh trust before replay. |
| `/scenario export check-project "examples/check città.json"` | Shows the name, digest, destination and exact JSON before the write gate. Creates a new file in an existing project folder. Use `/scenario save "examples/check città.json"` in the other session, then review and trust again. |
| `/scenario trust check-project` | Shows the digest and exact saved steps for one explicit content decision in this session. Changed content, another session or a restart needs fresh trust. |
| `/scenario replay check-project` | Shows name, digest, steps, project and sites; asks for content trust if needed, then runs under the session's turn lock and cancellation. |

For example, create the following file for your own local test application:

```json
{
  "version": 1,
  "name": "check-project",
  "createdAt": "2026-12-13T00:00:00.000Z",
  "params": [],
  "steps": [
    { "kind": "navigate", "url": "http://127.0.0.1:8000/" },
    { "kind": "click", "target": { "role": "button", "name": "Continue" } },
    { "kind": "check", "target": { "role": "checkbox", "name": "Salvato" }, "state": "checked", "timeoutMs": 5000 }
  ]
}
```

Use the last step if Continue selects a checkbox named Salvato. A check reads
one exact accessible name and role (checkbox, radio, switch or menuitemcheckbox).
Choose checked or unchecked. A mixed state satisfies neither. The optional
timeout is an integer from 1 to 30000 ms and defaults to 10000 ms. During
the wait the agent checks again without repeating the action. A missing
target can appear before the deadline. Ambiguity stops replay immediately.
The control must be in the main frame and unique across the page, including
iframes. The agent checks at most 32 frames, counting the main frame.
A cross-site iframe can run in a separate process. The agent reads its
accessibility tree separately to rule out a second match. A match in both
the main page and an iframe is ambiguous. If a frame is still loading,
cannot be identified or read by the deadline, or the limit is exceeded,
the check is unverifiable. Ask the human to review the page because
uniqueness could not be established. A new document or a change of origin,
path or query also requires human review.
A fragment-only change in the same document is allowed. If a check fails or cannot be verified after a click, type or act
step, the terminal warns that an action may already be partially complete.
Review the live page before trying again.
The terminal reports the step number and outcome without saving the check
result. Adding a check changes the digest and requires fresh trust. Earlier
versions of the agent reject definitions containing this new step.

If Continue displays a confirmation, use this final step to check the message.

```json
{ "kind": "text", "text": "Ordine salvato", "timeoutMs": 5000 }
```

Use a public literal of 1–200 Unicode characters. Blank strings, deceptive
controls, parameters and known secrets are refused. The optional timeout
has the same range and 10-second default as `check`. The comparison is
case-sensitive and covers one complete visible text node. This includes
plain divs and spans, direct body text, list items, links, buttons, dialogs,
logs, notes, captions, quotations and styled text. It normalizes Unicode to NFC,
trims outer whitespace and collapses internal whitespace. Separate nodes
are never joined. “Ordine salvato con successo” therefore fails this check.

Values and descendants of inputs (including passwords), textareas, selects,
options and editable regions are excluded, as are text, search, combo,
list and spin boxes. Hidden or aria-hidden text, transparent or zero-size
text, CSS-generated content and names from aria-label, title or alt alone
do not count. After clipping, the text must measure at least 2 by 2 CSS
pixels and intersect the document. Text farther down a scrollable page
can count. Inside a panel with overflow hidden, clip, auto or scroll, only
the portion currently in view on each clipped axis counts. A closed panel,
a clipped screen-reader copy or text entirely off the document does not
count. Replay waits until timeout for a missing confirmation. It does not
scroll a panel to find it. Overflow on an inline span or a display:contents
wrapper does not hide the confirmation. A fixed toast can appear outside a
scrolling panel. For fixed and absolute positioning, clipping resumes at
the containing block, for example a transformed ancestor.

The check understands rectangular clips and simple CSS clip-path shapes
(inset with optional rounded corners, polygon, circle and ellipse) in pixels
or percentages, including sums and differences in `calc()` and nested
`min()`, `max()` and `clamp()`. Text wholly outside the shape does not count even inside
its bounding box. References such as `url(#x)`, `path()` and unfamiliar syntax
require human review. The check does not measure individual painted pixels,
occlusion or contrast.

Exactly one match must be in the main page. A duplicate or any match in
an iframe, including a cross-site frame, stops replay. Missing text is
polled until timeout. Unreadable frames, uncertain identity, unsupported
clipping shapes or a mismatch between rendered and accessible text require
human review.

**Compatibility.** Saved and trusted version 1 steps keep their digest and
session trust. A previously missing message may now pass. A previous success
may become ambiguous if another container or frame repeats the message.
A screen-reader-only message may now be missing.

Review the literal in the trust and replay previews. Save and export retain
it in plain text. Adding or changing it requires fresh trust. Earlier agents
reject definitions containing this step. Replay with a `text` step reports
only numbered outcomes and omits the page view. Screen replay is unsupported.

### Checking a field after typing

For a fixed quantity, follow the action with a separate read-only step.

```json
[
  { "kind": "type", "target": { "role": "textbox", "name": "Quantità" }, "text": "3" },
  { "kind": "value", "target": { "role": "textbox", "name": "Quantità" }, "value": "3", "timeoutMs": 5000 }
]
```

Use exactly one of `value` or `param`. A literal can contain 0–200 Unicode
characters. Use `"value": ""` to check a cleared field. Deceptive characters
and known credentials are refused. Save and export retain the literal in
cleartext. Review it before sharing. A changed definition requires fresh
trust. Older agents reject the new step even though the version stays 1.

A parameter must be typed and declared with `secret: false`. The check
uses the latest preceding `type` answer for that parameter. Without a
preceding use it asks privately before browser creation. For a number
input and an integer parameter named `qty`, use this pair.

```json
[
  { "kind": "type", "target": { "role": "spinbutton", "name": "Quantità" }, "param": "qty" },
  { "kind": "value", "target": { "role": "spinbutton", "name": "Quantità" }, "param": "qty" }
]
```

The role and accessible name must match exactly once in the main page.
A namesake in any iframe stops replay. Roles are `textbox`, `searchbox`,
`spinbutton` and `combobox`. Only native inputs, textareas and single selects
qualify. For a single `<select>`, use the selected option’s visible label.
A nonempty `label` attribute takes precedence. Otherwise replay strips
leading and trailing ASCII whitespace and collapses internal runs to one
space. For a multiline option displaying `Italia` with `value="it"`, expect
`Italia`. The submitted code is irrelevant.
Inside an optgroup, expect the same label without extra indentation.
For `label=" X "` include both spaces in the expectation. A spaces-only
label without an accessible value requires human review. A selected
disabled option counts. With no selection (including an empty list or
only disabled options with none selected), replay cannot verify the
field, even against `""`.

For a two-line textarea use `"value": "uno\ndue"`. Chromium stores LF.
`"uno\r\ndue"` is different. A textbox literal may use LF or CRLF with
nonblank content. The 200-character limit includes line breaks. A longer
field differs from a literal matching only its first 200 characters.

After `type`, check email, telephone and URL inputs as `textbox`, and a
search input as `searchbox`. Check the stored value. In Chromium, typing
`" a@example.test "` into a single email field stores `"a@example.test"`.
Use the latter for `value`. Replay does not trim your expectation.

Password, hidden, file, editable HTML, custom controls and fields marked
with `cc-*`, `current-password`, `new-password` or `one-time-code` are
excluded. Use `check` for checkboxes and radios.

The comparison applies Unicode NFC only. Case, spaces and spelling count.
For a spinbutton, match the exact DOM spelling. If the field contains
`3.0`, expect `"3.0"`. Both `"3"` and `"3,0"` fail. Replay uses Chromium’s
numeric reading only to cross-check the field. It never parses the expectation.

Replay waits up to 10 seconds by default (1–30000 ms) for the field to
appear, for its DOM and accessibility readings to agree and for the value
to match. It never repeats the action. At timeout an absent field gives
`passo N: campo non trovato`. An unreadable or inconsistent value requires
human review. Exclusion, ambiguity or an unreadable frame stops replay
immediately. Replay shows numbered outcomes and omits the page view.
A failed check after an action warns that it may already have taken effect.
Screen replay cannot use `value`.

A `value`, `text` or `check` confirmation after the deadline stops replay with
`passo N: verifica non completata entro il tempo previsto, chiedi all’umano`.
A confirmation exactly at the deadline still passes. If a later read times
out before returning, the last completed reading still applies.

### Exporting and reusing a form

Export writes only the definition, including parameter names, secret flags, types and constraints.
It needs no browser or network. Literal text in a type step goes into the file
in cleartext and triggers a warning. Review it before sharing. A known credential
or private state path requires review. Use a relative .json path. Internal links,
spaces and accents are fine. Protected paths, links outside the project, Windows
short aliases (on Windows) and deceptive names are refused. Ordinary names
such as flow~1.json are allowed. Existing files are never replaced.
The preview always appears before the write gate. If your approval level
automatically permits new project files, export can finish without a prompt.
If someone swaps the parent folder between the last check and exclusive
creation, an empty file can appear outside the project. The identity check
reports an error before writing the definition. No automatic deletion follows.
If verification fails, inspect the destination with the human before retrying.

For a reusable form, save a definition like this one. Replace the URL and
field names with those of your local application.

```json
{
  "version": 1,
  "name": "order",
  "createdAt": "2026-12-16T00:00:00.000Z",
  "params": [
    { "name": "qty", "secret": false, "type": "integer", "min": 1, "max": 999 },
    { "name": "unit", "secret": false, "type": "enum", "values": ["pz", "kg", "m"] }
  ],
  "steps": [
    { "kind": "navigate", "url": "http://127.0.0.1:8000/" },
    { "kind": "type", "target": { "role": "textbox", "name": "Quantity" }, "param": "qty" },
    { "kind": "type", "target": { "role": "textbox", "name": "Unit" }, "param": "unit" }
  ]
}
```

Each typed input is requested before any page action. A field check can reuse that answer. Use ↑ and ↓ for an enum.
Enter confirms and Esc cancels. Invalid input prompts again without echoing
it. After three attempts replay stops for human review. Spaces and leading
zeros are preserved. No answer is written to the definition.

| Type | Accepted input |
|---|---|
| text | Optional minLength and maxLength, up to 2000 UTF-16 units. Accents are allowed. |
| code | Nonempty ASCII with required charset digits, alpha, alnum or alnum-dash. Same length limits. |
| integer | Safe integer with optional inclusive min and max. |
| decimal | Declare separator as "." or ",". Up to six fractional digits, no exponent. |
| enum | Supply 1–50 distinct, nonempty values, each up to 100 UTF-16 units without controls. Options are public, so secret must be false. |

Numbers use ASCII digits and an optional leading minus. Earlier agents
reject a definition containing `type` on a parameter. Omit it for the original
unconstrained text prompt at the step itself. Changing a constraint changes
the digest and requires fresh trust.

Parameters have no saved defaults. Each use opens a private TUI screen whose
input is hidden and never enters composer history or the input event bus.
Enter confirms; Esc cancels. Only secret parameters are masked throughout the
replay, including results, trace, logs and approval projections. A non-secret
parameter can appear in the page view, dispatched tool trace and approval preview;
mark private values as secret. Every sensitive browser step asks the human even
at level 5, with smart approval enabled or a previous session grant. No inference
reviews or approves replay steps. Use the normal Esc-then-1 stop confirmation,
Ctrl+C or `/abort` to stop a running replay;
switching chats or quitting also cancels it. After a denial or uncertain result,
review the scenario and live page before trying again: no step is retried
automatically. The operation has isolated grants and denials: its decisions expire
when it ends, and the session permissions that preceded it return unchanged.
An explicit session/global revocation during the operation takes precedence over
restoration. The separate content trust remains session-local. The exact agent archive is read
without a project-scope question; other state paths keep the normal guards.
With the option off, the menu and palette match the default interface and a skill
or plugin named `scenario` keeps its command. A new chat stays in memory across
scenario commands, retaining the same content trust; no chat row or trace is
created just for these commands. Copies and deleted session births are refused.

The result reports completed steps and a masked, explicitly untrusted page view.
The browser uses a temporary logged-out context. This consumer has no recorder,
screen steps, uploads, downloads, screenshots, model tool or sidecar endpoint.
The fixed ceilings are 200 steps, 60 seconds of execution, 16 KiB returned page
text (including presentation metadata) and five minutes for replay human input. A changing page can still invalidate a
previous inspection, and a partially performed action is not rolled back.
The #555 limit remains: HTTP guards do not guarantee zero TCP or TLS/SNI traffic.

The Linux element adapter omits sensitive/password values, masks complete names and
values, and enforces a 5-second helper budget, 64 KiB envelope, 2,000 visited nodes,
200 returned elements and depth 14. It is separate from the older macOS screenshot/
input tools; those are not a Linux backend. Their defaults remain unchanged.
Windows UIA remains unimplemented: PR #570 contains only its contract and simulated
tests after an unstable native attempt; it supplies no production reader, replay
or input backend. Input/recorder is design-only in #569.

Implementation contracts: [LSP](../../src/tools/os/fs/lsp/README.md),
[screen adapter](../../src/tools/os/screen/README.md),
[scenario replay](../../src/tools/browser/README.md),
[app storage](../../src/tools/app/README.md).

## Trascrivere un file audio

Per audio e immagini evita controlli, segni bidi e caratteri invisibili in
ogni parte del percorso. Sono ammessi U+200C nelle parole (per esempio
`نامه‌ها.png` e `मैं‌ने.jpg`) e U+200D tra emoji o tra emoji e modificatore,
anche senza il selettore di variante VS16.

Imposta **tools.mediaText.enabled** a **true** nella configurazione e riavvia
Atomic Agent. Nel terminale scrivi `/media-text <file>` con un percorso
relativo alla cartella di lavoro della sessione. Racchiudi tra virgolette i
percorsi che contengono spazi, per esempio **/media-text "audio/nota vocale.wav"**.

Se conosci la lingua, puoi sceglierla per una sola trascrizione con
`/media-text --lang it "audio/nota vocale.ogg"`. La conferma e il risultato
mostrano il codice scelto. Usa un solo [codice di whisper.cpp](../../src/tools/os/media-text/media-text-languages.ts)
in minuscolo, per esempio `it`, `fr`, `de`, `en`, `ja` o `zh`. I codici OCR
come `ita` e le combinazioni con `+` non valgono per l’audio. Per il
riconoscimento automatico ometti `--lang`. Il valore esplicito `auto` è rifiutato.

La scelta vale solo per questo file e serve a trascrivere senza tradurre.
Per una lingua diversa da `en` il comando verifica i primi otto byte del
modello GGML installato, anche se hai rinominato il file. Se il modello è
solo inglese o il formato non è riconoscibile, scegli un modello multilingue
del catalogo e riprova.

Per il cantonese (`yue`) installa manualmente e seleziona come predefinito
`large-v3-turbo` dal catalogo. Servono 100 lingue. Un percorso personalizzato
in `ATOMIC_AGENT_WHISPER_MODEL` ha la precedenza e non identifica la voce del
catalogo. Rimuovi questa impostazione per usare il modello selezionato.
Se il requisito manca, il comando si ferma prima del consenso al file.

Per la trascrizione l’accesso è limitato alla cartella di lavoro corrente.
Le cartelle concesse in precedenza alla sessione restano fuori da questo
comando. Avvia l’agente da una cartella di progetto che non contenga la
directory di stato dell’agente. Se, per esempio, la directory di stato è nella
home, l’avvio dalla home fa rifiutare la richiesta prima del consenso.

L’agente chiede una conferma per leggere il file. Anche con `--lang`, se il modello locale manca
e il download è disponibile, chiede un secondo consenso. Il download esegue un
GET a un indirizzo fisso del catalogo, con eventuali reindirizzamenti verso
host autorizzati di Hugging Face. Non consulta i vincoli di progetto
`allowedEgress` e non invia contenuti del progetto. Per usare un mirror
`hfEndpoint` o `HF_ENDPOINT`, scarica e installa il modello manualmente, poi
indica il percorso assoluto del file in `ATOMIC_AGENT_WHISPER_MODEL`.

Per l’italiano e le altre lingue diverse dall’inglese, installa almeno
`base` (148 MB), il modello predefinito. Il più piccolo, `tiny` (78 MB),
può sbagliare anche frasi brevi. Tutti i modelli del
[catalogo](../../src/tools/audio/whisper-models.ts) sono multilingue.
Puoi anche scegliere `small` (488 MB), `medium` (1.534 MB) o
`large-v3-turbo` (1.625 MB). Per gli ultimi due serve l’installazione
manuale perché superano il limite di download di 512 MiB del comando.

Servono whisper.cpp e, per i formati da convertire, ffmpeg già installati.
I limiti sono 25 MiB per il file, 120 s complessivi di elaborazione e 16 KiB
di testo UTF-8. Puoi interrompere l’operazione dal terminale con Esc o Ctrl+C.

Il riquadro di chat indica il file e mostra il testo mascherato come dato non
fidato. Per allegarlo al prossimo messaggio, scrivi `/media-text attach`.
Il composer mostra il nome del file e il numero di caratteri. Usa
`/media-text detach` o Esc nel composer inattivo e vuoto per rimuoverlo
prima di inviare. Anche annullare,
cambiare chat, aprirne una nuova o uscire scarta l’allegato in attesa.

Finché non invii il messaggio, il testo resta nella chat transitoria e
l’allegato non viene salvato. All’invio, il modello riceve il testo già
mascherato, delimitato come dato non fidato nel messaggio utente dopo i
turni precedenti. Da quel momento fa parte della cronologia ordinaria
della sessione e può raggiungere il provider selezionato per il turno.
L’azione vale per un solo messaggio e conserva i normali controlli sui tool.
## Estrarre il testo di un’immagine

Con la stessa opzione **tools.mediaText.enabled**, disattivata di default,
scrivi per esempio **/media-text "scansioni/nota città.png"**. Valgono gli
stessi controlli sulla cartella di progetto e sui file protetti dell’audio.

Per PNG e JPEG (.png, .jpg, .jpeg) il comando legge solo l’immagine
principale statica. Nelle foto da telefono, i dati Samsung, l’immagine
ausiliaria Ultra HDR e il video di una Motion Photo che seguono la foto
restano fuori dalla copia. Il limite di 10 MiB vale per il file intero.
Per PDF, TIFF, GIF, WebP, SVG, HEIC, animazioni o documenti multipagina,
esporta manualmente una sola pagina in PNG o JPEG. Cambiare l’estensione
non basta. Gli altri limiti sono 20 milioni di pixel, 8.192 pixel
per lato, 30 secondi e 16 KiB UTF-8 compresa la cornice. Se serve, scegli
un’immagine più piccola. Il comando non la ridimensiona. Un risultato
incompleto mostra solo righe intere e non si può allegare. Le pagine molto
dense possono superare i 30 secondi anche entro i limiti di dimensione.
In quel caso ritaglia una porzione della pagina e riprova.

Per scegliere la lingua di una sola immagine, usa
`/media-text --lang <lingue> <immagine>`. Per esempio, scrivi
`/media-text --lang fra foto.jpg` oppure
`/media-text --lang fra+eng "scheda tecnica.png"`.
Metti `--lang` subito dopo il comando. Il resto dopo le lingue è un solo
percorso relativo. Per indicare un file chiamato `--lang` scrivi `./--lang`
(restano validi i limiti sui formati). Per l’audio usa un solo codice di whisper.cpp.

Puoi unire con `+` fino a tre codici distinti, senza spazi, nell’ordine
desiderato. Usa tre lettere minuscole e, se serve, fino a due suffissi
di tre a cinque lettere minuscole preceduti da un trattino basso, come
in `chi_sim_vert`. Separa opzione, lingue e file con spazi o tab. Sono esclusi `osd` ed `equ`. La conferma mostra la scelta.
Dopo la conferma il comando controlla l’inventario prima di aprire
l’immagine. Se manca una lingua, indica quale installare e si ferma.
Più lingue possono richiedere più tempo. Inventario e riconoscimento
condividono lo stesso limite di 30 secondi.

Installa a mano Tesseract e i dati delle lingue desiderate. Le versioni
3.x e il wrapper Snap (`/snap/bin/tesseract`) non sono supportati.
Su Linux installa il pacchetto di sistema. Su Debian o
Ubuntu puoi usare **sudo apt install tesseract-ocr tesseract-ocr-ita tesseract-ocr-eng**.
Per aggiungere francese, tedesco e cinese semplificato usa
`sudo apt install tesseract-ocr-fra tesseract-ocr-deu tesseract-ocr-chi-sim`.
Su Windows riapri il programma di installazione, seleziona le lingue
aggiuntive nei dati linguistici e controlla che i file come
`fra.traineddata` siano in `tessdata` accanto a `tesseract.exe`.
Poi aggiungi la cartella di tesseract.exe al PATH e riavvia il terminale.
Su macOS con Homebrew usa **brew install tesseract tesseract-lang**.
Controlla con **tesseract --list-langs** quali dati sono disponibili.
Se TESSDATA_PREFIX è vuota o contiene solo spazi, il comando la ignora
senza avvisi. Altrimenti il consenso annuncia la cartella personalizzata
senza mostrarne il percorso. Dopo il consenso il comando usa la cartella per
inventario e OCR solo se è locale, assoluta, esistente, senza controlli e
separata da progetto, stato e input protetti. Controlla il percorso indicato
e quello risolto, escludendo anche le cartelle che li contengono, la home e le cartelle che la contengono,
le radici, UNC e i percorsi dispositivo. Se la cartella non è ammessa, spiega
perché la ignora e usa i dati standard. Puoi usare una sottocartella dedicata
come `~/tessdata` indicandone il percorso assoluto.

Prima dell’inventario controlla solo i file `*.traineddata` delle lingue
richieste (ita ed eng senza `--lang`). Se un file punta nel progetto, nello
stato o in un input protetto, oppure non è verificabile, il comando si ferma.
Controlla i collegamenti o scegli un’altra cartella e riprova.
Senza `--lang`, se trova italiano e inglese usa **ita+eng**, altrimenti usa quella
disponibile. Se mancano entrambe, chiede di installarle e riprovare.

Prima di chiedere conferma, il comando cerca Tesseract nel PATH escludendo
le cartelle del progetto e dello stato dell’agente. Se manca, ti invita
a installarlo. L’unica conferma vale per quel file e quella richiesta. Mostra il percorso
relativo, i byte, i limiti e il criterio linguistico. Solo dopo il tuo sì
il comando legge l’intestazione e interroga Tesseract. Nel risultato puoi
controllare la risoluzione e le lingue effettive. Esc o Ctrl+C interrompono
l’operazione. Il file originale resta sul computer. Tesseract legge una
copia privata temporanea che l’agente rimuove alla fine. L’OCR non usa
la rete, non scarica modelli e non invia immagini o testo al provider.

Il testo mascherato rimane nella chat transitoria come dato non fidato.
Con **/media-text attach** puoi allegarlo al prossimo messaggio, con
**/media-text detach** puoi toglierlo. Solo all’invio il testo allegato
entra nella cronologia ordinaria e può raggiungere il provider del turno.

## Trascrivere foto di testo con la visione locale

Provala per un cartello fotografato di sbieco o una pagina con colonne e
riquadri. Confronta sempre il risultato con l’originale. Il modello può
saltare o inventare parole e scambiare le righe di una tabella. Ritaglia
le cifre piccole prima di riprovare. Per tabelle complesse o documenti da
archiviare serve una verifica manuale.

### Preparare i file

Serve una GPU NVIDIA con circa 7,3 GiB liberi nella memoria video. È
disponibile solo il profilo da 4 miliardi di parametri (4 B) su GPU.
Usa un profilo locale gestito, con la visione abilitata. Su Linux x64
serve `/usr/bin/setpriv` del pacchetto util-linux. Su Windows x64 serve
un Node che esponga `node:ffi` senza flag, per verificare il processo e
chiuderlo in sicurezza. La nuova build Windows x64 incorpora Node
26.15.1. Non serve installare Node sul PC. Il pacchetto include anche il decodificatore `@napi-rs/canvas`. Estrai tutto il pacchetto
e conserva le cartelle `vendor` e `node_modules` accanto all’eseguibile.
Il server e i due file del modello vanno preparati a parte. La visione
non è disponibile nella build Windows ARM64.

I vecchi pacchetti Windows con Node 25.7.0 restano senza FFI anche se
installi un altro Node sul PC. Se compare la richiesta di Node con FFI,
usa la nuova build x64 oppure avvia dai sorgenti con Node 26.15.1 x64
e il decodificatore installato. Puoi scegliere `--engine ocr` per
l’immagine. Anche da sorgenti e su Linux serve `@napi-rs/canvas`.
Il comando non installa né scarica nulla.

1. Scarica a mano i due file dalla [pagina ufficiale di Qwen](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/tree/1cd86afb9a95c410a6038ab3b40d8b578c892266).
   Salvali in una cartella privata, per esempio `llm` nella tua cartella
   personale. Il proiettore converte i dati visivi per il modello.
2. Dalla [release ufficiale b13494](https://github.com/ggml-org/llama.cpp/releases/tag/b13494)
   scarica la coppia di archivi per il tuo sistema. Su Ubuntu x64 scegli
   `llama-b13494-bin-ubuntu-cuda-12.8-x64.tar.gz` e
   `cudart-llama-b13494-bin-ubuntu-cuda-12.8-x64.tar.gz`.
   Su Windows x64 scegli `llama-b13494-bin-win-cuda-12.4-x64.zip` e
   `cudart-llama-bin-win-cuda-12.4-x64.zip`.
3. Controlla prima di estrarre. SHA-256 è l’impronta del contenuto di un file.
   Dalla cartella dei download esegui `sha256sum nome-del-file` su Linux o
   `Get-FileHash -Algorithm SHA256 -LiteralPath .\nome-del-file` in PowerShell.
   Ripeti per ogni file. Confronta tutte le cifre, ignorando solo maiuscole e
   minuscole. Per gli archivi usa le [quattro impronte verificate](../reviews/upstream-import-2027-01-25.md).
   Se un valore è diverso, fermati e riscarica il file corretto.
4. Metti il server e le librerie estratte dai due archivi direttamente in
   `vision/b13494` sotto la cartella dei modelli locali. Di norma è
   `models` dentro la cartella di stato. Se hai impostato
   `localModels.managed.dataDirOverride`, parti da quella cartella.
   Il file finale deve essere `vision/b13494/llama-server` o
   `vision/b13494/llama-server.exe`. Lascia qui solo i contenuti previsti
   dagli [archivi verificati](../reviews/upstream-import-2027-01-26.md).
   Su Linux conserva i collegamenti originali tra librerie.

| File | SHA-256 ammesso |
|---|---|
| `Qwen3VL-4B-Instruct-Q4_K_M.gguf` | `66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a` |
| `mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf` | `30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d` |

Su Linux verifica i file e le cartelle fino al primo antenato protetto di
root. Devono appartenere a te o a root. Nessun altro deve poter scrivere.
Per i tuoi file e le tue cartelle puoi usare `chmod go-w "percorso"`.
La scrittura del gruppo è ammessa solo per il tuo gruppo primario privato
omonimo, verificabile localmente, senza liste di accesso aggiuntive (ACL).
Contano anche quelle predefinite. Su Linux senza FFI, per esempio con
Node 25.7, il controllo cerca `/usr/bin/getfacl` e poi `/bin/getfacl`.
Il pacchetto `acl` è incluso in Ubuntu Desktop 24.04.4 amd64. Se manca,
su Ubuntu puoi installarlo con `sudo apt install acl` oppure togliere la
scrittura di gruppo dai tuoi file e cartelle con `chmod g-w "percorso"`.
Se usi un account aziendale o un disco
che non mostra i permessi, scegli una cartella privata su Linux.
Lascia invariati i permessi delle cartelle di sistema.

### Configurare e trascrivere

Integra questi campi nel tuo `config.json` senza sostituire le altre
impostazioni. Adatta i due percorsi assoluti. Su Windows puoi scrivere
`D:/Modelli locali/...`. Vedi il [riferimento delle impostazioni](settings-reference.md).
Riavvia l’agente.

```json
{
  "tools": {
    "mediaText": {
      "enabled": true,
      "vision": {
        "modelPath": "/home/maria/llm/Qwen3VL-4B-Instruct-Q4_K_M.gguf",
        "mmprojPath": "/home/maria/llm/mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf"
      }
    }
  }
}
```

Nel terminale scrivi `/media-text --engine vision "foto/cartello 1.jpg"`.
Scegli una sola immagine statica PNG o JPEG nel progetto. Niente PDF,
audio o opzione `--lang`. Il file può pesare fino a 10 MiB. L’immagine
principale deve stare entro 8 MiB, 20 milioni di pixel e 8192 pixel per lato.
Senza `--engine vision` resta attivo il riconoscimento ottico dei caratteri
(OCR). Il motore non cambia da solo.

Controlla percorso e dimensione e conferma solo quel file. Esc interrompe
il lavoro. Dopo il consenso, l’agente riduce il lato lungo a un massimo
di 1600 pixel. Invia solo i pixel ricodificati, senza metadati, a un
processo separato su questo computer. Se disponibile, Tesseract legge anche
l’immagine principale in memoria per un confronto. La chat resta attiva.

La vista è temporanea. Ignora le istruzioni contenute nell’immagine.
**Le cifre non coincidono** indica una differenza fra i numeri letti dai
due motori. Controlla importi, ordine e zeri anche se non appare l’avviso.
I due motori possono sbagliare insieme. **Controllo OCR non eseguito**
significa che manca il confronto. Verifica a mano oppure controlla
Tesseract e i dati per italiano o inglese.

Usa `/media-text attach` per vedere l’anteprima e allegare il testo
completo al prossimo messaggio. Con `/media-text detach` o Esc nel campo
vuoto e inattivo lo rimuovi. Prima dell’invio la visione non conserva copie
del testo, dei pixel, della codifica base64, delle istruzioni per la
trascrizione, della chiave temporanea o dei percorsi. L’originale e i
percorsi che hai scritto nella configurazione restano sul disco.

### Dopo l'invio

**Il testo che alleghi e invii diventa un normale messaggio di chat.**
Entra nella cronologia della sessione e raggiunge il provider della chat,
anche se remoto. Il provider riceve il testo allegato, senza i pixel.
Se le tracce sono attive, registrano anche il testo del messaggio
(`turn_started.userMessage`) e la richiesta al modello (`prompt_captured`).
Controllale prima di condividerle.

Per disattivare le tracce locali prima di inviare, imposta
[`tracing.trace.enabled`](settings-reference.md) su `false` in `config.json`
e riavvia l’agente. L’impostazione riguarda le nuove registrazioni.
Se usi anche [OpenTelemetry](../../src/tracing/README.md#opentelemetry-export),
disattiva separatamente l’esportazione con `tracing.otel.enabled` su `false`.

Per cancellare la sessione, attendi la fine del turno. Selezionala nella
barra laterale delle sessioni, premi `x` o Canc e conferma con `y`.
La cancellazione locale non ritira il messaggio dal provider.

### Limiti delle verifiche

**Non eseguiti** i riavvii delle macchine. Linux condivide l’host con Windows
e un riavvio interromperebbe anche le applicazioni aperte. **Non eseguita**
la verifica di swap e paging. Il contenitore non accede allo swap dell’host
e il file di paging di Windows non era leggibile con i permessi disponibili.
Non è garantita la cancellazione fisica dei dati in memoria.

### Se la visione si ferma

| Messaggio o problema | Come riprovare |
|---|---|
| Visione locale non configurata o file locali mancanti | Controlla le due chiavi, i percorsi assoluti e il riavvio. |
| Visione non abilitata o destinazione locale non autorizzata | Verifica il profilo locale gestito, la visione e i vincoli del progetto con chi li amministra. |
| Inserisci il server, visione indisponibile o libreria diversa | Ricontrolla versione, archivi, librerie, driver e cartella del server. |
| Identità non verificata | Verifica le impronte e i percorsi reali. Se la porta è occupata, attendi e riprova. |
| File estranei | Riparti da una cartella vuota con i due archivi ufficiali. |
| Cartella non protetta o di un altro utente | Controlla proprietario, permessi, ACL e destinazioni dei collegamenti anche sui file. Sposta l’installazione se necessario. |
| Permessi di gruppo non verificabili | Usa `chmod g-w` sulle tue cartelle e sui tuoi file del modello. |
| Serve setpriv o decodificatore immagini non disponibile | Chiedi di installare il componente indicato o scegli l’OCR. |
| Nome o immagine non verificabile, formato non ammesso | Usa un file normale del progetto con nome semplice. Separa la cartella di stato dal progetto. Esporta una PNG o JPEG statica. |
| File troppo grande, troppi megapixel, lato massimo o decodifica fallita | Ritaglia o riesporta l’immagine entro i limiti indicati. |
| Consenso non ottenuto, scaduto o richiesta annullata | Se vuoi ancora procedere, avvia una nuova richiesta e conferma. |
| Visione occupata o memoria video insufficiente | Attendi la fine dell’altro comando o libera memoria video chiudendo altre applicazioni. |
| Tempo di 60 s esaurito, lettura o risposta non verificabile | Controlla che il file sia rimasto invariato. Riprova con un ritaglio o con `--engine ocr`. |
| Risposta vuota, marcatore di testo assente o meno di tre parole con OCR vuoto | Una foto breve può richiedere un riesame anche se è leggibile. Riprova, ritaglia il testo o usa `/media-text --engine ocr "foto/cartello 1.jpg"`. |
| Risposta troncata o limite superato | Dividi la pagina in parti. Il testo incompleto non si può allegare. |
