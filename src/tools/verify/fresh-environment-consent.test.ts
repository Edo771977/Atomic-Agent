import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
const lines = [
  "runuser -l root -c 'atag config set model fixture'",
  "runuser - root -c 'atag config set model fixture'",
  "runuser --login root --command='atag config set model fixture'",
  "systemd-run --pipe --wait atag config set model fixture",
  "systemd-run --user --unit fixture --property Type=exec --pipe --wait -- atag config get",
  "systemd-run --pipe --wait sh -c 'atag config get'",
  "machinectl shell root@.host /usr/bin/atag config set model fixture",
  "machinectl --uid root --setenv LANG=C shell .host /usr/bin/atag config get",
  "machinectl shell .host /bin/sh -c 'atag config get'",
  'pkexec env -i "$CLI" config get',
  'runuser -u root -- env -u ATOMIC_AGENT_TOOL_CHILD "$CLI" config get',
  'systemd-run --scope env -i "$CLI" config get',
  "runuser -l root -c 'env -i \"$CLI\" config get'",
  "machinectl shell .host /bin/sh -c 'env -i \"$CLI\" config get'",
  "runuser -l root -c '\"$CLI\" config get'",
  "runuser root -l -s /bin/bash -c '${CLI} config get'",
  "runuser -c '\"$CLI\" config get' root -l",
  "runuser - root -c '$(printf atag) config get'",
  'systemd-run --pipe --wait "$CLI" config get',
  'systemd-run --user --on-active 1s --pipe --wait ${CLI} config get',
  'machinectl shell .host -- "$CLI" config get',
  "machinectl shell --uid root -q .host /bin/bash -c '\"$CLI\" config get'",
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} holds static new-environment input: %s`, async shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(shellLine, [], process.cwd());
  expect(verdict).toMatchObject({ action: "approval_required", requireExplicitDecision: true });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  const decision = await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "static-wrapper", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(decision.approved).toBe(false); expect(seen[0]?.oneShot).toBe(true);
});
it.each([
  "runuser -l root -c 'node server.js'", "systemd-run --pipe --wait node build.js",
  "machinectl shell .host /usr/bin/node server.js", "systemd-run --scope atag config get",
  "systemd-run --pipe --wait printf fixture; $EDITOR file", "machinectl shell .host /usr/bin/printf fixture; $EDITOR file",
  'runuser -u root -- "$EDITOR" file', 'systemd-run --scope "$EDITOR" file',
])("keeps ordinary new-environment input scoped: %s", shellLine => {
  expect(guardVerifyCommand(shellLine, [], process.cwd()).requireExplicitDecision).not.toBe(true);
});
