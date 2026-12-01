import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("unexpected inert dispatch"); }); });
afterEach(() => vi.restoreAllMocks());
const commands = [
  { cmd: "pkexec atag config set model fixture" },
  { cmd: "pkexec --user root atag run fixture" },
  { cmd: "run0 atag config set model fixture" },
  { cmd: "run0 --user=root --chdir=/synthetic -- atag run fixture" },
  { cmd: "runuser -u root -- atag config set model fixture" },
  { cmd: "runuser --user=root --group=root -- atag run fixture" },
  { cmd: "runuser -u root -g root -- node node_modules/.bin/atag config set model fixture" },
  { cmd: "runuser -u root -- sh -c 'atag config set model fixture'" },
  { cmd: "env -i ./node_modules/atomic-agent/dist/cli/index.js config set model fixture" },
  { cmd: "unset ATOMIC_AGENT_TOOL_CHILD; ./dist/cli/index.js run fixture" },
  { cmd: "runuser", args: ["-u", "root", "--", "atag", "config", "set", "model", "fixture"] },
  { cmd: "env", args: ["-u", "ATOMIC_AGENT_TOOL_CHILD", "/synthetic/atomic-agent/dist/cli/index.js", "run", "fixture"] },
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(commands)(`${surface} ${level} holds identity wrapper or direct agent entry: %j`, async command => {
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => {
    expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
    seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false });
  } });
  gate.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }], add: () => { throw new Error("must not persist"); }, remove: () => false });
  const options = { approvals: gate, approvalRequired: true };
  const ctx = { workingDir: process.cwd(), sessionId: "identity-wrapper-fixture", stepIndex: 0, signal: new AbortController().signal };
  const result = surface === "shell" ? buildOsShellTool(options).run(command, ctx) : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", ...command }, ctx);
  await expect(result).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1); expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
});
it.each(["runuser -u root -- node build.js", "pkexec apt update; $EDITOR fixture", "run0 systemctl restart nginx; node server.js", "env -i ./other/index.js run fixture"])("keeps ordinary identity-wrapper targets ordinary: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
  expect(guardVerifyCommand(shellLine, [], process.cwd()).rule).not.toMatch(/^dangerous\.secrets_/);
});
