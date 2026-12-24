# Page retrieval and raw HTTP

Status: current
Owner: src/tools/os/web/

This area owns `os.web.fetch` page retrieval, `os.web.crawl` multi-page reads and `os.http.request` raw GET/POST requests. Read the inherited [tool instructions](../../AGENTS.md) and [tool contract](../../docs/contracts.md); registration stays in the [OS registry](../index.ts). [Web search](../web-search/index.ts) keeps its separate providers, cache, cooldown and transport orchestration.

## Entry points and contracts

- [web-fetch.ts](web-fetch.ts) owns curl page retrieval, redirect/retry limits and compressed results. [web-fetch-extract.ts](web-fetch-extract.ts) selects offered Markdown, Readability or basic extraction (with `web.fetch.extractor: "defuddle"`, Defuddle runs before Readability, offline: its third-party fetches are disabled; ATO-698); [html-to-text.ts](html-to-text.ts) provides conversion. [web-fetch-challenge.ts](web-fetch-challenge.ts) distinguishes challenge pages from useful content. Fetch runs no page JavaScript itself; only after a bot wall does it go down the page-read ladder below.
- [http-request.ts](http-request.ts) owns argument validation, configured host allowlist and approval routing. [http-request-fetch.ts](http-request-fetch.ts) owns guarded curl transport, response metadata and retry state. [http-request-preview.ts](http-request-preview.ts) builds the masked text the approval prompt shows. Raw response bodies do not go through HTML extraction.
- [web-fetch-ssrf-guard.ts](web-fetch-ssrf-guard.ts) owns HTTP URL validation, DNS/private-address checks and curl address pinning. Each redirect hop must be validated; following redirects with an unchecked curl flag would bypass this contract. Mapped, translated and compatible IPv6 forms also apply the IPv4 checks. NAT64 and 6to4 remain blocked across their full prefixes.
- [retry-after-header.ts](retry-after-header.ts) parses server retry hints for both request and fetch. Retry state follows the actual hop method/body: an earlier POST may already have been processed. Preserve the existing explicit invitation requirement for POST replay and the bodyless GET transition after a redirect.
- [web-crawl.ts](web-crawl.ts) owns os.web.crawl: [the loop](web-crawl-run.ts) reads same-origin links and sitemaps; [arguments and reports](web-crawl-args.ts) hold the caps. FetchRawPage provides redirect/retry and SSRF checks. Sitemaps are raw bytes decoded by [sitemap-body.ts](sitemap-body.ts) under a 2,000,000-byte expansion cap. A start move passes [site scope](crawl-scope.ts), fresh DNS address-set checks, policy and consent before its robots or page request. JavaScript handling is deferred.
- [crawl-politeness.ts](crawl-politeness.ts) is the politeness layer (ATO-970): one request per host per `web.crawl.minDelayMs` (a longer robots.txt `Crawl-delay` wins, capped at 30 s), a pause after 429/503 that honours `Retry-After` (capped at 60 s), a stop after three pages in a row still answer 429/503 after their retries (counted per crawl), robots.txt per origin ([parser](robots-txt.ts), RFC 9309: 4xx means no rules, 5xx or no answer means stay out) with `web.crawl.robotsExemptHosts` for the user's own sites, and a TTL cache of pages and robots.txt. The pace is held through `fetchRawPage`'s `hooks`, which fire on every attempt and redirect hop; `allowRedirect` checks each same-site redirect hop against robots.txt before it is requested.
- [ensure-curl.ts](ensure-curl.ts) classifies a missing curl binary and provides its error type. Web-search transport uses this helper directly; it does not acquire page-fetch or raw-request orchestration.

## Extraction limits

[Extraction limits](extraction-limits.ts) scan HTML before building a DOM.
A trailing unclosed script or style is removed. DOM paths accept up to
96 levels and 60,000 elements. Article scoring also charges repeated work
on deep nodes and text. The sum of sibling pairs per parent limits Defuddle
to 2.4 million pairs, Turndown to 8 million and Readability to 12 million.
Over its budget Defuddle falls back to Readability. The cleaned article is
checked again before Turndown and can keep its plain text and title.
If scoring is too expensive the document reader supplies bounded text
(500,000 characters before tool caps). Fetch and crawl report reductions.
Markdown-to-text checks quote and list markers before rendering and checks
the resulting HTML.

[Web extraction](web-extraction.ts) admits two jobs per runtime, shared
by concurrent turns. Stop removes a waiting job or terminates the active
[worker](extraction-worker.ts). Each job has a fresh isolate, an empty
environment and a 384 MiB old-generation limit. Shutdown aborts the queue.
The 45 s analysis budget starts on admission, independent of network time.
Defuddle gets 30 s before a fresh Readability attempt in the remaining time.
An early excerpt keeps up to 16,384 characters from the first million
input characters. Incomplete links and search results carry a warning.
Sitemap parsing and robots rule matching also run in workers.

The [SEA build](../../../../scripts/bundle-sea.ts) embeds the offline parser
bundle. The npm build uses the compiled worker. To include real thread
tests set `ATOMIC_AGENT_WEB_WORKER_TEST=1` when running Vitest on
[web-extraction.test.ts](web-extraction.test.ts).

[Crawl links](crawl-links.ts) use a separate streaming parser. A late base
applies to earlier links and page-level nofollow overrides all of them.
An incomplete meta tag or exceeding 2,048 levels, 32,768 candidate links
or 8 million characters of URL work (base plus href per candidate) drops
the entire link list with a note. No partial list reaches the crawl queue.

## Page-read ladder (ATO-968)

[web-fetch-ladder.ts](web-fetch-ladder.ts) runs only when curl got a challenge page. Each step is tried in order and the first one that returns a real page wins; `details.readVia` (`curl` | `browser` | `jina` | `firecrawl`) names it and the page text opens with one line saying how it was read. When none gets through, the wall error stays and lists what was tried (`details.ladderAttempts`).

1. `curl` + extraction, as always.
2. `browser`: the page is rendered in a throwaway tab of the agent's own browser (`web.fetch.renderWithBrowser`, default on; needs `browser.enabled`). Never the user's own Chrome (`browser.connect: "user-chrome"`). `browser.blockedDomains` and `browser.allowedDomains` apply before and after the load, and the page it landed on must pass the same private-address check as every curl hop. The tab is never the model's active page. A trusted adapter that marks a fetch as a guest call (`ToolContext.guest`) disables this browser step, which resolves destinations independently of curl. The fork has no public channel guest entry point. Crawl uses static retrieval for every caller.
3. Readers that render on their own servers, so the URL leaves the machine: [web-fetch-readers.ts](web-fetch-readers.ts). Jina Reader runs when `web.fetch.jinaReader` is on (keyless, rate-limited) or a key is in `web.fetch.jinaApiKeyEnv`; Firecrawl when a key is in `web.fetch.firecrawlApiKeyEnv`. Both are off by default. Keys go to curl in a header file, never on the command line.

## Offline mode (ATO-1084)

While offline mode is on, `os.web.fetch`, `os.http.request` and `os.web.search` return a tool error (`details.offline: true`) before approval, DNS or curl, and `runCurl` refuses a remote URL argument as a backstop. See [offline mode](../../../llm/docs/offline-network.md).

## Approval and credentials (ATO-1182)

- A GET asks as `http` (quiet from approval level 3); a POST, or any method other than GET / HEAD / OPTIONS, asks as `http_write`, quiet only from level 4 (ATO-1462). An `http` session grant or a saved `http` "Allow always" never answers an `http_write` prompt; a deny or ask rule on `http` still covers it.
- "Allow for this session" on an `os.http.request` prompt covers the target's origin (scheme, host, port) only: the request carries `grantKey` and the gate keys the grant by it. A POST to another host asks again.
- A redirect that would carry the method and body to another origin (a 307/308 after a POST) is not followed. The result names the `Location` (`details.redirectNotFollowed`) and the model has to make a new request there, which is gated like any other. Same-origin redirects and bodyless GET hops are still followed.
- `http.hostAllowlist` applies to every redirect hop, not only the first URL: a `Location` on a host outside it is not followed and the request fails with an error naming that host.
- Any hop on another origin is sent without credential headers (`Authorization`, `Proxy-Authorization`, `Cookie`, `X-Api-Key` and any name containing token, secret, key, auth, password, session, cookie, credential or signature).
- The approval preview masks the values of those headers (`Authorization: Bearer ****`), since it is shown in the terminal, the desktop app and Telegram.
- The prompt's URL (preview, reason and `affectedResources`) masks query and fragment values whose name says secret (`api_key`, `token`, `key`, `access_token`, `sig`, `signature`, `password`, `code`, ...) and any value the shared detector (`src/error-reporting/secret-detector.ts`) flags, plus a password in the authority. The body preview masks JSON fields and form fields by name, and runs the detector over any body. Masking happens before the body is cut to 400 characters. Only the prompt is masked; the request goes out as given.
- "Allow always" on an HTTP prompt saves a rule with `origin` set to the request's origin, so it covers that one host (and port and scheme), not every host. A request with no origin cannot be saved for always.
- Data in the address (ATO-1377, [url-data-guard.ts](url-data-guard.ts)): with `http.urlDataGuard: "data"` (default) a GET `os.http.request`, an `os.web.fetch` and a browser tool that opens a URL ask as `http_write` when the address carries a lot of data (a value over 200 characters, more than 400 after `?`, a path segment over 200, a long encoded run, data in subdomains or user-info, or text with line breaks). `"strict"` also asks before the chat's first request to each site (shared by the three tools), `"off"` never asks. The crawl checks its initial URL before making requests. Both guarded curl paths check redirect destinations before following them. For a clean HTTPS GitHub release download redirected to the exact release-assets origin, the data heuristic ignores the query added by GitHub, including Azure SAS and JWT fields. S3 redirects between endpoints of the same bucket and path retain the narrower AWS signing-field check. The request still uses the complete destination, and the strict visit check, offline policy and destination validation still apply. Direct URLs and first-origin consent still go through the normal check. Fetch skips browser and reader fallback for data-bearing URLs. Offline mode refuses remote destinations before URL approval. The data heuristic can miss short requests.
- Known limitation: below that filter, with the default `http.approvalMode: "writes"` a GET runs without a prompt, and a short GET can still carry a little data out in its URL and headers. Use `approvalMode: "always"` or `http.hostAllowlist` where that matters. With `agent.taintReview` on, a GET (and every `os.web.fetch`) on a session that read outside content this turn goes to the approval gate anyway, as an `http` request the taint hold settles (ATO-618); `approvalMode: "never"` and a set `hostAllowlist` keep answering for `os.http.request`.

Callers inject command execution, DNS lookup and, where supported, sleep for deterministic tests. Request-local state owns redirect/retry progress and abortable backoff; there is no new persistent store here. Sandbox owns command processes, approval owns grants, and config owns HTTP/fetch defaults. Response bounds, abort checks, marker parsing and SSRF posture must survive mechanical moves unchanged.

## Validation

Run `npx vitest run src/tools/os/web src/tools/os/web-search/transport/search-http.test.ts` for the shared curl seam. Adjacent suites cover fetch/extraction/challenge/SSRF, HTTP policy and metadata, retry replay and abort, and Retry-After parsing. Use injected command/DNS/sleep fixtures rather than external requests. Run `npm run lint`, `npm run typecheck:tests`, `npm run imports:check` and `npm run docs:check`; catalog changes also require tool-resource-class and schema coverage.

The URL guard covers the address and URL query data. HTTP headers, cookies and POST bodies follow their own HTTP write, credential forwarding and tool policies. A URL approval does not approve a POST body.

## B7b1 crawl import boundary

An initial move that changes host must pass the site-name check and resolve to exactly the start host's validated public address set through admission of the new host's robots. This intentionally rejects aliases/CDNs with different address sets: crawl that destination directly after checking it. Requests on the current host allow public DNS rotation, including IPv4/IPv6 additions. Every request and retry revalidates the entire DNS answer against private/internal addresses and pins curl to that freshly checked set with `--resolve`; cached pages also revalidate DNS. Robots redirects stay on their origin; start moves authorize the destination before fetching its robots. Policy and consent checks remain independent of address-set identity.

Start moves keep the same HTTP(S) scheme or upgrade HTTP to HTTPS; HTTPS downgrades are refused. They keep the same effective port or use the destination scheme's default (HTTP 80, HTTPS 443). A different nonstandard port is refused before requesting that destination's robots or page; an HTTP-to-HTTPS upgrade may retain port 80 because its effective port did not change. Admission/robots errors become a stopped crawl report with a note and error. A missing curl binary or an error during cancellation propagates to the caller, including while reading the destination's robots.

Crawl checks the live project `web` egress class, offline switch, B1 web deny and URL-data consent for every derived URL and redirect. With a `dangerous` adapter, each derived page is checked for data in its URL and requires the applicable URL-data consent, rather than inheriting the initial page's approval. The runtime's existing egress callback remains wired for session policy. B1 read-only `ask` semantics are unchanged; URL-data approval is independent.

Gzip uses at most two layers, each bounded at 2,000,000 decompressed bytes. A compressed sitemap exceeding that expansion budget is skipped entirely, with a "possible gzip bomb" warning in the report. An uncompressed sitemap above 2 MB is read in part, under the upstream 50 MiB download guard. The final text omits an incomplete UTF-8 suffix.

Crawl imports no JavaScript-shell classifier and never invokes the automatic renderer, including if an old embedding supplies one. Static page text retains the existing extraction path. Fetch's existing bot-wall ladder is separate. Reopening requires pre-request checks for fetch/XHR/images/WebSockets, isolated credentials/files, timeout and memory caps. [Candidate and tests](../../../../docs/reviews/b7b1-crawl.md).
