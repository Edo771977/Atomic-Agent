import { describe, expect, it, vi } from "vitest";
import { buildOsFsReadDocumentTool } from "./read-document.js";
import { WebExtraction } from "../web/web-extraction.js";
import { ExtractionPool } from "../extraction-pool.js";
import { DocumentExtraction } from "./document-extraction.js";
import { rtfExtractor } from "./extractors/rtf-extractor.js";

const io = vi.hoisted(() => ({ read: vi.fn(async () => Buffer.from("<p>Article</p>")) }));
vi.mock("node:fs/promises", async importOriginal => ({
  ...await importOriginal<typeof import("node:fs/promises")>(),
  stat: async () => ({ isFile: () => true }),
  open: async () => ({
    stat: async () => ({ isFile: () => true }),
    readFile: io.read,
    close: async () => {},
  }),
}));
const ctx = (signal = new AbortController().signal) => ({
  signal, workingDir: "nested project/private directory", sessionId: "test", stepIndex: 0,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const args = { path: "small file.html" };
const cancelled = { status: "error", summary: expect.stringMatching(/aborted/i) };

it("honours Stop during the read even when the file system has not returned yet", async () => {
  const stop = new AbortController();
  const late = deferred<Buffer<ArrayBuffer>>();
  io.read.mockImplementationOnce(() => { stop.abort(); return late.promise; });
  try {
    const reading = buildOsFsReadDocumentTool().run(args, ctx(stop.signal));
    await expect(Promise.race([reading, new Promise(resolve => setTimeout(resolve, 500))])).resolves.toMatchObject(cancelled);
  } finally { late.resolve(Buffer.from("late")); }
});

const setup = 'const { parentPort: port, workerData: job } = require("node:worker_threads");';
const loop = 'port.postMessage({ excerpt: "partial" }); for (;;) {}';
const budget = { first: 32, high: 128 };

// resourceLimits can report the requested value even when V8 ignores it.
// Check the effective heap before making any allocation pressure.
async function checkHeapLimits() {
  const pool = new ExtractionPool(1);
  const probe = () => setup + 'port.postMessage({result:require("node:v8").getHeapStatistics().heap_size_limit / 2**20})';
  const measure = async (mb?: number) => {
    const outcome = await pool.run<number>(probe, {}, ctx().signal, performance.now() + 5000, undefined, [],
      mb === undefined ? undefined : { maxOldGenerationSizeMb: mb, stackSizeMb: 8 });
    if (outcome.status !== "completed") throw Error("Worker heap probe failed");
    return outcome.result;
  };
  const first = await measure(budget.first);
  const high = await measure(budget.high);
  const web = await measure();
  expect([high - first, web - first],
    `Effective worker heaps (MiB): ${first}, ${high}, ${web}. Check NODE_OPTIONS and --max-old-space-size overrides.`,
  ).toEqual([budget.high - budget.first, 384 - budget.first]);
}
async function create(entry?: () => string | undefined, onExcerpt?: () => void) {
  const { DocumentExtraction } = await import("./document-extraction.js");
  const extraction = new DocumentExtraction({ entry, onExcerpt });
  const tool = buildOsFsReadDocumentTool({ extraction });
  return { extraction, read: (signal?: AbortSignal) => tool.run(args, ctx(signal)) };
}

describe.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")("document threads", () => {
  it("stops running and queued reads, keeps the event loop responsive and reads again", async () => {
    const ready = deferred<void>();
    let starts = 0;
    const { read, extraction } = await create(() => ++starts <= 2 ? setup + loop : undefined, ready.resolve);
    const busy = new AbortController(), queued = new AbortController();
    try {
      const first = read(busy.signal), second = read(busy.signal);
      await ready.promise;
      const third = read(queued.signal);
      await new Promise(resolve => setImmediate(resolve));
      const start = performance.now();
      queued.abort();
      await expect(third).resolves.toMatchObject(cancelled);
      expect(starts).toBe(2);
      busy.abort();
      for (const result of await Promise.all([first, second])) {
        expect(result).toMatchObject(cancelled);
        expect(JSON.stringify(result)).not.toContain("partial");
      }
      expect(performance.now() - start).toBeLessThan(500);
      expect((await read()).summary).toContain("Article");
    } finally { extraction.shutdown(); }
  });

  it("bounds the queue before file I/O and accepts normal reads afterwards", async () => {
    const ready = deferred<void>();
    let starts = 0;
    const { read, extraction } = await create(() => ++starts <= 2 ? setup + loop : undefined, ready.resolve);
    const stop = new AbortController();
    io.read.mockClear();
    try {
      const waiting = Array.from({ length: 34 }, () => read(stop.signal));
      await ready.promise;
      expect((await read()).summary).toMatch(/busy.*retry/i);
      expect(io.read).toHaveBeenCalledTimes(2);
      stop.abort();
      for (const result of await Promise.all(waiting)) expect(result).toMatchObject(cancelled);
      expect((await read()).summary).toContain("Article");
    } finally { extraction.shutdown(); }
  });

  it("returns an excerpt on timeout and drops it on runtime shutdown", async () => {
    for (const timeout of [true, false]) {
      const ready = deferred<void>();
      const { read, extraction } = await create(() => setup + loop, ready.resolve);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const reading = read();
        await ready.promise;
        if (timeout) {
          vi.runOnlyPendingTimers();
          const result = await reading;
          expect(result.summary).toContain("partial");
          expect(result.details).toMatchObject({ truncated: true, warnings: [expect.stringMatching(/interrupted/i)] });
          expect(JSON.stringify(result)).not.toMatch(/pagesFrom|maxPages/);
        } else {
          extraction.shutdown();
          await expect(reading).resolves.toMatchObject(cancelled);
        }
      } finally { vi.useRealTimers(); extraction.shutdown(); }
    }
  });

  async function checkWorkerFailure(code: string) {
    const { read } = await create(() => setup + code);
    const result = await read();
    expect(result.status).toBe("error");
    expect(result.summary).toMatch(/within .*limits/i);
    expect(JSON.stringify(result)).not.toMatch(/internal-path|node_modules|node:internal|pagesFrom|pagesTo|maxPages/);
  }

  it("preserves the EPUB timeout warning and chapter hints", async () => {
    const ready = deferred<void>();
    const { extraction } = await create(() => setup + loop, ready.resolve);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const reading = buildOsFsReadDocumentTool({ extraction }).run({ path: "book.epub" }, ctx());
      await ready.promise;
      vi.runOnlyPendingTimers();
      await expect(reading).resolves.toMatchObject({
        summary: "partial",
        details: { truncated: true, warnings: ["Document reading was interrupted. Try pagesFrom, pagesTo or maxPages."] },
      });
    } finally { vi.useRealTimers(); extraction.shutdown(); }
  });

  it.each(["process.exit(0)", "throw Error('internal-path')", "function f(){f()} f()"])("contains %s", checkWorkerFailure);

  it("contains worker heap exhaustion", async () => {
    await checkHeapLimits();
    await checkWorkerFailure("const a=[];for(let i=0;i<650;i++)a.push(new Array(100000).fill(1));port.postMessage({result:{}})");
  }, 60_000);

  it("retries a real Office OOM once, discards excerpts and can read again after two OOMs", async () => {
    await checkHeapLimits();
    const exhaust = setup + `
      port.postMessage({excerpt:"private"});
      const a=[];for(let i=0;i<240;i++)a.push(new Array(100000).fill(1));
      port.postMessage({result:{readerError:"Worker limit ignored"}});
    `;
    const entry = vi.fn<() => string | undefined>().mockReturnValueOnce(exhaust);
    const reader = new DocumentExtraction({ budget, entry });
    const load = vi.fn(async () => ({ sourcePath: "", data: Buffer.from("{\\rtf1 hello}") }));
    const read = () => reader.read("rtf", ctx().signal, load);
    const expected = await rtfExtractor(await load());
    load.mockClear();
    try {
      await expect(read()).resolves.toStrictEqual(expected);
      expect(load).toHaveBeenCalledTimes(2);
      entry.mockReturnValueOnce(exhaust).mockReturnValueOnce(exhaust);
      await expect(read()).rejects.toThrow(/^This document requires too much memory\. Try a smaller document\.$/);
      expect(entry).toHaveBeenCalledTimes(4);
      await expect(read()).resolves.toStrictEqual(expected);
    } finally { reader.shutdown(); }
  });

  it.each(["process.exit(0)", "function f(){f()} f()", 'port.postMessage({result:{readerError:"Corrupted ZIP archive."}})'])(
    "never retries Office failure %s", async code => {
      const entry = vi.fn(() => setup + code);
      const reader = new DocumentExtraction({ budget, entry });
      await expect(reader.read("xlsx", ctx().signal, async () => ({
        data: Buffer.from("broken"), sourcePath: "",
      }))).rejects.toThrow(/resource limits|Corrupted ZIP/);
      expect(entry).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["epub", "mbox", "eml", "html"])("keeps the excerpt after %s worker exit", async format => {
    const { extraction } = await create(() => setup + 'port.postMessage({excerpt:"partial"});');
    const result = await buildOsFsReadDocumentTool({ extraction }).run({ ...args, format }, ctx());
    expect(result.summary).toContain("partial");
    const hint = format === "html" ? "Try a smaller document." : format === "eml"
      ? "Try pagesFrom or pagesTo." : "Try pagesFrom, pagesTo or maxPages.";
    expect(result.details).toMatchObject({ truncated: true, warnings: [expect.stringContaining(hint)] });
    expect(JSON.stringify(result.details)).toMatch(/within .*limits/i);
  });

  it.each([false, true])("discards the excerpt on reader error, with Stop=%s", async abort => {
    const stop = new AbortController();
    const { read } = await create(() => setup +
      'port.postMessage({excerpt:"partial"});port.postMessage({result:{readerError:"The document could not be read."}});',
      () => { if (abort) stop.abort(); });
    const reading = read(stop.signal);
    if (abort) await expect(reading).resolves.toMatchObject(cancelled);
    else await expect(reading).rejects.toThrow(/^The document could not be read\.$/);
  });

  it("keeps pooled siblings intact and omits paths, configuration and environment", async () => {
    const sentinel = "secret-worker-sentinel";
    vi.stubEnv("DOC_TEST_SECRET", sentinel);
    try {
      const bytes = Buffer.from("body");
      const sibling = Buffer.from(bytes.buffer, 0, bytes.buffer.byteLength);
      const size = sibling.byteLength;
      io.read.mockResolvedValueOnce(bytes);
      const { extraction } = await create(() => setup +
        'port.postMessage({result:{format:"html",warnings:[],text:JSON.stringify([process.env,process.execArgv,job,job.data.buffer.byteLength])}})');
      const result = await buildOsFsReadDocumentTool({ extraction }).run({ ...args, config: sentinel }, ctx());
      expect(sibling.byteLength).toBe(size);
      expect(bytes.toString()).toBe("body");
      expect(result.summary).toMatch(/,4\]$/);
      expect(result.summary).not.toMatch(/private directory|small file|sourcePath/);
      expect(JSON.stringify(result)).not.toContain(sentinel);
    } finally { vi.unstubAllEnvs(); }
  });

  it("does not queue local work behind two busy pages", async () => {
    const ready = deferred<void>();
    let running = 0;
    const web = new WebExtraction({ entry: () => setup + loop, onExcerpt: () => { if (++running === 2) ready.resolve(); } });
    const pages = Promise.allSettled([1, 2].map(() => web.page({
      url: "https://example.org", contentType: "text/html", body: "busy", mode: "text",
    }, ctx().signal)));
    try {
      await ready.promise;
      expect((await (await create()).read()).summary).toContain("Article");
    } finally { web.shutdown(); await pages; }
  });
});
