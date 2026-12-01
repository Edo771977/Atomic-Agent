# W4.3a: identità Linux durante correzioni dell’orologio

Status: current
Owner: docs/reviews/

La stessa identità Linux boot UUID/start ticks resta valida quando una correzione del wall clock cambia il tempo di avvio in millisecondi derivato da btime. Il controllo dei tempi derivati viene applicato solo quando non sono disponibili due start ID non vuoti. ID divergenti continuano a rifiutare il PID anche con tempi coincidenti; self, parent, image e fallback restano invariati.

Il difetto è riprodotto sulla testa revisionata `45552d7b1` prima della modifica. Main `d49bfea1a` è stata unita prima dei test; le modifiche a provider/memoria sono solo il merge. Il fix e le prove sono nello stesso commit con indirizzo noreply.

## Test prima del codice

I quattro fail-before sono i confronti con salto di -1000/+1000 ms e la verifica che inspectEnginePidStop conservi entrambi i file negli stessi due casi. I test aggiuntivi coprono boot diverso, ticks diversi, tempi coincidenti, scarto del PID riusato, self/parent/image, fallback senza ID ai limiti +/-10 ms e ID mancante da un solo lato. Il file era già critico nel gate Windows: nessuna nuova classificazione, esclusione o quarantena.

La prova nativa Linux usa Node 26.13.1 in un contenitore senza rete e un nostro processo reale, ricavandone il vero boot UUID/start ticks. Simula solo il tempo derivato, senza modificare l’orologio del sistema: sul modulo della testa precedente passano 2 casi e ne falliscono 4; sul modulo corretto passano tutti e 6. Il processo temporaneo è fermato tramite il suo handle e il contenitore è rimosso dopo ogni prova.

## Verifica

Lint, imports:check e docs:check passano. Il typecheck locale presenta soltanto la nota variazione testuale del registro (CompletionResult diventa ... in due occorrenze preesistenti), senza modifica del registro né nuovi errori nelle aree toccate.

Selezione mirata: **74 passati, 0 falliti, 0 skip**, 4 file. Node 25.7, un worker e limiti CI: **74 passati, 0 falliti, 0 skip**, 4 file. Selezione completa Windows richiesta: **2972 passati, 11 falliti, 53 skip**, 246 file. 

Gli 11 fallimenti della selezione completa Windows hanno esattamente gli stessi nomi del confronto su main della revisione precedente; i relativi file di test e codice nelle aree selezionate sono invariati nella base d49bfea1a. Il report completo non viene dichiarato verde. Nessun errore nelle nuove regressioni.

[Risultati e nomi dei test](w43a-linux-start-id.json).
