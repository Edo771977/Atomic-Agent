# Screen contracts

Status: current
Owner: src/tools/os/screen/

Existing screen tools and platform restrictions are described in the [OS tools guide](../README.md#screen-control-macos). The #1680 first slice adds only `screen-element-contract.ts`: a bounded, versioned data snapshot tied to an exact session, app and window generation. Element paths have at most 14 indices, lists at most 200 elements and JSON at most 64 KiB. Frames permit negative multi-monitor coordinates; malformed fields are refused. Sensitive/password-role values are omitted. Returned data is immutable and untrusted; matching owner strings do not prove OS provenance or authorize any action.

An ordinary text value longer than 80 Unicode characters is projected as its first 77 characters plus `...`; it does not discard the snapshot. Controls, type/schema and total-input bounds still refuse malformed snapshots. Sensitive/password values remain omitted. The shared secret detector checks the complete original value before truncation; a detected token in an unmarked field is omitted entirely. Ordinary long prose, slash expressions, package names and web URLs remain visible within the same cap. No screen backend or execution capability is enabled.

`SCREEN_ELEMENTS_CAPABILITY` stays unavailable on every platform. There is no backend, permission probe, accessibility call, input synthesis, registration, cache, renderer or runtime consumer in this slice. Future actions require fresh OS ownership, protected-app, consent and scope checks; this contract cannot substitute for them. The scenario contract is proposed with it in the same PR.

Checks: `npx vitest run src/tools/os/screen src/prompt`; `npm run lint`; `npm run imports:check`; `npm run typecheck:tests`; `npm run docs:check`.

The joint #1680/#1691 sw3 host scenario store adds only canonical persisted data and content-specific trust. [Conformance](../../browser/scenario-store-screen-contract.test.ts) keeps both advertised capabilities false: no real screen backend, permission probe, replay or step execution is added.


Both names and values use the shared detector with `knownSecretsFromEnv()`, including
the agent's active environment credentials. A name keeps its masked text; if marker
expansion exceeds the name bound, the whole name becomes `[redacted:screen-name]`
rather than a cut marker or path. Values containing a detected secret remain omitted.
Ordinary names, slash expressions, package names, URLs and unmatched quotes stay visible.
