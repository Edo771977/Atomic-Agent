import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { markerLiteralSource } from "../os/shell-command-guard/marker-literal-source.js";

const negatives = [
  "printf '# ATOMIC_AGENT_TOOL_CHILD'; atag config get",
  'printf \\#ATOMIC_AGENT_TOOL_CHILD; atag config get',
  'printf fixture#ATOMIC_AGENT_TOOL_CHILD; atag config get',
  'env | grep ATOMIC_AGENT_TOOL_CHILD; atag config get',
  'ATOMIC_AGENT_TOOL_CHILD=1 atag --version',
  'ATOMIC_AGENT_TOOL_CHILD=1; atag config get',
  'export ATOMIC_AGENT_TOOL_CHILD=1; atag config get',
  'declare -x ATOMIC_AGENT_TOOL_CHILD=fixture; atag config get',
  'env ATOMIC_AGENT_TOOL_CHILD=fixture atag config get',
  'env -u OTHER ATOMIC_AGENT_TOOL_CHILD=fixture atag --version',
  'env | grep ATOMIC_AGENT_TOOL_CHILD; atag --version',
  'printenv ATOMIC_AGENT_TOOL_CHILD; atomic-agent --version',
  'atag --version # ATOMIC_AGENT_TOOL_CHILD',
  'atag config get # unset ATOMIC_AGENT_TOOL_CHILD',
  '# unset ATOMIC_AGENT_TOOL_CHILD\natag --version',
  'printf fixture;# unset ATOMIC_AGENT_TOOL_CHILD\natag --version',
  "sh -c 'atag --version # unset ATOMIC_AGENT_TOOL_CHILD'",
  'atag --version # ATOMIC_AGENT_TOOL_CHILD $(unterminated',
  "alias probe='atag --version # ATOMIC_AGENT_TOOL_CHILD'; probe",
];
const positives = [
  'ATOMIC_AGENT_TOOL_CHILD= atag --version',
  'ATOMIC_AGENT_TOOL_CHILD="$VALUE" atag --version',
  'unset ATOMIC_AGENT_TOOL_CHILD; atag --version',
  'env -u ATOMIC_AGENT_TOOL_CHILD atag --version',
  'export -n ATOMIC_AGENT_TOOL_CHILD; atag --version',
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...negatives.map(line => [line, false] as const), ...positives.map(line => [line, true] as const)])(`${surface} L${level} distinguishes marker mentions and resets: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "marker-mention", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
it("keeps a direct argv hash argument as data", () => {
  const input = { cmd: "atag", rawArgs: ["config", "get", "# ATOMIC_AGENT_TOOL_CHILD"], cwd: process.cwd() };
  expect(markerLiteralSource(input)).toContain("# ATOMIC_AGENT_TOOL_CHILD");
  expect(checkShellCommandGuard(input).requireExplicitDecision).not.toBe(true);
});
