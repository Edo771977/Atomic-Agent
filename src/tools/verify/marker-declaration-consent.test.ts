import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("inert unexpected dispatch"); }); });
afterEach(() => vi.restoreAllMocks());
const lines = [
  ...["declare", "typeset", "local"].flatMap(command => ["+x", "-n"].flatMap(flag => [
    `${command} ${flag} ATOMIC_AGENT_TOOL_CHILD; atag config set model fixture`,
    `${command} ${flag} ATOMIC_AGENT_TOOL_CHILD=reference; node "$ENTRY" run fixture`,
  ])),
  "bash -c 'declare +x ATOMIC_AGENT_TOOL_CHILD; atag config set model fixture'",
  "f() { local +x ATOMIC_AGENT_TOOL_CHILD; atag config set model fixture; }; f",
  "f() { local -n ATOMIC_AGENT_TOOL_CHILD=reference; atag config set model fixture; }; f",
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} holds marker declaration before dispatch: %s`, async cmd => {
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => {
    expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
    seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false });
  } });
  gate.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }], add: () => { throw new Error("must not persist"); }, remove: () => false });
  const options = { approvals: gate, approvalRequired: true };
  const ctx = { workingDir: process.cwd(), sessionId: "declaration-fixture", stepIndex: 0, signal: new AbortController().signal };
  const result = surface === "shell" ? buildOsShellTool(options).run({ cmd }, ctx) : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", cmd }, ctx);
  await expect(result).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1); expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
});
it.each([
  "declare +x OTHER; atag config get", "typeset -n OTHER=reference; atag config get",
  "local +x OTHER; atag config get", "declare -x ATOMIC_AGENT_TOOL_CHILD; atag config get",
])("does not confuse unrelated declarations with marker removal: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
  expect(guardVerifyCommand(shellLine, [], process.cwd()).rule).not.toMatch(/^dangerous\.secrets_/);
});
