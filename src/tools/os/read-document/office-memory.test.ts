import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { ExtractionPool } from "../extraction-pool.js";
import { DocumentExtraction, officeBudget, type DocumentJob } from "./document-extraction.js";
import { buildOsFsReadDocumentTool } from "./read-document.js";

const mb = 2 ** 20;
const budget = { first: 32, high: 128 };
const load = (text: string) => async () => ({ sourcePath: "", data: Buffer.from(text) });
const success = { status: "completed", result: { format: "docx", text: "ok", warnings: [] } } as const;
const oom = { status: "oom" } as const;
const signal = () => new AbortController().signal;
afterEach(() => { vi.restoreAllMocks(); });

function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

it("bounds both slots by host, container, V8 and a fixed ceiling", () => {
  expect(officeBudget(4192 * mb, 65536 * mb, 0)).toEqual({ first: 1024, high: 4096 });
  expect(officeBudget(4192 * mb, 4096 * mb, 0)).toEqual({ first: 512, high: 2048 });
  expect(officeBudget(4192 * mb, 65536 * mb, 1024 * mb)).toEqual({ first: 128, high: 512 });
  expect(officeBudget(768 * mb, 8192 * mb, 0)).toEqual({ first: 768, high: 768 });
});

it("serializes retries, leaves a slot for a small file and charges only active time", async () => {
  let now = 0, high = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const started = barrier(), queued = barrier(), release = barrier();
  const reader = new DocumentExtraction({ budget, onRetry: () => { if (high) queued.resolve(); } });
  const calls: string[] = [];
  vi.spyOn(ExtractionPool.prototype, "run").mockImplementation(async (_, job, _stop, until, _update, _buffers, limits) => {
    const name = Buffer.from((job as DocumentJob).data).toString();
    const limit = limits!.maxOldGenerationSizeMb;
    calls.push(name + limit);
    if (name === "small") return success;
    if (limit === budget.first) {
      now += 20_000;
      return oom;
    }
    expect(until - now).toBe(100_000);
    expect(++high).toBe(1);
    started.resolve();
    await release.promise;
    high--;
    return success;
  });
  const first = reader.read("docx", signal(), load("a"));
  await started.promise;
  const reload = vi.fn(load("b"));
  const second = reader.read("xlsx", signal(), reload);
  await queued.promise;
  now += 60_000;
  expect(reload).toHaveBeenCalledTimes(1);
  await expect(reader.read("rtf", signal(), load("small"))).resolves.toEqual(success.result);
  expect(calls).toEqual(["a32", "a128", "b32", "small32"]);
  release.resolve();
  await Promise.all([first, second]);
  expect(calls.at(-1)).toBe("b128");
});

for (const shutdown of [false, true]) {
  it.each(["first", "handoff", "queued", "second"])(
    (shutdown ? "shutdown" : "Stop") + " cancels the %s phase", async phase => {
      const stop = new AbortController();
      const entered = barrier(), waiting = barrier();
      let attempts = 0;
      const cancel = () => shutdown ? reader.shutdown() : stop.abort();
      const reader = new DocumentExtraction({ budget, onRetry: () => {
        if (phase === "handoff") cancel();
        if (attempts === 3) waiting.resolve();
      } });
      vi.spyOn(ExtractionPool.prototype, "run").mockImplementation(async (_, _job, signal, _until, update, _data, limits) => {
        attempts++;
        update?.({ excerpt: "private" }, () => {}, () => {});
        if (phase !== "first" && limits!.maxOldGenerationSizeMb === budget.first) return oom;
        entered.resolve();
        await new Promise<void>(done => signal.addEventListener("abort", () => done(), { once: true }));
        return { status: "failed" };
      });
      const blocker = phase === "queued" ? reader.read("rtf", signal(), load("busy")).catch(error => error) : undefined;
      if (blocker) await entered.promise;
      const target = reader.read("docx", stop.signal, load("target"));
      if (phase !== "handoff") {
        await (blocker ? waiting.promise : entered.promise);
        cancel();
      }
      await expect(target).rejects.toMatchObject({ name: "AbortError" });
      expect(attempts).toBe(blocker ? 3 : phase === "second" ? 2 : 1);
      reader.shutdown();
      await blocker;
    },
  );
}

it("does not grant a new deadline when the first worker exhausts the full budget", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(0);
  const run = vi.spyOn(ExtractionPool.prototype, "run").mockImplementation(async () => {
    clock.mockReturnValue(120_000);
    return oom;
  });
  await expect(new DocumentExtraction({ budget }).read("docx", signal(), load("a"))).rejects.toThrow(/interrupted/);
  expect(run).toHaveBeenCalledTimes(1);
});

it("drops first-attempt text even if the retry exits without producing an excerpt", async () => {
  vi.spyOn(ExtractionPool.prototype, "run").mockImplementationOnce(async (_, _job, _stop, _until, update) => {
    update?.({ excerpt: "private" }, () => {}, () => {});
    return oom;
  }).mockResolvedValueOnce({ status: "failed" });
  await expect(new DocumentExtraction({ budget }).read("docx", signal(), load("a"))).rejects.toThrow(/resource limits/);
});

it.each(["replace", "rewrite"])("refuses a changed file before a second worker (%s)", async mode => {
  const workingDir = await mkdtemp(join(tmpdir(), "office-retry-"));
  const path = join(workingDir, "data.docx");
  try {
    await writeFile(path, "old");
    const run = vi.spyOn(ExtractionPool.prototype, "run").mockImplementation(async () => {
      if (mode === "replace") await rename(path, path + ".saved");
      await writeFile(path, mode === "replace" ? "old" : "new");
      return oom;
    });
    const tool = buildOsFsReadDocumentTool({ extraction: new DocumentExtraction({ budget }) });
    const result = await tool.run({ path }, { workingDir, signal: signal(), sessionId: "test", stepIndex: 0 });
    expect(result).toMatchObject({ status: "error", summary: expect.stringMatching(/changed/i) });
    expect(run).toHaveBeenCalledTimes(1);
  } finally { await rm(workingDir, { recursive: true, force: true }); }
});
