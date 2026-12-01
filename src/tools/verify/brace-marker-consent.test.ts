import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const names = [
  '{ATOMIC_,OTHER}AGENT_TOOL_CHILD', 'ATOMIC_{AGENT,OTHER}_TOOL_CHILD',
  'ATOMIC_AGENT_T{OO,EX}L_CHILD', 'ATOMIC_AGENT_TO{,OTHER}OL_CHILD',
  '{,ATOMIC_}AGENT_TOOL_CHILD', 'ATOMIC_AGENT_{,TOOL}_CHILD',
  'ATOMIC_AGENT_TO{OL_CHILD,}', 'ATOMIC_{AG{ENT,OTHER},OTHER}_TOOL_CHILD',
];
const commands = names.flatMap(name => [
  `unset ${name}; atag config get`, `export -n ${name}; atomic-agent --version`,
  `declare +x ${name}; atag config get`, `typeset -n ref=${name}; unset ref; atag config get`,
  `local +x ${name}; node node_modules/atomic-agent/dist/cli/index.js config get`,
  `env -u ${name} atag config get`, `set ${name}=; atag config get`,
]);
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(commands)(`${surface} L${level} recognizes internal marker alternatives: %s`, async line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "brace-marker", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(seen[0]?.oneShot).toBe(true);
});
it.each(['unset ATOMIC_{AGENT,OTHER}_TUBE_CHILD; atag config get', 'unset {ATOMIC_AGENT_TO,OL_CHILD}; atag config get', 'printf ATOMIC_AGENT_T{OO,EX}L_CHILD; node build.js'])("retains non-marker alternatives and ordinary files: %s", line => {
  expect(guardVerifyCommand(line, [], process.cwd()).requireExplicitDecision).not.toBe(true);
});
