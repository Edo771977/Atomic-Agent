# Notte 24 — trascrizione audio opt-in e rifiniture

Status: review
Owner: docs/reviews/

Data delle prove **13 dicembre 2026**, Europe/Rome. Il nome di consegna
usa il nome richiesto per la notte 24, secondo il precedente della notte 23.
Il main verificato a inizio attività era
**e9b2a143642e22bfdb81a3a6718577311ff29a73**. Conteneva il nucleo audio #590,
il replay #591 e il rapporto #592. Il [ledger della notte](upstream-import-2026-12-13-night24-ledger.json)
deriva dal [ledger precedente](upstream-import-2026-12-13-night23-ledger.json).
Le esclusioni del fork e il congelamento dei nove consumer persona seguono le
decisioni già registrate. Nessuna unione è stata eseguita da questa attività.

## PR proposte

- **[#594](https://github.com/Edo771977/Atomic-Agent/pull/594)** espone
  il comando umano /media-text con tools.mediaText.enabled, spento di default.
  Il turno acquisisce una sola volta la sessione e riusa i guard di lettura,
  gli input protetti e il gate che porta i due consensi alla persona. La
  trascrizione mascherata è visualizzata direttamente nella chat e resta fuori
  da prompt, sessione salvata, memoria, cronologia tecnica e sidecar. Un
  allegato esplicito al prossimo messaggio resta un possibile seguito.
- **[#593](https://github.com/Edo771977/Atomic-Agent/pull/593)** allinea
  /scenario spento al comportamento ordinario dei comandi sconosciuti.
  Aggiunge 口令 e 暗証番号 in TypeScript e Python. Accetta l’etichetta esatta
  normalizzata 密码学. 密码 da solo e le etichette più lunghe che contengono
  una credenziale continuano a richiedere intervento umano.

La pulizia di .media-model-* è nella PR audio, che possiede il nuovo avvio del
consumer. Interviene soltanto nella cartella dei modelli, oltre un’ora di età
e con controlli sull’identità della directory. La creazione dello staging
per uno scaricamento avviene dopo il secondo consenso. L’operazione è
locale e gli engine sono cercati tra le installazioni esistenti.

## Verifiche

| Tipo | Esito |
|---|---|
| **Simulate su main prima del codice** | 20 fallimenti attesi per configurazione/TUI audio, 3 per il turno assente. Suite staging bloccata dal modulo assente. Per #593 4 fallimenti attesi e 24 controlli verdi. |
| **Simulate, candidate** | 505 test mirati verdi per l’audio e 467 per src/prompt. I test su symlink interni, nome Windows 8.3 e unità non C: usano fixture. Il risultato mascherato resta visibile in chat, con esclusione del sentinel dai sink verificati. Modello presente con zero download simulati. |
| **Simulate, mutazioni** | 8 provate e 8 uccise per l’audio. 4 provate e 4 uccise per /scenario e CJK. |
| **Eseguite su Windows, GI e /proc simulati** | Helper Python CJK opt-in, 20 giri da 29 casi. |
| **Eseguite su Windows, rete reale locale** | Venti giri per ACL, trasferimento con digest e pulizia indirizzati al server loopback, esattamente 20 richieste e zero staging residui. Le prove preesistenti di #590 hanno inoltre completato 20 cancellazioni di process tree senza residui e 20 serie descriptor/download, 60 richieste misurate, zero nel controllo offline. |
| **Eseguite** | Lint, imports:check, typecheck:tests e docs:check sulle tre basi di consegna. L’inventario e i pin del catalogo sono byte-identici. Merge-tree con main e fra ciascuna coppia di branch della notte senza conflitti. |
| **Non eseguite** | Venti trascrizioni end-to-end con ffmpeg e whisper.cpp reali e modello già installato. Con il flag E2E attivo l’host ha segnalato prerequisiti mancanti. Interazione AT-SPI con un desktop Linux reale e riproduzione arm64 su main puro non eseguite. |

La prima prova ACL Windows ha fallito perché il processo figlio non caricava il
modulo dei cmdlet Windows PowerShell. Dopo il passaggio all’API ACL di
Directory, sono passati tutti i venti giri. La prova verifica lo staging e il
trasporto di una fixture, senza eseguire un motore di trascrizione.

## CI dopo il push

Snapshot **eseguito** il 2026-12-13T15:54:25+01:00 (Europe/Rome). Lo stato dei job è una lettura di GitHub, con fixture e host descritti dai singoli workflow.

- #594 head **b6c20fc4a94b**. 8 in corso, 9 verdi. [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/49124131026). [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49124131150).
- #593 head **4ef8d4f7bd94**. 1 rossi, 5 in corso, 1 saltati dal workflow, 11 verdi. [Bubblewrap isolation](https://github.com/Edo771977/Atomic-Agent/actions/runs/49122815174). [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/49122815121).
  Job rosso **bubblewrap (arm64)**. [Log](https://github.com/Edo771977/Atomic-Agent/actions/runs/49122815174/job/151107761644).

Il log di #593 su Bubblewrap arm64 riporta **Premature close** nel caso
Git/Fusion con metadata annidati e separati. La riproduzione è il comando
npx vitest run src/sandbox/sandbox-git-integration.test.ts nel job arm64.
Lo stesso caso compare nella cronologia di un altro branch a codice di sandbox
estraneo alla PR; non abbiamo un’esecuzione arm64 su main puro che consenta
una nuova attribuzione. [Job #593](https://github.com/Edo771977/Atomic-Agent/actions/runs/49122815174/job/151107761644).
[Precedente documentato](upstream-import-2026-12-15.md).

Il costo W10.2, sandbox-git-integration, engine-owned-child su Windows e la
prova scenario con Chromium reale conservano i test e le soglie originali.
