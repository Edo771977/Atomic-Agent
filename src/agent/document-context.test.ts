import { mkdtemp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
  if (!registry.has("os.fs.read_document")) registry.register(buildOsFsReadDocumentTool(options));
  session.turns = [userTurn("read")];
  return async function message(path: string, args: Record<string, unknown> = {}, mode: "local" | "cloud" = "local") {
    const ctx = { session, stepIndex: 0, signal: new AbortController().signal,
      toolDescriptors: DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [],
      capabilities: { platform: process.platform, arch: process.arch, browserChannel: "chrome" as const,
        workingDir: dir, hasClipboard: false, hasWmctrl: false, hasNotifications: false } };
    const modelMode = { mode, source: "provider" as const, providerId: mode, modelId: "test" };
    const { nextSession } = await executeStep(ctx, { registry, modelMode, slotManager: new SlotManager(1),
      grammar: "", profile: PLAIN_INSTRUCT_PROFILE, toolTransport: "native_tools", toolCallAdapter: null,
      supportsSlotAffinity: false, contextWindow: 200000, profileWindowApplies: false,
      llmComplete: async () => ({ ...fakeAnswer(mode), toolCalls: [
        { function: { name: "os__fs__read_document", arguments: JSON.stringify({ path, ...args }) } },
      ] }) });
    const prompt = buildPrompt({ ...ctx, session: nextSession, modelMode, toolTransport: "native_tools",
      suppressReasoningPrefill: true, contextWindow: 200000 });
    const messages = buildOpenAiChatBody({ prompt: prompt.text, messages: prompt.messages,
      tools: [{ type: "function", function: { name: "read" } }] }, "model", false).messages as { role: string; content: string }[];
    session = nextSession;
    const body = messages.slice().reverse().find(m => m.role === "tool")!.content;
    expect(JSON.stringify([messages, nextSession]).includes(secret.slice(0, 12))).toBe(false);
    return body;
  };
}

function message(path: string, args: Record<string, unknown> = {}, mode: "local" | "cloud" = "local",
  options: ReadDocumentOptions = {}) {
  return reader(options)(path, args, mode);
}

async function reconstruct(path: string, expected: string, options: ReadDocumentOptions = {}, args: Record<string, unknown> = {}) {
  const run = reader(options);
  let joined = "";
  const start = performance.now();
  for (let i = 1; i <= 300; i++) {
    const body = await run(path, args);
    expect(body.length).toBeLessThanOrEqual(8000);
    const hint = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(body);
    const chunk = hint ? body.slice(0, hint.index) : body;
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

  it("starts at the first of 7600 paragraphs and leaves cloud output intact", async () => {
    const path = "nested folder/long page.html";
    const html = Array.from({ length: 7600 }, (_, i) => "<p>P" + (i + 1) + " <b>text</b> " + "x".repeat(54) + "</p>").join("");
    await writeFile(join(dir, path), html);
    const local = await message(path);
    const cloud = await message(path, {}, "cloud");
    const expected = Array.from({ length: 7600 }, (_, i) => "P" + (i + 1) + " text " + "x".repeat(54)).join("\n");
    expect(cloud === expected.slice(0, 393216)).toBe(true);
    expect(local.startsWith("P1 text")).toBe(true);
    expect(local.length).toBeLessThanOrEqual(8000);
    expect(local.slice(-180)).toMatch(/truncated/i);
    expect(local).not.toContain("pagesFrom");
    await reconstruct(path, cloud);
  }, 30_000);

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
    expect(await run(path, { offset: 1, pagesFrom: 2 })).toMatch(/changed.*restart/i);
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
