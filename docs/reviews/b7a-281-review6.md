# PR 281 sixth review: renderer budget and reference prefixes

Status: current
Owner: docs/reviews/

This continues the [fifth review](b7a-281-review5.md) on the existing branch.
Main `9b5e72d43f3bab5b085aa7e6df41dca3203712d2` is integrated in `7caaeed3d`.
Two documentation conflicts preserve both the shared instruction-path contract
and main's new profile/depth documentation. The source before corrections is
that integration commit, with fifth-review export behavior unchanged.

| Point | Observed failure before production changes | Correction |
| --- | --- | --- |
| 1 | `export-work-budget.test.ts`: two rendered-token budget controls fail, both with a pre-exhausted prefix and with only harmless lines. `export-literal-context.test.ts`: nine million-character unclosed asterisk/underscore/tilde cases fail the three-second limit or the independent five-second worker deadline. The three incomplete-image controls already pass and remain regression controls | Harmless and cached syntax lines consume the same 32K budget before reaching a renderer. Exhausted blocks become literal code; adjacent fallback blocks share a fence and preserve blank separators. This avoids both unbounded inline parsing and excessive separate code tokens |
| 2 | `export-render-redaction.test.ts`: eight failures, Markdown/HTML times four synthetic prefixes, with reference definitions in another block | Reference-label detector projection retains structural underscores alongside the existing known-value projection, covering ghp_, github_pat_, hf_ and sk_live_ without configured known values |

The initial simple closed-emphasis fixtures were already fast. Unclosed
delimiters expose the renderer regression and are used in the final matrix.
Functional tests inspect the Markdown tokens actually offered to renderers,
rather than only spying on the redaction parser, so a shortcut cannot hide work.
Both an entirely harmless document and a previously exhausted budget are covered.

The first budget-only correction fixed the adversarial cases but made the old
short-link paragraph controls exceed 1.3 times main. Coalescing adjacent fallback
blocks restores those controls without bypassing or increasing the budget.

All **990 focused controls pass in 27 files**, including the error-reporting
area. In the complete command the twelve new million-character cases take
86–422 ms in HTML, 140–437 ms in Word and 180–571 ms in PDF. The PDF therefore
meets the requested three-second target too; no new known-limit exemption is used.

The integration seam (`src/agent-profiles`, `task-profiles.test.ts` and
`project-instructions.test.ts`) has 85 passed, three failed and one skipped on
both checkouts. The same three test names fail while setting up symbolic links
with Windows EPERM. No production workaround or test skip is added for them.

Lint, dependency checks, test type checking and documentation checks pass.
There are no new type diagnostics (667 existing explicit debts after main's
integration), runtime cycles or dependency-boundary exceptions. Source verified
by the complete command is `60a23a015d32a25f4729fcb24cff80dfa72fb753`.

The requested command, `npx vitest run src/session src/tui src/cli src/http`,
finishes with **9,260 passed, 32 failed, 42 skipped** in 801 files on the branch.
Fresh main finishes with **8,639 passed, 29 failed, 42 skipped** in 796 files.
All 29 main failures occur under the same file/full test names on the branch.
The three extra branch failures are in `run-agent-approval.test.ts`: the two
concurrent commands create/read/remove the same `tmpdir()/outside.txt` fixture,
and three branch assertions see ENOENT while reading it. The approval/refusal
assertions preceding those reads pass. The test file is identical to main and
this correction changes no CLI/approval/policy code.

Sequential rechecks of that file pass **27 tests with one skipped on each
checkout**, without edits. The [machine-readable receipt](b7a-281-review6.json)
retains the original full-run counts, all failure names, sequential reruns,
integration-seam failures and performance measurements. The complete suites are
not described as green, and the three fixture collisions are not hidden by
substituting a synthetic combined result.

No dependencies are added. The HTTP turn ceiling, destination protections,
ordinary workspace directories, TUI parser and closed report vocabularies stay
unchanged. Existing external-Markdown raw-HTML and extreme-nesting limitations
remain documented in the [session guide](../../src/session/README.md).
