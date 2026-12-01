# CLI boundary for agent tool processes

Status: current
Owner: src/cli/

Shell and verification commands run below a dedicated, registered runner. At CLI
startup, `atag` checks operating-system process identity before command dispatch,
configuration loading or frontend startup. Removing or replacing
`ATOMIC_AGENT_TOOL_CHILD` alone no longer removes the child restrictions.

## Identity and discovery

Each execution has a random 128-bit ID. Before executing the command, its runner
publishes a record containing its PID, process start identity, execution ID,
configured state directory, local consent endpoint and platform containment
metadata. Records are exclusive-created at `<stateDir>/tool-runners/<id>.json`.
Files require mode 0600 and directories 0700 on POSIX. Windows uses and checks an
owner-only ACL; POSIX permission bits alone are insufficient there. The Windows
bootstrap explicitly sets both user ownership and a protected DACL on every
record before launching command code. Directory inheritance alone is insufficient:
an elevated token can default a new file's owner to the Administrators group.

An identical discovery record lives under the OS account's home directory at
`.atomic-agent/tool-runners`. This fixed state directory is necessary when a
command uses a relocated state directory and its descendants erase their entire
environment. Account discovery uses `os.userInfo()`, independent of `HOME`,
`USERPROFILE`, XDG variables and command-supplied state selection. The CLI never
searches the working directory. A caller cannot select another proof directory
through a CLI flag or environment setting.

The CLI accepts only owner-only regular records in the protected directory. It
compares the recorded start identity with the live OS process, bounds ancestry
to 128 steps and selects the nearest registered runner when
executions nest. A PID reused with a different start identity supplies no proof.
Normal completion removes records; abnormal leftovers are ignored once their
owner is dead or its identity differs. Every discovery record is examined,
including live records after 4,096 stale entries. Cycles, depth exhaustion and
unavailable permission/containment probes retain already verified positive evidence;
without positive evidence they refuse with exit 77 rather than identify an
operator terminal. A successful negative membership check still permits an
unrelated terminal. Linux process enumeration is bounded to 65,536 entries;
overflow refuses as indeterminate rather than truncating the snapshot.
Records are capped at 64 KiB; an oversized publication refuses tool launch.

After positive proof, the CLI restores the compatibility marker and the runner's
state and inherited policy metadata before existing command guards run. Those
guards keep refusing operator-only project decisions, policy inspection, token
administration, export and protected settings. A sensitive-operation approval
does not override a command's independent hard refusal.
In particular, actual imports remain operator-only even after explicit consent;
the import command returns 1 without importing anything.

## One execution, one user decision

Child `import`, `config set`, `config unset`, `config secrets` and any future
top-level `secrets` command request consent over a per-execution local HTTP
channel: a Unix socket on POSIX or a named pipe on Windows. This adds no route to
the public serve API and exposes no operation that resolves an approval. It
requires no inherited serve bearer. Unsupported CLI commands remain unsupported.

The agent verifies the requesting process and execution ID, then calls its
existing `ApprovalGate` for the owning session, using `shell_dangerous` and
`requireExplicitDecision`. The existing CLI, TUI, HTTP/SSE or NDJSON approval
surface presents the request. Approval level 5, saved allow rules and session
grants cannot silently answer it. A Fusion worker's refuse policy still refuses.
The preview identifies the actual CLI argv and uses credential masking. Where
the existing command guard recognizes the operation, its reason is retained.

If the textual guard already obtained an explicit credential/CLI decision, the
host keeps one credit in the tool's asynchronous execution context. The runner's
random ID binds the channel to this execution; the first corresponding CLI
request consumes that credit without a second card. Credits are never accepted
from tool arguments, an environment variable or a runtime record. Verification
specs carry separate, host-only contexts through authorization and execution,
including contract checks. A later process/request must obtain its own decision.
The original guard marks that provenance with host-only
`runtimeCredentialConsent`, derived from `requireExplicitDecision` independently
of the selected diagnostic reason, including verification UI detector phases;
the runtime does not repeat textual classification.

Missing records with only the compatibility marker, unreachable channels,
unavailable/headless approval hosts, expired requests and denials refuse the
sensitive command **before execution, with exit code 77**. No stdin confirmation
inside the child substitutes for the agent's approval host. The channel has a
120-second client inactivity deadline and closes with its execution.

## Platform guarantees

| Platform | Evidence and lifetime | Limits |
| --- | --- | --- |
| Linux with `/usr/bin/python3` and `prctl` | A small isolated Python helper sets `PR_SET_CHILD_SUBREAPER` before execing the Node runner. `/proc` supplies boot ID, kernel start ticks, ancestry, process group and session. The runner waits for live adopted descendants, including `setsid`, `nohup` and double forks. | A privileged process, a separate process service or an inaccessible PID namespace is outside ordinary ancestry attestation. |
| Linux without that helper or with `prctl` unavailable | The detached runner has its own process group/session. Ancestry plus that private group/session supplies the fallback proof. | A double fork combined with a new session can escape after reparenting. A shared user cgroup would also include unrelated terminals, so it is not accepted as evidence. |
| Windows | A PowerShell/.NET helper owns a private, non-breakaway Job Object. It supplies PROC_THREAD_ATTRIBUTE_JOB_LIST during CreateProcess, assigning the Node runner before its initial thread runs. This removes the separate create-suspended/assign/resume cancellation window. `atag` checks that specific job with `IsProcessInJob`, plus the live owner's creation identity. The owner waits for all members, including detached `CreateProcess` descendants; `KILL_ON_JOB_CLOSE` terminates members if it dies. An already-existing job name is refused. | Requires Windows 10 / Server 2016 or later for creation-time job assignment. Uses Windows PowerShell at the fixed `C:\Windows\System32\WindowsPowerShell\v1.0` path. An absent/disabled helper or a non-default Windows system root refuses tool launch; environment/PATH cannot choose a replacement probe. Launch through WMI `Win32_Process.Create`, an external service, an elevated broker or another account is outside job inheritance. |
| macOS | `ps` supplies bounded ancestry, start time and the runner's private process group/session. | `ps lstart` has one-second granularity. A double fork followed by `setsid` can escape after reparenting; no subreaper guarantee is claimed. Ordinary descendants and the compatibility/textual guards remain protected. |

Windows requires a 64-bit Node/PowerShell host. Its PInvoke ABI is emitted in
memory with Reflection.Emit, using explicit Unicode entry points and Win64
structure layouts. No external CSharp compiler, DLL cache or shared broker is
used. Each execution retains its separate owner, job, ACL and payload lifetime.
The writer reads its own native process creation time through .NET and truncates
the sub-microsecond FILETIME digit to match the reader's CIM/DMTF identity.
It does not initialize WMI for each launch; a native test compares both clocks.
The reader queries the same Win32_Process fields through System.Management and
converts CreationDate DMTF to UTC FILETIME. It uses CLR JSON without CIM/Utility
cmdlet autoload. Conversion preserves the original microseconds and signed minute
offset through DateTimeOffset, independently of host timezone/DateTime.Kind.
Trusted probe scripts use direct Command transport, as the runner does; invalid
or empty output never becomes a negative identity decision. The unchanged
15-second probe ceiling bounds the query; an empty
or unavailable snapshot refuses attestation instead of granting operator status.
Native tests cover marshaling metadata, a NULL current-directory pointer,
existing-job refusal, detached descendants and cancellation before startup.
The inert cost fixture reports cold and consecutive launch phases.
Pipe and record setup uses direct CLR constructors and the strongly named
System.Web.Extensions JSON serializer supplied by full Windows .NET Framework,
without Utility cmdlet autoload. That assembly's absence refuses launch. The
native fixture disables autoload and checks Unicode argv/environment/policy,
independent stdin, shared discovery/state paths and exact owner ACLs.

The Linux subreaper attribute survives `execve`, but is not inherited across
fork. See the [Linux manual](https://man7.org/linux/man-pages/man2/PR_SET_CHILD_SUBREAPER.2const.html).
Windows job inheritance and its WMI exception are documented by
[Microsoft](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects);
the creation-time job list is documented by [Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute). This does not claim undocumented transaction rollback if the caller dies inside CreateProcess. The CLI checks a specific job using
[`IsProcessInJob`](https://learn.microsoft.com/en-us/windows/win32/api/jobapi/nf-jobapi-isprocessinjob).

The POSIX runner retains its record while live members remain in its private
group/session, including after the direct launcher exits without a subreaper.
On macOS each `ps` snapshot excludes exactly its own observer PID and zombie
members, so the observer cannot keep an otherwise completed runner alive.
Leaving both ancestry and the private group/session still has the limits above.

The npm build uses the compiled runner module. Node SEA re-enters the bundled
`--internal-tool-runner` entry rather than looking for a sibling source file or
passing Node evaluation flags to the executable. Trusted runner bootstrap has a
minimal environment; command-supplied Node, dynamic-loader or PowerShell options
do not execute before registration. The bootstrap transfers argv/environment
through an authenticated local memory channel, independently of command stdin:
an owner-only Unix socket or a random Windows pipe with a 256-bit capability.
Each trusted bootstrap role can consume it once. Only the endpoint/capability,
never the serialized payload, travels in the bootstrap environment. No payload
spool is written, including in incognito; a crash leaves no argv/environment
file. Channel clients neither read nor delete arbitrary filesystem paths.
The channel stays available while its runner is starting, including cold native
helper initialization. It closes once all one-use trusted roles consumed the data,
or on runner close/error/cancellation; synchronous launch failures also clean up.
It has no independent startup lease that can expire before a valid runner connects.
Unauthenticated connections retain their short idle deadline. Leftover POSIX
socket names after a host crash contain no payload. This is never CLI identity
evidence. The command still receives only its requested environment.
Source checkouts use Node's built-in TypeScript stripping with a resolver scoped
to the trusted runner directory; they do not start a separate compiler process.
Shell job displays retain the launched command's PID once available. Internal
stop/wait controls keep the runner handle; display metadata grants no authority.

## Scope and remaining boundaries

This is CLI process attestation, not isolation from arbitrary code running with
the operator's OS permissions. Such code can read/write accessible state,
replace an editable installation, inject into or kill same-account processes,
or ask a service outside the process tree to launch work. Keep state and the
installation outside untrusted writable directories and use OS permissions and
the existing optional sandbox for filesystem/network isolation.

Safe Mode additionally hides the state directory; its Linux PID namespace can
hide the host runner as well. This attestation does not bridge an inaccessible
PID namespace or expose a consent socket through Safe Mode. Its independent
state mounts and existing marker/textual guards remain in force. No stronger
cross-namespace attestation is claimed.

The textual rules from merged PRs #307 and #320 are unchanged. Their static
analysis limits remain documented separately. Runtime regression tests cover
the closed families within platform containment: erased
environment, indirect execution, detached processes, stale/reused PIDs and
working-directory forgeries. Their textual classifiers remain best-effort.

## Checks

- [Registry tests](../../sandbox/tool-runner-registry.test.ts): permissions,
  process reuse/death, unrelated terminals, bounded ancestry and nested runners;
  specific-job matching has an injected Windows API seam.
- [Real runner tests](../../sandbox/tool-runner.test.ts): empty environment and
  real Linux `env -i`/`setsid`/double-fork adoption; fallback group lifetime,
  ordinary termination on macOS, large inert payloads and real Windows job lifetime.
- [Bootstrap privacy](../../sandbox/tool-runner-payload.test.ts): an unrelated
  innocent file is never read/deleted as a bootstrap payload.
- [CLI process tests](../runtime-tool-boundary.test.ts): indirect/erased and
  detached invocation, real textual-guard consent reuse, hard refusal restoration,
  outside-runner behavior and headless refusal.
- [Channel tests](../../http/tool-consent-channel.test.ts): explicit ApprovalGate
  decision, replay/mismatched ID denial, one-shot reuse and unreachable channel.
- [Windows probe test](../../sandbox/tool-windows-job.test.ts): environment cannot
  select the process-identity executable. These files are in the Windows gate.
