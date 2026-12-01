import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const positiveNames = [
  'ATOMIC_AGENT_TOO{L..L}_CHILD', 'ATOMIC_AGENT_TOO{K..M}_CHILD', '{A..A}TOMIC_AGENT_TOOL_CHILD',
  'ATOMIC_AGENT_TOO{M..K}_CHILD', 'ATOMIC_AGENT_TOO{J..N..2}_CHILD', 'ATOMIC_AGENT_TOO{N..J..2}_CHILD',
  'ATOMIC_AGENT_T{OO,EX}{L..L}_CHILD', 'ATOMIC_AGENT_TOOL_CHIL{a..z}',
  'ATOMIC_AGENT_TOOL_CHILD{1..3}', 'ATOMIC_AGENT_TOOL_CHILD{03..01}', 'ATOMIC_AGENT_TOOL_CHILD{-2..2..2}',
  'ATOMIC_AGENT_TO{0..256}', 'ATOMIC_AGENT_TO{000..999..2}',
  'ATOMIC_AGENT_TO{a..z}{A..Z}',
];
const negatives = [
  'unset ATOMIC_AGENT_TOO{K..M..2}_CHILD; $X run x',
  'unset ATOMIC_AGENT_TOO{J..N..3}_CHILD; $X run x',
  'unset {B..Z}TOMIC_AGENT_TOOL_CHILD; $X run x',
  'unset ATOMIC_AGENT_TO{0..255}; $X run x',
  'unset ATOMIC_AGENT_TO{1..16} OTHER{1..17}; $X run x',
];
const cases = [...positiveNames.flatMap(name => [`unset ${name}; atag run x`, `unset ${name}; $X run x`]).map(line => [line, true] as const), ['unset OTHER{0..999}; $X run x', true] as const, ...negatives.map(line => [line, false] as const)];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(cases)(`${surface} L${level} reads bounded brace sequences: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "brace-sequence", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
