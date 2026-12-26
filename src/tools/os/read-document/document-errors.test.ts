import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildOsFsReadDocumentTool } from "./read-document.js";
import { parseXmlRaw } from "./extractors/zip-xml-helpers.js";

// AES-encrypted chapter.txt, generated with bsdtar --options zip:encryption=aes256.
const encrypted = Buffer.from(
  "UEsDBBQACQBjABYCmV0AAAAAAAAAAAAAAAALACsAY2hhcHRlci50eHR1eAsAAQQAAAAABAAAAAABmQcAAgBBRQMIAFVUDQAH3act" +
  "a92nLWvdpy1rB3uQwWMJExeKXm3DD6gasBuztHVHANDietIxCym7y27aVwS1X/8VUEsHCAAAAAAnAAAACQAAAFBLAQIUAxQACQ" +
  "BjABYCmV0AAAAAJwAAAAkAAAALACMAAAAAAAAAAAC2gQAAAABjaGFwdGVyLnR4dHV4CwABBAAAAAAEAAAAAAGZBwACAEFFAwgAVV" +
  "QFAAHdpy1rUEsFBgAAAAABAAEAXAAAAIsAAAAAAA==", "base64");

function zip(name: string, data: Buffer | string) {
  return new JSZip().file(name, data).generateAsync({
    type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 1 },
  });
}

describe.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")("document reader errors", () => {
  let workingDir: string;
  beforeAll(async () => { workingDir = await mkdtemp(join(tmpdir(), "document-errors-")); });
  afterAll(async () => { await rm(workingDir, { recursive: true, force: true }); });

  async function read(data: Buffer | string, path = "book.epub") {
    await writeFile(join(workingDir, path), data);
    return buildOsFsReadDocumentTool().run({ path }, {
      workingDir, signal: new AbortController().signal, sessionId: "test", stepIndex: 0,
    });
  }

  it("rejects text renamed to epub", async () => {
    await expect(read("this isn't a ZIP")).rejects.toThrow("Can't find end of central directory");
  });

  it("rejects an empty epub", async () => {
    await expect(read("")).rejects.toThrow(/^End of data reached .*Corrupted zip \?$/);
  });

  it("rejects encrypted archives", async () => {
    await expect(read(encrypted)).rejects.toThrow(/^Encrypted zip are not supported$/);
  });

  it("reports the per-part limit on a compressed 70 MiB part", async () => {
    const data = await zip("big.txt", Buffer.alloc(70 * 1024 * 1024));
    await expect(read(data)).rejects.toThrow(/^Office package part "big.txt" exceeds the per-part size limit \(67108864 bytes\)$/);
  });

  it.each([
    [257 * 1024 * 1024, /uncompressed size limit \(268435456 bytes\)/],
    [0x80000000, /invalid ZIP size information/],
    [9, /does not match its uncompressed size/],
    [70 * 1024 * 1024, /per-part size limit/],
  ] as const)("checks ZIP sizes and bounds untrusted names (declared %i)", async (size, diagnostic) => {
    const data = await zip("part\n\r\u001b\u0085\u202e" + "x".repeat(500) + "TAIL", "abc");
    data.writeUInt32LE(size, data.indexOf("PK\x01\x02") + 24);
    const error = await read(data).then(() => undefined, (e: Error) => e.message);
    expect(error).toMatch(diagnostic);
    expect(error).not.toMatch(/TAIL|[\p{Cc}\p{Cf}]|\\[nru]|pagesFrom|interrupted/u);
    expect(error!.length).toBeLessThan(256);
  });

  it("does not relay unexpected parser diagnostics or document text", async () => {
    const opf = "<SENTINEL/node_modules/internal";
    expect(() => parseXmlRaw(opf)).toThrow(/SENTINEL/);
    await expect(read(await zip("book.opf", opf))).rejects.toThrow(/^The document could not be read\.$/);
  });

  it.each([
    ["html", ["no visible text in the HTML body"], {}],
    ["eml", [], {}],
    ["mbox", ['no messages found (expected lines starting with "From ")'], { pageCount: 0, pagesExtracted: [] }],
    ["epub", ["no OPF package file found (not an EPUB?)"], { pageCount: 0 }],
  ] as const)("preserves empty %s results and warnings", async (format, warnings, extra) => {
    const path = "empty." + format;
    expect(await read(format === "epub" ? await zip("note.txt", "x") : "", path)).toEqual({
      tool: "os.fs.read_document", status: "ok", summary: "", truncated: false,
      details: { path: join(workingDir, path), format, warnings, truncated: false, offset: 0, ...extra },
    });
  });
});
