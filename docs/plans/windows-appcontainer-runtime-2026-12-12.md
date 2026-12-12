# Windows resolved Node without system ACL changes

Status: current
Owner: docs/plans/

**Executed**, 12 December 2026, main `31e4c9322e`, real Windows, unelevated.
This is a test-only feasibility study, with no production setting or launcher.
It follows the [night 18 preflight](windows-lsp-read-feasibility-2026-12-12.md).
The earlier refusal to add an ACE is not an execution refusal.

## A1 result: practicable on this host

| Real experiment | Success / attempts |
|---|---:|
| Installed Node outside AppContainer, stdout exactly `ok` | 20 / 20 |
| The same installed Node inside a no-capability AppContainer | 20 / 20 |
| Read ordinary user-owned project after profile-only RX grant | 20 / 20 |
| Read installed typescript-language-server script / TypeScript module | 20 / 20 each |
| Read inert sibling / actual-home sentinel | 0 / 20 each |
| Restore all 158 selected user descriptors byte-identically | 20 / 20 |
| Profile deletion returning 0 / zero active job processes | 40 / 40 each |

Node is `C:\Program Files\nodejs\node.exe`. Both it and its containing directory
are owned by `S-1-5-18` (SYSTEM). Their immediate access rules contain **neither
S-1-15-2-1 nor S-1-15-2-2**. The hypothesis about those particular ACEs is therefore
not the observed explanation. Nevertheless the actual launch succeeds: execution
without adding an ACE is measured, not inferred from a permission listing.
[Full SDDL, binary-descriptor digests, every attempt and ACL comparisons](windows-appcontainer-runtime-2026-12-12.json).
Existing runtime and directory descriptors stayed byte-identical. Nothing was copied
or granted at the system runtime, home, project parent or toolchain parent.
Only the chosen project and the two exact user-owned package directories received
RX ACEs for the fresh profile SID; only those additions were removed.

The native launcher attests TokenIsAppContainer and zero TokenCapabilities before
resume, assigns the suspended process to a kill-on-close job, captures pipes,
terminates descendants and queries the job's active count. The read probe emits
booleans only. The home sentinel is a fresh inert file, never personal content.
No sentinel value is written to evidence, warnings or server transcripts.

Run explicitly (installed packages, no downloads):

```powershell
$env:ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER='1'
pwsh -File scripts/prove-windows-appcontainer-runtime.ps1 -Evidence C:\scratch\fresh.json -ServerPackage <exact-package-directory> -TypeScriptPackage <exact-package-directory>
```

The gate precedes profile/ACL/process access; elevation and existing evidence paths
refuse. The [native source](../../scripts/test-fixtures/windows-appcontainer-study.cs)
and [runner](../../scripts/prove-windows-appcontainer-runtime.ps1) are experiments,
never imported by the runtime or default suite. Default assessment tests use
**simulated** rows and require positive controls, complete attempts, attested token,
ordinary reads and cleanup. An absent result cannot count as a blocked read.

## A2 boundary and remaining work

A1 proves installed-runtime execution and direct reads only. It does not certify
LSP protocol, runtime fallback semantics or an isolation backend. The exploratory
`-Protocol` mode is [recorded for every attempt](windows-lsp-protocol-2026-12-12.json).
The final repeat initializes 20/20 controls, completes hover/shutdown 19/20 and
fails the changed-file diagnostic 20/20. Confined probes time out 19/20; one exits
1 without a launch error or result. No complete confined cycle is obtained.
These failures are never counted as blocked-read successes.
The fixture answers workspace/configuration with the required array. The earlier
[null-answer fixture series](windows-lsp-protocol-initial-2026-12-12.json) completes
initialize/hover/shutdown 20/20 controls but diagnostics 0/20; all 20 confined probes
time out. Both series are exploratory evidence, not a matching production failure
on main. The later differing failure is retained, not omitted or attributed. In this repeat the installed runtime
and direct read controls still pass, all 162 selected user descriptors return
byte-identical 20/20, every job audit reports zero active processes and all 40
profiles are deleted. The native bound is 10 seconds, unchanged.
The two protocol series and renderer exploration overlapped on this host; timings
are observations under that load, not an isolated performance benchmark.
The ordinary lifecycle positive control fails diagnostics; the confined probe
hits its 10-second bound. No complete native LSP lifecycle is certified.
Therefore the owner's **doc/test fallback** applies: no production changes.

**Not executed**: production default-off parity/fallback warning and tool refusal,
normal/error/cancel/crash journal recovery, 20-fold symlink/8.3/non-C matrix,
production token/identity replacement defenses and complete server descendants.
Copying Node into the agent directory remains a future option requiring a decision.
Do not close #1905 as implemented. Continue with 2–3 nights estimated for a working
protocol control, Windows child launch/IPC and then transactional ACL recovery and
native matrix. This is an estimate, not a promise or attribution of the timeout.


## Evidence quality and preliminary probes

The first minimal-environment harness returned CreateProcess error 203, 20/20,
before spawn; adding only Windows base environment variables repaired that setup.
A development parameter error subsequently made both modes unconfined; the token
attestation exposed it. Those forty unconfined rows are excluded from A1, rather
than counted as AppContainer successes. The final A1 and protocol series attest
the token and capability count in each confined row. These preliminary harness
errors are **executed**, not proof of any production defect on main.

The simulated assessor was test-first: absent module on main gives a failed suite;
further control/completeness regressions give 11 passed / 2 failed before their fix.
Final assessment tests: 13 passed / 0 failed / 0 skipped. The normal accepted case
is paired with token, capability, missing-output, leaked-read and cleanup failures.
No test timeout/assertion is weakened, and no new test is skipped or quarantined.
