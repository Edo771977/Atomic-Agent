# Canvas pages and compile-only diagnostics

Status: current
Owner: src/tools/canvas/

`canvas.render` saves one new chart or HTML page in the session working folder.
It remains a filesystem mutation, uses the existing `requireFsApproval` funnel,
and is neither read-only nor available to Fusion workers. Existing deny/trust
rules and input protections are retained; there is no overwrite option or new
file-reading surface. Successful records keep the existing canvas/attachment
consumers. No HTTP frame, tool catalog, grammar, widget bridge or renderer is
added by W18.2a.

## Validation and budgets

[canvas-script-check.ts](canvas-script-check.ts) compiles inline classic scripts
with `new vm.Script`; it never calls a run/evaluate method. Modules, JSON and
template script types are left uncompiled. A script source cannot be checked
here and is refused without echoing its URL. This is a bounded diagnostic,
not HTML sanitization, a network barrier or a security sandbox. HTML remains
data: the tool does not launch a browser, load a library or execute a page.

The scanner advances through each complete script block once and rejects an
unterminated block. Script count and aggregate classic-source bytes are checked
before compilation. At most three syntax problems are returned. This is not a
full HTML parser; unusual inert markup can still need editing after a diagnostic.

Script diagnostics use fixed text plus numeric script/tag coordinates. V8 messages,
source excerpts, identifiers and stacks are never returned: they can contain
credentials or instructions supplied by an imported page. No source text is
clipped before masking or promoted as trusted feedback. Since the diagnostics
carry no outside text, they do not need an untrusted-content fence or taint;
this does not classify the saved HTML as safe or execute it.

The line is the opening tag's scanner position, labelled `tag starts at page
line`; it is not the exact JavaScript error line. CRLF counts as one break;
CR, LF and Unicode line/paragraph separators each count as one. No compiler
stack or `sourceURL` metadata supplies coordinates, and no content-selected
number is clamped and presented as a verified location. Script numbering follows
the scanned tags, including skipped script types.

| Surface | Limit |
| --- | --- |
| Raw JSON argument text/work | 1 MiB UTF-8/work budget including keys and scalar values |
| Input structure | 20,000 visited values, depth 16; plain JSON data without accessors |
| HTML | Existing 1,000,000 UTF-16-unit ceiling plus the aggregate byte budget |
| Script tags | 64 per page, including skipped script types |
| Classic script sources | 256 KiB UTF-8 in aggregate |
| Rendered page | 2 MiB UTF-8 after HTML escaping and wrappers |

Title, label/series-count and chart-shape limits still apply. Bounds are checked
before approval or file creation. Compilation and markup construction are
synchronous and bounded, not preemptible; cancellation is checked before work,
between script compilations and across the asynchronous write/approval boundary.

## Destination and publication

[canvas-file.ts](canvas-file.ts) captures the canonical parent and filesystem
identity before approval, then rechecks them before writing and before reporting
success. It opens only a new regular file with `wx+` and mode `0600`, verifies
the bytes through that owned handle, and checks the final path identity. The
caller retains a cleanup receipt until its last abort/result checks and releases
it synchronously only when returning the completed record. A gate abort is
normalized back to the invocation's abort reason.

A file created while approval was pending is preserved. Cleanup removes only
the still-owned identity under the unchanged parent; a replaced or moved path
is left alone. No temporary file belonging to somebody else is consumed.

The final file is created directly: another local process can observe a partial
file while it is being written, and a crash or failed cleanup can leave an
unannounced file. No canvas record is returned before the checks complete.
Portable Node path checks do not isolate against arbitrary concurrent OS writers:
races between checking and operating on a path remain an OS limitation. Changed
namespaces are not traversed for cleanup. Filesystem identities must be available;
Windows inherits directory ACLs and POSIX mode is not a Windows ACL attestation.

Incognito retains the existing explicit-artifact behavior: a requested canvas
is a file write under the same gate. There is no new compiled-code cache,
widget state, browser profile, model request, process launch or egress.

## Provenance and checks

See [W18.2a source/hunk reconciliation](../../../docs/reviews/w182a-canvas-check.md).
The independent diagnostic precedes the deferred #1821 host descriptions.
Only the canvas portion of #2081 is imported; this is not full #2081 coverage.

Focused command:
`npx vitest run src/tools/canvas --maxWorkers=1`.
The permanent race tests require the ability to create a real directory
junction/symlink in their temporary fixture; failure to create it is not counted
as a passing race test.
