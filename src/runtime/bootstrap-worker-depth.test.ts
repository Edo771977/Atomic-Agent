import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentRuntime, type AgentRuntime } from "./bootstrap.js";
import { resetConfigCache } from "../config/index.js";
import { createFusionWorkerSession } from "../session/fusion-worker-session.js";
import { withSessionFusionWorker } from "../session/session-fusion-team.js";
import type { BrowserBackend } from "../tools/browser/browser-backend.js";

let stateDir: string, workingDir: string;
beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), "bootstrap-depth-state-"));
  workingDir = mkdtempSync(join(tmpdir(), "bootstrap-depth-work-"));
  process.env.ATOMIC_AGENT_STATE_DIR = stateDir;
  process.env.ATOMIC_AGENT_GRAMMARS_DIR = join(process.cwd(), "grammars");
  resetConfigCache();
});
afterEach(() => {
  delete process.env.ATOMIC_AGENT_STATE_DIR; delete process.env.ATOMIC_AGENT_GRAMMARS_DIR;
  resetConfigCache(); rmSync(stateDir, { recursive: true, force: true }); rmSync(workingDir, { recursive: true, force: true });
});

describe("real bootstrap worker metadata lookup", () => {
  it.each(["factory-worker", "preferred-worker-chat"] as const)("keeps %s identity through a real active turn", async (kind) => {
    let runtime: AgentRuntime; let target = "";
    const reasons: unknown[] = [];
    runtime = await createAgentRuntime({ workingDir, approvalLevel: 5, overrides: {
      browserBackend: { ensureReady: async () => {}, shutdown: async () => {} } as unknown as BrowserBackend,
      skipLlamaHealthCheck: true,
      llamaComplete: async request => {
        if (request.sessionId === target) {
          expect(runtime.turnController.isBusy(target)).toBe(true);
          // Run the bootstrap-registered tool while the real turn owns its live
          // session. The request id comes from runtime, not metadata/tool args.
          const result = await runtime.toolRegistry.invoke("fusion.delegate", { tasks: [] }, {
            sessionId: request.sessionId, workingDir, stepIndex: 0,
            signal: request.signal ?? new AbortController().signal,
          });
          reasons.push(result.details.reason);
        }
        return { content: JSON.stringify([{ tool: "reply", args: { text: "done" } }]),
          reasoningContent: "", stop: true, truncated: false, cacheHitTokens: 0, modelId: null,
          timing: { promptMs: 0, predictedMs: 0, promptTokens: 10, predictedTokens: 5 }, slotId: 0 };
      },
    } });
    try {
      const parent = runtime.createSession();
      const session = kind === "factory-worker"
        ? createFusionWorkerSession({ workingDir, meta: { parentSessionId: parent.id, taskId: "fixture" } })
        : parent;
      if (kind === "factory-worker") {
        // A prefixed id would hit the conservative fallback even with the
        // bootstrap wire deleted. Preserve the genuine factory stamp under
        // an ordinary id to isolate the live metadata lookup being tested.
        session.id = "s-imported-worker-fixture";
      } else session.metadata = withSessionFusionWorker(session.metadata,
        { ref: "local-llama:fixture", providerId: "local-llama", model: "fixture" }, 1);
      target = session.id;
      await runtime.runTurn(session, "probe identity", { maxSteps: 1, ...(kind === "factory-worker" ? { origin: "fusion" as const } : {}) });
      expect(reasons.length).toBeGreaterThan(0);
      expect(new Set(reasons)).toEqual(new Set([kind === "factory-worker" ? "recursive-delegation" : "not-fusion"]));
    } finally { await runtime.shutdown(); }
  });
});
