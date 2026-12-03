import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import * as config from "../config/index.js";
import { fakeAnswer, fakeProvider } from "../llm/provider/fake-provider.fixture.js";
import { DailySpendStore } from "../session/daily-spend.js";
import type { ToolContext } from "../tools/tool-registry.js";
import { createDailySpendBudget } from "./daily-spend-budget.js";
import { prepareResearchModel } from "./research-model-admission.js";

const endpoint = "https://research-model.invalid";
const model = "pinned";
const spec = `fixture:${model}`;

function setup() {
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
        ...fakeAnswer(model, "quoted result"),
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
  await expect(complete("One admitted page", f.ctx.signal)).resolves.toBe("quoted result");
  expect(f.sends).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model, max_tokens: 1024 }));
  await expect(complete("A second page", f.ctx.signal)).rejects.toThrow("shared spend cap reached");
  expect(f.sends).toHaveBeenCalledTimes(1);
});

it("refuses a replaced endpoint, changed owner, or cancelled request before a physical send", async () => {
  const f = setup();
  const select = vi.fn(() => f.provider);
  const prepare = prepareResearchModel({ getProvider: select }, f.owner);
  const complete = await prepare(spec, 1, f.ctx);
  const controller = new AbortController();
  controller.abort();
  await expect(complete("Page", controller.signal)).rejects.toThrow("cancelled");
  f.owner.mockImplementationOnce(() => { throw new Error("session replaced"); });
  await expect(complete("Page", f.ctx.signal)).rejects.toThrow("refused");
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
    await expect(first("One page", f.ctx.signal)).resolves.toBe("quoted result");
    expect(store.today()).toMatchObject({ pricedCalls: 1, unpricedCalls: 0 });
    expect(store.today().usd).toBeCloseTo(0.19);
    const second = await prepare(spec, 1, f.ctx);
    await expect(second("Another independently approved page", f.ctx.signal)).rejects.toThrow();
    expect(f.sends).toHaveBeenCalledTimes(1);
    expect(store.today().pricedCalls).toBe(1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
