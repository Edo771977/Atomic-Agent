import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig, resetConfigCache } from "../config/index.js";
import { setOfflineNetwork } from "../llm/offline-network.js";
import { makeProviderPolicy, runWithProviderPolicy } from "../llm/provider-policy.js";
import { setPrivacyShieldEnabled } from "../privacy/index.js";
import { buildVisionDescribeTool } from "../tools/vision/describe.js";
import * as imageLoader from "../tools/vision/load-image.js";
import { OpenAiProvider } from "../llm/provider/openai/openai-provider.js";
import { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import { createVisionRequestPreparer } from "./vision-request.js";

const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); setOfflineNetwork(false); setPrivacyShieldEnabled(false); resetConfigCache(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture(url = "https://remote.invalid", turnBudget?: FusionTurnBudget) {
  const root = mkdtempSync(join(tmpdir(), "vision-admission-")); roots.push(root);
  const config = loadConfig({ stateDir: root, workingDir: root });
  const sent = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "description" } }], usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } }), { headers: { "content-type": "application/json" } }));
  const provider = new OpenAiProvider({ id: "vision-fixture", baseUrl: url, defaultChatModel: "fixture", fetchImpl: sent as typeof fetch });
  const path = join(root, "image.png"); writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const prepareRequest = createVisionRequestPreparer({ readConfig: () => config, endpoint: () => ({ local: url.includes("127.0.0.1"), url }), ...(turnBudget ? { turnBudget } : {}) });
  const tool = buildVisionDescribeTool({ provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 2 });
  const ctx = { workingDir: root, sessionId: "owner", stepIndex: 0, signal: new AbortController().signal };
  return { root, config, sent, provider, path, tool, ctx };
}

describe("vision preflight before file bytes", () => {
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
