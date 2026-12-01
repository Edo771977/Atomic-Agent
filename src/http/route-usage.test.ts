import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { USAGE_HISTORY_FILE_NAME } from "../session/usage-history.js";
import { usageToday } from "../session/usage-report-defaults.js";
import { startTestHarness, type Harness } from "./test-harness.js";

const apiKey = "SyntheticOwnerUsageRouteCredential";
const auth = { headers: { authorization: `Bearer ${apiKey}` } };

/** ATO-2442: the usage report over HTTP, for the desktop's Usage tab. */
describe("GET /api/usage", () => {
  let harness: Harness | null = null;
  afterEach(async () => {
    if (harness) await harness.cleanup();
    harness = null;
  });

  it("serves the per-day report with models, tools, projects and saved by local", async () => {
    harness = await startTestHarness({ apiKey });
    const today = usageToday();
    writeFileSync(
      join(harness.stateDir, USAGE_HISTORY_FILE_NAME),
      JSON.stringify({
        version: 2,
        days: {
          [today]: [
            { billing: "local", providerId: "local", model: "qwen3-8b", calls: 2, inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 0, usd: 0, pricedCalls: 0, unpricedCalls: 0 },
          ],
        },
        tools: { [today]: { "fs.read": { calls: 2, errors: 0 } } },
        sessions: { [today]: ["a".repeat(64)] },
      }),
    );
    const res = await fetch(`${harness.baseUrl}/api/usage?days=all&compare=deepseek/deepseek-v4-flash`, auth);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      from: string | null;
      days: Array<{ day: string; models: unknown[]; sessions: number | null }>;
      tools: Array<{ tool: string }>;
      projects: unknown[];
      savedByLocal: { status: string; estimate?: boolean; usd?: number; reference?: { source: string } };
    };
    expect(body.from).toBeNull();
    expect(body.days[0]).toMatchObject({ day: today, sessions: 1 });
    expect(body.days[0]?.models).toHaveLength(1);
    expect(body.tools.map((t) => t.tool)).toEqual(["fs.read"]);
    expect(body.projects).toEqual([]);
    expect(body.savedByLocal).toMatchObject({ status: "estimate", estimate: true, reference: { source: "compare" } });
    expect(body.savedByLocal.usd).toBeCloseTo(0.15, 6);
  });

  it("answers an empty report with no history, and 400 for a bad days value", async () => {
    harness = await startTestHarness({ apiKey });
    const empty = (await (await fetch(`${harness.baseUrl}/api/usage`, auth)).json()) as { days: unknown[]; savedByLocal: unknown };
    expect(empty.days).toEqual([]);
    expect(empty.savedByLocal).toEqual({ status: "none" });
    for (const days of ["0", "x", "401", "2.5"]) {
      const res = await fetch(`${harness.baseUrl}/api/usage?days=${days}`, auth);
      expect(res.status).toBe(400);
    }
  });

  it("reports a real runtime tool observation once and leaves ordinary aggregates untouched by a private turn", async () => {
    const calls = new Map<string, number>();
    harness = await startTestHarness({ apiKey, llamaComplete: async params => {
      const count = (calls.get(params.sessionId) ?? 0) + 1; calls.set(params.sessionId, count);
      return { content: JSON.stringify([{ tool: count === 1 ? "os.fs.read" : "reply", args: count === 1 ? { path: "fixture.txt" } : { text: "done" } }]),
        reasoningContent: "", stop: true, truncated: false, timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 5 },
        cacheHitTokens: 0, slotId: params.slotId, modelId: "fixture" };
    } });
    writeFileSync(join(harness.workingDir, "fixture.txt"), "inert fixture");
    const ordinary = harness.runtime.createSession();
    await harness.runtime.runTurn(ordinary, "read fixture.txt", { maxSteps: 3 });
    const response = await fetch(`${harness.baseUrl}/api/usage?days=all`, auth);
    expect(response.status).toBe(200);
    // The test-only llamaComplete override deliberately bypasses the
    // provider fallback seam; it cannot invent billable completions.
    // This test covers bootstrap's real loop/tool observer and HTTP read.
    expect(await response.json()).toMatchObject({ total: { calls: 0 }, sessions: null, projects: [],
      tools: [{ tool: "os.fs.read", calls: 1, errors: 0 }] });
    const path = join(harness.stateDir, USAGE_HISTORY_FILE_NAME); const before = readFileSync(path, "utf8");
    const privateChat = harness.runtime.createSession();
    privateChat.incognito = harness.runtime.sessionStore.newIncognitoMark();
    harness.runtime.sessionStore.save(privateChat);
    await harness.runtime.runTurn(privateChat, "read fixture.txt", { maxSteps: 3 });
    expect(readFileSync(path, "utf8")).toBe(before);
  });
});
