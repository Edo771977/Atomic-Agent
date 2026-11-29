# Corpus di parità W5.1a

Status: current
Owner: docs/reviews/

Materiale di revisione, non codice di produzione. Serve a confrontare `main` con un branch su 7287 decisioni di `os.shell.run`: 347 comandi, i livelli di approvazione 1, 3 e 5, e 7 insiemi di regole salvate.

- `corpus347.json`: i comandi.
- `zz-regshell-probe.test.ts.txt`: la sonda vitest. Va copiata in `src/tools/os/zz-regshell-probe.test.ts`. Sostituisce `startCommandJob` con uno stub e registra la categoria della richiesta e l'esito.
- `run.sh <checkout> <out.json>`: copia la sonda, la esegue con HOME e TMPDIR isolati, poi la rimuove.
- `compare.py main.json pr.json`: elenca le decisioni diverse.

```bash
bash docs/reviews/w51a-corpus/run.sh ../main-checkout /tmp/main.json
bash docs/reviews/w51a-corpus/run.sh . /tmp/pr.json
python3 docs/reviews/w51a-corpus/compare.py /tmp/main.json /tmp/pr.json
```

Risultato atteso per la #307: 0 differenze.
