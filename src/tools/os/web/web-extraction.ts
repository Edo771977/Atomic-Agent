import { ExtractionPool, workerEntry } from "../extraction-pool.js";
import type { WebSearchResult } from "../web-search/web-search-provider.js";
import type { SitemapEntries } from "./crawl-links.js";
import type { RobotsPolicy } from "./robots-txt.js";
import type { DefuddleRunner, ExtractResult, ExtractWebContentParams, HtmlExtractorPreference } from "./web-fetch-extract.js";

declare const __WEB_WORKER_SOURCE__: string;

type Page = ExtractWebContentParams & { preferred?: HtmlExtractorPreference };
export interface PageResult {
  content: ExtractResult;
  links?: { links: string[]; nofollow: boolean; warning?: string };
}

interface Jobs {
  page: { input: Page & { links: boolean; customRunner?: boolean }; output: PageResult };
  search: { input: { body: string; maxResults: number }; output: WebSearchResult[] };
  sitemap: { input: { body: string }; output: SitemapEntries };
  robots: { input: { policy: RobotsPolicy; urls: string[] }; output: boolean[] };
}

export type ExtractionJob = { [K in keyof Jobs]: { kind: K } & Jobs[K]["input"] }[keyof Jobs];
const DEADLINE_MS = 45_000;
const DEFUDDLE_MS = 30_000;
const CONCURRENCY = 2;

function unavailable(text?: string): ExtractResult {
  return text
    ? { text, extractor: "basic", warning: "Extraction interrupted. Formatting reduced to a plain text excerpt." }
    : { text: "", extractor: "basic", warning: "Page not analysed. Try a smaller page or ask the user for an excerpt." };
}

interface WorkerHooks {
  entry?: () => string;
  onExcerpt?: () => void;
}

/** One owner per runtime, shared by its tools and Fusion turns. No idle threads. */
export class WebExtraction {
  private readonly pool = new ExtractionPool(CONCURRENCY);

  constructor(private readonly hooks: WorkerHooks = {}) {}

  shutdown(): void {
    this.pool.shutdown();
  }

  private async run<K extends keyof Jobs>(
    job: Extract<ExtractionJob, { kind: K }>, signal: AbortSignal, until: number,
    progress?: (update: { excerpt?: string; content?: ExtractResult }) => void,
    runDefuddle?: DefuddleRunner,
  ): Promise<Jobs[K]["output"] | undefined> {
    type Update = { excerpt?: string; content?: ExtractResult; defuddle?: Parameters<DefuddleRunner>[0] };
    const outcome = await this.pool.run<Jobs[K]["output"], Update>(
      () => this.hooks.entry?.() ?? workerEntry(import.meta.url, "./extraction-worker",
        typeof __WEB_WORKER_SOURCE__ === "undefined" ? undefined : __WEB_WORKER_SOURCE__),
      job, signal, until, (message, reply, cancel) => {
        if ("defuddle" in message && runDefuddle) {
          const input = message.defuddle!;
          void Promise.resolve().then(() => runDefuddle(input)).catch(() => null).then(reply).catch(cancel);
        } else progress?.(message);
      },
    );
    return outcome.status === "completed" ? outcome.result : undefined;
  }

  page(input: Page, signal: AbortSignal, links = false, runDefuddle?: DefuddleRunner): Promise<PageResult> {
    const { body, url, contentType, mode, preferred } = input;
    return this.pool.slot(signal, async stop => {
      const job = { kind: "page", body, url, contentType, mode, preferred, links, customRunner: !!runDefuddle } as const;
      let excerpt: string | undefined;
      let content: ExtractResult | undefined;
      const progress = (update: { excerpt?: string; content?: ExtractResult }) => {
        if (update.excerpt !== undefined) {
          excerpt = update.excerpt;
          this.hooks.onExcerpt?.();
        }
        if (update.content) content = update.content;
      };
      const start = performance.now();
      const defuddle = preferred === "defuddle" && contentType?.split(";")[0]?.trim().toLowerCase() !== "text/markdown";
      const result = await this.run<"page">(job, stop, start + (defuddle ? DEFUDDLE_MS : DEADLINE_MS), progress, runDefuddle);
      if (result) return result;
      if (defuddle && !content) {
        const retry = await this.run<"page">({ ...job, preferred: "readability" }, stop, start + DEADLINE_MS, progress);
        if (retry) {
          retry.content.warning = ["Defuddle interrupted. Retried with Readability.", retry.content.warning].filter(Boolean).join(" ");
          return retry;
        }
      }
      return { content: content ?? unavailable(excerpt) };
    });
  }

  search(body: string, maxResults: number, signal: AbortSignal) {
    return this.pool.slot(signal, stop => this.run<"search">({ kind: "search", body, maxResults }, stop, performance.now() + DEADLINE_MS));
  }

  sitemap(body: string, signal: AbortSignal) {
    return this.pool.slot(signal, stop => this.run<"sitemap">({ kind: "sitemap", body }, stop, performance.now() + DEADLINE_MS));
  }

  async allowed(policy: RobotsPolicy, url: URL, signal: AbortSignal): Promise<boolean> {
    if (!policy.rules.length) return true;
    return (await this.robots(policy, [url.href], signal))[0] === true;
  }

  async robots(policy: RobotsPolicy, urls: string[], signal: AbortSignal) {
    const rules = { rules: policy.rules, sitemaps: [], crawlDelaySeconds: null };
    const result = await this.pool.slot(signal, stop =>
      this.run<"robots">({ kind: "robots", policy: rules, urls }, stop, performance.now() + DEADLINE_MS));
    if (!result || result.length !== urls.length) throw new RobotsAnalysisError();
    return result;
  }
}

export class RobotsAnalysisError extends Error {
  constructor() {
    super("Could not verify robots.txt. Ask the site owner to check the rules before retrying.");
  }
}
