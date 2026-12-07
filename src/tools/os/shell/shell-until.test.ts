import { describe, expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import { isProcessRunning } from "../../../../test/helpers/process-liveness.js";
import { ShellJobRegistry } from "./shell-jobs.js";
import { buildOsShellTool } from "./shell.js";

// Native command, pipes and descendant cleanup through the production tool.
// Synchronization is by output/exit, never an assertion on wall-clock speed.
describe("until native non-TTY process tree", () => {
  it("captures a pipe-only command with closed stdin and kills its descendant", async () => {
    const dir = await mkdtemp(join(tmpdir(), "until-native-"));
    const jobs = new ShellJobRegistry();
    const gate = new ApprovalGate({ emit: req => gate.resolve({ approvalId: req.approvalId, approved: true }) });
    const tool = buildOsShellTool({ approvals: gate, approvalRequired: true, jobs, defaultTimeoutMs: 60_000 });
    const ctx = { sessionId: "native-until", workingDir: dir, stepIndex: 0, signal: new AbortController().signal };
    let childPid: number | undefined;
    try {
      const script = 'const c=require("node:child_process").spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore"});process.stdin.on("end",()=>console.log("ready "+c.pid+" tty="+!!process.stdin.isTTY));process.stdin.resume();setInterval(()=>{},1000)';
      const result = await tool.run({ cmd: process.execPath, args: ["-e", script], until: "^ready " }, ctx);
      expect(result.details).toMatchObject({ matched: true, keep: true, jobId: 1 });
      const line = String(result.details.matchedLine);
      expect(line).toMatch(/^ready \d+ tty=false$/);
      childPid = Number(line.split(" ")[1]); expect(isProcessRunning(childPid)).toBe(true);
      const stopped = await tool.run({ kill: 1 }, ctx);
      expect(stopped.details.jobId).toBe(1);
      await vi.waitFor(() => expect(isProcessRunning(childPid!)).toBe(false), { timeout: 15_000 });
      expect(jobs.list(ctx.sessionId)).toEqual([]);
    } finally { jobs.endAll(); await rm(dir, { recursive: true, force: true }); }
  }, 90_000);
});
