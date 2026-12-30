import { spawn } from "node:child_process";
import { once } from "node:events";
import { it, expect } from "vitest";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import { buildOsProcKillTool } from "./proc-kill.js";

it.runIf(process.env.ATOMIC_AGENT_PROCESS_HOST === "1")("checks and stops its own child", async () => {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
    stdio: "ignore", windowsHide: true,
  });
  const closed = once(child, "close");
  try {
    await once(child, "spawn");
    const previews: string[] = [];
    const approvals = new ApprovalGate({ emit(req) {
      previews.push(req.preview ?? "");
      approvals.resolve({ approvalId: req.approvalId, approved: true });
    } });
    const result = await buildOsProcKillTool({ approvals, approvalRequired: true }).run({
      pid: child.pid, signal: "SIGKILL",
    }, { workingDir: process.cwd(), signal: new AbortController().signal, sessionId: "test", stepIndex: 0 });
    expect(previews).toEqual([expect.stringMatching(/^target: .*node/i)]);
    expect(result.status).toBe("ok");
    await closed;
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await closed;
  }
});
