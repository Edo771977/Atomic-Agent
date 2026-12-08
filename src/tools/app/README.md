# Local app storage contracts

Status: current
Owner: src/tools/app/

The inert #2047 first slice defines the version-1 manifest and fixed layout: `<stateDir>/apps/<id>/app.json`, `index.html` and the reserved `versions/` directory. IDs are lowercase ASCII slugs, at most 64 characters. A manifest is a closed UTF-8 JSON object, at most 16 KiB, with a fixed entry name, canonical UTC timestamps, a display name of at most 80 Unicode code points and a page byte count from zero to 4 MiB. Serialization projects only the declared fields in fixed order; an unknown schema version needs a future migration. Sorting is independent of locale.

`appPaths` describes lexical paths only. It grants no filesystem access and does not attest links, native aliases or read scope. A later host reader must check those boundaries before I/O. There is no default state directory, disk access, directory creation, write/update/delete API, renderer, shortcut, network client, catalog or tool registration here. HTML and JavaScript remain untrusted file bytes and are never interpreted by this contract.

Checks: `npx vitest run src/tools/app src/prompt`; `npm run lint`; `npm run imports:check`; `npm run typecheck:tests`; `npm run docs:check`.
