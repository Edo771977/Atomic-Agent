import { beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";
import { PRE_W16_W18_TOOL_DESCRIPTORS } from "../../llm/grammar/fixtures/pre-w16-w18-tool-descriptors.js";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE } from "../../llm/model-profile.js";
import type { CompletionResult } from "../../llm/provider/completion-types.js";
import type { executeStep } from "../step-executor.js";
import type { StepContext, StepDependencies } from "./step-contract.js";

type Executor = typeof executeStep;
type Path = "grammar" | "skipped" | "native_tools";
let main: Executor;
let branch: Executor;
const paths: Path[] = ["grammar", "skipped", "native_tools"];
const recovered = '[{"tool":"reply","args":{"text":"Recovered."}}]';

beforeAll(async () => {
  const manifest = JSON.parse(readFileSync(new URL("../../../test-fixtures/w102-main/manifest.json", import.meta.url), "utf8"));
  for (const entry of Object.values(manifest.sources) as { fixture: string; sha256: string }[]) {
    const source = readFileSync(new URL(`../../../test-fixtures/w102-main/${entry.fixture}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(createHash("sha256").update(source).digest("hex")).toBe(entry.sha256);
  }
  vi.resetModules();
  vi.doMock("./step-batch-parsing.js", () => import("../../../test-fixtures/w102-main/step-batch-parsing.js"));
  vi.doMock("../../llm/grammar/repair-tool-call-json.js", () => import("../../../test-fixtures/w102-main/repair-tool-call-json.js"));
  main = (await import("../step-executor.js")).executeStep;
  vi.doUnmock("./step-batch-parsing.js");
  vi.doUnmock("../../llm/grammar/repair-tool-call-json.js");
  vi.resetModules();
  branch = (await import("../step-executor.js")).executeStep;
}, 60_000);

function completion(content: string, path: Path): CompletionResult {
  return { content, reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 1, predictedTokens: 1 },
    cacheHitTokens: 0, slotId: -1, modelId: "parity-fixture", ...(path === "skipped" ? { grammarSkipped: true } : {}) };
}

function fixture(execute: Executor, content: string, path: Path, qwen = false, reuse = false) {
  const registry = new ToolRegistry();
  for (const descriptor of DEFAULT_TOOL_DESCRIPTORS) registry.register({ name: descriptor.name, description: "inert catalog", readonly: true,
    run: async () => { throw new Error("dispatch must stay behind the spy"); } });
  // Exercise the real current catalog on both executors; the only new identifier is W16.1.
  const expectedNames = [...PRE_W16_W18_TOOL_DESCRIPTORS.map(tool => tool.name), "conversation.history"].sort();
  expect(DEFAULT_TOOL_DESCRIPTORS).toHaveLength(124);
  expect(new Set(DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name)).size).toBe(124);
  expect(registry.list().map(tool => tool.name).sort()).toEqual(expectedNames);
  expect(DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name).sort()).toEqual(expectedNames);
  const dispatch = vi.spyOn(registry, "invoke").mockImplementation(async (name, args) =>
    compressToolResult({ tool: name, status: "ok", output: name === "reply" ? String(args.text) : "inert" }));
  let requests = 0;
  const provider = async () => {
    if (++requests > 2) throw new Error("more than two provider calls");
    return completion(requests === 1 ? content : qwen && path !== "native_tools" ? `</think>${recovered}` : recovered, path);
  };
  const ctx: StepContext = {
    session: createEmptySessionState({ id: "parity", workingDir: "/fixture" }), toolDescriptors: [...DEFAULT_TOOL_DESCRIPTORS], skillCatalog: [],
    capabilities: { platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    stepIndex: 1, signal: new AbortController().signal, maxTokens: 2048,
  };
  const deps: StepDependencies = { registry, profile: qwen ? QWEN_THINK_PROFILE : PLAIN_INSTRUCT_PROFILE,
    toolTransport: path === "native_tools" ? "native_tools" : "grammar", toolCallAdapter: null, grammar: 'root ::= "fixture"',
    slotManager: new SlotManager(1), supportsSlotAffinity: false, llmComplete: provider };
  return {
    prepare() { requests = 0; ctx.session = createEmptySessionState({ id: "parity", workingDir: "/fixture" }); dispatch.mockClear(); },
    dispose() { dispatch.mockRestore(); },
    async run() {
    try {
      const result = await execute(ctx, deps);
      return { requests, terminal: result.terminal, calls: result.toolCalls, results: result.toolResults,
        dispatched: dispatch.mock.calls.map(([name, args]) => ({ name, args })) };
    } catch (error) {
      const e = error as Error;
      return { requests, error: { name: e.name, message: e.message }, dispatched: dispatch.mock.calls.map(([name, args]) => ({ name, args })) };
    } finally {
      if (!reuse) dispatch.mockRestore();
    }
  } };
}

describe("sixth review: parity outside the retained guarantees", () => {
  const corpus = [
    '{"name":"my-app","version":"1.0.0"}', '{"name":"Alice","age":30}',
    'Here is your package.json:\n```json\n{"name":"my-app","version":"1.0.0"}\n```',
    'The API returns {"name":"Alice","age":30} for that user.',
    '{"action":"os.shell.run","args":{"cmd":"fixture only"}}',
    '{"action":"os.shell.run","action_input":{"cmd":"fixture only"}}',
    '{"name":"browser.act","action":"click","ref":"e1"}',
    "[{'tool':'reply','args':{'text':'ok'}}]", "{'tool':'browser.tabs','args':{'action':'list'}}",
    '{"name":"os.shell.run","description":"list","cmd":"fixture only"}',
    'A schema: {"name":"os.shell.run","parameters":{"type":"object","properties":{"cmd":{"type":"string"}}}}',
    'A 27" monitor is useful.', 'He said "hi, then left.',
    `${"prose ".repeat(50_000)}{"name":"reply"}${" prose".repeat(50_000)}`,
    `${"prose ".repeat(50_000)}{"action":"os.shell.run","action_input":{"cmd":"fixture only"}}${" prose".repeat(50_000)}`,
    'A 27" monitor: [{"tool":"browser.tabs","args":{"action":"list"}}] is only an example.',
    'He said "hi, then cited [{"tool":"browser.tabs","args":{"action":"list"}}] as an example.',
    '[{"tool":"conversation.history","args":{"from":0}}]',
  ];
  for (const path of paths) it.each(corpus.map((text, index) => ({ text, index })).filter(({ index }) =>
    // These are precisely the retained skipped-prose behavior change.
    path !== "skipped" || ![10, 14, 15, 16].includes(index)))(`${path}: corpus $index`, async ({ text }) => {
    const expected = await fixture(main, text, path).run();
    const actual = await fixture(branch, text, path).run();
    expect(actual).toEqual(expected);
    expect(actual.requests).toBeLessThanOrEqual(2);
  });
});

// Every PR/main push runs this entire matrix in the dedicated CI gate.
// Keep the ordinary functional suite within its own job deadline.
describe.skipIf(process.env.ATOMIC_AGENT_W102_COST_GATE !== "1")("sixth review: complete-step cost relative to main", () => {
  const forms = [
    { label: "object openers", unit: "[{" }, { label: "array openers", unit: "[" },
    { label: "data arrays", unit: "[1]\n" }, { label: "trailing commas", unit: "[1 ,];" },
    { label: "unknown tools", unit: '{"tool":"x","n":1}\n' },
    { label: "long name", unit: "a." }, { label: "think openers", unit: "<think>" },
  ];
  for (const bytes of [65_536, 262_144, 1_048_576]) for (const path of paths) it.each(forms)(`${bytes / 1024} KiB ${path}: $label`, async ({ unit, label }) => {
    const repeated = unit.repeat(Math.ceil(bytes / unit.length)).slice(0, bytes);
    const text = label === "long name" ? JSON.stringify({ tool: repeated, args: {} }) : repeated;
    const qwen = label === "think openers";
    const reference = fixture(main, text, path, qwen, true), candidateFixture = fixture(branch, text, path, qwen, true);
    try {
      const run = async (execute: Executor) => {
        const f = execute === main ? reference : candidateFixture;
        f.prepare();
        const start = performance.now();
        const result = await f.run();
        const elapsed = performance.now() - start;
        expect(result.requests).toBeGreaterThanOrEqual(1);
        expect(result.requests).toBeLessThanOrEqual(2);
        return elapsed;
      };
      const firstMain = await run(main);
      console.info("main-relative-step-reference", JSON.stringify({ bytes, path, label, mainMs: firstMain }));
      const firstBranch = await run(branch);
      const times = { main: [] as number[], branch: [] as number[] };
      // A long CPU-bound step is already a stable measurement. Short steps
      // need batches so timer resolution, setup and scheduling do not dominate.
      if (Math.max(firstMain, firstBranch) >= 1000) {
        times.main.push(firstMain); times.branch.push(firstBranch);
      }
      for (let sample = 0; Math.max(firstMain, firstBranch) < 1000 && sample < 6; sample++) {
        for (const key of sample % 2 ? ["branch", "main"] as const : ["main", "branch"] as const) {
          const execute = key === "main" ? main : branch;
          let elapsed = 0, steps = 0;
          do { elapsed += await run(execute); steps++; } while (elapsed < 500);
          times[key].push(elapsed / steps);
        }
      }
      const median = (values: number[]) => {
        const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
      };
      const baseline = median(times.main), candidate = median(times.branch);
      console.info("main-relative-step-budget", JSON.stringify({ bytes, path, label, mainMs: baseline, branchMs: candidate, ratio: candidate / baseline }));
      expect(candidate / baseline).toBeLessThanOrEqual(1.2);
    } finally { reference.dispose(); candidateFixture.dispose(); }
  }, 1_800_000);
});
