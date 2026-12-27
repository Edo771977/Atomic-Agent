import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executeStep } from "./step-executor.js";
import { createEmptySessionState } from "../session/session-state.js";
import { userTurn } from "../session/conversation-turn.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { buildOsFsReadDocumentTool } from "../tools/os/read-document/read-document.js";
import { SlotManager } from "../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { fakeAnswer } from "../llm/provider/fake-provider.fixture.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import { buildPrompt } from "../prompt/build-prompt.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";
import { osFsReadTool } from "../tools/os/fs/fs-read.js";
import { buildOsFsEditTool } from "../tools/os/fs/fs-edit.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import { ToolOutputSpill } from "../tools/tool-output-spill.js";
import { compressToolResult } from "../compressor/result-compressor.js";
import { ToolLoopTracker } from "./loop-detector.js";
import { resetConfigCache } from "../config/index.js";

const secret = "sentinel-boundary-sensitive-value";
let dir: string;
const path = "nested folder/file name.ts";
type Args = Record<string, unknown>;
type Call = { tool: string; args: Args };
const read = (args: Args = {}): Call => ({ tool: "os.fs.read", args: { path, ...args } });
const hint = /\n… \[truncated\] (\{.*\})(?: \(truncated\))?$/;

function reader(mode: "local" | "cloud" = "local") {
  let session = createEmptySessionState({ id: "read-test", workingDir: dir });
  session.turns = [userTurn("read and edit file name.ts")];
  const registry = new ToolRegistry({ knownSecrets: () => [{ label: "fixture", value: secret, exact: true }] });
  const approvals = new ApprovalGate({ emit: req => approvals.resolve({ approvalId: req.approvalId, approved: true }) });
  registry.register(osFsReadTool);
  registry.register(buildOsFsReadDocumentTool());
  registry.register(buildOsFsEditTool({ approvals, approvalRequired: true }));
  const tracker = new ToolLoopTracker();
  return async (...calls: Call[]) => {
    const ctx = { session, stepIndex: session.stepCount, signal: new AbortController().signal,
      toolDescriptors: DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [],
      capabilities: { platform: process.platform, arch: process.arch, browserChannel: "chrome" as const,
        workingDir: dir, hasClipboard: false, hasWmctrl: false, hasNotifications: false } };
    const modelMode = { mode, source: "provider" as const, providerId: mode, modelId: "test" };
    const result = await executeStep(ctx, { registry, tracker, modelMode, slotManager: new SlotManager(1),
      grammar: "", profile: PLAIN_INSTRUCT_PROFILE, toolTransport: "native_tools", toolCallAdapter: null,
      supportsSlotAffinity: false, contextWindow: 200000, profileWindowApplies: false,
      llmComplete: async () => ({ ...fakeAnswer(mode), toolCalls: calls.map(({ tool, args }) => ({
        function: { name: tool.replaceAll(".", "__"), arguments: JSON.stringify(args) },
      })) }) });
    session = result.nextSession;
    const prompt = buildPrompt({ ...ctx, session, modelMode, toolTransport: "native_tools",
      suppressReasoningPrefill: true, contextWindow: 200000 });
    const messages = buildOpenAiChatBody({ prompt: prompt.text, messages: prompt.messages,
      tools: [{ type: "function", function: { name: "read" } }] }, "model", false).messages as { role: string; content: string }[];
    const wire = JSON.stringify([messages, result]);
    for (const fragment of [secret.slice(0, 10), secret.slice(-11)]) expect(wire.includes(fragment)).toBe(false);
    const bodies = messages.filter(m => m.role === "tool").slice(-calls.length).map(m => m.content);
    expect(bodies).toHaveLength(calls.length);
    return { bodies, ...result };
  };
}

function rows(count: number, width: number, blank = false) {
  return Array.from({ length: count }, (_, i) =>
    blank && i % 3 === 1 ? "" : ("row " + (i + 1)).padEnd(width, ".")).join("\n");
}

async function follow(source: string, cloud = false, numbered = false, file = path) {
  const run = reader(cloud ? "cloud" : "local");
  let call = read({ path: file, ...(numbered && { lineNumbers: true }) });
  const lines = source.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  let seen = 0;
  for (let round = 1; round <= 40; round++) {
    const { bodies, loopSignals, toolResults } = await run(call);
    const body = bodies[0]!;
    if (!cloud) expect(body.length).toBeLessThanOrEqual(8000);
    expect(loopSignals?.some(s => s.detector === "read_repeat")).toBeFalsy();
    const match = hint.exec(body);
    const part = match ? body.slice(0, match.index) : body;
    const shown = part.split("\n");
    const expected = lines.slice(seen, seen + shown.length).map((line, i) =>
      numbered ? String(seen + i + 1).padStart(6) + "|" + line : line);
    expect(shown[0]).toBe(expected[0]);
    expect(shown).toEqual(expected);
    const startLine = seen + 1;
    seen += shown.length;
    expect(toolResults[0]!.details.readCoverage).toMatchObject({ startLine, endLine: seen });
    if (!match) {
      expect(seen).toBe(lines.length);
      return;
    }
    call = JSON.parse(match[1]!);
    expect(call).toMatchObject({ tool: "os.fs.read", args: { path: file, offset: seen + 1, ...(numbered && { lineNumbers: true }) } });
  }
  throw new Error("Missing end");
}

describe.runIf(process.env.ATOMIC_AGENT_READ_TEST === "1")("file pages delivered by executeStep", () => {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "read test "));
    await mkdir(join(dir, "nested folder"));
    vi.stubEnv("ATOMIC_AGENT_BATCH_TOOL_RESULT_CHAR_CAP", "8000");
    resetConfigCache();
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    resetConfigCache();
    await rm(dir, { recursive: true, force: true });
  });
  it.each(["code", "numbered", "short", "blanks", "long", "cloud code", "cloud long"])("follows %s", async name => {
    const source = name.endsWith("long") ? rows(400, 215) : name === "blanks" ? rows(1200, 31, true) :
      name === "short" ? rows(3000, 15) : (await readFile("src/agent/agent-loop.ts", "utf8")).trimEnd();
    await writeFile(join(dir, path), source);
    await follow(source, name.startsWith("cloud"), name === "numbered");
  });
  it.each(["", "one", "a\r\n\r\n  b\r\n", "def foo():\n\n    return '😀'\n\n", "name:\n  - item\n\n  - à"])("keeps whitespace in %j", async source => {
    await writeFile(join(dir, path), source);
    expect((await reader()(read())).bodies[0]).toBe(source.replace(/\r\n/g, "\n").replace(/\n$/, ""));
    expect((await reader("cloud")(read())).bodies[0]).toBe(source);
  });
  it("uses smaller shares, exact ranges and true EOF", async () => {
    const source = rows(400, 215).replaceAll("\n", "\r\n");
    await writeFile(join(dir, path), source);
    const run = reader();
    const { bodies, toolResults } = await run(read(), read({ offset: 200 }), read({ offset: 350 }));
    for (const [i, body] of bodies.entries()) {
      expect(body.length).toBeLessThanOrEqual(2666);
      const match = hint.exec(body)!;
      expect(match).toBeTruthy();
      const n = [1, 200, 350][i]! + body.slice(0, match.index).split("\n").length;
      expect(JSON.parse(match[1]!).args.offset).toBe(n);
      expect(toolResults[i]!.details.readCoverage).toMatchObject({ endLine: n - 1 });
    }
    expect((await run(read({ offset: -5 }))).bodies[0]).toBe(source.split("\r\n").slice(-5).join("\n"));
    expect((await run(read({ offset: 401 }))).bodies[0]).toMatch(/400 lines/);
    const limited = (await run(read({ offset: 370, limit: 1 }))).bodies[0]!;
    expect(limited).toMatch(/^row 370.*\n.*continues/i);
    expect(limited).not.toContain("os.fs.read");
    await writeFile(join(dir, path), "new\r\n" + source);
    expect((await run(read({ offset: 376 }))).bodies[0]).toMatch(/changed/i);
  });
  it.each(["json", "js"])("resumes a single long .%s line with plain document offsets", async ext => {
    const file = path + "." + ext;
    const source = JSON.stringify({ data: "😀é".repeat(12000) });
    await writeFile(join(dir, file), source);
    const run = reader();
    let call = read({ path: file });
    let text = "";
    for (let i = 0; i < 15; i++) {
      const body = (await run(call)).bodies[0]!;
      const match = hint.exec(body);
      if (i > 0) text += match ? body.slice(0, match.index) : body;
      if (!match) break;
      call = JSON.parse(match[1]!);
      expect(call).toMatchObject({ tool: "os.fs.read_document", args: { path: file, format: "plain" } });
    }
    expect(text === source).toBe(true);
  });
  it("masks before either byte or line cuts", async () => {
    const source = "x".repeat(65520) + secret + "\nend";
    await writeFile(join(dir, path), source);
    for (const mode of ["local", "cloud"] as const) {
      const run = reader(mode);
      await run(read());
      expect((await run(read({ offset: 2 }))).bodies[0]).toBe("end");
    }
  });
  it("reads a real spill of simulated shell output", async () => {
    const source = rows(3500, 22);
    const spill = new ToolOutputSpill({ baseDir: join(dir, "spill") });
    const result = await spill.spill("os.shell.run", "read-test",
      compressToolResult({ tool: "os.shell.run", status: "ok", output: source }));
    expect(result.summary).toContain("os.fs.read");
    await follow(source, false, false, String(result.details.fullOutputPath));
  });
  it("disambiguates two blocks that differ only by a blank line", async () => {
    const source = "alpha\n\nbeta\n---\nalpha\n\n\nbeta";
    await writeFile(join(dir, path), source);
    const run = reader();
    const oldString = (await run(read())).bodies[0]!.split("\n---\n")[0]!;
    const edit = await run({ tool: "os.fs.edit", args: { path, oldString, newString: "done" } });
    expect(edit.toolResults[0]!.status).toBe("ok");
    expect(await readFile(join(dir, path), "utf8")).toBe("done\n---\nalpha\n\n\nbeta");
  });
  it("keeps Unicode across scan blocks, a small byte budget and a final blank line", async () => {
    const source = "a".repeat(262142) + "😀\né漢😀\r\n\nend\n\n";
    await writeFile(join(dir, path), source);
    const run = reader();
    const first = (await run(read({ offset: 2, maxBytes: 10 }))).bodies[0]!;
    expect(first.startsWith("é漢😀\n…")).toBe(true);
    const next = JSON.parse(hint.exec(first)![1]!);
    expect(next.args.offset).toBe(3);
    expect((await run(next)).bodies[0]).toBe("\nend\n");
  });
  it("uses a previous continuation as an explicit line number after inserting a line", async () => {
    const source = rows(400, 50);
    await writeFile(join(dir, path), source);
    const run = reader();
    const first = (await run(read())).bodies[0]!;
    const next = JSON.parse(hint.exec(first)![1]!);
    const edit = await run({ tool: "os.fs.edit", args: { path, oldString: "row 1.", newString: "new\nrow 1." } });
    expect(edit.toolResults[0]!.status).toBe("ok");
    const body = (await run(next)).bodies[0]!;
    expect(body.split("\n")[0]).toBe(source.split("\n")[next.args.offset - 2]);
  });
  it("edits the exact displayed block and reads it back", async () => {
    const source = "def example():\n\n    return 17";
    await writeFile(join(dir, path), source);
    const run = reader();
    const oldString = (await run(read())).bodies[0]!;
    const newString = oldString.replace("17", "18");
    const edit = await run({ tool: "os.fs.edit", args: { path, oldString, newString } });
    expect(edit.toolResults[0]!.status).toBe("ok");
    expect((await run(read({ offset: 3 }))).bodies[0]).toBe("    return 18");
    expect((await run(read())).bodies[0]).toBe(source.replace("17", "18"));
    expect(await readFile(join(dir, path), "utf8")).toBe(source.replace("17", "18"));
  });
});
