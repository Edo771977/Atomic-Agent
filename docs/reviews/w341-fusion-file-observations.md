# W34.1 Fusion file observations

Status: current
Owner: src/tools/fusion/

Local review candidate based on `2d9e1b73fa782c7bb2d53314b68b23ae3ecab537`. The five source commits were picked individually with `-x`.

| Upstream PR | Source | Fork pick |
| --- | --- | --- |
| #1759 | `a8ca7d90424f17a39480ec976d5e4878a170ab50` | `3c95aec9d745ee464212fec1aa2cdba16a4b98cc` |
| #1759 | `a29150e4c98423aa4654d038afc28e40cbddcccb` | `d25666d6229ae2a6ce971eb84a8caabe92a7a5e7` |
| #1759 | `94fa5848230fc7ec20cd8e4bfa9a76a88fd40dca` | `bb823c7deb226500c245a3aee3d7d7c8b65b9041` |
| #1866 | `cfb52db15ad05100aa30b7564a305f0c53f6e63e` | `e5042e717d36fa3b9a9486c84ce1a3261c2fa67a` |
| #1918 | `8e5ca650cbe7b896897ef3d4be1675ab587f228a` | `3b3dcf1f1819b24cdde11abbcc2387bd450d891e` |

## Coverage

Successful runtime write/edit events contribute bounded path and line-count metadata. A split parent includes its children. The judge retry combines observations from both attempts while retaining the latest verdict. For workspaces, the merge outcome limits reported files to applied paths. A failed in-place task can leave an observed edit. Acceptance receipts, journal, planner outcomes, costs and request-wall measurements keep their existing sources.

The report projects at most 256 paths into the current project, using resolved existing paths, single-line labels of at most 4096 UTF-8 bytes and nonnegative safe integer counts. Removed or unresolvable paths can disappear. These partial counts describe file-tool activity. Candidate, incognito and Shield runs omit the new list. The checkpoint stores only relative names and counts. Recovery of the field requires the same session, nonlegacy birth and project directory. Oversize checkpoint fallback drops the field. A metadata-only retry update cannot settle a new task or charge spend.

## HTTP prerequisite and source limits

The changed-files HTTP frame in #1759 remains deferred. The live Office publication scope in `src/tools/os/office/office-publication.ts` binds a writer allowlist, session, step, batch slot and generation to an in-process publication receipt. It accepts actual Office writer calls. Fusion has no equivalent receipt authorizing a path list for this request, including fresh visibility, egress, session birth and cancellation checks at emission. Reusing the Office grant for Fusion or trusting serializable tool-result fields would cross that boundary. Existing file and Office frames retain their contracts. Both success and failure frame tests cover omission of synthetic Fusion path metadata.

The first #1759 commit covers the local collector, workspace merge and report. Its live frame portion is deferred. The second covers split and retry aggregation. The third preserves failed in-place observations in local results; its all-failed SSE variant is deferred. #1866 and #1918 retain and restore local observations under the fork’s checkpoint policy. The opt-in stream card for carried results also depends on the missing publication contract.

## Verification

The checkpoint fixture failed twice before #1866. After the retry fixture used the fork's actual judge verdict format, a first attempt wrote one temporary file and the next wrote a different file. Both appeared in the live report, while only the second appeared in the checkpoint. The same test now checks the live row, checkpoint and resumed row. Separate red cases covered oversized or malformed metadata and report reuse across a changed birth or directory. Synthetic merge, privacy, cost, HTTP, shared-provider routing and critical-path fixtures exercise the adjacent contracts.
