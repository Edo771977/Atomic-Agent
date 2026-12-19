# Notte 50 · Qualifica del backend di visione locale

Status: review
Owner: docs/reviews/

**Integrazione 1/3 non qualificata.** La [#643](https://github.com/Edo771977/Atomic-Agent/pull/643) resta in bozza. Sul daemon Linux le due immagini positive hanno restituito testo con più errori della [notte 48](upstream-import-2027-01-21.md). Il controllo del listener Windows ha fermato la richiesta prima dei pixel. Il comando resta scollegato, OCR predefinito. Nessuna modifica alla chat o a `vision.describe`.

Misure del 19 dicembre 2026, ora di Roma. Il nome continua la [sequenza richiesta](upstream-import-2027-01-22.md). **Eseguiti** `git fetch origin main` e `git merge-base --is-ancestor 01a64b4a0add6682115355604687898750b91735 origin/main` con esito 0. Aggiornato il ramo esistente della #643 con quella base (#644). Rapporto indipendente dalla stessa base.

## A.1 · Sicurezza

**Simulate**, prima del codice. Su main, copiando solo i test ed eseguendo `node node_modules/vitest/vitest.mjs run src/tools/os/media-text/vision`, quattro errori di raccolta per i moduli assenti. Sul ramo della #643 aggiornato, 13 fallimenti su 67. Un'ulteriore prova ha ottenuto `unavailable` con porta occupata dopo lo stop. Un'altra ha trovato la perdita del riconoscimento dello slot su verifica fallita prima dell'invio.

- **Trasporto.** Il server in memoria invia un 200 prima della richiesta su `/props`, `/slots` e `/v1/chat/completions`. Il client accettava il JSON anche con verifica negativa dopo 500 ms. Accettava anche una riga di stato spezzata fra prima e dopo l'invio. EOF dava un errore di rete. Ora i gestori sul socket precedono il parser, `sent` cambia solo al ritorno di `req.end` e un unico percorso può risolvere la promessa. Dati, fine o risposta prematuri distruggono la connessione con `identity`. Una risposta tardiva viene distrutta esplicitamente.
- **Processo.** A PID identico il vecchio codice restituiva l'orario del record sia con nascita diversa sia con lettura assente. Ora usa `readCoreProcessIdentityAsync`, con Get-Process, ps o campo 22 di /proc. Su Linux il Core registra l'ora a partire dall'uptime, mentre btime ha risoluzione di un secondo. Una differenza inferiore a un secondo è ammessa solo con stesso UUID di boot e stesso tick di avvio. Il controllo esistente del listener rimane obbligatorio. Un listener osservato senza sessione dà `identity`.
- **Limiti.** 16384 byte divisi per quattro byte stimati per token danno 4096 token massimi. È una stima per testo misto, dove un token può contenere più lettere o parte di un carattere. Restano vincolanti i byte reali, 16 KiB UTF-8 per il testo e altri 4096 byte per la busta JSON. Nessun recupero di testo troncato.
- **Proiettore.** **Eseguite** sonde su Core Linux e Windows e su b13494 Windows. `/props` restituisce `model_path` e `modalities.vision`, senza `mmproj_path`. Resta obbligatoria la registrazione del proiettore da parte di Core, con due verifiche SHA-256 su disco e confronto di un'eventuale indicazione del server. Non si verifica il contenuto della VRAM.

### Slot e corsa

**Eseguita** lettura del codice. [SlotManager](../../src/llm/slot-manager.ts) assegna −1 alla prima richiesta e dopo un ridimensionamento. Il server sceglie per somiglianza del prefisso, poi per uso meno recente. La sessione fissa l'ID restituito, anche per i tentativi successivi. Il [provider](../../src/llm/provider/llama-server/llama-server-provider.ts) delega al [client](../../src/llm/llama-server-client.ts) che invia `slot_id` e `id_slot` e normalmente `cache_prompt: true`. Il [gestore](../../src/local-llm/server/daemon-lifecycle.ts) imposta il parallelismo e può occupare il primo slot con la sonda di velocità. **Eseguita** osservazione di 83 token residui dopo quella sonda. Nel banco dedicato ho usato `throughputProbe: false`, senza cambiare la configurazione predefinita.

**Eseguita** POST di cancellazione sullo slot 0. HTTP 501 sui tre server sondati. Anche il [codice b13494](https://github.com/ggml-org/llama.cpp/blob/b13494/tools/server/server-context.cpp#L6304-L6333) richiede `--slot-save-path` prima di distinguere l'azione. Scartata la cancellazione. Abilitare il salvataggio su disco violerebbe il [piano](../plans/local-vision-2026-12-19.md). Il gestore standard passa KV turbo3 che b13494 rifiuta. Per la sola sonda di compatibilità ho sostituito turbo3 con f16 nel processo del banco, senza invii di immagini e senza modificare i file del gestore.

La visione sceglie due volte lo stesso slot inattivo, vuoto o riconosciuto. Registra in memoria dopo l'invio il processo, la generazione, lo slot e un seed casuale di richiesta al posto di 42. A temperatura zero la selezione è greedy. Confronta seed, limiti, temperatura e streaming nei parametri di /slots e fissa l'ID del task quando disponibile dopo la risposta. Alla mancata prova di rilascio restituisce comunque il risultato con il solo campo interno `cacheRetained: true`. I dati possono restare in memoria. Se cambia il client, un prefisso sconosciuto resta protetto e può servire un nuovo avvio dedicato. Il seed è un indizio, con possibile collisione, e non autentica il processo.

**Simulata** la corsa con una chat automatica che prende lo slot dopo la seconda istantanea. Il server simulato sovrascrive il prefisso. I due client ricevono ciascuno la propria risposta su socket distinti, la POST visiva non contiene testo di chat e usa `cache_prompt: false`. Questa prova dimostra l'isolamento nel caso simulato. Non esiste una prenotazione atomica fra client. **Non eseguita** una prova esaustiva degli intrecci fra richieste del server reale. Il rischio residuo è il ricalcolo del prefisso.

### Mutazioni e regressioni

**Simulate**, otto mutazioni indipendenti rilevate in una copia temporanea dei sorgenti. Nessuna modifica ai controlli degli altri moduli.

| Mutazione | Test rossi |
|---|---:|
| Trattare la richiesta come già inviata | 6 |
| Anticipare il flag prima di end | 1 |
| Togliere il controllo sui frammenti di dati | 2 |
| Usare la nascita del record | 2 |
| Eliminare il riuso dello slot riconosciuto | 1 |
| Registrare lo slot adiacente | 1 |
| Omettere il segnale di cache trattenuta | 5 |
| Ripristinare 16384 token | 4 |

Le mutazioni sul riuso e sull'ID dello slot sostituiscono quelle su erase, assente per il vincolo di avvio. **Eseguiti** su Linux con symlink e su Windows C: con alias 8.3 e D: con junction, 20/20 per ambiente con socket reali, directory annidate con spazi e record sintetico. Le prove host richiedono `ATOMIC_AGENT_VISION_E2E=1`. Nessun nuovo processo nella suite predefinita.

**Eseguita** diagnosi della CI precedente della #643. L'inventario rilevava 126 costruttori contro 125. Verificato il solo messaggio utente con PNG e prompt costante, aggiunta la sua impronta. Su Node 25.7 un'ulteriore scrittura vuota della POST faceva rispondere due volte il server simulato (`stream.push() after EOF`, 23 casi rossi sulla suite estesa). La fixture ignora solo le scritture di zero byte. **Simulate** le prove del backend e del provider, **eseguita** la verifica dell'inventario. 137/137 complessive sia con Node 25.7.0 sia con 26.13.1. Nessuna soglia, asserzione o quarantena modificata per assorbire fallimenti.

## A.2 · Qualifica reale

**Eseguita** sullo stesso Ryzen 9 7950X, RTX 4070 Ti SUPER, Windows nativo e Linux x64 in Docker senza rete, Node 26.13.1. Core 0.18.6 ha installato b10298-2.1.1 CUDA 13.3. Per tutte le inferenze solo il profilo 4 B e il proiettore della notte 48, già presenti e con entrambi i digest verificati. Contesto 8192, una o due posizioni, limite immagine del gestore 560 token, prompt mark invariato. Nessuna inferenza CPU. Stato temporaneo separato, avvio e arresto con il gestore del fork, scadenza per invio di 60 s. Il banco locale ha invocato direttamente il backend dietro la variabile di prova. Tempi mediani in ms dalla chiamata al risultato, incluse le verifiche di identità e file, esclusi avvio e scansione dei log. Alcune prove condividevano GPU e CPU.

| Caso | Linux GPU | Windows GPU |
|---|---|---|
| Foto p01 | Eseguita, 20/20 con testo, 3690,5 | Eseguita, 20/20 identity, 3033 |
| Layout two | Eseguita, 20/20 con testo, 3512 | Eseguita, 20/20 identity, 3033,5 |
| Bianco white | Eseguita, 20/20 empty, 3332,5 | Eseguita, 20/20 identity, 3031,5 |
| Due slot | Eseguita, chat 20/20 corretta, 14643,5. Visione 20/20 con testo, 5/20 esatte, 3264 | Non eseguita, verifica iniziale fallita |
| Unico slot con chat attiva | Eseguita, 20/20 busy, 1533. Chat corretta 20/20, 3878,5 | Non eseguita, stessa causa |
| Due invii sullo slot libero dopo riavvio | Eseguita, 20/20 coppie con testo, 3637,5 e 3722 | Non eseguita, stessa causa |
| Annullamento a 1 s su scan1 | Eseguita, 17/20 annullate, 3 già finite, 3976,5 sul totale | Non eseguita, nessuna POST |
| Invio successivo | Eseguita, 20/20 con testo, 3732,5 | Non eseguita, stessa causa |
| Listener estraneo sulla porta liberata | Eseguita, 20/20 identity, 14 | Eseguita, 20/20 identity, 3088,5 |
| Nuovo PID e nascita | Eseguita, 20/20 con testo, 3637,5 | Eseguita, 20/20 identity, 3033,5 |

Sul [CSV della notte 48](local-vision-2026-12-19-night48.csv), serie principale 4 B GPU con mark, p01 e two avevano entrambe WER e CER nulli. La stessa normalizzazione NFC, minuscole e gruppi alfanumerici dà su Linux in ogni giro **p01 WER 22,2% (2/9), CER 5,3% (3/57)** e **two WER 70% (7/10), CER 55,4% (31/56)**. Riferimento del corpus finale verificato, `refs.json` SHA-256 `beedbbb2587dd81e06f795d899b74f9ee423487ad59e38a9701b1b77654fa8bf`. Le ripetizioni misurano la stabilità di due ingressi. Build, cache KV, contesto e budget immagine differiscono dal banco. **Non eseguita** attribuzione causale. Il risultato è incompatibile con la qualifica richiesta.

A un solo slot la chat ha generato la sequenza di controllo vincolata per 512 token e ha potuto proseguire. Dopo ogni arresto il processo di prova si è messo in ascolto sulla stessa porta, pronto a rispondere immediatamente. Zero byte ricevuti. Senza record, il controllo della porta ha rifiutato il listener prima di connettersi. Il caso con connessione già accettata è **simulato** in A.1. Ogni avvio successivo ha cambiato PID e nascita. Il backend rilegge il record su ogni invocazione. La prima chiamata dopo il riavvio è anche la prima della coppia.

Per l'annullamento ho programmato l'interruzione a 1000 ms dall'avvio della POST. Su un solo slot, nei 17 casi raggiunti durante l'inferenza, mediana 1003 ms dalla POST, richiesta distrutta e nessun testo restituito. Gli altri tre hanno terminato prima del timer. Lo slot era inattivo al controllo 250 ms dopo il ritorno in tutti i 20 giri. Con due slot ho usato una chat sullo slot 0 (1536 token vincolati) e p04 sullo slot 1. La chat era attiva alla sonda e ancora in corso al ritorno della prima visione in 20/20 casi. La continuazione identica riporta 192 token di prefisso riusati in `timings.cache_n` in tutti i giri. La parola della foto coincide con il riferimento normalizzato solo 5 volte.

Nella stessa contesa, **eseguiti** 20/20 annullamenti su scan1, mediana 3973,5 ms dalla chiamata e 1003 ms dall'avvio della POST. In ogni caso richiesta distrutta, esito timeout senza testo. Slot inattivo dopo 250 ms in 19/20. Su p04 sono poi tornate 20/20 risposte con testo in 4325,5 ms, una sola esatta. La disponibilità è recuperata, la qualità resta insufficiente. I log Linux contengono 31 righe di annullamento per 37 interruzioni osservate dal client nelle due serie. Non si può dimostrare lo stop del calcolo in tutti i casi.

Su Windows la verifica del percorso eseguibile via PowerShell e CIM non ha fornito prova entro 3 s. Una misura indipendente della query ha richiesto 9,32 s. Il proprietario della porta, il percorso e la nascita coincidevano alla sonda diagnostica iniziale. Nessun aumento del timeout. Dopo il riavvio si osservano anche rifiuti immediati. **Non eseguite** le inferenze Windows, comprese le misure di accuratezza. Anche l'avvio separato a due slot ha dato `identity` su p04 in 3038 ms, prima di poter esercitare la contesa. La sonda di proprietà e cancellazione è separata dall'invio delle immagini.

### Log e limiti della prova

**Eseguita** a ogni invocazione la ricerca nello stato isolato, inclusi log del daemon, file di stato, eventuali log dell'agente e trace. Cercati sentinel testuali delle due immagini positive e frammenti della risposta quando disponibile, base64 dai caratteri 64–159 e porzioni del prompt, incluso il marcatore. Nessun riscontro nelle 240 chiamate Linux o nei controlli Windows. Tutte le 163 risposte Linux con esito positivo, compresi i vuoti, hanno segnalato cache potenzialmente trattenuta. Il controllo esclude pesi e binari. A livello predefinito `llama-server.log` registra selezione, ID di slot e task, statistiche della cache, tempi di prompt e generazione, token, riuso dei grafi, rilascio, troncamento e annullamento. Anche `core.log` è stato controllato. Nessuna modifica al logging. Su Windows la prova copre il rifiuto. Il banco diretto non esercita cronologia, sidecar o trace di una sessione utente. **Non eseguita** la qualifica end-to-end di tali superfici.

Le serie reali hanno accompagnato lo sviluppo. Dopo la serie iniziale ho corretto anche la classificazione della porta occupata senza sessione e il momento della registrazione dello slot, ora dopo l'invio. I casi della coppia e dell'annullamento a uno slot sono partiti prima di quest'ultimo affinamento. Ripetere l'intera matrice sul candidato finale prima di promuoverlo.

## B · Upstream

**Eseguiti** fetch reale e `npm run upstream:status`. Nessun nuovo commit rispetto a `50b410e4e6`. Nessun import.

## C · Consegna

Prima di collegare la visione occorre risolvere la verifica Windows entro il budget, ricondurre la qualità del profilo gestito a quella del banco, ripetere la matrice e chiarire il trattamento della cache residua. La notte 51 resta subordinata all'unione della #643. Poi consenso monouso, ammissione, riduzione senza tasselli, controllo OCR, motore esplicito, avvisi nella vista transitoria e allegato revocabile. Notte 52 per prove end-to-end, privacy e documentazione utente.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check su entrambi i rami, 659 diagnostiche note e zero nuove. Verifiche con `git merge-tree --write-tree` contro main e fra i rami senza conflitti. **Non eseguite** suite integrale locale e qualifica macOS. Nessun ramo di prova, nessuna PR impilata, nessun merge di PR.

Ordine proposto per la revisione e l'unione. I due rami hanno base main e possono essere valutati separatamente.

1. [#643](https://github.com/Edo771977/Atomic-Agent/pull/643), sicurezza, in bozza fino a qualifica completa. **Eseguita** verifica su `81205fa1c2` alle 18:10 di Roma. Dieci successi, 11 job in corso in [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50515009380), Prompt regression saltato dal workflow.
2. [#645](https://github.com/Edo771977/Atomic-Agent/pull/645), doc/test, aperta per revisione. **Eseguita** verifica su `40d98b130d` alle 18:10 di Roma. Due job attivi e 13 in coda in [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/50515499597), [LSP](https://github.com/Edo771977/Atomic-Agent/actions/runs/50515499603) in coda. Il push di questo aggiornamento avvia una [nuova CI](https://github.com/Edo771977/Atomic-Agent/pull/645/checks).

Fuori sequenza, [#437](https://github.com/Edo771977/Atomic-Agent/pull/437), livello non assegnato, ramo intatto. **Eseguita** verifica su `56ab053911`, 14 successi e [Windows core reliability rosso](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493).
