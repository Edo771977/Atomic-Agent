# Import upstream — notte 10

Status: current
Owner: docs/reviews/

## Terza correzione notte 10 — 9 dicembre 2026

Questo aggiornamento prevale sullo snapshot originale sotto per teste, dipendenze, test e CI. [Evidenza della terza correzione](upstream-import-2026-12-14-third-correction.json). Main remoto `500d436375` incorporato nel solo rapporto tramite merge; nessuna PR nuova o unita da questa attività. Un solo nuovo commit per PR funzionale, sulle basi attese e senza ripetere il digest già corretto. #521 e gli altri branch restano intatti.

### #526 — decisione umana dopo un target rifiutato

Head `b372cb9271`, base `165a3162cb`. Digest semantico invariato. Il medesimo piano rimane negato senza prompt; una proposta realmente diversa che usa l’esenzione patch sul target rifiutato richiede una decisione **umana esplicita one-shot**, anche con smart approval spenta. Reviewer low, livello, grant di sessione/turno e regole allow sono esclusi; il consenso alla correzione non salva un grant. Docblock targetPaths aggiornato.

Solo prove difensive: letture virtuali, reviewer finto e sink write/unlink/mkdir inerti. Spazio finale, tab finale, riga vuota e assenza di newline hanno casi indipendenti con smart approval acceso/spento; il multi-file diviso nei singoli target resta in attesa della persona. Ogni caso controlla decisione pending/oneShot, nessuna review e zero scritture prima del consenso. Il caso positivo applica al solo sink inerte i byte della correzione consapevolmente approvata. Nessuna dimostrazione di aggiramento su filesystem reale.

Prima **9 pass/14 fail**, dopo **23/23** sullo stesso file. Suite richiesta completa src/approval + src/tools/os/fs, più prompt/origini/manifest: **Windows 1685/0/9; Linux uid1000 1689/0/5**. **2/2 mutazioni nuove** rilevate e ripristinate (requisito esplicito, one-shot).

### #524 — census conservativo e prova nativa stabile

Head `c13f85a426`, base `daadf60caf`; **dipende da #519**, già unita dal proprietario. ENOENT/ESRCH tra lista e lettura delle voci /proc indicano churn: confronto PID/start prima/dopo, scarto di tutti i riferimenti instabili e massimo **tre tentativi, solo per churn**. EACCES su processo vivo stesso UID o incertezza finale conservano la lease. I test deterministici coprono anche scomparsa tra lista e stat, riuso PID e uso normale stabile.

Prima sul census **7 pass/4 fail**, dopo **11/11**; il gate include due test di conservazione della lease su errore finale. Vecchia CI realmente rossa su `daadf60caf`: [default-install](https://github.com/Edo771977/Atomic-Agent/actions/runs/48303085492/job/148300271339), unico fallimento nel test nativo indicato. Un singolo controllo locale della base era **14/0/1**, quindi non viene dichiarata una riproduzione locale deterministica del churn dell’host.

Il test nativo legge davvero /proc, circoscritto al proprio processo e al creatore terminato tramite seam solo host; produzione continua a enumerare tutto /proc. **20/20 invocazioni consecutive su Linux uid1000**, stop al primo errore implementato, ciascuna **16/0/1**: totale **320 pass/0 fail/20 skip**. Unico skip per invocazione: caso Windows 8.3/non-C; il caso nativo non-root è eseguito tutte e venti le volte. Skip root richiesto preservato. Suite richiesta sandbox-cache*.test.ts + bootstrap*.test.ts, con prompt/origini/manifest: **Windows 605/0/5; Linux uid1000 604/0/6**. **3/3 mutazioni nuove** rilevate e ripristinate (retry churn, EACCES, identità snapshot).

Spawn macOS async **rinviato**, documentato nel README: i probe sincroni bounded nel job differito possono ancora occupare successivamente l’event loop. Costruzione runtime resta fuori da quel census. macOS nativo/Seatbelt: **non eseguita**, nessun host disponibile.

### Teste pubblicate e CI GitHub

| PR | Head | Test prima → dopo (pass/fail/skip) | Mutazioni nuove | CI osservata dopo il push |
|---|---|---|---|---|
| [#526](https://github.com/Edo771977/Atomic-Agent/pull/526) | `b372cb9271` | 9/14 → 23/0; W 1685/0/9, L 1689/0/5 | 2/2 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48322783407) in_progress |
| [#524](https://github.com/Edo771977/Atomic-Agent/pull/524) | `c13f85a426` | 7/4 → 11/0; 20/20 native, 320/0/20 | 3/3 | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48322707973) in_progress |
| [#529](https://github.com/Edo771977/Atomic-Agent/pull/529) | head finale nella PR dopo il push | rapporto W 477/0/0 | documentazione | vecchia head 0373bbd718 rossa; nuova CI controllata dopo il push nella descrizione PR |

Snapshot con timestamp e tutti i workflow nell’evidenza. Una CI queued/in_progress non è un pass. La vecchia #529 falliva il job costo skipped, caso “64 KiB skipped: data arrays” (91 pass/1 fail), distinto dal census; risultato storico preservato. La head propria del rapporto e la sua nuova CI sono nella descrizione PR per evitare un riferimento circolare nel commit.

| PR già verificate | Head remota | Stato | CI |
|---|---|---|---|
| [#511](https://github.com/Edo771977/Atomic-Agent/pull/511) | `f5bbd26bd2` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48286818465) verde |
| [#512](https://github.com/Edo771977/Atomic-Agent/pull/512) | `eec997586c` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48297453943) verde |
| [#519](https://github.com/Edo771977/Atomic-Agent/pull/519) | `e16105d86d` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48287998085) verde |
| [#520](https://github.com/Edo771977/Atomic-Agent/pull/520) | `aeaaec4b6f` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48303963064) verde |
| [#522](https://github.com/Edo771977/Atomic-Agent/pull/522) | `6798594c4f` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48256834351) verde |
| [#523](https://github.com/Edo771977/Atomic-Agent/pull/523) | `112dc34ba5` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48252198398) verde |
| [#525](https://github.com/Edo771977/Atomic-Agent/pull/525) | `e9af94b6f3` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48254529578) verde |
| [#527](https://github.com/Edo771977/Atomic-Agent/pull/527) | `e7c2a2fa10` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48254958150) verde |
| [#528](https://github.com/Edo771977/Atomic-Agent/pull/528) | `5e7ec0caf0` | unita dal proprietario | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48255172386) verde |

Le unioni sopra sono del proprietario. Le correzioni LSP/cleanup pregresse sono conservate. #511/#512/#519 ora sono su main: D resta storicamente saltata al checkpoint della notte originale; nessuna sw4 nuova è stata importata in questa correzione. Ordine: #519 soddisfatta → #524; #526 indipendente; #529 segue gli esiti pubblicati.

### Verifiche e limiti

Lint, imports:check, typecheck:tests e docs:check verdi sulle due head; **659 debiti espliciti invariati**, nessun errore nuovo. Prompt, origini e manifest eseguiti. Nessuno schema/descrizione di tool modificato, hash parity conservati di proposito, nessun mirror SDK toccato. **5/5 mutazioni nuove** rilevate e ripristinate; le mutazioni pregresse restano nel loro snapshot. Nuove regressioni negli stessi file whole-file critical del manifest. Skip esatti per file/test nell’evidenza, nessun test disattivato o quarantena; i venti processi Vitest consecutivi sono la prova di stabilità richiesta, non sostituiscono un risultato rosso.

**18/18 merge-tree** puliti su main, dipendenze e coppie; confronto ripetuto sulla head finale del rapporto. Commit nuovi noreply, nessun trailer di modello, rebase/amend/force push o merge delle PR. Ledger: 355 voci e categorie preservate; sole annotazioni nuove #1756/#1827 e metadati dello snapshot, nessuna nuova classificazione/import upstream. Esclusioni e consumer congelati restano tali. Diff complessivi: #526 **243 righe**, #524 **395 righe**, sotto 1200.

## Snapshot originale della notte 10

Nome richiesto: **14 dicembre 2026**; esecuzione effettiva: **9 dicembre 2026**, Europe/Rome. Sette PR di codice pubblicate, nessuna PR unita da questa attività. Le proposte restano da revisionare. Main iniziale `db8b75dd3a`, finale `6ec2e0ecec`: il proprietario ha unito #521 durante il lavoro. Il clone atomic-nightly con modifiche locali è stato preservato; lavoro in checkout isolati.

Fonti: [scope del fork](../user/fork-scope.md), [censimento](upstream-import-2026-12-10-census.md), [notte 9 e correzioni, #520](https://github.com/Edo771977/Atomic-Agent/pull/520), [ledger completo](upstream-import-2026-12-14-ledger.json), [evidenza verificabile](upstream-import-2026-12-14-evidence.json).

## PR, dipendenze e CI GitHub

Snapshot CI: **2026-12-09 08:01:51 UTC**. I gate locali non sono la CI GitHub. test.yml gira solo con base main; #524 ha prove Linux non root manuali e non è dichiarata verde per una suite PR assente.

| PR | Livello / sotto-wave | Base e dipendenze | CI reale osservata |
|---|---|---|---|
| [#522](https://github.com/Edo771977/Atomic-Agent/pull/522) | sicurezza · A: #2047 sw3 | main | [Test in corso](https://github.com/Edo771977/Atomic-Agent/actions/runs/48256834351); altri workflow ancora in corso |
| [#523](https://github.com/Edo771977/Atomic-Agent/pull/523) | sicurezza · B: #1680/#1691 sw3 | main | [Test in corso](https://github.com/Edo771977/Atomic-Agent/actions/runs/48252198398); altri workflow disponibili verdi |
| [#524](https://github.com/Edo771977/Atomic-Agent/pull/524) | sicurezza · C: #1827 recupero lease | dipende da #519 | test.yml non attivo sulla base; workflow disponibili verdi |
| [#525](https://github.com/Edo771977/Atomic-Agent/pull/525) | sicurezza · E1: grant e contenuti esterni | main | [Test in corso](https://github.com/Edo771977/Atomic-Agent/actions/runs/48254529578); altri workflow disponibili verdi |
| [#526](https://github.com/Edo771977/Atomic-Agent/pull/526) | sicurezza · E2: chiave hunk patch | main | [Test in corso](https://github.com/Edo771977/Atomic-Agent/actions/runs/48254543531); altri workflow disponibili verdi |
| [#528](https://github.com/Edo771977/Atomic-Agent/pull/528) | sicurezza · E3: reader app | main con #521 | [Test in corso](https://github.com/Edo771977/Atomic-Agent/actions/runs/48255172386); altri workflow disponibili verdi |
| [#527](https://github.com/Edo771977/Atomic-Agent/pull/527) | sicurezza · E4: valori screen lunghi | main | [Test in corso](https://github.com/Edo771977/Atomic-Agent/actions/runs/48254958150); altri workflow disponibili verdi |

Ordine: #519 → #524; #511 → #512 prima di qualsiasi futura sw4 LSP. Le altre proposte sono indipendenti e compatibili fra loro. #528 include il nuovo main con #521 e può precedere o seguire #522. Il rapporto è indipendente dai branch di codice.

Notte 9 ricontrollata sulle teste remote: #511 `f3eca19ec3` e #519 `373f22e244` hanno Test verde; #512 `c8a83688c2` ha self-host e Bubblewrap verdi, senza Test sulla base concatenata. #521 `7a3ddbfde9` ha Test verde ed è stata unita dal proprietario. #520 `0a40aa0034` ha Test verde, è ancora aperta e non è stata modificata. Le correzioni richieste di N9 erano già pubblicate: nessuna duplicazione dei loro branch.

## Stato delle voci

| Voce | Fatto / proposto | Rimasto e prossimo |
|---|---|---|
| #2047 | sw1–2 su main; sw3 proposta #522: consenso, file fsynced/rename, tre versioni e restore, recycler | sw4 renderer isolato e sw5 catalogo/UI future; HTML/JS non eseguiti |
| #1680/#1691 | sw1 su main; sw3 store canonico e trust per contenuto proposta #523 | sw2 screen reale e sw4 replay escluse da questa notte; file://localhost da ricontrollare al replay |
| #1827 | sw1–3 su main; sw4 #519; recupero prudente #524 dipende da #519 | Seatbelt macOS nativo **non eseguita**; lease senza metadati/prova sufficiente conservate |
| #1905 | sw1–2 inerti su main; #511 prerequisiti e #512 sw3 aperte | **D saltata**: entrambe fuori da main al checkpoint, exit ancestor 1/1; nessun branch sostitutivo |
| #1756 | voce completa su main; seguiti #525/#526 proposti | #1867 valutata separatamente sotto |
| #2001 | sw1–4 complete su main | nessun nuovo port |
| Seguiti reader/screen | #528: un checkRead per candidato, casing, UNC dopo native; #527: valore lungo troncato con marcatore | nessun backend o consumer nuovo |

## Test, mutazioni e limiti

Contatori pass/fail/skip. Ogni PR ha lint, imports:check, typecheck:tests e docs:check verdi; **659 diagnostiche di debito esplicite, nessun errore nuovo**. Prompt e inventario delle origini eseguiti. Nessuno schema o descrizione cambia: hash parity intenzionalmente invariati. Nessun file sidecar-events toccato, quindi nessun mirror SDK da cambiare. Tutti i nuovi commit usano noreply. Ogni PR è sotto 1200 righe; A/B/C hanno un commit import per ciascuna PR upstream contenuta.

| PR | Windows reale | Linux uid1000 | Mutazioni uccise/introdotte |
|---|---|---|---:|
| #522 | 542/0/0 | 540/0/2 | 10/11 |
| #523 | 539/0/0 | 538/0/1 | 6/6 |
| #524 | 484/0/4 | 485/0/3 | 4/5 |
| #525 | 916/0/1 | 914/0/3 | 1/1 |
| #526 | 932/0/1 | 930/0/3 | 1/1 |
| #528 | 528/0/0 | 527/0/1 | 3/3 |
| #527 | 561/0/0 | 561/0/0 | 1/1 |

Test prima del codice: A/B/C falliscono perché le nuove API non esistono sulle basi; il manifest A produce 8 pass/1 fail. E1 31 pass/1 fail, E2 16/1, E3 25/2, E4 22/1, poi verdi. I test associano ogni guardia a controlli normali accettati. Nuove fixture Windows verificano spazi/Unicode, sottocartelle, junction/symlink, 8.3 e unità non C. E3 ha ripetuto i gate dopo il merge del nuovo main, preservando hard link e nomi bidi di #521.

Sopravvivono due mutazioni ridondanti: A rimuove il ricontrollo alias subito dopo il consenso, ma quello prima della pubblicazione resta efficace; C rimuove il confronto inode dei metadati, ma la pulizia normale lo ripete. Nessuna mutazione rimane nel sorgente. Nessun test disattivato, retry o quarantena.

Correzioni delle prove: il primo Linux A usava rmdir sui symlink POSIX (tre errori di fixture), corretto con unlink e rieseguito; il primo Linux C mancava di /usr/bin/python3, installato nel solo container prima di ripetere anche il test nativo dei discendenti. Nessun fallimento residuo dei gate mirati è attribuito a main. Non è stata eseguita né dichiarata verde una suite integrale non richiesta.

Composizione finale `79731991cd`, tree `0b3cbf3fecd3b226572eb236e351d7b6d311ca5c`: Windows **1280/0/5**, Linux non root **1273/0/12**. Include dipendenze N9, approvazioni, app, store scenario, screen, patch, read LSP/testo/diagnostica, cache, bootstrap, prompt, origini e manifest. **77/77 merge-tree** puliti fra main, PR N9, tutte le proposte e composizione; ulteriori **12/12** controlli del rapporto su main, dipendenze e proposte, riconfermati sulla head finale. Quattro statici della composizione verdi. Il seguito finale di A aggiunge soltanto l’assert di cancel dopo fsync e prima del rename; tipi e gate Windows/Linux riconfermati, codice produttivo invariato.

Il rapporto passa **473/0/0** su Windows: prompt, censimento, upstream status, manifest e inventario origini; quattro statici verdi. Nessun errore nuovo di tipo.

Skip esatti per test nell’evidenza: casi nativi Windows su Linux e POSIX/Linux su Windows; Bubblewrap richiede l’opt-in di isolamento non attivato in questo container. La prova Linux di creatore terminato e quella dei discendenti sono invece eseguite come uid1000. **Seatbelt nativo macOS: non eseguita**, nessun host disponibile; simulare Darwin non lo attesta.

Limiti da revisionare: A pubblica atomicamente ogni file, ma un crash fra rename pagina/manifest può richiedere recupero dalla versione conservata; un lock stale blocca altre scritture. B conserva il trust soltanto in memoria per contenuto/store/sessione/istanza e richiede nuova approvazione dopo riavvio. C conserva lease senza metadati o con census incerto; non certifica l’assenza di riferimenti futuri nascosti nella memoria di codice arbitrario dello stesso account e non risolve il limite macOS double-fork/setsid. Nessuna nuova garanzia d’isolamento OS viene dedotta dai test.

## Upstream prima e dopo (F)

| Snapshot | Fork | Upstream | Totale | identical/presente/pulito/conflitto |
|---|---|---|---:|---|
| Prima | `db8b75dd3a` | `898d119caf` | 1034 | 119/21/67/827 |
| Dopo | `6ec2e0ecec` | `898d119caf` | 1034 | 119/21/67/827 |

upstream:status è stato realmente eseguito due volte con fetch del solo upstream/main. **Upstream non è avanzato rispetto a N9 o durante N10: zero nuovi commit da classificare e nessuna nuova sotto-wave da proporre.** Le 29 classificazioni sorgente storiche restano nel ledger. Questi contatori misurano equivalenza meccanica di commit interi, non il completamento delle slice adattate. Nessun nuovo sorgente importato senza voce nel ledger.

## #1867 dopo #1756

Il prerequisito #1756 è ora soddisfatto, ma **l’import integrale non è avviabile**: il sorgente `3f903e95b6` coordina Fusion con subagent.run, escluso da #475. Nel fork clearTurnGrant è chiamato dal runtime all’inizio del turno; non esiste il secondo consumer che nello stesso turno cancella la decisione. Mancano anche le note commandsRefusedInTurn/enterTurn del sorgente. Non si introduce subagent.run per creare il bug da correggere.

Una futura slice Fusion-only può essere iscritta nel ledger se una regressione reale riproduce un reset nel fork senza quel consumer. Deve preservare Deny e origini runtime, limiti di turno, scope canonico, worker policy e budget; nessun grant persistente, contabilità child o consumer escluso aggiunto. Questa notte è sola rivalutazione, non un import.

## Ledger ed esclusioni

Ledger completo: **355 voci conservate, otto rivalutate, 347 invariate**; nessuna esclusione eliminata. #1756 e #2001 risultano ora complete su main. Le proposte restano distinte dal codice unito. #1867 perde il vecchio blocco #1756 e mantiene il preciso blocco di applicabilità descritto sopra.

Preservate tutte le esclusioni #475: IMAP, telephony, guest, subagent.run, server llama esterni, sandbox MCP, indice file, browser take-over, #2259, #1600/#1672/#1926 e #2302/#2304/#2305/#2306. Consenso persona congelato: #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072 spenti; broker non costruito; #1855 rinviata. Nessun intervento su project-path-rules o preferiti cloud #437. Nessuna PR unita.
