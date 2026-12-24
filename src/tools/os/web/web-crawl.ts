/**
 * `os.web.crawl` (ATO-700): read a site, not one page. Built on the
 * `os.web.fetch` pipeline (`fetchRawPage`: SSRF guard on every hop, the same
 * redirect and retry rules) and the politeness layer (ATO-970): one request
 * per host per `web.crawl.minDelayMs`, backoff on 429/503 and
 * `Retry-After`, robots.txt, a short cache. Pages come from the start page's
 * same-origin links (breadth first, up to `maxDepth`) and the sitemap.
 *
 * ATO-970 follow-ups: gzipped sitemaps are unzipped with a size cap; a start
 * page that redirects within the same site (`example.com` ->
 * `www.example.com`) moves the crawl there after DNS/URL admission.
 * Automatic JavaScript handling is deferred until every browser
 * subrequest and resource cap is guarded.
 */
import type { DangerousToolOptions } from "../../../approval/dangerous-tool.js";
import { DEFAULT_URL_DATA_GUARD, requireUrlSendApproval, type UrlSendSites } from "./url-data-guard.js";
import { compressToolResult } from "../../../compressor/result-compressor.js";
import { offlineRefusal } from "../../../llm/offline-network.js";
import { runCommand as defaultRunCommand } from "../../../sandbox/command-runner.js";
import type { AtomicAgentConfig } from "../../../config/index.js";
import type { ToolDefinition } from "../../tool-registry.js";
import { CurlUnavailableError } from "./ensure-curl.js";
import { CrawlPoliteness, TtlCache, type Sleep } from "./crawl-politeness.js";
import { fetchRawPage, type FetchOutcome } from "./web-fetch.js";
import { assertHostAllowed, parseHttpUrl, SsrfBlockedError, type HostLookup } from "./web-fetch-ssrf-guard.js";
import {
  CRAWL_TIME_BUDGET_MS,
  CRAWL_TOOL_NAME,
  DEFAULT_CRAWL_CONFIG,
  MAX_TOTAL_CHARS,
  crawlHeader,
  pageSection,
  parseCrawlArgs,
  type CrawlArgs,
  type CrawlReport,
} from "./web-crawl-args.js";
import { assertPolicyWebUrl } from "../../../policy/policy-web.js";
import { WebExtraction, RobotsAnalysisError } from "./web-extraction.js";
import { runCrawl, type CrawlScope } from "./web-crawl-run.js";
import { currentProviderPolicy, resolveProjectConstraint } from "../../../llm/provider-policy.js";
import { EgressNotAllowedError } from "../../tool-egress.js";

export interface OsWebCrawlOptions {
  extraction?: WebExtraction;
  runCommand?: typeof defaultRunCommand;
  lookup?: HostLookup;
  config?: Pick<AtomicAgentConfig, "web"> & Partial<Pick<AtomicAgentConfig, "http" | "projects">>;
  dangerous?: DangerousToolOptions;
  urlSendSites?: UrlSendSites;
  sleep?: Sleep;
  now?: () => number;
  egressRefusal?: (sessionId: string, cls: "web") => string | null;
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, ms);
    function finish(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
  });
}

export function buildOsWebCrawlTool(options: OsWebCrawlOptions = {}): ToolDefinition {
  const extraction = options.extraction ?? new WebExtraction();
  const crawlCfg = options.config?.web.crawl ?? DEFAULT_CRAWL_CONFIG;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  // One pace, robots cache and page cache per tool instance, so two crawls
  // of one site in a row neither double the load nor re-read robots.txt.
  const politeness = new CrawlPoliteness({ config: crawlCfg, sleep, now });
  const pageCache = new TtlCache<FetchOutcome>(crawlCfg.cacheTtlMinutes * 60_000, 300, now);

  return {
    name: CRAWL_TOOL_NAME,
    description:
      "Read several pages of one website: follows same-site links from the start URL " +
      "(breadth first, up to `maxDepth`) and the site's sitemap.xml, and returns each " +
      "page as markdown/text. Polite by design: at most one request per second per " +
      "site (longer if robots.txt asks), backs off on 429/503 and Retry-After, obeys " +
      "robots.txt (the user can exempt their own sites in config), caches pages for " +
      "a few minutes. Same SSRF guard as os.web.fetch. Unzips .xml.gz sitemaps; " +
      "follows a start page that redirects within the same site (e.g. to www.); " +
      "Runs no page JavaScript. " +
      "`pathPrefix` keeps it under one section (e.g. \"/docs/\"). For a single page " +
      "use os.web.fetch.",
    readonly: true,
    untrustedOutput: "web pages",
    async run(rawArgs, ctx) {
      const args = parseCrawlArgs(rawArgs, crawlCfg);
      const assertEgress = (): void => {
        const configured = options.config?.projects === undefined ? undefined :
          resolveProjectConstraint({ projects: options.config.projects }, ctx.workingDir);
        for (const policy of [currentProviderPolicy(), configured]) {
          if (policy !== undefined && !policy.allowsEgress("web")) throw new EgressNotAllowedError(CRAWL_TOOL_NAME, "web", policy);
        }
        const refusal = options.egressRefusal?.(ctx.sessionId, "web");
        if (refusal) throw new Error(refusal);
      };
      assertEgress();
      assertPolicyWebUrl(args.url, ctx.workingDir);
      // ATO-1084: like os.web.fetch, nothing is resolved or fetched while
      // offline (the SSRF guard below would otherwise look the host up).
      const offline = offlineRefusal(args.url, CRAWL_TOOL_NAME);
      if (offline) {
        return errorResult(args, offline.message, true, { offline: true, host: offline.host });
      }
      let start: URL;
      let siteAddresses: ReadonlySet<string>;
      try {
        start = parseHttpUrl(args.url);
      } catch (err) {
        return errorResult(args, (err as Error).message, err instanceof SsrfBlockedError);
      }

      if (options.dangerous) {
        await requireUrlSendApproval(options.dangerous, {
          mode: options.config?.http?.urlDataGuard ?? DEFAULT_URL_DATA_GUARD,
          tool: CRAWL_TOOL_NAME,
          url: start.href,
          sessionId: ctx.sessionId,
          signal: ctx.signal,
          ...(options.urlSendSites ? { sites: options.urlSendSites } : {}),
        });
      }

      try {
        // Fail on a private address here, not later as "robots.txt unreachable".
        siteAddresses = new Set(await assertHostAllowed(start, { lookup: options.lookup }));
      } catch (err) {
        return errorResult(args, (err as Error).message, err instanceof SsrfBlockedError);
      }

      // Each crawl counts its own throttle strikes: a 429 streak from an
      // earlier crawl must not stop this one before its first request.
      politeness.pacer.resetStrikes(start.host);

      const approvedUrls = new Set([start.href]);
      const authorizeUrl = async (url: URL): Promise<void> => {
        ctx.signal.throwIfAborted();
        assertEgress();
        assertPolicyWebUrl(url.href, ctx.workingDir);
        const refusal = offlineRefusal(url.href, CRAWL_TOOL_NAME);
        if (refusal) throw refusal;
        if (options.dangerous && !approvedUrls.has(url.href)) {
          await requireUrlSendApproval(options.dangerous, {
            mode: options.config?.http?.urlDataGuard ?? DEFAULT_URL_DATA_GUARD,
            tool: CRAWL_TOOL_NAME, url: url.href, sessionId: ctx.sessionId, signal: ctx.signal,
            ...(options.urlSendSites ? { sites: options.urlSendSites } : {}),
          });
          approvedUrls.add(url.href);
        }
      };
      // During a start move this remains the previous host until its new
      // robots policy is admitted. Afterwards ordinary DNS rotation is safe:
      // fetchRawPage still rejects any private answer and pins every attempt.
      let currentScope: Pick<CrawlScope, "start"> = { start };
      const validateAddresses = (url: URL, addresses: readonly string[]): void => {
        // Compare site identity only when admitting a move to another host.
        if (url.hostname !== currentScope.start.hostname) {
          const resolved = new Set(addresses);
          if (resolved.size !== siteAddresses.size || [...resolved].some(ip => !siteAddresses.has(ip))) {
            throw new Error(`${url.host}: resolved addresses differ from the crawl's starting site`);
          }
        }
        assertEgress();
      };
      const authorizeDestination = async (url: URL): Promise<void> => {
        await authorizeUrl(url);
        validateAddresses(url, await assertHostAllowed(url, { lookup: options.lookup }));
      };

      const fetchPage = (
        url: string,
        allowRedirect?: (u: URL) => boolean | Promise<boolean>,
        binaryBody = false,
      ): Promise<FetchOutcome> =>
        fetchRawPage(url, {
          cwd: ctx.workingDir,
          signal: ctx.signal,
          runCommand: options.runCommand,
          lookup: options.lookup,
          config: options.config,
          sleep,
          hooks: {
            beforeRequest: async (u, signal) => {
              await authorizeUrl(u);
              await politeness.pacer.acquire(u.host, signal);
              await authorizeUrl(u);
            },
            validateAddresses,
            afterResponse: (u, status, retryAfterMs) =>
              politeness.pacer.noteResponse(u.host, status, retryAfterMs),
            allowRedirect,
            authorizeRedirect: authorizeUrl,
          },
          ...(binaryBody ? { binaryBody: true } : {}),
        });

      // A missing curl or a cancelled task is not "robots.txt unreachable".
      let fatal = null as Error | null;
      const loadRobots = (url: URL) =>
        politeness.robotsFor(url, async (robotsUrl) => {
          try {
            const res = await fetchPage(robotsUrl, u => u.origin === url.origin);
            return { status: res.status, body: res.body };
          } catch (err) {
            if (err instanceof CurlUnavailableError || ctx.signal.aborted) fatal = err as Error;
            throw err;
          }
        });
      const robots = await loadRobots(start);
      if (fatal !== null) return errorResult(args, (fatal as Error).message, false);
      try {
        if (!await extraction.allowed(robots.policy, start, ctx.signal)) {
          const why =
            robots.source === "unreachable"
              ? `robots.txt of ${start.host} could not be read (server error or no answer), so the site is not crawled`
              : `robots.txt of ${start.host} does not allow ${start.pathname}`;
          return errorResult(
            args,
            `${why}. If this is the user's own site, they can add "${start.hostname}" to web.crawl.robotsExemptHosts.`,
            false,
            { robots: robots.source },
          );
        }

        // Mutable: a start page that redirects within the site moves it.
        const scope: CrawlScope = { start, robots };
        currentScope = scope;
        const report = await runCrawl({
          extraction,
          args,
          scope,
          politeness,
          signal: ctx.signal,
          now,
          deadline: now() + CRAWL_TIME_BUDGET_MS,
          fetchPage: async (url, opts) => {
            await authorizeUrl(parseHttpUrl(url));
            const binary = opts?.binary === true;
            const cacheKey = binary ? `bytes:${url}` : url;
            const cached = pageCache.get(cacheKey);
            if (cached !== undefined) {
              await authorizeDestination(parseHttpUrl(url));
              await authorizeDestination(parseHttpUrl(cached.finalUrl));
              for (const hop of cached.redirectChain) await authorizeDestination(parseHttpUrl(hop));
              return cached;
            }
            // A same-site redirect hop is checked against robots.txt before it
            // is requested. An off-site hop is not requested at all: runCrawl
            // decides whether the crawl moves there (start page only) after
            // reading that site's robots.txt.
            const res = await fetchPage(
              url,
              (u) => u.origin === scope.start.origin && extraction.allowed(scope.robots.policy, u, ctx.signal),
              binary,
            );
            if (res.status >= 200 && res.status < 400) pageCache.set(cacheKey, res);
            return res;
          },
          robotsFor: async (url) => {
            await authorizeDestination(url);
            const decision = await loadRobots(url);
            if (fatal !== null) throw fatal;
            return decision;
          },
          authorizeMove: authorizeDestination,
        });
        if (ctx.collectCrawlEvidence !== undefined && ctx.maskToolOutput !== undefined) {
          ctx.signal.throwIfAborted();
          const mask = ctx.maskToolOutput;
          for (const page of report.pages) {
            // A redacted URL must not become a different citation.
            if (mask(page.url) !== page.url) continue;
            ctx.collectCrawlEvidence({
              url: page.url,
              ...(page.title === undefined ? {} : { title: mask(page.title) }),
              text: mask(page.text),
              truncated: page.truncated,
            });
          }
        }
        return resultFor(args, report, ctx.modelMode);
      } catch (error) {
        if (error instanceof RobotsAnalysisError) return errorResult(args, error.message, false);
        throw error;
      }
    },
  };
}

function errorResult(
  args: CrawlArgs,
  message: string,
  blocked: boolean,
  extra: Record<string, unknown> = {},
): ReturnType<typeof compressToolResult> {
  return compressToolResult({
    tool: CRAWL_TOOL_NAME,
    status: "error",
    output: message,
    details: { url: args.url, blocked, ...extra },
  });
}

function resultFor(
  args: CrawlArgs,
  report: CrawlReport,
  modelMode: "local" | "cloud" | undefined,
): ReturnType<typeof compressToolResult> {
  const header = crawlHeader(report, args.maxDepth);
  const full = header + report.pages.map(pageSection).join("");
  const capped = full.length > MAX_TOTAL_CHARS;
  // As in os.web.fetch (ATO-913): locally the compressor gets the whole
  // text, so the registry's spill keeps it in a file and names the path;
  // cloud mode gets the cut text.
  const output = capped && modelMode === "cloud" ? `${full.slice(0, MAX_TOTAL_CHARS)}\n… [truncated]` : full;
  return compressToolResult(
    {
      tool: CRAWL_TOOL_NAME,
      status: report.pages.length > 0 ? "ok" : "error",
      output,
      details: {
        url: args.url,
        pages: report.pages.map((p) => ({
          url: p.url,
          title: p.title,
          depth: p.depth,
          status: p.status,
          chars: p.text.length,
          truncated: p.truncated,
        })),
        robots: report.robotsSource,
        blockedByRobots: report.blockedByRobots.slice(0, 20),
        leftUnread: report.leftUnread,
        sitemapPages: report.sitemapPages,
        errors: report.errors.slice(0, 10),
        stoppedBecause: report.stoppedBecause,
        delayMs: report.delayMs,
        ...(report.notes.length > 0 ? { notes: report.notes } : {}),
        truncated: capped,
      },
    },
    { maxSummaryLength: MAX_TOTAL_CHARS, maxTailLines: Number.MAX_SAFE_INTEGER },
  );
}
