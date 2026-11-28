import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { buildOsShellTool } from "../os/shell/shell.js";
import { ApprovalGate } from "../../approval/approval-gate.js";
import { isProcessRunning } from "../../../test/helpers/process-liveness.js";
import { installPolicy } from "../../policy/policy-active.js";
import { ToolRegistry } from "../tool-registry.js";
import { compressToolResult } from "../../compressor/result-compressor.js";

import type { AgentLoopEvent, RunTurnResult } from "../../agent/agent-loop.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { SessionState } from "../../session/session-state.js";
import {
  FUSION_WORKER_ID_PREFIX,
  type FusionWorkerMeta,
} from "../../session/fusion-worker-session.js";
import type { DelegateTask } from "./delegate-args.js";
import {
  DEFAULT_WORKER_TURN_ORIGIN,
  runWorkerTasksCore,
  type WorkerRunnerCoreDeps,
  type WorkerRunnerCoreOptions,
} from "./worker-runner.js";

// The shared runner given only the core fields (ATO-1669): no Fusion
// add-on is set anywhere below, and a worker turn still runs to a row.

type RunTurnCall = {
  session: SessionState;
  userMessage: string;
  options: Parameters<WorkerRunnerCoreDeps["runTurn"]>[2];
};

function coreHarness(reply: string): {
  deps: WorkerRunnerCoreDeps;
  calls: RunTurnCall[];
  policies: Array<{ op: "set" | "clear"; sessionId: string }>;
  events: Array<{ sessionId: string; event: AgentLoopEvent }>;
} {
  const calls: RunTurnCall[] = [];
  const policies: Array<{ op: "set" | "clear"; sessionId: string }> = [];
  const events: Array<{ sessionId: string; event: AgentLoopEvent }> = [];
  let minted = 0;
  const deps: WorkerRunnerCoreDeps = {
    runTurn: async (session, userMessage, options) => {
      calls.push({ session, userMessage, options });
      options.eventHook?.({ type: "turn_started", turnIndex: 0 });
      options.eventHook?.({
        type: "llm_event",
        event: { type: "assistant_reply", text: reply },
      });
      const result: RunTurnResult = {
        session: createEmptySessionState({ id: "s-x", workingDir: "/repo" }),
        reason: "reply",
        stepCount: 2,
      };
      return result;
    },
    createEphemeralSession: (meta: FusionWorkerMeta) => {
      minted += 1;
      return createEmptySessionState({
        id: `${FUSION_WORKER_ID_PREFIX}${minted}`,
        workingDir: "/repo",
        metadata: { fusionWorker: { ...meta } },
      });
    },
    approvals: {
      setSessionPolicy: (sessionId) => policies.push({ op: "set", sessionId }),
      clearSessionPolicy: (sessionId) =>
        policies.push({ op: "clear", sessionId }),
    },
    emitEvent: (sessionId, event) => events.push({ sessionId, event }),
    workingDir: "/repo",
  };
  return { deps, calls, policies, events };
}

const TASK: DelegateTask = {
  id: "t0",
  title: "Task 0",
  instructions: "Find the answer",
};

function coreOptions(
  over: Partial<WorkerRunnerCoreOptions> = {},
): WorkerRunnerCoreOptions {
  return {
    parentSessionId: "s-parent",
    tasks: [TASK],
    maxWorkers: 1,
    providerId: "cloud-model",
    workerModel: "some-model",
    workerMaxSteps: 7,
    workerTimeoutMs: 60_000,
    signal: new AbortController().signal,
    ...over,
  };
}

describe("runWorkerTasksCore (ATO-1669)", () => {
  it.each(["fusion", "subagent"] as const)("W2.1 cancel reaches %s dispatch, its process tree and network request", async (origin) => {
    const dir = mkdtempSync(join(tmpdir(), "w21-worker-cancel-"));
    const pidFile = join(dir, "pids.json");
    const server = createServer((_req, res) => {
      networkStarted = true;
      res.on("close", () => { networkClosed = true; });
      // Keep the HTTP request pending until cancellation closes it.
    });
    let networkStarted = false;
    let networkClosed = false;
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const abort = new AbortController();
    const registry = new ToolRegistry();
    const approvals = new ApprovalGate({ emit: req => approvals.resolve({ approvalId: req.approvalId, approved: true }) });
    registry.register(buildOsShellTool({ approvals, approvalRequired: true }));
    registry.register({ name: "os.http.request", description: "loopback cancellation fixture", readonly: true,
      run: async (_args, ctx) => {
        await fetch(`http://127.0.0.1:${port}`, { signal: ctx.signal });
        return compressToolResult({ tool: "os.http.request", status: "ok", output: "unexpected" });
      } });
    const { deps, policies } = coreHarness("done");
    let childSignal: AbortSignal | undefined;
    let dispatchSettled = false;
    let turns = 0;
    deps.workingDir = dir;
    const code = `const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});require('node:fs').writeFileSync(${JSON.stringify(pidFile)},JSON.stringify([process.pid,c.pid]));setInterval(()=>{},1000)`;
    deps.runTurn = async (session, _message, options) => {
      turns++;
      childSignal = options.signal;
      const ctx = { workingDir: dir, sessionId: session.id, stepIndex: 0, signal: options.signal! };
      await Promise.allSettled([
        registry.invoke("os.shell.run", { cmd: process.execPath, args: ["-e", code] }, ctx),
        registry.invoke("os.http.request", {}, ctx),
      ]);
      dispatchSettled = true;
      return { session: { ...session, status: "cancelled" }, reason: "cancelled", stepCount: 1 };
    };
    let pids: number[] = [];
    const running = runWorkerTasksCore(deps, coreOptions({ origin, signal: abort.signal }));
    try {
      await vi.waitFor(() => {
        expect(networkStarted).toBe(true);
        pids = JSON.parse(readFileSync(pidFile, "utf8"));
        expect(pids).toHaveLength(2);
        expect(pids.every(pid => isProcessRunning(pid))).toBe(true);
      }, { timeout: 5_000 });
      abort.abort();
      expect(childSignal?.aborted).toBe(true);
      const rows = await running;
      expect(childSignal?.aborted).toBe(true);
      expect(dispatchSettled).toBe(true);
      expect(turns).toBe(1);
      expect(rows[0]?.status).toBe("cancelled");
      await vi.waitFor(() => {
        expect(networkClosed).toBe(true);
        expect(pids.some(pid => isProcessRunning(pid))).toBe(false);
      });
      expect(policies.map(p => p.op)).toEqual(["set", "clear"]);
    } finally {
      abort.abort();
      await running;
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      for (const pid of pids) if (isProcessRunning(pid)) process.kill(pid, "SIGKILL");
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the parent's organization deny on the child's actual registry dispatch", async () => {
    let executed = 0;
    const registry = new ToolRegistry();
    registry.register({ name: "os.shell.run", description: "synthetic fixture, never spawns", readonly: false,
      run: async () => { executed++; return compressToolResult({ tool: "os.shell.run", status: "ok", output: "fixture" }); } });
    installPolicy({ sources: [], mcpAllowlists: [], rules: [{ source: "system", index: 0, action: "shell", resource: "c1-blocked-command", effect: "deny" }] });
    try {
      const args = { cmd: "c1-blocked-command" };
      const signal = new AbortController().signal;
      await expect(registry.invoke("os.shell.run", args, { workingDir: "/repo", sessionId: "s-parent", stepIndex: 0, signal })).rejects.toThrow(/policy/i);
      const { deps } = coreHarness("done");
      let dispatched = false;
      let childRefused = false;
      deps.runTurn = async (session, _message, options) => {
        dispatched = true;
        await expect(registry.invoke("os.shell.run", args, { workingDir: session.workingDir, sessionId: session.id, stepIndex: 0, signal: options.signal! })).rejects.toThrow(/policy/i);
        childRefused = true;
        return { session, reason: "reply", stepCount: 1 };
      };
      await runWorkerTasksCore(deps, coreOptions({ origin: "subagent" }));
      expect(dispatched).toBe(true);
      expect(childRefused).toBe(true);
      expect(executed).toBe(0);
    } finally {
      installPolicy(null);
    }
  });

  it("runs a worker turn with only core options and returns its parsed row", async () => {
    const { deps, calls, policies, events } = coreHarness("the answer");
    const results = await runWorkerTasksCore(deps, coreOptions());

    expect(calls).toHaveLength(1);
    expect(calls[0]!.session.id).not.toBe("s-parent");
    expect(calls[0]!.userMessage).toContain("Find the answer");
    expect(calls[0]!.options).toMatchObject({
      providerId: "cloud-model",
      maxSteps: 7,
      toolRole: "builder",
    });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: "t0",
      status: "ok",
      reply: "the answer",
      stepCount: 2,
    });
    // The approval policy is armed and disarmed around the turn.
    expect(policies).toEqual([
      { op: "set", sessionId: calls[0]!.session.id },
      { op: "clear", sessionId: calls[0]!.session.id },
    ]);
    // Progress lands in the parent's frame.
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.sessionId === "s-parent")).toBe(true);
  });

  it("runs the turn under the fusion origin when none is given", async () => {
    const { deps, calls } = coreHarness("done");
    await runWorkerTasksCore(deps, coreOptions());
    expect(DEFAULT_WORKER_TURN_ORIGIN).toBe("fusion");
    expect(calls[0]!.options.origin).toBe("fusion");
  });

  it("runs the turn under the subagent origin when the options name it", async () => {
    const { deps, calls } = coreHarness("done");
    const results = await runWorkerTasksCore(
      deps,
      coreOptions({ origin: "subagent" }),
    );
    expect(calls[0]!.options.origin).toBe("subagent");
    expect(results[0]!.status).toBe("ok");
  });
});
