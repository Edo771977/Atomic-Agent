# W14.1a: project instruction token counts



Status: current

Owner: docs/reviews/



Base: origin/main `624a424f9`, fetched 29 November 2026. Imported upstream #1935 source `ca17fdb5e1564e9ab99838c4e6b648b45e3f6398` with `cherry-pick -x`.




**Initial import snapshot.** The behavior and validation below describe the first import, before review corrections. For the current contracts, commits and final results, see the [W14.1a review follow-up](w141a-review-followup.md).

## Behavior and fork adaptation



The local total now includes the project instructions already deducted from the conversation budget. Both local and cloud expose optional tokens.project; cloud's total already counts the text and receives no second addition. /context uses the fixed label “project instructions”. Existing local truncation and full cloud instructions remain unchanged; equal rendered content has equal token counts.



The cherry-pick conflict occurs only because the upstream test insertion is adjacent to the fork's much larger existing project suite. The fork's whole suite and the two test-first upstream assertions are kept. Production changes applied without conflicts. The fork's structured MCP namespace allowlist, count-only diagnostics, HTTP scope and private/unknown session concealment are retained.



## Test-first evidence



Before import: both upstream session tests fail with an absent count. The additional prompt test fails with undefined instead of 95 tokens. Four HTTP role cases fail because the project instructions row is absent. These tests also assert no project name, instruction sentinel or forged MCP label appears in diagnostics. SHA-256 hashes of the stable prefix are identical before/after adding project instructions and across local/cloud; cloud total is checked against its complete existing text formula so the new field cannot double count it.



The new prompt test is classified as whole-file critical in the Windows gate. HTTP tests retain #310 visibility: viewer is denied, other named roles see private/hidden and unknown chats identically, and only the owner receives the private count readout. No reserved implementation area is modified.



## Validation



`npm ci`, lint, imports, test types and docs all pass on Windows / Node 26.13.1. There are no new type errors or allowances against the same 666-diagnostic ledger; imports retain zero runtime cycles and exceptions.

The complete required Windows selection covers 742 files: **8,469 passed, 14 failed, 16 existing skips**. All fourteen failing names reproduce on clean main, in exactly the same three HTTP files (token registry/ACL, scoped authentication and the MCP transport absence guard). Candidate and main reruns with one worker both produce **37 passed, 14 failed, 1 skipped**. These comparisons do not turn the original full Windows run green; no exclusions or skip changes are introduced.

The complete Linux selection covers the same 742 files: **8,482 passed, 0 failed, 17 existing skips**. The three HTTP files also pass on clean main Linux (52 tests). Both full commands include `scripts/run-windows-core-tests.test.ts`.

A separate byte comparison executes the same fixture against the clean base and final branch in both modes. All four stable prefixes are **7,586 UTF-8 bytes**, SHA-256 **`60dde284a3531a126958ad23cdaaf07b0f5d088aaaf08e6e837abbb9a83a779a`**. The base omits the project count; the final local and cloud counts are both **95**. No prompt text is included in the verification output.

[Machine-readable results](w141a-verification.json) preserve the red stages, original full Windows result, exact main comparisons, Linux result and four prefix fingerprints. Documentation rows and Windows gate entries are placed separately from W2.3/W4.3a to keep the PRs independent.

