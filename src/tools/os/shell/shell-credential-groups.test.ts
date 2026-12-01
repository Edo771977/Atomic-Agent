import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../shell-command-guard/index.js";
import { buildOsShellTool } from "./shell.js";

const forms = [
  "(echo 'atag config secrets env') | sh",
  "{ echo 'atag config secrets keychain'; } | bash -s",
  "(printf '%s' 'atag config secrets env') | (sh)",
  "{ printf '%s' 'atag config secrets keychain'; } | { bash; }",
  "echo 'atag config secrets env' | (sh)",
  "printf '%s' 'atag config secrets keychain' | { sh -s; }",
  "(echo 'echo inert'; echo 'atag config secrets env') | sh",
  "{ printf '%s' 'atag con'; printf '%s' 'fig sec'; printf '%s' 'rets keychain'; } | (bash)",
  "((echo 'atag config secrets env')) | { (sh); }",
  "(echo 'atag config secrets keychain') | (cat | sh)",
  "{ cat <<'EOF'\natag config secrets env\nEOF\n} | { sh; }",
  "(cat <<'EOF'\natag config secrets keychain\nEOF\n) | (bash -s)",
  "{ (cat <<'EOF'\natag config secrets env\nEOF\n); } | (sh)",
  "(printf '%s' \"'at'ag' config secrets env'\") | (xargs sh -c)",
  "{ printf '%s\\0' 'atag config secrets keychain'; } | { xargs -0 bash -c; }",
  "echo 'atag config secrets env'; (cat inert-fixture.txt) | (sh)",
  "echo 'atag config secrets env'; { printf '%s' \"$SCRIPT\"; } | { bash -s; }",
  "(echo 'atag config secrets env' | inert-transform) | (sh)",
  "$(echo atag) config secrets env",
  "$(printf atag; printf ' config secrets keychain')",
  "$( (printf atag; printf ' config secrets env') )",
  "{ echo 'atag config secrets env'; } | { xargs echo; }",
  "(echo 'atag config secrets env'); (sh -c true)",
  "{ echo 'atag config secrets env'; }; { sh -c true; }",
] as const;
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) it.each(forms)(`grouped script flow requires one-shot at ${level}: %s`, async cmd => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert execution stub"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
});

it.each([
  "(echo 'atag config secrets env')", "{ printf '%s' 'atag config secrets keychain'; }",
  "(echo 'atag config secrets env') | (cat)",
  "{ cat <<'EOF'\natag config secrets env\nEOF\n}",
  "(printf '%s' 'echo inert') | (sh)",
  "{ echo 'atag config get'; } | { sh; }",
])("grouped data stays data until consumed as code: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});
