"""Run explicitly, with synthetic strings only."""
from unittest.mock import Mock, patch
from validation import assess, variants, read_image

assert assess("12", "12", "12") == (False, False, False, False)
assert assess("12", "13", "12") == (False, False, True, True)
assert assess("12", "13", "13") == (False, False, False, True)
assert assess("03 14", "03 14", "14 03") == (False, False, True, False)
assert assess("", "100", "  ") == (False, True, True, True)
assert assess("via", "via", "via") == (False, False, False, False)
assert assess("via", "via", "")[1]
assert not assess("una via blu", "una via blu", "")[1]
assert assess("", "<<NESSUN TESTO>>", "") == (True, True, False, False)
assert not assess("via", "<<NESSUN TESTO>> via", "via")[0]
assert variants("small") == ["base", "mark", "2048", "tiles"]
assert variants("layout") == ["base", "mark", "columns"]

for reason, expected in [("length", "incomplete"), ("stop", "stop")]:
    choice = dict(message=dict(content="Prova"), finish_reason=reason)
    with patch("validation.frames", return_value=[Mock()]), patch("validation.port", 1, create=True), \
            patch("validation.request", return_value=dict(choices=[choice])):
        assert read_image(b"", "base", float("inf")) == ("Prova", expected)

# Optional audit of the published CSV against both local manifests.
if __name__ == "__main__":
    import csv
    import hashlib
    import json
    from pathlib import Path
    import sys
    from validation import CPU, words

    if sys.argv[1:]:
        data, current, previous = map(Path, sys.argv[1:])
        expected = {}
        for series, root in [("main", current), ("old", previous)]:
            refs = json.loads((root / "refs.json").read_text("utf8"))
            for name, meta in refs.items():
                key = Path(name).stem
                if series == "main":
                    runs = [("2gpu", "6"), ("4gpu", "6")]
                    if key in CPU:
                        runs.append(("2cpu", "6"))
                elif key in ("columns", "tiny", "blank", "hidden"):
                    runs = [("2gpu", "6"), ("4gpu", "6")]
                    if key == "columns":
                        runs.extend([("2gpu", "1"), ("2cpu", "6")])
                else:
                    continue
                assert hashlib.sha256((root / name).read_bytes()).hexdigest() == meta["sha"]
                for model, threads in runs:
                    for host in ["Windows", "Linux"]:
                        for mode in ["ocr", *variants(meta["group"])]:
                            for i in "123":
                                expected[series, model, threads, host, key, mode, i] = meta
        assert len(expected) == 2466
        with data.open(encoding="utf8") as f:
            for row in csv.DictReader(f):
                meta = expected.pop(tuple(row[k] for k in "series paired threads os id mode run".split()))
                assert row["engine"] == ("ocr" if row["mode"] == "ocr" else row["paired"])
                assert row["input_sha256"] == meta["sha"] and row["lang"] == meta["lang"]
                assert row["group"] == meta["group"] and int(row["words"]) == len(words(meta["ref"]))
                assert int(row["chars"]) == len("".join(words(meta["ref"])))
                assert row["finish"] in ("stop", "exit", "incomplete")
                assert len(bytes.fromhex(row["output_sha256"])) == 32
        assert not expected
