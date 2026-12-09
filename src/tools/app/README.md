# Local app storage contracts

Status: current
Owner: src/tools/app/

The inert #2047 first slice defines the version-1 manifest and fixed layout: `<stateDir>/apps/<id>/app.json`, `index.html` and the reserved `versions/` directory. IDs are lowercase ASCII slugs, at most 64 characters. A manifest is a closed UTF-8 JSON object, at most 16 KiB, with a fixed entry name, canonical UTC timestamps, a display name of at most 80 Unicode code points and a page byte count from zero to 4 MiB. Serialization projects only the declared fields in fixed order; an unknown schema version needs a future migration. Sorting is independent of locale.

`appPaths` describes lexical paths only. It grants no filesystem access and does not attest links, native aliases or read scope. A later host reader must check those boundaries before I/O. There is no default state directory, disk access, directory creation, write/update/delete API, renderer, shortcut, network client, catalog or tool registration here. HTML and JavaScript remain untrusted file bytes and are never interpreted by this contract.

Checks: `npx vitest run src/tools/app src/prompt`; `npm run lint`; `npm run imports:check`; `npm run typecheck:tests`; `npm run docs:check`.

The second slice adds `createAppReader`, an inert host API for current-page list/read. It is not registered as a tool. Every dependency is required: state-directory provider, live memory-enabled predicate, session read roots, protected-input inventory, existing dispatch read checker and output masker. The host must include its live incognito state in the memory predicate; `ToolContext.incognito` independently refuses reads. Disabled/incognito/cancelled calls do not look up the store. No default root or implicit grant exposes the global agent state.

List calls the asynchronous host read checker once per candidate manifest. Descriptor identity, scope, protected-input and memory checks still run around the open and read. Native results are checked again for UNC before any roots lookup or stat; path comparisons on Windows and macOS ignore case.

Each directory/file is checked against native canonical roots and the live read checker before use and after asynchronous decisions. Remote UNC spellings are rejected before native path resolution. Protected paths, directory roots and existing hard-link identities are refused. File snapshots bind full-width device/inode IDs, size and timestamps across admission, descriptor open, host decisions and read completion; the manifest is read again after the page to refuse mixed revisions. Normal internal aliases, spaces, nested projects, Windows 8.3 and non-C drives remain supported. Missing scoped stores list as empty. File contents must be valid UTF-8; page BOM bytes are preserved.

Manifest reads are at most 16 KiB and page reads at most 4 MiB, admitted before allocation/open. Listing examines at most 2,000 entry candidates with a 32-entry directory buffer, retains at most 500 metadata rows and stops at the 64 KiB encoded JSON ceiling. Invalid/unreadable candidates and exhausted bounds mark the result truncated. Full fields are masked before output budgeting; page truncation also respects encoded JSON bytes. Source chat IDs are not returned. Both outputs are explicitly untrusted; HTML/JS is returned only as text. No write/update/delete, version restore, renderer, shortcut, network/catalog or runtime wiring is included.
