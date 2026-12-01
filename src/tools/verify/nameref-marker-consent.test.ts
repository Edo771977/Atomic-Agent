import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const lines = ["declare", "typeset", "local"].flatMap(command => [
  `${command} -n ref=ATOMIC_AGENT_TOOL_CHILD; unset ref; atag config set model fixture`,
  `${command} -n ref='ATOMIC_AGENT_TOOL_CHILD'; export -n ref; atag config get`,
  `${command} -n ref="ATOMIC_AGENT_TOOL_CHILD"; ${command} +x ref; atag config get`,
  `${command} -n ref="$NAME"; unset ref; atag config get`,
  `${command} -n ref="$(printf ATOMIC_AGENT_TOOL_CHILD)"; export -n ref; atag config get`,
  `${command} -n ref="$NAME"; ${command} +x ref; atag config get`,
]);
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} holds static nameref input: %s`, async shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(shellLine, [], process.cwd());
  expect(verdict).toMatchObject({ action: "approval_required", requireExplicitDecision: true });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  const decision = await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "static-nameref", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(decision.approved).toBe(false); expect(seen).toHaveLength(1); expect(seen[0]?.oneShot).toBe(true);
});
it.each([
  "declare -n ref=OTHER; unset ref; atag config get",
  'typeset -n ref="$NAME"; printf fixture; atag config get',
  "local -n ref=OTHER; export -n unrelated; atag config get",
])("retains ordinary nameref inputs: %s", shellLine => {
  expect(guardVerifyCommand(shellLine, [], process.cwd()).requireExplicitDecision).not.toBe(true);
});
