#!/bin/bash
# Uso: bash docs/reviews/w51a-corpus/run.sh <checkout> <out.json>
# Esegue le 7287 decisioni (347 comandi x livelli 1/3/5 x 7 insiemi di regole)
# con il vero os.shell.run e ApprovalGate; l'esecuzione e' sostituita da uno stub.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(cd "$1" && pwd); OUT=$(realpath -m "$2")
H=$(mktemp -d); TMP=$(mktemp -d)
cp "$HERE/zz-regshell-probe.test.ts.txt" "$T/src/tools/os/zz-regshell-probe.test.ts"
trap 'rm -f "$T/src/tools/os/zz-regshell-probe.test.ts"; rm -rf "$H" "$TMP"' EXIT
cd "$T" && HOME=$H TMPDIR=$TMP PROBE_CORPUS="$HERE/corpus347.json" PROBE_OUT="$OUT" npx vitest run src/tools/os/zz-regshell-probe.test.ts
