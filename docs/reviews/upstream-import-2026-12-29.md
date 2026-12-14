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
indica file e conteggio caratteri accanto agli avvisi del composer.
`/media-text detach`, Esc nel composer inattivo e vuoto, cambio chat, nuova
chat, annullamento e uscita scartano l’allegato. L’invio inserisce il blocco
delimitato come dato non fidato nel messaggio utente dopo i turni precedenti.
La trascrizione già mascherata segue da quel momento le regole ordinarie
della cronologia. Il runtime registra l’audio come fonte esterna per la
revisione delle approvazioni e Fusion. Memoria, radici di lettura,
espansione delle menzioni, richiesta originale di Fusion e guardia degli
input usano le parole digitate. Il fumetto conserva il riepilogo delle
menzioni e la freccia su richiama solo il testo digitato. La voce
Transcribe audio… precompila il composer. Il runtime
imposta il proprietario della cartella vuota della richiesta Windows con la
stessa procedura che usa per lo staging.

| Vincolo | Test o controllo |
|---|---|
| Opzione spenta | `off preserves the menu, help and autocomplete and uses ordinary unknown-command feedback` confronta menu, palette e risposta per i tre usi. |
| Consenso esplicito, flusso e posizione | `routes the human attach/detach verb without requesting a transcription`, `offers attachment in chat, labels the draft, and delivers one marked user message after earlier conversation` e `sends a plain message when the person has only transcribed the recording`. Il provider è simulato e riceve il prompt costruito. |
| Prefisso byte per byte | `keeps the identical hashed stable prefix with and without the submitted attachment` confronta buffer UTF-8 e SHA-256 con la stessa funzione hash dei pin di prompt. |
| Un solo turno | `clears the composer attachment after exactly one message`. |
| Scarto | `discards the pending attachment on %s`, sei casi per detach, cambio chat, nuova chat, abort, Esc e quit. |
| Iniezione e approvazioni | Le prove su delimitatori, radici e URL continuano a passare. Il gate reale, con inferenza simulata e `taintReview` attivo, chiede la revisione di una chiamata shell altrimenti automatica. Dopo il rifiuto, un nuovo turno senza allegato ripristina il percorso ordinario. |
| Nomi e menzioni | Anna, presente solo nell’audio, e Beatrice, presente solo nel file menzionato insieme all’audio, restano senza conferma. Un nome digitato può ancora essere confermato. I test coprono il fumetto, la freccia su e il salvataggio delle radici anche dopo una riscrittura del turno. |
| Richiesta e tastiera | Il prompt riconosce i turni visibili con menzione, allegato o entrambi, anche dopo un seguito breve, e conserva byte per byte il prefisso stabile. Esc chiude un menu o lascia la modalità inserimento di Vim e conserva l’audio. Sul composer inattivo e vuoto lo stacca. |
| Maschera e niente salvataggi prima dell’invio | `keeps the mask and only emits the pending transcript as a transient chat line`, con sink simulati per sessione, memoria, trace e sidecar. Il consumer runtime ha anche la prova di mascheramento a monte. |
| Persistenza all’invio | `serializes the attachment and the typed-only read-scope text`, con la proiezione della sessione e salvataggio simulato. Il turno conserva il blocco nel testo e le parole digitate in `namedPathsText`. |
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

I tre file di regressione hanno superato 20 giri da 49 test. La prima
esecuzione dei test prima delle modifiche ha riprodotto i difetti. I gate
`lint`, `imports:check`, `typecheck:tests` e `docs:check` sono passati.
Inventari e pin del catalogo sono invariati. Le due impronte delle chiamate
TUI nell’inventario delle origini sono state aggiornate dopo la revisione
dell’ingresso umano e del blocco audio. La prova ACL simulata passa su
Linux e Windows con il separatore di `node:path`. `git merge-tree --write-tree`
è pulito contro main e #597.

Le dieci mutazioni isolate sono state tutte rilevate. I test falliscono
togliendo la marcatura audio, marcando il messaggio normale, accettando
nomi da tutto il testo, togliendo il blocco menzioni nell’ordine sbagliato,
espandendo una menzione pronunciata, confrontando il turno espanso per
`### request`, usando il turno espanso per il seguito di Fusion,
perdendo lo snapshot delle radici, staccando l’audio prima della gestione
del menu oppure nascondendo l’avviso del composer.

La selezione richiesta sul commit pubblicato in Linux ha dato 13.786 test
verdi, 3 fallimenti e 88 casi soggetti alle condizioni preesistenti. I tre
fallimenti hanno gli stessi titoli e messaggi anche su main, in
`scenario-store-admission.test.ts`, `skill-write-targets.test.ts` e
`import-orchestrator.test.ts`. Su Windows, la selezione estesa ha riportato
13.434 test verdi e 22 fallimenti. Il confronto con main riproduce i nove
casi procfs e percorsi POSIX e i due errori di permesso sui symlink di
`project-instructions.test.ts`. Il blocco mirato della trascrizione,
dell’ACL simulata e dell’inventario delle origini ha superato 166 test sia
su Linux sia su Windows.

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
| 1 | [#596](https://github.com/Edo771977/Atomic-Agent/pull/596) **[sicurezza]** | Head `d2f4d0091931`, snapshot del 14 dicembre 2026 alle 07:58 Europe/Rome. Check 12 riusciti, 5 in corso, 1 escluso dalle condizioni del workflow. [Test Linux](https://github.com/Edo771977/Atomic-Agent/actions/runs/49230593376/job/151453366555), [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/49230593376/job/151453366654). |
| 2 | [#597](https://github.com/Edo771977/Atomic-Agent/pull/597) **[doc/test]** | Head iniziale `83b9d64118b7`, 10 check in corso. [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49170085583), [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/49170085650). |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), percorsi e preferiti cloud. Livello non dichiarato su GitHub. | Head `56ab053911ca`, 14 check riusciti e uno fallito. [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493). |

Nessuna PR è stata unita durante questa attività.
