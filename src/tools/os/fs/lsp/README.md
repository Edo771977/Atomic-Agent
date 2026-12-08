# LSP lifecycle prerequisites

Status: current
Owner: src/tools/os/fs/lsp/

The inert [process lifecycle](lsp-process-lifecycle.ts) is the first #1905 slice. No runtime consumer, tool registration, document request or new prompt bytes are added. Existing after-edit diagnostics keep their current client and are not routed through this factory yet.

Every new lifecycle launch checks B1 before and after a fresh explicit binary decision, including level 5. Absolute binary/root paths and argv are snapshotted before awaiting consent; changed native canonical paths or observed metadata refuse. This is a path-based launch with a metadata recheck, not descriptor-based exec or protection against arbitrary same-account replacement at the final OS spawn boundary. The owner preview is masked and bounded without silently cutting launch arguments.

Environment credentials, native-loader variables and Java options, Node/Python/Ruby/Perl search paths and startup hooks, and exported shell functions are removed. A marked attested runner starts only after mandatory closed-network confinement, even with global sandbox off. Linux uses the existing Bubblewrap private-network/PID and seccomp wrapper; missing or failed confinement never falls back. Windows has no backend, and macOS Seatbelt retains host loopback, so both refuse this factory until their closed-network evidence exists. No network opt-in is exposed.

Cancellation before/during consent starts nothing. After spawn, a single 100 ms observation window rejects immediate exit (including code 0); this is not LSP protocol readiness. A live handle stops the existing command process group, closes all pipes and removes signal/process listeners; child failure and exit also clean up. Pipes and child handles are unreferenced while idle. The same group helper is shared with command jobs. Native runner containment remains the underlying OS boundary.

Tests use an explicit OS/wrapper/spawn fixture for the Linux admission path and no real server. They do not certify new native Linux/macOS confinement. Existing native sandbox/runner suites and future host integration are separate evidence. URI/read scope/input protection, diagnostics framing, pool/idle ownership and tool registration remain later #1905 slices.

Checks: lifecycle and existing LSP tests; command job kill tests; prompt; Windows manifest; lint, imports, test types and docs.

## Read-only dispatch (slice 2)

The inert [read dispatcher](lsp-read-dispatch.ts) accepts only definition, references, hover and document symbols. Its host supplies an isolated transport, a live read/secret dispatch check, the current session or worker roots and the protected-input inventory. None has a permissive default; no consumer or tool is registered yet. Unlike general filesystem reads, LSP admits the native real destination inside canonical roots. Ordinary nested projects, spaces and internal links remain accepted. Windows realpathSync.native expands 8.3 and case aliases; file URLs are decoded with fileURLToPath and rebuilt with pathToFileURL. Invalid, non-file, fragment, query and alternate-stream URIs refuse.

Admission precedes source synchronization and checks both read scope and protected inputs again after host awaits. Source reads use a bounded regular-file descriptor and compare its identity with the admitted destination. Each returned location and symbol is independently admitted against live scope and input protection; refused targets and their labels are omitted entirely. Hover URI segments receive the same checks and canonical spelling. Unknown response fields are never forwarded. No rename, code action, format, server-side write request or project write is exposed.

The source cap is 2 MiB; only 2000 symbol/location entries and depth 3 are inspected. The dispatcher has a fixed request ceiling and checks cancellation before and after awaits, but framing, complete response budgets and active in-flight cancellation remain slice 3. No new native server containment is attested here. A malicious authorized server can still quote arbitrary URI-less prose; comprehensive output treatment belongs to slice 3. Canonical path/descriptor checks do not isolate an OS account already compromised. Tests use an inert transport and native Windows paths, not a running language server.
Missing protected-file entries resolve through their nearest native existing parent, so an optional protected file that has not been created does not refuse ordinary reads. Permission or indeterminate metadata failures still refuse.
