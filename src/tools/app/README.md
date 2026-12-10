# Local app storage contracts

Status: current
Owner: src/tools/app/

The inert #2047 first slice defines the version-1 manifest and fixed layout: `<stateDir>/apps/<id>/app.json`, `index.html` and the reserved `versions/` directory. IDs are lowercase ASCII slugs, at most 64 characters. A manifest is a closed UTF-8 JSON object, at most 16 KiB, with a fixed entry name, canonical UTC timestamps, a display name of at most 80 Unicode code points without bidirectional override/isolate controls (U+202A–U+202E, U+2066–U+2069) and a page byte count from zero to 4 MiB. Serialization projects only the declared fields in fixed order; an unknown schema version needs a future migration. Sorting is independent of locale.

`appPaths` describes lexical paths only. It grants no filesystem access and does not attest links, native aliases or read scope. A later host reader must check those boundaries before I/O. There is no default state directory, disk access, directory creation, write/update/delete API, renderer, shortcut, network client, catalog or tool registration here. HTML and JavaScript remain untrusted file bytes and are never interpreted by this contract.

Checks: `npx vitest run src/tools/app src/prompt`; `npm run lint`; `npm run imports:check`; `npm run typecheck:tests`; `npm run docs:check`.

The second slice adds `createAppReader`, an inert host API for current-page list/read. It is not registered as a tool. Every dependency is required: state-directory provider, live memory-enabled predicate, session read roots, protected-input inventory, existing dispatch read checker and output masker. The host must include its live incognito state in the memory predicate; `ToolContext.incognito` independently refuses reads. Disabled/incognito/cancelled calls do not look up the store. No default root or implicit grant exposes the global agent state.

List calls the asynchronous host read checker once per candidate manifest. Descriptor identity, scope, protected-input and memory checks still run around the open and read. Native results are checked again for UNC before any roots lookup or stat; path comparisons on Windows and macOS ignore case.

Each directory/file is checked against native canonical roots and the live read checker before use and after asynchronous decisions. Remote UNC spellings are rejected before native path resolution. Protected paths, directory roots and existing hard-link identities are refused. When the inventory contains a directory, regular files with multiple hard links are conservatively refused before opening; ordinary single-link files remain accepted. File snapshots bind full-width device/inode IDs, size and timestamps across admission, descriptor open, host decisions and read completion; the manifest is read again after the page to refuse mixed revisions. Normal internal aliases, spaces, nested projects, Windows 8.3 and non-C drives remain supported. Missing scoped stores list as empty. File contents must be valid UTF-8; page BOM bytes are preserved.

Manifest reads are at most 16 KiB and page reads at most 4 MiB, admitted before allocation/open. Listing examines at most 2,000 entry candidates with a 32-entry directory buffer, retains at most 500 metadata rows and stops at the 64 KiB encoded JSON ceiling. Invalid/unreadable candidates and exhausted bounds mark the result truncated. Full fields are masked before output budgeting; page truncation also respects encoded JSON bytes. Source chat IDs are not returned. Both outputs are explicitly untrusted; HTML/JS is returned only as text. No write/update/delete, version restore, renderer, shortcut, network/catalog or runtime wiring is included.


## Inert approved mutations (sw3)

[app-writer.ts](app-writer.ts) exposes a required-dependency host API for create,
update, restore and delete. There is still no runtime registration, renderer or
HTML/JS execution. All mutations use the existing filesystem approval funnel,
with canonical target paths checked again after approval. Its app.* names do not
join the turn-write allowlist; a filesystem turn grant never silently covers a
new app operation. No new persistent grant is introduced. Memory-disabled,
incognito, cancellation and oversized input refuse before the state provider.

Native paths remain local, including after realpath (mapped UNC is refused).
Live read scope, the read checker, protected-input and trust-config inventories,
single-link regular files and bounded UTF-8 descriptor reads guard current data
and versions. Symlinks may resolve within apps/, but never escape it. A changed
alias or file identity after an approval refuses; internal aliases, spaces,
Unicode, nested projects, Windows 8.3 and other local drives remain accepted.

Independent writers compete for an exclusive per-app directory lock. A dead-owner transaction or owned temporary files enter an explicit one-shot
human recovery decision on the next enabled host operation. Live/unknown owner
locks and unknown children are retained. Empty legacy locks require a warning
that no owner identity is available; the person must ensure no other writer is active. Complete owner-only temporary files are created beside each target,
fsynced, then renamed. Failed staging leaves the current revision intact; a
failed manifest rename restores the old page with another prepared rename.
There is no await between publication and rollback. This is atomic publication
per file, not a filesystem-wide transaction: a process or OS crash between the
two renames is recovered from the pinned prior manifest/page in its fsynced owner
record. Recovery follows no symlink and touches only checked files under apps/. The reader's
existing revision/size checks still apply. Neither this API nor the reader is
OS isolation against arbitrary same-account code replacing directories.

Retention orders new bundles by a saved monotonically increasing sequence, never
filesystem mtime; legacy bundles sort by their saved updatedAt below sequenced ones. The existing app.* approval funnel is retained: app mutations
are inert and do not consume generic filesystem turn grants; adding a dedicated
category would not strengthen that contract. Recovery itself is pinned trust_config
and one-shot human-only, so smart low risk cannot authorize uncertain cleanup.

Updates and restores retain at most three previous manifest/page bundles under
versions/. The update approval explicitly includes retention and its canonical
targets. The returned previousVersion token can be supplied to a separately
approved restore; no stored bundle confers execution or approval authority.
Unknown children, malformed version names, oversized histories and hard-linked
versions refuse. Delete passes the admitted app directory to the existing
platform recycler (fs_trash categorization inside workspace/home). Unavailable,
failed or cancelled recycling never falls back to permanent deletion.

Recovery retains any readable, valid manifest/page pair with matching byte length;
an empty legacy lock never rolls it back to history. Only a damaged pair uses the
recorded prior pair or latest saved sequence, and the human preview names that
choice and reason. Valid current bytes therefore remain current and are retained
by the following update, rather than overwritten during recovery. Owner JSON is
fsynced in a separate staging directory before the lock directory is published
by rename. An interrupted create keeps its recovery provenance on update/restore
refusal; create can resume it, and delete can recycle its empty owned directory.

Recovery classifies only missing files, format/UTF-8/size damage as a damaged pair;
I/O failures preserve valid bytes and expose only a domain refusal and errno, never the raw path or cause. A damaged create without
history is recycled as a complete directory before create/delete proceeds, never
permanently unlinked. SHA-256 over canonical manifest and HTML reuses an identical
saved revision without expiring history. Normal cleanup removes temporary files
before owner.json and removes its pinned lock directory last. Exact per-app lock
stage names use `.app-lock-stage.<id>.<32hex>`, outside the app-id alphabet.
The human one-shot preview lists exact directory names. New stages require a dead
valid owner or an empty directory; live/unknown owners and symlinks remain.
Legacy hyphenated names that could be another valid app's active lock are always
ignored. Other legacy names require a dead matching owner; empty legacy stages
are never removed. Unreadable stages remain and return bounded recoveryWarnings
with the stage basename and errno, without absolute paths. Cleanup handles at most
32 directories per operation and reports retained work instead of blocking an
ordinary update. Delete recovery reports recycled:false when no app directory
remained to recycle.
Active locks and stages share one owner parser/liveness seam. The host/boot extension below applies that shared seam to both active locks and stages.

The writer regression is whole-file critical in the native Windows gate.

## Renderer isolation policy (sw4, inert)

Upstream renderer evidence: `31a24acf44161e525964d829b3344c1eff044649`,
`desktop/main/my-apps-ipc.ts` and `my-apps-store.ts` on the desktop feature branch.
It uses an Electron BrowserWindow with no preload or Node, a separate app session,
a custom origin, denied requests/permissions/downloads, and navigation/popup hooks.
Electron is absent from this checkout. Per the import boundary,
`app-render-policy.ts` remains data and validation only: no renderer or runtime bridge
is registered and `available` stays false. No tool catalog or UI changes belong here.

The future host must create a separate sandboxed context with Node and preload absent,
context isolation enabled and an ephemeral per-app partition without agent credentials.
Only the exact initial `atomic-app://<id>/` document may be served from an admitted
page snapshot; the renderer never receives a state-dir path or a filesystem API.
CSP allows ordinary inline DOM scripts/styles but no eval, connections, workers,
frames, forms, same-origin sandbox privilege, top navigation or popups. Host hooks must
also deny navigation, redirects, new windows, webviews, permissions and downloads.
There is no app network grant: upstream requires offline operation, so agent egress
cannot admit network for an app. All localhost/private/public/file/data/javascript
requests are denied. A closed 4096-byte ready-event schema is inert UI data, without
a channel or command capability. Browser enforcement, DOM rendering and attempts to
fetch/require/process/top.location/file:// are **not executed** in this slice; policy
tests do not attest a browser boundary. These remain required before sw5 exposure.



Legacy stage cleanup also covers short app IDs when the spelling could be another
app's lock but that app does not exist. Any existing entry for that app retains
the stage; the absence is checked again after the human decision. Empty legacy
stages, legacy matching owners with unverifiable identity and verified dead
matching owners require the same one-shot human-only preview with exact stage names. ENOTDIR/ELOOP inspection failures retain the stage
and return a bounded warning while an ordinary update remains available.

Native host labels are truncated to 200 characters (or replaced with `host` when
empty); only machine ID participates in equality. A failed native identity probe
records a fixed recovery reason. PowerShell stderr is never copied into previews,
owner records or warnings; only the fixed fact that stderr was present is exposed.

New lock records use version 2 with host label/machine ID and boot identity. The
hostname is informational: only the native machine ID is compared, so a DHCP
hostname change does not change ownership. Same machine and same known boot
permit the existing local PID check; a live owner remains refused.

Unknown boot/machine identity, legacy records and foreign hosts require the same
fresh one-shot human app.recover decision. Previews distinguish "identità di avvio
non verificabile" from "lock creato da un altro host". Deny preserves both lock and
the intact app pair. Neither level bypass nor a low smart reviewer can recover
these automatically. Missing machine-id in a minimal Linux/container is unknown,
not an unrecoverable permanent lock.

A different verified Linux kernel boot_id establishes a prior boot. macOS sysctl
and Windows boot timestamps are derived and may shift; a changed value there is
unverified and still needs human recovery. No preview describes every v2 record
as legacy. Unknown non-legacy owner stages remain retained; the shared parser never infers
their liveness from an unrelated PID. Collision-safe stage naming, bounded cleanup,
warnings, I/O refusal sanitization and data preservation from #539 are unchanged.

Native probes use machine-id/boot_id on Linux, fixed sysctl/ioreg on macOS and the
fixed system PowerShell path on Windows. The helper environment excludes agent
credentials and user module/startup paths. Failures produce unknown provenance;
the native identity test does not require /etc/machine-id to exist.

## Host renderer with Linux network namespace (sw4)

`openAppRenderer` accepts already admitted HTML bytes and a trusted native Chromium
binary from system directories or a dedicated installation directory mounted read-only. Native executable aliases resolve before mounting. It remains
unregistered: no catalog, UI, app tool, runtime consumer or default configuration
changes. The inert policy's `available:false` continues to describe that absence.

Linux requires system Bubblewrap. A new mount/user/PID/IPC/UTS/network namespace
contains the whole browser process tree, with `--unshare-net`, dropped capabilities,
private /tmp and /run, a private profile and no workspace, app store, home credentials
or host runtime socket mounts. CDP uses inherited descriptors 3/4 with
`--remote-debugging-pipe`; no TCP debugging endpoint is created. Chromium's nested
sandbox is disabled only inside this mandatory Bubblewrap wrapper. Failure to start
Bubblewrap refuses; Windows and macOS refuse before launch with no fallback.

The initial virtual HTTPS document is fulfilled from memory with the #531 CSP as
an HTTP header. Later requests and WebSockets are aborted. Background network,
component updates, pings, DNS prediction, QUIC and speculative features are disabled;
all host resolution maps to NOTFOUND. These layers supplement the OS network
namespace. An aborted navigation may show Chromium's local error document; it does
not gain access to the host network. Readiness is still the bounded inert schema,
main-frame only, once, with no command or data bridge. Cancellation and explicit
close terminate the dedicated browser; the agent's browser is independent.

Native gate: ATOMIC_AGENT_REQUIRE_BWRAP=1 and
ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH pointing to the native Chromium binary,
then `npx vitest run src/tools/app/app-renderer.test.ts`. Distribution launch scripts
that need additional host configuration are not the native executable. Tests use
only synthetic HTML and loopback spies, including a raw socket without routes/CSP,
normal rendering, readiness and process-tree cleanup. Native Linux evidence does
not certify macOS or Windows confinement; those platforms refuse.

## Opt-in catalog and isolated UI preview (#2047 sw5)

`tools.apps.enabled` defaults to `false`. Restarting with it enabled registers only
`app.list`, `app.read`, `app.create`, `app.update` and `app.delete`, with closed
schemas. Fusion workers and runtime-origin turns exclude them; restrictive headless
allowlists must name each tool exactly (`app.*` is insufficient). Off preserves the
previous catalog, grammar and stable-prefix bytes.

The runtime also requires enabled notes memory and a non-incognito session. Enabling
the catalog grants no filesystem scope. Each operation outside admitted read roots
asks one-shot `fs_read_outside` for the dedicated app directory; it does not extend
the session grant. Mutations retain the existing write/Trash approval funnel.

The sidecar UI request `app_open` is registered only with the option enabled. It
requires the active owning session and explicit one-shot `trust_config` consent to
the exact admitted, masked page hash. Changed content needs a fresh decision. Human
Deny remains binding with smart approval enabled. Only the Linux Bubblewrap renderer
with verified network namespace and native Chromium is used; unsupported/unverifiable
hosts refuse with an actionable error. There is no fallback renderer.

The result is a raster JPEG preview, not an interactive app: fixed 1280×720 viewport,
at most 512 KiB before base64, no input/runtime bridge. No HTML is returned to the UI,
and the renderer closes before completion. Preview bytes are never stored. Model
reads retain their 64 KiB text limit; rendering uses the complete validated masked
page up to the existing 4 MiB limit. Existing local HTML remains untrusted source data.

Checks: `npx vitest run src/tools/app src/prompt src/runtime/runtime-app-access.test.ts
src/sidecar/app-ui-route.test.ts sdk/typescript/src/protocol-compat.test.ts`.
Native probe: `node --import tsx docs/reviews/upstream-import-2026-12-10-app-ui-probe.mjs`
on Linux with Bubblewrap and `/usr/lib/chromium/chromium`; this creates only an inert
fixture and measures a local TCP/HTTP spy after verifying that the spy is reachable.
