import { describe, expect, it, vi } from "vitest";
import { buildOsFsReadDocumentTool } from "./read-document.js";
import { WebExtraction } from "../web/web-extraction.js";

const io = vi.hoisted(() => ({ read: vi.fn(async () => Buffer.from("<p>Article</p>")) }));
vi.mock("node:fs/promises", async importOriginal => ({
  ...await importOriginal<typeof import("node:fs/promises")>(),
  stat: async () => ({ isFile: () => true }),
  readFile: io.read,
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
    await checkWorkerFailure("const a=[];for(;;)a.push(new Array(100000).fill(1))");
  }, 60_000);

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
