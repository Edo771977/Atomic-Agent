import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const lines = ["'EOF'", "EOF"].flatMap(delimiter => [".", "source"].flatMap(reader => ["atag run x", "$X run x"].flatMap(consumer => [
  `cat <<${delimiter} > r.sh\nunset ATOMIC_AGENT_TOOL_CHILD\nEOF\n${reader} ./r.sh; ${consumer}`,
  `cat <<${delimiter} > r.sh\nunset ATOMIC_AGENT_TOOL_CHILD\n${consumer}\nEOF\n${reader} ./r.sh`,
])));
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} L${level} source a written heredoc: %s`, async line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "heredoc-file-marker", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(seen[0]?.oneShot).toBe(true);
});
for (const surface of ["shell", "verify"] as const) it.each([
  "cat <<'EOF' > r.sh\nunset ATOMIC_AGENT_TOOL_CHILD\nEOF\ncat r.sh; $EDITOR file",
  "cat <<'EOF' > r.sh\nprintf ATOMIC_AGENT_TOOL_CHILD\nEOF\n. ./r.sh; $EDITOR file",
])(`${surface} retains heredoc data without interpreted reset: %s`, line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).not.toBe(true);
});
