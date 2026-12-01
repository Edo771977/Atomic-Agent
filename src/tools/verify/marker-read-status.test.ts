import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const reads = ['echo $ATOMIC_AGENT_TOOL_CHILD', 'printf "%s" "$ATOMIC_AGENT_TOOL_CHILD"', 'env | grep ATOMIC_AGENT_TOOL_CHILD', 'printenv ATOMIC_AGENT_TOOL_CHILD', 'git log --grep=ATOMIC_AGENT_TOOL_CHILD', 'cat ATOMIC_AGENT_TOOL_CHILD'];
const negatives = reads.flatMap(read => ['atag --version', 'atag status'].map(command => `${read}; ${command}`));
const positives = ['unset ATOMIC_AGENT_TOOL_CHILD; atag status', 'env -u ATOMIC_AGENT_TOOL_CHILD atag --version', 'echo $ATOMIC_AGENT_TOOL_CHILD; atag import fixture', 'printf -v ATOMIC_AGENT_TOOL_CHILD ""; atag status'];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...negatives.map(line => [line, false] as const), ...positives.map(line => [line, true] as const)])(`${surface} L${level} preserves marker reads before status/version: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "marker-read", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
