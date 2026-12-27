# LSP lifecycle prerequisites

Status: current

The read dispatcher rechecks the hard-link count after host decisions. A changed count for the same file invalidates the per-call protected directory snapshots even when the directory clock has not advanced. Rebuilding uses the same finite inventory budget. Ordinary links outside protected roots remain eligible. The regression with real links and simulated directory times runs with `ATOMIC_AGENT_TEST_LSP_LINKS=1`.
Owner: src/tools/os/fs/lsp/

The inert [process lifecycle](lsp-process-lifecycle.ts) is the first #1905 slice. No runtime consumer, tool registration, document request or new prompt bytes are added. Existing after-edit diagnostics keep their current client and are not routed through this factory yet.

Every new lifecycle launch checks B1 before and after a fresh explicit binary decision, including level 5. Absolute binary/root paths and argv are snapshotted before awaiting consent; changed native canonical paths or observed metadata refuse. This is a path-based launch with a metadata recheck, not descriptor-based exec or protection against arbitrary same-account replacement at the final OS spawn boundary. The owner preview is masked and bounded without silently cutting launch arguments.

Environment credentials, native-loader variables and Java options, Node/Python/Ruby/Perl search paths and startup hooks, and exported shell functions are removed. A marked attested runner starts only after mandatory closed-network confinement, even with global sandbox off. Linux uses the existing Bubblewrap private-network/PID and seccomp wrapper; missing or failed confinement never falls back. Windows has no backend, and macOS Seatbelt retains host loopback, so both refuse this factory until their closed-network evidence exists. No network opt-in is exposed. The Windows AppContainer port (#1905 Windows) is closed with this limit by owner decision after the [A2 study](../../../../../docs/plans/windows-lsp-a2-2026-12-13.md): the installed Node (libuv 1.52.1) cannot launch tsserver inside the container. With `tools.lsp.enabled` the legacy Windows server can still read sibling projects; keep it off for a strict boundary. Reopening requires a system runtime with libuv 1.53 or later and two consecutive 20+20 A2 series.

Cancellation before/during consent starts nothing. After spawn, a single 100 ms observation window rejects immediate exit (including code 0); this is not LSP protocol readiness. A live handle stops the existing command process group, closes all pipes and removes signal listeners; child failure and exit also clean up. The attested Linux runner owns a separate liveness pipe from the agent. Crash, normal exit and SIGKILL close that pipe in the kernel; EOF kills the runner's private process group. Bubblewrap's existing `--die-with-parent` additionally terminates its PID namespace when the runner dies. No per-handle process exit listener is installed. Pipes and child handles are unreferenced in the agent while idle. Windows and macOS still refuse this lifecycle; this change adds no backend there.

Tests use an explicit OS/wrapper/spawn fixture for the Linux admission path and no real server. They do not certify new native Linux/macOS confinement. Existing native sandbox/runner suites and future host integration are separate evidence. URI/read scope/input protection, diagnostics framing, pool/idle ownership and tool registration remain later #1905 slices.

Checks: lifecycle and existing LSP tests; command job kill tests; prompt; Windows manifest; lint, imports, test types and docs.

## Read-only dispatch (slice 2)

The inert [read dispatcher](lsp-read-dispatch.ts) accepts definition, references, hover, document symbols and pull diagnostics. Its host supplies an isolated transport, a live read/secret dispatch check, the current session or worker roots, protected-input inventory and current credential masker. None has a permissive default; no consumer or tool is registered yet. Unlike general filesystem reads, LSP admits the native real destination inside canonical roots. Ordinary nested projects, spaces and internal links remain accepted. Windows realpathSync.native expands 8.3 and case aliases; file URLs are decoded with fileURLToPath and rebuilt with pathToFileURL. Invalid, non-file, fragment, query and alternate-stream URIs refuse.

Admission precedes source synchronization and checks both read scope and protected inputs again after host awaits. Existing protected inputs also compare device/inode identity, so another hard-link name does not authorize their contents. Missing protected entries retain their future canonical path. Source reads use a bounded regular-file descriptor bound to both admission snapshots; changing the file between canonicalization, approval and open refuses before synchronization. Each returned location and symbol is independently admitted against live scope and input protection; refused targets and their labels are omitted entirely. A nonlocal file URL host refuses before native canonicalization, avoiding an SMB probe on Windows.

Hover first requests definition locations. Missing, unsupported, invalid, mixed or out-of-scope definitions return a null hover, including for built-ins and keywords whose provenance cannot be admitted; unsupported definition does not become a request error. The definition locations are checked again after the hover response. Text masking recognizes anchored absolute, dot-relative, home-relative and local file-URI tokens only when their targets exist; file-like single-slash URI paths follow the same existence rule. It replaces only a refused token with `[path]`, retaining surrounding prose and ordinary symbol names. Missing paths, package specifiers, fractions, code comments and HTTP(S) URLs remain ordinary text. Quoted paths can contain spaces; bare paths use their longest existing prefix. Remote file hosts/UNC are masked without a native lookup. Scoped paths retain canonical spelling. For a hard-linked source within admitted native roots, a protected directory inventory is checked for its full-width inode identity using a bounded per-call no-symlink traversal (65536 entries total per call, depth 16). Protected aliases, changed/unknown metadata, exhausted bounds still refuse; ordinary pnpm workspace/store links can pass. No general or persistent file index is built. Unknown response fields are never forwarded. No rename, code action, format, server-side write request or project write is exposed.

The source cap is 2 MiB; only 2000 symbol/location entries and depth 3 are inspected. A malicious authorized server can still invent URI-less prose or lie about definition provenance; semantic truth is not established by this dispatcher. Canonical path/descriptor checks do not isolate an OS account already compromised. Dispatch tests use an inert transport and native Windows paths. The owner-death regression launches real Linux processes as a non-root user and kills the agent owner with SIGKILL. It proves runner/server lifetime, not Bubblewrap mount or network isolation; the Docker host's namespace denial remains a separate native limitation.
Missing protected-file entries resolve through their nearest native existing parent, so an optional protected file that has not been created does not refuse ordinary reads. Permission or indeterminate metadata failures still refuse.

## Bounded output and cancellation (slice 3)

The complete JSON answer stays within 64 KiB of UTF-8, including structure and the optional `truncated` flag. At most 100 hover fragments and 2000 diagnostic/symbol/location entries are inspected. Fields exceeding 32768 characters retain a masked bounded prefix and a [truncated] marker; the host masks complete retained fields before they enter the output budget. Unknown diagnostic data, related information and server fields are not forwarded. Diagnostics share hover/symbol token masking: existing refused path tokens become `[path]` without discarding the surrounding message. Missing paths, package specifiers, fractions, code comments and HTTP(S) URLs stay unchanged. Paths with spaces use the same quoted boundaries or longest existing prefix as hover. Host secret masking and complete-answer budgets still apply.

Pull diagnostics use `textDocument/diagnostic` and require server support; no new notification cache, consumer or tool registration is installed. The existing JSON-RPC frame ceiling remains 32 MiB. The dispatcher settles cancellation immediately even when an embedder ignores its signal; a transport backed by the JSON-RPC connection sends `$/cancelRequest` for that exact ID. Late responses are discarded, pending timers/abort listeners are removed on every settlement, and the connection remains usable. Each dispatcher request has an independent 20-second ceiling. Startup/OS cancellation remains owned by the lifecycle; registration/schema/worker policy remain slice 4.

Text lookup recognizes file URIs after non-word delimiters, including URI-bearing Markdown and nested prefixes. Non-web scheme:// tokens are masked without filesystem/network lookup; ordinary HTTP(S) prose remains unchanged. ENAMETOOLONG is a missing candidate, so shorter endings are still tried. An open parenthesis before a token retains its closing Markdown delimiter. Per field, text lookup inspects at most 64 candidate endings and 64 stat calls; one response shares at most 512 of each across hover fragments and symbol names (and diagnostics in slice 3). Candidates are at most 4096 UTF-8 bytes. Exceeding a text-probe limit truncates at the unchecked token with `[truncated]`, preserving already checked surrounding prose without exposing an unchecked path. These text-probe budgets do not replace the mandatory host scope/input checks.

## Catalog and worker policy (slice 4)

`os.code.lsp` is a rare, closed-schema tool, registered and offered only with
`tools.lsp.enabled`. It is approval-gated and runs alone: every call owns an
isolated lifecycle with a fresh explicit binary decision, closes it on completion
or cancellation, and never uses the legacy after-edit launcher. Fusion workers
and runtime-origin continuations cannot discover or dispatch it; a headless
allowlist can only narrow availability. Only the installed TypeScript and Python
servers are selected; no binary, network opt-in or server command is a tool argument.
The whole project must lie inside a permitted root and contain no protected input
or constrained folder; host admission is repeated after consent before spawn.
Unsupported definition/hover capabilities return null at the transport, with empty
definition hits or a null hover at the read boundary. Output uses the existing
`lsp-safe-text.ts` path masker. New descriptor/schema and compact bytes are deliberately
pinned in `src/prompt/lsp-prefix-parity.test.ts`; historical shell parity is unchanged.


Runtime continuations keep the identical session catalog/prefix; only their LSP
grammar, native schema and dispatch admission narrow. With LSP disabled no filter
is composed, preserving parent identity, prompt-only marks and batch trim. A
composed prompt-only parent keeps its mark; LSP alone still narrows grammar.
Interactive TUI submissions retain ordinary admission even when reviewed input
is recorded as runtime-origin; this tag does not reset approval refusals. Headless
allowlists require exact `os.code.lsp`; `os.*` / `os.code.*` do not opt in.
Unterminated quoted absolute path tails are masked without native lookup.

The hard-link check attests the canonical target within current read roots and
absence from the protected inventory, not membership of a pnpm store. Protected
directory inode sets are cached only for one dispatch; each use rechecks directory
identity/timestamps, and any change refuses. Unterminated quoted absolute paths,
including a closing quote lost at truncation, are masked before returning text.


The private inode inventory budget is 65536 entries total across roots per call
(16 times the original cap), retaining depth 16 and per-call reuse. Prompt caches
are still protected: their name is never an exclusion. Nested symlinks are skipped
without traversal because their inode is not an alias of a regular source; an
explicitly named protected symlink remains canonicalized and refused. Physical
protected hard links and changed directory metadata remain refused. The larger
finite cap permits common multi-thousand-entry caches without a persistent index.


Quoted path tokens use the same longest-existing-prefix candidates as bare tokens,
including line/column and prose suffixes. Delimiters do not split drive or URI
scheme prefixes. Missing/common quoted prose stays unchanged. Runtime restriction
tracks the startup catalog descriptor rather than live config, so reloading the
setting off cannot authorize a runtime call to a still registered LSP tool.


When a monorepo Git root lies outside all permitted read roots, the host uses
the nearest ancestor of the admitted source with a regular `tsconfig.json` or
`package.json`, staying entirely inside a canonical read root. Markers resolving
outside that project do not admit it. No marker means refusal; scope is never
expanded to the outer Git root. The same selection runs after host consent.
An already permitted Git root retains its existing behavior. This changes no
descriptor, grammar, default-off catalog or server isolation backend.

## Remaining server read boundary (night 13)

On Linux TypeScript uses an exact Bubblewrap read allowlist in both the isolated tools and the after-edit diagnostic client: the chosen root, canonical server package and its resolved dependencies, TypeScript, Node, and the shared-library files needed by Node and env. The root is read-only; private temporary/cache files remain writable. General system and configured toolchain parent trees are not mounted. Symlinks to sibling user packages do not grant reads. A monorepo with dependencies hoisted outside the chosen root must use a self-contained project; missing-dependency diagnostics explain this limit. Startup failures report the boundary and permit retry after the installation is repaired, with no open-read fallback.

Python retains main's existing read behavior: the after-edit Pyright client has no OS read sandbox, and the isolated Python tool uses the general Linux closed-network sandbox rather than the TypeScript read allowlist. This preserves system and external-venv imports. Python sibling/hoisted-package confidentiality is not guaranteed. The strict boundary is proved only for TypeScript; expanding it to Python requires an interpreter/search-path contract and native tests.

Node shebang servers run through the agent's canonical process.execPath and the real script, without env/PATH symlinks or shims. TypeScript resolution uses ordinary ancestor node_modules at the chosen project, then the server, ignoring NODE_PATH and global search folders. Package grants refuse the home, state directory and workspace ancestors. Failure asks for a repaired self-contained installation and retry; it never broadens reads.

On other platforms the legacy diagnostic server still has the sibling/hoisted-package confidentiality limitation; isolated LSP tools refuse without the Linux backend. Result URI filtering cannot prove the provenance of arbitrary prose returned by an authorized server. Keep tools.lsp.enabled off on those platforms when out-of-root type confidentiality is required.

The inert [TypeScript provenance probe](../../../../../docs/reviews/upstream-import-2026-12-10-lsp-probe.mjs) measures compiler type propagation, not OS isolation. The native `lsp-read-isolation.native.test.ts` additionally runs the installed TypeScript language server through both Linux launch paths, tests sibling sentinel absence and ordinary internal dependency hover/diagnostics, and tests native project/server aliases with spaces. Enable it explicitly with ATOMIC_AGENT_REQUIRE_LSP_ISOLATION=1 and ATOMIC_AGENT_TEST_LSP_BINARY pointing at an installed server. Fixture SDK installation is a test setup step, never a runtime download.

The native suite additionally covers Node PATH symlinks/shims, a foreign NODE_PATH SDK, broad package manifests and real Pyright system/venv imports. Set ATOMIC_AGENT_TEST_PYRIGHT_BINARY to the installed Pyright entry point; the proof environment supplies python3-jwt and python3-venv.

## Server-manager shims and diagnostic compatibility

TypeScript script lookup never executes asdf/Volta shims. It first reads the chosen root's node_modules/typescript-language-server, then the effective Node prefix's lib/node_modules package, then bounded version folders in ~/.volta/tools/image/packages/typescript-language-server and ~/.asdf/installs/nodejs. Only the resolved package/script and runtime are mounted; never the home or manager binaries. An already real Node server script remains usable. NODE_PATH/global Node search folders are not consulted.

Set the operator environment option ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT to the absolute installed lib/cli.mjs to select the real script explicitly (also when the PATH command is missing). The model cannot set it through os.code.lsp. Launch uses process.execPath and the resolved script; the human tool preview includes that invocation and the resolved file identity is rechecked after approval.

If no real script is found, after-edit diagnostics preserve main's unsandboxed launch, with a one-time warning in the first diagnostic result for that server. This compatibility exception can read sibling packages: it is not the strict TypeScript boundary. The model-callable os.code.lsp never takes that exception and refuses with the option name. Bubblewrap/startup failures after a script is resolved still refuse rather than falling back. Pyright retains main behavior unchanged.

A non-default TMPDIR is hidden as a private temporary directory by the existing OS sandbox. A selected project/server inside that host directory can consequently be unavailable, as in the main sandbox. Keep project and toolchain outside a custom TMPDIR, or use /tmp for the sandboxed launch. This pre-existing limit is documented, not claimed fixed.
