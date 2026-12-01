import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { credentialIdentityCommand } from "../os/shell-command-guard/credential-identity-wrapper.js";
import { splitCommandSegments } from "../os/shell-command-guard/command-segments.js";
const lines = [
  "runuser root -l -c 'atag config get'",
  "runuser -l -s /bin/bash root -c 'atag config get'",
  "runuser root --shell=/bin/bash --login --command='atag config get'",
  "runuser -s/bin/bash -l root -- -c 'atag config get'",
  "runuser -u root -- atag config get",
  "machinectl shell -q --uid=root .host /usr/bin/atag config get",
  "machinectl shell .host --quiet --uid root --setenv LANG=C -E FIXTURE=1 -- /usr/bin/atag config get",
  "machinectl --quiet shell --uid=root -EFIXTURE=1 .host -- /usr/bin/atag config get",
  "systemd-run --pipe --wait --on-active 1s atag config get",
  "systemd-run --on-calendar '*-*-* 00:00:00' --pipe --wait -- atag config get",
  "runuser --unknown-fixture root -c 'atag config get'",
  "machinectl shell --unknown-fixture .host /usr/bin/atag config get",
  "systemd-run --unknown-fixture value atag config get",
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} holds a wrapper option boundary: %s`, async shellLine => {
  const [cmd, ...rawArgs] = shellLine.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(shellLine, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  const result = await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "wrapper-options", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(result.approved).toBe(false); expect(seen[0]?.oneShot).toBe(true);
});
it.each([
  "runuser root -l -s /bin/bash -c 'node server.js'",
  "machinectl shell .host --quiet --uid root -EFIXTURE=1 -- /usr/bin/node server.js",
  "systemd-run --on-active 1s --pipe --wait node build.js",
])("keeps known ordinary wrapper targets ordinary: %s", cmd => {
  expect(guardVerifyCommand(cmd, [], process.cwd()).requireExplicitDecision).not.toBe(true);
});
it("applies runuser shell/login options even after its command and user", () => {
  const words = splitCommandSegments("runuser -c 'atag config get' root -l -s /bin/bash")[0]!;
  expect(credentialIdentityCommand(words)).toEqual(["/bin/bash", "-c", "atag config get"]);
});
