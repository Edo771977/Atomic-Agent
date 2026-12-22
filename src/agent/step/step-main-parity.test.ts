import { beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  // Both executors exercise the current catalog: the frozen inventory plus its shipped additions.
  const expectedNames = [
    ...PRE_W16_W18_TOOL_DESCRIPTORS.map(tool => tool.name),
    "app.list", "app.read", "app.create", "app.update", "app.delete", // Intentional opt-in #2047 additions.
    "conversation.history",
    "tasks.block",
    "tasks.comment",
    "tasks.request_review",
    "research.deep",
      "os.code.lsp", // Deliberate #1905 sw4 addition to the current catalog.
  ].sort();
  expect(DEFAULT_TOOL_DESCRIPTORS).toHaveLength(134);
  expect(DEFAULT_TOOL_DESCRIPTORS[0]?.name).toBe("browser.navigate");
  expect(DEFAULT_TOOL_DESCRIPTORS.slice(-5).map(tool => tool.name)).toEqual(["app.list", "app.read", "app.create", "app.update", "app.delete"]);
  expect(new Set(DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name)).size).toBe(134);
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

type CostSide = "main" | "branch";
type CostPair = Record<CostSide, number>;
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
async function sampleStepCost(run: (side: CostSide) => Promise<number>, smallInput = false) {
  // Fixed balanced warmup is discarded; sampling never retries until it passes.
  if (smallInput) for (const side of ["main", "branch", "branch", "main"] as const) await run(side);
  const pairs: CostPair[] = [];
  async function pair(index: number, batch: boolean) {
    const values: CostPair = { main: 0, branch: 0 };
    if (batch && smallInput) {
      // For short 64 KiB steps, alternate within the timed window too.
      // Keep both sides above the time floor and retain every matched step.
      let steps = 0;
      do {
        const first = (index + steps) % 2 ? "branch" : "main";
        const second = first === "main" ? "branch" : "main";
        values[first] += await run(first);
        values[second] += await run(second);
        steps++;
      } while (values.main < 500 || values.branch < 500);
      pairs.push({ main: values.main / steps, branch: values.branch / steps });
      return;
    }
    for (const side of index % 2 ? ["branch", "main"] as const : ["main", "branch"] as const) {
      let elapsed = 0, steps = 0;
      do { elapsed += await run(side); steps++; } while (batch && elapsed < 500);
      values[side] = elapsed / steps;
    }
    pairs.push(values);
  }
  const ratio = ({ main, branch }: CostPair) => branch / main;
  await pair(0, false);
  // Only the reference chooses batching. A candidate spike cannot disable it.
  if (pairs[0]!.main < 1000) {
    pairs.length = 0;
    // Discard calibration, then balance six batches in alternating order.
    for (let sample = 1; sample <= 6; sample++) await pair(sample, true);
  } else if (pairs[0]!.main < 30_000) {
    // Seconds-long steps can afford five fixed pairs, including two outliers.
    // Always finish all five: neither early agreement nor a pass stops sampling.
    for (let sample = 1; sample < 5; sample++) await pair(sample, false);
  } else {
    // A 1 MiB step can take five minutes. Two agreeing observations suffice;
    // resolve a disagreement with a third, never retry until the limit passes.
    await pair(1, false);
    if ((ratio(pairs[0]!) <= 1.2) !== (ratio(pairs[1]!) <= 1.2)) await pair(2, false);
  }
  return { mainMs: median(pairs.map(p => p.main)), branchMs: median(pairs.map(p => p.branch)),
    ratio: median(pairs.map(ratio)), pairs };
}

describe("paired cost sampling", () => {
  function durations(main: number[], branch: number[]) {
    const calls: CostSide[] = [], at = { main: 0, branch: 0 }, times = { main, branch };
    return { calls, run: async (side: CostSide) => {
      calls.push(side);
      return times[side][Math.min(at[side]++, times[side].length - 1)]!;
    } };
  }
  it("does not turn a first candidate spike across 1000 ms into a regression", async () => {
    const f = durations([838.827668], [1047.621821, 838.827668]);
    expect((await sampleStepCost(f.run)).ratio).toBeLessThanOrEqual(1.2);
  });
  it("alternates paired order and resolves contradictory long observations", async () => {
    const f = durations([30_000], [40_560, 30_000, 30_000]);
    expect((await sampleStepCost(f.run)).ratio).toBeLessThanOrEqual(1.2);
    expect(f.calls).toEqual(["main", "branch", "branch", "main", "main", "branch"]);
  });
  it("uses five fixed medium pairs even when the first two spikes agree", async () => {
    const f = durations([2420.88396], [3337.70498, 3337.70498, 2420.88396]);
    const result = await sampleStepCost(f.run);
    expect(result.ratio).toBe(1);
    expect(result.pairs).toHaveLength(5);
    expect(f.calls).toEqual(["main", "branch", "branch", "main", "main", "branch", "branch", "main", "main", "branch"]);
  });
  it("retains a medium slowdown after two initially healthy pairs", async () => {
    const f = durations([1000], [1000, 1000, 1300, 1300, 1300]);
    expect((await sampleStepCost(f.run)).ratio).toBeGreaterThan(1.2);
  });
  it("uses two agreeing pairs for a five-minute step instead of tripling its cost", async () => {
    const f = durations([300_000], [300_000]);
    const result = await sampleStepCost(f.run);
    expect(result.ratio).toBe(1);
    expect(f.calls).toEqual(["main", "branch", "branch", "main"]);
  });
  it("retains a stable 30 percent slowdown above the unchanged limit", async () => {
    const f = durations([1000], [1300]);
    const result = await sampleStepCost(f.run);
    expect(result.ratio).toBeGreaterThan(1.2);
    expect(result.pairs).toHaveLength(5);
  });
  it("does not hide a real slowdown behind one slow first reference", async () => {
    const f = durations([2000, 1000], [1300]);
    expect((await sampleStepCost(f.run)).ratio).toBeGreaterThan(1.2);
  });
  it("normalizes timed batches to the same per-step ratio", async () => {
    const f = durations([100], [110]);
    const result = await sampleStepCost(f.run);
    expect(result.ratio).toBeCloseTo(1.1, 10);
    expect(result.pairs).toHaveLength(6);
  });
  it("compares ratios within pairs when the reference drifts between observations", async () => {
    const f = durations([30_000, 300_000, 60_000], [39_000, 330_000, 63_000]);
    expect((await sampleStepCost(f.run)).ratio).toBeCloseTo(1.1, 10);
  });
  it.each([
    { ratios: [1, 1, 1], allowed: true }, { ratios: [1, 1, 1.3], allowed: true },
    { ratios: [1, 1.3, 1], allowed: true }, { ratios: [1, 1.3, 1.3], allowed: false },
    { ratios: [1.3, 1, 1], allowed: true }, { ratios: [1.3, 1, 1.3], allowed: false },
    { ratios: [1.3, 1.3, 1], allowed: false }, { ratios: [1.3, 1.3, 1.3], allowed: false },
    { ratios: [1.2, 1.2, 1.3], allowed: true },
  ])("retains the fixed three-pair majority decision for $ratios", async ({ ratios, allowed }) => {
    const f = durations([30_000], ratios.map(value => value * 30_000));
    expect((await sampleStepCost(f.run)).ratio <= 1.2).toBe(allowed);
  });
});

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
    '[{"tool":"research.deep","args":{"question":"Fixture question","sourceUrls":["https://fixture.invalid/research"],"model":"mock:reader","budgetUsd":1}}]',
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

function assessCost(ratios: number[]) {
  if (ratios.length !== 3 || ratios.some(r => !Number.isFinite(r) || r <= 0)) {
    throw new Error("expected three positive W10.2 ratios");
  }
  const value = median(ratios);
  return { ratios, median: value, passed: value <= 1.2, spikes: ratios.filter(r => r > 1.35) };
}

describe("independent process costs", () => {
  it("allows equality and reports individual spikes", () => {
    expect(assessCost([1.36, 1, 1.2])).toMatchObject({ median: 1.2, passed: true, spikes: [1.36] });
  });
  it("rejects a majority above the limit even with a fast outlier", () => {
    expect(assessCost([1.201, 1.35, 0.8])).toMatchObject({ median: 1.201, passed: false, spikes: [] });
  });
  it("rejects incomplete or invalid measurements", () => {
    expect(() => assessCost([1, 1])).toThrow();
    expect(() => assessCost([1, NaN, 1])).toThrow();
  });
});

// Keep the original file order within each process. Use a fresh result file
// per child so that console formatting cannot affect the comparison.
function costKey(bytes: number, path: Path, label: string) {
  return JSON.stringify([bytes, path, label]);
}

async function measureTransport(path: Path, filter: string[]) {
  const vitest = fileURLToPath(new URL("../../../node_modules/vitest/vitest.mjs", import.meta.url));
  const folder = mkdtempSync(join(tmpdir(), "w102-"));
  const file = join(folder, "ratios.jsonl");
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [
        vitest, "run", "src/agent/step/step-main-parity.test.ts", ...filter,
      ], {
        stdio: "inherit", windowsHide: true,
        env: { ...process.env, ATOMIC_AGENT_W102_COST_PATH: path, ATOMIC_AGENT_W102_SAMPLE: file, ATOMIC_AGENT_STATE_DIR: "" },
      });
      child.once("error", reject);
      child.once("close", (code, signal) => code === 0 ? resolve() : reject(new Error(`W10.2 ${path} exited with ${signal ?? code}`)));
    });
    return readSample(file);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function readSample(file: string) {
  const ratios = new Map<string, number>();
  for (const line of readFileSync(file, "utf8").trim().split("\n")) {
    const { key, ratio } = JSON.parse(line);
    if (ratios.has(key)) throw new Error(`Duplicate W10.2 sample ${key}`);
    ratios.set(key, ratio);
  }
  return ratios;
}

async function sampleTransport(path: Path, filter: string[]) {
  const directory = process.env.ATOMIC_AGENT_W102_COLLECT_DIR;
  if (directory) {
    return [1, 2, 3].map(index => readSample(join(directory, `w102-${path}-${index}.jsonl`)));
  }
  const results = await Promise.allSettled(Array.from({ length: 3 }, () => measureTransport(path, filter)));
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

// Every PR/main push runs this entire matrix across three required transport jobs.
// Keep the ordinary functional suite within its own job deadline.
const costPath = process.env.ATOMIC_AGENT_W102_COST_PATH;
if (costPath !== undefined && !paths.includes(costPath as Path)) throw new Error("invalid W10.2 cost transport");
describe.skipIf(process.env.ATOMIC_AGENT_W102_COST_GATE !== "1")("sixth review: complete-step cost relative to main", () => {
  const forms = [
    { label: "object openers", unit: "[{" }, { label: "array openers", unit: "[" },
    { label: "data arrays", unit: "[1]\n" }, { label: "trailing commas", unit: "[1 ,];" },
    { label: "unknown tools", unit: '{"tool":"x","n":1}\n' },
    { label: "long name", unit: "a." }, { label: "think openers", unit: "<think>" },
  ];
  const output = process.env.ATOMIC_AGENT_W102_SAMPLE;
  if (output && process.env.ATOMIC_AGENT_W102_COLLECT_DIR) throw new Error("Ambiguous W10.2 mode");
  const samples = new Map<Path, ReturnType<typeof sampleTransport>>();
  let filter: string[] = [];
  beforeAll(({}, suite) => {
    // A focused local run should only measure the requested cases.
    const selected = suite.tasks.filter(task => task.mode === "run");
    if (selected.length !== suite.tasks.length) {
      filter = ["-t", selected.map(task => task.name).join("|")];
    }
  });
  for (const bytes of [65_536, 262_144, 1_048_576]) for (const path of paths.filter(path => costPath === undefined || path === costPath)) it.each(forms)(`${bytes / 1024} KiB ${path}: $label`, async ({ unit, label }) => {
    const key = costKey(bytes, path, label);
    if (!output) {
      if (!samples.has(path)) samples.set(path, sampleTransport(path, filter));
      const runs = await samples.get(path)!;
      const decision = assessCost(runs.map(run => run.get(key) ?? NaN));
      console.info("W10.2", JSON.stringify({ bytes, path, label, ...decision }));
      for (const spike of decision.spikes) console.warn(`\n::warning::W10.2 ${bytes / 1024} KiB ${path} ${label} ratio ${spike} > 1.35`);
      expect(decision.passed).toBe(true);
      return;
    }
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
      let firstReference = true;
      const sampled = await sampleStepCost(async side => {
        const elapsed = await run(side === "main" ? main : branch);
        if (side === "main" && firstReference) {
          console.info("main-relative-step-reference", JSON.stringify({ bytes, path, label, mainMs: elapsed }));
          firstReference = false;
        }
        return elapsed;
      }, bytes === 65_536);
      console.info("main-relative-step-budget", JSON.stringify({ bytes, path, label,
        mainMs: sampled.mainMs, branchMs: sampled.branchMs, ratio: sampled.ratio,
        pairRatios: sampled.pairs.map(p => p.branch / p.main), samples: sampled.pairs.length }));
      expect(sampled.ratio).toBeGreaterThan(0);
      appendFileSync(output, JSON.stringify({ key, ratio: sampled.ratio }) + "\n");
    } finally { reference.dispose(); candidateFixture.dispose(); }
  // Three paired five-minute observations can exceed the old per-case 30 minutes.
  // The transport job retains its existing hard 60-minute ceiling.
  }, 3_600_000);
});
it("warms both 64 KiB executors in balanced order before retaining cost samples", async () => {
  const calls: CostSide[] = [];
  const run = async (side: CostSide) => { calls.push(side); return calls.length <= 4 ? side === "main" ? 1000000 : 1000000000 : 1000; };
  const result = await sampleStepCost(run, true);
  expect(result.ratio).toBe(1); expect(result.pairs).toHaveLength(5);
  expect(calls.slice(0, 4)).toEqual(["main", "branch", "branch", "main"]);
  expect(calls).toHaveLength(14);
});
it("retains a real 30 percent slowdown after the discarded balanced warmup", async () => {
  const result = await sampleStepCost(async side => side === "main" ? 1000 : 1300, true);
  expect(result.ratio).toBeGreaterThan(1.2); expect(result.pairs).toHaveLength(5);
});

it.skipIf(process.env.ATOMIC_AGENT_W102_COST_GATE !== "1" || (costPath !== undefined && costPath !== "skipped"))(
  "detects a candidate-only 30% cost on 64 KiB skipped data arrays", async () => {
    // Replay the three reference step times from CI run 50770234702. Inject
    // cost before batching, so the control exercises sampling and verdict.
    for (const factor of [1, 1.3]) {
      const ratios: number[] = [];
      for (const ms of [5.872, 8.084, 8.023]) {
        const calls: CostSide[] = [];
        const sampled = await sampleStepCost(async side => {
          calls.push(side);
          return side === "branch" ? ms * factor : ms;
        }, true);
        expect(sampled.pairs).toHaveLength(6);
        expect(calls.slice(6, 10)).toEqual(["branch", "main", "main", "branch"]);
        expect(calls.filter(side => side === "main")).toHaveLength(calls.length / 2);
        ratios.push(sampled.ratio);
      }
      const verdict = assessCost(ratios);
      expect(verdict.median).toBeCloseTo(factor, 10);
      expect(verdict.passed).toBe(factor === 1);
    }
  },
);
