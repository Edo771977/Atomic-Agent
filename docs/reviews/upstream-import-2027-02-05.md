# Notte 63 · Estrazione web e uscita durante l’avvio di Chromium

Status: review
Owner: docs/reviews/

Rilievi del **23 dicembre 2026**. Il nome continua la sequenza dei rapporti.
**Eseguiti** fetch di origin e verifica di discendenza su `6b6ed9a584`.
Contiene #676, #673, #677 e #679. Sul fork la #678 era aperta in bozza su
`night62-macos`, a `9d4bea735e`. Nessun nuovo candidato.

## A · Lavoro sul thread di estrazione

**Simulata** la risposta di rete. **Eseguiti** su Windows, Node 26.13.1, i parser
di produzione in un processo terminabile per ogni cella. Confronto di main con
[la modifica web](https://github.com/Edo771977/Atomic-Agent/pull/680).
Il tempo parte dopo gli import comuni, prima del controllo della risposta.
Fetch usa `extractWebContentAsync`, crawl la coppia sincrona
`extractWebContent` e `extractPageLinks`, DuckDuckGo il parser del provider.
Import dinamico di Defuddle compreso. Nessun tempo di rete. Un intervallo di
1 ms e una lettura finale misurano il massimo ritardo del thread del processo.
I worker non fanno parte del prodotto.

### Tempi e risultati

Millisecondi arrotondati, **durata/ritardo** prima → dopo. `T` indica
interruzione del padre a 5 s nella fase estrazione, senza un campione finale
del timer. `R` indica RangeError, `OK` un ritorno normale e `0` zero risultati.
Dopo, `P` indica testo limitato con avviso, `L` testo con avviso e link
non analizzati, `S` segnalazione al gestore dei provider e `C` testo dal
convertitore diretto, che restituisce una stringa. Il controllo DuckDuckGo su
HTML privo di risultati serve a distinguere una risposta vuota da una saltata.

| Pagina | Percorso | Prima | Dopo |
| --- | --- | --- | --- |
| 500 div | Readability testo | 1368/1367 OK | 3/2 P |
| 500 div | Readability Markdown | 1402/1402 OK | 2/2 P |
| 500 div | Defuddle testo | 2678/2677 OK | 2/1 P |
| 500 div | Defuddle Markdown | 2543/2542 OK | 2/1 P |
| 500 div | Crawl testo e link | 1462/1461 OK | 3/2 L |
| 500 div | DuckDuckGo | 4/3 0 | 1/0 S |
| 500 div | HTML diretto | 7/6 OK | 2/1 C |
| 500 div | text/markdown → testo | 11/10 OK | 3/2 P |
| 2000 div | Readability testo | T | 5/4 P |
| 2000 div | Readability Markdown | T | 5/4 P |
| 2000 div | Defuddle testo | T | 4/3 P |
| 2000 div | Defuddle Markdown | T | 6/5 P |
| 2000 div | Crawl testo e link | T | 4/3 L |
| 2000 div | DuckDuckGo | 8/7 0 | 1/0 S |
| 2000 div | HTML diretto | 11/10 R | 4/3 C |
| 2000 div | text/markdown → testo | 15/14 R | 4/3 P |
| 5000 div | Readability testo | T | 6/5 P |
| 5000 div | Readability Markdown | T | 6/5 P |
| 5000 div | Defuddle testo | T | 6/5 P |
| 5000 div | Defuddle Markdown | T | 6/5 P |
| 5000 div | Crawl testo e link | T | 7/6 L |
| 5000 div | DuckDuckGo | 12/11 0 | 1/0 S |
| 5000 div | HTML diretto | 15/14 R | 6/5 C |
| 5000 div | text/markdown → testo | 19/18 R | 7/6 P |
| 20000 div | Readability testo | T | 8/8 P |
| 20000 div | Readability Markdown | T | 8/7 P |
| 20000 div | Defuddle testo | T | 8/7 P |
| 20000 div | Defuddle Markdown | T | 8/8 P |
| 20000 div | Crawl testo e link | T | 9/8 L |
| 20000 div | DuckDuckGo | 65/64 0 | 1/0 S |
| 20000 div | HTML diretto | 58/57 R | 9/8 C |
| 20000 div | text/markdown → testo | 60/59 R | 14/13 P |
| 40.000 paragrafi | Readability testo | 365/364 OK | 20/19 P |
| 40.000 paragrafi | Readability Markdown | 1708/1707 OK | 20/19 P |
| 40.000 paragrafi | Defuddle testo | 1706/1705 OK | 17/16 P |
| 40.000 paragrafi | Defuddle Markdown | 2971/2970 OK | 19/19 P |
| 40.000 paragrafi | Crawl testo e link | 487/486 OK | 18/17 L |
| 40.000 paragrafi | DuckDuckGo | 59/58 0 | 3/2 S |
| 40.000 paragrafi | HTML diretto | 80/79 OK | 18/17 C |
| 40.000 paragrafi | text/markdown → testo | 79/78 OK | 18/17 P |
| 40.000 script | Readability testo | 9/8 OK | 6/5 P |
| 40.000 script | Readability Markdown | 10/9 OK | 7/6 P |
| 40.000 script | Defuddle testo | 114/113 OK | 6/5 P |
| 40.000 script | Defuddle Markdown | 109/108 OK | 5/5 P |
| 40.000 script | Crawl testo e link | 9/8 OK | 7/6 L |
| 40.000 script | DuckDuckGo | 4/3 0 | 3/2 S |
| 40.000 script | HTML diretto | 7/6 OK | 6/5 C |
| 40.000 script | text/markdown → testo | 10/9 OK | 6/5 P |
| 40.000 style | Readability testo | 7/6 OK | 5/5 P |
| 40.000 style | Readability Markdown | 10/9 OK | 6/5 P |
| 40.000 style | Defuddle testo | 100/99 OK | 5/4 P |
| 40.000 style | Defuddle Markdown | 109/108 OK | 6/5 P |
| 40.000 style | Crawl testo e link | 10/9 OK | 8/7 L |
| 40.000 style | DuckDuckGo | 4/3 0 | 3/2 S |
| 40.000 style | HTML diretto | 7/6 OK | 6/5 C |
| 40.000 style | text/markdown → testo | 9/9 OK | 6/5 P |
| 5.000 citazioni | text/markdown → testo | 32/31 R | 1/0 P |
| 5.000 citazioni | Crawl testo e link | 31/30 R | 1/0 L |
| 5.000 voci elenco | text/markdown → testo | 255/254 R | 1/0 P |
| 5.000 voci elenco | Crawl testo e link | 238/237 R | 2/1 L |

Ogni corpo HTML include testo e un link. Per la profondità sono dentro i div,
per gli altri casi prima della sequenza ripetuta. Markdown usa ripetizioni
di `> ` o `- ` seguite da testo. I casi rientrano perfino nel limite più
piccolo, 1.000.000 byte per la ricerca, contro 2.000.000 per fetch e crawl.

**Simulati** Stop con AbortController e scadenza con AbortSignal.timeout,
entrambi programmati a 10 ms. Al ritorno nessuno dei due era scattato nei
casi completati. A 500 livelli con Defuddle testo il callback di Stop è
arrivato dopo 2.678 ms. Nei 15 casi interrotti a 5 s manca la lettura finale.
La cancellazione non può interrompere JavaScript sincrono. **Non eseguita**
la pressione fisica di Stop. Nei casi completati dopo la modifica il massimo
è 20 ms di durata e 19 ms di ritardo, senza esaurimenti dello stack.

**Simulata** l’attribuzione con chiamate isolate. A 500 livelli parseHTML
impiega 3 ms, Readability.parse su DOM pronto 1.458 ms e Defuddle in
Markdown 2.776 ms. Con 40.000 paragrafi le tre misure sono 88, 392 e
3.093 ms, Turndown da solo 1.313 ms. Marked fallisce prima di convertire
le citazioni e gli elenchi in 35 e 255 ms. La conversione HTML diretta
esaurisce lo stack già a 2.000 livelli. Sui soli script non chiusi
la vecchia coppia di regex cresce da 544 a 2.169 ms fra 20.000 e 40.000,
la scansione nuova arrotonda a zero in entrambi i casi. La pagina con testo
iniziale passava già per Readability senza arrivare a quelle regex.

### Scelta dei limiti e pagine normali

Il limite di 2.048 del lettore di file non basta per il costo del calcolo
degli articoli. Scelti **96 livelli, 16.000 elementi, 1.024 fratelli**.
Sono sopra i massimi osservati di 36, 10.100 e 573 e sotto i casi problematici.
Prima di Marked si contano anche le catene di citazioni ed elenchi, la
larghezza del prefisso (192) e i marcatori (16.000). Secondo controllo
sull’HTML prodotto. Due prove simulate aggiuntive hanno mostrato
che i soli marcatori occupavano l’inizio dell’estratto. Ora il testo
compare subito anche con 990.000 marcatori su 1.980.008 byte. Prova
simulata supplementare sulla punta, citazioni 39/38 ms e 57/56 ms con
crawl, elenco 43/42 ms e 71/70 ms con crawl. Script e style non terminati fanno evitare il DOM.
Si riusa `readBoundedHtmlText` con 500.000 caratteri prima dei limiti di
output dello strumento. Nessuna modifica a read-document. Non è un limite
di tempo universale. Nessun worker proposto per i casi misurati.

**Eseguito** il confronto sugli stessi byte delle pagine pubbliche.
W3C è la copia della Notte 62 con SHA-256
`5d3b3f7e1fcc562dcec1a01ad2c5651e9f0bac294b255a75352e9df202604e6d`.
Le altre cinque sono state scaricate il giorno dei rilievi. Il digest
per pagina copre testo diretto, link ordinati e le quattro risposte complete
dei due estrattori, inclusi titolo ed estrattore. Tutti identici prima e
dopo. Nessuna riduzione.

| Pagina | Byte | Profondità | Elementi | Fratelli max | SHA-256 del confronto |
| --- | ---: | ---: | ---: | ---: | --- |
| [W3C Selectors 4](https://www.w3.org/TR/selectors-4/) | 978757 | 36 | 10100 | 573 | `17fa86b01d64f62c737534b502453a9948ab5a3f3afc8595ce20b3239fc7e9d8` |
| [Articolo](https://www.paulgraham.com/essay.html) | 38145 | 16 | 347 | 190 | `1d0914286cbd6e75c9e39e55129872d8e35bbfe8730b82d8d8efe87a67c43f1f` |
| [Documentazione](https://docs.python.org/3/library/pathlib.html) | 271233 | 17 | 6349 | 82 | `b74f62d95238eb945684dd6666e311543b149e97ca459e21b07b140dfb805b08` |
| [Forum con risposte](https://news.ycombinator.com/item?id=8863) | 99825 | 16 | 2187 | 71 | `898e615fdc721230ea947399aeae52f217165cb8555c2fea3b9828c00f150f2a` |
| [Tabella IANA](https://www.iana.org/assignments/http-fields/http-fields.xhtml) | 59910 | 14 | 2099 | 264 | `72318e8f306dc38b14b5a99cccf20a5d18627d57ef4d7887d2aee412e892986b` |
| [Catalogo di prova](https://books.toscrape.com/) | 51294 | 14 | 541 | 50 | `799e04e6738dfcb9510e01e2d7baa6274de3b370eea0a6999f5143aff4d11429` |

**Simulati** dieci fallimenti su undici prima del codice. Il caso ordinario
passava. **Eseguita** la suite web, web-search e read-document con le attese
esistenti. 878 test su main e 891 sulla punta, tutti superati. I 13 nuovi
casi usano fixture, compresi i confini esatti e il sentinel nascosto.

**Simulata** anche la consegna di una risposta HTML con 20.000 livelli
attraverso gli strumenti fetch e crawl con trasporto sostituito. Entrambi
restituiscono stato ok, testo e avviso nella sintesi compressa. Crawl segnala
anche i link non letti. Sentinel nello script assente dai due risultati.

## B · Attesa finale

[La modifica browser](https://github.com/Edo771977/Atomic-Agent/pull/681)
concede **500 ms** all’avvio. Nel budget desktop di 4 s rimangono 3 s
per Chromium e 500 ms per le altre fasi. Il tempo complessivo dipende anche
da queste fasi. Una chiusura normale può diventare finale durante l’attesa.
La registrazione del processo precede la prima verifica CDP. La chiusura
interrompe anche il polling e i socket aperti dalla singola chiamata a
Playwright. Una risposta tardiva non pubblica un contesto. Nel Chrome
personale si chiude soltanto la connessione.

**Simulati** gli avvii sospesi. Sei fallimenti su main e due controlli
verdi di riapertura visibile e contesto disconnesso. Entrambi chiamano
shutdown dopo ensureReady, fuori dall’avvio. Il recupero interno usa
closeSession. Sulla punta 69 test mirati verdi, compresi cambio offline,
sovrapposizione, arrivo tardivo o rifiuto della promessa e singolo rilascio
degli handle. Nessun rifiuto non gestito osservato.

**Eseguiti** processi Windows distinti, bootstrap, quattro frontend,
ciclo di vita e arresto reali. **Simulati** collegamento che non risponde,
terminale della TUI e consegna dell’evento SIGTERM a TUI e serve. Per run
si invia `/quit`, per il sidecar `start_session` e `shutdown` su NDJSON.
Stato e progetto temporanei. Un riferimento attivo rappresenta l’operazione
in sospeso fino al ritorno di shutdown. Tempi in ms dall’ingresso in shutdown.
Un trattino indica che non è tornato. Il padre interrompe dopo 6,5 s,
il watchdog di run interviene prima.

| Interfaccia | Chrome | Ritorno main | Uscita main | Ritorno B | Uscita B |
| --- | --- | ---: | ---: | ---: | ---: |
| tui | agente | — | 6526 interrotto | 605 | 631 |
| tui | persona | — | 6529 interrotto | 535 | 572 |
| run | agente | — | 5030 | 822 | 852 |
| run | persona | — | 5030 | 522 | 549 |
| serve | agente | — | 6535 interrotto | 635 | 659 |
| serve | persona | — | 6540 interrotto | 824 | 857 |
| sidecar | agente | — | 6532 interrotto | 824 | 858 |
| sidecar | persona | — | 6529 interrotto | 538 | 577 |

**Simulata** anche la sola fase di uscita con risorse sostituite e lifecycle reale.
Ritorno 503–516 ms, uscita 524–537 ms. Il primo banco TUI completo aveva
un errore di configurazione JSX. Le righe sopra usano il caricamento corretto.

**Eseguita** una prova separata su socket reali con endpoint CDP locale
**simulato** senza risposta. Su main nessun ritorno entro 4,5 s. Con la
sola attesa limitata il ritorno avveniva in 504–515 ms ma entrambi i
processi rimanevano vivi. Con la chiusura dei socket, ritorno in 1 ms e
uscita in 14 ms per il collegamento personale e 15 ms per quello dell’agente.

**Eseguite** con `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` tutte le 20 iterazioni
Windows su profili temporanei con spazi e sottocartelle. Chromium dell’agente
fermato durante l’avvio, nessuna identità PID e nascita campionata ancora
attiva. Il Job Object conferma il drenaggio. Il browser esterno di prova
mantiene la pagina dopo il distacco tardivo, con ritardo **simulato** sulla
consegna della connessione reale. Altre 20 prove di rilascio del socket
bloccato con una seconda connessione di controllo utilizzabile. 40/40.

**Eseguita** la suite browser e lifecycle su Windows. Nella prima esecuzione
1.139 test passati, due fallimenti e 76 esclusi dalla configurazione o dai
requisiti di piattaforma. Riproduzione con
`node node_modules/vitest/vitest.mjs run src/tools/browser/browser-request-guard.test.ts src/tools/browser/stop-launched-browser.test.ts`
su entrambe le versioni. 29/30 su ciascuna. Lo stesso fallimento alla riga
73 di stop-launched-browser riguarda il ChildProcess della fixture ancora
privo di exitCode e signalCode dopo taskkill. Il timeout iniziale di 15 s
su Windows 8.3 e unità diversa da C non si è ripetuto. 1.679 ms su main,
1.701 ms sulla punta. Nessun cambio a soglie, attese o test preesistenti.

## C · Chromium su macOS

**Eseguito** il merge di main in [#678](https://github.com/Edo771977/Atomic-Agent/pull/678)
con `b041e36b8d`, sopra `9d4bea735e` senza riscrivere la storia.
Il supervisore tiene un canale aperto con il processo padre. Quando il
padre sparisce, la chiusura del canale ferma il gruppo privato, anche in
assenza dello shutdown. Attesa della sola radice del browser per l’uscita
spontanea. Un controllo del permesso di esecuzione recupera i casi ENOENT
ed EACCES prima di lanciare la shell. Nessuna ricerca per nome o
terminazione di Chromium attraverso un PID.

**Simulati** tre test rossi su #678 dopo il merge e prima del codice.
Sulla punta 21 test mirati verdi. **Eseguiti** su macos-latest, Node
26.15.1 e Chrome di sistema i confronti seguenti. La revisione del
prodotto è `edde367060`. Il [banco dei processi](https://github.com/Edo771977/Atomic-Agent/commit/5f6d18cec6776cca7287942b667a17ace04a242d)
e il [banco del terminale](https://github.com/Edo771977/Atomic-Agent/commit/e6ee4af56e)
sono temporanei. Permessi contents read senza persistenza delle credenziali.
Rimossi dal diff con `a13865500c`. Nessun ramo di prova aggiuntivo.

### Uscita e riapertura

**Eseguiti** [20 giri per caso e per versione](https://github.com/Edo771977/Atomic-Agent/actions/runs/51376017776/job/158733077512).
Agente di prova con backend reale e profilo temporaneo. Segnali INT e
HUP al gruppo isolato del banco, TERM e KILL al solo processo agente.
Censimento a 10 s. Le colonne indicano giri con radice presente e
numero totale di identità vive, radice compresa.

| Segnale | main | #678 |
| --- | ---: | ---: |
| SIGINT | 0/20 · 0 | 0/20 · 0 |
| SIGHUP | 0/20 · 0 | 0/20 · 0 |
| SIGTERM | 20/20 · 220 | 0/20 · 0 |
| SIGKILL | 20/20 · 220 | 0/20 · 0 |

Il comando CDP Browser.close sul solo browser della fixture genera
la disconnessione. Alla chiamata successiva 20/20 riaperture con nuova
connessione per versione. Anche ENOENT ed EACCES riconosciuti 20/20
ciascuno su entrambi i rami. **Non eseguita** la chiusura manuale di
una finestra personale.

**Eseguito** il controllo separato della TUI reale in uno
[pseudo-terminale](https://github.com/Edo771977/Atomic-Agent/actions/runs/51381601756).
**Simulato** l’input da tastiera. Con i due Ctrl+C previsti dalla TUI
entrambi i rami hanno restituito codice zero 20/20 volte. Da primo tasto
a uscita 357–537 ms su main, 388–632 ms sulla #678. Nessuna identità
ancora attiva a 10 s. Alla chiusura del terminale con SIGHUP, 20/20 uscite con
codice zero per ramo e zero superstiti a 10 s. Intervalli 47–192 ms su
main e 71–175 ms sulla #678.
Il test del figlio non cooperativo, con e senza radice resistente a TERM,
ha superato 40/40 giri, incluso il symlink con spazi. **Eseguiti** processi
e segnali, **simulati** helper e server CDP.

**Lacune del banco**. Il primo giro di misura HUP è stato interrotto dalla
rimozione concorrente del profilo temporaneo. Il traceback ha indicato il
percorso temporaneo del runner. Nella ripetizione i profili restano
separati fino alla pulizia automatica del runner. La prima estrazione
testuale del risultato degli helper è fallita e un tentativo intermedio
è terminato con codice 2 per lo script del workflow. Gli esiti sopra
usano la ripetizione con conteggi JSON. Nessuno dei tentativi incompleti
entra nei denominatori.

### Matrice completa

**Eseguite** 1, 3 e 5 serie simultanee di 20 giri per processo con
[check](https://github.com/Edo771977/Atomic-Agent/actions/runs/51376017776/job/158733077945),
[text](https://github.com/Edo771977/Atomic-Agent/actions/runs/51376017776/job/158733078162)
e [value](https://github.com/Edo771977/Atomic-Agent/actions/runs/51376017776/job/158733077924).
Ogni modalità ha usato lo stesso runner per i due rami. Prima main a una
e cinque serie, prima la modifica a tre. **Simulati** pagina, interazione
e approvazione. Nella suite esistente si seleziona `live check true round `,
`live check text-visible round ` o `live check value-ok round ` con
`ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` e `ATOMIC_AGENT_SCENARIO_TIMING=1`.
L’osservatore esterno resta attivo dopo l’uscita di Vitest. Le righe di
log riportano categorie, numero di giro, esito e campioni. Gli argomenti
del browser e il corpo della pagina non sono trascritti.

Nelle sei colonne temporali la coppia è **processi vivi / censimenti
riusciti**. La prima cifra può superare il denominatore. Replay indica
successi su giri. L’ultima colonna conta giri con almeno un residuo
nel controllo originale a 100 ms su inventari disponibili. Le quattro
assenze su main restano fuori dai denominatori. L’osservatore aggiunto
campiona anche quando l’asserzione del replay impedisce l’inventario
originario.

| Versione, modalità, serie | Alberi | 100 ms | 250 ms | 500 ms | 1 s | 3 s | 10 s | Replay | Banco originale |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| main check 1 | 20/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 20/20 | 1/20 |
| #678 check 1 | 20/20 | 1/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 20/20 | 1/20 |
| main check 3 | 60/60 | 35/60 | 30/60 | 26/60 | 9/60 | 0/60 | 0/60 | 60/60 | 18/60 |
| #678 check 3 | 60/60 | 0/60 | 0/60 | 0/60 | 0/60 | 0/60 | 0/60 | 60/60 | 0/60 |
| main check 5 | 100/100 | 264/100 | 259/100 | 253/100 | 250/100 | 116/100 | 85/100 | 97/100 | 87/97 |
| #678 check 5 | 100/100 | 1/100 | 0/100 | 0/100 | 0/100 | 0/100 | 0/100 | 100/100 | 1/100 |
| main text 1 | 20/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 20/20 | 0/20 |
| #678 text 1 | 20/20 | 2/20 | 1/20 | 0/20 | 0/20 | 0/20 | 0/20 | 20/20 | 1/20 |
| main text 3 | 60/60 | 69/60 | 67/60 | 62/60 | 33/60 | 3/60 | 0/60 | 60/60 | 29/60 |
| #678 text 3 | 60/60 | 0/60 | 0/60 | 0/60 | 0/60 | 0/60 | 0/60 | 60/60 | 0/60 |
| main text 5 | 100/100 | 276/100 | 276/100 | 271/100 | 245/100 | 51/100 | 37/100 | 99/100 | 95/99 |
| #678 text 5 | 100/100 | 0/100 | 0/100 | 0/100 | 0/100 | 0/100 | 0/100 | 100/100 | 0/100 |
| main value 1 | 20/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 20/20 | 1/20 |
| #678 value 1 | 20/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 20/20 | 1/20 |
| main value 3 | 60/60 | 37/60 | 34/60 | 33/60 | 28/60 | 1/60 | 0/60 | 60/60 | 14/60 |
| #678 value 3 | 60/60 | 0/60 | 0/60 | 0/60 | 0/60 | 0/60 | 0/60 | 60/60 | 0/60 |
| main value 5 | 100/100 | 287/100 | 280/100 | 267/100 | 240/100 | 80/100 | 54/100 | 100/100 | 98/100 |
| #678 value 5 | 100/100 | 0/100 | 0/100 | 0/100 | 0/100 | 0/100 | 0/100 | 100/100 | 0/100 |

**Esito**. A 10 s restano 176 renderer in 88 giri su main e zero processi
sulla #678. Tutti i 1.080 campioni finali sono partiti fra 10.000 e
10.204 ms. Sulla #678 a 100 ms quattro identità di tipo non classificato,
a 250 ms una, da 500 ms zero. I tempi sono letture, non istanti di morte.
Quattro asserzioni del banco originale sui residui della #678 e 343
su main. I risultati positivi dei job di misura indicano che l’osservatore
ha completato la raccolta. Gli esiti delle asserzioni restano separati.

Replay riusciti 540/540 sulla #678 e 536/540 su main. I quattro esiti
negativi di main sono tutti a cinque serie. Per check due verifiche
negative e una scadenza, per text una scadenza. Nessun errore di lancio
registrato nella matrice. Nei cinque processi value della #678 anche i
primi cinque giri hanno tutti e sei i campioni e replay riuscito.

### Gruppi e limiti di attribuzione

**Eseguito** il confronto del gruppo di ciascun discendente con il gruppo
della radice prima dello shutdown. Si parte dall’handle restituito e si
seguono i rapporti padre-figlio. Zero identità osservate in un altro gruppo
su 5.426 identità di main e 6.490 della #678. Nessun crash reporter identificato
in un altro gruppo in queste foto. Sulla #678 la radice è il supervisore,
su main il browser. Un processo già riadottato prima della fotografia può
sfuggire. Un processo che cambia gruppo dopo l’avvio non è coperto dal
segnale al gruppo privato. PID abbinato a nascita da ps, risoluzione di un
secondo. Zombie esclusi.

Nella [conferma della Notte 62](https://github.com/Edo771977/Atomic-Agent/actions/runs/51285161007/job/158422195404)
il filtro aveva ridotto a `other` un errore per processo. Le cinque assenze
restano assenze storiche. Nella nuova matrice value i primi giri non mancano
né su main né sulla modifica. Una ripetizione riuscita da sola non distingue
il carico del runner da un errore di avvio o di raccolta.

**Eseguito** un [confronto a freddo](https://github.com/Edo771977/Atomic-Agent/actions/runs/51381601756/job/158752525159)
sullo stesso runner. Ripreso il banco storico a `2478db39df`, identico
a `9d4bea735e` nel prodotto, aggiungendo categorie fisse anche su main.
Quattro blocchi di cinque processi nuovi per versione, ordine alternato,
solo primo giro value. **Simulati** contenuto e operazione della pagina.

| Versione | Avvii | Alberi osservati | Replay riusciti | Verifica fallita | Scadenza replay | Timeout hook Vitest | Exit code 0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| main | 20 | 20 | 19 | 1 | 0 | 6 | 13 |
| #678 storica | 20 | 20 | 18 | 1 | 1 | 2 | 16 |

Tutti i 40 processi hanno emesso entrambe le misure, anche quelli con
codice 1. Gli otto timeout con replay riuscito riguardano il banco.
Il suo hook finale attende anche il campione a 10 s. Nessuna scadenza
del corpo del test. I tre errori di replay non hanno impedito il
censimento. **Non riprodotta** la perdita del primo giro. Le tracce
disponibili non consentono di assegnare i cinque casi storici al
supervisore, al carico o al banco. La matrice con osservatore esterno
evita di vincolare l’ultima lettura alla durata dell’hook.

## D · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`. Nessun import.

## Lacune, verifiche e ordine di revisione

- **Non eseguite** prove esaustive su ogni variante di HTML e Markdown. Il secondo di riferimento riguarda i casi misurati sul PC del proprietario. La simulazione dello Stop non dimostra l’interruzione immediata di una chiamata sincrona.
- **Non eseguito** un test con il profilo Chrome personale. Sono stati usati solo profili temporanei. Il budget di 500 ms riguarda l’avvio del browser, senza garanzia sui servizi esterni al backend.
- **Non eseguita** una prova che identifichi ogni processo sfuggito già prima del primo censimento o il segnale di morte del browser dietro il supervisore. La #678 resta in bozza. Vanno valutati i quattro residui della verifica a 100 ms, l’attribuzione storica e il risultato della CI sulla punta.

**Eseguiti** con A, B e C combinate in un worktree staccato il lint e
116 test su sette file, incluso `scenario-replay.test.ts` con Chrome reale.
Il controllo ARM64 della #678 fallisce alla prova delle esclusioni globali
in `sandbox-git-integration.test.ts`, round 4 punto 3, con `Premature close`.
Stessa firma [già osservata nella #663](https://github.com/Edo771977/Atomic-Agent/actions/runs/51018898092/job/157513574340).
Riproduzione nel job bubblewrap su ubuntu-24.04-arm, un solo worker.
**Non eseguita** la riproduzione locale ARM64. La sola firma non
permette di attribuire la causa alla modifica. Nessun cambiamento ai test coinvolti.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sulle proposte.
659 diagnostiche di test già ammesse, zero nuove. Nessuna quarantena
aggiunta. **Eseguito** `git merge-tree --write-tree` per ogni coppia fra
main e i quattro rami, compresa la coppia #681 e #678 che cambia lo stesso
file. Nessun conflitto. Le quattro proposte hanno base main. Nessun merge
nel ramo principale.

**Eseguito** il controllo GitHub alle 17:38:11 CET del 23 dicembre 2026.
La tabella è una fotografia dei commit indicati. Tutte le PR restano aperte.

| Ordine proposto | PR e livello | Revisione | Stato | Superati | In attesa o in corso | Falliti | Saltati |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 · A | [#680](https://github.com/Edo771977/Atomic-Agent/pull/680) [sicurezza] | `aac62612d1` | in revisione | 12 | 11 | 0 | 1 |
| 2 · B | [#681](https://github.com/Edo771977/Atomic-Agent/pull/681) [sicurezza] | `2cc1b5e459` | in revisione | 16 | 7 | 0 | 0 |
| 3 · C dopo revisione | [#678](https://github.com/Edo771977/Atomic-Agent/pull/678) [sicurezza] | `a13865500c` | bozza | 11 | 11 | 1 | 1 |
| 4 · E | [#682](https://github.com/Edo771977/Atomic-Agent/pull/682) [doc/test] | `17660a608f` | in revisione | 0 | 18 | 0 | 0 |
| Fuori Notte 63 | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) [preferiti cloud, invariata] | `56ab053911` | in revisione | 14 | 0 | 1 | 0 |

- #678 [bubblewrap (arm64)](https://github.com/Edo771977/Atomic-Agent/actions/runs/51382151513/job/158754484229) ancora rosso nella fotografia.

- #437 [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) ancora rosso nella fotografia.

La riga E riguarda il primo push del rapporto. Il commit successivo che
registra la fotografia avvia altri controlli. Le verifiche temporanee
macOS sono distinte dai controlli della punta.
I conteggi GitHub includono i controlli saltati automaticamente dal workflow.
Un controllo ancora in corso non vale come superato.
