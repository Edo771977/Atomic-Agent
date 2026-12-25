import { mkdtemp, readFile, readdir, rmdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { workerEntry } from "../extraction-pool.js";
import { DocumentExtraction, isWorkerFormat } from "./document-extraction.js";
import { buildOsFsReadDocumentTool } from "./read-document.js";
import { createDocx } from "../office/docx-package.js";
import type { Extractor, ExtractorInput } from "./extractors/extractor-types.js";
import { buildCfb } from "./extractors/cfb-fixture.js";
import { docExtractor } from "./extractors/doc-extractor.js";
import { docxExtractor } from "./extractors/docx-extractor.js";
import { xlsxExtractor } from "./extractors/xlsx-extractor.js";
import { pptxExtractor } from "./extractors/pptx-extractor.js";
import { rtfExtractor } from "./extractors/rtf-extractor.js";
import { odtExtractor } from "./extractors/odt-extractor.js";
import { odsExtractor } from "./extractors/ods-extractor.js";
import { odpExtractor } from "./extractors/odp-extractor.js";

const office = {
  doc: docExtractor, docx: docxExtractor, xlsx: xlsxExtractor, pptx: pptxExtractor,
  rtf: rtfExtractor, odt: odtExtractor, ods: odsExtractor, odp: odpExtractor,
} satisfies Record<string, Extractor>;
type Format = keyof typeof office;
const formats = Object.keys(office) as Format[];

it.each(formats)("routes %s through the cancellable reader", format => {
  expect(isWorkerFormat(format)).toBe(true);
});
it("keeps plain text and PDF local", () => {
  expect(isWorkerFormat("plain")).toBe(false);
  expect(isWorkerFormat("pdf")).toBe(false);
});

const zip = (path: string, value: string) =>
  new JSZip().file(path, value).generateAsync({ type: "nodebuffer" });
const sample = (format: string) => new URL(`../test-fixtures/sample.${format}`, import.meta.url);

async function fixture(format: Format, n: number): Promise<Buffer> {
  const title = "Città " + n;
  if (format === "doc" && n < 2) {
    const body = Buffer.alloc(4096), table = Buffer.alloc(4096);
    body.writeUInt16LE(0xa5ec);
    body.writeUInt32LE(1024, 0x18);
    body.writeUInt32LE(title.length, 0x4c);
    body.write(title, 1024, "utf16le");
    table[0] = 2;
    table.writeUInt32LE(16, 1);
    table.writeUInt32LE(title.length, 9);
    table.writeUInt32LE(1024, 15);
    return buildCfb([{ name: "WordDocument", data: body }, { name: "0Table", data: table }]).buffer;
  }
  if (format === "doc" || format === "docx") {
    // word-extractor detects OOXML even when the extension says .doc.
    return createDocx([{ kind: "heading1", text: title }, { kind: "table", text: "", rows: [["A"], ["B"]] }]);
  }
  if (format === "xlsx") {
    const { default: Excel } = await import("exceljs");
    const book = new Excel.Workbook();
    book.addWorksheet("First").addRow([title]);
    book.addWorksheet("Second").addRow([
      new Date("2026-03-29T01:30:00+01:00"), { formula: "1+2", result: 3 }, { formula: "2+3" }, n,
    ]);
    return Buffer.from(await book.xlsx.writeBuffer());
  }
  if (format === "rtf") return Buffer.from(["{\\rtf1 caf\\'e9}", "{\\rtf1 \\u945?}", "{\\rtf1 \\'80 \\'xx}"][n]!, "latin1");
  const slides = [1, 2, 3, 4];
  if (format === "pptx") {
    const archive = new JSZip();
    for (const i of slides) archive.file(`ppt/slides/slide${i}.xml`, `<a:p><a:t>${title} slide ${i}</a:t></a:p>`);
    return archive.generateAsync({ type: "nodebuffer" });
  }
  const content = format === "odp"
    ? slides.map(i => `<draw:page><text:p>${title} slide ${i}</text:p></draw:page>`).join("")
    : format === "ods" ? ["First", "Second"].map(name =>
      `<table:table table:name="${name}"><table:table-row><table:table-cell office:date-value="2026-10-25T02:30:00+02:00"/>` +
      `<table:table-cell><text:p>${title} ${name}</text:p></table:table-cell></table:table-row></table:table>`).join("")
    : `<text:h>${title}</text:h><text:p>abc<text:span>123</text:span></text:p>`;
  return zip("content.xml", "<office:body>" + content + "</office:body>");
}

describe.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")("Office worker", () => {
  const reader = new DocumentExtraction();
  function read(format: Format, data: Buffer, options: Partial<ExtractorInput> = {}) {
    return reader.read(format, new AbortController().signal, async () => ({
      ...options, data: Buffer.from(data), sourcePath: "",
    }));
  }

  it.each(formats)("matches the entire %s result with defaults and explicit options", async format => {
    for (const [n, options] of [
      {}, { sheets: ["Second"], pagesFrom: 2, pagesTo: 3, pageSeparators: false, includeTables: false },
      { sheets: [2, 1, 7], pagesFrom: 2, maxPages: 1, pageSeparators: true, includeTables: true },
    ].entries()) {
      const data = await fixture(format, n);
      const expected = await office[format]({ data, sourcePath: "", ...options });
      expect(expected.text.length).toBeGreaterThan(0);
      expect(await read(format, data, options)).toStrictEqual(expected);
    }
  });

  it.each(["doc", "docx", "xlsx"] as const)("stops running and queued %s reads without spilling and reads again", async format => {
    const path = sample(format === "doc" ? "docx" : format);
    const dir = await mkdtemp(join(tmpdir(), "doc stop "));
    // Block at a deterministic point. For DOC, enter the actual parser and
    // check the input before signalling readiness. Termination skips finally.
    const wait = `
      require("node:worker_threads").parentPort.postMessage({ excerpt: "private" });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    `;
    const entry = format === "doc" ? `
      process.env.TEMP = process.env.TMP = process.env.TMPDIR = ${JSON.stringify(dir)};
      const prototype = require("word-extractor").prototype;
      const extract = prototype.extract;
      prototype.extract = function (data) {
        if (!Buffer.isBuffer(data)) throw Error("expected bytes");
        const result = extract.call(this, data);
        ${wait}
        return result;
      };
      ${workerEntry(import.meta.url, "./document-worker")}
    ` : wait;
    let resolve!: () => void;
    const ready = new Promise<void>(done => { resolve = done; });
    let starts = 0, running = 0;
    const extraction = new DocumentExtraction({
      entry: () => ++starts <= 2 ? entry : undefined,
      onExcerpt: () => { if (++running === 2) resolve(); },
    });
    const tool = buildOsFsReadDocumentTool({ extraction });
    const run = (signal: AbortSignal) => tool.run({ path: fileURLToPath(path), format }, {
      workingDir: process.cwd(), signal, sessionId: "test", stepIndex: 0,
    });
    const busy = new AbortController(), queued = new AbortController();
    try {
      const first = Promise.all([run(busy.signal), run(busy.signal)]);
      await Promise.race([ready, first.then(() => { throw new Error("worker bypassed"); })]);
      const load = vi.fn(async () => ({ data: await readFile(path), sourcePath: "" }));
      const third = extraction.read(format, queued.signal, load);
      queued.abort();
      await expect(third).rejects.toBe(queued.signal.reason);
      expect(load).not.toHaveBeenCalled();
      busy.abort();
      for (const result of await first) {
        expect(result).toMatchObject({ status: "error", summary: expect.stringMatching(/aborted/i) });
        expect(JSON.stringify(result)).not.toContain("private");
      }
      expect(await readdir(dir)).toEqual([]);
      const normal = await run(new AbortController().signal);
      expect(normal.status).toBe("ok");
      expect(normal.summary).toContain(format === "xlsx" ? "Revenue" : "Document Title");
    } finally { extraction.shutdown(); await rmdir(dir); }
  });

  it.each(["docx", "xlsx", "pptx", "odt", "ods", "odp"] as const)("keeps safe ZIP errors for %s", async format => {
    await expect(read(format, Buffer.alloc(0))).rejects.toThrow(/^End of data reached .*Corrupted zip/);
    await expect(read(format, Buffer.from("plain text"))).rejects.toThrow(/^Can't find end of central directory/);
    const data = await zip("PRIVATE/internal", "abc");
    const central = data.lastIndexOf("PK\x01\x02");
    await expect(read(format, data.subarray(0, central))).rejects.toThrow(/Corrupted zip|Corrupted ZIP/);
    data.writeUInt32LE(70 * 1024 * 1024, central + 24);
    await expect(read(format, data)).rejects.toThrow(/^Office package part exceeds the per-part size limit/);
    data.writeUInt16LE(1, central + 8);
    await expect(read(format, data)).rejects.toThrow(/^Encrypted zip are not supported$/);
  });

  it.each(["docx", "xlsx", "pptx"] as const)("identifies encrypted %s packages, not every OLE file", async format => {
    const encrypted = buildCfb([
      { name: "EncryptionInfo", data: Buffer.alloc(32) }, { name: "EncryptedPackage", data: Buffer.alloc(128) },
    ]);
    await expect(read(format, encrypted.buffer)).rejects.toThrow(/^Password-protected Office document/);
    await expect(read(format, await fixture("doc", 0))).rejects.toThrow(/^Can't find end of central directory/);
  });

  it("preserves empty workbook, absent slides and missing content warnings", async () => {
    const data = await zip("unrelated", "text");
    for (const format of ["xlsx", "pptx", "odt", "ods", "odp"] as const) {
      expect(await read(format, data)).toStrictEqual(await office[format]({ data, sourcePath: "" }));
    }
    await expect(read("doc", data)).rejects.toThrow(/^Invalid Open Office XML: missing content types$/);
  });

  it("reports missing parts, invalid text and malformed XML without parser context", async () => {
    await expect(read("doc", Buffer.from("text"))).rejects.toThrow(/^Unable to read this type of file$/);
    await expect(read("docx", await zip("missing", "x"))).rejects.toThrow(/^Could not find main document part/);
    await expect(read("rtf", Buffer.from("\\u99999999?"))).rejects.toThrow(/^Invalid code point 99999999$/);
    const bad = "<PRIVATE/node_modules/path";
    for (const format of ["odt", "ods", "odp"] as const) {
      await expect(read(format, await zip("content.xml", bad))).rejects.toThrow(/^Invalid XML at position 0\.$/);
    }
    const result = await read("pptx", await zip("ppt/slides/slide1.xml", bad));
    expect(result.warnings).toEqual(["slide 1: failed to parse (Invalid XML at position 0.)"]);
  });
});
