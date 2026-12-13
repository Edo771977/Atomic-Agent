# Import upstream — notte 22

Status: current
Owner: docs/reviews/

Attività e prove **13 dicembre 2026**, Europe/Rome. Il nome richiesto
`2026-12-26` identifica la consegna nella sequenza, non la data delle prove.
Partenza da main aggiornata **09b2941de7**, con #586 unita. #587 è ancora
**aperta** al controllo iniziale: per istruzione del proprietario si procede
comunque da main, consultandone il delta **solo in lettura** per il ledger.
Nessuna PR unita; branch #587 e #437 intatti. Due worktree nuovi, due branch
diretti da main, nessuna PR impilata o dipendenza Git fra le consegne.

Letti AGENTS root e tools, README tools/OS/screen/browser, rapporti notti 20 e
21, fork-scope, fork-differences e imported-without-consumers; ispezionati helper,
fixture condivisa, API media-text, store/replay, screen adapter e guard vision.
Nessun AGENTS specifico in docs o screen. Il filtro del fork resta quello di
[fork-scope](../user/fork-scope.md): agente locale per file e progetti.

## A — seguito CJK del click Linux

Proposta [#588](https://github.com/Edo771977/Atomic-Agent/pull/588), **[sicurezza]**,
commit `05b01db956a8674709f94244f094653ccac9b8cb`. Il matching TypeScript e il
Python incorporato in `screen-linux-control-atspi.ts` ora cercano le sottostringhe
CJK dopo la stessa normalizzazione già presente. Aggiunto il tradizionale
`密碼`; il giapponese continua a usare il termine dopo rimozione dei segni.
I confini di parola dei termini latini e il confusable map restano invariati.
La fixture condivisa contiene 14 nuovi rifiuti e 8 nuovi usi normali; entrambi
i lati la consumano. I test del click verificano rifiuto prima di consenso/invoke
e un nuovo uso ordinario Salva dopo ogni rifiuto.

Rifiutati: `输入密码`, `パスワードを入力`, `密碼`, `请输入密码:`, tradizionale
contiguo, segni invisibili/compatibili e katakana a larghezza compatibile.
Accettati: `保存`, `取消`, `确定`, `打开`, `次へ`, `キャンセル`, anche con testo
ordinario a larghezza piena contiguo. Secretary/Spinner/Passwortliste/Tokenization
e gli altri casi latini originali rimangono controlli positivi.

| Prova | Tipo | Passati / falliti / saltati |
|---|---|---:|
| Test-first: due file label/control, produzione ancora identica a main | simulata | **220 / 42 / 0** |
| Dopo fix, screen + prompt, Python CJK esplicitamente abilitato | simulata | **898 / 0 / 0** |
| Di questi: intera src/prompt | simulata | **467 / 0 / 0** |
| Default, due file label/control senza nuova variabile | simulata | **240 / 0 / 22** |
| Nuovi test CJK, ciascuna delle 20 ripetizioni | simulata | **44 / 0**, per **20/20** |

I 22 casi Python nuovi sono esclusivamente opt-in con
`ATOMIC_AGENT_TEST_LINUX_CONTROL_HELPER=1`; i controlli puri e i test preesistenti
restano nella suite predefinita. Il gate esplicito è richiesto per i nuovi
subprocess, non una quarantena. Le 20 ripetizioni selezionano i 44 test nuovi
host/Python: gli 81 non selezionati dal filtro sono passati nella suite completa
dei file. Non viene presentata la selezione del loop come intera suite Vitest.
Python parte realmente; GI, albero e /proc sono simulati. **Non eseguita**:
prova AT-SPI/click su host Linux reale. Nessuna prova Windows/macOS riaperta.

Mutazioni manuali mirate: **8 introdotte, 8 uccise, 0 sopravvissute**. Tutte
producono asserzioni fallite, nessun errore di compilazione usato come uccisione.
Ogni mutante esegue i 125 casi label con Python abilitato; sorgente ripristinato
prima dei 20 giri verdi.

| Mutazione | Test falliti | Esito |
|---|---:|---|
| host-no-cjk | 31 | uccisa |
| python-no-cjk | 17 | uccisa |
| no-traditional | 6 | uccisa |
| no-japanese | 10 | uccisa |
| host-raw-cjk | 18 | uccisa |
| python-raw-cjk | 10 | uccisa |
| host-cjk-only-prefix | 18 | uccisa |
| latin-substrings | 7 | uccisa |

Comandi riproducibili: su main applicare soltanto la fixture e i due test del
diff #588, poi eseguire i due file con il gate: si riproduce il rosso prima di
applicare il diff del helper. Per il verde:

```powershell
$env:ATOMIC_AGENT_TEST_LINUX_CONTROL_HELPER = '1'
npx vitest run src/tools/os/screen src/prompt
1..20 | ForEach-Object {
  npx vitest run src/tools/os/screen/screen-linux-control-label.test.ts -t 'CJK policy'
  if ($LASTEXITCODE -ne 0) { throw 'CJK repetition failed' }
}
Remove-Item Env:ATOMIC_AGENT_TEST_LINUX_CONTROL_HELPER
```

Default-off/one-shot/Deny/cancel/identità/mascheramento e payload sidecar restano
coperti dai test esistenti della suite screen. Nessun nuovo sink, raw name o
parametro persistito aggiunto. Sentinel nei test **simulati** non equivale a
certificare sink di produzione mai esercitati. Nessuna registrazione, schema,
descrizione tool, prefisso o pin cambiato; nessun tool nuovo da inventariare.

## B — proposta al proprietario

[Proposta completa](../plans/first-consumer-proposal-2026-12-13.md), solo documento:
tre esperienze con comando e testo dell'approvazione, controlli presenti e lacune,
file futuri, rischi, test normali/rifiuti, stime e livello [sicurezza] delle
eventuali PR di integrazione. **Nessun consumer attivato.**

Raccomandazione: **media-text su un solo file audio locale con modello già
presente**, 3–4 notti stimate per il percorso audio; download con consenso
distinto e immagini/provider in seguito (altre 2–3 notti per immagini/provider).
File esplicito e risultato utile al progetto riducono la prima composizione.
La proposta distingue ammissione file da consenso download, egress/pixel da
masking testuale e tetto totale del consumer dai timeout ampi del helper.
Scope/input protetti, taint, cancel, budget, segreti e cleanup restano requisiti.
L'indice dei file resta escluso, senza scansione o dipendenza indiretta.

Replay browser fidato: 3–5 notti, riuso di store e registry privato con guard
vivi per ogni passo; non basta il trust per autorizzare l'azione. Screen Linux
read-only nel replay: altre 2–3 notti dopo quel consumer, con target scelto
dall'umano e screen_capture one-shot per ogni acquisizione. La prima esposizione
proposta è un comando umano TUI; tool model-callable ed endpoint ulteriori
richiederebbero una PR distinta e relativi inventari/pin. Tutte le integrazioni
e prove future sono **non eseguite**; la decisione resta del proprietario.

## C — upstream prima e dopo fetch reale

`npm run upstream:status -- --upstream-ref refs/remotes/upstream/main`
**eseguito** prima del fetch; poi
`git fetch --refmap= --no-tags --no-write-fetch-head upstream +refs/heads/main:refs/remotes/upstream/main`
**eseguito realmente**; infine lo stesso upstream:status **eseguito** dopo.
Entrambe le snapshot: fork `09b2941de7`, upstream `898d119caf`, **1034** commit,
**119 identical / 21 presente / 66 pulito / 828 conflitto**.
**Zero nuovi commit su upstream/main**; nessuna nuova sotto-wave da classificare
o importare. I ref di branch/tag non sono nuovi commit di main. La classificazione
merge-tree è testuale, non un audit di sicurezza. Digest delle snapshot
nell'[evidenza](upstream-import-2026-12-13-night22-evidence.json).

## PR aperte e CI GitHub reale

Snapshot **eseguita dopo il push** alle **2026-12-13T07:38:44.174702+00:00**, con head
immutabili conservati nell'evidenza. Una CI in corso non viene chiamata passata.

| PR | Livello / base | Stato reale osservato |
|---|---|---|
| [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | titolo storico senza livello; [sicurezza] prudenziale, main | Aperta; 1 failure, 14 success; fallimento: Windows core reliability. Head `56ab053911`. |
| [#587](https://github.com/Edo771977/Atomic-Agent/pull/587) | [doc/test], main | Aperta; 3 in_progress, 12 success; zero failure osservate. Head `d4aace56cf`. |
| [#588](https://github.com/Edo771977/Atomic-Agent/pull/588) | [sicurezza], main | Aperta; 5 in_progress, 10 success; zero failure osservate. Head `05b01db956`. |
| [#589](https://github.com/Edo771977/Atomic-Agent/pull/589) | [doc/test], main | Aperta; 10 in_progress; zero failure osservate. Head `580a4694a3`. |

#589 è la PR documentale di questa consegna. Questa snapshot certifica lo stato
osservato del suo head indicato, prima del commit che registra la snapshot stessa;
la descrizione della PR riporta anche lo stato del successivo head finale.
Non si trasferisce un successo CI da un commit a un altro. I check non ancora
apparsi in una prima lettura non vengono chiamati passati.

Ordine proposto: **#587 → #588 → #589**. È un ordine di revisione/ledger,
non una base impilata: le nuove PR partono entrambe da main. #437 resta fuori
dalla sequenza. Nessuna PR viene unita da questa chat.

## D — ledger coordinato con #587

Il [nuovo ledger](upstream-import-2026-12-13-night22-ledger.json) eredita in sola
lettura **esattamente** `ownerDecisions`, `ownerDecision`, stime e prerequisiti
dal delta #587 al ref `d4aace56cf740f74ce3e65ddbdf5e66ac2d0b835`.
Solo la riga **#1691 click Linux** cambia nel confronto delle decisioni; nessun
nuovo upstream. #587 non è ancora su main: le chiusure Windows sono decisioni
del proprietario coordinate dal suo delta, non un merge dichiarato avvenuto.
Il vecchio ledger e fork-differences su main non vengono modificati da questa PR.

| Voce / piattaforma | Stato | Limite / motivo |
|---|---|---|
| #2001 | chiusa | Headless conserva allowlist solo restrittive, output bounded e rifiuto quando manca il consenso; non aggiunge una TTY. |
| #1756 | chiusa | I grant restano vincolati al turno; #1867 resta rinviata e subagent.run escluso. |
| #2047 sw1–sw5 | chiusa | Store/catalogo/UI restano opt-in; il renderer isolato disponibile è Linux, senza bridge runtime. |
| #555 TCP iframe | chiusa | 0 HTTP e 0 byte nei casi bloccati, ma TCP possibile e causa non attribuita; nessun altro lavoro di attribuzione per decisione del proprietario. |
| #1680 Windows | chiusa | Ultimo tentativo sotto 60/60: backend di produzione assente, conservati soltanto contratto, test e misure. |
| #1680 macOS | rinviata a macOS | Serve un host macOS reale con accessibility e fixture propria. |
| #1827 | rinviata a macOS | Le venti prove native del cache mount su macOS non sono eseguite. |
| #1905 Windows | chiusa | Chiusa con il limite per decisione del proprietario (13 dicembre 2026): os.code.lsp isolato rifiuta su Windows; tools.lsp.enabled spento per un confine stretto. initialize confinato 0/20 prima di tsserver con Node installato (libuv 1.52.1). Riapertura: runtime di sistema con libuv >= 1.53 e due serie A2 20+20. |
| #1905 macOS | rinviata a macOS | Confine letture legacy non provato su un host macOS reale. |
| #2047 renderer Windows | chiusa | Chiusa con il limite per decisione del proprietario (13 dicembre 2026): app_open resta rifiutato su Windows; rendering confinato 0/20. Riaprire solo dopo #1905 Windows e un rendering confinato positivo. |
| #2047 renderer macOS | rinviata a macOS | Isolamento renderer da verificare su un host macOS reale. |
| #1691 click Linux | rinviata | API host e fix #579 presenti; seguito CJK proposto in #588: sottostringhe cinesi semplificate/tradizionali e giapponesi normalizzate, confini latini invariati; consumer, testo, tasti e recorder restano rinviati. |
| #1691 testo/tasti/recorder | rinviata | Nessun consumer del click deciso; nessuna implementazione aggiunta. |
| #1855 / #1867 | rinviata | Hook di sessione e seguito fan-out restano rinviati; consenso persona congelato. |

Le 355 identità della fonte storica restano ereditate, senza nuova certificazione:
184 già-nel-fork / 149 bloccate / 7 importabili / 15 escluse. La discrepanza
storica 186/149/5 dei metadati rimane dichiarata. Nessuna riga esclusa riaperta.
Consenso persona congelato; #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072
spenti; broker non costruito. #2001/#1756/#2047 sw1–sw5/#555/#1680 Windows e le
chiusure Windows di #587 restano con i limiti indicati; macOS e
#1691 testo/tasti/recorder rinviati. #1855/#1867 rinviate. Project-path-rules e
preferiti cloud della #437 intatti. Nessuna stima residua per voci chiuse/rinviate.

## Verifiche di consegna

Fix #588: lint, imports:check (3097 moduli, zero cicli), typecheck:tests
(659 debiti invariati, nessun errore nuovo), docs:check **eseguiti e superati**.
Branch documentale: stessi gate superati e intera src/prompt **467 / 0 / 0**. Le suite sono **simulate**; i comandi Git/gate sono
**eseguiti** sull'host reale. Intera suite Vitest locale **non eseguita**:
nessuna nuova PR usa una base diversa da main o dipende dal codice di un'altra.
Il documento descrive il commit proposto #588, non lo presenta come già unito.

`git merge-tree --write-tree` **eseguito** per #588 con main e #587: pulito.
Con #437 si riproducono gli stessi tre conflitti del controllo main/#437:
`docs/user/upstream-2026-11-triage.md`, `src/agent/agent-loop.ts`,
`src/tui/tui-command.ts`; nessun file del fix coinvolto. Branch documentale: pulito con main, #587 e #588; con #437 gli stessi tre
conflitti preesistenti. La coppia delle nuove PR è pulita. Esiti registrati
nell'evidenza prima dell'apertura. Non si dichiara compatibilità globale senza conflitti con #437
né si modifica il suo branch per risolverli.

Nessun timeout/assert allentato, test disattivato o quarantena aggiunta.
I nuovi subprocess sono solo dietro il gate esplicito richiesto; i 22 saltati
nel default sono riportati separatamente. W10.2 complete-step cost e
sandbox-git-integration (Premature close) non modificati; nessun loro eventuale
fallimento viene chiamato risolto o riprovato qui per ottenere un verde.
Autore noreply, nessun trailer di modello, UTF-8 senza mojibake. Il file sorgente
CRLF preesistente mantiene il formato; whitespace verificato con cr-at-eol.
Nessuna ACL o dato/processo personale modificato. L'[evidenza compatta](upstream-import-2026-12-13-night22-evidence.json)
conserva conteggi, mutazioni, 20 giri, ref, digest e snapshot CI.
