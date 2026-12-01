import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getConfig, resetConfigCache, parseUserConfigFile } from "../config/index.js";
import { setOfflineNetwork } from "../llm/offline-network.js";
import { makeProviderPolicy, runWithProviderPolicy } from "../llm/provider-policy.js";
import { setPrivacyShieldEnabled } from "../privacy/index.js";
import { buildVisionDescribeTool } from "../tools/vision/describe.js";
import * as imageLoader from "../tools/vision/load-image.js";
import { OpenAiProvider } from "../llm/provider/openai/openai-provider.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { confineWorkerReads } from "../tools/read-scope/confine-reads.js";
import { FUSION_WORKER_ID_PREFIX } from "../session/fusion-worker-session.js";
import { createSessionReadTaint } from "./session-read-taint.js";
import { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import { DailySpendStore } from "../session/daily-spend.js";
import { createDailySpendBudget } from "./daily-spend-budget.js";
import { captureModelModePolicy, resolveModelMode } from "../llm/model-mode.js";
import { createVisionRequestPreparer } from "./vision-request.js";

const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); setOfflineNetwork(false); setPrivacyShieldEnabled(false); resetConfigCache(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture(url = "https://remote.invalid", turnBudget?: FusionTurnBudget) {
  const root = mkdtempSync(join(tmpdir(), "vision-admission-")); roots.push(root);
  const config = structuredClone(getConfig());
  const sent = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "description" } }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } }), { headers: { "content-type": "application/json" } }));
  const provider = new OpenAiProvider({ id: "vision-fixture", baseUrl: url, defaultChatModel: "fixture", apiKey: "", supportsVision: true, fetchImpl: sent as typeof fetch });
  const path = join(root, "image.png"); writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const prepareRequest = createVisionRequestPreparer({ readConfig: () => config, endpoint: () => ({ local: url.includes("127.0.0.1"), url }), ...(turnBudget ? { turnBudget } : {}) });
  const tool = buildVisionDescribeTool({ provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
  const ctx = { workingDir: root, sessionId: "owner", stepIndex: 0, signal: new AbortController().signal };
  return { root, config, sent, provider, path, tool, ctx };
}

describe("vision preflight before file bytes", () => {
  it.each([
    ["openrouter", undefined, 80], ["openrouter", undefined, 76],
    ["openrouter", undefined, undefined], ["openai-compatible", "https://api.openai.com/v1", 80],
  ] as const)("keeps text legacy local while admitting an inherited %s image (%s, v%s)", async (kind, baseUrl, version) => {
    const f = fixture();
    const parsed = parseUserConfigFile({ version, llm: { activeTextProvider: f.provider.id,
      providers: [{ id: f.provider.id, kind, baseUrl, defaultChatModel: "fixture" }] } });
    const mode = resolveModelMode(captureModelModePolicy(parsed.llm!));
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, modelMode: mode.mode, modelModeSource: mode.source });
    expect(result.status).toBe("ok"); expect(f.sent).toHaveBeenCalledOnce();
    expect(mode).toMatchObject({ mode: "local", source: "legacy" });
  });

  it("keeps current explicit local text and refuses its remote image", async () => {
    const f = fixture();
    const parsed = parseUserConfigFile({ version: 81, llm: { activeTextProvider: f.provider.id,
      providers: [{ id: f.provider.id, kind: "openrouter", modelMode: "local" }] } });
    const mode = resolveModelMode(captureModelModePolicy(parsed.llm!));
    expect(mode).toMatchObject({ mode: "local", source: "provider" });
    const read = vi.spyOn(imageLoader, "loadImageFile");
    expect((await f.tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, modelMode: mode.mode, modelModeSource: mode.source })).status).toBe("error");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it.each(["http://127.0.0.1:9000", "http://192.168.1.25:9000"])("forced-on Shield refuses compatible image bytes even at %s", async url => {
    const f = fixture(url); setPrivacyShieldEnabled(false);
    const prepareRequest = createVisionRequestPreparer({ readConfig: () => f.config, endpoint: () => ({ local: true, kind: "openai-compatible", url, privacyShield: "on" }) });
    const tool = buildVisionDescribeTool({ provider: f.provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
    const read = vi.spyOn(imageLoader, "loadImageFile");
    const result = await tool.run({ path: f.path, prompt: "person@example.test" }, f.ctx);
    expect(result.status).toBe("error"); expect(result.summary).toContain("Privacy Shield");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it.each([
    ["llama-server", "http://0.0.0.0:9000", false],
    ["llama-server", "http://192.168.1.25:9000", false],
    ["openai-compatible", "http://0.0.0.0:9000", false],
    ["openai-compatible", "http://ollama:11434", false],
    ["llama-server", "http://192.168.1.25:9000", true],
  ] as const)("admits the text-classified local %s at %s (shield=%s)", async (kind, url, shield) => {
    const f = fixture(url);
    setPrivacyShieldEnabled(shield);
    const prepareRequest = createVisionRequestPreparer({ readConfig: () => f.config,
      endpoint: () => ({ local: true, kind, url }), localOnly: () => true });
    const tool = buildVisionDescribeTool({ provider: f.provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
    expect((await tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, modelMode: "local" })).status).toBe("ok");
    expect(f.sent).toHaveBeenCalledOnce();
  });

  it.each(["local", "shield"])("a legacy local flag cannot admit a public compatible host under %s", async posture => {
    const f = fixture();
    setPrivacyShieldEnabled(posture === "shield");
    const prepareRequest = createVisionRequestPreparer({ readConfig: () => f.config,
      endpoint: () => ({ local: true, kind: "openai-compatible", url: "https://remote.invalid" }) });
    const tool = buildVisionDescribeTool({ provider: f.provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
    const read = vi.spyOn(imageLoader, "loadImageFile");
    expect((await tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, ...(posture === "local" ? { modelMode: "local" as const } : {}) })).status).toBe("error");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it("offline still refuses non-loopback local servers before reading", async () => {
    const f = fixture("http://ollama:11434"); setOfflineNetwork(true);
    const read = vi.spyOn(imageLoader, "loadImageFile");
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, f.ctx);
    expect(result.status).toBe("error"); expect(result.summary).toContain("offline");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it.each(["local", "offline", "shield"])("refuses remote images in %s posture before opening the file", async (posture) => {
    const f = fixture();
    if (posture === "offline") setOfflineNetwork(true);
    if (posture === "shield") setPrivacyShieldEnabled(true);
    const read = vi.spyOn(imageLoader, "loadImageFile");
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, ...(posture === "local" ? { modelMode: "local" as const } : {}) });
    expect(result.status).toBe("error");
    expect(result.summary).toMatch(/local|offline|Privacy Shield/);
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it.each(["provider", "host"])("checks %s admission before reading", async (kind) => {
    const f = fixture(kind === "host" ? "http://192.168.1.25:9000" : undefined);
    const policy = makeProviderPolicy({ key: f.root, matchedDir: f.root, allowedProviders: kind === "provider" ? ["other"] : [f.provider.id] });
    const prepareRequest = createVisionRequestPreparer({ readConfig: () => f.config, endpoint: () => ({ local: true, url: kind === "host" ? "http://192.168.1.25:9000" : "http://127.0.0.1:9000" }) });
    const tool = buildVisionDescribeTool({ provider: f.provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
    const read = vi.spyOn(imageLoader, "loadImageFile");
    const result = await runWithProviderPolicy(policy, () => tool.run({ path: f.path, prompt: "describe" }, f.ctx));
    expect(result.status).toBe("error"); expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it("the registered image read applies taint before admission and opens no disallowed image", async () => {
    const f = fixture();
    f.config.projects.constraints = { [f.root]: { allowedProviders: ["local-llama"] } };
    const taint = createSessionReadTaint({ readConfig: () => f.config });
    const registry = new ToolRegistry({ onDispatch: (name, args, ctx) => taint.noteDispatch(name, args, ctx) });
    registry.register(f.tool);
    const read = vi.spyOn(imageLoader, "loadImageFile");
    const result = await runWithProviderPolicy(undefined, () => registry.invoke("vision.describe", { path: f.path, prompt: "describe" }, f.ctx));
    expect(result.status).toBe("error"); expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it("the registered image read refuses a worker's out-of-scope file before reading", async () => {
    const f = fixture("http://127.0.0.1:9000");
    const registry = new ToolRegistry(); registry.register(f.tool);
    confineWorkerReads(registry, { grantedDirs: () => [] });
    const read = vi.spyOn(imageLoader, "loadImageFile");
    const result = await registry.invoke("vision.describe", { path: f.path, prompt: "describe" }, { ...f.ctx, sessionId: `${FUSION_WORKER_ID_PREFIX}fixture`, workingDir: join(f.root, "worker") });
    expect(result.status).toBe("error"); expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it("rechecks admission after reading and before a send", async () => {
    const f = fixture();
    const original = imageLoader.loadImageFile;
    vi.spyOn(imageLoader, "loadImageFile").mockImplementation(async (...args) => { const image = await original(...args); setPrivacyShieldEnabled(true); return image; });
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, f.ctx);
    expect(result.status).toBe("error"); expect(f.sent).not.toHaveBeenCalled();
  });

  it("keeps an incognito local image in memory without a disk copy", async () => {
    const f = fixture("http://127.0.0.1:9000");
    const before = readdirSync(f.root, { recursive: true });
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, incognito: true, modelMode: "local" });
    expect(result.status).toBe("ok"); expect(f.sent).toHaveBeenCalledOnce();
    expect(readdirSync(f.root, { recursive: true })).toEqual(before);
  });

  it("documents and preserves persistence-only incognito for an admitted remote image", async () => {
    const f = fixture();
    const before = readdirSync(f.root, { recursive: true });
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, incognito: true, modelMode: "cloud" });
    expect(result.status).toBe("ok"); expect(f.sent).toHaveBeenCalledOnce();
    expect(readdirSync(f.root, { recursive: true })).toEqual(before);
    const guide = readFileSync(new URL("../tools/vision/README.md", import.meta.url), "utf8");
    expect(guide).toMatch(/Incognito limits persistence, not transmission/);
  });

  it("documents incognito daily-spend persistence containing counters only", async () => {
    const f = fixture();
    const dailyPath = join(f.root, "daily-spend.json");
    const store = new DailySpendStore({ path: dailyPath });
    const daily = createDailySpendBudget(store, () => ({ dailyLimitUsd: 1 }));
    const prepareRequest = createVisionRequestPreparer({ readConfig: () => f.config, endpoint: () => ({ local: false, url: "https://remote.invalid" }), dailyBudget: () => daily });
    const tool = buildVisionDescribeTool({ provider: f.provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
    expect((await tool.run({ path: f.path, prompt: "private@example.test" }, { ...f.ctx, incognito: true })).status).toBe("ok");
    const stored = JSON.parse(readFileSync(dailyPath, "utf8")) as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual(["day", "pricedCalls", "unpricedCalls", "usd"]);
    expect(Number(stored.pricedCalls) + Number(stored.unpricedCalls)).toBe(1);
    expect(JSON.stringify(stored)).not.toContain("private@example.test"); expect(JSON.stringify(stored)).not.toContain(f.path);
    expect(readFileSync(new URL("../session/README.md", import.meta.url), "utf8")).toMatch(/Incognito.*daily-spend\.json.*counters/);
  });

  it("the loaded shield override still refuses remote images", async () => {
    const f = fixture();
    const prepareRequest = createVisionRequestPreparer({ readConfig: () => f.config, endpoint: () => ({ local: false, url: "https://remote.invalid", privacyShield: "on" }) });
    const tool = buildVisionDescribeTool({ provider: f.provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
    const read = vi.spyOn(imageLoader, "loadImageFile");
    expect((await tool.run({ path: f.path, prompt: "describe" }, f.ctx)).status).toBe("error");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it("the image send shares and settles the owning turn spend budget", async () => {
    const budget = new FusionTurnBudget(); budget.begin("owner", 0, { usd: 1 });
    const f = fixture("https://remote.invalid", budget);
    f.config.llm = { ...f.config.llm, activeTextProvider: "vision-fixture", activeEmbeddingProvider: "vision-fixture", toolTransport: "auto", providers: [{ id: "vision-fixture", kind: "openai-compatible", baseUrl: "https://remote.invalid", defaultChatModel: "fixture", userModels: [{ id: "fixture", kind: "chat", pricing: { input: 3, output: 15 } }] }] };
    const first = await f.tool.run({ path: f.path, prompt: "describe" }, f.ctx);
    expect(first.status).toBe("ok"); expect(f.sent).toHaveBeenCalledOnce();
    expect(budget.check("owner", { usd: 0 })!.spentUsd).toBeGreaterThan(0);
    budget.begin("owner", 0, { usd: 0.0000001 }); f.sent.mockClear();
    const refused = await f.tool.run({ path: f.path, prompt: "describe" }, f.ctx);
    expect(refused.status).toBe("error"); expect(f.sent).not.toHaveBeenCalled();
  });

  it("documents the zero-charge meter limitation for an image without pricing or reported cost", async () => {
    const budget = new FusionTurnBudget(); budget.begin("owner", 0, { usd: 0.0000001 });
    const f = fixture("https://remote.invalid", budget);
    f.config.llm = { ...f.config.llm, activeTextProvider: "vision-fixture", activeEmbeddingProvider: "vision-fixture", toolTransport: "auto", providers: [{ id: "vision-fixture", kind: "openai-compatible", baseUrl: "https://remote.invalid", defaultChatModel: "fixture", userModels: [{ id: "fixture", kind: "chat" }] }] };
    expect((await f.tool.run({ path: f.path, prompt: "describe" }, f.ctx)).status).toBe("ok");
    expect(f.sent).toHaveBeenCalledOnce();
    expect(budget.check("owner", { usd: 0 })!.spentUsd).toBe(0);
    const guide = readFileSync(new URL("../tools/vision/README.md", import.meta.url), "utf8");
    expect(guide).toMatch(/Without pricing or reported cost,.*zero/);
  });

  it("keeps the owning turn time budget before reading", async () => {
    let clock = 0;
    const budget = new FusionTurnBudget(() => clock);
    budget.begin("owner", 0, { timeMs: 5 }); clock = 10;
    const f = fixture("http://127.0.0.1:9000", budget);
    const read = vi.spyOn(imageLoader, "loadImageFile");
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, f.ctx);
    expect(result.status).toBe("error"); expect(result.summary).toContain("time cap");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });
});
it.each(["offline", "shield", "localOnly"] as const)("checks the Ollama Cloud pin before image file admission under %s", async posture => {
  const f = fixture("http://127.0.0.1:11434");
  setOfflineNetwork(posture === "offline");
  setPrivacyShieldEnabled(posture === "shield");
  const prepareRequest = createVisionRequestPreparer({
    readConfig: () => f.config,
    endpoint: () => ({ local: true, kind: "openai-compatible", url: "http://127.0.0.1:11434" }),
    localOnly: () => posture === "localOnly",
  });
  const variant = new OpenAiProvider({ id: f.provider.id, baseUrl: "http://127.0.0.1:11434", defaultChatModel: "fixture:cloud", supportsVision: true, apiKey: "", fetchImpl: f.sent as typeof fetch });
  const tool = buildVisionDescribeTool({ provider: variant, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
  const read = vi.spyOn(imageLoader, "loadImageFile");
  const result = await tool.run({ path: f.path, prompt: "synthetic" }, { ...f.ctx, model: "fixture:cloud" });
  expect(result.status).toBe("error");
  expect(read).not.toHaveBeenCalled();
  expect(f.sent).not.toHaveBeenCalled();
});
