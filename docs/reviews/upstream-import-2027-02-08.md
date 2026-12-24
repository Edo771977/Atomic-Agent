# Notte 66 · Stop in Fusion e nella console Windows

Status: review
Owner: docs/reviews/

Rilievi del **24 dicembre 2026**, Windows x64 del proprietario, Node 26.13.1.
Il nome del file segue la sequenza dei rapporti. **Eseguiti** nel checkout
di lavoro il fetch di `origin main night65/web-worker` e la verifica con
`git merge-base --is-ancestor`. Main era `b8b979f99d` (#684). Sul fork
la [#685](https://github.com/Edo771977/Atomic-Agent/pull/685) era aperta
in bozza a `9a1d9021b7`. Letto il rapporto precedente dalla
[#686](https://github.com/Edo771977/Atomic-Agent/pull/686), ancora aperta.
Nessun candidato o import. Nessuna modifica al codice della #685.

## A · Estrazione web

**Eseguiti** il runtime compilato completo via sidecar NDJSON, le scritture
di sessione, il trace e il SEA locale non firmato della CLI in ConPTY.
Stato, profilo e sottocartella di progetto con spazi isolati per processo.
**Simulati** i provider compatibili su loopback, le pagine e il trasporto.
Il filtro degli indirizzi locali resta attivo. Solo nel PATH dei figli
di prova un sostituto di curl accetta l’IP letterale della fixture e legge
dal server HTTP su 127.0.0.1. Nessuna richiesta a servizi di inferenza
reali. L’articolo normale è HTML. La lettura lenta richiede testo da
Markdown con una riga riconoscibile e `*a_` ripetuto 100.000 volte.
Le misure sono in ms, salvo indicazione diversa.

### A.1 · Un direttore, tre task simultanei

**Eseguiti** la chiamata a `fusion.delegate` con `maxWorkers: 3`, tre sessioni
worker e lo Stop della sessione con `cancel`. **Simulati** il direttore e le
risposte dei tre worker, che chiedono ciascuno una diversa `os.web.fetch`.
Prima di ogni Stop erano arrivati i tre corpi, due thread consumavano CPU
e il turno non era finito. In una seconda serie una sonda esterna sul metodo
`slot` compilato ha registrato ingresso, ammissione, segnale e fine. Ha
lasciato invariati coda, limiti, parser e cancellazione.

| Prova eseguita | Numero | Min | Mediana | Max |
| --- | ---: | ---: | ---: | ---: |
| Da invio di cancel alla risposta finale del turno, senza sonda | 20 | 65,94 | 141,22 | 519,72 |
| Stesso intervallo con sonda | 20 | 58,70 | 77,93 | 305,25 |
| Dal segnale alla fine dei lavori attivi, con sonda | 40 | 11,82 | 17,84 | 219,51 |
| Dal segnale alla fine della richiesta in coda, con sonda | 20 | 0,12 | 0,17 | 0,32 |

In entrambe le serie 20/20 turni annullati, tre stati `cancelled` per
delega e una lettura normale riuscita al turno successivo. Nella serie
osservata la terza richiesta ha sempre trovato due posti occupati e
non è mai partita dopo Stop. Nessun marcatore di risultato tardivo nei
frame, nei prompt successivi, nella conversazione salvata, nei registri
Fusion o nel progetto. Nessun file di progetto scritto. Il massimo di
519,72 riguarda l’intero turno. Il riferimento di 500 riguarda il worker.
Le serie hanno carichi di host diversi e non misurano il costo della sonda.

**Eseguite** anche le letture fino a scadenza. Con due posti occupati
la pagina normale ha atteso **44.582,39** in coda e ha usato il posto
per 469,26. Senza sonda sono passati 45.629,7 dalla risposta del server
alla successiva richiesta del worker contenente il testo. Con una sola
pagina ostile le altre due hanno fornito il testo dopo 781,9 e 945,5
mentre la prima ha restituito l’estratto con avviso dopo 45.479,6.
Tre esiti `ok` in entrambe le sessioni finali. Nella prima simulazione
avevo dichiarato tre file di consegna senza farli produrre. I tre errori
per file assenti riguardavano quel contratto. Ripetuta la prova in sola
lettura senza dichiarare consegne.

**Non eseguito** lo Stop di un singolo task Fusion. Il sidecar espone
`cancel` per sessione e la TUI ferma il turno. Nessun comando aggiunto.

### A.2 · SEA in ConPTY

**Eseguita** la lettura iniziale dalla junction. In ciascuna prova ho
verificato la presenza del pulsante di Stop, la consegna della pagina
ostile e l’attività del thread. Esc da solo ha mostrato
`[1] confirm abort`. Il tempo parte dall’invio di 1. Il primo campione
è la scomparsa del thread attivo dall’inventario Windows. Il secondo
è il messaggio di arresto nella console con ritorno all’editor.

| Prova eseguita | Numero | Min | Mediana | Max |
| --- | ---: | ---: | ---: | ---: |
| Conferma → thread terminato | 20 | 8,47 | 9,53 | 30,67 |
| Conferma → esito TUI | 20 | 29,68 | 89,64 | 164,03 |
| Intervallo aggiuntivo osservato per l’esito | 20 | 0,02 | 77,23 | 155,00 |
| Primo Ctrl+C → processo chiuso | 20 | 155,83 | 181,67 | 302,06 |

La differenza include polling, emissione e lettura della console. Su #685
la cifra è rimasta nel campo 20/20 volte. Dopo averla tolta con Backspace
il messaggio ordinario ha letto una pagina 20/20 volte. **Eseguito** anche
il clic con sequenza mouse SGR sulle coordinate di `■ stop` in ConPTY
con identificazione di Windows Terminal simulata. Fine thread a 22,06,
esito a 85,62, nessuna cifra, lettura successiva riuscita.

Ctrl+C interrompe e arma l’uscita, il secondo Ctrl+C dopo 50 ms la
conferma. Inventario ricorsivo per PID e istante di creazione prima
della coppia e verifica dopo l’uscita, inclusa la ricerca di figli dei PID
registrati. In tutti i casi il trasporto era già finito, il SEA non
aveva più discendenti, il parser era un thread. Venti uscite con codice
zero e nessun processo residuo.

### A.3 · Segreti

**Eseguite** lettura, interruzione, scadenza reale e recupero con trace
attivo. **Simulato** il guasto tramite un caricatore di prova che fa
sollevare un’eccezione nel thread della sola pagina dedicata, con un
percorso interno e un sentinel. Sidecar compilato e copia di prova del
SEA, nessuna modifica al ramo. Il sidecar ha completato il turno di
errore in 277,60 e quello a scadenza in 45.242,53. Nella console 432,54
e 45.476,02 rispettivamente. Ricevuti invito a chiedere un estratto o una
pagina più piccola per l’errore e avviso di formato ridotto per la
scadenza. **Eseguita** anche la delega Fusion con un errore simulato
e due pagine normali. Tre task conclusi, nessuna fuga nel registro.

Cinque valori distinti per chiave API attiva, variabile d’ambiente,
chiave di un provider inattivo nella configurazione, script e commento
nascosti. Prima di ogni ricerca lo stesso confronto di byte ha trovato
il valore inserito apposta in un campione di controllo in UTF-8 e
UTF-16LE. **Eseguita** la scansione su frame NDJSON e stderr, flusso
e schermate TUI, file di stato inclusi trace, cronologia SQLite,
memoria, log e registri Fusion, file di progetto, URL, intestazioni e
corpi ricevuti dal provider. Escluso solo `<stato>/config.json` per le
chiavi intenzionalmente salvate. La chiave attiva era presente come
Bearer nell’intestazione Authorization. Nessuna altra occorrenza dei
cinque valori. Nessun percorso interno del worker nei messaggi di errore.

### A.4 · Percorso Windows

**Eseguito** il tentativo di creare un symlink di cartella. Windows ha
restituito errore 1314. **Non eseguita** la lettura attraverso symlink
nativo. Nessuna modifica ai privilegi o alle impostazioni. **Eseguito**
l’avvio del SEA tramite junction di cartella con lettura corretta.
Comando PowerShell per il proprietario dalla cartella locale del banco
`n66`, dove `sea` contiene l’eseguibile di prova.

```powershell
New-Item -ItemType SymbolicLink -Path .\sea-link -Target (Resolve-Path .\sea)
```

### A.5 · Memoria a riposo

**Eseguiti** cinque avvii per revisione del sidecar compilato, alternando
l’ordine per coppia. Stessa configurazione e stato nuovo. Avvio misurato
fino alla risposta di `start_session`, primo campione due secondi dopo,
secondo 30 secondi dopo il decimo turno con una pagina normale per turno.
**Simulati** contenuti e provider. Mediane del processo completo in MiB.

| Revisione | Avvio ms | RSS iniziale | Privata iniziale | RSS dopo | Privata dopo | Thread prima → dopo |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| main | 4.867,31 | 208,58 | 203,58 | 160,48 | 154,46 | 17 → 18 |
| #685 | 4.821,30 | 205,73 | 200,58 | 159,91 | 154,07 | 17 → 18 |

Nessun aumento stabile osservato sulla #685. Il conteggio è quello di
tutti i thread del processo. Le differenze piccole su questo host non
dimostrano un guadagno di velocità.

### A.6 · Stato e lacune

**Non eseguite** di nuovo le prove Linux già fornite in revisione.
Nessuna prova con servizi a pagamento o dati personali. Il symlink
nativo resta da verificare. La junction copre il requisito minimo.
**Eseguiti** aggiornamento della descrizione e passaggio a pronta per
la revisione dopo la CI verde. Titolo e commit invariati.

## B · Conferma dello Stop nella TUI

**Simulati** i byte della tastiera su TuiApp montata con entrambi i
listener Ink. Riproduzione su main `b8b979f99d` con il solo file di test
modificato e il comando seguente.

```sh
node node_modules/vitest/vitest.mjs run src/tui/escape-chat-editor.test.tsx
```

Tre rossi e nove verdi. Con una nuova cifra e una x dopo la conferma il
messaggio inviato era `11x` anziché `1x`, oppure `a11xb` anziché `a1xb`
con il cursore tra a e b. Meta+1 era già verde. Ink consegna la cifra
anche al secondo listener quando il primo restituisce true. Esc, Ctrl+T,
1 ha inoltre causato uno Stop perché il cambio di modalità tornava prima
del disarmo. Ora `handleAppKey` e `composerClaimKey` usano la stessa
condizione sullo stato del render. Una scorciatoia intermedia disarma
la conferma prima di proseguire con la sua azione.

**Eseguite** 20 prove ConPTY del SEA della [#687](https://github.com/Edo771977/Atomic-Agent/pull/687)
con attesa del provider **simulata**, dieci sequenze separate e dieci
uniche, metà con bozza a metà parola. Venti messaggi esatti ricevuti
dal provider e venti letture successive riuscite. In ConPTY Ctrl+T ha
cambiato modalità, il successivo 1 ha scritto nel campo senza fermare il
turno. Ctrl+1 inviato come CSI u ha lasciato intatti turno e bozza su
entrambi i SEA. **Non eseguito** il cambio di scheda del terminale esterno.
Controllati anche Ctrl+C, Ctrl+B, Ctrl+G, Ctrl+N, Tab, frecce e tasti
pagina nel routing. Nessun altro carattere stampabile sfuggito allo
stesso filtro. **Simulati** vim, menu e approvazioni nelle suite Ink.

**Eseguiti** 176 test in 13 file della TUI, tutti verdi. Nessun nuovo
test della suite richiede processi reali o filesystem. Le prove locali
su host richiedono `N66_LIVE=1` e restano fuori dalla suite. Nessuna
nuova dipendenza di produzione. Nessun ramo di prova pubblicato.

## C · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`.

## D · Ordine di unione e CI GitHub

**Eseguiti** lint, imports:check, typecheck:tests senza errori nuovi e
docs:check su B e D. **Eseguito** `git merge-tree --write-tree` per
tutte le dieci coppie fra main, #685, #686, B e D, senza conflitti.
B e D partono da main e si possono integrare separatamente.
**Eseguita** la lettura dei controlli GitHub del fork alle 09:56 CET
dopo il primo push di D.

| Ordine e livello | PR | Testa | Stato | Verdi | In corso | Errori | Saltati |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 · [tui] | [#687](https://github.com/Edo771977/Atomic-Agent/pull/687) | 0418e8ff36 | aperta | 10 | 11 | 0 | 0 |
| 2 · [sicurezza] | [#685](https://github.com/Edo771977/Atomic-Agent/pull/685) | 9a1d9021b7 | pronta per revisione | 26 | 0 | 0 | 0 |
| 3 · [doc/test] | [#686](https://github.com/Edo771977/Atomic-Agent/pull/686) | dc0d648fb5 | aperta | 21 | 0 | 0 | 1 |
| 4 · [doc/test] | [#688](https://github.com/Edo771977/Atomic-Agent/pull/688) | 3eb19c5fd0 | aperta | 7 | 11 | 0 | 0 |
| Fuori sequenza · percorsi e preferiti cloud | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | 56ab053911 | in conflitto | 14 | 0 | 1 | 0 |

La #685 è uscita dalla bozza dopo i 26 esiti positivi, inclusi i tre
verdetti W10.2. Sulla #686 GitHub ha saltato Prompt regression.
Invariato l’errore della #437 in
[Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493).
L’aggiornamento della tabella avvia una nuova CI della #688.
Nessuna PR unita.
