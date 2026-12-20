# Notte 55 · Permessi Linux e privacy della trascrizione locale

Status: review
Owner: docs/reviews/

**Proposta di chiudere il candidato 5 dopo la revisione delle #651 e #652.**
Nel perimetro deciso dal proprietario, la verifica dei permessi e la
matrice di privacy sono superate. Sui soli segni gli avvisi restano
visibili fino all’allegato. La foto breve richiede ancora riesame.
Resta documentato un annullamento Windows fallito durante l’uso
contemporaneo della GPU. La ripetizione dedicata è riuscita 20/20.

**Eseguito** il controllo iniziale il 20 dicembre 2026, ora di Roma.
Dopo `git fetch origin main`, la punta `69a3f0093c` corrisponde al merge
della #653. Verificata anche l’ascendenza. Il nome del rapporto continua
la [sequenza concordata](upstream-import-2027-01-27.md).

## A · Permessi Linux sulla #651

**Simulata** la regressione. Su main i dieci nuovi casi iniziali non
trovano ancora `checkPermissions`. Sulla #651 aggiornata, prima della
correzione, nove falliscono. Il caso con la sola libc Debian passa.
Il controllo include il rifiuto quando nessuna libreria è valida,
l’accettazione di un normale file 0664 in sottocartella con spazi e
il salto di file scrivibili, estranei a root o non regolari. Aggiunti
cinque casi senza FFI. Totale finale 15/15. **Simulate** le mutazioni
con nome senza percorso, primo percorso senza verifica e solo percorso
Debian, rispettivamente 9, 9 e 12 test rossi.

La #651 segue i collegamenti con `stat` e sceglie la prima libc regolare
di root senza permessi di scrittura per gruppo o altri. Prova nell’ordine
`/lib/x86_64-linux-gnu`, `/usr/lib/x86_64-linux-gnu`, `/lib64`, `/usr/lib64`
e `/usr/lib`, sempre con il nome `libc.so.6`. Nessuna ricerca tramite
ambiente. Senza una candidata valida conserva il dettaglio fisso
`cartella non protetta`. La persona può togliere la scrittura di gruppo
dai propri file o spostarli in una cartella privata.

**Eseguita** la verifica di Node 25.7.0. Senza flag,
`typeof process.getBuiltinModule("node:ffi")` restituisce `undefined`.
Con il flag si ottiene `node25: bad option: --experimental-ffi`.
Per questo, in assenza del modulo, si verifica anche `/usr/bin/getfacl`
con gli stessi criteri. L’invocazione usa argomenti separati, ambiente
limitato a `LC_ALL=C`, un secondo e 64 KiB. Passa solo una risposta
completa con le tre voci di base e senza avvisi. Nessuna installazione
automatica. L’assenza del lettore richiede una decisione della persona.

**Eseguita** su Fedora 43 x64 in Docker senza rete, utente 1000 con
gruppo primario privato e umask 002, la sonda
`ATOMIC_AGENT_VISION_E2E=1 node25 --import tsx scripts/vision-probe/permissions.mts`.
Prima della modifica, sia con Node 25.7.0 sia con Node 26.13.1,
il primo controllo della cartella 0775 terminava con questo errore.

```text
Refusal [Error]: identity
  reason: 'identity',
  detail: 'cartella non protetta'
```

Dopo la modifica, output della sonda con Node 25.7.0 senza flag

```text
20/20
```

**Eseguita** anche con Node 26.13.1 e FFI, 20/20 con avviso di funzione
sperimentale. Ammessi 0775 e 0664, rifiutati 0666, ACL di accesso e
ACL predefinita. **Eseguiti** con Node 26.13.1 e GPU cinque giri di
`p01` tramite il banco di prova del comando, limitato a questa immagine
con manifesto e confronto del testo invariati. Pesi 0664 in `~/llm/`
0775. Cinque richieste e cinque corrispondenze, 7843, 6688, 6618, 6276
e 6256 ms. Il primo manifesto locale è stato respinto per impronta
diversa prima di avviare il banco. Usata la copia verificata della
notte 48. **Non eseguite** prove su RHEL o Arch.

NVML invariata. Il controllo facoltativo della memoria video riguarda
il driver installato dall’host. Il primo file trovato nelle stesse cinque
cartelle potrebbe appartenere a una versione diversa da quella in uso.
Senza una misura univoca restano le verifiche di avvio native. La #651
non amplia i percorsi da cui si caricano librerie del driver.

### Windows e riproduzione sulla base

**Eseguiti** su Windows fuori sandbox i test mirati con
`ATOMIC_AGENT_VISION_E2E=1` e `ATOMIC_AGENT_VISION_SHORT_PATH=1`.
641 superati fra prove native e simulate, 303 casi facoltativi non
attivati. Fra i primi, **eseguiti** i 41 di `vision-host.test.ts`
su C: con alias 8.3, sottocartelle, spazi e giunzioni. **Eseguiti**
anche su D: con nomi ordinari, 41/41. **Non eseguita** la combinazione
D: e 8.3, già documentata nella notte 54.

Nella sandbox 42 errori identici sulla modifica e su main. Per riprodurre
su main con la sola variabile `ATOMIC_AGENT_VISION_E2E=1` usare
`node node_modules/vitest/vitest.mjs run src/tools/os/media-text/vision/vision-host.test.ts src/runtime/media-text-turn.test.ts`.
**Eseguiti** i 41 casi nativi falliti nella sandbox, 20 errori di permesso
sulle giunzioni, uno di identità della porta e 20 nella verifica dei
processi figli. **Simulata** la prova del turno con allegato che supera
15 s nella sandbox. Nessun cambiamento a limiti, asserzioni o test esistenti.

## B · Privacy e soli segni sulla #652

La decisione del 20 dicembre rende l’invio esplicito il confine della
visione. Prima dell’invio la vista e l’anteprima sono transitorie.
Dopo l’invio il testo allegato segue la normale chat, comprese le tracce
se attive. Il log di caricamento dei pesi del daemon della chat resta
fuori dal perimetro della visione.

**Eseguita** la matrice con `ATOMIC_AGENT_VISION_E2E=1` e
`TSX_DISABLE_CACHE=1`. Processo Node separato per ogni fase, stato
dedicato per ogni giro, GPU condivisa fra Fedora 43 e Windows nativo.
Linux include la #651. **Simulato** il provider della chat. Le immagini
di prova includono una figura sintetica di soli segni. Il banco verifica
le impronte prima di usarle.

### Matrice prima e dopo l’invio

**Eseguiti** 20 giri completi per sistema. Tempi mediani in millisecondi
dal caricamento dei moduli al termine del runtime, compresa l’ispezione.
Le richieste di chat sono **simulate** e vengono verificate in memoria.

| Fase | Esito per sistema | Fedora | Windows |
|---|---|---:|---:|
| Prima dell’invio, testo disponibile | 20/20 senza copie | 5359,5 | 8661 |
| Risposta vuota | 20/20 senza copie | 4936,5 | 5951,5 |
| Annullamento in inferenza | 20/20 senza copie | 4862,5 | 6081,5 |
| Riavvio dopo ciascuna delle tre fasi | 60/60 senza copie | 310,5 | 464,5 |
| Soli segni nella vista e nell’allegato | 20/20 con avvisi, zero lettere | 6144 | 9468 |
| Invio esplicito | 20/20 solo sessione, traccia del turno e richiesta | 5205 | 8606,5 |
| Riavvio dopo l’invio | 20/20 solo sessione e traccia del turno | 302,5 | 473,5 |

Nella prima serie Windows due giri completi erano riusciti. Il terzo
si è fermato sul controllo di annullamento senza testo, mentre era in
corso anche la serie Fedora sulla stessa GPU. La causa non è isolata.
**Eseguita** l’intera ripetizione Windows dopo la fine della serie Fedora,
senza variazioni a limiti o asserzioni. La tabella riporta questa serie.
La #652 è uscita dalla bozza dopo il controllo dei risultati di entrambi
i sistemi.

Il controllo cerca marcatori UTF-8 e UTF-16LE, campioni dei byte originali
e ricodificati e del relativo base64, chiavi effimere, istruzioni e percorsi
assoluti nello stato e nei temporanei dedicati. Verifica gli eventi anche
in memoria e ispeziona le tabelle di SQLite. Nel file della sessione possono
restare più copie serializzate dello stesso messaggio. Ogni occorrenza
grezza deve corrispondere al messaggio completo. Fra le righe attive è
ammesso solo il testo dell’utente nella sessione inviata.

La prima prova ha fermato l’invio perché contava un solo marcatore
nell’intero oggetto del provider simulato. **Eseguita** la diagnosi.
La stessa chiamata presenta il testo sia in `prompt` sia in `chat`.
Il banco verifica ciascuna rappresentazione e rifiuta copie nei metadati.
**Simulati** anche un turno diverso, un’altra sessione, fatti, campi
imprevisti, una copia aggiuntiva in memoria e avvisi mancanti in ciascuna
delle due viste. Nessuna modifica al tracciamento di produzione.

Per le foto brevi resta il riesame con OCR vuoto e meno di tre parole.
Il banco riconosce l’esatto esito di p04 e continua a conteggiare
l’omissione nel tasso di errore. **Non eseguita** una nuova misura
dell’intero corpus. Restano le misure della notte 54.

**Non eseguiti** i riavvii delle macchine, perché il contenitore usa
lo stesso host Windows e il riavvio interromperebbe le applicazioni.
**Non eseguita** la lettura di swap e paging per mancanza di accesso
dall’ambiente di prova. **Non eseguita** un’ispezione esaustiva di
cache native, dump, sidecar reale o file esterni alle cartelle dedicate.
Le verifiche riguardano i marcatori cercati.

**Simulata** la prima esecuzione dei test di privacy su main e sulla
#652 prima del nuovo modulo. Entrambe falliscono in importazione.
**Simulati** sul ramo aggiornato cinque casi unitari del banco e le
prove di consumo e interfaccia, 463/463. **Eseguita** sul risultato di
`git merge-tree` la suite combinata con i test dei permessi e dell’host.
550/550 su Windows, 530 su Fedora e 20 specifici di Windows non applicabili.
Il primo avvio di Vitest sul volume Linux in sola lettura non poteva
scrivere la propria cache. Ripetuto su copia privata delle dipendenze.

## C · Upstream

**Eseguiti** fetch reale e `npm run upstream:status`.
Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## Consegna

**Eseguito** il controllo della base con un secondo fetch. Le tre PR
puntano a main. I rami sono `night54/vision-security`,
`night54/vision-guide` e `night55/vision-report`. Nessun ramo di prova.
Per la base e le mutazioni è stata usata una copia senza ramo.
Nessuna PR unita.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sulle
tre modifiche. 659 diagnostiche note, zero nuove. **Eseguito** anche il
controllo dei tipi sulle sonde della #652. **Non eseguita** l’intera
suite locale del repository. **Eseguito** `git merge-tree --write-tree`
con main e fra ogni coppia senza conflitti.

| Ordine | PR e livello | Commit | CI GitHub |
|---|---|---|---|
| 1 | [#651](https://github.com/Edo771977/Atomic-Agent/pull/651) [sicurezza] | `d1ffa0ca0a` | 24 SUCCESS, 1 SKIPPED |
| 2 | [#652](https://github.com/Edo771977/Atomic-Agent/pull/652) [doc/test] | `913865e889` | 26 SUCCESS, 1 SKIPPED |
| 3 | [#654](https://github.com/Edo771977/Atomic-Agent/pull/654) [doc/test] | `e8248fee2b` | 16 QUEUED |
| Fuori sequenza | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) preesistente, invariata | `56ab053911` | 14 SUCCESS, 1 FAILURE su [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) |

**Eseguita** la lettura delle PR aperte alle 17:56:20 di Roma del
20 dicembre 2026. La tabella riguarda i commit indicati.
L’aggiornamento della tabella avvia una nuova serie di controlli sulla #654.
