# Night 18: Linux click completion and labels

Status: current
Owner: docs/reviews/

12 December 2026; base main 179e99ea02. This corrects the already merged #572
host API. It adds no consumer, tool, option, catalog/grammar/prefix byte or input
operation. Disabled behavior and approval requirements remain main's behavior.

## Constraints and tests

All behavioral proofs here are **simulated**. The helper-label cases execute
installed isolated Python with a fake GI/process tree, never a desktop or click.
UTF-8 is explicit in the Windows test process, matching the Linux helper's locale.

| Constraint | Executable specification |
|---|---|
| completed only after post-click identity and host selection succeed; no retry | screen-linux-control.test.ts: keeps completion uncertain when the post-click identity throws / selection throws / invocation false / identity changed; each recovers to an ordinary completed action |
| NFKC, format characters, common Cyrillic lookalikes and multilingual words | screen-linux-control.test.ts: refuses sensitive Unicode/multilingual label; every refusal is paired with Salva |
| The actual Python helper uses the same policy | screen-linux-control-label.test.ts: all nine hostile labels refuse with the fixed domain error and empty stdout; Salva, Сохранить and Start tokenization remain accepted |
| Ordinary Unicode and word fragments remain accepted | screen-linux-control.test.ts: Salva, Сохранить, Guardar, Passwortliste, Tokenization, Secretary city |
| Default-off, five levels, Deny, mask/sink and cancellation contracts | unchanged whole screen-linux-control.test.ts and whole screen/prompt suite |

Names/hashes are never normalized for identity comparison. Only sensitivity
matching uses the projection. The Cyrillic mapping is finite; this is not complete
Unicode confusable detection. A provider can still lie and native operations are
not an atomic transaction. An unverifiable selection asks the human for a fresh
ordinary choice. Uncertain clicks must not be retried automatically.

## Test-first, mutations and repetition

On unmodified main production code, the extended host file reports **38 passed /
11 failed / 0 skipped**; the independent Python helper cases report **0/9/0**.
The host baseline exposes both swallowed post-click exceptions and label misses.
An initial Python fixture lacked explicit UTF-8 on Windows; that fixture error
was corrected before the helper RED, mutations and repeat series were recorded.

Final focused files: **58/0/0** per repetition, **20/20** repetitions; real Python
subprocesses are used with simulated GI. Mutations: **9 introduced, 9 killed**:
postcheck-throws, force-complete, host-nfkc, host-format, host-confusable,
language-words, helper-nfkc, helper-format, helper-confusable. Each removes a
constraint independently; restored final files pass after mutation testing.

No native GTK/AT-SPI acquisition is claimed for this night; no user desktop,
Telegram, UI consent or production consumer is exercised. No existing test is
skipped, disabled or quarantined by this change. Filesystem aliases and volumes
are not part of this label/completion change and no path admission is added.
The final report records broader suite totals and the real GitHub CI state.
