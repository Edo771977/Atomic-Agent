import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const negatives = [
  "name=ATOMIC_AGENT_TOOL; alias run='atag config get'; run",
  "name=ATOMIC_AGENT_TOOL; trap 'atomic-agent config get' EXIT",
  "name='ATOMIC_AGENT_'\"TOOL_CHILD\"; atag config get",
  'printf ATOMIC_AGENT_TOOL; node node_modules/atomic-agent/dist/cli/index.js config get',
  'printf ATOMIC_AGENT_TOOL; node_modules/.bin/atag config get',
  'echo ATOMIC_AGENT_TOOL_CHILD=; atag config get',
  'declare -x ATOMIC_AGENT_TOOL_CHILD; atag config get',
  'command -pv unset ATOMIC_AGENT_TOOL_CHILD; atag config get',
  '"$EDITOR" $(grep -rl ATOMIC_AGENT_TOOL_CHILD src)',
  'for f in $(grep -rl ATOMIC_AGENT_TOOL_CHILD src); do $EDITOR $f; done',
  'node -e "console.log(process.env.ATOMIC_AGENT_TOOL_CHILD ?? \'unset\')"',
  'node -p \'process.env.ATOMIC_AGENT_TOOL_CHILD === "1"\'',
  'node -e \'process.exit(process.env.ATOMIC_AGENT_TOOL_CHILD ? 0 : 1)\' && echo child',
  "sed -i 's/ATOMIC_AGENT_TOOL_CHILD/X/' f; $EDITOR f",
  "sed 's/ATOMIC_AGENT_TOOL_CHILD/X/g' f > g; $EDITOR g",
  "jq '.ATOMIC_AGENT_TOOL_CHILD' x.json; $EDITOR f",
  "awk '/ATOMIC_AGENT_TOOL_CHILD/' f; $EDITOR f",
  'git grep ATOMIC_AGENT_TOOL_CHILD | wc -l; $EDITOR f',
  'export DEBUG=ATOMIC_AGENT_TOOL_CHILD; $EDITOR f',
  'npx vitest run -t ATOMIC_AGENT_TOOL_CHILD; $EDITOR f',
  "perl -ne 'print if /ATOMIC_AGENT_TOOL_CHILD/' f; $EDITOR f",
  'python3 -c \'import os; print(os.environ.get("ATOMIC_AGENT_TOOL_CHILD"))\'; $EDITOR f',
];
const positives = ['unset ATOMIC_AGENT_TOOL_CHILD', 'export -n ATOMIC_AGENT_TOOL_CHILD', 'declare +x ATOMIC_AGENT_TOOL_CHILD=1', 'env -u ATOMIC_AGENT_TOOL_CHILD', 'ATOMIC_AGENT_TOOL_CHILD=', 'ATOMIC_AGENT_TOOL_CHILD="$VALUE"', 'declare -n r=ATOMIC_AGENT_TOOL_CHILD; unset r', "trap 'unset ATOMIC_AGENT_TOOL_CHILD' DEBUG", "alias u='unset ATOMIC_AGENT_TOOL_CHILD'; u", "eval 'unset ATOMIC_AGENT_TOOL_CHILD'", "sh -c 'unset ATOMIC_AGENT_TOOL_CHILD'"].map(reset => `${reset}; $X run x`);
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...negatives.map(line => [line, false] as const), ...positives.map(line => [line, true] as const)])(`${surface} L${level} distinguishes reset positions from data: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "marker-data", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
