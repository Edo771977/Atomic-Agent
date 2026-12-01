# W14.1c: per-tool context detail

Status: current
Owner: docs/reviews/

Upstream #2013 has two source commits from two merge edges: `29fc501805dd0df39e25036e42d32b7198e3f20c` and `a603407e09bef9bb9f383c811f7f3606735cb78e`. They are imported separately with `cherry-pick -x` as `2f9165a3e` and `06ecbfd80`. W14.1b was merged first in fork #361; its finite/nonnegative reserve guard remains, without importing W2.5's packer.

The preventive tests in `86f25a747` fail on main: local/cloud readouts omit the schema parts, HTTP omits them, and `/context detail` opens the ordinary panel. The new schema-measure module is absent. Before fork adaptations, the first import also fails the full-name sentinel and empty-schema tests. The existing slash-palette fixture fails before the second source commit.

The fork preserves these contracts:

- Text cannot authorize names. `contextMcpTools` is captured from structured descriptors; a fake tool in a summary or skill cannot become a row even inside an authorized server. Unknown headers retain fixed labels. Schema wire names must resolve to one of the descriptors being measured. The sentinel tests cover prompt/skill bodies, schemas and disabled MCP env/header/argv configuration.
- Legacy snapshots without full tool metadata retain coarse server rows. HTTP keeps its existing chat scope and private/unknown visibility checks; no new route is added.
- Local native schema reserves use the role's tools before step narrowing; cloud reserves use the step's tools. Empty arrays retain zero cost. Grammar fallback clears stale schema parts. The project row, complete cloud pressure, context fields and finite reply reserve remain unchanged.
- Diagnostic measurement does not mutate the built prompt, native array or stable-prefix bytes. Section parts and per-server tool costs sum exactly to their parent.
- The fork's existing ellipsis for coarse labels is retained. A separate per-tool label formatter cuts on grapheme boundaries and pads in terminal cells. Its preventive rendering test fails on a split emoji before the correction, and also covers combining marks, CJK and joined emoji. `string-width` is promoted to a direct dependency at the already-locked 8.3.0 artifact and integrity; no package version, artifact or install hook is added.

The complete requested six-area command, plus the inference schema-budget seam, completed on `0b85cc08d`: 10,444 passed, 18 failed and 17 skipped. Every failure reproduces on clean main `cb4651ea2`: three Windows symlink EPERM cases, eight token-registry assertions, six HTTP chunk-parser failures and one POSIX-path egress assertion. No exclusion or permission guard was changed. The PR reports these as local failures, not green checks; the complete Linux and Windows CI gates must pass on the final head.

Independent Codex review uses a separate agent and external fixtures, including overlapping HTTP requests, forged names, canonical-name collisions, grammar fallback, legacy snapshots and 2,000 exact-apportionment cases. It found the Unicode rendering issue corrected here; final-head confirmation and CI evidence are recorded in the PR. No Claude or real/paid inference is used.
