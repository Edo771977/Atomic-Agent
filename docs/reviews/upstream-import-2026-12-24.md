# Import upstream — notte 20

Status: current
Owner: docs/reviews/

**Percorso 1**, perché A1 della notte 19 è **praticabile**. A2, però, non è
stabile e non ha prodotto un backend di produzione. **1A si ferma sul prerequisito;
1B non parte perché B non ha un rendering positivo.** Non si passa al Percorso 2
per il solo fallimento di A2: la scelta richiesta dipende da A1.

Attività reale **12 dicembre 2026**, Europe/Rome. `2026-12-24` nel nome richiesto
identifica la consegna nella sequenza, non la data delle prove; ledger, censimento
ed evidenze nuovi usano la data reale. `wait_threads` ha restituito
`turnCompleted` per la notte 19 alle **15:59:54 UTC**, prima di iniziare.
Partenza dopo fetch reale da main **7707e7b6d2**. Nessuna PR unita da questa chat.

Letti AGENTS root, istruzioni/README tools e scripts, README LSP, fork-scope,
fattibilità Windows con notte 18, rapporto notte 18 e
[rapporto notte 19 dal commit di #584](https://github.com/Edo771977/Atomic-Agent/blob/59026b9d977710058bc9c9b02a72db5c02fac9b7/docs/reviews/upstream-import-2026-12-23.md),
imported-without-consumers e censimento. Non esiste AGENTS locale LSP su main:
valgono root e tools. Worktree nuovo dedicato; branch #437/#582/#583/#584 intatti.

## 1A — dipendenza non soddisfatta

Ispezione statica **eseguita** su main: `startIsolatedLspProcess` in
`src/tools/os/fs/lsp/lsp-process-lifecycle.ts` rifiuta ancora le piattaforme non
Linux prima del consenso. Non esiste `windowsIsolation`, journal delle ACE,
recovery di startup o trasporto Windows di produzione da riusare. #583 è
**[doc/test]**, non la PR A2 [sicurezza]. Unire #583 non realizza A2.

**Dipende dagli esiti di #583 e da una futura A2 di produzione stabile**, non
dalla modifica del suo branch. La regola «se è su main, completa» non è soddisfatta.
Non ci sono parti di 1A implementabili indipendentemente dal trasporto e dal
ripristino che deve riusare; si applica quindi la possibilità esplicita di
fermarsi e documentare. Non si introduce un secondo launcher parallelo.

Prove notte 19 **eseguite su Windows reale**, ereditate, non ripetute qui:
Node installato e letture ordinary/server/TypeScript 20/20; sentinel fratello/home
illeggibili 20/20 nel probe A1; ACL utente e di sistema invariate nel relativo
perimetro. Il protocollo A2 non certifica un ciclo completo: prima serie
diagnostica 0/20; seconda diagnostica 0/20 e hover/shutdown 19/20 nei controlli,
mentre le sessioni confinate non completano la prova. Non si chiamano «sentinel
assenti» i timeout senza risultato.

**Non eseguite** questa notte: avvio Windows os.code.lsp, hover/diagnostica
confinati, recovery dopo `taskkill /F`, confronto ACL dopo crash, matrice 20-fold
spazi/Unicode/8.3/unità diversa da C:/vero symlink, audit zero processi/profili
di un backend di produzione. Nessuna istanza personale dell'agente è terminata.
Il recovery richiederà istanze e state dir di prova dedicate e
`ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1`; oggi il backend manca.

Indicazione utente attuale: `tools.lsp.enabled` abilita la superficie esistente;
su Windows il server legacy dopo le modifiche può leggere i progetti fratelli.
Per un confine stretto tenere l'opzione spenta; `os.code.lsp` isolato rifiuta su
Windows. Non esiste ancora un comando per attivare `windowsIsolation` o una sua
approvazione una tantum. L'anteprima/trust_config una tantum sono requisiti futuri,
non comportamento spedito. **Pyright conserva main**, senza nuova estensione
AppContainer. Il README LSP resta la fonte del suo limite attuale.

Per la futura A2: Node in `C:\Program Files` è positivo **sul solo host misurato**;
non è una garanzia per ogni installazione. nvm/Volta e runtime nella home non sono
certificati e non vanno ammessi per analogia. Copia verificata di Node in una
cartella dell'agente: **opzione futura, non implementata**; può rendere controllabile
il layout ACL, ma aggiunge duplicazione, aggiornamenti di sicurezza, identità/hash
e responsabilità di manutenzione del runtime.

## 1B — renderer Windows non avviato

B della notte 19 è **eseguita**, con controllo positivo: Chromium non confinato
produce JPEG 20/20 e lo spia conta **2 TCP + 2 HTTP per giro**, quindi **40 TCP e
40 HTTP**. Chromium confinato senza capability parte 20/20 ma termina
`0x80000003`, **JPEG 0/20, TCP 0, HTTP 0**. Il risultato incompleto non soddisfa
la prova richiesta «pagina renderizzata e nessuna connessione». La catena CDP
esplorativa scade e non sostituisce quel positivo.

**1B saltata come voce di lavoro**, nessun test disattivato. Backend Windows,
JPEG <=512 KiB, HTML mascherato, trust_config/hash, ripristino ACE e matrice rete
di produzione sono **non eseguiti**. `app_open` resta rifiutato su Windows.
Anche il riuso del backend A2 è indisponibile. La misurazione di rete è solo loopback nello studio precedente, non una prova
LAN/Internet/DNS/IPv6. Non si attribuisce la causa del crash e non si riapre #555.

## PR e CI GitHub reale

Lettura **eseguita** alle **2026-12-12T16:10:19.713Z**:

| PR aperta | Livello / base | CI osservata |
|---|---|---|
| [#582](https://github.com/Edo771977/Atomic-Agent/pull/582) | [doc/test], main | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48993641916): **in_progress**; [LSP read isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48993641919): **success** |
| [#583](https://github.com/Edo771977/Atomic-Agent/pull/583) | [doc/test], main | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48994136016): **in_progress**; [LSP read isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48994136071): **success** |
| [#584](https://github.com/Edo771977/Atomic-Agent/pull/584) | [doc/test], main | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/48994708985): **in_progress**; [LSP read isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/48994709009): **success** |
| [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | storico senza livello; [sicurezza] suggerita, main | [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825): **failure**; [TUI (real terminal)](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708862): **success**; [Self-host image](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708964): **success**; [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708886): **success** |

Ordine proposto: **#583 → #582 → #584 → questo rapporto**; tutte base main,
nessuna dipendenza Git impilata. Il rapporto nuovo è autonomo: riferimenti ai
commit immutabili permettono di leggerlo prima dell'unione degli studi.
#437 resta fuori dalla sequenza, intatta; il titolo storico non ha livello,
revisione prudenziale [sicurezza]. La CI in corso non viene chiamata passata.
Numero e CI del rapporto dopo push sono nella sua descrizione.

## Upstream prima e dopo

`upstream:status` **eseguito** prima/dopo fetch reale: fork **7707e7b6d2**,
upstream **898d119caf**, **1034** commit, **119 identical / 21 presente / 66 pulito /
828 conflitto**. **Zero nuovi commit su upstream/main**; nessuna nuova sotto-wave
da classificare. Nuovi ref di branch o tag remoti non equivalgono a nuovi commit
su main. La classificazione merge-tree è testuale, non un audit di sicurezza.

## Stati finali e ledger

| Voce / piattaforma | Stato | Limite noto / ragione |
|---|---|---|
| #2001 | chiusa | Headless conserva allowlist solo restrittive, output bounded e rifiuto quando manca il consenso; non aggiunge una TTY. |
| #1756 | chiusa | I grant restano vincolati al turno; #1867 resta rinviata e subagent.run escluso. |
| #2047 sw1–sw5 | chiusa | Store/catalogo/UI restano opt-in; il renderer isolato disponibile è Linux, senza bridge runtime. |
| #555 TCP iframe | chiusa | 0 HTTP e 0 byte nei casi bloccati, ma TCP possibile e causa non attribuita; nessun altro lavoro di attribuzione per decisione del proprietario. |
| #1680 Windows | chiusa | Ultimo tentativo sotto 60/60: backend di produzione assente, conservati soltanto contratto, test e misure. |
| #1680 macOS | rinviata a macOS | Serve un host macOS reale con accessibility e fixture propria. |
| #1827 | rinviata a macOS | Le venti prove native del cache mount su macOS non sono eseguite. |
| #1905 Windows | in corso | A1 praticabile; A2 non stabile e assente da main: 1A ferma sul prerequisito, senza opzione, journal ACE o backend Windows. |
| #1905 macOS | rinviata a macOS | Confine letture legacy non provato su un host macOS reale. |
| #2047 renderer Windows | in corso | 1B non avviata: la prova confinata B non produce JPEG (0/20), pur con 0 TCP e 0 HTTP; app_open resta rifiutato. |
| #2047 renderer macOS | rinviata a macOS | Isolamento renderer da verificare su un host macOS reale. |
| #1691 click Linux | rinviata | API host e fix #579 presenti; consumer, testo, tasti e recorder rinviati; correzione CJK appartiene al Percorso 2 non selezionato. |
| #1691 testo/tasti/recorder | rinviata | Nessun consumer del click deciso; nessuna implementazione aggiunta. |
| #1855 / #1867 | rinviata | Hook di sessione e seguito fan-out restano rinviati; consenso persona congelato. |

La [tabella completa delle 340 identità nel perimetro](upstream-import-2026-12-12-night20-census.md)
include ogni riga storicamente importata e ogni residuo rinviato; elenca a parte
le 15 identità escluse, senza riaprirle. Le piattaforme e sotto-wave qui sopra
prevalgono sugli aggregati. Il [ledger aggiornato](upstream-import-2026-12-12-night20-ledger.json)
vincola per ref/digest il ledger notte 19 e la fonte completa delle 355 identità.

Controllo statico **eseguito**: la fonte completa contiene **184 già-nel-fork,
149 bloccate, 7 importabili, 15 escluse**. I delta recenti tramandano invece
**186/149/5**, senza una diversa tabella completa: discrepanza storica conservata
esplicitamente. Non si altera una classificazione di identità né si dichiara
riesaminata l'equivalenza di tutti i port. Le righe chiuse prive di un limite
tecnico nella fonte lo dichiarano; inventarne uno sarebbe una falsa verifica.

Restano **in corso soltanto in questa sequenza operativa**: #1905 Windows,
**2–3 notti stimate** per A2 stabile, poi 1A con recovery/matrice; renderer #2047
Windows, **2–4 notti dopo l'indagine #1905** per rendering positivo e rete prima
del backend. Stime ereditate, non ridotte dal rapporto. Nessuna stima per chiuse,
rinviate o escluse. Consenso persona congelato, nove consumer spenti e broker
non costruito. Nessuna modifica a project-path-rules o preferiti cloud.

## Prossime decisioni sui consumer

Ispezione statica **eseguita** di [imported-without-consumers](../user/imported-without-consumers.md).
Le priorità consigliate non autorizzano né attivano un consumer:

1. **Media-text su un singolo file di progetto**, perché utile al lavoro locale
   e delimitabile per file: prima scope/protected-input, masking, byte/tempo/cancel,
   policy provider/egress e consenso download. Nessun indice file.
2. **Replay browser di scenari già fidati**, perché store e replay esistono:
   un entry point di sessione deve fornire registry protetto, scope, taint e cancel,
   fiducia per contenuto e approvazione viva per ogni passo. Nessun recorder.
3. **Lettura screen Linux** in un consumer replay deliberatamente scelto, con
   finestra/processo selezionati e screen_capture una tantum per ogni acquisizione.
   Solo dopo valutare il click ordinario e il suo screen_control per azione.

Logbook non è una priorità di attivazione mentre il consenso persona è congelato;
writer/capture restano assenti. UIA Windows non ha un backend da collegare e non
va riaperta con il pretesto del consumer. Testo/tasti/recorder restano rinviati.

## Cosa serve su un host macOS

Tutte le prove native macOS sono **non eseguite** qui. Serve un host reale,
Node >=25.7, checkout main aggiornato e dipendenze del lockfile, utente di prova,
fixture proprie con spazi/Unicode/sottocartelle/symlink, state dir separata.
Comandi esatti di preparazione e unica prova cache già disponibile (shell zsh):

```sh
git switch main
git pull --ff-only origin main
npm ci
node --version
sw_vers
test -x /usr/bin/sandbox-exec
EVIDENCE_DIR=$(mktemp -d "${TMPDIR:-/tmp}/atomic-macos-proof.XXXXXX")
export ATOMIC_AGENT_STATE_DIR="$EVIDENCE_DIR/state"
for round in {1..20}; do
  npx vitest run src/sandbox/sandbox-cache-mount-proof.test.ts \
    -t 'macOS native cache mount isolation' >"$EVIDENCE_DIR/cache-$round.log" 2>&1 || exit 1
done
npx vitest run src/tools/os/screen/screen-capture.test.ts src/tools/os/screen/screen-input.test.ts
npx vitest run src/prompt
npm run lint
npm run imports:check
npm run typecheck:tests
npm run docs:check
```

#1827: conservare tutti i venti log e verificare cache condivise byte-identiche,
scritture ordinarie/private consentite e cleanup; i test usano fixture proprie.
Il test cache esistente seleziona macOS + sandbox-exec e non ha un env gate;
il loop qui è un comando manuale esplicito, non una nuova prova predefinita.
#1680: servono permessi Accessibility/Screen Recording concessi dalla persona
alla fixture/helper corretti, consenso per ogni lettura, sentinel, scope/cancel
e audit dei processi; le suite screen sopra sono **simulate**, non la prova nativa.
#1905 e renderer: oggi rifiutano macOS; Seatbelt conserva loopback e non attesta
il contratto chiuso. Prima occorrono backend e harness nativi, poi 20 giri con
positivo LSP/JPEG, sentinel, server spia con positivo, conteggi TCP/HTTP e cleanup.
**Non esiste oggi un comando che chiuda queste tre voci**: esportare le variabili
Linux o Windows su macOS non crea il backend e non vale come successo.

## Seguiti e prove di questa consegna

Percorso 2A/2B **non eseguito**, perché A1 è praticabile. Il difetto CJK
`输入密码` / `パスワードを入力` resta elencato per la futura voce autorizzata;
`保存` / `取消` / `确定` dovranno restare accettati. Non si prende una voce del
percorso alternativo per aggirare il prerequisito di 1A. Ricerca statica dei
minori **eseguita** nei rapporti 15–19: screen-only della notte 15 seguito da #566,
ordine app seguito da #567, semantica post-click/normalizzazione seguita da #579;
nessun altro piccolo «non bloccante» esplicitamente aperto identificato in quei
rapporti. Le tre mutazioni ridondanti sopravvissute #566 restano documentate nella
notte 16, non un fallimento omesso né autorizzazione a indebolire i controlli.

Gate CLI **eseguiti e superati**: lint, imports:check (3097 moduli, zero cicli),
typecheck:tests (**659 debiti invariati, nessun errore nuovo**), docs:check.
Intera src/prompt: **47 file, 467 passati / 0 falliti / 0 saltati**; asserzioni
**simulate**, non una prova di backend Windows. Test-first non applicabile:
nessun codice o nuovo comportamento implementato. Un primo comando di misura
non ha trovato la cartella locale di output: corretto il percorso e rieseguito;
non è un fallimento LSP o un test nascosto.

Nessun nuovo test, processo nativo o crash test in questa PR documentale, nessuna
mutazione introdotta (**0**). Nessun cambiamento di catalogo, schema, descrizione,
grammatica, hash o pin; nessun mirror sidecar da aggiornare. Nessun test saltato,
disattivato/quarantinato ad hoc e nessun timeout/assert allentato. W10.2 e
sandbox-git-integration non modificati. Suite Vitest completa locale **non
eseguita**, base main diretta; la suite prompt non certifica isolamento nativo.
Nessun nuovo sentinel generato o letto: non esiste una nuova attestazione di
assenza nei sink mai esercitati. Nessuna ACL o dato personale modificato.

`git merge-tree --write-tree` **eseguito**: zero conflitti con main e #582/#583/#584.
Con #437 esistono **tre conflitti preesistenti**, identici anche fra main e #437:
`docs/user/upstream-2026-11-triage.md`, `src/agent/agent-loop.ts`,
`src/tui/tui-command.ts`. Nessun file del nuovo rapporto è coinvolto; non vengono
risolti modificando il branch riservato. Pertanto non si dichiara compatibilità
globale senza conflitti con #437. Una sola PR propria: nessuna coppia interna.
Autore noreply, UTF-8 senza mojibake, whitespace verificato; nessun trailer di modello.

Evidenze compatte con SHA-256, ref e snapshot CI:
[night20 evidence](upstream-import-2026-12-12-night20-evidence.json).
