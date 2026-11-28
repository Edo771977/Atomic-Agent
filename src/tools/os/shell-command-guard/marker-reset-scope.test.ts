import { expect, it } from "vitest";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import { checkShellCommandGuard } from "./index.js";
import { guardVerifyCommand } from "../../verify/verify-run-guard.js";

const negative = [
  "sudo apt-get update && node build.js",
  "sudo systemctl restart nginx; node server.js",
  "sudo apt install foo && $EDITOR file",
  "sudo node server.js",
  "sudo $EDITOR /etc/hosts",
  "env -i PATH=/usr/bin node build.js",
  "env -i printf fixture; $EDITOR file",
  "env -u ATOMIC_AGENT_TOOL_CHILD printf fixture && $EDITOR file",
  "ATOMIC_AGENT_TOOL_CHILD= printf fixture; $EDITOR file",
  "env -i node build.js dist/cli/index.js",
  "env -i node ./renamed-agent.js config set model fixture",
  "env -i sh -c 'unset ATOMIC_AGENT_TOOL_CHILD; printf fixture'; $EDITOR file",
  "sudo sh -c 'unset ATOMIC_AGENT_TOOL_CHILD; printf fixture'; $EDITOR file",
  "sh -c 'env -i sh -c \"unset ATOMIC_AGENT_TOOL_CHILD; printf fixture\"; $EDITOR file'",
];
for (const surface of ["shell", "verify"] as const) it.each(negative)(`${surface} keeps reset scope before a level-5 decision: %s`, async shellLine => {
  const verdict = surface === "shell"
    ? checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() })
    : guardVerifyCommand(shellLine, [], process.cwd());
  expect(verdict.rule).not.toMatch(/^dangerous\.secrets_/);
  const gate = new ApprovalGate({ level: 5, emit: () => { throw new Error("unexpected explicit decision for ordinary classifier input"); } });
  const decision = await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", category: verdict.rule.startsWith("dangerous.") ? "shell_dangerous" : "shell", sessionId: "classifier-only", reason: verdict.reason }, { requireExplicitDecision: verdict.rule.startsWith("dangerous.secrets_") });
  expect(decision.approved).toBe(true);
});

it.each([
  'env -i "$CLI" config set model fixture',
  'unset ATOMIC_AGENT_TOOL_CHILD; "$CLI" config set model fixture',
  'ATOMIC_AGENT_TOOL_CHILD= "$CLI" config set model fixture',
  'env -i node "$ENTRY" config set model fixture',
  "sudo node node_modules/.bin/atag config set model fixture",
  "sudo sh -c 'atag config set model fixture'",
  "su -c 'atag config set model fixture'",
  "./node_modules/.bin/atag import codex",
  "npx -p atomic-agent atag import codex",
  "npm exec -p atomic-agent -- atag import codex",
])("retains targeted explicit reset decisions: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  expect(guardVerifyCommand(shellLine, [], process.cwd()).rule).toMatch(/^dangerous\.secrets_/);
});
