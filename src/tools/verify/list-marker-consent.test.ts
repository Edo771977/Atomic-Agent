import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const positives = [
  ...["-exec", "-execdir", "-ok", "-okdir"].flatMap(option => [
    `unset ATOMIC_AGENT_TOOL_CHILD; find . ${option} atag config get {} \\;`,
    `env -u ATOMIC_AGENT_TOOL_CHILD find . ${option} atomic-agent config get {} +`,
    `find . ${option} atag import {} \\;`,
  ]),
  'unset ATOMIC_AGENT_TOOL_CHILD; find . -exec "$CLI" config get {} \\;',
  'unset ATOMIC_AGENT_TOOL_CHILD; find . -exec printf fixture \\; -exec atag config get {} \\;',
  'unset ATOMIC_AGENT_TOOL_CHILD; xargs -n 1 atag config get',
  'unset ATOMIC_AGENT_TOOL_CHILD; parallel -j 2 atomic-agent config get ::: fixture',
];
const negatives = [
  ...["-exec", "-execdir", "-ok", "-okdir"].map(option => `printf ATOMIC_AGENT_TOOL_CHILD; find . ${option} atag config get {} \\;`),
  'printf ATOMIC_AGENT_TOOL_CHILD; find . -exec printf fixture \\; -exec atag config get {} \\;',
  'printf ATOMIC_AGENT_TOOL_CHILD; xargs -n 1 atag config get',
  'printf ATOMIC_AGENT_TOOL_CHILD; parallel -j 2 atomic-agent config get ::: fixture',
  'printf ATOMIC_AGENT_TOOL_CHILD; find . -name atag -print',
  'printf ATOMIC_AGENT_TOOL_CHILD; find . -exec printf atag config get {} \\;',
  'printf ATOMIC_AGENT_TOOL_CHILD; find . -exec "$EDITOR" {} \\;',
  'printf ATOMIC_AGENT_TOOL_CHILD; xargs "$EDITOR"',
  'printf ATOMIC_AGENT_TOOL_CHILD; parallel "$EDITOR" ::: fixture',
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...positives.map(line => [line, true] as const), ...negatives.map(line => [line, false] as const)])(`${surface} L${level} classifies list command operands: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "list-marker", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
