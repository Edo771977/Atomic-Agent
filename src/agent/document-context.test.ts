import { mkdtemp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOsFsArchiveReadEntryTool } from "../tools/os/archive/read-entry-tool.js";
import { resetConfigCache } from "../config/index.js";
import { executeStep } from "./step-executor.js";
import { createEmptySessionState } from "../session/session-state.js";
import { userTurn } from "../session/conversation-turn.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { buildOsFsReadDocumentTool } from "../tools/os/read-document/read-document.js";
import type { ReadDocumentOptions } from "../tools/os/read-document/read-document.js";
import { SlotManager } from "../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { fakeAnswer } from "../llm/provider/fake-provider.fixture.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import { buildPrompt } from "../prompt/build-prompt.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";

import { createFusionWorkerSession } from "../session/fusion-worker-session.js";

const secret = "document-boundary-private-value";
let dir: string;
function reader(options: ReadDocumentOptions = {}, session = createEmptySessionState({ id: "document", workingDir: dir }),
  registry = new ToolRegistry({ knownSecrets: () => [{ label: "fixture", value: secret, exact: true }] })) {
  if (!registry.has("os.fs.archive.read_entry")) registry.register(buildOsFsArchiveReadEntryTool());
  if (!registry.has("os.fs.read_document")) registry.register(buildOsFsReadDocumentTool(options));
  session.turns = [userTurn("read")];
  async function batch(path: string, selections: Record<string, unknown>[], mode: "local" | "cloud" = "local") {
    const ctx = { session, stepIndex: 0, signal: new AbortController().signal,
      toolDescriptors: DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [],
      capabilities: { platform: process.platform, arch: process.arch, browserChannel: "chrome" as const,
        workingDir: dir, hasClipboard: false, hasWmctrl: false, hasNotifications: false } };
    const modelMode = { mode, source: "provider" as const, providerId: mode, modelId: "test" };
    const { nextSession } = await executeStep(ctx, { registry, modelMode, slotManager: new SlotManager(1),
      grammar: "", profile: PLAIN_INSTRUCT_PROFILE, toolTransport: "native_tools", toolCallAdapter: null,
      supportsSlotAffinity: false, contextWindow: 200000, profileWindowApplies: false,
      llmComplete: async () => ({ ...fakeAnswer(mode), toolCalls: selections.map(args => ({
        function: { name: args.entry ? "os__fs__archive__read_entry" : "os__fs__read_document", arguments: JSON.stringify({ path, ...args }) },
      })) }) });
    const prompt = buildPrompt({ ...ctx, session: nextSession, modelMode, toolTransport: "native_tools",
      suppressReasoningPrefill: true, contextWindow: 200000 });
    const messages = buildOpenAiChatBody({ prompt: prompt.text, messages: prompt.messages,
      tools: [{ type: "function", function: { name: "read" } }] }, "model", false).messages as { role: string; content: string }[];
    session = nextSession;
    const wire = JSON.stringify([messages, nextSession]);
    expect(wire.includes(secret.slice(0, 12))).toBe(false);
    expect(wire.includes(secret.slice(-12))).toBe(false);
    const bodies = messages.filter(m => m.role === "tool").slice(-selections.length).map(m => m.content);
    expect(bodies).toHaveLength(selections.length);
    return bodies;
  }
  async function single(path: string, args: Record<string, unknown> = {}, mode: "local" | "cloud" = "local") {
    return (await batch(path, [args], mode))[0]!;
  }
  return Object.assign(single, { batch });
}

function message(path: string, args: Record<string, unknown> = {}, mode: "local" | "cloud" = "local",
  options: ReadDocumentOptions = {}) {
  return reader(options)(path, args, mode);
}

const hardStop = "\n… [truncated] The original document continues. This reader cannot extract more text. (truncated)";

async function alternate(path: string, selections: Record<string, unknown>[], expected: string[], together: boolean) {
  const run = reader();
  const joined = expected.map(() => "");
  let pending = selections.map((args, index) => ({ args, index }));
  for (let step = 0; pending.length && step < 20; step++) {
    const batch = pending.splice(0, together ? pending.length : 1);
    const bodies = await run.batch(path, batch.map(s => s.args));
    for (const [i, { args, index }] of batch.entries()) {
      const body = bodies[i]!;
      expect(body.length).toBeLessThanOrEqual(8000);
      expect(body).not.toMatch(/unverified|restart/i);
      const hint = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(body);
      const part = hint ? body.slice(0, hint.index) : body;
      expect(part.length).toBeGreaterThan(0);
      expect(part).not.toMatch(/\[redacted:[^\]]*$/);
      joined[index] += part;
      if (!args.offset) expect(hint !== null).toBe(true);
      if (hint) {
        const call = JSON.parse(hint[1]!);
        expect(call).toMatchObject({ tool: "os.fs.read_document", args: {
          ...selections[index], path, offset: Array.from(joined[index]!).length,
        } });
        pending.push({ args: call.args, index });
      }
    }
  }
  expect(pending).toEqual([]);
  expect(joined).toEqual(expected);
}

async function reconstruct(path: string, expected: string, options: ReadDocumentOptions = {}, args: Record<string, unknown> = {}, ending = "") {
  const run = reader(options);
  let joined = "";
  const start = performance.now();
  for (let i = 1; i <= 300; i++) {
    const body = await run(path, args);
    expect(body.length).toBeLessThanOrEqual(8000);
    const hint = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(body);
    if (!hint) expect(body.endsWith(ending)).toBe(true);
    const chunk = hint ? body.slice(0, hint.index) : body.slice(0, body.length - ending.length);
    expect(chunk.length).toBeGreaterThan(0);
    expect(chunk).not.toMatch(/[\uD800-\uDFFF]/u);
    expect(chunk).not.toMatch(/\[redacted:[^\]]*$/);
    expect(expected.startsWith(chunk, joined.length)).toBe(true);
    joined += chunk;
    if (!hint) {
      expect(joined === expected).toBe(true);
      return { parts: i, ms: Math.round(performance.now() - start) };
    }
    const call = JSON.parse(hint[1]!);
    expect(call.tool).toBe("os.fs.read_document");
    expect(call.args).toMatchObject({ ...args, path, offset: Array.from(joined).length });
    args = call.args;
  }
  throw new Error("Document did not end");
}

describe.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")("document text on the wire", () => {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "document test "));
    await mkdir(join(dir, "nested folder"));
  });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it.each([3000, 9000])("keeps the first of %i archive lines and gives an approved way forward", async count => {
    const Zip = (await import("jszip")).default;
    const zip = new Zip();
    const path = "nested folder/data.zip";
    const entry = "data.txt";
    const text = Array.from({ length: count }, (_, i) => "Line " + (i + 1)).join("\n");
    zip.file(entry, text);
    zip.file("secret.txt", "a".repeat(90) + secret + "tail");
    zip.file("small.txt", "complete");
    await writeFile(join(dir, path), await zip.generateAsync({ type: "nodebuffer" }));
    const run = reader();
    expect(await run(path, { entry }, "cloud")).toBe(text);
    expect(await run(path, { entry: "small.txt" })).toBe("complete");
    const local = await run(path, { entry });
    expect(local.startsWith("Line 1\nLine 2\n")).toBe(true);
    expect(local.length).toBeLessThanOrEqual(8000);
    expect(local.slice(-220)).toMatch(/truncated.*approval.*os\.fs\.archive\.extract.*os\.fs\.read/);
    expect(await run(path, { entry: "secret.txt", maxBytes: 105 })).toContain("os.fs.archive.extract");
    vi.stubEnv("ATOMIC_AGENT_BATCH_TOOL_RESULT_CHAR_CAP", "4000");
    resetConfigCache();
    try {
      const both = await run.batch(path, [{ entry }, { entry }]);
      for (const body of both) {
        expect(body.startsWith("Line 1\n")).toBe(true);
        expect(body.length).toBeLessThanOrEqual(2000);
        expect(body.slice(-220)).toContain("os.fs.archive.extract");
      }
    } finally { vi.unstubAllEnvs(); resetConfigCache(); }
  });

  it("starts at the first of 7600 paragraphs and warns when cloud extraction ends early", async () => {
    const path = "nested folder/long page.html";
    const html = Array.from({ length: 7600 }, (_, i) => "<p>P" + (i + 1) + " <b>text</b> " + "x".repeat(54) + "</p>").join("");
    await writeFile(join(dir, path), html);
    const local = await message(path);
    const cloud = await message(path, {}, "cloud");
    const expected = Array.from({ length: 7600 }, (_, i) => "P" + (i + 1) + " text " + "x".repeat(54)).join("\n");
    expect(cloud === expected.slice(0, 393216) + hardStop).toBe(true);
    expect(local.startsWith("P1 text")).toBe(true);
    expect(local.length).toBeLessThanOrEqual(8000);
    expect(local.slice(-180)).toMatch(/truncated/i);
    expect(local).not.toContain("pagesFrom");
    await reconstruct(path, expected.slice(0, 393216), {}, {}, hardStop);
  }, 30_000);

  it.each([true, false])("reassembles two 600-row sheets, batched=%s", async together => {
    const path = "book.xlsx";
    const Excel = (await import("exceljs")).default;
    const book = new Excel.Workbook();
    const names = ["Entrate", "Uscite"];
    const expected = names.map(name => {
      const sheet = book.addWorksheet(name);
      const rows = Array.from({ length: 600 }, (_, i) => name + i + " " + "x".repeat(12));
      rows[0] = "a".repeat(7830) + secret + "b".repeat(150);
      for (const row of rows) sheet.addRow([row]);
      return ("## Sheet: " + name + "\n\n" + rows.join("\n")).replace(secret, "[redacted:fixture]");
    });
    await book.xlsx.writeFile(join(dir, path));
    await alternate(path, names.map(name => ({ sheets: [name] })), expected, together);
  }, 30_000);

  it.each([true, false])("reassembles two five-page PDF selections, batched=%s", async together => {
    const path = "groups.pdf";
    const PDFDocument = (await import("pdfkit")).default;
    const pdf = new PDFDocument({ autoFirstPage: false });
    const pages = Array.from({ length: 10 }, (_, i) => {
      const text = "P" + (i + 1) + " " + "abc ".repeat(480) + "end";
      pdf.addPage().fontSize(0.35).text(text);
      return "--- page " + (i + 1) + " ---\n" + text;
    });
    pdf.end();
    const chunks: Buffer[] = [];
    for await (const chunk of pdf) chunks.push(chunk);
    await writeFile(join(dir, path), Buffer.concat(chunks));
    await alternate(path, [1, 6].map(pagesFrom => ({ pagesFrom, pagesTo: pagesFrom + 4 })),
      [pages.slice(0, 5).join("\n\n"), pages.slice(5).join("\n\n")], together);
  }, 30_000);

  it("evicts only the oldest of 17 selections", async () => {
    await writeFile(join(dir, "versions.txt"), "hello");
    const run = reader();
    for (let pagesFrom = 1; pagesFrom <= 17; pagesFrom++) await run("versions.txt", { pagesFrom });
    expect(await run("versions.txt", { pagesFrom: 2, offset: 1 })).toBe("ello");
    expect(await run("versions.txt", { pagesFrom: 1, offset: 1 })).toMatch(/unverified.*ello/is);
  });

  it.each(["content", "replacement", "mask"])("keeps earlier evidence across a %s change", async change => {
    const path = "versions.txt";
    const file = join(dir, path);
    let label = "fixture";
    const run = reader({}, undefined, new ToolRegistry({ knownSecrets: () => [{ label, value: secret, exact: true }] }));
    await writeFile(file, "hello");
    await run.batch(path, [{ pagesFrom: 1 }, { pagesFrom: 2 }]);
    if (change === "mask") label = "different";
    if (change === "content") await writeFile(file, "hallo");
    if (change === "replacement") {
      await rename(file, file + ".old");
      await writeFile(file, "hello");
    }
    await run(path, { pagesFrom: 3 });
    for (const pagesFrom of [1, 2]) expect(await run(path, { pagesFrom, offset: 1 })).toMatch(/changed.*restart/i);
    expect(await run(path, { pagesFrom: 3, offset: 1 })).toBe(change === "content" ? "allo" : "ello");
    expect(await run(path, { pagesFrom: 4, offset: 1 })).toMatch(/unverified/i);
  });

  it("distinguishes an HTML extraction cut from omitted formatting even beyond the end", async () => {
    const path = "limit.html";
    await writeFile(join(dir, path), Array.from({ length: 20000 }, (_, i) =>
      "<p>P" + i + " " + "x".repeat(44) + "</p>").join(""));
    const run = reader();
    const cloud = await run(path, {}, "cloud");
    expect(cloud).toHaveLength(393216 + hardStop.length);
    expect(cloud.endsWith(hardStop)).toBe(true);
    expect(await run(path, { offset: 400000 }, "cloud")).toBe(hardStop);
    expect(await run(path, { offset: 393200 })).toBe(cloud.slice(393200));
    expect(await run(path, { offset: 400000 })).toMatch(/original document continues.*cannot extract/i);
    await writeFile(join(dir, path), "<div>".repeat(500) + "visible" + "</div>".repeat(500));
    expect(await run(path)).toBe("visible");
    expect(await run(path, {}, "cloud")).toBe("visible");
  }, 30_000);

  it("offers a working larger maxBytes call only after the last visible byte", async () => {
    const path = "limit.html";
    const text = "abc ".repeat(5600).trim();
    await writeFile(join(dir, path), "<p>" + text + "</p>");
    const run = reader();
    let args = { maxBytes: 20000, offset: 0 };
    let joined = "";
    for (let i = 0; i < 3; i++) {
      const body = await run(path, args);
      const hint = /\n… \[truncated\] (?:Increase maxBytes and restart\. )?(\{.*\}) \(truncated\)$/.exec(body);
      expect(hint !== null).toBe(true);
      joined += body.slice(0, hint!.index);
      const call = JSON.parse(hint![1]!);
      expect(call).toMatchObject({ tool: "os.fs.read_document", args: { path, format: "html" } });
      args = call.args;
      if (i < 2) expect(args).toMatchObject({ maxBytes: 20000, offset: joined.length });
      else expect(body).toContain("Increase maxBytes");
    }
    expect(joined).toBe(text.slice(0, 20000));
    expect(args.maxBytes).toBeGreaterThan(20000);
    expect(args.offset).toBe(0);
    await reconstruct(path, text, {}, args);
    expect(await run(path, { maxBytes: 20000, offset: 30000 })).toContain("Increase maxBytes");
  }, 30_000);

  it.each(["ods", "odp"])("reports omitted %s text even past the extracted end", async format => {
    const Zip = (await import("jszip")).default;
    const zip = new Zip();
    const xml = format === "ods"
      ? '<table:table><table:table-row table:number-rows-repeated="1001"><table:table-cell><text:p>X</text:p></table:table-cell></table:table-row></table:table>'
      : "<draw:page><text:p>" + "x".repeat(100001) + "</text:p></draw:page>";
    zip.file("content.xml", xml);
    const path = "limit." + format;
    await writeFile(join(dir, path), await zip.generateAsync({ type: "nodebuffer" }));
    const run = reader();
    const delivered = await run(path, {}, "cloud");
    expect(delivered.endsWith(hardStop)).toBe(true);
    const full = delivered.slice(0, -hardStop.length);
    expect(full.length).toBeGreaterThan(1000);
    expect(await run(path, { offset: full.length - 4 })).toBe(full.slice(-4) + hardStop);
    expect(await run(path, { offset: full.length })).toMatch(/original document continues/i);
  });

  it("retries a byte-limited MIME body from the beginning", async () => {
    await writeFile(join(dir, "mail.eml"), "Subject: test\n\n" + "x".repeat(200));
    const run = reader();
    const body = await run("mail.eml", { maxBytes: 120 });
    expect(body).toContain("Increase maxBytes");
    const { args } = JSON.parse(/(\{.*\}) \(truncated\)$/.exec(body)![1]!);
    expect(args.offset).toBe(0);
    expect(await run("mail.eml", args)).toContain("x".repeat(200));
  });

  it("follows only the ranges actually shown on a 200-page PDF", async () => {
    const path = "long.pdf";
    const PDFDocument = (await import("pdfkit")).default;
    const pdf = new PDFDocument({ autoFirstPage: false });
    for (let i = 1; i <= 200; i++) pdf.addPage().fontSize(5).text("Start" + i + " " + "abc ".repeat(45) + "End" + i);
    pdf.end();
    const chunks: Buffer[] = [];
    for await (const chunk of pdf) chunks.push(chunk);
    await writeFile(join(dir, path), Buffer.concat(chunks));
    const expected = Array.from({ length: 200 }, (_, i) =>
      "--- page " + (i + 1) + " ---\nStart" + (i + 1) + " " + "abc ".repeat(45) + "End" + (i + 1)).join("\n\n");
    expect(await message(path, { maxPages: 200 }, "cloud") === expected).toBe(true);
    await reconstruct(path, expected, {}, { maxPages: 200 });
    const seen: number[] = [];
    let args: Record<string, number> = {};
    const run = reader();
    let joined = "";
    for (let i = 0; i < 12; i++) {
      const body = await run(path, args);
      expect(body.length).toBeLessThanOrEqual(8000);
      const hint = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(body);
      joined += hint ? body.slice(0, hint.index) : body;
      if (!hint) break;
      const next = JSON.parse(hint[1]!).args;
      expect(next.path).toBe(path);
      if (next.pagesFrom !== args.pagesFrom) {
        expect(next.pagesFrom).toBe(Array.from(joined.matchAll(/End(\d+)/g)).length + 1);
        joined += "\n\n";
      }
      args = next;
    }
    expect(joined === expected).toBe(true);
    seen.push(...Array.from(joined.matchAll(/End(\d+)/g), m => Number(m[1])));
    expect(seen).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
  }, 30_000);

  it("preserves short output and masks secrets across the cut", async () => {
    await writeFile(join(dir, "file.docx"), "");
    const read = (text: string, mode: "local" | "cloud", args = {}) => message("file.docx", args, mode,
      { extractors: { docx: async () => ({ format: "docx", text, warnings: [] }) } });
    const short = "First\r\n\r\nLast\n";
    expect(await read(short, "local")).toBe("First\nLast");
    expect(await read(short, "cloud")).toBe(short);
    const atRender = "a".repeat(7785) + secret + "b".repeat(500);
    expect((await read(atRender, "local")).slice(-160)).toMatch(/truncated/i);
    const text = "a".repeat(7985) + secret + "b".repeat(500);
    expect((await read(text, "local")).slice(-160)).toMatch(/truncated/i);
    expect(await read(text, "cloud")).toBe("a".repeat(7985) + "[redacted:fixture]" + "b".repeat(500));
    expect((await read(text, "local", { maxBytes: 8000 })).slice(-160)).toMatch(/truncated/i);
    const bounded = await read(secret + "a".repeat(100) + "OUTSIDE", "local", { maxBytes: secret.length + 100 });
    expect(bounded).not.toContain("OUTSIDE");
  });

  it("joins long lines, blank lines, Unicode and repeated secrets on the wire", async () => {
    const path = "nested folder/file.txt";
    const text = ("字🙂".repeat(2620) + secret).repeat(4);
    await writeFile(join(dir, path), text);
    await reconstruct(path, text.replaceAll(secret, "[redacted:fixture]"));
    const long = ("α\r\n\r\n" + "語".repeat(30100) + "\n").repeat(2);
    for (const format of ["pdf", "docx", "xlsx", "rtf", "odt", "doc"] as const) {
      await reconstruct(path, long, { extractors: { [format]: async () => ({ format, text: long, warnings: [] }) } },
        { format, pagesFrom: 2, pagesTo: 3, sheets: ["one", 3], includeTables: false, pageSeparators: false });
    }
  }, 30_000);

  it("checks source identity, options, fresh sessions, deletion and arbitrary positions", async () => {
    const path = "version.txt";
    const file = join(dir, path);
    await writeFile(file, "🙂café" + secret + "tail");
    const run = reader();
    for (const offset of [-1, 0.1, "wrong"]) expect(await run(path, { offset })).toMatch(/offset.*integer/i);
    expect(await run(path, { offset: 1 })).toMatch(/unverified.*café/is);
    expect(await run(path, { offset: 7 })).toMatch(/redacted:fixture\]tail/);
    expect(await run(path, { offset: 100 })).toMatch(/end.*27/i);
    expect(await run(path, { offset: 1, pagesFrom: 2 })).toMatch(/unverified.*café/is);
    await writeFile(file, "🙂cafè" + secret + "tail");
    expect(await run(path, { offset: 1 })).toMatch(/changed.*restart/i);
    expect(await run(path)).toContain("cafè");
    await rename(file, file + ".old");
    await writeFile(file, "🙂cafè" + secret + "tail");
    expect(await run(path, { offset: 1 })).toMatch(/changed.*restart/i);
    await rm(file);
    expect(await run(path, { offset: 1 })).toMatch(/restart/i);
  });

  it("rechecks masks, hides warning secrets and loses only volatile evidence on reload", async () => {
    const path = "part.txt";
    await writeFile(join(dir, path), "test");
    let label = "fixture";
    const registry = new ToolRegistry({ knownSecrets: () => [{ label, value: secret, exact: true }] });
    const options: ReadDocumentOptions = { extractors: { plain: async () => ({
      text: "prefix " + secret + " tail", warnings: [secret], format: "plain",
    }) } };
    const session = createEmptySessionState({ id: "private", workingDir: dir });
    const run = reader(options, session, registry);
    expect(await run(path)).toBe("prefix [redacted:fixture] tail");
    label = "changed";
    expect(await run(path, { offset: 2 })).toMatch(/changed.*restart/i);
    expect(await run(path)).toBe("prefix [redacted:changed] tail");
    const fresh = reader(options, JSON.parse(JSON.stringify(session)), registry);
    expect(await fresh(path, { offset: 2 })).toMatch(/unverified.*efix \[redacted:changed\] tail/is);
  });

  it("isolates three live Fusion workers sharing a registry", async () => {
    const registry = new ToolRegistry();
    await writeFile(join(dir, "shared.txt"), "🙂abcdef");
    await Promise.all([1, 2, 3].map(async pagesFrom => {
      const session = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "p", taskId: String(pagesFrom) } });
      const run = reader({}, session, registry);
      expect(await run("shared.txt", { pagesFrom })).toBe("🙂abcdef");
      expect(await run("shared.txt", { pagesFrom, offset: pagesFrom })).toBe("abcdef".slice(pagesFrom - 1));
    }));
  });
});
