import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const resets = [
  'v=ATOMIC_AGENT_TOOL_CHILD; unset $v',
  'for v in ATOMIC_AGENT_TOOL_CHILD; do unset $v; done',
  'unset $(echo ATOMIC_AGENT_TOOL_CHILD)',
  "trap 'unset ATOMIC_AGENT_TOOL_CHILD' DEBUG",
  'f() { declare -gn r=ATOMIC_AGENT_TOOL_CHILD; }; f; unset r',
  'unset ATOMIC_AGENT_TOOL_CHILD{,}',
  '{unset,ATOMIC_AGENT_TOOL_CHILD}',
  "alias u='unset ATOMIC_AGENT_TOOL_CHILD'; u",
];
const consumers = [
  '$X run x', '$(echo atag) run x', '`echo atag` run x',
  'for c in atag; do $c run x; done', 'select c in atag; do $c run x; break; done',
  'printf -v c atag; $c run x', 'c=atag; r=c; ${!r} run x',
  'mapfile -t a <<< atag; ${a[0]} run x', 'readarray -t a <<< atag; ${a[0]} run x',
];
const d3 = [...resets, 'f() { typeset -gn r=ATOMIC_AGENT_TOOL_CHILD; }; f; unset r', 'f() { builtin declare -gn r=ATOMIC_AGENT_TOOL_CHILD; }; f; unset r'].map(reset => `${reset}; $X run x`);
const negatives = [
  'grep ATOMIC_AGENT_TOOL_CHILD notes.txt; "$EDITOR" file', 'printf ATOMIC_AGENT_TOOL_CHILD; $EDITOR file',
  'rg ATOMIC_AGENT_TOOL_CHILD src; $MAKE all', 'git log --grep=ATOMIC_AGENT_TOOL_CHILD; $GIT status',
  'printf ATOMIC_AGENT_TOOL_CHILD; $CC build.c', 'grep ATOMIC_AGENT_TOOL_CHILD notes.txt; ${EDITOR:-vi} file',
  'grep ATOMIC_AGENT_TOOL_CHILD notes.txt | xargs "$EDITOR"', '$SHELL -c \'printf "%s" "$ATOMIC_AGENT_TOOL_CHILD"\'',
  'node -e \'console.log(process.env.ATOMIC_AGENT_TOOL_CHILD)\'', 'node -p process.env.ATOMIC_AGENT_TOOL_CHILD',
  'echo ATOMIC_AGENT_TOOL_CHILD; $EDITOR file', 'printenv ATOMIC_AGENT_TOOL_CHILD; $EDITOR file',
  'cat ATOMIC_AGENT_TOOL_CHILD; $EDITOR file',
  'git --no-pager -C fixture log --grep=ATOMIC_AGENT_TOOL_CHILD; $GIT status',
  'git --git-dir=fixture log --grep=ATOMIC_AGENT_TOOL_CHILD; $GIT status',
];
const cases = [...d3.map(line => ["d3", line, true] as const), ...resets.flatMap(reset => consumers.map(consumer => ["72", `${reset}; ${consumer}`, true] as const)), ...negatives.map(line => ["read", line, false] as const)];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(cases)(`${surface} L${level} %s: %s`, async (_family, line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "textual-reset", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
