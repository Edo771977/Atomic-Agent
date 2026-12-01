import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const resets = ['unset ATOMIC_AGENT_TOOL_CHILD', 'export -n ATOMIC_AGENT_TOOL_CHILD', 'declare +x ATOMIC_AGENT_TOOL_CHILD', 'typeset +x ATOMIC_AGENT_TOOL_CHILD', 'ATOMIC_AGENT_TOOL_CHILD=', 'v=ATOMIC_AGENT_TOOL_CHILD; unset $v', 'declare -n r=ATOMIC_AGENT_TOOL_CHILD; unset r'];
const lines = resets.flatMap(reset => [
  `eval "$(echo '${reset}')"; $X run x`,
  `echo '${reset}' > r.sh; . ./r.sh; $X run x`,
  `echo '${reset}; $X run x' | bash`,
  `. <(echo '${reset}'); $X run x`,
]);
const extra = [
  'eval "$(printf \'%s\' \'unset ATOMIC_AGENT_TOOL_CHILD\')"; $X run x',
  'printf \'%s\\n\' \'unset ATOMIC_AGENT_TOOL_CHILD; $X run x\' > "r file.sh"; source "./r file.sh"',
  'printf \'%s\\n\' \'unset ATOMIC_AGENT_TOOL_CHILD; $X run x\' | sh',
  '. <(printf \'%s\' \'unset ATOMIC_AGENT_TOOL_CHILD\'); $X run x',
  "sh <<'EOF'\nunset ATOMIC_AGENT_TOOL_CHILD\n$X run x\nEOF",
  'sh <<EOF\nunset ATOMIC_AGENT_TOOL_CHILD\n$X run x\nEOF',
  "printf '%s' 'unset ATOMIC_AGENT_TOOL_CHILD' '; $X run x' > r.sh; . ./r.sh",
  'eval "$(printf \'unset ATOMIC_AGENT_TOOL_CHILD; %q\' true)"; $X run x',
  'eval "$(echo -e \'unset\\x20ATOMIC_AGENT_TOOL_CHILD\')"; $X run x',
  'env ATOMIC_AGENT_TOOL_CHILD="$VALUE" "$X" run x',
  'env v=ATOMIC_AGENT_TOOL_CHILD sh -c \'unset $v; $X run x\'',
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...lines, ...extra])(`${surface} L${level} holds interpreted marker input: %s`, async line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "interpreted-marker", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(seen[0]?.oneShot).toBe(true);
});
for (const surface of ["shell", "verify"] as const) it.each([
  "echo 'unset ATOMIC_AGENT_TOOL_CHILD' > r.sh; $EDITOR r.sh",
  "echo 'unset ATOMIC_AGENT_TOOL_CHILD' > r.sh; cat r.sh; $EDITOR file",
  "printf '%s' 'ATOMIC_AGENT_TOOL_CHILD' | cat; $EDITOR file",
  "echo 'printf ATOMIC_AGENT_TOOL_CHILD' | sh; $EDITOR file",
  "echo 'printf ATOMIC_AGENT_TOOL_CHILD' > r.sh; . ./r.sh; $EDITOR file",
  "printf 'unset ATOMIC_AGENT_TOOL_CHILD; %q' true; $EDITOR file",
  "echo -e 'unset\\x20ATOMIC_AGENT_TOOL_CHILD'; $EDITOR file",
  "ATOMIC_AGENT_TOOL_CHILD='$VALUE'; $EDITOR file",
  "env ATOMIC_AGENT_TOOL_CHILD='$VALUE' $EDITOR file",
])(`${surface} retains data without interpreted reset code: %s`, line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).not.toBe(true);
});
it("keeps an environment value in direct argv literal", () => {
  expect(checkShellCommandGuard({ cmd: "env", rawArgs: ['ATOMIC_AGENT_TOOL_CHILD=$VALUE', 'atag', 'run', 'x'], cwd: process.cwd() }).requireExplicitDecision).not.toBe(true);
});
