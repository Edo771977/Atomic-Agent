import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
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

const secret = "document-boundary-private-value";
let dir: string;
async function message(path: string, args: Record<string, unknown> = {}, mode: "local" | "cloud" = "local",
  options: ReadDocumentOptions = {}) {
  const registry = new ToolRegistry({ knownSecrets: () => [{ label: "fixture", value: secret, exact: true }] });
  registry.register(buildOsFsReadDocumentTool(options));
  const session = createEmptySessionState({ id: "document", workingDir: dir });
  session.turns = [userTurn("read")];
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
  const body = messages.find(m => m.role === "tool")!.content;
  expect(JSON.stringify([messages, nextSession]).includes(secret.slice(0, 12))).toBe(false);
  return body;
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
    const seen: number[] = [];
    let args: Record<string, number> = {};
    for (let i = 0; i < 12; i++) {
      const body = await message(path, args);
      expect(body.startsWith("--- page " + (seen.length + 1) + " ---")).toBe(true);
      expect(body.length).toBeLessThanOrEqual(8000);
      seen.push(...Array.from(body.matchAll(/End(\d+)/g), m => Number(m[1])));
      if (seen.length === 200) break;
      expect(body.slice(-180)).toMatch(/truncated/i);
      const next = /pagesFrom: (\d+), pagesTo: (\d+)/.exec(body);
      expect(Number(next?.[1])).toBe(seen.length + 1);
      args = { pagesFrom: Number(next![1]), pagesTo: Number(next![2]) };
    }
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
});
