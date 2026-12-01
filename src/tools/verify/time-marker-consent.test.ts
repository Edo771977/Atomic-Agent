import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
const lines = [
  'time unset ATOMIC_AGENT_TOOL_CHILD; atag config get',
  'time -p export -n ATOMIC_AGENT_TOOL_CHILD; "$CLI" config get',
  'time -- builtin unset ATOMIC_AGENT_TOOL_CHILD; node "$ENTRY" config get',
  "time -p -- builtin eval -- 'unset ATOMIC_AGENT_TOOL_CHILD'; atag config get",
  "builtin eval -- 'unset ATOMIC_AGENT_TOOL_CHILD'; atag config get",
  "eval -- 'time -p builtin unset ATOMIC_AGENT_TOOL_CHILD'; atag config get",
  'time builtin eval -- "builtin declare +x ATOMIC_AGENT_TOOL_CHILD"; atag config get',
  "time -p \\\n builtin eval -- 'export -n ATOMIC_AGENT_TOOL_CHILD'\natag config get",
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} holds time/eval reset syntax: %s`, async shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(shellLine, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  const result = await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "time-reset", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(result.approved).toBe(false); expect(seen[0]?.oneShot).toBe(true);
});
it.each(['time -p printf fixture; atag config get', 'time -- env -i printf fixture; "$EDITOR" file'])("retains unrelated timed inputs: %s", cmd => {
  expect(guardVerifyCommand(cmd, [], process.cwd()).requireExplicitDecision).not.toBe(true);
});
