# Browser tools

Status: current
Owner: src/tools/browser/

## Human scenario consumer

`browser.scenarios.enabled` defaults to false. The human TUI commands
`/scenario list|save|export|trust|replay` compose [scenario-consumer.ts](../../runtime/scenario-consumer.ts)
through bootstrap's runtime tool composition and the existing per-session
TurnController. There is no model-callable tool, prompt descriptor or new sidecar
endpoint. Disabled commands do not inspect a session/store or start the browser.
The contract parser's inert `SCENARIO_CAPABILITY` is unchanged; it is not the
consumer's opt-in switch.

The consumer reads a project JSON file via canonical regular-file admission and a
bounded descriptor, rechecking identity around read approval and I/O. Both scope
and protected-input checks apply; aliases into the project remain usable, while
links escaping it refuse. `store.save` owns the write decision, and `forgetTrust`
removes the imported name's previous session/content decision even for identical
content. Trust previews show the canonical digest and steps through central
masking. Store privacy checks receive the actual session context.

The [export command](../../runtime/scenario-export.ts) shows the destination,
name, digest and canonical v1 JSON before the filesystem write gate. Literal
type steps get a cleartext warning. No browser, parameter prompt or network is
needed. The parent must exist inside the project. Internal links are allowed.
The writer rechecks identity after approval, creates exclusively, reopens and
compares file ID and bytes. A mismatch requires human review and never triggers
automatic deletion. If the parent is replaced between validation and exclusive
open, at most an empty file may be created outside the project in that window.
The post-open checks report the mismatch before writing bytes. A level allowing
automatic project file creation can proceed without a question after preview.
Only Windows checks short aliases (up to eight base characters including a
tilde and numeric suffix, up to three extension characters).
Only the definition travels. Import with save needs fresh trust.

The private replay registry receives the runtime's real read check, egress guard,
read-taint dispatch callback, untrusted-output callback, approval gate, live
credential masking catalog and agent-owned Playwright backend. Parameters enter
a private Ink view, with no saved default, composer history or input event-bus
sink. Secret parameters are masked in results, trace, logs and approvals;
non-secret parameters may appear in tool traces, page output and approval previews.
The turn owns cancellation, saved-session marking, read-taint and cleanup; replay
steps call no inference and do not recursively enqueue executeTurn.
Prior session grants, read roots, write-turn receipts and denials are suspended
under the FIFO and restored on every exit, unless explicitly revoked in the
meantime (for example by leaving the chat). Operation-local decisions are discarded.
Only this consumer scopes browser approval requests as askEveryLevel/oneShot:
levels, smart review and session grants cannot approve sensitive replay steps.
Ordinary admitted navigation adds no question; standalone replay is unchanged.
Factory-owned deferred chats keep their actual object/id/birth in memory, under
the same FIFO and signal, without creating a row or trace. A store tombstone,
changed birth or copied object cannot authorize this path. Saved chats retain
the native database turn mark. Privacy and read-taint use the actual session.
The store's exact fixed archive path skips only project read scope, retaining
state-secret checks and the store's protected-input and identity guards; no state
directory root is granted. Content trust stays separate and session-local.
No `screenLinux` dependency is passed: screen steps are refused before trust or browser startup.

The replay retains the fixed 200-step/60-second/16-KiB/five-minute input ceilings.
Returned page text is masked and explicitly untrusted. A live page can change
between inspections; unique semantic targets reduce but do not remove that risk.
Actions are not rolled back and uncertain steps are never automatically retried.
The #555 HTTP/TCP/SNI limit below still applies. [User commands and ordinary JSON
example](../../../docs/user/local-opt-in-tools.md#browser-scenarios-in-the-tui).

New native tests require `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1` (Chromium, local
servers, real runtime) or `ATOMIC_AGENT_SCENARIO_REPLAY_FS=1` (file/alias fixtures).
The default consumer, turn, replay-policy, private-input and sidecar-projection
checks use fixtures/mocks and are **simulated**. Native test evidence is reported
separately; an opt-in variable is never a product enable switch.

The [night 17 destination evidence](../../../docs/reviews/upstream-import-2026-12-12-night17-browser.md)
extends #568 with exact-spy NetLog dependencies and twenty native repetitions per
platform. Blocked iframe TCP persists with and without targeted prediction flags;
the socket-to-connect-job edge is recorded, the originating preconnect chain is
incomplete. This is diagnostic/test work only; production flags and the documented
network limit remain unchanged.
Like the observation test, `browser-network-causality.test.ts` runs only with
`ATOMIC_AGENT_BROWSER_OBSERVATION=1`.

`browser.*` drives a Chromium-family browser through Playwright (`playwright-backend.ts`) behind the `BrowserBackend` interface, so tests run on a fake backend. The host-only [Linux screen replay](scenario-replay-screen.md) has a separate opt-in contract.

## Approval gate


- Local file URLs must map to a valid native path. Drive-less Windows URLs, unsupported file hosts, malformed escapes and decoded NUL bytes are refused before opening or reading them, including behind `view-source:` and when a redirect or frame supplies the URL; a non-web grant cannot override that refusal. The shared read-dispatch wrapper refuses invalid URL targets before calling `browser.navigate` or `browser.tabs` new, independently of worker/session scope or approvals; the browser adapters retain their own guard for direct embedders and landed pages.
- `browser.navigate` and `browser.tabs` new ask before a non-http(s) URL (`browser_nonweb`, level 5). A `file://` URL (also behind `view-source:`) is a local read: it is a read-scope target (`../read-scope/read-scope-targets.ts`), so it asks as `state_secret` for the agent's own secret files and as `fs_read_outside` outside the scope, and its `browser_nonweb` session grant covers that file's directory only (`grantKey` `file:<dir>`; a directory URL keys to itself, not its parent). Where a page lands is checked the same way (`policy.localPages`, built by `localPageCheck` from the runtime's `confineReads` options): after navigate, tabs new, click, Enter and search, a page on a local file outside the read scope or on one of the agent's secret files (a meta refresh, a `file://` listing's parent link) clears the tab and comes back as a `local_file_refused` tool error — refused, not asked; and `read_aria`, the world snapshot and `screenshot` refuse such a page however it got there. The file the call itself named was checked at dispatch and is exempt for that call. A `javascript:` (or `vbscript:`) URL is refused outright: it runs code in the open page, so a `browser_nonweb` answer would otherwise stand in for the click/type gates below.
- `browser.click` and `browser.type` read the target first (`describeRef`, `describe-element.ts`): the nearest enclosing button / link / submit / menu item / tab (an icon inside a button counts as the button), its name (aria-label, aria-labelledby, label, text), form facts and the URL of the frame it is in. `classify-browser-action.ts` then decides. The check runs after the stale-ref preflight and before the backend acts.
  - `browser_commit` (level 4, grantable for the session): submit controls; clicks named send / post / publish / delete / save / confirm / allow / authorize / accept / merge / sign up and similar (English, Russian, basic German, Spanish, French, Portuguese, Italian, Chinese); Enter in a form or a non-search text field; a click on an element that could not be inspected (fail closed).
  - `browser_secret` (level 5, never granted): typing into password, one-time-code or payment card fields, or into an element that could not be inspected; clicks that pay (pay, buy now, checkout, place order, purchase…); any commit-like action on a payment page (a known payment host, or a checkout-like path such as `/checkout` or Amazon's `/gp/buy`). The preview shows the text length, never the text.
  - "Subscribe", "buy", "order", "book" and "donate" alone are `browser_commit`, and `browser_secret` only on a payment page: a YouTube or newsletter subscribe is not a payment.
  - Links, tabs, checkboxes, menus, typing without Enter and Enter in a search box do not ask.
- The session grant ("allow in this chat", `[s]`) for `browser_commit` and `browser_offsite` covers one site: the host the request names (`src/approval/site-grants.ts`, ATO-1181). A grant on `example.com` does not cover `mail.example.com` or any other host; a request that names no host is not offered the grant. "Always allow" is not offered for these two categories, since a saved rule has no site field.
- A browser call that was not approved stops the browser calls queued after it in the same batch (`agent/dispatch/batch-scheduler.ts`).
- Classification and previews rely on labels the page supplies, and a page can lie about them. The gate is a safety net, not a guarantee; secrets are never shown in a prompt either way.

## Inert scenario contracts

The inert #1691 first slice, proposed together with #1680, is [scenario-contract.ts](scenario-contract.ts). It validates version-1 JSON data for navigation, search, click, type and bounded non-upload page actions, with role/name targets and declared parameters. Serialized input is at most 256 KiB, 200 steps and 100 parameters. Unknown fields, authority-shaped extras, stale refs, executable URL schemes, credential-bearing URLs, remote file hosts, uploads and script actions refuse. A parameter stores its name, sensitivity flag and optional type with fixed constraints. Defaults and custom regular expressions are refused. Ordinary literal text remains data; only a future inspected-field classifier could decide whether it is sensitive. Page digests and URLs are informational and grant no authority. Parsed data is frozen.

`SCENARIO_CAPABILITY` remains unavailable with record/replay/store all false. This slice performs no backend, permission, filesystem, network or platform operation and adds no catalog, recorder, store or replay consumer. It changes no existing browser or screen tool, approval level or prompt descriptor. Before any future replay, each individual step must pass the fork's current scope, credential, policy, egress, approval and landed-page guards; successful parsing never authorizes one.



## Domain lists

Organization policy is checked independently of these lists, including when `allowedDomains` is empty. Navigate/new tab and full click/redirect/final URLs use `webfetch`; a browser search also checks its query as `websearch`. Policy `ask` on explicit navigation/search requires a fresh decision, even for a direct embedder with ordinary approvals disabled. Denied final pages are cleared before content is returned; snapshots and frames are checked before reads.

`browser.blockedDomains` and `browser.allowedDomains` in config.json (`browser-domain-policy.ts`). An entry matches its host and every subdomain.

- Blocked hosts are refused as a tool error (`blocked_domain`) at every approval level:
  - navigate, tabs new and search (the engine host), before the browser moves;
  - click / type on a page, or in a frame, on a blocked host, and a link or form (click or Enter) whose target is on one;
  - after navigate, tabs new, click, Enter and search, the page the browser landed on: a blocked landing clears the tab to `about:blank` (best effort for navigations that start after the action returns);
  - `browser.read_aria` and the world snapshot of a blocked page, or of a page that frames one (AI-mode snapshots include iframe content): no page content reaches the model.
- With a non-empty allow-list, navigate, tabs new, search, and a link or form target outside it ask first (`browser_offsite`, level 3).

Chrome checks HTTP document redirects during explicit navigation, opening a tab, and search before following them. The redirect destination goes through the same domain, offline and URL data checks as the original destination. Navigation follow-up checks still apply to pages reached through clicks and script-driven navigation.

## Agent-owned Chromium on macOS

The launcher starts a private session with a small fixed shell supervisor. It checks its own process group before launching the browser. The executable and flags are separate arguments. A watcher in that group waits for EOF on a pipe held by the agent. Losing the agent also tears down the group, even after a hard exit. An explicit executable path is checked for execute access before invoking the shell. The supervisor forwards TERM to its group, waits for the browser and stops remaining group members on exit. On readiness failure or after the three-second grace period it receives USR1 to force the same cleanup. The process handle identifies the supervisor. Its exit does not certify that all descendants are gone. A process that creates a separate group is outside this mechanism. An attached browser never enters the session.

## Offline mode

While offline mode is on (ATO-1084), navigate, tabs new and search refuse a URL that is not on this machine (`offline_mode`), a page that lands elsewhere is cleared, and a Chrome the agent starts gets a dead proxy for everything but loopback; a live switch-on stops one it launched earlier (`stopLaunchedBrowser`), and the next call relaunches it offline. An attached Chrome only gets the URL gate. See [offline mode](../../llm/docs/offline-network.md).

## Page text is outside data

The page in `### world` and the summaries of `browser.navigate`, `browser.search`, `browser.read_aria` and `browser.tabs` (page titles) are framed as external content in a nonce-fenced block, like a fetched page (ATO-1378, `../untrusted-text.ts`). The framing lowers the odds that a page steers the model; the approval gates above are what stop an action.

## Screenshots

`browser.screenshot { ref?, fullPage? }` (`screenshot.ts`, `screenshot-geometry.ts`, ATO-515): a JPEG of the viewport, the whole page (cut at 8000 CSS px) or one element. Long side at most 1280 px, never upscaled; at most 900 KB, retaken smaller (quality 70 → 50 → 40) and refused if still over. Taken through CDP `Page.captureScreenshot` with a scaled clip, with card-number / one-time-code field values drawn as dots for the capture.

Saved under `<tmp>/atomic-agent-browser-shots/<session>/` (outside the working folder, inside the read roots). The model looks at it with `vision.describe`; the desktop and chat channels show it through `reply.attachments`. Read-only, no prompt in the agent's own profile: it shows only what `read_aria` already reads. It goes through the same page-read check as `read_aria` (`gate-page-read.ts`), so in the user's own Chrome a site not opened this session asks first.

A page on a blocked host is never captured. A capture is discarded, never saved, when the page or any of its frames is on a blocked host by the time the pixels are taken (a racing redirect, a blocked iframe).

## More page actions

`browser.act { action, … }` (`act.ts`, `page-action-args.ts`, `playwright-page-actions.ts`, ATO-957) holds the actions click / type do not cover, in one tool so the tool list and a local model's grammar stay small:

- `select` (`ref`, `values`: option values or labels), `upload` (`ref`, `paths`: a file input, or a button that opens a file chooser), `back`, `forward`, `key` (`key` in Playwright's syntax from a closed set, e.g. `Enter`, `Escape`, `Shift+Tab`, `Control+a`; optional `ref`), `hover` (`ref`), `dialog` (`accept`, optional `text` for a prompt), `wait` (`text` to appear, or with `state: "hidden"` to go; a `ref`; or `ms`, at most 10 s; `timeoutMs` at most 30 s).
- `dialog` answers the next alert / confirm / prompt on the active tab within 60 s, so it is called before the click that opens one. Without it Playwright dismisses every dialog, as before.
- Gates, before the backend acts: any action on a blocked host is refused. `upload` asks as `browser_secret` every time, with each file's name, size and full path in the preview; its paths are also checked like reads (`../read-scope/read-scope-targets.ts`), so the agent's own secret files and files outside the read scope ask first. `key` Enter / Space on a `ref` goes through the click / type gate above (Enter like `type` with Enter, Space like a click); without a `ref` the focused element cannot be read, so Enter / Space ask as `browser_commit`. Accepting a dialog asks as `browser_commit` (it may confirm a delete or a payment); dismissing does not. In the user's own Chrome these `browser_commit` prompts ask as `browser_secret`. select, hover, back, forward, wait and other keys do not ask.
- After select, key, back and forward the landed page is re-checked against the block list, like after a click.


## Extracting data

`browser.extract { schema, instruction? }` (`extract.ts`, `extract-request.ts`, ATO-699): structured data out of the active page in one call ("every plan's name and price") instead of a read / scroll chain. The page's full ARIA snapshot (cut to half of the window, 8k–200k chars; 48k when the window is unknown) and the caller's JSON Schema go to one side model call on the step's provider, outside the main slot:

- a grammar (llama-server) link gets GBNF built from the schema (`../../llm/grammar/json-schema-gbnf.ts`): object keys in declared order, required ones always, no others; arrays, enums, consts, unions; parts it does not shape fall back to any JSON;
- a native-tools link gets one `emit_extracted_data` function whose parameters are the schema (a non-object root rides under `data`).

The answer is validated against the full schema (`validateJsonSchemaValue`); a mismatch is an error that shows what came back. The page goes through the same check as `read_aria` (`gate-page-read.ts`), sits in an untrusted block in the side call's prompt, and the result is framed as page content. The model is bound by bootstrap after the tools are registered (`BrowserExtractModelRef`); without it the tool says to use `read_aria`.


## Site tools (WebMCP)

`browser.site_tools { action: "list" | "call", name?, arguments?, timeoutMs? }` (`site-tools.ts`, ATO-521): tools the open page declares for agents through WebMCP (`document.modelContext.registerTool`, from the W3C Web Machine Learning draft, or the older `navigator.modelContext` with `provideContext` / `registerTool` / `unregisterTool` / `clearContext`). One agent tool covers every site's tools.

- An init script (`site-tools-in-page.ts`) records the tools a page registers, before the page's own scripts run. A browser with its own `modelContext` keeps working (the methods are wrapped and still called); a browser without one gets a small stand-in, so a site written for WebMCP works today. In the agent's own browser it is installed on every page; in your own Chrome only on the agent's tabs. A page opened before the script was installed is asked with the browser's own `getTools` / `executeTool`, then Chrome's testing API (`navigator.modelContextTesting`).
- Main frame only: an iframe (an ad, a widget) cannot offer tools.
- Limits (`site-tools-sanitize.ts`): 32 tools shown (64 read), names `[A-Za-z0-9_.:-]` up to 64 characters, schema JSON up to 8000 characters, description up to 1000, arguments up to 16000 characters of JSON, answer up to 20000 characters, timeout 30 s by default (1–120 s). Tools that break a limit are listed as skipped with the reason.
- `list` is a page read: a blocked page, or one framing a blocked site, is refused; in your own Chrome a site not opened this session asks first (`gate-page-read.ts`).
- `call` re-reads the list, checks the arguments against the declared schema (required keys, top-level types, enums, `additionalProperties: false`), then asks as `browser_site_tool` (level 4 beside `browser_commit`; "allow in this chat" covers that one site, `src/approval/site-grants.ts`; never "always"). In your own Chrome it asks as `browser_secret`, every time. The site's `readOnlyHint` is shown, never trusted: every call asks. An answer is thrown away when the page moved to a blocked site.
- Descriptions, schemas and answers are the site's own text and are framed as outside data, like a page (`untrustedOutput`).


## Page debugging

`browser.debug { action: "console" | "network", errorsOnly?, limit?, clear? }` (`debug.ts`, ATO-701): for "why does my site not load". `console` lists console messages and uncaught page errors; `network` lists finished requests with their status and failed ones with the reason (`errorsOnly`: HTTP 4xx/5xx and failures). Newest last, at most `limit` (default 50, at most 200); `clear` empties that list after reading.

- Recorded by `PlaywrightBackend` from the attach on, from the context's `console`, `weberror`, `response` and `requestfailed` events (`watch-page-debug.ts`). In the user's own Chrome only the agent's own tabs are recorded.
- Bounded (`page-debug-log.ts`): the last 200 entries of each kind, plus the last 100 errors in a ring of their own so ordinary traffic does not push a failure out.
- Redacted on the way in: text through the secret detector (`../../error-reporting/secret-detector.ts`) and clipped; URLs lose user info, the values of query parameters whose name says secret (`token`, `api_key`, `sig`, `code`...) and any fragment with parameters. Headers and bodies are never kept.
- On the way out, entries from a page on a blocked host, or in the user's own Chrome from a site not opened this session, are left out (counted, not shown). The text is the site's own, so the result is framed as page content.

## Annotate

`browser.annotate { action: "start" | "read" | "stop", crops? }` (`annotate.ts`, ATO-518): the user marks up the page in the agent's browser window and the agent gets the pins back.

- `start` puts an overlay on the active page (`annotate-in-page.ts`). The user clicks an element and a numbered pin stays on it (click a pin to remove it). What should change about each pin is written in the agent's chat ("1: bigger, 2: drop it"), never on the page. A floating "Annotate" toggle with a badge of the pin count comes with the overlay (after the first `start` on the page) and stays until `stop`: a click turns picking off, another turns it back on. Asking in chat (`start`) is the other way in. While picking, clicks on the page are swallowed, so a pin never presses a button; the agent should not click or type there until `read` or `stop`.
- `read` returns each pin: its number, a CSS selector (shortest unique path, ids preferred), the element's tag and text, its box in document pixels and key computed styles. With `crops: true` it also saves a JPEG of each pinned element (up to 12, at most 900 KB each, secret fields boxed over, the overlay hidden for the shot) under the screenshot folder, for `vision.describe`.
- Pins are grouped by the DOM subtree they share (`annotate-pins.ts`): the nearest landmark around each element (main, section, article, header, footer, nav, aside, form, dialog or a matching role), else the first level under the root; nested regions merge. Each group can go to its own worker.
- `stop` removes the overlay and forgets the pins.
- The overlay runs in an isolated world of the main frame (CDP `Page.createIsolatedWorld`, `annotate-playwright.ts`) inside a closed shadow root, and only real input events count, so the page's scripts cannot read the saved pins or forge them. No text is typed on the page (ATO-1543): an earlier comment box in the overlay leaked every key, because key and input events in the page's document are composed and a page listener on `window` in the capture phase runs before anything in the overlay can stop them, isolated world and closed shadow root or not. So the page only does the picking and the words go through the agent's own chat, as with Playwright codegen's picker and Claude in Chrome. The overlay never takes focus. It is styled through `element.style`, so strict CSP pages still show it. Elements inside iframes cannot be pinned. A navigation or reload drops the pins.
- `start` and `read` are page reads (`gate-page-read.ts`): a blocked page is refused, and in your own Chrome a site not opened this session asks first. Nothing is clicked or typed on the site, so there is no other prompt. Element text, selectors and styles are the page's, so the result is framed as outside data.

## Page views

`browser.read_aria` takes `mode` (`aria-view.ts`, `compact-aria.ts`, ATO-956):

- `full`: the whole tree, as before.
- `interactive`: one line per control (interactive roles, plus any other ref'd node Playwright marks clickable) under landmark / heading headers; page text hidden. Refs are Playwright's own, so click / type resolve them exactly as from the full tree. Names that would read the same once clipped are shown longer.
- `diff`: changes by ref since this tab's last snapshot (`+` added, `~` changed with `was:`, `-` gone). Falls back to `interactive` on a new URL or without history.
- `region` with `ref`: the subtree under one ref.

Without `mode`, a local model or a window ≤ 32k tokens gets `interactive`; others get `full`. The same default applies to the world snapshot after navigate / search. The size budget is 4% of the window (2k–24k chars). Compact views read the whole tree before filtering; a name Playwright writes as a quoted YAML key (`- 'button "Pay: $5" [ref=e7]'`) is unquoted first, so such a control is never dropped. A blocked page, or one framing a blocked site (AI-mode snapshots include iframe content), is neither rendered nor remembered for `diff`.

## Web identity

One honest, fixed identity for the browser the agent launches and for the curl tools (`os.web.fetch`, `os.http.request`, web search), from `web-identity.ts` (ATO-969): Chrome's reduced User-Agent for this OS with the installed browser's major version (`chrome-version.ts`, else `FALLBACK_CHROME_MAJOR`), and Accept-Language from the system locale. The timezone is never overridden. Headless runs as `--headless=new` and gets that UA (only when the version is known), `--lang` and a 1440x900 window; a headed launch keeps Chrome's own. Fingerprints are never rotated or faked.


## Background runs and throwaway profiles

`browser.headless` in config.json (ATO-959, `browser-run-scope.ts`), default `"auto"`:

- A turn nobody watches (a scheduled task, a Telegram or Discord message, a webhook or a plain HTTP client) starts the agent's own Chrome without a window. The TUI, the desktop app and a terminal `run` start it with a window, as before. The runtime sets who the turn is for around each turn (`runInBrowserScope`); a fusion worker counts as the turn that fanned it out.
- One Chrome serves the whole process. A watched turn that finds the agent's Chrome running headless restarts it with a window and reopens its pages; a background turn that finds a window open uses it. A Chrome the agent did not start (`cdpUrl`, your own Chrome) is never restarted.
- `true` / `false` (or env `ATOMIC_AGENT_BROWSER_HEADLESS`, which wins when set) always / never run headless.

`browser.profile` (default `"agent"`, `temp-profiles.ts`): `"temp"` makes each chat browse in its own throwaway, logged-out profile: a separate browser context in the same Chrome, like an incognito window, with no cookies, storage or logins from the agent's profile and nothing written to disk. Per call, `browser.tabs { action: "new", profile: "temp" }` switches the chat to its throwaway profile and `profile: "agent"` back. A throwaway profile closes with its last tab, when more than four are open (oldest first), or with the browser. Not available in your own Chrome.

## Fusion workers: parallel tabs

`worker-tabs.ts` (ATO-961). The runtime marks a fusion worker's turn (`BrowserRunScope.workerOf`):

- A worker browses only in tabs it opened (and their pop-ups), named by its session: `browser.tabs` lists, switches and closes only those, and its page reads and actions go to its own active tab. It never sees another worker's tabs, and the orchestrator's chat does not see the workers' tabs. Workers running at once each have a tab, so five shops can be read side by side.
- When a worker's turn ends, its tabs close.
- `browser.workerIsolation`: `"tabs"` (default) keeps the workers in the agent's profile, with its logins; `"context"` gives each worker its own throwaway browser context (no cookies or logins shared). In your own Chrome workers always use tabs.
- `browser.maxTabs` (default 8, 1 to 50) caps the tabs the agent has open at once, throwaway profiles and workers included. One more fails with a plain error naming the setting, until a tab closes. Pop-ups a page opens are not refused.


## Rendering for os.web.fetch

`renderHtml` (`playwright-backend.ts`) and `render-page.ts` serve the `os.web.fetch` page-read ladder (ATO-968): a page that answered curl with a bot wall is loaded in a throwaway tab of the agent's own browser, its rendered HTML read once the challenge has cleared (polled, at most the fetch timeout) and the tab closed. The tab is left out of the tab list and is never the active page. It is not available with `browser.connect: "user-chrome"`, and the domain lists apply as for `browser.navigate` (a host outside a non-empty allow-list is skipped, not asked about).

## Your own Chrome

`browser.connect: "user-chrome"` in config.json (opt-in; default `"agent"`, the agent's own profile). The agent then works in the user's signed-in Chrome (`attach-user-chrome.ts`, `user-chrome-endpoint.ts`):

- Attach order: `browser.cdpUrl` (a Chrome the user started with `--remote-debugging-port`, loopback only), else the `DevToolsActivePort` file Chrome 144+ writes while remote debugging is on (Chrome / Beta / Canary / Chromium / Brave / Edge on macOS, Windows, Linux, or `browser.userDataDir`). Otherwise Chrome is opened once on `chrome://inspect/#remote-debugging` and the agent waits up to 60 s for the user to turn it on and allow Chrome's dialog. Chrome 136+ ignores a debugging port on the default profile, so the agent never launches it with one.
- Not reachable: a plain error with those steps; the next browser call retries. A Chrome that was quit or restarted is noticed on the next call, which drops the dead connection and attaches again from a fresh `DevToolsActivePort` read; if remote debugging is off in the new Chrome the call fails at once with the steps (no settings page, no wait). The shell refuses to script browsers, so the model cannot work around this (`../os/shell-command-guard/browser-bypass.ts`).
- The agent opens its own tab and only sees, switches to or closes its tabs and their pop-ups. Shutdown disconnects; the user's windows stay.
- Opening or reading a site the agent has not opened this session asks as `browser_secret` (`user-profile-sites.ts`): navigate, tabs new, search, a link or form to a new host, and `read_aria` (every view) or `screenshot` on a page that landed elsewhere; the world snapshot of such a page is skipped. One check (`gate-page-read.ts`) covers blocked frames and this. Once per site per session; hosts in `browser.allowedDomains` do not ask. Reading a signed-in site is reading the account, and a URL can carry what was read to another host.
- Every `browser_commit` (submit, send, post, delete, Enter in a form) asks as `browser_secret`: every time, never covered by a session grant. Non-web URLs (chrome://, file://, view-source:, data:…) are refused outright.
- Cookies, saved passwords and storage are never read. Values of password, one-time-code and card fields are masked in every snapshot, in both modes (`redact-secret-fields.ts`); a code field is also recognised by its name or label ("Verification code", "Код из SMS"), and typing into one asks as `browser_secret` with only the length in the preview.

Read [tool instructions](../AGENTS.md) and the adjacent tests before changing the classifier or the gate order.

A navigation outside the configured allowed domains can require both site approval and URL approval. Each decision retains its own grant scope.


A corrupt scenario archive blocks writes and reports the exact store file plus a
manual rename-to-backup remedy. The host/person must explicitly approve that move
and choose an unused backup path. The store never deletes, overwrites or moves the
corrupt bytes automatically. A fresh archive is created only after the person has
moved the prior file aside; an intact archive is never treated as disposable.

## Inert canonical scenario store (sw3)

[scenario-store.ts](scenario-store.ts) is a host-only API, with no registration,
recording, screen backend or replay. It stores schema-v1 JSON in
stateDir/scenarios/store.json, with at most 50 scenarios. Every write and read
reuses the scenario contract's 256 KiB, 200-step and 100-parameter bounds.
Unknown fields/versions, executable URL schemes (javascript:, data:, blob:,
view-source:), credential URLs and sensitive parameter defaults remain refused,
including after disk edits. file://localhost remains inert metadata and must be
rechecked against native local-file, scope and egress guards at future replay.

A future numeric archive version reports version unsupported, preserving the original file and offering no corrupt-file rename remedy. Malformed version-1 archives retain the separate corruption diagnosis and approved manual recovery instructions.

The host must supply live memory/incognito, scope, protected-input and dispatch
read checks. Local native paths reject UNC before and after canonicalization;
single-link bounded descriptor reads use O_NOFOLLOW. Writes pass through the
existing filesystem approval, verify the loaded revision after its await and
publish fsynced same-directory temporary bytes by rename. Stale concurrent
saves refuse rather than overwrite another revision.

Canonical object keys are ordered deterministically; arrays retain their order.
scenario.trust asks explicitly at every level for the exact canonical content
and SHA-256, with one-shot semantics. It rereads after approval. Trust belongs
to that content, canonical store path, session and store instance, in memory
only; disk metadata cannot forge it and restarting requires approval again.
A changed hash revokes trust. No trust bit is stored with untrusted content.
Successful trust grants no step execution, screen capability, network access,
credential access, or future replay consent. Each future replay step still
needs its independent live guards. Screen and scenario capabilities stay false.

Final runtime shutdown aborts discovery and readiness polling, then waits at most 500 ms for an in-flight start before draining the owned process. Ownership begins at spawn. Pending Playwright connection sockets are scoped to that call and destroyed on final shutdown. A late CDP connection is disconnected without publishing a context. Normal session shutdown still waits for startup. An offline switch fences callers waiting on the old launch.

On Windows x64 and arm64 with `node:ffi`, Chromium joins a private kill-on-close Job Object at creation. Native setup errors fail the launch. Shutdown allows three seconds to verify both zero active processes and exit of the original root handle. An uncertain stop is reported. The next call checks the same handles before touching the profile, including after an offline switch or a window request. Late confirmation releases them automatically. Final runtime teardown releases them even if exit remains unconfirmed.

Without `node:ffi` (including Node 25.7) or on another architecture, Windows uses the original child process launch and `taskkill /PID … /T /F`, also on readiness failure. Normal shutdown waits up to three seconds for the root. This is best effort and cannot attest to tree exit or contain an abrupt agent exit. Externally attached CDP browsers use neither termination path.

Scenario saves revalidate the canonical JSON encoding against the per-scenario byte limit before approval or writes, including lone-surrogate escaping. Invalid UTF-8/JSON archives report a scenario-store domain error.


## Browser-only scenario replay (sw4 partial)

For a version 1 `text` step, the guarded read supplies only page and frame
metadata to the registry. The same poll pins the page and loader identities
for the subsequent per-frame AX read. [Static text matching](scenario-static-text.ts)
counts non-ignored StaticText nodes with an active contents source in any
container, including body text, generic elements, buttons, links and dialogs.
The same rule vetoes matches in every child frame. The excluded AX roles
are textbox, searchbox, combobox, listbox, option and spinbutton. Hidden
or editable ancestry, input, textarea, select, option and generated content
remain excluded. Names supplied by attributes alone never count.

DOMSnapshot can only veto an AX candidate. Match its DOM text node and
rendered text, check visibility and opacity up the tree and the rendered
font size on the text row. Intersect text bounds with applicable ancestor
clip rects and clip-path bounds. For overflow-x and overflow-y, hidden,
clip, scroll and auto each restrict their own axis to the current client
rectangle. DOMSnapshot layout bounds already include internal scrolling.
Add the client offsets to the ancestor origin once. HTML and BODY use the
document check instead. At least 2 by 2 CSS pixels must remain and intersect
the document, including content below the fold. A match outside an internal
scrollport stays absent until it comes into view or polling expires.
Inline and display:contents wrappers do not clip overflow. An unknown
display with a zero-by-zero client and a nonempty box needs review.
After a fixed or absolute box, skip overflow up to its containing block.
Transforms, perspective, filters, containment and related will-change
values can establish that block. For absolute positioning, a positioned
ancestor also qualifies. Keep applying clip and clip-path throughout.

[Clip geometry](scenario-text-clip.ts) resolves simple inset (including
round), polygon, circle and ellipse in px or %, including center and side
keywords and CSS border, padding, content and margin boxes. Balanced
calc, min, max and clamp expressions resolve px and percentage sums and
differences per axis (up to 16 nested levels). Unresolved math can only
exclude a candidate by its outer bounds. Any survivor needs review. A bounding box
alone cannot confirm overlap. Horizontal slices must share an interval
inside the text and all clips. The polygon sweep respects the fill rule.
URL references, path(), unsupported syntax, unresolved curved intersections,
excessive geometry (over 128 polygon points per shape, 128 non-horizontal
edges combined or 512 sweep levels) and divergent rendered text require
human review. No page script, pixel, contrast or occlusion test is involved.
Version 1, digest and trust stay unchanged.
A missing message can now pass, and a former success can become ambiguous
or disappear if it was only screen-reader text.

Only the expected public literal travels with the definition and digest.
The UI masks previews and rejects known secrets. Text replay suppresses
the final page snapshot. Each read is bounded and bracketed by live trust
checks. Any iframe match vetoes success, even without a main match.
Run the live check text cases with ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1.
The bridge canary includes a positive text case with excluded controls.

Version 1 supports an exact `value` assertion. A literal (including empty)
or a non-secret typed parameter participates in the canonical definition.
Each check uses the latest earlier type answer for that parameter or a
separate private prompt. The paired type dispatch masks the answer.
A known confidential literal refuses before browser creation. Screen
replay refuses the step. Older readers reject it.

The [field comparison](scenario-value.ts) uses the guarded metadata-only
poll shared with static text. The main and child AX trees establish
uniqueness before any value access. A frame-scoped DOMSnapshot must match
the backend node ID and permit a native, non-sensitive control on every
poll. Password, hidden, file, payment and credential autocomplete, editable
HTML and multi-select are excluded. For a single `<select>`, compare the
visible option label with AX and the expectation. Prefer a nonempty `label`,
otherwise strip and collapse ASCII whitespace in the option text. Ignore
the submitted `value`, including for options in an optgroup.

Chromium 156 and 158 exposed the group option without indentation.
One disabled selected option qualifies. Zero selections remain unreadable.
For a nonempty `label`, AX may omit outer U+0020 spaces. Only the cross-check
allows that representation. Keep the whole attribute for comparison,
including internal and outer spaces. A spaces-only label with absent AX
remains unreadable. For single email inputs only, AX may still include the
outer U+0020 spaces that Chromium removed from `inputValue`. Compare the
DOM spelling. Telephone, URL and search inputs use exact string readings.

Textarea `textValue` and AX both expose LF. The contract accepts LF and CRLF
in nonblank textbox expectations and checks each line for deceptive controls.
JSON previews escape the separators. CRLF stays distinct from LF, and
the 200-code-point literal bound never truncates the field.

An omitted AX value requires an explicitly empty DOM value. For a nonempty
spinbutton, validate the HTML floating-point syntax and cross-check
`inputValue` against numeric AX at float32 precision. Compare the original
DOM string to the expectation with NFC only. For example, `3.0` differs
from `3` even when AX reports the same number.

Missing fields and unreadable, inconsistent or different values share
the step deadline. The last completed reading determines the timeout
message. A missing field gives `passo N: campo non trovato`. Unresolved
AX/DOM disagreement or unreadable values require human review. Exclusions,
ambiguity, unreadable frames and bridge failures still stop immediately.
Only a fixed verdict leaves the comparison. Replay omits the final view.

A `value`, `text` or `check` confirmation after the deadline stops replay with
`passo N: verifica non completata entro il tempo previsto, chiedi all’umano`.
A confirmation exactly at the deadline still passes. If a later read times
out before returning, the last completed reading still applies.

Version 1 also accepts a closed `check` step. See the [JSON example](../../../docs/user/local-opt-in-tools.md#browser-scenarios-in-the-tui).
The stored content and trust digest include the entire step. Replay polls the
guarded full ARIA view for one exact role/name, rechecking trust, read scope,
dispatch policy and cancellation on each poll. Intervals grow in 100 ms steps
from 100 to 500 ms. A missing target shares the state deadline. Ambiguity
stops immediately. Mixed satisfies neither state. Playwright omits false.
The agent-owned context pins frame and loader IDs before the ARIA read.
The pinned in-process Playwright bridge maps each frame to its Chromium
ID. Page.getFrameTree must cover that exact set (32 total including the
root). Each out-of-process iframe missing from its parent tree needs a
dedicated CDP session rooted at its own ID, including any local descendants.
Missing identity, pending navigation, a child still loading, empty loader ID,
refused session or unreadable tree means uniqueness cannot be proved.
Ask the human in these cases and on a new loader or different origin/path/query.
A same-document fragment change is allowed.

Keep playwright-core pinned exactly (currently 1.59.1). On upgrade, update
the manifest and lock, run npm ci and run scenario-browser-link.test.ts
with ATAG_VERIFY_REQUIRE_BROWSER=1. The CI browser job counts this canary.
Repeat the live check oopif cases in scenario-consumer-e2e.test.ts with
ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1. Check toImpl, _id, _pendingDocument
and _firedLifecycleEvents in scenarioFrameId and adapt the bridge if needed
before accepting the upgrade. A missing bridge requires human review.

For omitted flags or multiple frames it reads Accessibility.getFullAXTree
per frame and rechecks the tree. Timeout or abort detaches all check sessions
and discards late results.
Only the main frame supplies state. A duplicate in a child frame vetoes
the check. No page script or interaction is added. Unreadable state asks
the human. Failed checks after click, type or act warn that an action may
already be partially complete. Numbered outcomes stay transient, outside
the page view, trace, history and archive. Check cannot accompany screen.


`createScenarioReplay` is a host API, absent from the model catalog, UI and default
runtime. `SCENARIO_CAPABILITY` stays inert. The host supplies the canonical store,
agent-owned Playwright backend, live approval gate, domain policy, read/input check,
folder egress guard and read/untrusted taint observers. Attached/user browsers refuse.
No screen adapter, upload, download, screenshot or executable page action is exposed.
Each step invokes the existing browser tool inside a private registry with those
guards, without checkpoint, transcript, spill or durable state effects. Host callbacks
must not persist arguments or parameter answers. Disabled/default wiring is unchanged.

Replay rechecks session/content trust before every call and after parameter input.
A disk edit requires new human approval. Targets use a freshly guarded ARIA read,
an exact role/name and a unique ref; ambiguous targets refuse. Browser action gates
retain their normal password/payment/commit approvals and same-turn denials.
Parameters have no saved defaults. Version 1 accepts optional text, integer,
decimal, code and enum types. See the [limits and example](../../../docs/user/local-opt-in-tools.md#browser-scenarios-in-the-tui).
The closed contract preserves untyped definitions byte for byte in canonical
form. Older readers reject typed definitions. Each typed occurrence is
validated before browser creation. The three attempts share one input
deadline. The exact answer reaches its type step and any paired field checks. Untyped input
stays at the point of use. Enum options are public definition data, so
secret enums are refused. The TUI uses list selection and the replay
independently checks membership. Sensitive type
arguments enter the private registry as a marker; onDispatch, dispatchGuard,
read-scope observers and any host history/trace of those calls receive that marker,
never the value. Only the tool's internal run closure restores the real text.
A host-only async sensitivity receipt makes browser_commit previews hide declared
secrets even in ordinary fields. It is not a model argument or serialized state;
password/payment classification and approval categories remain unchanged.

Each replay owns one logged-out temporary context within the agent's browser.
Its debug/snapshot masking catalog includes short secrets and encoded forms,
without registering any replay value in the process-wide secret registry.
Closing the replay context releases its values and pages; unrelated sessions,
their logs and normal browser context remain unchanged. No transcript, trace,
durable memory or screenshot receives these secret values.

The contract still rejects javascript/data/blob/view-source URLs. `file://localhost`
is supported as a native local file only: the existing URL decoder, read/input guard,
browser_nonweb decision and landed-page checks all apply; scenario trust grants none.
The fixed execution ceilings are 200 steps, 60 seconds, 500 inspected target
refs and 16 KiB returned text, cut only at whole lines. Human parameter input
pauses the execution timer and has a separate five-minute ceiling, which a host
may tighten. Cancellation closes only the replay context, including a context
created after a cancelled startup; it does not shut down the shared browser or
interrupt another agent navigation. Browser startup remains owned by the agent.

Real Chromium tests in `scenario-replay.test.ts` serve only disposable local pages.
They cover ordinary actions/text, trust edits including an input-time race, screen
and forbidden URL refusals, domain/egress/read checks, protected fields, cancellation,
parameter reflection, total/output bounds and native local files. Contract/store
tests separately cover malformed persisted data and Windows aliases/8.3/other drives.


Sensitive parameters and inputs classified as browser_secret are masked locally
before log/snapshot truncation. The per-replay catalog is limited to 1,024 distinct
values and 64 MiB of encoded catalog bytes; a limit refuses before typing. Invalid
Unicode refuses and ordinary Unicode is accepted. With no replay, snapshot/debug
formatting and process-wide masking follow the unchanged default path.

Playwright creates the replay context with downloads disabled before any page is
opened. Automatic downloads refuse the replay. On every exit the context is
closed, stopping delayed page actions and disposing its download policy; the live
agent context never changes its own policy. Upload/download steps remain unsupported.

All replay approvals use the async-scoped approval presentation boundary. Policy,
saved rules, grants and execution inspect the real target. Emitted/pending requests,
review input, derived risk fields, ledger reasons and gate errors are copied and
redacted recursively using a snapshot of the replay catalog. Opaque routing IDs
and closed protocol enums stay intact; every human text field is redacted, including
tool, preview, reason, paths/resources and future nested text. Denial keys use the
masked representation plus an opaque digest of the effective call, so the same
denial also survives scope exit. Scoped denied paths retain only digests, masked
labels and ancestor digests; native aliases and the existing target rules still apply.
Human approval waits, like parameter prompts, pause the execution budget and share
the bounded five-minute-per-wait ceiling. No mutable global emitter is installed.

## Persistent request guards

Each owned page keeps its caller's read roots. Empty domain/no-file policies install
no request interception. HTTP context.route is never installed, including in the
user's Chrome: cache remains enabled (one max-age resource download across four
navigations). The request guard intercepts HTTP(S)/file requests on owned targets
and decides with one URL/checkBrowserHost path, including userinfo, IDN, IP spelling
and trailing dots. URL globs are not a second host-policy decision.

New page, OOPIF, dedicated/shared worker and service-worker targets auto-attach with
flatten and waitForDebuggerOnStart. Owned descendants recursively install request
protection and auto-attach before Runtime.runIfWaitingForDebugger. Fetch is used
where available; Network interception is tried on worker targets without Fetch.
Activation failure or timeout attempts to close the target and never resumes it.
If Chromium refuses Target.closeTarget, the debugger pause remains until context
closure. On this Chromium, dedicated workers reject both interception methods and
closing; they stay paused while policy is active. The diagnostic outcome label
closed denotes the close attempt, not an acknowledged close. This is an explicit
functionality cost, not network enforcement inside a running worker. Ordinary workers with no active
policy remain unchanged. Shared/service workers and OOPIF are separately measured.

Flattened child routing uses a checked, narrow in-process Playwright 1.59.1 bridge;
public CDPSession cannot address those session IDs. An incompatible driver refuses
protection rather than silently dropping it. No browser-internal module is imported.
The session is per browser instance and ownership is rebound after reconnection.
Already completed traffic before attachment cannot be retroactively prevented.

Personal pages never receive Fetch/Network request guards. Browser-wide target
metadata is used only to classify new targets; unrelated targets resume and detach
even if their activation channel errors. A shared user-Chrome context is never
claimed wholesale. Only isolated agent/replay contexts provide a context owner for
background targets; parent/opener ownership takes precedence where available.

Popup file navigation keeps the same read-scope decision before scripts execute.
Automatic out-of-scope file documents/subresources refuse; use browser.navigate
for fresh human consent to the exact initial file. Allowed files, navigation,
clicks and downloads remain usable. A child refusal does not poison its parent.

These are request guards, not a closed OS network namespace. TCP and TLS/SNI may
be observed even when HTTP content requests are denied. Page WebSocket routes
use the same host decision; background-target interception APIs do not establish
universal ws/wss coverage. No zero-WebSocket or hostname-concealment claim is made
for shared/service workers. A dedicated worker held before execution is not a
proof of filtering a running worker's WebSocket. The previous native measurements
remain in #559; the third-correction evidence records current activation outcomes
and local-spy counters without operational bypass demonstrations.

## Native connection observations (11 December 2026)

The diagnostic `browser-network-observation.test.ts` uses fresh agent-owned
Chromium profiles, the production launch-argument builder plus temporary NetLog,
and permitted loopback pages only. It never attaches to personal Chrome or changes
production flags. It records spy TCP/HTTP/byte counts, launch/CDP/target timestamps,
HTTP cache hits and aggregate NetLog source dependencies. Raw NetLog is deleted with
the disposable fixture; logs retain event types/IDs, not request payloads or URLs.
It is an opt-in measurement, not a CI gate: run it with
`ATOMIC_AGENT_BROWSER_OBSERVATION=1 npx vitest run src/tools/browser/browser-network-observation.test.ts`.
Without that variable the three cases are reported as skipped.

Twenty Windows and twenty Linux repetitions each pass three modes. A permitted
iframe is the positive browser reachability control. Ordinary cached JavaScript is
downloaded once across four navigations in every mode. A permitted explicit
preconnect produces TCP without HTTP or bytes. This is compatible with speculative
traffic, but does not attribute the previously measured 40 blocked-iframe sockets.
NetLog includes background/CDP traffic; its clocks differ from performance.now.
Aggregate preconnect-job counts are not destination-specific evidence.

The inherited #555 blocked-iframe limit is **definitive by owner decision, night
18 (12 December 2026)**: closed with the measured limit, no further attribution
work. Night 17's twenty repetitions per platform measured blocked TCP/HTTP/bytes
of Windows **25/0/0** (prediction features off: **23/0/0**) and Linux **20/0/0**
(features off: **20/0/0**). Thus HTTP and response bytes are zero in these fixtures,
while TCP remains possible and its cause is not attributed. This is inherited
executed evidence, not a new experiment or a universal zero-network guarantee.
No speculative flag/preference is changed.
External CDP/user-Chrome launches remain under the user's control: request guards
cannot promise zero TCP or SNI concealment there. Dedicated-worker WebSocket limits
also remain unchanged. See the [experiment and hypotheses](../../../docs/reviews/upstream-import-2026-12-11-night16-browser-observation.md).
