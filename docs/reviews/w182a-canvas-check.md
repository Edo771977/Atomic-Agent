# W18.2a: canvas-only part A of upstream #2081

Status: current
Owner: src/tools/canvas/, docs/reviews/

Only A is authorized: compile-only diagnostics, bounded work/bytes, cancellation
and checked new-file publication. B/C/D (UI data, catalog/TUI, transport/host)
remain proposals, not assigned implementations. Trash #381 stays separately
frozen at `aa3179f284002d61bb12d893d99084704f0a98d7` during its own review.

## Baseline and complete provenance

Fresh fork main: `054301c2bb22d6499856cfd4465d7437a8b0b69e`.
No matching source trailer or adapted checker/UI port was found in the prior
read-only analysis, current code and open-PR/issue inventory. Existing
`canvas.render` was retained rather than reimported.

The [complete machine-readable ledger](w182a-canvas-source-map.json) records every
source file, blob and hunk header, whether retained or omitted, all M parents,
the separate INT, the original 40-hex source IDs and the fork commits.

| Source S | Fork / disposition |
| --- | --- |
| `d49c018f5d0c611f65be8b7e7f9262037647e1cf` | `1674e765fe74d68109eaa981239834b67328ae75` — **PARTIAL** |
| `b4411398175b953eaabf3f7d28629b023c272d6c` | `bc1bfb52f56326c8b0ce559396c0d24f917c0ed3` — canvas never-executes test strengthening |
| `06b5c6b59f71ae0b291a9e164f8582523eee5736` | Deferred: UI-driven grammar caps; fork caps and verify exception unchanged |
| `a170740a935114d65d82c580c6a0083b63791c16` | `b27e310026eacd4779b4584437c1051f4e98ca0f` — V8 diagnostic-line fixture |
| `d5b1f084417a80b36759d330618a7ad622b1cd03` | Deferred: UI descriptor and UI test, absent from A |

The source branch is five linear S commits, no MB, from
`e89b59033db3494c0ffa6a3bc1786ba17c4ba894` to S5.
Its full net diff is 25 files, +741/-8. M edges are
`4ca3046a8437dad88c8edb231c2f66d189a708e7` (S1/S2),
`ccdfc04cc5a77a6916ad885d5c592cea7267bcad` (S3/S4), and
`0bae6222ba6c439a692641b01d3370319c9bfc96` (S5).
No merge tree is imported. The first M resolved README/worker-policy-test
conflicts; those UI surfaces remain omitted here.

S1 was applied using `git cherry-pick -n -x`, then all 21 non-canvas paths were
restored to the fork HEAD before committing only the three canvas paths, with
original author/date, exact source trailer and an explicitly PARTIAL subject/body.
This retains **5 hunks** and omits **26 hunks**, fully enumerated in the ledger.
The other two selected S use separate ordinary `cherry-pick -x` commits.
Original authors and own committers use noreply addresses.

Omitted surfaces include grammar membership, resource class, all UI modules,
descriptors/schemas/compact forms, runtime registration, HTTP frame, Fusion
policy, TUI card renderer and tool catalog count. INT
`4c46c81f769c0cf68d330e11c586d41604e5fde3` changes 129 to 137 for UI plus
unrelated app/task tools and is deferred; no 137 count is imposed.

#1821 S `cd935c761a2c7b14e5c6600c2d0584da28c9d9d1`, M
`d83266675b2c202044629d172440fefee4151fbb`, remains deferred: it advertises
a host bridge not demonstrated in this fork. The diagnostic has no technical
dependency on that bridge, so authorized A precedes those descriptions.
Desktop #1823/#2088, UI rendering, PNG publishing, MCP Apps and auto-send are
outside A. W18.1/#364 and its PPTX files/contracts are untouched.

## Tests before code and adaptation

Test commit `0802bea0e02d704a50ca9462ce47b6e5048a0c7b` precedes every pick and production edit.
On the clean baseline, the two complete permanent files produced **13 functional
failures and two passing controls** (15 tests), outside the sandbox so the
directory junction was actually switched:
- `canvas-render-boundaries.test.ts`: Unicode and aggregate input bytes,
  escaping-expanded page bytes, valid-script count, unterminated blocks,
  single/aggregate classic-source bytes and invalid JavaScript.
- `canvas-render-write-races.test.ts`: pre-abort, gate abort, post-write abort,
  changed parent and foreign replacement.
- Compile-without-execution and a foreign file created during approval already
  passed on baseline; they are controls, not claimed fail-before cases.

Pure selected source passed its 17 original tests; the 15 permanent tests then
had 12 failures and three passes because invalid JS was now refused before the
gate. Source S2 is test strengthening and S4 a fixture correction, not claimed
new production fixes.

Adaptation `cf41229b92a8dffdef87eb1c5d6272ab12b6fc07` adds input/page/script work bounds, a monotonic scanner,
factual source diagnostics without a no-network promise, abort normalization,
canonical-parent and file-identity checks, owned-handle byte verification and
a receipt retained through the final asynchronous boundary. All **32 tests in
four canvas files pass**, including the real switched junction. No browser,
provider or model was used. The checker only constructs `vm.Script`; it is not
presented as a security sandbox.

The [module guide](../../src/tools/canvas/README.md) records exact limits,
normalization, skipped script types, explicit-artifact incognito behavior and
residual OS/crash/ACL/partial-file limitations. No HTTP/sidecar frame, grammar,
catalog, approval-policy, shell, verify, vision, memory or PPTX code is changed.

## Setup and final verification

Dependencies were installed from the existing npm cache with
`npm ci --offline --ignore-scripts --no-audit --no-fund`: 557 packages, no
download or install script. better-sqlite3 13.2 includes
`prebuilds/win32-x64.node`; an in-memory SELECT verified it directly.
No native build, browser install or provider access was needed.
Package and lockfile are unchanged by the A delta.

Integration passed 260 tests in eleven complete files: runtime catalog (37),
catalog conformance (8), existing stream frames (12), worker policy (6),
egress (131), read scope (10), input guard (17), input identity (6), replacement
guard (26), reply attachments (2) and Windows manifest (5). Combined with the
four canvas files, this is **292 tests in fifteen files**, run serially through
one worker. The quarantine registry self-test passed ten checks. The integration
selection uses fake browser/provider boundaries and inert Node commands; no
browser, model/provider, installation or download was started by these checks.

The four canvas files are registered together beside the existing runtime
catalog entry in the Windows manifest. All existing registrations and thresholds
are retained. No unrun full CI or independent-review result is claimed.

| Required local check on the initial base | Result |
| --- | --- |
| `npm run lint` | Pass |
| `npm run imports:check` | Pass: 2,836 modules, 11,899 local edges, zero cycles/exceptions |
| `npm run typecheck:tests` | Pass: 5,688 roots, 133 test TSX, 665 existing explicit debt diagnostics; no new errors/allowances |
| `npm run docs:check` | Pass: 426 active files, 21 instruction files; links/metadata/pointers/archive coverage valid |

This is an implementation receipt for independent review, not an approval.

## Fork-main integration before publication

Main was fetched once at the publication boundary and had advanced to
`0cdfefb8f52964ebfc5a7312e4becd3c317c7add`, including W18.1/#364, local
usage/#366, sidecar/#372 and context detail/#371. Fork merge
`1eea7b869a40467d01747e9b6b0fd6d26383b417` retains those additions.
The only conflict was two adjacent triage rows: main's W18.1 row and this
branch's W18.2 row were both kept. All 402 main manifest registrations remain.
There is no canvas/PPTX source conflict or own change to PPTX, compact forms,
grammar, HTTP, runtime or workflow thresholds against that integrated main.

Main promotes string-width 8.3.0 to a direct dependency. A second
`npm ci --offline --ignore-scripts --no-audit --no-fund` aligned the complete
new lockfile from cache (557 packages); SQLite's in-memory SELECT passed again.
This is inherited main setup, not an A dependency addition. No binary download,
native build, browser or provider was used.

On the integrated head, 32 canvas tests, four inherited PPTX catalog-stability
tests and six inherited historical text-contract tests pass (42 in six files).
The same eleven integration files pass another 260 tests. Final total:
**302 tests in seventeen files**, plus ten registry checks, sequentially through
one worker. The inherited contract tests are exercised without editing their
PPTX code or historical fixtures.

| Required local check after integration | Result |
| --- | --- |
| `npm run lint` | Pass |
| `npm run imports:check` | Pass: 2,851 modules, 11,954 local edges, zero cycles/exceptions |
| `npm run typecheck:tests` | Pass: 5,726 roots, 134 test TSX, 665 existing explicit debt diagnostics; no new errors/allowances |
| `npm run docs:check` | Pass: 431 active files, 21 instruction files; links/metadata/pointers/archive coverage valid |

## Temporary-directory alias portability

After opening the PR, a real Windows junction used only as the child test
process's TEMP/TMP reproduced one failure in the existing chart test: its
expected path retained the alias while the returned path correctly used the
canonical directory. The fixture now canonicalizes its newly created temporary
directory with `realpathSync`. Production and the exact record/content assertions
are unchanged. The RED log is `w182a-red-temp-alias.log` outside the repository;
the targeted run failed one test with ten deselected tests before this edit.
After the fixture correction all eleven tests pass with a normal temporary root
and again through the real junction (zero skips). The alias exists only for the
child fixture and is removed afterwards; no global TEMP/TMP setting is changed.
`typecheck:tests` passes again with the same 665 existing diagnostics and no new
errors; `docs:check` passes again. The earlier production lint/import checks
remain applicable because this follow-up changes only the test fixture and this
receipt. The published branch is then frozen for independent review.

## Independent R1: closed script diagnostics

R1 reviewed frozen head `ad4565130971e52e3fcbc5a68229aab95c331e4e` and found
two new-checker output defects: clipping a V8 duplicate-declaration message
before canonical masking leaks a long known credential's prefix (P1); an
invalid-regexp message echoes arbitrary source instructions as ordinary tool
feedback without framing/taint (P2). The reviewer evidence is the external
`review-378-ad456513-20261201/review-summary.json`; it is read-only input.

Before production changed, two distinct permanent tests were added to the
already registered `canvas-script-check.test.ts`. The definitive RED run
`w182a-r1-red-diagnostics-final.log` has **two functional failures and six
passing controls**. The first uses a synthetic >500-character identifier held
as a known environment credential, proves canonical whole-credential masking,
then exposes its >100-character prefix in registered-tool summary/fullOutput.
The second uses the real invalid regexp containing source instructions and
checks both local and cloud results. Cloud promotes the transient fullOutput
into summary; its absent transient field is asserted separately. An initial
test-setup assertion on that absent field was corrected and the RED repeated
while production was still unchanged; it is not counted as a product defect.

One cohesive fix closes both findings at their common source: the checker now
returns the fixed phrase `classic JavaScript compilation failed` and numeric
script/line coordinates. It never returns V8 names/messages, source excerpts,
identifiers or stacks, and does not clip source-derived text. Removing that
content avoids both prefix leaks and instruction promotion, so this path needs
neither an additional masker nor an untrusted-content fence/taint callback.
The script-line fixture now asserts that exact closed diagnostic. Existing
canonical credential masking remains unchanged; no unmerged #368 code is used.

Only the checker, its existing test file, module guide and these receipts are
changed. There is no registry metadata, saved-HTML, writer, renderer, UI, PPTX,
protocol, process or source-selection change. Original S/hunk inventories and
all four Canvas manifest registrations remain intact. Fewer parser details are
reported by design; script and line still locate the code for correction.

After the fix, the four Canvas files pass **34/34** tests. Six focused output
consumer/contract files pass another **46/46**: tool-output-secrets (14),
untrusted-text (7), runtime tool-contract composition (3), conformance (8),
Windows manifest (5) and result-compressor (9). Total for this R1 delta:
**80 distinct tests in ten files**, zero skips, one worker sequentially, plus
**10/10** registry self-checks. The original 302-test integration above is
historical; it is not claimed as rerun for this diagnostic-only delta.

The GREEN logs are external `w182a-r1-green-canvas.log`,
`w182a-r1-green-seams.log` and `w182a-r1-green-quarantine-registry.log`.
No installation, browser, provider, renderer or global suite was used.

| Check repeated for the R1 fix | Result |
| --- | --- |
| `npm run lint` | Pass |
| `npm run imports:check` | Pass: 2,851 modules, 11,954 edges, zero cycles/exceptions |
| `npm run typecheck:tests` | Pass: 5,726 roots, 134 test TSX, 665 existing debt diagnostics; no new errors/allowances |
| `npm run docs:check` | Pass: 431 active files, 21 instruction files; links/metadata/pointers/archive coverage valid |

## Independent R2: scanner-owned tag coordinates

W3's R2 on `c4fc6edbcd52a4c4b7b0d40e6f5ff45eb62b0738` confirms the two R1
leaks closed, then identifies one P2 in the older coordinate extractor. V8
honors a script's `sourceURL` as its stack resource name; the previous filename
search interpreted a suffix inside that untrusted name as a compiler line.
A three-line page therefore reported line 1000000, and a 400-digit suffix
became Infinity. This coordinate bug preceded the R1 fixed-message change.
The external read-only report is
`review-378-r2-c4fc6edb-20261201/review-summary.json` (SHA-256
`0A4D7717E73DD15DE47223017CD19B160F059D83627D049EEB1040F5615E98C4`).

Before production changed, the existing registered checker test file gained
nine cases: two direct sourceURL reproductions, two registered-tool cases
covering both local summary/fullOutput and cloud promotion, and five scanner
position contract cases covering LF, CRLF, CR and Unicode line/paragraph
separators with a preceding skipped script. The RED log
`w182a-r2-red-coordinate.log` has **nine failures and eight passing controls**.
Four failures reproduce the impossible/nonfinite sourceURL coordinates; five
pin the intended tag-start position instead of the compiler-error location.
They all concern the same coordinate contract, not nine independent findings.

The single fix removes stack extraction and never reads the caught compiler
error. Both script number and tag location come from the bounded scanner.
The output explicitly says `tag starts at page line N`: this is the opening
tag's position, not a purported exact error line. CRLF counts once; CR, LF and
the two Unicode separators each count once. No number supplied through
sourceURL is parsed or clamped. The former V8-line fixture now expects the
honestly labelled tag-start anchor. The fixed diagnostic remains unchanged;
no raw message, stack, identifier, URL or source text returns to the output.

The four Canvas files pass **43/43** tests, including all R1 leak, compile-only,
budget, cancellation and writer controls. The same six output/contract consumer
files pass **46/46**; total **89 distinct tests in ten files**, zero skips, one
worker sequentially, plus **10/10** registry self-checks. Logs are the external
`w182a-r2-green-{canvas,seams}.log` and
`w182a-r2-green-quarantine-registry.log`.

The change stays inside the checker, its existing test file, module guide and
receipts; writer, render pipeline, UI, PPTX, protocol, dependencies, source
inventory and manifest registrations are unchanged. Trash remains untouched
on its separate frozen branch. This revision is prepared as a **local frozen
head for R3 before push**; it is not an independent approval or a port merge.

| Check repeated for the R2 coordinate fix | Result |
| --- | --- |
| `npm run lint` | Pass |
| `npm run imports:check` | Pass: 2,851 modules, 11,954 edges, zero cycles/exceptions |
| `npm run typecheck:tests` | Pass: 5,726 roots, 134 test TSX, 665 existing debt diagnostics; no new errors/allowances |
| `npm run docs:check` | Pass: 431 active files, 21 instruction files; links/metadata/pointers/archive coverage valid |

## Windows CI: native canonical temporary fixture

The final Windows job on `d31a27ed66509a115ba77c6bdc2e667e33c3e2dc`
([Test run 46647308375, job 142641854673](https://github.com/Edo771977/Atomic-Agent/actions/runs/46647308375/job/142641854673))
reports 14,069 passed, three failed and 46 skipped. The three failures are all
in the existing `canvas-render.test.ts`: bar chart, fragment/whole document,
and the no-overwrite `-2` suffix. Each expected a path under `RUNNER~1`, while
the writer correctly returned its canonical `runneradmin` spelling.

The fixture already used `realpathSync`, which fixed ordinary junctions in the
earlier alias follow-up. That JavaScript implementation did not provide the
same Windows canonical spelling as native realpath. The one-line correction
uses `realpathSync.native` only when creating the owned temporary directory,
matching the writer's existing `fs/promises.realpath` behavior. All exact path,
record and content assertions remain; there is no basename/regex comparison,
skip or production change.

Before that edit, a real junction to an owned directory with alternate case
reproduced the exact three failing cases: **3 failed / 8 passed** in
`w182a-win-path-red.log`. The probe checked identical device/inode and different
JavaScript/native realpath strings before starting Vitest. TEMP/TMP changed
only in the child environment. This is a genuine junction/canonical-spelling
reproduction, not a local 8.3 reproduction: the initial short-name query did
not succeed and is not evidence that short names were unavailable. Its memo
and the successful junction precheck are retained as external evidence.

The separate write-race file owns its own temporary fixture and shares no
creation helper with this file. Writer, limits, archives, classification,
manifest and all other production sources remain unchanged. W14.4 remains
read-only analysis/deferral; no #1869 code is part of this follow-up. This
revision is prepared locally for coordinator inspection before push/new CI.

After the fixture correction, the entire file passes **11/11 normally** and
**11/11 through the real case junction**, zero skips. Those are eleven distinct
tests executed twice, not 22 distinct tests. Logs are the external
`w182a-win-path-green-{normal,alias}.log`; separate RED/GREEN probe memos preserve
the path identities, canonicalization differences and checked cleanup. No parent
TEMP/TMP setting or short-name filesystem configuration was changed. Only this
file was rerun; unrelated race suites and previous broad/static results are not
claimed as repeated. Documentation validation is repeated for this receipt.
