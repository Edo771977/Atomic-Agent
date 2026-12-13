# Notte 25 — allegato di trascrizione e proposta immagini

Status: review
Owner: docs/reviews/

Le verifiche sono del **13 dicembre 2026**, Europe/Rome. Il nome di consegna
del rapporto segue la richiesta per la Notte 25. Il main locale aggiornato
aveva head `971106d532755c07dface8a119f450250aa4dce6`. GitHub indicava come
unite a main le PR #593, #594 e #595. La verifica locale di ascendenza ha
confermato `8fb47226d4`, `ba4bb2af5f` e `971106d532`. Verifiche **eseguite**.
[Ledger della notte](upstream-import-2026-12-13-night25-ledger.json).
Il ledger conserva metadati e decisioni ereditati dalla Notte 24 e aggiorna
solo la voce del consumer media-text.

## A. Allegato di trascrizione

Nella PR [#596](https://github.com/Edo771977/Atomic-Agent/pull/596),
`/media-text attach` usa lo stesso namespace del comando audio. Il composer
indica file e conteggio caratteri. `/media-text detach`, Esc, cambio chat,
nuova chat, annullamento e uscita scartano l’allegato. L’invio inserisce il
blocco delimitato come dato non fidato nel messaggio utente dopo i turni
precedenti. La trascrizione già mascherata segue da quel momento le regole
ordinarie della cronologia. Il testo allegato resta fuori dall’espansione
delle menzioni, dalle radici di lettura e dal testo che informa le decisioni
di approvazione. La voce Transcribe audio… precompila il composer. Il runtime
imposta il proprietario della cartella vuota della richiesta Windows con la
stessa procedura che usa per lo staging.

| Vincolo | Test o controllo |
|---|---|
| Opzione spenta | `off preserves the menu, help and autocomplete and uses ordinary unknown-command feedback` confronta menu, palette e risposta per i tre usi. |
| Consenso esplicito, flusso e posizione | `routes the human attach/detach verb without requesting a transcription`, `offers attachment in chat, labels the draft, and delivers one marked user message after earlier conversation` e `sends a plain message when the person has only transcribed the recording`. Il provider è simulato e riceve il prompt costruito. |
| Prefisso byte per byte | `keeps the identical hashed stable prefix with and without the submitted attachment` confronta buffer UTF-8 e SHA-256 con la stessa funzione hash dei pin di prompt. |
| Un solo turno | `clears the composer attachment after exactly one message`. |
| Scarto | `discards the pending attachment on %s`, sei casi per detach, cambio chat, nuova chat, abort, Esc e quit. |
| Iniezione e approvazioni | `contains fake delimiters, role tokens and instruction text inside one untrusted block`, `gives names in the transcript no read scope or authority in current and later approval requests` e `expands a deliberately typed URL but leaves a URL spoken in the transcript inert`. Il testo digitato conserva l’accesso ordinario e il gate mantiene le stesse risposte. |
| Maschera e niente salvataggi prima dell’invio | `keeps the mask and only emits the pending transcript as a transient chat line`, con sink simulati per sessione, memoria, trace e sidecar. Il consumer runtime ha anche la prova di mascheramento a monte. |
| Persistenza all’invio | `serializes the submitted attachment like an ordinary user turn with the same text and no extra fields`, con la proiezione della sessione e salvataggio simulato. |
| Inventari e pin | `step-main-parity`, `step-format-admission`, `tool-contract-conformance`, `gated-tools-inventory` e intero `src/prompt`. |
| Menu e Windows elevato | `prefills the audio command from the menu without reading a file` e `sets the current user as owner of the empty request directory under an elevated Windows token`. Quest’ultimo simula proprietario e I/O. |

| Tipo | Esito |
|---|---|
| **Simulate su main prima delle rispettive modifiche** | 15 fallimenti attesi nella prima serie TUI, 18 verdi. Un fallimento atteso per la fixture del proprietario, 3 verdi. Le due nuove prove isolano rispettivamente il composer vuoto e il dispatch aggiuntivo della menzione audio sul main. |
| **Simulate sulla candidata** | 400 test mirati verdi e 467 test in `src/prompt`. I 63 casi saltati nella selezione mirata sono governati dai flag e dalle condizioni preesistenti. |
| **Simulate, mutazioni** | 11 provate e 11 uccise. Coprono menu con flag spento, invio implicito, uso singolo, scarto al cambio chat e a Esc, delimitatori, radici di lettura, testo per le approvazioni, espansione URL, fuga nel feed e proprietario ACL. |
| **Eseguite su Windows** | Lint, imports:check, typecheck:tests, docs:check e confronto degli inventari. Smoke test host opt-in per la cartella della richiesta, 20/20 creazioni e verifiche ACL, senza cartelle residue. |
| **Non eseguite** | Trascrizione con i binari ffmpeg e whisper.cpp, interazione manuale con il TUI, prova con token Windows realmente elevato. I test su W10.2, sandbox-git-integration, engine-owned-child su Windows e scenario-replay con Chromium reale mantengono le condizioni preesistenti. |

La selezione aggiuntiva delle aree adiacenti, **simulata** su Windows,
ha prodotto 249 successi e 9 fallimenti sia su #596 sia sui sorgenti identici
a main. Titoli e messaggi dei nove fallimenti coincidono. La riproduzione
minima, verificata su entrambi, è
`npx vitest run src/tools/read-scope/state-secrets.test.ts`. I casi riguardano
il riconoscimento di procfs e percorsi sintetici POSIX nelle fixture Windows.

## B. Immagini

La [proposta immagini](../plans/media-text-images-proposal-2026-12-13.md)
confronta OCR locale, provider di visione sullo stesso host e provider di
visione remoto. Raccomanda di iniziare da Tesseract già installato, con PNG
e JPEG statici e un corpus italiano/inglese. La via remota richiederebbe un
consenso distinto per il destinatario, regole di egress esplicite e una
decisione sulla conservazione presso il provider. Prove **non eseguite**.
La scelta spetta al proprietario.

## C. Upstream

**Eseguito** `upstream:status` sul riferimento locale prima e dopo
`git fetch --refmap= --no-tags --no-write-fetch-head upstream +refs/heads/main:refs/remotes/upstream/main`.
Entrambi gli snapshot indicano `898d119cafc5a4fb3c793fa15f67524debc98ea8`.
Il range fra i due SHA è vuoto, quindi non ci sono nuovi commit o sotto-wave
da proporre. I due snapshot hanno gli stessi conteggi rispetto al fork,
119 identici, 21 già presenti, 66 puliti e 828 in conflitto.

## D. PR e CI

I due branch partono dallo stesso main. Controllo **eseguito** con
`git merge-tree --write-tree` per entrambi contro main e tra loro.

Snapshot GitHub **eseguito** il 13 dicembre 2026 alle 23:05, Europe/Rome.
I risultati sono riferiti agli head osservati. Lo stato dell’ultimo head
di ciascuna PR è nella relativa scheda Checks.

| Ordine proposto | PR e livello | Stato osservato |
|---|---|---|
| 1 | [#596](https://github.com/Edo771977/Atomic-Agent/pull/596) **[sicurezza]** | Head `dba0b83e972d`, 10 check riusciti e 7 in corso. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49169875452), [TUI](https://github.com/Edo771977/Atomic-Agent/actions/runs/49169875487), [Bubblewrap](https://github.com/Edo771977/Atomic-Agent/actions/runs/49169875434). |
| 2 | [#597](https://github.com/Edo771977/Atomic-Agent/pull/597) **[doc/test]** | Head iniziale `83b9d64118b7`, 10 check in corso. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49170085583), [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/49170085650). |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), percorsi e preferiti cloud. Livello non dichiarato su GitHub. | Head `56ab053911ca`, 14 check riusciti e uno fallito. [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493). |

Nessuna PR è stata unita durante questa attività.
