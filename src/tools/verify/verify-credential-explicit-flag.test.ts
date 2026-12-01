import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { guardVerifyRun } from "./verify-run-guard.js";
import { parseVerifyRunArgs } from "./verify-run-args.js";
import { runVerify } from "./run-verify.js";
import { VERIFY_TOOL_EXECUTION, type ToolExecutionContext } from "../../approval/tool-execution-context.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());
const lines = [
  "atag $A secrets status", "env -u ATOMIC_AGENT_TOOL_CHILD atag $A secrets status",
  "unset ATOMIC_AGENT_TOOL_CHILD; atag $A secrets status", "env -i atag $A secrets status",
  "ATOMIC_AGENT_TOOL_CHILD= atag $A secrets status", "sudo atag $A secrets status",
  "env -u ATOMIC_AGENT_TOOL_CHILD sudo atag $A secrets status",
];
it.each(lines)("explicit consent survives the selected reason: %s", shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  const verdict = checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() });
  expect(verdict).toMatchObject({ requireExplicitDecision: true });
  if (shellLine === lines[0]) expect(verdict.rule).toBe("dangerous.skill_approval_origin");
});
for (const level of [1, 5] as const) for (const surface of ["shell", "verify"] as const) it.each(lines)(`computed status needs one-shot before ${surface} dispatch at ${level}: %s`, async cmd => {
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert dispatch stub"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  gate.setRules({ list: () => [{ id: "fixture", createdAt: "", source: "user", decision: "allow", tool: surface === "shell" ? "os.shell.run" : "verify.run" }], add: () => { throw Error("must not persist"); }, remove: () => false });
  const context = { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
  if (surface === "shell") await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, context)).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  else await expect(buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never }).run({ kind: "command", cmd }, context)).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
  expect(runVerify).not.toHaveBeenCalled();
});
for (const level of [1, 5] as const) it.each(["argv", "shell"])(`verify requested marker reset retains explicit consent at ${level}/%s`, async form => {
  const spec = { kind: "command", cmd: form === "argv" ? "atag" : lines[0], ...(form === "argv" ? { args: ["$A", "secrets", "status"] } : {}), env: { ATOMIC_AGENT_TOOL_CHILD: "" } } as const;
  expect(guardVerifyRun(parseVerifyRunArgs(spec), process.cwd()).dangerous[0]?.verdict).toMatchObject({ requireExplicitDecision: true });
  const seen: ApprovalRequest[] = [], add = vi.fn();
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); } });
  gate.setRules({ list: () => [{ id: "fixture", createdAt: "", source: "user", decision: "allow", tool: "verify.run" }], add, remove: () => false });
  const result = buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never }).run(spec, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal });
  await new Promise(resolve => setImmediate(resolve));
  const before = vi.mocked(runVerify).mock.calls.length;
  if (seen[0]) gate.resolve({ approvalId: seen[0].approvalId, approved: true, grant: "always" });
  await result;
  expect(before).toBe(0);
  expect(seen[0]).toMatchObject({ oneShot: true });
  expect(add).not.toHaveBeenCalled();
  expect(runVerify).toHaveBeenCalledOnce();
  const authorized = vi.mocked(runVerify).mock.calls[0]![0] as unknown as { [VERIFY_TOOL_EXECUTION]: ToolExecutionContext };
  expect(authorized[VERIFY_TOOL_EXECUTION].explicitCredits).toBe(1);
});
