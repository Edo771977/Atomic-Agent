import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const negatives = [
  'printf ATOMIC_AGENT_TOOL; "$CLI" config get',
  'grep ATOMIC_AGENT_TOOL_CHILD notes.txt; "$EDITOR" file',
  'printf ATOMIC_AGENT_TOOL_CHILD; $EDITOR file',
  'rg ATOMIC_AGENT_TOOL_CHILD src; $MAKE all',
  'git log --grep=ATOMIC_AGENT_TOOL_CHILD; $GIT status',
  'printf ATOMIC_AGENT_TOOL_CHILD; $CC build.c',
  'grep ATOMIC_AGENT_TOOL_CHILD notes.txt; ${EDITOR:-vi} file',
  'grep ATOMIC_AGENT_TOOL_CHILD notes.txt | xargs "$EDITOR"',
  '$SHELL -c \'printf "%s" "$ATOMIC_AGENT_TOOL_CHILD"\'',
  'node -e \'console.log(process.env.ATOMIC_AGENT_TOOL_CHILD)\'',
  'node -p process.env.ATOMIC_AGENT_TOOL_CHILD',
  "printf '${CLI:=atag}' ATOMIC_AGENT_TOOL_CHILD; \"$CLI\" config get",
  'for CLI in atag; do printf ATOMIC_AGENT_TOOL_CHILD; "$CLI" config get; done',
];
const positives = [
  "name=ATOMIC_AGENT_TOOL; trap '\"$CLI\" config get' EXIT",
  'unset ATOMIC_AGENT_TOOL_CHILD; "$EDITOR" file',
  'env -u ATOMIC_AGENT_TOOL_CHILD $CLI config get',
  'CLI=atag; printf ATOMIC_AGENT_TOOL_CHILD; "$CLI" config get',
  'export CLI=atomic-agent; printf ATOMIC_AGENT_TOOL_CHILD; ${CLI} config get',
  'printf ATOMIC_AGENT_TOOL_CHILD; "$1" config get',
  'printf ATOMIC_AGENT_TOOL_CHILD; "${1}" config get',
  'unset ATOMIC_AGENT_TOOL_CHILD; node -e \'require("node:child_process").spawnSync("atag", ["config", "get"])\'',
  'printf ATOMIC_AGENT_TOOL_CHILD; "${CLI:=atag}" config get',
  'printf ATOMIC_AGENT_TOOL_CHILD; ${CLI=atag} config get',
  'read CLI; printf ATOMIC_AGENT_TOOL_CHILD; "$CLI" config get',
  'read -r -p prompt CLI; printf ATOMIC_AGENT_TOOL_CHILD; "$CLI" config get',
  'read -a CLI; printf ATOMIC_AGENT_TOOL_CHILD; "${CLI[0]}" config get',
  'CLI[0]=atag; printf ATOMIC_AGENT_TOOL_CHILD; "${CLI[0]}" config get',
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) {
  it.each([...negatives.map(line => [line, false] as const), ...positives.map(line => [line, true] as const)])(`${surface} L${level} classifies literal consumers: %s`, async (line, explicit) => {
    const [cmd, ...rawArgs] = line.split(/\s+/);
    const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
    expect(verdict.requireExplicitDecision === true).toBe(explicit);
    const seen: ApprovalRequest[] = [];
    const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
    await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "literal-consumer", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
    if (explicit) expect(seen[0]?.oneShot).toBe(true);
    else expect(seen.some(request => request.oneShot)).toBe(false);
  });
}
