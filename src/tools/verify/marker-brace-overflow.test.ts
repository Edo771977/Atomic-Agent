import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const names = [`{${Array.from({ length: 300 }, (_value, index) => `X${index}`).join(",")},A}TOMIC_AGENT_TOOL_CHILD`, '{A..Z}{A..Z}OMIC_AGENT_TOOL_CHILD', 'ATOMIC_A{A..Z}{A..Z}NT_TOOL_CHILD', 'ATOM{A..Z}{A..Z}_AGENT_TOOL_CHILD'];
const positives = names.flatMap(name => [`unset ${name}`, `export -n ${name}`, `declare +x ${name}`, `env -u ${name}`].flatMap(reset => [`${reset} atag run x`, `${reset}; $X run x`].map((line, index) => index === 0 && !reset.startsWith("env ") ? `${reset}; atag run x` : line)));
const negatives = [...names.map(name => `printf '%s' '${name}'; $EDITOR file`), 'unset {A..P}{A..P}OMIC_AGENT_TOOL_CHILD; $X run x', 'unset ATOMIC_AGENT_TO{1..16} OTHER{1..17}; $X run x'];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...positives.map(line => [line, true] as const), ...negatives.map(line => [line, false] as const)])(`${surface} L${level} bounds reset operands without a literal prefix: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "marker-overflow", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
