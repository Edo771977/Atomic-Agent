# Notte 64 · Estrazione delle pagine estese e riconnessione di Chrome

Status: review
Owner: docs/reviews/

Rilievi del **23 dicembre 2026**, Windows, Node 26.13.1. Il nome continua
la sequenza dei rapporti. **Eseguiti** `git fetch origin main` e tre controlli
con `git merge-base --is-ancestor`. La base `763705975a` contiene #681
(`dcd2d8cffc`), #682 (`10e7ff7cdd`) e #678 (`763705975a`). La #680 era
aperta su `night63-web` a `aac62612d1`. Nessun nuovo candidato.

## A · Estrazione web

**Eseguito** il confronto su 24 pagine reali. **Simulati** altri quattro
corpi. Su tutti e 28 gli ingressi la [#680 corretta](https://github.com/Edo771977/Atomic-Agent/pull/680)
ha restituito gli stessi risultati di main. Su 60 prove ostili simulate il
massimo è stato 161 ms, senza esaurimento dello stack. Il caso aggiuntivo
più lento vicino ai limiti ha richiesto 693 ms.

### Costo per fase

**Simulate** le pagine, **eseguite** le singole fasi di main sul PC del
proprietario. Millisecondi su processi già avviati. Dopo un riscaldamento
si varia una dimensione alla volta. D conta i div esterni, G le sezioni,
F i figli per sezione, T i caratteri per figlio. I paragrafi sono p.
Le colonne Readability e Defuddle partono da DOM distinti già pronti.
Defuddle produce HTML offline. Turndown e html-to-text elaborano l’intero
corpo originale. L’ultima colonna comprende il DOM dei link di main.
Le colonne misurano chiamate separate e non vanno sommate.

| Elemento | D | G | F | T | DOM | Readability | Defuddle | Turndown | html-to-text | Link |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| p | 1 | 10 | 100 | 10 | 2 | 19 | 85 | 13 | 6 | 3 |
| p | 48 | 10 | 100 | 10 | 2 | 185 | 252 | 17 | 5 | 3 |
| p | 96 | 10 | 100 | 10 | 3 | 497 | 446 | 23 | 4 | 1 |
| p | 1 | 100 | 100 | 10 | 32 | 119 | 642 | 78 | 36 | 15 |
| p | 1 | 1 | 10000 | 10 | 142 | 135 | 665 | 125 | 24 | 16 |
| p | 1 | 1 | 20000 | 10 | 45 | 256 | 1260 | 925 | 52 | 71 |
| p | 1 | 1 | 40000 | 10 | 74 | 658 | 2415 | 2949 | 86 | 100 |
| p | 1 | 10 | 100 | 1000 | 6 | 39 | 135 | 30 | 7 | 6 |
| p | 96 | 10 | 100 | 1000 | 6 | 2827 | 2783 | 110 | 10 | 8 |
| span | 1 | 1 | 1100 | 10 | 1 | 9 | 160 | 11 | 2 | 2 |
| tr con td | 1 | 1 | 1100 | 4 | 3 | 16 | 79 | 4 | 2 | 2 |
| a | 1 | 1 | 20000 | 1 | 56 | 553 | 83351 | 647 | 51 | 91 |
| span | 1 | 1 | 20000 | 1 | 74 | 225 | 3563 | 191 | 34 | 50 |
| br | 1 | 1 | 20000 | 0 | 44 | 12 | 3071 | 161 | 19 | 24 |

La profondità moltiplica il costo del testo. A parità di numero di elementi,
una serie di link costa a Defuddle molto più di una serie di paragrafi.
A 40.000 fratelli la sola conversione Markdown supera due secondi.
Il conteggio totale da solo eliminava anche pagine con gruppi piccoli.

### Scelte e margini

Il controllo lineare prima del DOM limita lo stack di Parser a 96 livelli
e ammette 60.000 elementi, con margine per i 51.934 di Node all.
Il costo profondo L somma, per ogni elemento, il quadrato dei livelli oltre
16. Per il testo alla stessa profondità aggiunge lo stesso peso per ogni
128 caratteri, anche frazionari, esclusi script e style. L ammette 1.200.000
unità. Per ogni genitore con k figli si aggiungono k(k−1)/2 coppie a C.
Il contatore avanza del numero dei fratelli precedenti, senza visitarli.

- Defuddle ammette 2.400.000 coppie. Oltre passa a Readability con avviso.
- Readability ammette 12.000.000. Oltre, o se supera L, rimangono il titolo e il testo limitato a 500.000 caratteri prima dei tagli dello strumento.
- Turndown ammette 8.000.000. Si ricontrolla l’articolo prodotto da Readability prima di convertirlo. Se costa troppo rimane il testo di Readability con avviso. Il convertitore HTML diretto controlla elementi e profondità. I marcatori Markdown mantengono le protezioni della [Notte 63](upstream-import-2027-02-05.md).
- Quando il file termina dentro script o style, il parser riconosce la chiusura implicita e scarta la coda dal tag di apertura. L’estrazione prosegue sul prefisso.
- Un secondo Parser senza DOM legge gli href nell’ordine della pagina, risolve la prima base anche tardiva e applica rel e meta robots o atomic-agent. Un meta incompleto o un limite superato lascia la lista vuota con avviso. La profondità massima è 2.048, i candidati 32.768 e il costo URL 8 milioni di caratteri, sommando base e href per ogni candidato. Una direttiva nofollow leggibile lascia la lista vuota per scelta della pagina.

**Eseguite** le letture delle pagine pubbliche, incluse le sei copie conservate
dalla Notte 63. Confronto sui medesimi byte e dipendenze, fino a 2.000.000
di caratteri come nella revisione. Il trasporto di produzione mantiene il
limite in byte. Per ogni pagina coincide il digest SHA-256 della serializzazione
di testo diretto, link ordinati con nofollow e quattro risultati completi
(testo e Markdown per ciascuna preferenza, titolo ed estrattore inclusi).
Zero avvisi. Le ultime quattro righe sono **simulate**. Lo script finisce
esattamente al taglio di 2.000.000 di byte ASCII. I 20.000 elementi sono
100 gruppi di 199 span e relativo contenitore.

E, P e F sono elementi, profondità e massimo dei figli diretti. Δ indica
quanto resta. Per C è il margine sul limite più stretto, calcolato
sull’ingresso. Per gli altri due limiti di coppie si aggiungono 5.600.000
e 9.600.000. Il margine di profondità dei link è ΔP più 1.952. ΔA riguarda
gli href candidati prima di scartare frammenti e schemi esclusi. R md indica
Readability in Markdown, main → correzione, senza rete. Per le 24 pagine
reali si riporta la mediana di tre coppie nello stesso processo, alternando
la versione che parte per prima e ricontrollando il risultato a ogni chiamata.
La prima misura singola, durante altri controlli, dava ad esempio 159 → 620 ms
per dist. Per le quattro fixture la tabella mantiene le misure singole.

| Pagina | E | P | F | ΔE | ΔP | ΔC | ΔL | ΔA | ΔURL | Link | R md, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Node fs](https://nodejs.org/api/fs.html) | 26076 | 56 | 317 | 33924 | 40 | 2281993 | 959630 | 29592 | 7752800 | 2725 | 916 → 711 |
| [Node crypto](https://nodejs.org/api/crypto.html) | 23902 | 44 | 194 | 36098 | 52 | 2297028 | 1110001 | 30296 | 7797537 | 1946 | 645 → 641 |
| [Node buffer](https://nodejs.org/api/buffer.html) | 21596 | 29 | 127 | 38404 | 67 | 2295692 | 1191566 | 31683 | 7913638 | 844 | 702 → 671 |
| [Node stream](https://nodejs.org/api/stream.html) | 16524 | 29 | 153 | 43476 | 67 | 2327613 | 1184376 | 31404 | 7899921 | 951 | 588 → 626 |
| [NumPy](https://pypi.org/project/numpy/) | 17270 | 18 | 154 | 42730 | 78 | 2362832 | 1199238 | 30685 | 7814420 | 1875 | 699 → 754 |
| [Node dist](https://nodejs.org/dist/) | 1049 | 4 | 1040 | 58951 | 92 | 1859712 | 1200000 | 31728 | 7964631 | 1040 | 135 → 132 |
| [Prelude 4.18](https://hackage.haskell.org/package/base-4.18.0.0/docs/Prelude.html) | 39797 | 15 | 426 | 20203 | 81 | 2112321 | 1200000 | 8015 | 5750259 | 16824 | 1188 → 1138 |
| [Node all](https://nodejs.org/api/all.html) | 51934 | 38 | 384 | 8066 | 58 | 1928697 | 1120057 | 20622 | 7182839 | 11560 | 827 → 782 |
| [W3C Selectors 4](https://www.w3.org/TR/selectors-4/) | 10100 | 36 | 573 | 49900 | 60 | 2150083 | 1135482 | 29060 | 7672583 | 2409 | 425 → 433 |
| [Paul Graham](https://www.paulgraham.com/essay.html) | 347 | 16 | 190 | 59653 | 80 | 2381653 | 1200000 | 32757 | 7999182 | 11 | 7 → 6 |
| [pathlib](https://docs.python.org/3/library/pathlib.html) | 6349 | 17 | 82 | 53651 | 79 | 2353839 | 1199925 | 32283 | 7966423 | 189 | 230 → 214 |
| [Hacker News](https://news.ycombinator.com/item?id=8863) | 2187 | 16 | 71 | 57813 | 80 | 2395800 | 1200000 | 32283 | 7971882 | 246 | 145 → 133 |
| [IANA](https://www.iana.org/assignments/http-fields/http-fields.xhtml) | 2099 | 14 | 264 | 57901 | 82 | 2362290 | 1200000 | 32416 | 7963890 | 321 | 33 → 36 |
| [Books](https://books.toscrape.com/) | 541 | 14 | 50 | 59459 | 82 | 2398089 | 1200000 | 32674 | 7992593 | 94 | 39 → 38 |
| [Node errors](https://nodejs.org/api/errors.html) | 11287 | 20 | 507 | 48713 | 76 | 2107780 | 1196284 | 30841 | 7870715 | 1405 | 213 → 229 |
| [Node http](https://nodejs.org/api/http.html) | 14057 | 47 | 186 | 45943 | 49 | 2331509 | 1170288 | 31437 | 7906766 | 998 | 345 → 359 |
| [Node process](https://nodejs.org/api/process.html) | 13431 | 23 | 127 | 46569 | 73 | 2342573 | 1199202 | 31820 | 7929500 | 773 | 392 → 393 |
| [Node url](https://nodejs.org/api/url.html) | 6697 | 35 | 78 | 53303 | 61 | 2374376 | 1189511 | 32170 | 7961341 | 478 | 156 → 328 |
| [Storia d’Italia](https://en.wikipedia.org/wiki/History_of_Italy) | 10490 | 27 | 276 | 49510 | 69 | 2336705 | 1117779 | 29485 | 7704321 | 2622 | 419 → 415 |
| [Porte TCP e UDP](https://en.wikipedia.org/wiki/List_of_TCP_and_UDP_port_numbers) | 21048 | 20 | 1240 | 38952 | 76 | 1533317 | 1189815 | 29609 | 7686166 | 1867 | 1072 → 1400 |
| [Awesome Python](https://github.com/vinta/awesome-python) | 4114 | 36 | 287 | 55886 | 60 | 2343471 | 339475 | 31877 | 7936004 | 698 | 147 → 151 |
| [Logging Cookbook](https://docs.python.org/3/howto/logging-cookbook.html) | 14030 | 16 | 1050 | 45970 | 80 | 466885 | 1200000 | 32410 | 7966707 | 187 | 621 → 526 |
| [Python Functional](https://docs.python.org/3/howto/functional.html) | 4055 | 15 | 178 | 55945 | 81 | 2309132 | 1200000 | 32546 | 7982936 | 143 | 131 → 142 |
| [Prelude corrente](https://hackage.haskell.org/package/base/docs/Prelude.html) | 35203 | 18 | 592 | 24797 | 78 | 2017765 | 1198946 | 11278 | 6040530 | 14894 | 1385 → 1094 |
| 1.100 span | 1108 | 6 | 1100 | 58892 | 90 | 1795548 | 1200000 | 32768 | 8000000 | 0 | 31 → 26 |
| 1.100 righe | 2207 | 6 | 1100 | 57793 | 90 | 1795548 | 1200000 | 32768 | 8000000 | 0 | 49 → 55 |
| Script tagliato | 7 | 4 | 2 | 59993 | 92 | 2399998 | 1200000 | 32768 | 8000000 | 0 | 4 → 8 |
| 20.000 elementi | 20006 | 5 | 199 | 39994 | 91 | 424849 | 1200000 | 32768 | 8000000 | 0 | 452 → 404 |

Tutte le destinazioni della tabella sono risultate raggiungibili o già
disponibili nelle copie della Notte 63. Prelude 4.18 riproduce le misure
della revisione. L’indice dist ora ha un link in più. La tabella di
Wikipedia contiene 1.570 righe nel prefisso. Il README di Awesome Python
occupa circa 185.000 caratteri di HTML. Il Logging Cookbook comprende
114 blocchi pre, il maggiore con oltre 8.000 caratteri di codice.

**Simulata** la coincidenza di costo con pagine normali. L’ingresso
con 20.000 elementi distribuiti resta ammesso anche quando è generato
meccanicamente. Con Defuddle in Markdown richiede 2734 ms
su main e 3134 ms sulla correzione. Prevale la compatibilità.
Anche su Prelude 4.18 Defuddle Markdown richiede 7970
e 8067 ms rispettivamente.


### Matrice ostile

**Simulate** le risposte come nella Notte 63. **Eseguiti** i parser di
produzione in un processo terminabile per cella, import comuni esclusi,
caricamento dinamico di Defuddle incluso. Ogni riga riporta durata e massimo
ritardo del thread in ms, misurato con timer a 1 ms e lettura finale.
Il confronto diretto è tra `aac62612d1` e `00ff7c76aa`. Per il confronto
storico con main si veda la tabella della Notte 63.

P indica testo ridotto con avviso, + un link conservato e − link omessi
con avviso. R e D indicano Readability e Defuddle, C il convertitore
diretto, M la conversione da Markdown, S il limite segnalato al provider
e 0 una ricerca senza risultati. Nei div il link è interno. Negli altri
corpi HTML precede la sequenza. Le citazioni e gli elenchi sono catene
di 5.000 marcatori su una riga di Markdown.

| Corpo | Percorso | #680 iniziale | #680 corretta |
| --- | ---: | ---: | ---: |
| 500 div | Readability testo | 3/2 P | 5/4 P |
| 500 div | Readability Markdown | 4/3 P | 6/5 P |
| 500 div | Defuddle testo | 4/3 P | 4/3 P |
| 500 div | Defuddle Markdown | 4/3 P | 7/6 P |
| 500 div | Crawl testo e link | 3/2 P− | 6/5 P+ |
| 500 div | DuckDuckGo | 1/0 S | 1/0 S |
| 500 div | HTML diretto | 3/2 C | 4/3 C |
| 500 div | Markdown → testo | 4/3 P | 5/4 P |
| 2000 div | Readability testo | 6/5 P | 7/6 P |
| 2000 div | Readability Markdown | 7/6 P | 8/7 P |
| 2000 div | Defuddle testo | 6/5 P | 7/6 P |
| 2000 div | Defuddle Markdown | 5/4 P | 8/7 P |
| 2000 div | Crawl testo e link | 6/5 P− | 10/9 P+ |
| 2000 div | DuckDuckGo | 1/0 S | 1/0 S |
| 2000 div | HTML diretto | 6/5 C | 9/8 C |
| 2000 div | Markdown → testo | 6/5 P | 7/6 P |
| 5000 div | Readability testo | 7/7 P | 9/8 P |
| 5000 div | Readability Markdown | 8/7 P | 9/8 P |
| 5000 div | Defuddle testo | 8/7 P | 10/9 P |
| 5000 div | Defuddle Markdown | 9/8 P | 10/10 P |
| 5000 div | Crawl testo e link | 8/7 P− | 10/9 P− |
| 5000 div | DuckDuckGo | 1/0 S | 2/1 S |
| 5000 div | HTML diretto | 7/7 C | 9/9 C |
| 5000 div | Markdown → testo | 9/8 P | 9/8 P |
| 20000 div | Readability testo | 13/12 P | 17/16 P |
| 20000 div | Readability Markdown | 14/13 P | 15/14 P |
| 20000 div | Defuddle testo | 15/14 P | 15/14 P |
| 20000 div | Defuddle Markdown | 14/13 P | 14/13 P |
| 20000 div | Crawl testo e link | 14/13 P− | 17/16 P− |
| 20000 div | DuckDuckGo | 1/0 S | 1/0 S |
| 20000 div | HTML diretto | 13/12 C | 14/13 C |
| 20000 div | Markdown → testo | 13/12 P | 14/13 P |
| 40.000 paragrafi | Readability testo | 22/21 P | 36/35 P |
| 40.000 paragrafi | Readability Markdown | 26/25 P | 36/35 P |
| 40.000 paragrafi | Defuddle testo | 22/21 P | 41/40 P |
| 40.000 paragrafi | Defuddle Markdown | 23/22 P | 39/38 P |
| 40.000 paragrafi | Crawl testo e link | 26/25 P− | 53/52 P+ |
| 40.000 paragrafi | DuckDuckGo | 3/2 S | 128/127 0 |
| 40.000 paragrafi | HTML diretto | 23/22 C | 141/140 C |
| 40.000 paragrafi | Markdown → testo | 23/22 P | 161/160 M |
| 40.000 script | Readability testo | 7/6 P | 13/12 R |
| 40.000 script | Readability Markdown | 8/7 P | 17/16 R |
| 40.000 script | Defuddle testo | 7/6 P | 150/149 D |
| 40.000 script | Defuddle Markdown | 9/8 P | 146/145 D |
| 40.000 script | Crawl testo e link | 9/8 P− | 14/13 R+ |
| 40.000 script | DuckDuckGo | 4/3 S | 8/7 0 |
| 40.000 script | HTML diretto | 7/6 C | 8/8 C |
| 40.000 script | Markdown → testo | 8/7 P | 18/18 M |
| 40.000 style | Readability testo | 9/8 P | 11/10 R |
| 40.000 style | Readability Markdown | 8/7 P | 17/16 R |
| 40.000 style | Defuddle testo | 8/7 P | 118/117 D |
| 40.000 style | Defuddle Markdown | 8/7 P | 125/124 D |
| 40.000 style | Crawl testo e link | 10/9 P− | 14/13 R+ |
| 40.000 style | DuckDuckGo | 3/2 S | 8/7 0 |
| 40.000 style | HTML diretto | 7/6 C | 8/7 C |
| 40.000 style | Markdown → testo | 7/7 P | 20/19 M |
| 5.000 citazioni | Markdown → testo | 1/0 P | 2/1 P |
| 5.000 citazioni | Crawl testo e link | 1/0 P− | 1/0 P− |
| 5.000 elenchi | Markdown → testo | 1/0 P | 1/0 P |
| 5.000 elenchi | Crawl testo e link | 1/0 P− | 1/1 P− |

Massimo ritardo osservato di 160 ms, zero scadenze a 5 s e zero
RangeError. **Simulati** anche gli ingressi vicini ai nuovi limiti.
La colonna D indica la preferenza richiesta e può includere il passaggio
a Readability. Il testo profondo si trova nel div più interno. Le serie
di paragrafi seguono quel blocco. Tempi in ms.

| Caso | R testo | R md | D testo | D md | Link, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2.190 link fratelli | 161 | 186 | 310 | 206 | 5 |
| P 96, 20.500 caratteri | 42 | 42 | 317 | 327 | 0 |
| Come sopra e 2.189 paragrafi | 61 | 62 | 205 | 264 | 1 |
| Come sopra con 3.998 paragrafi | 82 | 79 | 81 | 83 | 1 |
| Come sopra con 4.897 paragrafi | 187 | 86 | 86 | 88 | 2 |
| Come sopra con 748 gruppi di 79 paragrafi | 492 | 693 | 491 | 533 | 15 |
| P 96, 21.000 caratteri e 2.190 paragrafi | 4 | 3 | 2 | 2 | 1 |
| P 92, 900.000 caratteri | 9 | 13 | 9 | 8 | 7 |
| 20.000 link fratelli | 24 | 27 | 23 | 30 | 23 |

Con il primo limite sperimentale di 220 milioni di coppie i 20.000 link
fratelli richiedevano 2.127 ms in Markdown con Readability. A 12 milioni
la pagina passa al testo limitato. Tutti i 20.000 link restano disponibili.

**Simulati** sette fallimenti su #680 prima del codice, compresi titolo,
link e le due code non chiuse. Tre ulteriori prove con trasporto e DNS
sostituiti verificano nel crawl completo la destinazione effettiva, il
veto tardivo, l’avviso su meta incompleto e l’assenza del sentinel dello
script. **Eseguita** la suite web, web-search e read-document, 909 test
superati su 107 file. Nessuna soglia di tempo nei nuovi test.

## B · Riconnessione del browser

**Simulata** su main `763705975a` la disconnessione in
`background-browser.test.ts`. Un rifiuto su due e quattro su cinque con
`Browser session is closing.` Anche il ripristino con finestra e cinque
chiamate falliva. La prima chiamata iniziava la chiusura dopo ensureReady
e le altre la scambiavano per una chiusura esterna.

La [#683](https://github.com/Edo771977/Atomic-Agent/pull/683) condivide
la promessa di riconnessione o di riapertura con finestra in requireContext.
L’attesa rimane fuori da ensureReady, chiamata dal riavvio stesso. Le
chiamate aspettano anche il ripristino delle schede. Restano i controlli
della chiusura esterna e dello stop finale, anche prima del ripristino di un URL.

**Simulati** con esito positivo 2/2 e 5/5, un solo nuovo avvio per gruppo,
cinque letture della stessa scheda ripristinata e cinque rifiuti alla
chiusura finale durante il recupero, senza riaprire Chrome. Passa anche il
test esistente sul cambio offline. 79 test superati nei file background-browser,
final-launch, user-chrome, worker-tabs e spawn-chrome-windows.

**Eseguito** `node node_modules/vitest/vitest.mjs run src/tools/browser/browser-request-guard.test.ts`
con Chromium headless, profili temporanei e server locali. Pagine
**simulate**. Dopo 27 errori di avvio Crashpad nella sandbox, la ripetizione
sull’host ha dato 27/27 sulla #683 e 26/27 su main. Su main è scaduto
il caso Windows 8.3 e unità diversa da C a 15 s. **Eseguito** di nuovo su
main con `-t "accepts native Windows"`, superato in 2.089 ms.
Copertura esistente di sottocartelle, spazi e alias. Nessuna nuova regola
sui percorsi. Tutti i nuovi test usano dati in memoria o mock, senza
processi reali o fixture su disco da ripetere venti volte.

## C · Upstream

**Eseguiti** `git fetch upstream main` e
`npm run --silent upstream:status -- --upstream-ref upstream/main`.
Nessun nuovo commit dopo `50b410e4e6`. Nessun import.

## Lacune e verifiche

- **Non eseguita** una replica Linux con Node 22. Salvo le mediane indicate, i tempi sono singole osservazioni sul PC Windows, anche in presenza di altri controlli. I limiti stimano il lavoro e non interrompono JavaScript sincrono. Non coprono ogni forma possibile di HTML o Markdown.
- **Non eseguita** una prova con il profilo Chrome personale. La disconnessione parallela e la commutazione offline sono simulate. Il test nativo dei percorsi non riproduce le chiamate parallele.
- **Non eseguita** una verifica completa di sidecar, trace, cronologia e log con il sentinel, né l’intera suite multipiattaforma in locale. Il controllo riguarda i risultati prodotti dalle fixture.

**Eseguiti** lint, imports:check, typecheck:tests e docs:check sulle proposte.
659 diagnostiche già ammesse, zero nuove. Nessuna nuova dipendenza,
quarantena o variazione dei timeout. **Eseguito** `git merge-tree --write-tree`
per tutte le sei coppie fra main e le tre proposte, senza conflitti.
A prosegue la #680. B e D partono da main senza impilamento. Nessun ramo
di prova aggiuntivo, nessuna unione in main.

## Ordine proposto e CI GitHub

**Eseguito** il controllo alle 22:17:49 CET del 23 dicembre 2026.
Ogni conteggio riguarda solo il commit indicato. I controlli in corso o in
coda restano in attesa. Il workflow decide i salti automatici.

| Ordine e livello | PR | Commit | Stato | Verdi | Attesa | Errori | Saltati |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 · A [sicurezza] | [#680](https://github.com/Edo771977/Atomic-Agent/pull/680) | 00ff7c76aa | aperta | 12 | 11 | 0 | 1 |
| 2 · B [sicurezza] | [#683](https://github.com/Edo771977/Atomic-Agent/pull/683) | a6929dc684 | aperta | 11 | 11 | 1 | 0 |
| 3 · D [doc/test] | [#684](https://github.com/Edo771977/Atomic-Agent/pull/684) | b739cbb285 | aperta | 2 | 16 | 0 | 0 |
| Fuori Notte 64 · invariata | [#437](https://github.com/Edo771977/Atomic-Agent/pull/437) | 56ab053911 | aperta | 14 | 0 | 1 | 0 |

- #683 [bubblewrap (arm64)](https://github.com/Edo771977/Atomic-Agent/actions/runs/51437897050/job/158947366232) · FAILURE.
- #437 [Windows core reliability](https://github.com/Edo771977/Atomic-Agent/actions/runs/47037708825/job/144017973493) · FAILURE.

**Eseguita** la lettura del log ARM64 della #683. In
`sandbox-git-integration.test.ts` fallisce il caso Git e Fusion con metadati
tardivi, annidati e separati. La firma è `Premature close`, già osservata
nella [#678](https://github.com/Edo771977/Atomic-Agent/actions/runs/51382151513/job/158754484229)
in un caso diverso dello stesso file. Per riprodurre usare il job
`bubblewrap (arm64)` del workflow sandbox-bubblewrap su ubuntu-24.04-arm
con le sue fixture e `ATOMIC_AGENT_REQUIRE_BWRAP=1`. **Non eseguita**
una riproduzione locale ARM64. Tra i controlli GitHub di main a
`763705975a` non figura quel job. Nessuna attribuzione certa né modifica
ai test instabili.

Per D la tabella fotografa il primo push. Il commit che registra questa lettura avvia nuovi controlli.
