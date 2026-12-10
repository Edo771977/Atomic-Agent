# Import upstream — notte 11, rapporto richiesto 2026-12-15

Status: review snapshot; proposte aperte, nessun merge eseguito.
Owner: Edo771977.

## Correzione #539 — 10 dicembre 2026

Questa sezione prevale per la #539 e per lo stato corrente; quelle sotto conservano gli esiti storici. Main verificato: `9a8b0bc456b5`. Il proprietario ha unito anche #530/#534; nessun merge eseguito da questa attività. Un solo nuovo commit sul ramo esistente codex/night11-app-recovery-followup: `c87031b003d6` → `be45db58654f`. [Evidenza della correzione #539](upstream-import-2026-12-15-fourth-correction.json).

### Namespace e conservazione dei lock

I nuovi stage usano `.app-lock-stage.<id>.<32hex>`: il punto non è ammesso negli id, quindi il nome non può coincidere con il lock di un'altra app. Per i legacy con trattini, se il suffisso dopo .app-lock- è un id valido, la cartella viene sempre ignorata anche quando owner.json dichiara questa app. Gli altri legacy richiedono un owner valido e morto con appId esatto; un legacy vuoto non viene mai rimosso. I nomi esatti di tutte le directory selezionate sono nella preview umana. Root, symlink, pin e consenso umano una tantum restano vincolanti; il Deny con smartApproval e revisore low resta coperto.

Gli errori I/O vengono avvolti in App mutation refused. con il solo errno (EACCES/EIO), senza messaggio, path o cause originali. Uno stage illeggibile viene conservato e segnalato in recoveryWarnings con solo basename e codice; non impedisce un update ordinario. Il limite di 32 rimozioni per operazione conserva e segnala il lavoro restante anziché rifiutare l'operazione dell'app. Delete recovery restituisce recycled:false quando la directory era già assente. Aggiunto il newline finale al README. I punti già verificati di conservazione, Trash, ordine owner e hash restano coperti.

### Test e mutazioni

Prima sul vecchio head: **49 pass/11 fail → 60/0/0** nel writer. Comprende collisione con lock vuoto e con owner dell'altra app, legacy ambiguo, legacy vuoto non ambiguo, owner valido/morto/estraneo, nuovo namespace pubblicato, nomi esatti nel preview, EACCES di stage con update accettato, 34 stage con 32 rimozioni, recycled:false e sanitizzazione EACCES/EIO. Le fixture degli stage realmente propri sono migrate al separatore nuovo; i lock attivi conservano il nome esistente.

Verifica `npx vitest run src/tools/app` con prompt/origini/manifest: **Windows 613/0/0**, **Linux uid1000 611/0/2**. I due skip Linux preesistenti sono i casi drive/8.3 Windows nel reader e writer; entrambi eseguiti su Windows. Nessun test disattivato, saltato o messo in quarantena da questa correzione. File e directory, junction/alias interni, spazi, sottocartelle, 8.3 e drive non-C sono prove eseguite su Windows; errno e liveness sono simulati; anche il recycler è una fixture, non una prova del cestino OS. La copia Linux finale ha sorgente identica a quella pubblicata.

**10 mutazioni introdotte, 10 uccise e ripristinate**: esclusione collisione, legacy vuoto, namespace pubblicato, preview senza nomi, errno grezzo, stage illeggibile bloccante, cap bloccante, recycled sempre true, owner vivo, appId estraneo. **20×12 =240 pass/zero fail** per i casi filesystem nuovi o aggiornati. lint, imports:check, typecheck:tests e docs:check verdi; debito **659 invariato**. Rapporto/ledger: 478/0/0 su Windows e Linux uid1000 nei test censimento, status, prompt, origini e manifest; quattro gate verdi anche sul rapporto. Nessuna descrizione/schema di tool cambia, hash parity precedente conservato e src/prompt eseguito. Nessun sidecar event/SDK mirror modificato. Noreply e UTF-8, nessun trailer aggiunto.

### Conflitti e CI reale

merge-tree --write-tree pulito con main e #537/#543/#547. Il figlio **#544 dipende da #539**: il codice si combina automaticamente, ma **test e README hanno nuovi conflitti** di integrazione con questa migrazione, assenti sul vecchio head. Serve aggiornare il ramo figlio, che non è stato modificato o importato qui; il namespace a punti deve restare e le fixture owner v2 del figlio vanno conservate. #437 mantiene i conflitti già riprodotti sul vecchio head, fuori scope. Ordine: #539 corretta, integrazione #544 nel suo ramo, rapporti.

Snapshot dopo push: **2026-12-10T11:33:25.381Z**. #539 head `be45db58654f`: [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48536055192): in_progress; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48536055449): success; [Prompt regression](https://github.com/Edo771977/Atomic-Agent/actions/runs/48536055106): skipped; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48536055140): success. Gli stati in corso/in coda e skipped non sono passaggi. Sul vecchio head erano rossi i due casi estranei segnalati dal reviewer: sandbox-git-integration (Premature close) in Bubblewrap arm64 e shell-interactive.test.ts:130 in test (default install), trattati come intermittenti senza modificarli. Eventuali ricorrenze sulla nuova head sono riportate nello snapshot corrente, senza attribuirle al writer.

Ledger: 355 identità/categorie preservate, aggiornata la head #539 e registrate le unioni di #530/#534 da parte del proprietario. Nessun nuovo import upstream o modifica delle esclusioni/consumer congelati. I residui delle altre notti non vengono implementati in questa correzione.

## Terza correzione notte 11 — 9 dicembre 2026

Questa sezione prevale per lo stato corrente; quelle sotto conservano gli esiti storici. Main verificato su GitHub e con fetch: `4ea7e0590615`. #532 è stata unita dal proprietario, insieme alle già unite #531/#533/#535/#536. Corrette #530 e #534 sui loro rami, un solo nuovo commit ciascuna; aperta la piccola PR [sicurezza] #539 da main per il seguito delle app, un solo commit. Nessun merge eseguito. [Evidenza della terza correzione](upstream-import-2026-12-15-third-correction.json).

Snapshot CI: **2026-12-09T21:06:02.764Z**; gli stati in corso e gli skip non sono verdi. Il workflow Test gira solo con base main, quindi non è previsto su #534: eseguite localmente le aree toccate su Linux uid1000.

| PR | Head prima → dopo | Dipendenza | Windows pass/fail/skip | Linux uid1000 pass/fail/skip | CI GitHub sulla nuova head |
|---|---|---|---:|---:|---|
| [#530](https://github.com/Edo771977/Atomic-Agent/pull/530) | `82472a4d7c8f` → `12ab66ae1db8` | main | 2681/2/66 | 2683/0/66 | [Prompt regression](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403082951): skipped; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403082970): in_progress; [TUI (real terminal)](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403082773): success; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403082777): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403082775): success |
| [#534](https://github.com/Edo771977/Atomic-Agent/pull/534) | `27d63f40d7bb` → `62ea99bd1263` | dipende da #530 | 694/0/1 | 692/0/3 | [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48404369953): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48404369845): success |
| [#539](https://github.com/Edo771977/Atomic-Agent/pull/539) | `4ea7e0590615` → `c87031b003d6` | main | 605/0/0 | 582/0/2 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403981035): in_progress; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403980987): failure; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403981054): success |

### #530 — prefissi citati e descrittore registrato

`lsp-safe-text.ts` prova il prefisso esistente più lungo anche dentro quote, apici e backtick, ai confini di due punti, spazi e punteggiatura. Un file esterno seguito da :12:3, :12, :line o prosa resta mascherato, compresi nomi con spazi e file URI #L3. Il filtro dei turni runtime legge il descrittore registrato: un reload che spegne la configurazione non rende disponibile un tool rimasto nel catalogo. Con tool assente non viene aggiunto un filtro. Catalogo/prefisso, marcatore solo prompt e percorso predefinito restano quelli verificati nel giro precedente.

Prima sul vecchio head `82472a4d7c`: **54 pass/5 fail → 59/0/0**. Cinque nuovi casi LSP coprono hover e diagnostiche, quote/apici/backtick, spazi e Windows con metadati inerti; il caso aggiuntivo agent-loop copre entrambe le combinazioni config/descrittore. Negativi ordinari a/b, //, 1/2, react/jsx-runtime, https:// e relativo scoped. Due mutazioni introdotte, uccise e ripristinate (whole-token-only, configurazione live). Stabilità 20×6 =120 pass/zero fail.

Verifica richiesta `npx vitest run src/tools/os/fs/lsp src/prompt src/agent`, con inventari origini/manifest: Windows **2681/2/66**, Linux uid1000 **2683/0/66**. I due errori Windows sono identici su main aggiornato (**59/2/0**): EPERM nella creazione di file symlink in profile-loader/read-coverage. Nessuna aspettativa modificata o skip aggiunto. Riproduzione:

```sh
npx vitest run src/agent-profiles/profile-loader.test.ts src/agent/progress/read-coverage.test.ts
```

### #534 — integrazione e inventario protetto

Incorpora il nuovo head di #530 senza perdere la logica di troncamento: il nuovo caso di hover/diagnostica combina percorso citato, :12 e confine dei 32 KiB. L'inventario fisico protetto resta riusato per chiamata e validato dopo gli await. Budget alzato da 4096 a **65536 voci complessive tra le radici per dispatch**, profondità 16 invariata: un limite ancora finito permette cache con migliaia di voci. I symlink annidati vengono ignorati senza seguirli; un input protetto esplicitamente nominato continua a essere canonicalizzato. Nessuna cartella esclusa per nome: prompt-cache può contenere dati protetti. Un alias fisico protetto o metadati incerti/esaurimento del limite continuano a rifiutare.

Prima sul vecchio head `27d63f40d7`: **36 pass/1 fail** per i due nuovi casi del figlio; dopo anche i cinque nuovi casi citati ereditati: **42/0/0**. Il caso con 5000 voci simula i metadati, usando hard link e symlink reali nella fixture: uso ordinario accettato e alias protetto aggiunto rifiutato. Test completo LSP/prompt più filtro e inventari: Windows **694/0/1**, Linux uid1000 **692/0/3**. Stabilità 20×7 =140 pass/zero fail. Corrette le firme overload fs del mock, senza nuovi debiti.

### #539 — seguito di #532 da main

EACCES/EIO su una coppia valida vengono rilanciati: solo ENOENT, formato/UTF-8 e dimensione classificano danno. Create/delete con coppia rovinata senza storico mandano l'intera cartella al cestino prima di procedere; nessun unlink definitivo dei contenuti. Owner.json resta l'ultimo file rimosso, prima della propria directory; un errore precedente lo conserva. Il pin del lock viene verificato anche dopo l'attesa asincrona del cestino. La pulizia degli stage ammette solo nomi esatti dell'app dentro apps/, senza symlink: owner morto valido o stage vuoto con decisione umana una tantum. Vivi, incerti, estranei e record non riconoscibili restano intatti. SHA-256 di manifest canonico e HTML riusa una revisione identica senza consumare retention.

Prima su main: **43 pass/8 fail → 52/0/0**, incluso un ulteriore caso rosso poi corretto sul lock sostituito durante Trash. Test app/prompt/inventari Windows **605/0/0**, app/prompt Linux uid1000 **582/0/2**. Sei mutazioni introdotte/uccise/ripristinate: errori I/O ignorati, unlink dati, owner rimosso prima, stage non puliti, duplicazione storico, pin post-Trash omesso. Stabilità 20×9 =180 pass/zero fail. Il nuovo gate stage conserva il Deny con smartApproval e revisore low. Test positivi ordinari e fixture reali Windows di alias interni, sottocartelle/spazi, 8.3 e unità non-C restano verdi; I/O e liveness sono simulati.

**Coordinamento prima del push:** il ramo locale non pubblicato `codex/night12-app-lock-identity` contiene modifiche sovrapposte al parsing/serializzazione dell'owner. Non è stato toccato. #539 lascia invariato il formato v1 e concentra lettura/liveness in readOwner, condiviso da lock attivi e stage. L'estensione host/boot della notte 12 dovrà essere integrata in quel punto per entrambi, conservando i test di recupero; non si dichiara che i due alberi locali siano già integrati.

CI #539: Bubblewrap **arm64 rosso**, run [48403980987](https://github.com/Edo771977/Atomic-Agent/actions/runs/48403980987), job 148661093808: caso Git metadata in sandbox-git-integration.test.ts, **Premature close**, 105 pass/1 fail/6 skip; normal e root verdi. File e workflow non modificati qui. Nessuna riproduzione nativa identica su main ottenuta in questa attività: il rosso non viene classificato come preesistente dimostrato. La notte 12 tratta separatamente la stabilità delle fixture in #538. Ultimo stato complessivo nella tabella.

### Gate, skip, conflitti e ordine

lint, imports:check, typecheck:tests e docs:check verdi per tutte e tre le PR; debito **659 invariato**. Rapporto/ledger: test censimento, upstream status, prompt, origini e manifest Windows 478/0/0, Linux uid1000 478/0/0; anche i quattro gate del rapporto verdi. Nessuna descrizione/schema di tool cambiata in questo giro, hash parity precedente conservato intenzionalmente; src/prompt eseguito su tutti i rami. Nessun evento sidecar o mirror SDK modificato. Test nuovi su filesystem ripetuti 20 volte, senza dipendenze da processi/rete personali. Noreply, UTF-8, nessun trailer aggiunto.

Skip espliciti preesistenti: #530 Windows 63 casi cost/parity W10.2 non attivati, 2 profile-file-fail-closed di piattaforma e 1 launcher LSP; Linux 63 W10.2 e 3 casi dispatcher Windows. #534 Windows 1 launcher LSP, Linux 3 dispatcher Windows. #539 Linux 2 casi reader/writer di drive/8.3 Windows; Windows zero. Dettagli per nome nell'evidenza. Nessun test saltato o messo in quarantena da questa correzione. Le varianti Windows citate con stat inerte sono prove simulate; junction, drive e 8.3 delle suite sono eseguiti realmente. Non eseguiti nuovi server reali, renderer, AT-SPI o replay.

merge-tree --write-tree pulito con main e tra #530/#534/#539/#537, oltre alla #538 pubblicata. #534 risolve la sovrapposizione con #530 nel commit d'integrazione. La #437 ha già conflitti con main (triage, agent-loop, tui-command); riproduzione salvata, nessuna modifica al ramo escluso. Ordine: #530 → #534; #539 indipendente da entrambe, poi integrazione host/boot notte 12; #537 dopo le PR di codice. La sola sovrapposizione locale non pubblicata host/boot è dichiarata sopra.

Stato delle voci: #1905 sw4 in review #530+#534; #2047 sw1-sw3 e recovery #532 su main, policy sw4 #531 su main, seguito recovery #539 in review; restano renderer eseguibile sw4 e sw5 catalogo/UI. #1680/#1691: sw2 tutte le piattaforme e sw4 replay ancora rinviati in questa attività; #1867 resta rinviata/esclusa per il consumer subagent.run. Nessun nuovo import upstream o variazione delle esclusioni/consumer congelati. I 355 elementi del ledger mantengono identità e categorie; aggiornati main, merge del proprietario, head e residui.

## Prima correzione notte 11 — 9 dicembre 2026

Questa sezione prevale sugli snapshot originali sotto per head, test e CI delle #530/#534/#532. Un solo nuovo commit per ciascuna PR, sui rami esistenti; nessuna PR nuova e nessun merge remoto. Main verificato: `6eaf6162a4a4`. Il proprietario ha unito #531, #533, #535 e #536; restano i limiti già dichiarati per renderer eseguibile, backend screen e #1867. [Evidenza della prima correzione](upstream-import-2026-12-15-first-correction.json).

Snapshot CI: **2026-12-09 19:44:48 UTC**. Righe riferite alle head nuove; nessun precedente verde sostituisce un esito corrente rosso/in corso.

| PR | Head prima → dopo | Dipendenza | Windows mirato pass/fail/skip | Linux uid 1000 mirato | CI GitHub |
|---|---|---|---:|---:|---|
| [#530](https://github.com/Edo771977/Atomic-Agent/pull/530) | `28a0264ae6c3` → `82472a4d7c8f` | main | 863/0/1 | 861/0/3 | [Prompt regression](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388378463): skipped; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388378519): in_progress; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388378878): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388378466): failure; [TUI (real terminal)](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388378590): success |
| [#534](https://github.com/Edo771977/Atomic-Agent/pull/534) | `bc3865c6525e` → `27d63f40d7bb` | dipende da #530 aggiornata | 790/0/1 | 788/0/3 | [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388436435): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388436549): success |
| [#532](https://github.com/Edo771977/Atomic-Agent/pull/532) | `5523d8e8ab3e` → `62a4770e3cd6` | main | 585/0/0 | 583/0/2 | [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48383341192): failure; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48383341153): success; [Prompt regression](https://github.com/Edo771977/Atomic-Agent/actions/runs/48383341356): skipped; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48383341099): in_progress |

### #530 — percorso predefinito e catalogo stabile

LSP disabilitato: nessuna composizione del filtro runtime, stessa funzione del genitore, stesso marcatore solo prompt, grammatica base byte per byte e stesso trim senza allowReadFallback aggiunto. LSP attivo: il catalogo usa il filtro originale del genitore, mantenendo identico il prefisso umano/runtime nella sessione; la restrizione LSP vive in grammatica, schema nativo e dispatch. Il genitore solo prompt mantiene il marcatore **e i suoi altri nomi nella grammatica**, con tutti i gate di ruolo/set ancora applicati. La composizione aggiuntiva aveva inizialmente ristretto un nome solo prompt: il nuovo caso rosso è corretto, non è un'aspettativa rimossa.

Il turn service riconosce le submission TUI interattive, anche revisionate/strutturate registrate runtime-origin, per l'ammissione LSP ordinaria. Origine e stato dei rifiuti approvazioni non cambiano. Worker e filtri parentali continuano a restringere. Allowlist headless: scelto il nome esatto `os.code.lsp`; `os.*` / `os.code.*` non bastano. Corrette le due frecce mojibake in `src/agent/tool-resource-class.ts`; sorgente JSDoc, settings-docs e reference ora spiegano il tool richiamabile dal modello. Quote/backtick aperti davanti a un percorso assoluto sono mascherati anche senza chiusura. Descrittore/schema del tool invariati rispetto alla prima proposta: hash LSP intenzionale invariato, suite prompt eseguita.

Prima sul vecchio head: selezione delle regressioni 131 pass/12 fail; ulteriore caso grammaticale solo prompt rosso durante la composizione → verde. Dopo, selezione finale verde nella tabella. Cinque mutazioni introdotte/uccise/ripristinate: opt-in enabled, catalogo stabile, marcatore, allowlist esatta, quote aperte. Stabilità: 20×12 casi originali = 240 pass, più 20×1 caso grammaticale aggiuntivo = 20 pass; zero fail.

La selezione completa richiesta `npx vitest run src/tools/os/fs/lsp src/prompt src/agent src/cli` (con seam runtime/settings/origini/manifest) è stata ripetuta sul commit finale: **Windows 4584/12/98**, **Linux uid1000 4614/0/80** (pass/fail/skip). Gli stessi 12 casi Windows falliscono sul main separato `6eaf6162a4a4` (151/12/4): EPERM nei symlink di profile-loader/read-coverage; quattro casi http tokens; due memory-backup (modulo ACL PowerShell e slash); due serve; skill history; skill install child. Riproduzione, senza skip:

```sh
npx vitest run src/agent-profiles/profile-loader.test.ts src/agent/progress/read-coverage.test.ts src/cli/http-command.test.ts src/cli/memory-backup.test.ts src/cli/serve-command.test.ts src/cli/skill-history-command.test.ts src/cli/skill.test.ts
```

Il primo passaggio completo Linux aveva dato 4612/1/80: caso PTY di `skill-history-command.test.ts`, status child null invece di 1 (spawn con limite 15 s). Lo stesso insieme su main passa 166/0/1; sulla stessa copia della PR il file isolato passa 10/0/0, e la selezione completa sul commit finale passa 4614/0/80. Il primo errore resta come esito instabile osservato, senza attribuzione a main. Nessuna modifica, esclusione o quarantena di questi test. La selezione mirata e i gate finali, dopo gli aggiustamenti di tipizzazione delle fixture, sono quelli verdi della tabella; debito 659 invariato.

CI #530 nuova head: Bubblewrap **arm64 rosso**, run [48388378466](https://github.com/Edo771977/Atomic-Agent/actions/runs/48388378466), job 148605031478, 105/1/6: caso xdg global exclusions di `sandbox-git-integration.test.ts`. Normal e root verdi. File/workflow non modificati qui; nessuna riproduzione nativa identica su main ottenuta, quindi non dichiarato preesistente dimostrato. Il rosso resta visibile nella tabella e nel rapporto.

### #534 — confine dei campi e inventario per chiamata

Il filtro comune riconosce quote, apici e backtick non chiusi; al confine dei 32 KiB conserva la prosa sicura e tronca/maschera la coda assoluta. Test distinti per chiusura esattamente sul taglio, import("... , backtick/apice, path Windows, UNC, file URI parziale e path che attraversa il confine, su hover e diagnostiche; negativo ordinario lungo con a/b, //, 1/2, react/jsx-runtime e https:// conservato con marcatore. Prima: 23/12 nel file delle regressioni; dopo: tutte verdi nella selezione finale. Venti ripetizioni dei 13 casi nuovi, 260 pass/zero fail.

L'inventario protetto ora salva il set degli inode **per singola dispatch**, senza ripetere readdir per ciascun candidato hard link. Ricontrolla identità/mtime/ctime delle directory dopo ogni await: una nuova alias protetta causa rifiuto. Il test conta una scansione per chiamata e invalida dopo una modifica reale in fixture. La descrizione è corretta: attesta target canonico entro readRoots e assenza dall'inventario protetto, **non** appartenenza a uno store pnpm. La nuova base #530 viene incorporata nel solo commit di correzione; nessun merge PR su GitHub.

### #532 — conservazione della versione corrente

Una coppia valida resta corrente; non viene ripristinata e quindi non viene sovrascritta durante recovery. L'update seguente la conserva normalmente in versions/: il repro v1 → v2-committed → lock legacy/tmp → v3 mantiene v2 nelle versioni. Solo manifest assente/illeggibile/invalido o lunghezza HTML incoerente consente il ripristino del record o della versione salvata più recente per sequenza. L'anteprima dice Keep current version oppure Restore version <token> because current pair is damaged. Il record owner fsynced viene preparato in cartella di staging e pubblicato insieme al lock con rename. Un create interrotto mantiene la provenienza se update/restore rifiutano; create può riprenderlo, delete ricicla la cartella con soli file propri dopo pulizia approvata. Le decisioni recovery restano umane one-shot e Deny vincolante.

Prima sul vecchio head: writer 38/5; dopo 43/0/0. Venti ripetizioni dei cinque nuovi casi, 100 pass/zero fail. Quattro mutazioni introdotte/uccise/ripristinate: rollback della coppia integra, owner non atomico, provenienza persa, anteprima inesatta. App+prompt/origini/manifest Windows 585/0/0, Linux uid1000 583/0/2 (casi Windows). lint/imports:check/typecheck:tests/docs:check verdi, nessun debito nuovo.

CI #532 nuova head: Bubblewrap **normal rosso**, run [48383341192](https://github.com/Edo771977/Atomic-Agent/actions/runs/48383341192), job 148587029549, 105/2/5. Falliscono i due casi Git metadata/global exclusions in `sandbox-git-integration.test.ts`; root e arm64 verdi. File/workflow non modificati qui. Nessuna riproduzione nativa identica su main ottenuta: questo guasto non è classificato preesistente dimostrato e non è nascosto dal verde locale. Ultimo stato complessivo nella tabella.

### Conflitti e ledger

merge-tree --write-tree eseguito prima del push con main e dipendenze; adiacenza app README con la policy renderer già unita risolta prima del commit #532. #534 incorpora la nuova #530 conservando entrambe le correzioni del testo e le guide. Tutti i commit usano noreply; nessun identificativo di modello o trailer aggiunto. Nessuna descrizione/schema di tool cambiata in questa correzione, né sidecar event/SDK mirror. Ledger aggiornato per head e unioni del proprietario, 355 identità/categorie storiche preservate. Dettagli dei casi falliti, skip, mutazioni e controlli nell'evidenza collegata.

Esecuzione effettiva: 9 dicembre 2026 (Europe/Rome). Il nome del rapporto segue la data richiesta, non dichiara esecuzioni future. Sette PR di codice aperte, nessuna unita da questa attività. B si ferma alla policy inerte; C e D sono saltate per i motivi verificati sotto. Le proposte non sono funzionalità già su main.

## F — upstream:status e censimento

Eseguito `npm run upstream:status -- --format json` prima e dopo, con fetch e riscontro GitHub di main/upstream e delle dipendenze prima delle sotto-wave. Le evidenze registrano gli SHA completi.

| Snapshot | Fork main | Upstream main | Totale | identical | presente | pulito | conflitto |
|---|---|---|---:|---:|---:|---:|---:|
| Prima | `4f2d8eab67eb` | `898d119cafc5` | 1034 | 119 | 21 | 67 | 827 |
| Dopo | `3937a3532cfa` | `898d119cafc5` | 1034 | 119 | 21 | 67 | 827 |

Upstream non è avanzato: zero nuovi commit, zero nuove classificazioni o suddivisioni da aggiungere. `pulito` indica applicabilità meccanica, non autorizzazione all'import. Il ledger mantiene le 355 identità/categorie ereditate; annota separatamente main, proposte e residui delle otto voci. #524 e #529, inizialmente aperte, sono state unite dal proprietario durante l'attività: i loro branch non sono stati modificati.

## PR e CI GitHub

Snapshot CI: **2026-12-09 17:00:02 UTC**. Stati riferiti alla head indicata, non a una precedente esecuzione verde. Prompt regression `skipped` è una decisione del workflow, non una prova eseguita.

| PR | Livello | Base/dipendenza | Head | Righe +/- | Workflow osservati |
|---|---|---|---|---:|---|
| [#530](https://github.com/Edo771977/Atomic-Agent/pull/530) | [sicurezza] | main | `28a0264ae6c3` | 348 | [Prompt regression](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350062409): skipped; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350062514): in_progress; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350062962): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350062659): success; [TUI (real terminal)](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350062718): success |
| [#531](https://github.com/Edo771977/Atomic-Agent/pull/531) | [sicurezza] | main | `d16c6dd06f4f` | 79 | [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48339422531): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48339422508): success; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48339422553): success |
| [#532](https://github.com/Edo771977/Atomic-Agent/pull/532) | [sicurezza] | main | `5523d8e8ab3e` | 196 | [Prompt regression](https://github.com/Edo771977/Atomic-Agent/actions/runs/48348198575): skipped; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48348198482): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48348198510): success; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48348199075): in_progress |
| [#533](https://github.com/Edo771977/Atomic-Agent/pull/533) | [normale] | main | `2c5a7e5a4e62` | 30 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48342794365): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48342794268): success; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48342794267): success |
| [#534](https://github.com/Edo771977/Atomic-Agent/pull/534) | [normale] | dipende da #530 | `bc3865c6525e` | 168 | [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350759937): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350759863): success |
| [#535](https://github.com/Edo771977/Atomic-Agent/pull/535) | [sicurezza] | main | `f0f802a90bdb` | 14 | [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48345478906): success; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48345478961): success; [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48345479070): success |
| [#536](https://github.com/Edo771977/Atomic-Agent/pull/536) | [normale] | main | `47dce3229dd1` | 193 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48348767718): in_progress; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/48348767697): success; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48348767852): success |

Ordine di unione proposto: #530 prima di #534; #531, #532, #533, #535 e #536 sono indipendenti tra loro, tutte con base main. Rapporto/ledger per ultimi. Non è stato eseguito alcun merge remoto. Per #534 `test.yml` non parte perché la base è una PR: le aree toccate sono state eseguite manualmente anche su Linux uid 1000, senza root.

La prima CI di #530 ha scoperto sei gruppi di integrazione mancanti (grammatica, categoria/solo-step, due inventari espliciti del corpus, matrice worker e gate TUI). Riprodotti e corretti, senza disattivare test. #532 ha avuto due fallimenti Bubblewrap root sulla head precedente; la nuova head è verde in quel workflow.

La prima esecuzione della head corrente di #534 ha **Bubblewrap root rosso**: timeout 15000 ms nel caso Git/Fusion con metadata late/nested/separate, e `global-fixture.log` visibile contro l'attesa nel caso global exclusions, in `src/sandbox/sandbox-git-integration.test.ts`. Run [48350759863](https://github.com/Edo771977/Atomic-Agent/actions/runs/48350759863), job 148470327755: 104 passati, 2 falliti, 6 saltati; normal e arm64 verdi. Un'unica riesecuzione diagnostica è **passata (attempt 2)** sulla medesima head, senza modifiche di codice/test; storico rosso conservato come instabilità osservata. File e workflow non modificati. Nessuna riproduzione identica su main è stata ottenuta: non viene classificato come guasto preesistente dimostrato. Riproduzione nativa: job Bubblewrap root dello stesso workflow, con le sue fixture temporanee e `ATOMIC_AGENT_REQUIRE_BWRAP=1 ATOMIC_AGENT_SANDBOX_ALLOW_ROOT=1`, file `src/sandbox/sandbox-git-integration.test.ts`. Il container locale non attesta Bubblewrap nativo; i risultati unitari non sostituiscono il gate CI.

## A — #1905 sw4 e seguito LSP

#530 importa un solo tema upstream #1905 con commit `import:`; #511 e #512 erano già unite. Registra `os.code.lsp` solo con `tools.lsp.enabled`: schema chiuso, descrizione stabile, grammatica e gate runtime/TUI coerenti. Worker Fusion esclusi; origini runtime e allowlist headless restrittiva non ricevono il tool senza concessione. Sempre solo-step, anche con livello 5 e grant trust-config. Il lifecycle sw1 richiede una nuova decisione esplicita sul server e conserva egress, consenso e ricontrolli; nessun launcher implicito o percorso legacy diagnostico.

Definition/hover senza capability restituiscono null chiaro. Annullamento durante richiesta e avvio tardivo chiude il transport. L'output usa esclusivamente `lsp-safe-text.ts`; nessun secondo filtro di percorsi. Test: `lsp-tool`, `lsp-isolated-transport`, `lsp-process-lifecycle`, `agent-loop-tool-filter`, worker policy, catalogo/grammatica/TUI e dispatcher esistente. Approvazione smart low + Deny: nessuno spawn, una sola decisione umana negata.

Hash deliberato `src/prompt/lsp-prefix-parity.test.ts`: `9708297cdbb84aa33fe80c4b2dd98f7ac037a50c53f14c0c82da414607a5ee4b` (vedere il valore completo nel file); è cambiato il catalogo stabile con descrittore/schema/forma compatta. Shell parity storica invariata. `npx vitest run src/prompt` eseguito su ogni PR e sulla composizione. Nessun sidecar event cambiato, quindi nessun mirror SDK da sincronizzare.

#534 dipende da #530. Tronca con marcatore le righe oltre 4 KiB e i campi oltre 32 KiB, conservando il mascheramento dei percorsi e l'analisi dei segreti sull'intero valore. I budget di scansione restano finiti; a budget esaurito si tronca prima del candidato, senza mostrare percorsi non controllati. Hard link ammessi solo entro radici canoniche consentite e dopo confronto inode con inventario protetto, traversal per chiamata limitato/no symlink: nessun indice persistente. Test pnpm reale Windows 11.25.0, pacchetto inerte locale offline, script disabilitati, `package-import-method=hardlink`: nlink=2, dispatch accettato. Linux usa fixture hard link deterministiche, non dichiara un'installazione pnpm reale.

## B — #2047 sw4, solo contratto/policy inerte

Prima del codice letto il renderer upstream su `feat/ato-2459-my-apps-desktop` a `31a24acf44161e525964d829b3344c1eff044649`, `desktop/main/my-apps-ipc.ts` e `my-apps-store.ts`. Electron non è dipendenza di questo fork: applicata l'uscita inerte autorizzata, non installato un browser.

Modello di isolamento della proposta #531 (anche nella descrizione PR):

1. HTML/JS non fidati, destinati a contesto Electron sandboxed separato; nessun contesto viene avviato qui.
2. Node e preload disabilitati, contextIsolation/sandbox attivi; nessuna API file system o state dir.
3. Origine `atomic-app://<id>/` e partition effimera per app, senza credenziali dell'agente.
4. Rete `none`, separata dalle policy egress dell'agente; nessuna concessione implicita per host locali o privati.
5. CSP senza eval, oggetti o form; top navigation ammessa solo all'URL iniziale esatto, nessun popup.
6. Navigazioni `file:`, `javascript:`, `data:` e altre destinazioni non iniziali rifiutate dalla policy.
7. Runtime bridge spento; validatore inerte closed-schema per `ready`, limite 4096 byte, nessun canale installato.
8. `available:false`, motivo `electron-renderer-not-installed`; nessuna esposizione in catalogo o UI.

Test di policy puri coprono proprietà di isolamento, schema e messaggi sovradimensionati. **Non eseguiti** rendering DOM e attacchi reali fetch/require/process/top.location/file://: richiedono il renderer assente. Rimangono obbligatori per completare sw4; sw5 catalogo/UI resta rinviata. La policy da sola non viene presentata come prova di isolamento eseguibile.

## C — screen backend reale: saltato

Linux locale non ha DISPLAY, bus utente DBus né strumenti AT-SPI: nessun desktop accessibile da provare. Verificata anche UIAutomationClient su Windows con una sola finestra WinForms propria, invisibile/offscreen, testo ordinario e password inerti. Due figli risultano `ControlType.Pane`, `IsPassword=false`, e il nome accessibile include il sentinella password. Questo probe non attesta l'omissione dei campi sensibili: nessun backend importato. Nessuna enumerazione di finestre personali, screenshot o memoria durevole. Restano sw2 per tutte le piattaforme e sw4 replay; i contratti e lo store canonico già su main rimangono inerti.

## D — #1867: non avviabile nel perimetro

Letti PR upstream #1867 e commit `3f903e95` e confrontato il censimento. La correzione elimina un reset dei consensi del turno in `subagent.run`, consumer escluso e assente nel fork. Il reset del runtime alla frontiera del turno (`runtime/bootstrap.ts`) è l'unico rilevante trovato; nessun secondo consumer `enterTurn`/`commandsRefusedInTurn` da correggere. Non introdotto codice per ricreare una dipendenza esclusa. Vincoli canonici, niente grant dopo contenuti esterni e Deny/patch #526 conservati e verificati nelle suite approvazioni.

## E — seguiti delle review

- **E1 / #532 [sicurezza]:** recupero conservativo del writer app alla prima operazione host abilitata dopo riavvio, non scansione della state dir personale all'avvio. Owner record fsynced, PID sicuramente morto solo su ESRCH; proprietario vivo o stato ignoto mantiene il lock. Lock legacy vuoto/artefatti propri richiedono decisione umana una tantum trust-config, spiegando di verificare che altri writer non siano attivi. Ripristina la coppia precedente dopo rename parziale, tocca solo nomi propri entro apps/, rifiuta symlink e ricontrolla pin dopo gli await. Versioni ordinate con sequenza salvata; mtime escluso, legacy sotto quelle sequenziate. Categoria app dedicata valutata: mantenuto funnel app.* esistente, non coperto dai grant fs; recovery più restrittiva in trust_config. Matrice corrente testata. Sette nuovi casi comprendono normale recupero/update/delete, live/unknown, symlink, versioni e Deny con smart reviewer low.
- **E2 / #533 [normale]:** dimensione misurata sul JSON canonico codificato, prima di consenso/scrittura; surrogati spaiati non aggirano il limite. UTF-8/JSON corrotti producono `Scenario store is corrupt.`, non SyntaxError grezzo. Archivio precedente preservato.
- **E3 / #534 [normale]:** troncamento LSP e hard link pnpm descritti in A. Test negativi ordinari conservano `a/b`, `//`, `1/2`, `react/jsx-runtime`, URL `https://`.
- **E4 / #535 [sicurezza]:** rilevamento segreti condiviso sull'intero valore screen prima del troncamento; token verosimile omesso anche se campo non marcato sensibile. Fixture inerti vendor key/bearer/API_KEY; testo ordinario lungo rimane visibile e troncato. Nessun backend o consumer nuovo.
- **E5 / #536 [normale]:** #524 verificata unita prima di procedere. ps/lsof/ps passa a spawn asincrono, timeout 5 s per comando, cap combinato 16 MiB, errori/nonzero/segnali/race mantengono il fail-safe; kill del solo child census, niente kill dopo settle. Scheduler gestisce Promise rejected; produzione invariata limitata a Darwin. Venti ripetizioni complete helper/census/scavenger su Linux uid 1000: 720 pass, zero fail, 20 skip solo caso Windows. macOS nativo non eseguito.

## Verifiche e limiti

Test prima del codice: #530/#531 ed E5 falliscono sulla base per moduli assenti (una suite rossa ciascuna); E1 4 rossi, E2 2, E3 3, E4 3 nelle nuove aspettative, prima delle implementazioni. I casi non selezionati nei loop sono distinti dai test saltati delle selezioni complete; nessun test disattivato, saltato aggiuntivamente o messo in quarantena.

Risultati delle selezioni per area, più prompt/origini runtime/manifest Windows (pass/fail/skip):

| PR | Windows reale | Linux uid 1000 |
|---|---:|---:|
| #530 | 1318/0/64 | 1316/0/66 |
| #531 | 482/0/0 | 482/0/0 |
| #532 | 1039/0/1 | 1035/0/5 |
| #533 | 496/0/0 | 495/0/1 |
| #534 | 1321/0/64 | 1319/0/66 |
| #535 | 580/0/0 | 580/0/0 |
| #536 | 513/0/3 | 513/0/3 |

Composizione locale delle sette head (solo commit Git temporaneo, nessun merge GitHub), tree `0d82a7d83cb5059558f625f916fd9491ea1ba18f`: **Windows 2075/0/68; Linux uid 1000 2068/0/75**. Non è l'intera suite del repository. I 63 confronti di costo W10.2 non sono attivati in queste selezioni locali; gli altri skip dipendono da piattaforma o isolamento nativo richiesto. Elenco nominativo completo nell'evidence JSON; CI esegue le proprie selezioni dedicate e resta autoritativa per il gate nativo.

Su tutte le PR e sulla composizione: lint, imports:check, typecheck:tests e docs:check verdi; debito typecheck 659 invariato, nessuna nuova allowance. Gate Windows include realmente sottocartelle/spazi, junction/symlink consentiti, forma 8.3 e drive non C tramite subst nei dispatcher LSP, app reader/writer e scavenger; nessun fallback che trasforma il caso in skip. Windows non attesta Linux/macOS nativi.

PR documentale: test censimento/upstream status, prompt, origini e manifest Windows, 478/0/0 su Windows e Linux uid 1000. Il primo tentativo Linux sul codice main invariato ha dato 477/1/0: Git 2.39.5 non supporta `merge-tree --merge-base`; riproduzione `PATH=/usr/bin:/usr/local/bin node node_modules/vitest/vitest.mjs run scripts/upstream-import-status.test.ts`. Risolto solo nell'ambiente compilando Git ufficiale 2.47.3 in `/opt/night11-git`, senza modifica o skip del test e senza dipendenze del progetto; sorgente/hash nelle evidenze. Tutti e quattro i controlli documentali poi verdi.

Stabilità: 20 iterazioni per i nuovi casi con filesystem/processi/tempi (selezioni e risultati esatti nell'evidence). #530 ulteriori 20 del caso Deny. #532 140/0 nuovi casi, #533 40/0, #534 60/0, helper #536 160/0; Linux E5 720/0 già indicati. Gli altri casi pure-data non richiedono processi o filesystem. Mutazioni mirate introdotte/uccise/ripristinate: #530 5/5, #531 3/3, #532 4/4, #535 1/1; **13/13**, nessun mutante sopravvissuto. Non è un punteggio Stryker sull'intero repository.

Prima delle PR: merge-tree --write-tree pulito con main e proposte pertinenti. Verifica finale: 28 coppie tra main e sette head, più sette unioni sequenziali locali, **35/35 senza conflitti**. Ogni PR di codice sotto 1200 righe, commit noreply, nessun identificativo di modello o Co-Authored-By. UTF-8 verificato; correzioni di encoding ripassate nei test prima del push. Nessuna modifica project-path-rules/preferiti cloud #437.

## Stato delle voci e prossime sotto-wave

| Voce | Già su main | Proposte della notte | Rimasto/prossimo |
|---|---|---|---|
| #2001 | sw1–sw4 completa | regressione allowlist in #530 | nessun import residuo |
| #1756 | sw1–sw3 completa | nessun nuovo consumer | #1867 non applicabile al perimetro corrente |
| #1827 | sw1–sw4 e #524 | #536 async census | verifica macOS nativa; MCP escluso |
| #1905 | sw1–sw3 | #530 sw4; #534 seguito | review sw4/seguito; verificare stabilità Bubblewrap root |
| #2047 | sw1–sw3 inerti | #531 policy sw4 inerte; #532 recovery | sw4 eseguibile/prove DOM prima di sw5 catalogo/UI |
| #1680 + #1691 | sw1 e sw3 store canonico | #533 encoding; #535 segreti snapshot | sw2 tutte le piattaforme, poi sw4 replay rinviata |
| #1867 | nessun import | saltata motivatamente | solo rivalutazione se cambia il perimetro, senza riaprire subagent.run |

Esclusioni #475 e ulteriori esclusioni del mandato conservate integralmente. Consenso persona congelato, tutti i nove consumer indicati spenti; broker non costruito; #1855 rinviata. Nessun avvio server privo di consenso, renderer visibile, replay o screenshot durevole introdotto.

[Ledger aggiornato](upstream-import-2026-12-15-ledger.json) · [Evidenze, skip nominativi, mutazioni, loop e SHA CI](upstream-import-2026-12-15-evidence.json).
