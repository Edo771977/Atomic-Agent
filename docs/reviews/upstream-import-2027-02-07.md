# Notte 65 · Estrazione web interrompibile

Status: review
Owner: docs/reviews/

Rilievi del **24 dicembre 2026** sul PC Windows x64 del proprietario,
Node 26.13.1. Il nome continua la sequenza dei rapporti. **Eseguiti**
`git fetch origin main` e tre `git merge-base --is-ancestor`.
La base `b8b979f99d` include #680 (`29cbbad63e`), #683 (`6a03bb9a05`)
e #684 (`b8b979f99d`). Nessun nuovo candidato.

## A · [Worker di estrazione](https://github.com/Edo771977/Atomic-Agent/pull/685)

**Proposta da rivedere.** La pagina ha 45 s dall’ammissione al worker,
indipendenti da `timeoutMs` di rete. Defuddle ha i primi 30 s. Se non
finisce, Readability riparte in un altro worker nel tempo residuo.
Su Prelude 4.18 i circa 8 s della [Notte 64](upstream-import-2027-02-06.md)
e gli 8,32 s osservati sul build finale per Defuddle Markdown lasciano
circa 3,6 volte il tempo di riferimento prima del cambio di estrattore.
È un margine da convalidare anche su un PC più lento.

### Fattibilità prima della modifica

**Eseguiti** avvio, caricamento delle librerie, lettura normale con
Defuddle, parsing DuckDuckGo e interruzione su Windows nelle sei modalità.
**Simulati** i corpi. La sonda di fattibilità ha usato il codice di main
con un bundle in memoria dei parser, un ingresso dedicato e lo stesso
meccanismo di iniezione del SEA. La tabella misura in ms dalla chiamata
a `terminate()` alla risoluzione della promessa. Prima di ogni interruzione
il worker ha segnalato di essere pronto e non aveva restituito il risultato.
Attesa richiesta dopo il segnale di 10 ms sull’HTML e 600 ms sul Markdown.
Codice di uscita 1 in tutte le 30 interruzioni. Una misura per cella.

| Modalità | 80.000 attributi | 20.000 attributi | `*a_` × 20.000 | `[](` × 20.000 | Regex dei link |
| --- | ---: | ---: | ---: | ---: | ---: |
| TypeScript con tsx | 3,07 | 2,79 | 1,77 | 1,79 | 1,41 |
| Vitest | 1,72 | 1,51 | 1,16 | 1,26 | 1,75 |
| Build, cartella dist | 1,79 | 2,47 | 1,52 | 1,86 | 1,10 |
| Archivio npm estratto | 5,21 | 2,59 | 1,92 | 1,34 | 1,75 |
| Bundle ESM | 1,63 | 1,44 | 1,45 | 1,38 | 1,08 |
| Eseguibile SEA | 1,54 | 2,11 | 1,58 | 1,18 | 1,15 |

**Eseguita** anche la verifica del codice compilato della PR con
`npm run build` e `npm pack --ignore-scripts`. Defuddle e un link
corretti, Stop in 6,10 e 5,41 ms rispettivamente. Il sorgente usa il
caricatore TypeScript nativo dentro il worker. Il pacchetto contiene
il modulo compilato. Il SEA incorpora il codice del worker nel bundle
ESM. Nessun file JS esterno necessario al worker del SEA.

### Casi lunghi e lavoro del thread principale

**Simulati** i corpi della revisione. **Eseguiti** i parser nello stesso
tipo di SEA di misura su Windows. Prima si chiama direttamente il parser,
dopo si aspetta il worker, avvio e terminazione inclusi. Timer del padre
a 2 ms con campione finale. Millisecondi, una lettura per caso, anche
con altri controlli in corso. Le colonne Linux sono i dati forniti in
revisione, **non eseguite** qui. Il confronto tra host non isola
l’effetto della versione di Node.

| Corpo | Linux prima #680 | Linux dopo #680 | Windows diretto | Windows worker | Intervallo massimo del timer |
| --- | ---: | ---: | ---: | ---: | ---: |
| HTML, 80.000 attributi | >25.000 | >25.000 | 248 | 337 | 17 |
| HTML, 20.000 attributi | circa 9.000 | circa 8.000 | 82 | 183 | 16 |
| Markdown in testo, `*a_` × 20.000 | >25.000 | >25.000 | 39.741 | 41.342 | 17 |
| Markdown in testo, `[](` × 20.000 | circa 7.000 | circa 7.000 | 2.024 | 1.763 | 17 |
| Link dello stesso Markdown | circa 4.000 | circa 4.000 | 2.514 | 2.272 | 17 |

HTML con un solo paragrafo, attributi numerati da zero del tipo
`a0=x` e testo visibile, 708.904 e 168.904 byte rispettivamente.
Markdown da 60.000 byte. Per isolare la regex con il worker si richiede
Markdown invariato e si estraggono i link. Il caso da 41 s è finito
prima della scadenza. La prima prova che si aspettava un avviso su quel
corpo è quindi fallita. La scadenza è rimasta invariata.

**Simulati** tre altri ingressi al limite. Nel SEA il controllo delle
pagine di protezione su 2.000.000 di caratteri ha impiegato 0,45 ms
e la lettura di 512 KiB di regole robots 15,54 ms. Restano sul thread
principale. Un `<loc>` senza chiusura seguito da spazi fino a 2.000.000
di byte e il confronto di una regola robots con 30 gruppi `*a` e suffisso
assente su 512 KiB erano ancora in corso dopo 600 ms. Interrotti in
1,33 e 1,23 ms. Perciò il worker esegue il parsing delle sitemap e
i confronti robots anche sui reindirizzamenti. In mancanza di un esito
completo non si visita la destinazione e si propone la verifica umana.

### Risultato, risorse e prove Windows

Il runtime ammette due worker simultanei con coda annullabile. Ogni
lavoro parte in un nuovo isolato con ambiente e argomenti di avvio
vuoti, limiti V8 di 384 MiB per la vecchia generazione, 32 MiB per la
giovane e 4 MiB di stack. Questi limiti non coprono l’intero RSS.
Defuddle rimane offline. I parser non ricevono configurazione o trasporto.
Nessun worker in attesa tra due letture. La chiusura annulla anche la coda.

Un tokenizer senza DOM prepara fino a 16.384 caratteri visibili dal
primo milione di caratteri prima dell’analisi. Se il lavoro si interrompe,
il padre usa l’estratto già ricevuto con un avviso. Se manca, propone una
pagina più piccola o un estratto fornito dalla persona. Il crawl conserva
l’articolo già ottenuto quando scadono solo i link e segnala le omissioni.
DuckDuckGo segnala l’analisi incompleta anche se un altro provider ha
risposto con zero risultati. Stop scarta i risultati tardivi.

**Eseguiti** server HTTP su loopback, SEA Windows con ingresso dedicato,
strumento fetch, worker, AbortController, shutdown e attesa della chiusura
del processo. **Simulati** le pagine, il collegamento al server tramite
l’adattatore di trasporto al posto di curl, il DNS e gli altri servizi
del runtime. Nessuna deroga al filtro degli indirizzi del prodotto.
La serie conclusiva usa `*a_` × 100.000 dopo una riga di testo visibile.
Il comando parte 80 ms dopo l’arrivo dell’estratto.

| Prova | Esito |
| --- | --- |
| Pagina normale | 164 ms |
| Stop durante la pagina ostile | 20/20, da 2,91 a 4,10 ms al ritorno dello strumento |
| Shutdown durante la pagina ostile | 20/20, da 18,31 a 24,47 ms fino alla chiusura osservata dal padre |
| Scadenza e pagina normale successiva | 45.153 ms complessivi, testo ridotto e avviso, seconda pagina corretta |
| Sei richieste simultanee sullo stesso gestore | 427 ms, sei risposte distinte corrette |

Nessun PID del SEA ancora attivo dopo la chiusura. **Simulato** il
carico di Fusion. **Eseguito** separatamente l’esaurimento dell’heap di
un thread con allocazioni controllate sul build, 20/20 ripetizioni. Ricevuto
`ERR_WORKER_OUT_OF_MEMORY`, avviso senza dettagli interni e lavoro
successivo accettato. **Simulati** stack esaurito, eccezione, uscita
spontanea, scadenze HTML e Markdown, Defuddle interrotto, coda e pagina
centrale del crawl con test controllati. Il sentinel di ambiente e
configurazione non è passato al thread di prova né al risultato.

### Costo e parità

**Eseguite** quattro letture Readability Markdown per percorso nello
stesso SEA di misura. Prima la chiamata diretta, poi il worker. Piccola
**simulata** con un articolo da circa 3 KB, grande la copia reale di Node
fs da 1.129.918 caratteri. Dopo la prima si usa la mediana delle altre tre.
RSS del processo in MiB prima, massimo osservato durante e 150 ms dopo
la prima lettura con worker, campionamento a 5 ms.

| Pagina | Prima diretta → worker, ms | Successive, ms | RSS prima → massimo → dopo | RSS dopo la quarta |
| --- | ---: | ---: | ---: | ---: |
| Piccola | 11 → 117 (+106) | 2 → 108 (+106) | 60 → 83 → 75 | 76 |
| Node fs | 1.493 → 1.386 (−107) | 1.433 → 1.387 (−46) | 364 → 458 → 380 | 375 |

Le letture dirette hanno già scaldato il processo. Le differenze negative
non dimostrano un’accelerazione. Il costo sulla pagina piccola è ripetuto,
ma l’isolato monouso evita stato condiviso e libera la maggior parte
del picco sulla grande. Nessun cambiamento ai limiti della #680. Un libro
da 5.000 paragrafi fratelli supera ancora i 12 milioni di coppie. Prima
di allargare quel limite serve una misura specifica con più letture insieme.

**Eseguiti** dieci avvii per versione del SEA CLI con `--help` alternando
l’ordine. Mediane di 1.223 ms su main e 1.157 ms sulla PR. Il worker nasce
alla prima richiesta. Bundle ESM da 18.070.642 a 18.727.724 byte,
eseguibile locale non firmato da 118.301.696 a 118.959.104 (+657.408 byte).

**Eseguito** il confronto sugli stessi byte delle 24 copie reali elencate
nella Notte 64. **Simulate** le quattro fixture di quella notte con
1.100 span, 1.100 righe, script tagliato e 20.000 elementi distribuiti.
Coincidono 28/28 digest della serializzazione di testo diretto, link
ordinati e nofollow, testo e Markdown di entrambi gli estrattori, titoli,
estrattori e avvisi. **Eseguito** di nuovo sul modulo compilato di
`9a1d9021b7`, 28/28 anche sul build finale. Nessuna attesa esistente modificata.

### Verifiche e lacune

- **Eseguiti** i test su main prima del codice. Tre fallimenti di comportamento e otto per il modulo assente. **Eseguita** la controprova aggiornata su main con tutti i 15 nuovi casi rossi. La prima suite sulla modifica ha rilevato un annullamento del trasporto robots assorbito dal crawl. Corretto mantenendo il test originale.
- **Eseguita** la suite Windows con `ATOMIC_AGENT_WEB_WORKER_TEST=1` e `node node_modules/vitest/vitest.mjs run src/tools/os/web/ src/tools/os/web-search/ src/tools/os/read-document/ scripts/windows-sea.test.ts src/runtime/composition/runtime-lifecycle.test.ts`. Superati 942 test in 110 file. I due file con i nuovi test sono passati in 20 ripetizioni. **Simulati** i trasporti nelle suite.
- **Eseguiti** su A e C lint, imports:check, typecheck:tests senza errori nuovi e docs:check. **Eseguiti** su A anche il controllo dei tipi degli script e la build. Nessuna dipendenza di produzione aggiunta. Nessuna modifica alle regole dei percorsi o ai test instabili.
- **Non eseguiti** il comando Stop dalla UI e l’uscita dal prodotto completo con cronometro della #681, l’inventario dei processi discendenti del prodotto completo, una sessione Fusion reale e il controllo del sentinel su tutti i payload del sidecar, trace, cronologia e log. **Non eseguita** la misura del runtime completo a riposo separata dal banco di estrazione. Il confronto di avvio misura la CLI e non una sessione con modello. **Eseguite** 20 letture corrette per ciascuna variante del percorso del worker compilato in sottocartelle con spazi, nome 8.3 e unità Z temporanea con `subst`. Il collegamento era una junction. **Non eseguita** la prova con symlink nativo perché Windows non ne ha consentito la creazione.
- A resta in bozza fino al completamento delle prove mancanti e alla CI verde. Nessun ramo di prova pubblicato.

## B · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`. Nessun import.

## C · Ordine di unione e CI GitHub

**Eseguita** la lettura su GitHub il 24 dicembre 2026 alle 09:17 CET.
A e C partono entrambe da main. Nessuna PR impilata. **Eseguito** `git merge-tree --write-tree` tra main e ciascun ramo e tra A e C, senza conflitti.

| Ordine e livello | PR | Commit | Stato | Verdi | In attesa | Errori | Saltati |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 · A [sicurezza] | [#685](https://github.com/Edo771977/Atomic-Agent/pull/685) | 9a1d9021b7 | bozza | 12 | 11 | 0 | 0 |
| 2 · C [doc/test] | [#686](https://github.com/Edo771977/Atomic-Agent/pull/686) | 5a806e51c2 | aperta | 0 | 18 | 0 | 0 |
| Fuori Notte 65 | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | 56ab053911 | aperta, in conflitto | 14 | 0 | 1 | 0 |

La #437 ha un errore in [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493).
Il suo ramo è rimasto invariato. Per la #685 gli undici job in attesa
erano in esecuzione. Per la #686 i diciotto erano in coda. La tabella
fotografa il primo push di C. Il commit di aggiornamento del rapporto
avvia nuovi controlli.
