import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const lines = ["declare", "typeset", "local"].flatMap(declaration => ["+x", "-g +x"].flatMap(options => [
  `${declaration} ${options} ATOMIC_AGENT_TOOL_CHILD=1`,
  `f() { ${declaration} ${options} ATOMIC_AGENT_TOOL_CHILD=1; }; f`,
].flatMap(reset => ["atag run x", "atag config set fixture value", "$X run x"].map(command => `${reset}; ${command}`))));
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} L${level} retains +x over a nonempty value: %s`, async line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "unexport-value", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(seen[0]?.oneShot).toBe(true);
});
