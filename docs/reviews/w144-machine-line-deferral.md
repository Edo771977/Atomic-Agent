# W14.4 — riga macchina: rinvio prima dell'import

Status: current
Owner: docs/reviews/

Analisi statica del 1 dicembre 2026, fissata al commit del fork indicato sotto. Nessun S importato, nessuna prova di rete o gate di produzione eseguito da questa ricognizione. Il censimento dei trailer non aumenta per questo documento.

Il verdetto preliminare è **rinviare l’unico S di W14.4**. Gli adattamenti attuali offrono elementi utili, ma non dimostrano ancora il confine necessario per inserire fatti della macchina nel prompt. Non propongo un port operativo prima di risolvere quel confine.

L’analisi è fissata su main `4571ab42c4d6f1f294226ffd7dc561e103ef8957`, dopo il merge Trash.

La fonte è confermata:

- S `b8b7259fced953300d103bb8ef1f08b0f4dae9a2`, parent `30483a9b7ad86b34e692782afdd214d1f761c4be`.
- M `5b0fea00fcb752c357be0941f9b6bf2552f95795`, con S come secondo parent.
- Il range `M^1..M^2` contiene soltanto S; remerge-diff vuoto.
- **13 file, +518/−12**. Nessun trailer su main, nessun modulo equivalente alla nuova riga macchina. Le ricerche PR per `1869`, `W14.4` e `machine-line` risultano vuote. #233 e il triage conservano il requisito B7b3; nessuna nuova prenotazione effettuata. [Fonte S](https://github.com/AtomicBot-ai/atomic-agent/commit/b8b7259fced953300d103bb8ef1f08b0f4dae9a2)

I confini mancanti sono questi.

1. **Configurazione e destinazione testo non coincidono necessariamente.**
   Il nuovo helper upstream legge `entry.baseUrl`/`entry.url`. Nel fork, invece, `LlamaServerProvider` dichiara esplicitamente che `entry.url` può riguardare vision, mentre il testo usa il client condiviso e il suo `textRequestBaseUrl`. Quindi una entry apparentemente loopback non basta. Gli snapshot dell’entry caricata e l’URL del client testo, già usati nell’attribuzione Fusion, sono elementi riutilizzabili, non un’autorizzazione alla disclosure. [Endpoint testo effettivo](https://github.com/Edo771977/Atomic-Agent/blob/4571ab42c4d6f1f294226ffd7dc561e103ef8957/src/llm/provider/llama-server/llama-server-provider.ts#L51)

2. **Il classificatore riusato non prova loopback effettivo o ownership.**
   `isLocalProviderUrl` usa un normalizzatore che riconduce anche NAT64 e 6to4 all’IPv4 incorporato. Per esempio, per lettura del codice, un NAT64 contenente `127.0.0.1` può apparire locale al predicato pur conservando un diverso indirizzo sul trasporto. Restano inoltre gateway loopback non posseduti, alias e cambi di endpoint. Questo è un controesempio statico all’uso del predicato come prova; non ho eseguito sonde di rete. [Normalizzazione](https://github.com/Edo771977/Atomic-Agent/blob/4571ab42c4d6f1f294226ffd7dc561e103ef8957/src/llm/provider/url-host.ts#L14)

3. **Ownership della chiave non equivale a protezione del corpo.**
   W4.3 verifica l’identità del listener per le credenziali. Il wrapper può però togliere Authorization e proseguire con il corpo quando quella verifica fallisce. La riga macchina richiederebbe ammissione del contenuto prima di ogni invio, compreso `/apply-template`, non soltanto prima della completion. Il trasporto OpenAI ha un controllo manuale dei redirect; il client llama letto non offre la stessa prova per questi corpi. [Wrapper del client](https://github.com/Edo771977/Atomic-Agent/blob/4571ab42c4d6f1f294226ffd7dc561e103ef8957/src/llm/llama-server-client.ts#L824)

4. **Fallback e prefisso richiedono un contratto aggiuntivo.**
   Il fork ricostruisce già i prompt per i tentativi cloud: è una difesa utile. Tuttavia `prepareParams` può riusare i parametri quando mancano policy/callback, oppure per modalità non-cloud senza context budget. Non è quindi un controllo universale di privacy basato sulla destinazione. La policy del turno cattura modalità e modelli, non endpoint e ownership. Occorre congelare l’ammissibilità per sessione/ruolo e impedire che un tentativo remoto erediti prompt o template contenenti la riga locale, senza modificare silenziosamente il prefisso nel turno. [Preparazione per link](https://github.com/Edo771977/Atomic-Agent/blob/4571ab42c4d6f1f294226ffd7dc561e103ef8957/src/runtime/llm-link-attempt.ts#L314)

5. **I dati e il lavoro della fonte non sono sufficientemente limitati.**
   CPU e `PRETTY_NAME` vengono riportati come testo; il formatter non impone un vocabolario o un limite complessivo. La lettura OS è sincrona e fuori dalla race del probe; il timeout non cancella necessariamente il lavoro sottostante. Inoltre “CPU selezionata” può diventare “no GPU”, senza provare l’assenza fisica della GPU. Servirebbero valori minimi esplicitamente ammessi, numeri finiti e limitati, lavoro cancellabile e nessuna raccolta superflua. [Formatter e probe upstream](https://github.com/AtomicBot-ai/atomic-agent/blob/b8b7259fced953300d103bb8ef1f08b0f4dae9a2/src/prompt/machine-line.ts#L41)

La riconciliazione delle 13 superfici è quindi:

| Superfici S | Esito preliminare |
|---|---|
| Helper provider e test — 2 file | Rinviati: URL configurato e modalità non provano il destinatario ammesso. |
| Prompt, capabilities, formatter, test e assembly — 8 file | Rinviati: dati minimi, limiti e stabilità del contesto di disclosure ancora da dimostrare. |
| Bootstrap — 1 file | Rinviato: raccoglie globalmente prima dell’ammissione della destinazione. |
| Trace CLI e replay — 2 file | Rinviati: riprovano la macchina corrente e accettano varianti con/senza riga; un hash compatibile non prova l’ammissibilità storica. |

C’è anche una proiezione da includere nel futuro perimetro: `GET /api/capabilities` restituisce `runtime.capabilities`. Aggiungere lì una stringa globale allargherebbe l’esposizione oltre il filtro del prompt. Il journal cloud, invece, non aggiunge direttamente capabilities alle sue sezioni: questo punto favorevole va preservato. [Proiezione HTTP](https://github.com/Edo771977/Atomic-Agent/blob/4571ab42c4d6f1f294226ffd7dc561e103ef8957/src/http/route-capabilities.ts#L75)

**B7b1/2 non chiudono questi requisiti; B7b3 resta rinviata.** La sua review documenta proprio ammissione, redirect, attribuzione e limiti mancanti. Non serve attivare discovery, B7b3 o C3 come dipendenza nascosta. Il prerequisito più stretto sarebbe un contratto di disclosure testo legato al provider caricato e agli invii effettivi; oggi non è dimostrato. [Review B7b3](https://github.com/Edo771977/Atomic-Agent/blob/4571ab42c4d6f1f294226ffd7dc561e103ef8957/docs/reviews/b7b3-external-llama.md)

Un eventuale seguito dovrebbe partire da RED offline, **non eseguiti in questa analisi**, su:

- entry URL diversa dal client testo, alias IP, gateway locale, ownership persa e redirect;
- fallback unary/stream, modalità locale su LAN, assenza di budget/callback, cambi provider/modello/profilo durante gli await;
- due sessioni concorrenti, cache/template e byte invariati per sessione/ruolo;
- valori OS/CPU arbitrari, limiti numerici/byte, timeout e cancellazione;
- replay su macchina diversa e proiezioni HTTP senza disclosure automatica.

Solo dopo quella prova avrebbe senso delimitare il port di S. #386 occupa già `build-prompt.ts`/assembly e i seam di tentativo; #367 tocca anch’essa quei seam: nessuna sovrapposizione va avviata ora.

La ricognizione non ha eseguito pick, test, build o modifiche di produzione. Questa nota documenta il rinvio; Canvas e Trash restano serie separate.
