# OS tools

Status: current
Owner: src/tools/os/

The registry wires filesystem, shell, web, git, process and document tools. Preserve dispatch approval, read scope, declared-input protection, restore manifests and detached shell-job semantics. Paths are resolved relative to workingDir with supported home expansion. Project location resolution searches known project sources; it is not an unrestricted arbitrary-disk scan.

Shell registration supplies an asynchronous host execution context for the [CLI runtime boundary](../../cli/docs/tool-runtime-boundary.md). The shared sandbox runner registers process identity and forwards runtime consent to the owning ApprovalGate. Existing textual rules remain unchanged; a textual one-shot is consumed once by that execution.

Web search/fetch has provider-specific extraction, challenge detection and HTTP retry/timeout boundaries. Reading a page and browser interaction are different operations; do not silently substitute navigation for text retrieval. SSRF and response limits belong to dispatch/transport guards.

Read [tool instructions](../AGENTS.md), [contracts](../docs/contracts.md), [OS registry](index.ts), [fetch](web/web-fetch.ts), [search](web-search/index.ts), [project location](fs/fs-locate-project.ts), and [shell](shell/shell.ts). Tests live beside each tool; run affected tools/os tests and the resource-class/schema completeness tests for catalog changes.

## Operation owners

- [Filesystem](fs/README.md): operations, input/read/approval guards, restore store and project location.
- [Shell](shell/README.md): execution, timeout/detach and job registry; existing [command guard](shell-command-guard/README.md) retains policy rules, recognition limits and adjacent tests.
- [Web/HTTP](web/README.md): fetch/extraction/challenges/SSRF and request transports; [web search](web-search/index.ts) retains provider orchestration and consumes shared HTTP helpers.
- [Code map](code-map/code-map-tool.ts): `os.fs.code_map` (ATO-652), a read-only, token-budgeted outline of a project (files ranked by cross-file references, PageRank over identifier mentions) or the skeleton of one file. The default parser is the dependency-free [regex backend](code-map/regex-outline.ts) for TS/JS, Python, Go, Rust and Java; a [tree-sitter backend](code-map/tree-sitter-outline.ts) is used only when `web-tree-sitter` can be imported and `ATOMIC_AGENT_TREE_SITTER_DIR` holds grammar WASMs, and falls back silently otherwise. Outlines are cached per file by mtime and size. The walk reuses `os.fs.glob`'s default ignore list and a walk budget; the path is read-scoped like other reads.
- [Structural code tools](code/index.ts): `os.code.search` and `os.code.rewrite` (ATO-696) run the user's own `ast-grep` CLI ([resolver](code/ast-grep-resolver.ts): `ATOMIC_AGENT_AST_GREP_PATH`, then `ast-grep` on PATH, on Windows only a real `.exe`, following npm's `.cmd` shim to the native binary beside it; nothing is bundled, a missing binary is an error that says how to install it). ast-grep only finds and computes replacements ([its JSON](code/ast-grep-json.ts)); [the rewrite](code/code-rewrite.ts) applies them itself on the file bytes, previews a diff by default and writes through the fs write funnel: one approval, all files or none, masked-secret refusal, stale-read notice, replace guard and parse/content warnings, like `os.fs.patch`. Every run gets `--config` pointing at an empty sgconfig in the temp folder and a cwd outside the project, so a repository's own `sgconfig.yml` (which can name a native `customLanguages` library) is never read. Both paths are read-scoped.
- [Media text](media-text/README.md) (ATO-1051) is available through the human-only **/media-text** terminal command when **tools.mediaText.enabled** is true. It reads single static PNG/JPEG images using installed Tesseract by default (10 MiB, 20 MP, 8192 px per side, 30 s, 16 KiB, one consent, no network). Local vision requires a separate explicit engine selection and configuration as described in the linked guide. It transcribes one local audio file with a 25 MiB input, a 120 s processing limit and a 16 KiB UTF-8 text limit. Audio file access and any audio model download require independent one-shot approvals. The terminal shows masked untrusted text without passing it to the provider. The download has a 512 MiB/10 minute limit, checks origin on every hop and publishes only a verified digest. An installed model needs no network.
- [Office files](office/index.ts): `os.fs.docx` (create from blocks, append, find-and-replace across split runs in body, headers and footers; OOXML written directly with `jszip`) and `os.fs.xlsx` (create, write rows with `=` formulas, `bold`/`numFmt`, read a range with formulas; on `exceljs`, workbooks saved with `fullCalcOnLoad`). Writes go through the fs approval funnel and the restore store (`office-write.ts`), atomically via a temp file; reads of an existing file are read-scoped (ATO-541). Reading text stays `os.fs.read_document`.
  Opening an existing DOCX, XLSX or PPTX is limited to 256 MiB of total
  uncompressed data and 64 MiB per archive part. This covers Word append and replace, Excel read,
  write and chart, and Office text extraction with `os.fs.read_document`.
  An oversized archive produces an `Office package exceeds the uncompressed
  size limit (268435456 bytes)` or a per-part size limit error.
  The ZIP reader retains verified markup and counts decoded media in streaming
  chunks, keeping the original compression for non-markup parts. The same
  limits and storage strategy apply to OpenDocument and EPUB extraction.
  DOCX text extraction describes referenced images by their archive name,
  validated byte size and available alternative text. The text result does
  not embed the image bytes.
- Existing [archive](archive/index.ts), [document reading](read-document/index.ts), [git](git/README.md) and [process tools](proc/index.ts) retain their owners.
- [PowerPoint writing](pptx/index.ts) (`os.fs.write_pptx`) builds an editable deck in-process with JSZip and rides the `os.fs.write` approval funnel; its round-trip test reads the deck back with the PPTX extractor. Each slide gets a [layout](pptx/pptx-layout.ts) (title, bullets, two-column, quote, big-number, image-full, chart, section, comparison, timeline, table), named by the model or picked from its content, and bullets that do not fit move to the speaker notes ([renderers](pptx/pptx-layout-render.ts), [additional layouts](pptx/pptx-layout-render-extra.ts)). The [fit](pptx/pptx-text-fit.ts) estimates wrapped height from [per-character widths](pptx/pptx-text-measure.ts) and the layout's text area, retaining bullet-count caps; it is an estimate across viewer fonts, rather than a guarantee from real font metrics. A comparison fits each side in its own column at the lifted levels and falls back to bullets when a side keeps no points; its preview retains both headings and up to two points per side. Actual layouts produce private [previews](pptx/pptx-slide-progress.ts), released only after approval to the owning opted-in HTTP request through its explicit publication scope. Whole strings are masked before the 80-character/96-byte text limits, with six bullets and closed layout/theme/visual fields; notes, image paths, table cells and chart values are omitted. Each request admits at most 200 previews/2 MiB raw text and emits at most 256 KiB of JSON payloads (2 KiB projected updates, 4 KiB complete payloads, plus bounded SSE framing). Invalid/unrepresentable previews and backpressure are dropped; no arbitrary callback runs inside the writer. Progress does not attest delivery or grant access: a later IO error can follow it, and only actual publication creates the separate file receipt. Cancellation, read scope/taint, input protection, restore and write budgets remain enforced.

The fitter uses the renderer's actual two-column split and shared [timeline geometry and markers](pptx/pptx-timeline.ts). Complete timeline steps that do not fit remain intact in notes. When no timeline prefix fits, the bullets layout determines which text goes into the final notes. Comparison overflow repeats the relevant side heading and charges that context to the final notes budget. [Tables](pptx/pptx-table.ts) use measured row heights and a smaller font when the ordinary rows would crowd the frame or caption. When the complete grid cannot fit at 6 pt, the caption and bullets render as text and the notes preserve the table as one JSON array per row, within the same notes budget. Fit remains an estimate across viewer fonts.

Root index intentionally composes and exports registrations in the previous order. Clipboard/email/notify/window platform tools and expand-home remain root operations/shared path support; they do not acquire filesystem/shell/web state. Tool names and agent resource classes are unchanged; the PPTX descriptor and schemas include the named layout additions described above.

Office writes also report `details.change` (`created` or `updated`) from the
successful publication, alongside their absolute path. An opted-in HTTP request
can project `office_file: {path, change}` on its own `tool_result` only with the
opaque builtin publication receipt ([scope](office/office-publication.ts),
[frame](../../http/office-file-frame.ts)). Metadata is bounded and secret-masked;
a path that changes under masking is omitted. This performs no read, grants no
access or trust, and is absent on failure, cancellation, other streams and
`/api/events`. The protected PPTX writer and its budgets remain unchanged.

### Reading archive entries

Local archive previews keep the beginning. When the entry exceeds the
byte, summary or batch allowance, the result describes the approved
extraction route. Use a fresh destination and narrow the selection with
the extract tool's include argument. Reading an entry itself writes no
files and grants no approval.

### Long local document results

Use the optional nonnegative integer `offset` to resume any format. Count
Unicode code points from zero in the extracted, masked selection, including
blank lines. Copy the full suggested call. The [local projection](../../agent/document-summary.ts)
fits text and continuation inside 8,000 UTF-16 units and the batch share.
A complete short local read keeps its usual whitespace compression.

Each read checks the file again. A live session or Fusion worker remembers
up to 16 selections across all files and one masked extraction (at most
2,097,152 UTF-16 units and 64 KiB of metadata). Sheets and page ranges can
be interleaved. Changed content, file identity or masking requires restarting
that selection without offset. New, evicted and restored selections warn
that continuity is unverified when resumed.

The last local part reports missing source text, including for offsets past
the extracted end. A byte-limited result can suggest restarting with a larger
`maxBytes`. Cloud also marks the end of extracted text when the extractor reports
omitted source text. The warning is outside the character offsets.
Formatting-only warnings do not indicate missing text.

Extraction limits still apply. Cloud keeps the complete selection if it
fits or the link has no known window. Otherwise the [commit step](../../agent/cloud-document.ts)
shares 80% of the remaining input space among this batch's documents,
after accounting for the response, safety margin and other messages.
It checks both the flat prompt and the serialized native request, including
JSON escapes. In the agent loop, a partial batch needs at least a quarter
of the history allowance (and at least 1,024 estimated tokens). After an
80% part the next quota would be about 16%, then 3.2%. The quarter floor
stops that sequence before the second part. Complete results always take
precedence, including a short final remainder. When space runs low, the
[compaction service](../../runtime/docs/compaction.md) gets one opportunity
to free history before the batch is priced again. If automatic compaction
is off or space is still insufficient, the result explains how to proceed.
A smaller fallback may omit complete document pairs from its own view with
an explicit warning. The saved transcript retains the original bytes.

### EPUB and MIME document reads

Each EPUB, EML, or MBOX read budgets fragment input, returned text, and HTML formatting separately. `maxBytes` covers the displayed text, including headers, markers, separators, and attachment listings. Fragment input is limited to five times `maxBytes` within 16–64 MiB. HTML formatting starts with 30% of `maxBytes` in work units, within 128 Ki–3 Mi units, and charges serialized tags, attributes and 16 units per node. Taking a smaller page range gives the selected fragments a fresh formatting budget.

Use the warning's `pagesFrom` value to continue. A later item that exceeds the remaining space is deferred to a fresh window. A first item that exceeds the entire window can be shown as a truncated prefix. The first item can abbreviate its email headers to a From/Subject line or omit the EPUB title to fit a complete body. Forwarded-message and MBOX markers remain visible. The result flags the omitted framing and suggests increasing `maxBytes` for the full headers or title. In EML, `pagesTo` applies to displayed body parts, and alternative representations count as one body part. Once the body is complete, the warning for any deferred attachments gives a `pagesFrom` value beyond the body parts to continue through complete lines. Increase `maxBytes` if a single line cannot fit. For MBOX, follow the body continuation first, then use the attachment warning to retry that message with more space.

#### HTML formatting limits

Wide sibling groups use more of the shared formatting budget. Long lists and sequences of line breaks in containers may switch to plain text earlier, with a warning. Standalone HTML uses a plain-text fallback limited to 384 Ki characters, so a long document can lose its tail after a truncation warning.

Groups below the wide-sibling threshold can still be slow when they follow a long text run or occur at multiple nesting levels. The existing Turndown join cost and retaining the tail of standalone fallback output are tracked in [#279](https://github.com/Edo771977/Atomic-Agent/issues/279).

### Outlook document reads

The outer message and all embedded Outlook messages share the same input, formatting, and displayed text budgets. The outer HTML body can use the full per-document formatting allowance, even with a small `maxBytes`. Its work still counts toward the budget for embedded messages.

HTML conversion also accounts for joining very wide groups of sibling nodes. Very wide groups with enough text to exceed the per-document allowance use plain-text extraction.

HTML, EML, MBOX, MSG, EPUB, DOCX, DOC, XLSX, PPTX, RTF, ODT, ODS, ODP and PDF
use fresh extraction threads. DOC passes bytes directly to the reader. Plain
text runs on the calling thread. Document and research verification
still use their own child process. Each runtime
admits two reads and queues up to 32 requests before loading file contents.
The web queue is independent. Stop and shutdown discard partial results.
Reader errors discard excerpts and report a safe diagnostic. A 120-second
timeout or an unexpected worker exit can return the first available excerpt
with a warning specific to the cause. File resolution, reads and final output
limits stay in the dispatcher. Injected test extractors run in the calling thread.

### Office and PDF extraction memory

Each runtime shares two document slots across turns. Office workers use an
8 MiB stack. PDF workers use 1,176 KiB to approximate the main thread’s
stack after the worker reserve and preserve the dense-line layout fallback. Effective RAM is the smaller of physical memory and any nonzero
`process.constrainedMemory()` limit. The high old-space limit is the smallest
of half that RAM, the main V8 heap limit and 4 GiB. First attempts use at most
one eighth of effective RAM, 1 GiB and the high limit. Only one retry can run
at a time, keeping combined old space within five eighths of effective
RAM and 5 GiB. These limits exclude young generation, external allocations
and other process memory. They do not bound RSS.

PDF text extraction always substitutes the optional canvas module during
PDF.js import. It reads glyphs without loading Skia. A timeout can return
a prefix of completed pages and suggests narrowing the requested range.

Only `ERR_WORKER_OUT_OF_MEMORY` triggers a retry, and only if the high limit
is larger. The failed worker terminates and releases its slot before the
request waits for the high limit. A retry takes a regular slot, reopens the
admitted path, checks file identity, size and SHA-256, and starts with no
excerpt. Both attempts share 120 seconds of active time including file I/O.
Queue time is excluded. Stop and shutdown cancel either attempt or wait.
Exhausting the final allowance reports that the document needs too much memory.

**Node and single executable applications (SEA)** can inherit V8 flags such
as `--max-old-space-size` through the command line or `NODE_OPTIONS`. These
can override **all** worker heap limits, including web, even with empty worker
`env` and `execArgv`. Remove heap overrides before launching the agent or
running memory tests. With `ATOMIC_AGENT_WEB_WORKER_TEST=1`, the tests check
effective V8 heap sizes before stressing workers because reported
`resourceLimits` alone can still show the requested values.

`os.fs.read_document` reads Outlook `.msg` files up to 32 MiB (33,554,432 bytes). Larger files fail with `Outlook .msg input exceeds 33554432 bytes` before extraction. The `maxBytes` argument limits returned text and does not raise the input limit. A plain body can occupy up to 8 MiB within the compound file's shared work budget and is preferred when present. HTML conversion removes comments, styles, scripts and the head before applying its Markdown limits. It keeps only attributes used by the converter (up to 2 KiB each). Data URI links keep their labels and inline data URI images keep their alternative text. The Markdown budgets cover 768 Ki characters of decoded text and retained markup, 576 Ki characters of output and 30,000 nodes, excluding whitespace-only text. The renderer flattens only the affected structure beyond 128 rendered elements in depth or 32 nested quotations. It folds nested tables into their outer cells and reports nesting beyond 64 levels separately from tables wider than 64 columns, which are flattened locally. If the document exceeds a global budget or 2,048 levels of input nesting, the reader switches to plain text with a separate 384 Ki-character limit and warns if text was truncated. A compressed RTF-only body produces a warning.

## Screen control (macOS)

[`screen/`](screen/index.ts) owns `os.screen.capture`, `os.screen.click`, `os.screen.type` and `os.screen.key` (ATO-525). They are opt-in: registered, and kept in the prompt, only when `tools.screen.enabled` is `true` (default `false`, read at start) and the host is macOS; Windows and Linux are ATO-527. No new dependency: `screencapture` and `sips` make the picture, one constant JXA program (`osascript -l JavaScript`) posts CoreGraphics mouse and keyboard events. What it acts on travels as JSON in `ATOMIC_SCREEN_PAYLOAD`, never spliced into script source, and the child gets an allow-listed environment.

- Capture saves a JPEG under `<tmp>/atomic-agent-screens/<session>/` (outside the working folder), long side capped at 1280 px, and reports the image-pixel-per-point scale (and region origin). It asks as `screen_capture` (silent from level 3, like `http`; grantable per session), with a preview naming the frontmost app. Tool results are text, so a model sees the picture through `vision.describe` on that path; a model that cannot see gets `vision.describe`'s usual refusal. A Screen Recording grant missing (`CGPreflightScreenCaptureAccess`) or an empty capture returns a message naming the host app and the System Settings pane.
- Click takes the image's pixel x,y; the session's last capture maps them back to points (an explicit `scale` overrides it). Type sends text as Unicode key events or (`via: "paste"`) through the clipboard, restored afterwards; at most 2000 characters per call. Key parses chords such as `cmd+shift+t` into ANSI key codes and refuses app, window and space switchers, Spotlight and Force Quit.
- A window snapshot (ATO-532): `os.screen.capture { app?, window?, text? }` captures one app window instead of the display. The probe lists the on-screen windows front to back (`CGWindowListCopyWindowInfo`, normal layer, at least 40x40 points, up to 60); the first whose app name or bundle id matches `app` (exact before substring) and whose title contains `window` is taken with `screencapture -x -o -l <window id>`, so a covered window comes out whole. No match returns the window list, so the model can ask again or let the user pick. It asks as `screen_capture` with a preview naming the window, saves `window-<stamp>.jpg` in the same folder, and remembers the window frame as the capture geometry, so `os.screen.click` works on that picture. `text: true` also walks the window's Accessibility tree through System Events (depth 12, 800 elements, 20 000 characters; password fields are never read) and saves `window-<stamp>.txt` next to the picture; without the Accessibility grant the picture still comes back with a note. A snapshot only looks, so browser and terminal windows may be captured (the same as a full-display capture shows them); windows of the keychain, login and security prompts and password managers ([`screen-window.ts`](screen/screen-window.ts)) are refused. The result tells the model to show the picture with `reply.attachments`; the desktop shows screenshots from this folder in the chat.
- Every input call first probes Accessibility (`AXIsProcessTrusted`) and the target app: the owner of the topmost window under the click point, otherwise the frontmost app. No grant means an actionable error and no prompt. The target is classed by bundle id on every call ([`screen-protected.ts`](screen/screen-protected.ts)), as Claude's own computer use does: the agent's own terminal or desktop app, System Settings, the keychain and login prompts, password managers, script runners and command launchers (Alfred, Raycast, Hammerspoon, Keyboard Maestro; ⌥ Space is refused) take no input at all (a slash command typed into the agent's own terminal would raise its approval level); web browsers (Safari, Chrome, Arc, Edge, Firefox, Brave, Opera, Vivaldi, Chromium, Orion, DuckDuckGo, … and their web apps) are look-only, so a password or a payment goes through the browser tool's `browser_secret` / `browser_commit`; terminals and IDEs (Terminal, iTerm2, Warp, Ghostty, VS Code, Cursor, JetBrains IDEs, …) take clicks but no typing or keys (`os.shell.run` runs commands). A refused or unidentified target is refused at every level without a prompt, with the tool to use instead. Otherwise it asks as `screen_control` (silent from level 4, like `shell`; grantable per session), with a preview naming the action, the screen point and the target app; typed text is shown in full. The action is pinned to the approved app: the script brings it back to the front if the approval UI took focus, re-checks the click owner, and does nothing rather than post input elsewhere.
- `os.screen.point` (ATO-1018) shows the user where to click: up to 8 arrows, boxes or short labels, optionally numbered, in the pixels of the session's last capture (mapped like a click) or in global screen points (`coords: "points"`, any display). It only draws: it never moves the mouse, clicks or types, asks nothing, and refuses input-shaped arguments. It is registered with `os.screen.capture` when `tools.screen.point` is on (default) on macOS, without `tools.screen.enabled`; capture registered that way runs only for a session whose host draws marks, so a terminal, a channel or a scheduled task still cannot take screenshots without `tools.screen.enabled`. The marks travel on `details.screenMarks`; the HTTP stream copies them into the `tool_result` frame as `screen_marks`, and only a stream opened with `X-Atomic-Screen-Overlay: 1` (the desktop app on its own local agent, [`screen-overlay-hosts.ts`](screen/screen-overlay-hosts.ts)) counts as a host. Anywhere else the tool answers that marks need the desktop app.
- All four share one serial resource class, so a batched click and capture run in emitted order. Fusion workers never see them: the desktop stays with the orchestrator's turn.
