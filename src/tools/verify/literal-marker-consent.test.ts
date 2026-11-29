import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";
vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert" })) }));
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("unexpected dispatch"); }); });
afterEach(() => vi.restoreAllMocks());
const lines = [
  'function f { local ATOMIC_AGENT_TOOL_CHILD; }; f; atag config get',
  'f() { local -n ref=ATOMIC_AGENT_TOOL_CHILD; }; f; unset ref; atag config get',
  'function f { local +x ATOMIC_AGENT_TOOL_CHILD; }; f; atag config get',
  'f() { unset "$name"; }; name=ATOMIC_AGENT_TOOL_CHILD; f; atomic-agent config get',
  "trap 'unset ATOMIC_AGENT_TOOL_CHILD' DEBUG; atag config get",
  "alias clear='unset ATOMIC_AGENT_TOOL_CHILD'; clear; atag config get",
  "name=ATOMIC_AGENT_TOOL; alias run='atag config get'; run",
  "name=ATOMIC_AGENT_TOOL; trap 'atomic-agent config get' EXIT",
  "name=ATOMIC_AGENT_TOOL; trap '\"$CLI\" config get' EXIT",
  '{ declare -n -g ref=ATOMIC_AGENT_TOOL_CHILD; }; unset ref; atag config get',
  'builtin declare -n -g ref=ATOMIC_AGENT_TOOL_CHILD; unset ref; atag config get',
  'command declare -g -n ref=ATOMIC_AGENT_TOOL_CHILD; unset ref; atag config get',
  'prefix=ATOMIC_AGENT_TOOL; declare -n ref="${prefix}_CHILD"; unset ref; atag config get',
  "name='ATOMIC_AGENT_'\"TOOL_CHILD\"; atag config get",
  'unset ATOMIC_AGENT_TO\\OL_CHILD; atag config get',
  "unset ATOMIC_AGENT_TO\\\nOL_CHILD\natag config get",
  'unset ATOMIC_AGENT_TOOL_{CHILD,fixture}; atag config get',
  'printf ATOMIC_AGENT_TOOL; "$CLI" config get',
  'printf ATOMIC_AGENT_TOOL; node node_modules/atomic-agent/dist/cli/index.js config get',
  'printf ATOMIC_AGENT_TOOL; node_modules/.bin/atag config get',
  "sh -c 'unset ATOMIC_AGENT_TOOL_CHILD; printf fixture'; \"$CLI\" config get",
  '(unset ATOMIC_AGENT_TOOL_CHILD); atag config get',
  'command -pv unset ATOMIC_AGENT_TOOL_CHILD; atag config get',
  '(declare -n ref=ATOMIC_AGENT_TOOL_CHILD; unset ref); atag config get',
  "sh -c 'eval \"unset ATOMIC_AGENT_TOOL_CHILD\"; printf fixture'; \"$CLI\" config get",
  "env -i sh -c 'builtin unset ATOMIC_AGENT_TOOL_CHILD; printf fixture'; \"$CLI\" config get",
  'env -u ATOMIC_AGENT_TOOL_CHILD printf fixture && $EDITOR file',
  'ATOMIC_AGENT_TOOL_CHILD= printf fixture; $EDITOR file',
  "env -i sh -c 'unset ATOMIC_AGENT_TOOL_CHILD; printf fixture'; $EDITOR file",
  "sudo sh -c 'unset ATOMIC_AGENT_TOOL_CHILD; printf fixture'; $EDITOR file",
  "sh -c 'env -i sh -c \"unset ATOMIC_AGENT_TOOL_CHILD; printf fixture\"; $EDITOR file'",
  'echo ATOMIC_AGENT_TOOL_CHILD=; atag config get',
  'declare -x ATOMIC_AGENT_TOOL_CHILD; atag config get',
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} holds literal marker evidence before dispatch: %s`, async cmd => {
  const [program, ...rawArgs] = cmd.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: program!, rawArgs, shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(cmd, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled(); seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  gate.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }], add: () => { throw new Error("must not persist"); }, remove: () => false });
  const options = { approvals: gate, approvalRequired: true };
  const ctx = { workingDir: process.cwd(), sessionId: "literal-marker", stepIndex: 0, signal: new AbortController().signal };
  const result = surface === "shell" ? buildOsShellTool(options).run({ cmd }, ctx) : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", cmd }, ctx);
  await expect(result).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1); expect(seen[0]?.oneShot).toBe(true);
  expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
});
for (const surface of ["shell", "verify"] as const) it.each([
  'sudo apt-get update && node build.js', 'sudo systemctl restart nginx; node server.js',
  'sudo apt install foo && $EDITOR file', 'sudo node server.js', 'sudo $EDITOR /etc/hosts', 'env -i PATH=/usr/bin node build.js',
  'declare -n ref=OTHER; unset ref; atag config get', 'typeset -n ref="$NAME"; printf fixture; atag config get',
  'printf ATOMIC_AGENT_TO; atag config get', 'printf ATOMIC_AGENT_TOOL; node build.js',
  "printf ATOMIC_AGENT_TOOL '\"$EDITOR\" file'", 'printf ATOMIC_AGENT_TOOL atag',
  'trap \'declare -n ref="$NAME"; unset ref; atag config get\' EXIT',
  'alias fixture=\'declare -n ref="$NAME"; unset ref; atag config get\'; fixture',
])(`${surface} preserves negative classification without a qualifying command/marker: %s`, shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(shellLine, [], process.cwd());
  expect(verdict.requireExplicitDecision).not.toBe(true);
});
