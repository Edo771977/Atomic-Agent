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
| NFKD, mark/format/default-ignorable removal, NFKC, finite Cyrillic/Greek/small-cap/dotless-i mapping and multilingual words | screen-linux-control.test.ts: refuses sensitive Unicode/multilingual label; every refusal is paired with Salva |
| The actual Python helper uses the same policy | screen-linux-control-label.test.ts: a shared table checks 57 sensitive and 24 ordinary labels, host/Python agreement, fixed domain errors and empty refused stdout |
| Ordinary Unicode and word fragments remain accepted | screen-linux-control.test.ts: Salva, Сохранить, Guardar, Passwortliste, Tokenization, Secretary city |
| Default-off, five levels, Deny, mask/sink and cancellation contracts | unchanged whole screen-linux-control.test.ts and whole screen/prompt suite |

Names/hashes are never normalized for identity comparison. Only sensitivity
matching uses the projection. The confusable mapping and language list are finite and non-exhaustive; this is not complete
Unicode confusable detection. A provider can still lie and native operations are
not an atomic transaction. An unverifiable selection asks the human for a fresh
ordinary choice. Uncertain clicks must not be retried automatically.

## Test-first, mutations and repetition

On unmodified main production code, the extended host file reports **38 passed /
11 failed / 0 skipped**; the independent Python helper cases report **0/9/0**.
The host baseline exposes both swallowed post-click exceptions and label misses.
An initial Python fixture lacked explicit UTF-8 on Windows; that fixture error
was corrected before the helper RED, mutations and repeat series were recorded.

Initial proposal focused files: **58/0/0** per repetition, **20/20** repetitions; real Python
subprocesses are used with simulated GI. Mutations: **9 introduced, 9 killed**:
postcheck-throws, force-complete, host-nfkc, host-format, host-confusable,
language-words, helper-nfkc, helper-format, helper-confusable. Each removes a
constraint independently; restored final files pass after mutation testing.

No native GTK/AT-SPI acquisition is claimed for this night; no user desktop,
Telegram, UI consent or production consumer is exercised. No existing test is
skipped, disabled or quarantined by this change. Filesystem aliases and volumes
are not part of this label/completion change and no path admission is added.
The final report records broader suite totals and the real GitHub CI state.

## Correction requested after f8bec86c8a

12 December 2026. **Simulated** regressions execute installed isolated Python with
fake GI/process identity, alongside the TypeScript host. The same JSON case table
feeds both test files. Each helper case checks the expected result and explicit
TS/Python equality; accepted ordinary names return their original bytes/text.
The host file also verifies each refusal before consent/action and fresh Salva
recovery. No desktop, native click, UI consent or production consumer is executed.

The projection now applies NFKD, removes all marks and format characters plus
default-ignorables, then NFKC, lowercase and the shared confusable map. JavaScript
uses Default_Ignorable_Code_Point; Python uses the explicit requested ranges
U+034F, U+115F–1160, U+17B4–17B5, U+180B–180F, U+3164, U+FE00–FE0F, U+FFA0
and U+E0100–E01EF, in addition to general M/Cf removal. Terms use the resulting
form: contrasena, losenord and the mark-stripped Japanese password word.

The 57 refused labels cover CGJ, BMP/supplementary selectors, Hangul fillers,
combining marks, fullwidth, Cyrillic/Greek including uppercase, small caps,
Turkish dotted/dotless i and the new requested languages. All 24 ordinary labels
are accepted, including Salva/Apri/OK/Annulla/Cancel/Accedi/Login/Invia/Chiudi/
Elimina/Conferma/Сохранить/Guardar/Speichern/Opinione/Spinner/Secretary/Pinned tabs.
The language list is not exhaustive; no universal confusable or Unicode-version
equivalence claim is made. Original names and hashes still bind native identity.
Post-click completed/uncertain and no-retry behavior are unchanged.

Test-first on f8bec86c8a: **102 passed / 94 failed / 0 skipped** → final focused
**196/0/0**, repeated **20/20**. New mutations: **12 introduced, 12 killed**,
all by failing behavioral assertions: host/Python decomposition, mark removal,
format removal and default-ignorable removal; shared Greek, small-cap, dotless-i
mapping and language vocabulary. This is separate from the initial nine mutations.

Required `vitest run src/tools/os/screen src/approval src/prompt`: **1301/0/1**
(passed/failed/skipped). The existing Linux-only pseudo-terminal case in
persona-consent-native.test.ts is skipped on this Windows host;
no test is newly skipped or quarantined. [Counts and every mutation](upstream-import-2026-12-12-night18-click-correction.json).

The previous head's real CI Test workflow failed only W10.2 complete-step cost
(skipped), 64 KiB data arrays, ratio 1.290225373674155 > 1.2. Other jobs succeeded.
That pre-existing job and its assertions are unchanged; no main reproduction or
retry is claimed. New-head CI is read after push and recorded in PR #579 and the
report PR #581 descriptions, without claiming queued/running jobs passed.
