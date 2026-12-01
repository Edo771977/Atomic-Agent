# W27.1: corrections after independent review

Status: current
Owner: docs/reviews/

The independent review of #366 at `269b38b135b1d5f36b3f06fa6bc56d9149b05a21` identified three reproducible issues. These are implementation corrections and author validation, not a new independent review or approval. #2051 remains unstarted.

| Finding | Separate correction | Fail-before evidence |
| --- | --- | --- |
| P1: auxiliary routing ID used as persistence owner | `4594c738a` | Six semantic cases in `usage-history-ownership.test.ts` fail: ordinary /btw omitted, ordinary aliases authorize private/draft/unowned calls, and unary/streamed calls accept a replacement owner birth. The seventh HTTP case also fails after rerunning with loopback access: deleting/recreating the distinct auxiliary alias persists the still-private source reply. `step-inference.test.ts` independently fails because normal steps do not yet declare the owner. |
| P2: default model classifies the served model | `554fa6190` | Three `runtime-inference.test.ts` cases fail: paid served model on a gateway is local in unary and stream paths; the inverse case borrows a priced default for an unpriced served model. The reported bill remains separately tested. All 40 inference tests pass after correction. |
| P2: embedded private locations survive label projection | `62173583a` | Six initial parameterized cases fail for both provider and model labels, covering embedded URL, drive, POSIX, UNC, file URL and an @-delimited root. Three further failures against an intermediate pattern cover Unicode delimiters, a rooted Windows path and preservation of the old drive-relative projection. Four ordinary model-ID controls stay readable. The final store/report/I/O run passes 48 tests. |

## Explicit owner and birth

The internal step contract now carries an explicit history owner independently of routing/breaker identity. Normal step preparation sets it; repair/continuation spreads preserve it. /btw passes the true source chat or explicit null for a draft. It does not change /btw routing or request-budget ownership. Routing IDs alone never authorize history, even if a real ordinary chat has that exact name. No prefix inference or alias lookup is added.

The fallback seam captures a completion observer before inference, for unary and streaming calls; direct Fusion captures the same recorder before its async model resolution/provider call. The privacy policy resolves the existing explicit worker mapping once and captures one stored owner birth. SessionStore obtains birth and privacy in one SQL snapshot without loading the transcript. A denied admission cannot become allowed later. Completion rechecks that exact birth, privacy and active incognito mark. Deleted/recreated owners, unreadable state and new private marks fail closed. No owner/birth metadata is stored in history or copied to provider requests.

The checked-in HTTP regression recreates the review sequence with a real SessionStore, incognito cleanup and HTTP handlers. The source remains private; the unrelated alias is deleted and recreated with another birth; the pending provider signal is not cancelled; HTTP returns 200; history stays empty. This isolates the history decision from cancellation. Ordinary foreground /btw without an alias is counted once. The existing usage seed/forward/resume test remains intact.

The initial HTTP run encountered sandbox EACCES on loopback and timed out; that infrastructure failure is not counted as fail-before evidence. The identical focused test was rerun with loopback access and failed on the history assertion before the fix. No test skip, quarantine or diagnostic-debt allowance is added.

## Served pricing and private labels

History uses the actually returned model's verified pricing to classify a private gateway. It retains separate provider-reported dollars and estimates and preserves the positive-reported-bill override. The preexisting default-based daily-budget admission helper is unchanged; the finding concerned its reuse by the new history recorder.

Label projection recognizes schemes and drive/UNC references inside a label, and rooted path tokens after punctuation/Unicode delimiters. It also retains the old leading drive projection. Publisher/model and ordinary model suffixes remain readable; hidden labels still fold into coarse aggregate rows. The live known-secret projection and existing byte/control-character bounds remain.

## Busy timeout and main integration

The SQLite busy timeout is configured to 250 ms. It is not a wall-clock budget for record(): opening/validation, lock/recovery work, filesystem operations, fsync and rename retries add elapsed time. The independent storage report measured contested calls at 343–369 ms. No absolute 250 ms end-to-end ceiling is claimed. Refusal remains best effort and does not retry/fail the model completion.

The corrections were committed separately before merging current origin/main `fb3763f975f64e03520bc95d6c158fd6621875ff` in `88dc193b0`. The merge was conflict-free and preserved the other series' code, triage, fork-differences and Windows manifest entries. The dependency lockfile was unchanged. New ownership/side-question/step seam suites are whole-file Windows manifest entries beside W27.1.

Current commands and results are in [review verification](w271-review-verification.json). The [initial provenance and verification](w271-local-usage.md) remain historical evidence for the original candidate. Review/merge remain with the independent Codex review and w11 coordination; no self-approval or merge of #366 is performed.
