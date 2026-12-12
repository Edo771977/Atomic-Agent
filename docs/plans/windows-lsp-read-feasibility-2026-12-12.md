# Windows TypeScript read boundary feasibility

Status: planned
Owner: docs/plans/

Native study executed on 12 December 2026, base main 9fb46d0404. No production
launcher, policy, LSP tool or configuration changes. No installation, privilege
enablement, existing ACL change or existing user file replacement. Built-in
Windows APIs/PowerShell plus the already installed Node/TypeScript are used.

## Executed experiment

`pwsh -File scripts/prove-windows-lsp-boundaries.ps1 -Evidence <absolute.json> -Rounds 20`
creates a fresh owned temporary tree with ordinary project, sibling sentinel and
output directory. It copies Node and TypeScript into that fixture, creates one
uniquely named temporary AppContainer profile and grants only that SID read/execute
on the ordinary subtree and modify on its own low-integrity output directory.
No ACL outside these new directories is changed. The profile and fixture are
removed in finally; native cleanup returned 0 and the directory was absent.

The child attempts the ordinary file and sibling sentinel directly, then runs the
real TypeScript language service and requests quick-info for the ordinary symbol.
Only booleans/error codes/timings return. No sentinel or file content enters output.
This is **executed native Node/TypeScript**, not a mock. The complete legacy server
stdio protocol, watch/restart lifecycle and arbitrary user projects are **not
executed**; a language-service success is not their certification.

| Candidate, twenty attempts | Ordinary / language service accepted | Sibling readable | Native result | Median ms |
|---|---:|---:|---|---:|
| Baseline positive control | 20 / 20 | 20 | exit 0 | 536.5 |
| Job object, assigned before resume | 20 / 20 | 20 | exit 0 | 554.0 |
| Restricted token, privileges removed only | 20 / 20 | 20 | exit 0 | 537.0 |
| Restricted token plus restricting AppContainer SID | 0 / 0 | unmeasured | CreateRestrictedToken error 87, before child spawn | 0 |
| AppContainer, no capabilities | 20 / 20 | **0** | exit 0 | 561.5 |
| Less Privileged AppContainer | 0 / 0 | unmeasured | process exit 0x80000003, no result | 97.0 |

Absence of a result is never counted as a blocked-read success. The caller's token
was not already restricted. Error 87 leaves the restricting-SID experiment
unresolved; it is not evidence that properly configured restricted tokens cannot
confine reads. LPAC fails the ordinary-project positive control and remains
unattributed. Job/privilege-only controls demonstrably retain sibling read access.

## Compatibility variable and limits

Initial AppContainer runs exited 1 before a result. Changing only Node's
`--preserve-symlinks-main --preserve-symlinks` compatibility flags yielded the
positive boundary result above, subsequently repeated twenty times. This isolates
a runtime compatibility difference; it does not attribute every internal Node
startup read. No OS timeout or assertion was relaxed. LPAC still failed.
An initial token probe used LUA_TOKEN (4); it was corrected to the documented
DISABLE_MAX_PRIVILEGE (1), with the original unsuccessful experiment retained.

[CreateRestrictedToken](https://learn.microsoft.com/en-us/windows/win32/api/securitybaseapi/nf-securitybaseapi-createrestrictedtoken)
documents the independent SID access check and the distinction between removing
privileges and restricting SIDs. [AppContainer isolation](https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-isolation)
describes the intended file boundary. The native measurements, not those documents,
determine the limited feasibility claim here.

## Recommendation

Continue with **AppContainer**, estimated 2–3 nights for the actual legacy server
and guarded runtime asset/project layout. The experiment demonstrates a possible
read boundary without installing software or enabling privileges. Do not ship it
yet. Next require the real server protocol, standard-library lookup, package and
symlink imports, cancel/restart/watch cleanup, nested projects, Unicode/spaces,
8.3, a true symlink and physical non-C storage. Protect runtime assets and output
ACLs without granting the sibling, parent or user profile; retain identity checks
against path/ACL replacement and verify the actual process token before requests.
AppContainer read isolation alone does not establish a read-only filesystem,
network policy, secret inventory or protected-input boundary.

Do not use a standalone job object or privilege removal as the read boundary.
Keep restricting-SID and LPAC alternatives unproved until their failing positive
controls are explained. No production fallback is introduced. Existing Windows
legacy limits remain documented and unchanged.

[Compact measurements, every attempt and cleanup digest](windows-lsp-read-feasibility-2026-12-12.json).
No test is skipped, disabled or quarantined. No failed study probe is claimed as a
matching production failure on main. Native macOS is not executed in this study.
