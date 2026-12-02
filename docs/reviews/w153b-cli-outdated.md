# W15.3b CLI obsoleta nella chat

Status: current
Owner: docs/reviews/

Base del fork `1ac8e5c5026b67c4ca66115d3826049965bce584` dopo W15.3 [#400](https://github.com/Edo771977/Atomic-Agent/pull/400) e W15.3a [#413](https://github.com/Edo771977/Atomic-Agent/pull/413). I due commit sorgente [upstream #1970](https://github.com/AtomicBot-ai/atomic-agent/pull/1970) sono stati applicati con `cherry-pick -x`.

| Sorgente | Commit del fork | Contenuto |
| --- | --- | --- |
| `f9bc5ea54caae5184ad60118b152738fdb7d0d5d` | `523ffd647` | Avviso su completamento riuscito dalla CLI, evento agente, TUI e frame SSE. |
| `864840416620255b9a71f7dbe4ca86071bd51866` | `013c40ff3` | Aspettativa sul trattino lungo con escape. |

Il commit test `428de7a4f` ha registrato **4 FAIL e 2 PASS** su main senza port: tre eventi mancavano nell'agent loop e uno nello stream con estensioni. Dopo i due pick gli stessi seam e i cinque file di test interessati hanno dato 182 PASS. I controlli fork aggiunti hanno poi mostrato **6 FAIL e 1 PASS** prima dell'adattamento, per campi liberi, versioni invalide o supportate e notice in incognito. Il caso effimero era già protetto dal sorgente.

## Comportamento e limiti

Il completamento usa il verdetto di versione già letto dal preflight della stessa istanza CLI. Il runner riceve la stessa selezione del binario, directory e identità dell'adapter su buffered e streamed. Restano il filtro finito di #320/#413, il budget di 3 s e il limite di output di #400, il controllo offline e gli abort prima dell'esecuzione. Il cache del probe mantiene il contratto di processo esistente e richiede riavvio dopo modifica dell'installazione o della risoluzione su PATH. Il port non aggiorna il binario e conserva la selezione del modello Codex W4.2.

L'avviso deriva nome prodotto, minimo e comandi ammessi da CLI e piattaforma. La sola evidenza variabile è una tripletta numerica limitata e sotto il minimo, letta da una riga di versione riconoscibile per l'adapter. Il nuovo avviso ignora preamboli del launcher e si astiene se le righe riconoscibili discordano. Il verdetto legacy di #400 conserva la prima tripletta e i suoi usi precedenti. Il riproduttore R1 ha dato 5 FAIL e 5 PASS prima della correzione. Dopo, sono verdi tutti e dieci i casi adapter e 241 controlli mirati, comprese le proiezioni TUI, agent loop e SSE. Ogni chat ordinaria riceve al più un avviso per CLI finché la sua chiave resta nella cache in memoria, limitata a 500 coppie. Esclusi turni effimeri e incognito. La TUI lo mostra come riga di sistema. Lo stream chat lo manda al proprio caller solo con estensioni. Nessun nuovo evento globale, protocollo desktop, comando eseguito, aggiornamento o login automatico.

La selezione finale di 12 file ha dato 290 PASS. Le fixture usano runner inerti e riproducono la stessa selezione tra probe e inferenza, il limite, il testo fisso e il silenzio per client OpenAI senza estensioni. Quattro file di test sono registrati nel gate Windows. Nessun binario Claude/Codex avviato e nessun servizio modello contattato. Review indipendente e CI remota sono successive a questa candidata locale.
