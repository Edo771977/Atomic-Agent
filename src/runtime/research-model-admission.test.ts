import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate } from "../approval/approval-gate.js";
import { compressToolResult } from "../compressor/result-compressor.js";
import * as config from "../config/index.js";
import { fakeAnswer, fakeProvider } from "../llm/provider/fake-provider.fixture.js";
import { DailySpendStore } from "../session/daily-spend.js";
import { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import { buildResearchDeepTool } from "../tools/research/research-deep-tool.js";
import type { ToolContext, ToolRegistry } from "../tools/tool-registry.js";
import { createDailySpendBudget } from "./daily-spend-budget.js";
import { prepareResearchModel } from "./research-model-admission.js";

const endpoint = "https://research-model.invalid";
const model = "pinned";
const spec = `fixture:${model}`;

function setup(contentFor = (_prompt: string) => "quoted result") {
  const settings = structuredClone(config.getConfig());
  settings.llm = {
    activeTextProvider: "fixture", activeEmbeddingProvider: "fixture", toolTransport: "auto",
    providers: [{
      id: "fixture", kind: "openai-compatible", baseUrl: endpoint,
      userModels: [{ id: model, kind: "chat", contextWindow: 16_000, pricing: { input: 10, output: 100 } }],
    }],
  };
  vi.spyOn(config, "getConfig").mockReturnValue(settings);

  const sends = vi.fn();
  const provider = {
    ...fakeProvider("fixture", "native_tools", async request => {
      const body = { model, max_tokens: request.maxTokens, messages: [{ role: "user", content: request.prompt }] };
      request.requestBudget?.beforeSend(body);
      sends(body);
      return {
        ...fakeAnswer(model, contentFor(String(request.prompt))),
        modelId: model,
        usage: { promptTokens: 15_000, completionTokens: 400, totalTokens: 15_400 },
      };
    }),
    chatModelId: model,
    textRequestBaseUrl: endpoint,
    supportsRequestBudget: true,
  };
  const ctx: ToolContext = {
    sessionId: "fixture", sessionBirthId: "fixture-birth", stepIndex: 1, workingDir: ".",
    signal: new AbortController().signal,
  };
  const owner = vi.fn();
  return { settings, provider, sends, ctx, owner };
}

afterEach(() => vi.restoreAllMocks());

it("resolves exactly the selected model and applies one hard cap across source completions", async () => {
  const f = setup();
  const modelVariant = vi.fn(async () => f.provider);
  const prepare = prepareResearchModel({ getProvider: () => undefined, modelVariant }, f.owner);
  const complete = await prepare(spec, 0.30, f.ctx);
  expect(modelVariant).toHaveBeenCalledWith("fixture", model);
  await expect(complete.complete("One admitted page", f.ctx.signal)).resolves.toBe("quoted result");
  expect(f.sends).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model, max_tokens: 1024 }));
  await expect(complete.complete("A second page", f.ctx.signal)).rejects.toThrow("shared spend cap reached");
  expect(f.sends).toHaveBeenCalledTimes(1);
});

it("refuses a replaced endpoint, changed owner, or cancelled request before a physical send", async () => {
  const f = setup();
  const select = vi.fn(() => f.provider);
  const prepare = prepareResearchModel({ getProvider: select }, f.owner);
  const complete = await prepare(spec, 1, f.ctx);
  const controller = new AbortController();
  controller.abort();
  await expect(complete.complete("Page", controller.signal)).rejects.toThrow("cancelled");
  f.owner.mockImplementationOnce(() => { throw new Error("session replaced"); });
  await expect(complete.complete("Page", f.ctx.signal)).rejects.toThrow("refused");
  select.mockReturnValueOnce({ ...f.provider, textRequestBaseUrl: "https://other.invalid" });
  await expect(prepare(spec, 1, f.ctx)).rejects.toThrow("loaded transport");
  expect(f.sends).not.toHaveBeenCalled();
});

it("requires a real runtime ledger when a daily ceiling is configured", async () => {
  const f = setup();
  f.settings.llm!.costTracking = { enabled: true, showInStatusBar: false, dailyResetHourUtc: 0, dailyLimitUsd: 1 };
  const select = vi.fn(() => f.provider);
  const prepare = prepareResearchModel({ getProvider: select }, f.owner);
  await expect(prepare(spec, 1, f.ctx)).rejects.toThrow("daily spend ceiling");
  expect(select).not.toHaveBeenCalled();
});

it("shares the runtime daily ledger across separately approved research runs", async () => {
  const f = setup();
  const directory = mkdtempSync(join(tmpdir(), "research-admission-"));
  try {
    const store = new DailySpendStore({ path: join(directory, "daily.json") });
    const daily = createDailySpendBudget(store, () => ({ dailyLimitUsd: 0.30 }));
    const prepare = prepareResearchModel({ getProvider: () => f.provider }, f.owner, daily);
    const first = await prepare(spec, 1, f.ctx);
    await expect(first.complete("One page", f.ctx.signal)).resolves.toBe("quoted result");
    expect(store.today()).toMatchObject({ pricedCalls: 1, unpricedCalls: 0 });
    expect(store.today().usd).toBeCloseTo(0.19);
    const second = await prepare(spec, 1, f.ctx);
    await expect(second.complete("Another independently approved page", f.ctx.signal)).rejects.toThrow();
    expect(f.sends).toHaveBeenCalledTimes(1);
    expect(store.today().pricedCalls).toBe(1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function runResearch(
  f: ReturnType<typeof setup>,
  turn: FusionTurnBudget,
  invoke: ToolRegistry["invoke"],
  signal = f.ctx.signal,
  overrides: Record<string, unknown> = {},
) {
  const approvals = new ApprovalGate({ level: 5, emit: request => {
    approvals.resolve({ approvalId: request.approvalId, approved: true });
  } });
  const research = buildResearchDeepTool({
    approvals, approvalRequired: true, sources: { has: () => true, invoke },
    verifyOwner: f.owner,
    prepareModel: prepareResearchModel({ getProvider: () => f.provider }, f.owner, undefined, turn),
  });
  return research.run({
    question: "fixture question", sourceUrls: ["https://fixture.invalid/start"], model: spec, budgetUsd: 0.30, ...overrides,
  }, { ...f.ctx, signal, toolFilter: name => name !== "os.fs.write" });
}

function crawlResult() {
  return compressToolResult({ tool: "os.web.crawl", status: "ok", output: "inert" });
}

it("refuses a Research cap larger than the calling turn allowance before reading a source", async () => {
  const f = setup();
  const turn = new FusionTurnBudget();
  turn.begin(f.ctx.sessionId, 0, { usd: 0.25 });
  const invoke = vi.fn(async () => crawlResult());
  expect((await runResearch(f, turn, invoke)).status).toBe("error");
  expect(invoke).not.toHaveBeenCalled();
  expect(f.sends).not.toHaveBeenCalled();
  turn.reserveRequest(f.ctx.sessionId, 0.25).release();
});

it("reserves the approved ceiling during crawl and settles only the billed amount to the calling turn", async () => {
  const f = setup();
  const turn = new FusionTurnBudget();
  turn.begin(f.ctx.sessionId, 0, { usd: 0.50 });
  const invoke = vi.fn(async (_name: string, _args: Record<string, unknown>, ctx: ToolContext) => {
    expect(() => turn.reserveRequest(f.ctx.sessionId, 0.21)).toThrow();
    ctx.collectCrawlEvidence?.({ url: "https://fixture.invalid/start", text: "inert sourced page", truncated: false });
    return crawlResult();
  });
  expect((await runResearch(f, turn, invoke)).status).toBe("ok");
  expect(invoke).toHaveBeenCalledOnce();
  expect(f.sends).toHaveBeenCalledOnce();
  expect(turn.settledRequestUsd(f.ctx.sessionId)).toBeCloseTo(0.19);
  turn.reserveRequest(f.ctx.sessionId, 0.31).release();
  expect(() => turn.reserveRequest(f.ctx.sessionId, 0.32)).toThrow();
});

it("releases the calling turn reservation when the run is cancelled during crawl", async () => {
  const f = setup();
  const turn = new FusionTurnBudget();
  turn.begin(f.ctx.sessionId, 0, { usd: 0.30 });
  const controller = new AbortController();
  const cancelled = new Error("cancel the fixture");
  const invoke = vi.fn(async () => {
    expect(() => turn.reserveRequest(f.ctx.sessionId, 0.01)).toThrow();
    controller.abort(cancelled);
    return crawlResult();
  });
  await expect(runResearch(f, turn, invoke, controller.signal)).rejects.toBe(cancelled);
  expect(invoke).toHaveBeenCalledOnce();
  expect(f.sends).not.toHaveBeenCalled();
  expect(turn.settledRequestUsd(f.ctx.sessionId)).toBe(0);
  turn.reserveRequest(f.ctx.sessionId, 0.30).release();
});

it("does not start a crawl after the calling turn's time cap expires", async () => {
  const f = setup();
  let time = 0;
  const turn = new FusionTurnBudget(() => time);
  turn.begin(f.ctx.sessionId, 0, { timeMs: 1000 });
  time = 1001;
  const invoke = vi.fn(async () => crawlResult());
  expect((await runResearch(f, turn, invoke)).status).toBe("error");
  expect(invoke).not.toHaveBeenCalled();
  expect(f.sends).not.toHaveBeenCalled();
});

it("keeps checked flags when the opted-in judge cannot reserve a third send", async () => {
  const firstUrl = "https://fixture.invalid/first";
  const secondUrl = "https://fixture.invalid/second";
  const first = "The open guide includes 24 entries for approved readers.";
  const second = "The open guide includes 40 entries for approved readers.";
  const f = setup(prompt => {
    const isFirst = prompt.includes(first);
    return JSON.stringify({ findings: [{ claim: `There are ${isFirst ? 24 : 40} entries.`, quote: isFirst ? first : second }] });
  });
  const turn = new FusionTurnBudget();
  turn.begin(f.ctx.sessionId, 0, { usd: 0.50 });
  const invoke: ToolRegistry["invoke"] = async (_name, args, ctx) => {
    ctx.collectCrawlEvidence?.({ url: String(args.url), text: args.url === firstUrl ? first : second, truncated: false });
    return crawlResult();
  };
  const result = await runResearch(f, turn, invoke, f.ctx.signal, {
    sourceUrls: [firstUrl, secondUrl], budgetUsd: 0.50, judgeContradictions: true,
  });
  expect(result.details).toMatchObject({ verified: 2, pagesRead: 2, reportPath: null });
  expect(result.summary).toContain("The figures may measure different things");
  expect(result.summary).not.toContain("Model review:");
  expect(f.sends).toHaveBeenCalledTimes(2);
  expect(turn.settledRequestUsd(f.ctx.sessionId)).toBeCloseTo(0.38);
});
