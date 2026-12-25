import Module from "node:module";
import { describe, expect, it, vi } from "vitest";
import { ExtractionPool, workerEntry } from "../extraction-pool.js";
import { DocumentExtraction, isWorkerFormat } from "./document-extraction.js";
import { pdfExtractor } from "./extractors/pdf-extractor.js";
import type { ExtractorInput } from "./extractors/extractor-types.js";

const signal = () => new AbortController().signal;
const reader = new DocumentExtraction();
const options = (data: Buffer) => ({ data: Buffer.from(data), sourcePath: "nested folder/file.pdf" });

function sample(broken = false) {
  const stream = (text: string) => {
    const body = `BT /F1 12 Tf 25 600 Td (${text}) Tj 220 0 Td (Second column) Tj ET`;
    return `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
  };
  const page = (n: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${n} 0 R
    /Resources << /Font << /F1 7 0 R >> >> >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
    page(4), stream("First row"), broken ? "null" : page(6), stream("Last row"),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ].map((obj, index) => {
    const start = pdf.length;
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
    return String(start).padStart(10, "0") + " 00000 n \n";
  });
  const xref = pdf.length;
  pdf += "xref\n0 8\n0000000000 65535 f \n" + offsets.join("");
  return Buffer.from(pdf + `trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

it("routes PDF through the document pool", () => {
  expect(isWorkerFormat("pdf")).toBe(true);
});

it("keeps the first pages and suggests a narrower page range on timeout", async () => {
  const run = vi.spyOn(ExtractionPool.prototype, "run").mockImplementation(async (...args) => {
    args[4]?.({ excerpt: "First row" }, vi.fn(), vi.fn());
    return { status: "timeout" };
  });
  try {
    await expect(reader.read("pdf", signal(), async () => options(sample()))).resolves.toMatchObject({
      truncated: true, text: "First row", warnings: [expect.stringMatching(/pagesFrom.*pagesTo.*maxPages/)],
    });
    expect(run.mock.calls[0]?.[6]).toMatchObject({ stackSizeMb: (984 + 192) / 1024 });
  } finally { run.mockRestore(); }
});

it("preserves incorrect-password errors and hides arbitrary parser text", async () => {
  const { pdfDiagnostic } = await import("./extractors/pdf-extractor.js");
  expect(pdfDiagnostic(new Error("Incorrect Password"))).toBe("Incorrect Password");
  expect(pdfDiagnostic(new Error("secret file content"))).not.toContain("secret");
});

it("restores the loader after an import failure and intercepts only the exact package", async () => {
  const loader = Module as unknown as { _load: (id: string) => unknown };
  const original = loader._load;
  const seen: string[] = [];
  vi.resetModules();
  vi.doMock("pdfjs-dist/legacy/build/pdf.mjs", () => {
    seen.push(loader._load("@napi-rs/canvas") === "delegated" ? "native" : "stub");
    loader._load("@napi-rs/canvas/other");
    throw Error("failed import");
  });
  const spy = function (this: unknown, ...args: [string]) {
    if (args[0].startsWith("@napi-rs/canvas")) {
      seen.push(args[0]);
      return "delegated";
    }
    return original.apply(this, args);
  };
  loader._load = spy;
  try {
    const mod = await import("./extractors/pdf-extractor.js");
    await expect(mod.pdfExtractor(options(sample()))).rejects.toThrow();
    expect(loader._load).toBe(spy);
    expect(seen).toEqual(["stub", "@napi-rs/canvas/other"]);
  } finally {
    loader._load = original;
    vi.doUnmock("pdfjs-dist/legacy/build/pdf.mjs");
    vi.resetModules();
  }
});

describe.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")("PDF worker", () => {
  const read = (data: Buffer, overrides: Partial<ExtractorInput> = {}) =>
    reader.read("pdf", signal(), async () => ({ ...options(data), ...overrides }));

  it("stops two active reads after real page progress, cancels the queue and reads again", async () => {
    expect(isWorkerFormat("pdf")).toBe(true);
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    let starts = 0;
    const pool = new DocumentExtraction({
      entry: () => starts === 2 ? undefined : `
        const port = require("node:worker_threads").parentPort;
        const post = port.postMessage.bind(port);
        port.postMessage = message => {
          post(message);
          if (message.excerpt) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
        };
        ${workerEntry(import.meta.url, "./document-worker")}
      `,
      onExcerpt() { if (++starts === 2) started(); },
    });
    const busy = new AbortController(), queued = new AbortController();
    const load = vi.fn(async () => options(sample()));
    try {
      const tasks = [1, 2].map(() => pool.read("pdf", busy.signal, load));
      const cancelled = Promise.all(tasks.map(task => expect(task).rejects.toMatchObject({ name: "AbortError" })));
      await ready;
      const third = pool.read("pdf", queued.signal, load);
      queued.abort();
      await expect(third).rejects.toMatchObject({ name: "AbortError" });
      expect(load).toHaveBeenCalledTimes(2);
      busy.abort();
      await cancelled;
      expect((await pool.read("pdf", signal(), load)).text).toContain("Last row");
    } finally { pool.shutdown(); }
  });

  it("never delegates the canvas request to Node even with the package installed", async () => {
    const pool = new DocumentExtraction({ entry: () => `
      const Module = require("node:module"), load = Module._load;
      let delegated = false;
      Module._load = function (id, ...args) {
        if (id === "@napi-rs/canvas") { delegated = true; throw Error("unexpected canvas load"); }
        return load.call(this, id, ...args);
      };
      const port = require("node:worker_threads").parentPort;
      const post = port.postMessage.bind(port);
      port.postMessage = message => {
        if (message.result && delegated) throw Error("missing canvas stub");
        post(message);
      };
      ${workerEntry(import.meta.url, "./document-worker")}
    ` });
    expect((await pool.read("pdf", signal(), async () => options(sample()))).text).toContain("First row");
  });

  it("keeps page ranges, separators and table layout", async () => {
    const data = sample();
    for (const opts of [{}, { pagesFrom: 2, pagesTo: 2, pageSeparators: false, includeTables: false }, { maxPages: 1 }]) {
      const expected = await pdfExtractor({ ...options(data), ...opts });
      expect(expected.text).toContain(opts.includeTables === false ? "Last row Second column" : "First row | Second column");
      expect(await read(data, opts)).toStrictEqual(expected);
    }
  });

  it("reports PDF errors without parser context and keeps readable pages", async () => {
    await expect(read(Buffer.alloc(0))).rejects.toThrow("The PDF file is empty");
    await expect(read(Buffer.from("private sentinel"))).rejects.toThrow(/^Invalid PDF structure\.$/);
    await expect(read(sample().subarray(0, 90))).rejects.toThrow("Invalid PDF structure.");
    await expect(read(Buffer.from(sample().toString().replace("/Root 1", "/Root 9")))).rejects.toThrow("Invalid Root reference.");
    const result = await read(sample(true));
    expect(result.pagesExtracted).toEqual([1]);
    expect(result.warnings).toEqual(["page 2: failed to extract (Page dictionary kid reference points to wrong type of object.)"]);
    const PDFDocument = (await import("pdfkit")).default;
    const settings = { autoFirstPage: true, userPassword: "test" };
    const locked = new PDFDocument(settings);
    locked.text("private sentinel").end();
    const chunks: Buffer[] = [];
    for await (const chunk of locked) chunks.push(chunk);
    await expect(read(Buffer.concat(chunks))).rejects.toThrow(/^No password given$/);
  });
});
