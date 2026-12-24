import { Worker } from "node:worker_threads";
import type { WebSearchResult } from "../web-search/web-search-provider.js";
import type { SitemapEntries } from "./crawl-links.js";
import type { RobotsPolicy } from "./robots-txt.js";
import type { DefuddleRunner, ExtractResult, ExtractWebContentParams, HtmlExtractorPreference } from "./web-fetch-extract.js";

declare const __WEB_WORKER_SOURCE__: string;

function workerEntry(): URL | string {
  if (typeof __WEB_WORKER_SOURCE__ !== "undefined") return __WEB_WORKER_SOURCE__;
  if (import.meta.url.endsWith(".js")) return new URL("./extraction-worker.js", import.meta.url);
  // Node's native TS loader handles the source checkout. Map the project's
  // relative .js specifiers only inside the worker, never in dependencies.
  const entry = new URL("./extraction-worker.ts", import.meta.url);
  const root = new URL("../../../", import.meta.url);
  return `
    require("node:module").registerHooks({
      resolve(name, context, next) {
        if (context.parentURL?.startsWith(${JSON.stringify(root.href)}) &&
            name.startsWith(".") && name.endsWith(".js")) {
          return next(name.slice(0, -3) + ".ts", context);
        }
        return next(name, context);
      }
    });
    import(${JSON.stringify(entry.href)});
  `;
}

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
  private readonly closing = new AbortController();
  private readonly waiting = new Set<() => void>();
  private active = 0;

  constructor(private readonly hooks: WorkerHooks = {}) {}

  shutdown(): void {
    this.closing.abort();
  }

  private async slot<T>(signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const stop = AbortSignal.any([signal, this.closing.signal]);
    stop.throwIfAborted();
    if (this.active >= CONCURRENCY) {
      await new Promise<void>((resolve, reject) => {
        const resume = () => {
          stop.removeEventListener("abort", cancel);
          resolve();
        };
        const cancel = () => {
          this.waiting.delete(resume);
          reject(stop.reason);
        };
        this.waiting.add(resume);
        stop.addEventListener("abort", cancel, { once: true });
      });
    } else {
      this.active++;
    }
    try {
      stop.throwIfAborted();
      const result = await work(stop);
      stop.throwIfAborted();
      return result;
    } finally {
      const next = this.waiting.values().next().value;
      if (next) {
        this.waiting.delete(next);
        next();
      } else {
        this.active--;
      }
    }
  }

  private async run<K extends keyof Jobs>(
    job: Extract<ExtractionJob, { kind: K }>, signal: AbortSignal, until: number,
    progress?: (update: { excerpt?: string; content?: ExtractResult }) => void,
    runDefuddle?: DefuddleRunner,
  ): Promise<Jobs[K]["output"] | undefined> {
    signal.throwIfAborted();
    if (performance.now() >= until) return;
    let worker: Worker;
    try {
      const entry = this.hooks.entry?.() ?? workerEntry();
      worker = new Worker(entry, {
        eval: typeof entry === "string", workerData: job, env: {}, execArgv: [],
        stdout: true, stderr: true,
        resourceLimits: { maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 },
      });
    } catch { return; }
    try {
      return await new Promise<Jobs[K]["output"] | undefined>((resolve) => {
        let settled = false;
        const finish = (result?: Jobs[K]["output"]) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", cancel);
          clearTimeout(timer);
          resolve(result);
        };
        const cancel = () => finish();
        const timer = setTimeout(cancel, Math.max(0, until - performance.now()));
        signal.addEventListener("abort", cancel, { once: true });
        worker.once("error", cancel);
        worker.once("exit", cancel);
        worker.on("message", message => {
          if (settled || signal.aborted || performance.now() >= until) return cancel();
          if ("result" in message) return finish(message.result);
          if ("defuddle" in message && runDefuddle) {
            // The test runner stays in its own realm. Only its text reply goes back.
            void Promise.resolve().then(() => runDefuddle(message.defuddle)).catch(() => null)
              .then(value => { if (!settled) worker.postMessage(value); }).catch(cancel);
            return;
          }
          progress?.(message);
        });
      });
    } finally {
      // Hold the slot until the isolate really is gone, including after an error.
      await worker.terminate().catch(() => {});
      signal.throwIfAborted();
    }
  }

  page(input: Page, signal: AbortSignal, links = false, runDefuddle?: DefuddleRunner): Promise<PageResult> {
    const { body, url, contentType, mode, preferred } = input;
    return this.slot(signal, async stop => {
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
    return this.slot(signal, stop => this.run<"search">({ kind: "search", body, maxResults }, stop, performance.now() + DEADLINE_MS));
  }

  sitemap(body: string, signal: AbortSignal) {
    return this.slot(signal, stop => this.run<"sitemap">({ kind: "sitemap", body }, stop, performance.now() + DEADLINE_MS));
  }

  async allowed(policy: RobotsPolicy, url: URL, signal: AbortSignal): Promise<boolean> {
    if (!policy.rules.length) return true;
    return (await this.robots(policy, [url.href], signal))[0] === true;
  }

  async robots(policy: RobotsPolicy, urls: string[], signal: AbortSignal) {
    const rules = { rules: policy.rules, sitemaps: [], crawlDelaySeconds: null };
    const result = await this.slot(signal, stop =>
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
