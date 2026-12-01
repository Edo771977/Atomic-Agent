import { afterEach, describe, expect, it, vi } from "vitest";
import { startTestHarness, type Harness } from "./test-harness.js";
import { effectiveReplyReserve } from "../prompt/token-budget.js";

let harness: Harness | undefined;
interface Preview { usage: Record<string, unknown>; reservedForReply: number }
afterEach(async () => { vi.restoreAllMocks(); await harness?.cleanup(); harness = undefined; });

describe("context preview reserve / W14.1b", () => {
  it.each(["local", "cloud"] as const)("sends one %s figure from the actual budget", async mode => {
    harness = await startTestHarness();
    const built = harness.runtime.previewPrompt({ sessionId: null });
    if (mode === "local") built.replyReserve = 5024;
    else { delete built.replyReserve; built.contextBudget = { window: 32_768, replyReserve: 96_000 }; }
    const expected = mode === "local" ? 5024 : 96_000;
    vi.spyOn(harness.runtime, "previewPrompt").mockReturnValue(built);
    const response = await fetch(harness.baseUrl + "/api/context-preview", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(response.status).toBe(200);
    const json = await response.json() as Preview;
    expect(json.usage.replyReserve).toBe(expected);
    expect(json.reservedForReply).toBe(expected);
  });

  it.each([NaN, Infinity, -Infinity, -1])("falls back safely from an invalid reserve %s (W2.5/INT)", async reserve => {
    harness = await startTestHarness();
    const built = harness.runtime.previewPrompt({ sessionId: null });
    built.replyReserve = reserve;
    vi.spyOn(harness.runtime, "previewPrompt").mockReturnValue(built);
    const response = await fetch(harness.baseUrl + "/api/context-preview", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const json = await response.json() as Preview;
    expect(json.usage).not.toHaveProperty("replyReserve");
    expect(json.reservedForReply).toBe(effectiveReplyReserve(harness.runtime.config.localModels.completionMaxTokens, built.contextWindow));
    expect(Number.isFinite(json.reservedForReply)).toBe(true);
    expect(json.reservedForReply).toBeGreaterThanOrEqual(0);
  });
});
