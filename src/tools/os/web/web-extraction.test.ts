import { describe, expect, it, vi } from "vitest";
import { buildOsWebFetchTool } from "./web-fetch.js";
import { buildOsWebCrawlTool } from "./web-crawl.js";
import { createDuckDuckGoProvider } from "../web-search/providers/duckduckgo-provider.js";
import type { WebExtraction } from "./web-extraction.js";

const url = "https://docs.example.org/";
const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
const ctx = (signal = new AbortController().signal) => ({ signal, workingDir: ".", sessionId: "test", stepIndex: 0 });
const page = { url, contentType: "text/html", body: "<p>Article</p>", mode: "text" } as const;

function site(routes: Record<string, string>, after?: () => void) {
  return (async (_command: string, args: string[]) => {
    const body = routes[args.at(-1)!];
    after?.();
    return { exitCode: 0, stdout: (body ?? "") + "\n__ATOMIC_WEBFETCH_META__" +
      (body ? 200 : 404) + "|text/html||" + (body?.length ?? 0) + "|", stderr: "", timedOut: false, truncated: false };
  }) as never;
}

it("does not deliver the page if Stop arrives as curl finishes", async () => {
  const stop = new AbortController();
  const tool = buildOsWebFetchTool({ lookup, runCommand: site({ [url]: "late-page" }, () => stop.abort()) });
  const result = await tool.run({ url }, ctx(stop.signal));
  expect(result.status).toBe("error");
  expect(JSON.stringify(result)).not.toContain("late-page");
});

it("continues after an interrupted middle page and reports unanalysed links", async () => {
  const extraction = { allowed: async () => true, page: vi.fn(async ({ body }: { body: string }) =>
    body === "blocked" ? { content: { text: "excerpt", warning: "Formatting reduced" } } : {
      content: { text: body }, links: { links: body === "first" ? [url + "2", url + "3"] : [] },
    }) } as unknown as WebExtraction;
  const tool = buildOsWebCrawlTool({
    lookup, extraction, sleep: async () => {},
    runCommand: site({ [url]: "first", [url + "2"]: "blocked", [url + "3"]: "last" }),
  });
  const result = await tool.run({ url, useSitemap: false, maxDepth: 2 }, ctx());
  expect(result.summary).toMatch(/first[\s\S]*excerpt[\s\S]*last/);
  expect(result.summary).toMatch(/links could not be analysed/i);
});

it("never describes interrupted search as zero results", async () => {
  const provider = createDuckDuckGoProvider({
    lookup, extraction: { search: async () => undefined } as unknown as WebExtraction,
    runCommand: (async () => ({ exitCode: 0, stdout: "<p>page</p>\n__ATOMIC_WEB_SEARCH_META__200|text/html||11",
      stderr: "", timedOut: false, truncated: false })) as never,
  });
  await expect(provider.search({ ...ctx(), query: "test", maxResults: 4, cwd: ".", timeoutMs: 2000 }))
    .rejects.toThrow(/not parsed/);
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

const setup = 'const { parentPort: port, workerData: job } = require("node:worker_threads");';
const loop = 'port.postMessage({ excerpt: "visible" }); for (;;) {}';
async function create(entry: () => string, ready?: () => void) {
  const { WebExtraction } = await import("./web-extraction.js");
  return new WebExtraction({ entry, onExcerpt: ready });
}

describe.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")("real extraction threads", () => {
  it("stops a busy thread, drops queued work and leaves the event loop responsive", async () => {
    const ready = deferred();
    const start = vi.fn(() => setup + loop);
    const pool = await create(start, ready.resolve);
    const active = new AbortController();
    const queued = new AbortController();
    const a = pool.page(page, active.signal);
    const b = pool.page(page, active.signal);
    const c = pool.page(page, queued.signal);
    try {
      await ready.promise;
      queued.abort();
      await expect(c).rejects.toMatchObject({ name: "AbortError" });
      expect(start).toHaveBeenCalledTimes(2);
      await new Promise(resolve => setImmediate(resolve));
      const t = performance.now();
      active.abort();
      const results = await Promise.allSettled([a, b]);
      expect(results.map(x => x.status)).toEqual(["rejected", "rejected"]);
      expect(performance.now() - t).toBeLessThan(500);
    } finally { pool.shutdown(); }
  });

  it.each(["text/html", "text/markdown"])("preserves an early excerpt on expiry of %s", async contentType => {
    const ready = deferred();
    const pool = await create(() => setup + loop, ready.resolve);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const reading = pool.page({ ...page, contentType }, ctx().signal);
      await ready.promise;
      vi.runOnlyPendingTimers();
      expect((await reading).content).toMatchObject({ text: "visible", warning: expect.stringMatching(/reduced/i) });
    } finally { vi.useRealTimers(); pool.shutdown(); }
    const { WebExtraction } = await import("./web-extraction.js");
    expect((await new WebExtraction().page(page, ctx().signal)).content.text).toContain("Article");
  });

  it.each(["process.exit(0)", "throw Error('private-path')", "function f(){ f() } f()"])("contains %s", async code => {
    const pool = await create(() => setup + code);
    const result = await pool.page(page, ctx().signal);
    expect(result.content.warning).toMatch(/not analysed/i);
    expect(JSON.stringify(result)).not.toContain("private-path");
  });

  it("strips inherited environment and configuration before starting the worker", async () => {
    const sentinel = "secret-worker-sentinel";
    vi.stubEnv("WEB_TEST_SECRET", sentinel);
    try {
      const pool = await create(() => setup +
        'port.postMessage({ result: { content: { text: JSON.stringify([process.env,job,process.execArgv]) } } });');
      const input = { ...page, config: { key: sentinel } };
      const result = await pool.page(input, ctx().signal);
      expect(result.content.text).toContain("Article");
      expect(JSON.stringify(result)).not.toContain(sentinel);
    } finally { vi.unstubAllEnvs(); }
  });

  it("uses the remaining budget for Readability after Defuddle stalls", async () => {
    const ready = deferred();
    const pool = await create(() => setup +
      'if (job.preferred === "readability") port.postMessage({ result: { content: { text:"recovered", extractor:"readability" } } });' +
      'else { ' + loop + ' }', ready.resolve);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const reading = pool.page({ ...page, preferred: "defuddle" }, ctx().signal);
      await ready.promise;
      vi.runOnlyPendingTimers();
      expect((await reading).content).toMatchObject({
        text: "recovered", extractor: "readability", warning: expect.stringMatching(/Defuddle/),
      });
    } finally { vi.useRealTimers(); pool.shutdown(); }
  });

  it("keeps the article if only its links stall", async () => {
    const ready = deferred();
    const pool = await create(() => setup +
      'port.postMessage({ content: { text: "whole article", extractor: "basic" } });' + loop, ready.resolve);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const reading = pool.page(page, ctx().signal, true);
      await ready.promise;
      vi.runOnlyPendingTimers();
      const result = await reading;
      expect(result.content.text).toBe("whole article");
      expect(result.links).toBeUndefined();
    } finally { vi.useRealTimers(); pool.shutdown(); }
  });

  it("requires a complete robots decision and accepts the next allowed URL", async () => {
    const policy = { rules: [{ pattern: "/private*", allow: false }], sitemaps: [], crawlDelaySeconds: null };
    const pool = await create(() => setup + "process.exit(0)");
    await expect(pool.allowed(policy, new URL(url), ctx().signal)).rejects.toThrow(/Ask the site owner/);
    const { WebExtraction } = await import("./web-extraction.js");
    const fresh = new WebExtraction();
    expect(await fresh.robots(policy, [url + "private", url + "public"], ctx().signal)).toEqual([false, true]);
  });

  it("shuts down an active extraction", async () => {
    const ready = deferred();
    const pool = await create(() => setup + loop, ready.resolve);
    const reading = pool.page(page, ctx().signal);
    await ready.promise;
    pool.shutdown();
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
  });
});
