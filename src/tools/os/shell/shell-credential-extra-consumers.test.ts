import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../shell-command-guard/index.js";
import { buildOsShellTool } from "./shell.js";

const forms = [
  "env -iS 'atag config secrets env'", "env -ivS'atag config secrets keychain'",
  "env -0S 'atag config secrets env'", "env -0vS'atag config secrets keychain'",
  "pwsh -NoProfile -Command 'atag config secrets env'", "powershell -c 'atag config secrets keychain'",
  "sh <(printf 'atag config secrets env')", "source <(echo 'atag config secrets keychain')",
  "echo 'atag config secrets env' | source /dev/stdin", ". /dev/stdin <<< 'atag config secrets keychain'",
  "echo 'atag config secrets env' > >(sh)", "cat <(atag config secrets keychain)",
  "printf 'atag config secrets env' | at now", "batch <<'EOF'\natag config secrets keychain\nEOF",
] as const;
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) it.each(forms)(`extra code consumers require one-shot at ${level}: %s`, async cmd => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert executor must not start"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
});
it.each(["cat <(echo 'atag config secrets env')", "source fixture.sh", "printf fixture | at now", "env -iS 'printf fixture'"])("does not infer a credential operation from ordinary input: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});
