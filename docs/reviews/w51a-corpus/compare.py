#!/usr/bin/env python3
# Uso: python3 compare.py main.json pr.json  -> stampa le decisioni diverse
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:3])
diff = [k for k in a if a.get(k) != b.get(k)]
print(f"{len(a)} decisioni, {len(diff)} differenze")
for k in diff: print(f"{k}\n  main: {a.get(k)}\n  pr:   {b.get(k)}")
