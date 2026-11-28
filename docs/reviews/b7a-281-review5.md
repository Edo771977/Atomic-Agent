# PR 281 fifth review: bounded export work

Status: current
Owner: docs/reviews/

This continues the [third review](b7a-281-review3.md) on the existing PR branch.
Main `6a3106eb7d1650c93b2e754c26f96ef18724897e` is integrated in `595a0a1c0`.
Earlier receipts remain historical snapshots at their recorded source trees.

| Point | Observed failing control | Correction |
| --- | --- | --- |
| 1 | Six million-blank-line HTML/PDF controls in `export-literal-context.test.ts` hit independent five-second worker deadlines before the correction | Backward suffix scans replace unbounded end-quantified searches. Blank PDF code drawing is batched per page, preserving all empty lines, pages, text positions and shading/bar coverage; plain, quoted and list geometry controls pass before and after batching |
| 2 | All four short-paragraph median ratio controls in `export-work-budget.test.ts` exceeded 1.3 times main before the correction | A shared detector-prefix preflight and known-value subsequence check admit harmless small standalone lines without redaction lexing or fallback. Large, multiline and HTML/fence contexts retain bounded parsing; ASCII-only projection avoids redundant Unicode normalization |

The new detector admission property initially failed 25 tests because the helper
was absent. Synthetic fixtures now cover all detector families, while normal
credential masking remains unconditional. Additional four-format controls retain
short projected known values and code-span newline-to-space presentation.
The previous normalization-call assertions now check actual Unicode-secret
masking beside each syntax character, since ASCII projection can avoid normalize.

An intermediate preflight found only contiguous detector prefixes. Four new
rendered-output tests demonstrated a prefix split by a link could bypass it;
the final preflight uses linear prefix-subsequence scans, including split-prefix
properties for every detector family. Reuse is limited to one small proven
harmless line per document, with fixed known values and no global cache.

The final focused run passes all 968 controls in 27 files, including the entire
error-reporting area. Million-blank-line rendering takes 247–266 ms in HTML and
753–784 ms in PDF. Million-character short-paragraph median ratios to main are
0.747/0.947 for HTML and 0.755/1.044 for PDF. The ordinary 1,000-turn-pair ratio is
0.337. All retained flat-document, open-context and list-context controls pass.

Main's full run intermittently failed the concurrent-writer case in
`src/session/project-decisions.test.ts`, while the branch's full run passed it.
The focused rerun passes all ten tests on both checkouts; both production and
test files are identical. This unrelated failure is retained in the full-run
receipt, rather than counted as a correction or hidden from the comparison.

The requested complete selection, `npx vitest run src/session src/tui src/cli
src/http`, ran on the final source tree
`b65244a3503a060cfe2fefe4ec54a9a605453a5e`: **9,233 passed, 29 failed, 42 skipped**
in 800 files. Fresh main: **8,630 passed, 30 failed, 42 skipped** in 795 files.
All 29 branch failures match main by file and full test name: zero added
failures. The sole removed name is the intermittent concurrent-writer case above.
Neither complete run is described as green. The [machine-readable receipt](b7a-281-review5.json)
records both full failure lists, the reruns and the measurements.

In the complete run, million-blank-line rendering takes 261–269 ms in HTML and
742–825 ms in PDF. Short-paragraph ratios are 0.706/0.927 in HTML and 0.737/0.965
in PDF; 1,000 ordinary turn pairs take 6.381 ms versus main's 16.900 ms (0.378).
All new and retained export controls pass in the complete run too.

`npm run lint`, `npm run imports:check`, `npm run typecheck:tests` and
`npm run docs:check` pass. There are no new type diagnostics (669 explicit existing
debts), runtime import cycles or dependency-boundary exceptions. Author and
committer use the operator's GitHub noreply address for both correction commits.

No dependencies were added. The 20,000-turn HTTP ceiling, destination guards,
ordinary workspace directories, TUI parser and closed provider-error vocabulary
remain unchanged. Existing external Markdown raw-HTML and extreme-nesting
limitations are documented in the [session guide](../../src/session/README.md).
