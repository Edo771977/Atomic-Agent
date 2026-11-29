import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../config/index.js";
import type { LlamaServerClient } from "../llm/llama-server-client.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { LlamaServerProvider } from "../llm/provider/llama-server/llama-server-provider.js";
import { resetPrivacyVaults, setPrivacyShieldEnabled } from "../privacy/index.js";
import { buildVisionDescribeTool } from "../tools/vision/describe.js";
import * as images from "../tools/vision/load-image.js";
import { createVisionRequestPreparer } from "./vision-request.js";

const PUBLIC = ["http://192.0.2.2:9000", "http://203.0.113.9:9000", "http://localhost.evil.test:9000", "http://10.0.0.1.evil.test:9000", "http://[::ffff:203.0.113.9]:9000", "https://api.openai.com"];
const LOCAL = ["http://192.168.1.25:9000", "http://10.0.0.1:9000", "http://ollama:11434", "http://0.0.0.0:9000"];
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); resetPrivacyVaults(); setPrivacyShieldEnabled(false); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture(url: string, localOnly = false, privacyShield?: "on") {
  const root = mkdtempSync(join(tmpdir(), "vision-shield-url-")); roots.push(root);
  const path = join(root, "image.png"); writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const complete = vi.fn<LlamaServerClient["complete"]>().mockResolvedValue({ content: "done", reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 0, predictedTokens: 0 }, cacheHitTokens: 0, slotId: -1, modelId: null });
  const sent = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "picture" } }] }), { headers: { "content-type": "application/json" } }));
  const provider = new LlamaServerProvider({ complete, textRequestBaseUrl: url } as unknown as LlamaServerClient, {
    id: "llama-url", baseUrlOverride: url, getProfile: () => PLAIN_INSTRUCT_PROFILE, ...(privacyShield ? { privacyShield } : {}),
    visionEnabledByConfig: true, visionAutoDetect: false, maxImageBytes: 1000, maxImagesPerCall: 1, requestTimeoutMs: 1000, fetchImpl: sent as typeof fetch,
  });
  const prepareRequest = createVisionRequestPreparer({ readConfig: getConfig, endpoint: () => ({ kind: "llama-server", local: true, url, ...(privacyShield ? { privacyShield } : {}) }), localOnly: () => localOnly });
  return { root, path, provider, complete, sent, tool: buildVisionDescribeTool({ provider, prepareRequest, maxImageBytes: 1000, maxImagesPerCall: 1 }),
    ctx: { workingDir: root, sessionId: "shield-url", stepIndex: 0, signal: new AbortController().signal } };
}

describe("llama-server image protection uses the same URL classification as text", () => {
  it.each(PUBLIC)("reports Shield first when a protected public %s also has explicit local posture", async url => {
    setPrivacyShieldEnabled(true);
    const f = fixture(url, true); const read = vi.spyOn(images, "loadImageFile");
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, modelMode: "local", modelModeSource: "provider" });
    expect(result.status).toBe("error"); expect(result.summary).toContain("Privacy Shield");
    expect(result.summary).not.toContain("local-only"); expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it.each([...LOCAL, "http://127.0.0.1:9000"])("forced-on Shield masks local text and refuses local image bytes at %s", async url => {
    setPrivacyShieldEnabled(false);
    const f = fixture(url, false, "on"); const read = vi.spyOn(images, "loadImageFile");
    await f.provider.complete({ prompt: "person@example.test", sessionId: f.ctx.sessionId });
    expect(f.complete.mock.calls[0]![0].prompt).not.toContain("person@example.test");
    const result = await f.tool.run({ path: f.path, prompt: "person@example.test" }, f.ctx);
    expect(result.status).toBe("error"); expect(result.summary).toContain("Privacy Shield");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });

  it.each([...PUBLIC.map(url => [url, false] as const), ...LOCAL.map(url => [url, true] as const)])("text and vision agree at %s (local=%s)", async (url, local) => {
    setPrivacyShieldEnabled(true);
    const f = fixture(url); const read = vi.spyOn(images, "loadImageFile");
    await f.provider.complete({ prompt: "person@example.test", sessionId: f.ctx.sessionId });
    expect(f.complete.mock.calls[0]![0].prompt.includes("person@example.test")).toBe(local);
    const result = await f.tool.run({ path: f.path, prompt: "person@example.test" }, f.ctx);
    expect(result.status).toBe(local ? "ok" : "error");
    expect(f.sent).toHaveBeenCalledTimes(local ? 1 : 0); expect(read).toHaveBeenCalledTimes(local ? 1 : 0);
    if (!local) expect(result.summary).toContain("Privacy Shield");
  });

  it.each(PUBLIC.flatMap(url => ["turn", "runtime"].map(mode => [url, mode] as const)))("refuses public %s in local-only %s posture", async (url, mode) => {
    const f = fixture(url, mode === "runtime"); const read = vi.spyOn(images, "loadImageFile");
    const result = await f.tool.run({ path: f.path, prompt: "describe" }, { ...f.ctx, ...(mode === "turn" ? { modelMode: "local" as const } : {}) });
    expect(result.status).toBe("error"); expect(result.summary).toContain("local-only");
    expect(read).not.toHaveBeenCalled(); expect(f.sent).not.toHaveBeenCalled();
  });
});
