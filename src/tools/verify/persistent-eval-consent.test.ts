import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
const reset = [
  "eval 'unset ATOMIC_AGENT_TOOL_CHILD';",
  'eval "export -n ATOMIC_AGENT_TOOL_CHILD" &&',
  "eval \"eval 'unset ATOMIC_AGENT_TOOL_CHILD'\" ||",
  "eval 'builtin unset ATOMIC_AGENT_TOOL_CHILD; printf fixture';",
  "builtin unset ATOMIC_AGENT_TOOL_CHILD &&",
  "command unset ATOMIC_AGENT_TOOL_CHILD;",
  "command unset -v ATOMIC_AGENT_TOOL_CHILD;",
  "command builtin export -n ATOMIC_AGENT_TOOL_CHILD ||",
  "builtin declare +x ATOMIC_AGENT_TOOL_CHILD;",
  "command declare -n ATOMIC_AGENT_TOOL_CHILD=alias;",
  "builtin eval 'export -n ATOMIC_AGENT_TOOL_CHILD';",
  "__marker_subshell_open__; unset ATOMIC_AGENT_TOOL_CHILD; __marker_subshell_close__;",
  '"function" fixture "{"; declare +x ATOMIC_AGENT_TOOL_CHILD; "}";',
];
const target = ['atag config get', '"$CLI" config get', 'node "$ENTRY" config get', 'node node_modules/atomic-agent/dist/cli/index.js config get'];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(reset.flatMap(prefix => target.map(cmd => `${prefix} ${cmd}`)))(`${surface} ${level} holds a persistent eval/builtin reset: %s`, async shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(shellLine, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  const result = await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "static-eval", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(result.approved).toBe(false); expect(seen[0]?.oneShot).toBe(true);
});
it.each([
  "sh -c 'eval \"unset ATOMIC_AGENT_TOOL_CHILD\"; printf fixture'; \"$CLI\" config get",
  "env -i sh -c 'builtin unset ATOMIC_AGENT_TOOL_CHILD; printf fixture'; \"$CLI\" config get",
  "eval 'unset OTHER'; atag config get",
  "command -pv unset ATOMIC_AGENT_TOOL_CHILD; atag config get",
])("keeps unrelated or child-shell changes scoped: %s", shellLine => {
  expect(guardVerifyCommand(shellLine, [], process.cwd()).requireExplicitDecision).not.toBe(true);
});
