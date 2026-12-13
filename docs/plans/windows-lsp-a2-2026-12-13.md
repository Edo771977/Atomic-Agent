# Windows LSP A2: protocol control and child-spawn boundary

Status: current
Owner: docs/plans/

Measurements **executed on 12 December 2026**, Europe/Rome, unelevated real
Windows, base main `823973e352`. The requested `2026-12-13` delivery name is not
the measurement date. [Evidence](windows-lsp-a2-2026-12-12.json) uses the real
date. No installed software is downloaded, upgraded or copied during the study.
Only the existing system Node and the exact installed user package directories
are used. Renderer #2047 is outside this study.

## Result

**A2 is not stable.** The corrected unconfined cycle passes twenty attempts.
The AppContainer ladder passes inherited stdin/stdout echo and stops at
`initialize`. Child, hover, changed-file diagnostic and clean shutdown ladder
steps are **not executed**, because the first failing step must stop the ladder.
Forced job cleanup after a timeout is not clean LSP shutdown.

The [runner](../../scripts/prove-windows-lsp-a2.ps1) keeps the client on the host
and launches the actual server directly inside the AppContainer, using native
inherited pipes. The earlier exploratory client nested another Node launcher
inside the container; its failure could precede LSP itself. Neither layout gives
permission to fall back to an unconfined production server.

## Repairing the positive control

The unchanged main fixture is **executed** twenty times in isolation from the
other studies: initialize, hover and shutdown each pass 20/20; diagnostic
acceptance is 0/20. The instrumented control receives the expected diagnostic
code 2322, but the server publishes `file:///c%3A/...` while the client expects
`file:///C:/...`. Exact string comparison rejects the same Windows file.
PowerShell `Uri.LocalPath` also differs for these spellings on this host.
The corrected Windows-only comparison decodes the path and normalizes its drive,
separator and case, rejects remote hosts, and still requires the changed file,
the expected error, publication after version-2 didChange and any explicit
diagnostic version to match. The installed server omits the optional version;
this is recorded, never represented as version 2 being echoed.

The client also distinguishes incoming requests from responses before matching
IDs: the two directions have separate ID namespaces. It answers
workspace/configuration and other server requests, supplies tsconfig, increments
the document version and waits for shutdown/exit and an empty job before calling
the cycle clean. Request bodies and response payloads are transient only; the
published trace contains method, ID and duration, plus direction. Diagnostic
metadata contains booleans, version and timing, never source, messages or URIs.

The first corrected twenty controls measure initialize median **257 ms**, maximum
**285 ms**, first diagnostic median **1079 ms**, maximum **1150 ms**. The second
control series is recorded separately in the evidence. Both use the unchanged
**10000 ms native ceiling**. The numbers do not justify raising it. The original
fixture's 8000 ms client timer is not a production or isolation limit.

## Diagnosing the failing step

The controlled probes are **executed**, never mocks. Final per-experiment counts,
every attempt, safe message traces, job tokens, ACL comparisons and cleanup are
in the JSON. All native series run sequentially, with no Vitest, typecheck,
renderer study or upstream inventory running alongside them. Existing host
applications are not terminated; this is not a claim that the OS is otherwise
idle or a general performance benchmark.

An observed initialize reaches `child_process.fork` and does not return by the
native deadline. At two seconds the job contains the server Node and a console
helper, both with the profile SID, TokenIsAppContainer and zero capabilities.
**No tsserver Node child is observed.** A console helper is not a successful
tsserver launch or proof of its eventual token.

| Hypothesis | Isolating measurement | Interpretation / minimum correction |
|---|---|---|
| TEMP/TMP or LOCALAPPDATA unwritable | Owned create/write/remove probes; compare inherited environment with the profile folder returned by GetAppContainerFolderPath | Writable paths alone do not repair initialize. Use the actual API result; no extra ACE on home or its parents. |
| TypeScript cache or log failure | Automatic typing acquisition is disabled; standalone Node child-spawn probes use no TypeScript or log; direct local temp writes measured separately | Neither TypeScript cache nor log is necessary to reproduce the child-spawn failure. A later working server's full cache behavior remains unproved. |
| Named-pipe / IPC boundary | Compare standalone stdio spawn and IPC fork with unconfined positives; compare unique `\\?\pipe\uv\...` and `\\?\pipe\LOCAL\uv\...` listeners | The namespace changes the pipe outcome. No filesystem ACE is added to repair a pipe namespace. |
| lib.*.d.ts or external @types reads | Read lib.es5.d.ts through the same token; repeat the child-spawn failure with `-e` and no SDK/project imports | The library read works and the failure exists without TypeScript. This does not certify external @types or a complete semantic session. |
| fs.watch failure | Create and close a watcher on the owned ordinary file; standalone spawn does not install watchers | Watcher creation works; event delivery and later project watch/restart remain unproved. |
| Minimal environment missing | Presence of the ten forwarded base variables; same environment in passing unconfined controls; separate profile environment | No generic missing base key is measured. This does not exclude every future server-specific variable. |

Node reports **v26.13.1 / libuv 1.52.1**. The corresponding
[versioned pipe source](https://github.com/nodejs/node/blob/v26.13.1/deps/uv/src/win/pipe.c)
uses a pipe name outside LOCAL and retries access denied as a collision. The
[upstream report](https://github.com/nodejs/node/issues/66374) describes the same
AppContainer spawn/IPC hang and a libuv 1.53 change. These sources identify a
specific compatible explanation; this study does not patch, single-step or
replace the installed binary and does not claim that a newer runtime passes A2.
The measured namespace differential and stopped fork are retained independently
of that upstream description.

There is a second measured limit: the container's process.execPath is the expected
system Node, but stat of that executable returns EPERM. The directory and chosen
working directory can be statted. Standalone spawn without new pipes returns
ENOENT. The native host launcher can execute the same installed binary. No
system-runtime ACE is attempted, and neither error is silently equated with a
missing installation or assigned the same cause as the pipe hang.

The first profile-environment pilot synthesized a path instead of using
GetAppContainerFolderPath and returned ENOENT on its probes. It is an **executed
invalid setup**, not evidence against writable profile storage; final profile
experiments use the API. Even with that API result, explicit profile temp/local
writes return ENOENT 20/20, and initialize exits before fork 20/20 with an
uncaught ENOENT marker. This variant is **not a repaired environment**; its path
mapping/access remains unresolved. Inherited temp/local writes pass 20/20 while
the independent pipe/spawn failure persists. No additional profile ACE is claimed
to fix the problem. A first inherit/ignore pilot emitted JSON twice on error
and close; the one-shot fixture correction and all final repeats retain that
preliminary failure. No failed attempt is counted as a blocked sentinel read.

## Scope and next decision

The study grants RX only to each fresh profile SID on the owned project and the
two exact user-owned package directories. Every registered addition is removed
specifically; saved ACLs are compared byte-for-byte, never restored wholesale.
System Node/directory descriptors are compared without mutation. Fresh sibling
and actual-home sentinel probes return booleans only. Zero sentinel findings in
the exercised protocol/stderr sinks is not a claim about unexercised sidecar,
history or personal logs. No network-isolation assertion is made; no network spy
experiment is performed here.

**Phase 2 is not started.** No production option, journal/recovery backend,
trust_config flow, catalog/schema, prompt pin or Pyright behavior changes.
Windows isolated os.code.lsp continues to refuse exactly as main; the README's
existing legacy confidentiality limit remains applicable. Production crash
recovery and path matrix are **not executed**. No personal agent is killed.

Recommend that the owner **close #1905 Windows with this limit**, without claiming
implementation. Reopening needs a separately installed system runtime with
working confined child pipes and a verified executable-identity contract, then
the complete ladder and two consecutive 20+20 control/confined series. Estimate:
one further night to retest a prepared runtime, then 2–3 nights for production
transactional ACE recovery and the native matrix if A2 passes. These are
conditional estimates, not evidence that an upgrade fixes either measured limit.

## Reproduction and simulated checks

Native invocation is behind ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1 and is
never imported into the default suite. Use fresh absolute evidence paths and
exact existing package roots, with no package installation step:

```powershell
$env:ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER='1'
pwsh -File scripts/prove-windows-lsp-a2.ps1 -Evidence <fresh.json> -ServerPackage <exact-server-package> -TypeScriptPackage <exact-typescript-package> -Step baseline
```

Then run echo and initialize separately, twenty rounds each, stopping the ladder
at its first failure. Probe/Unconfined is an explicit hypothesis positive control,
not an automatic fallback. Environment profile obtains LOCALAPPDATA from
[GetAppContainerFolderPath](https://learn.microsoft.com/en-us/windows/win32/api/userenv/nf-userenv-getappcontainerfolderpath)
and uses its Temp child. Observe emits operation/status markers, never arguments.
The pure assessor and URI checks in windows-lsp-a2.test.ts are **simulated**;
they do not start native processes or certify production isolation.

## Owner decision (13 December 2026)

**#1905 Windows is closed with the documented limit**, not as implemented.
Isolated `os.code.lsp` keeps refusing on Windows exactly as on main; with
`tools.lsp.enabled` the legacy server can read sibling projects, so keep it off
for a strict boundary. Reopen only with a system runtime whose libuv is 1.53 or
later, working confined child pipes and a verified executable-identity contract,
followed by the complete ladder and two consecutive 20+20 series.
