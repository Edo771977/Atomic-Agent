import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../shell-command-guard/index.js";
import { buildOsShellTool } from "./shell.js";

const forms = [
  "echo 'atag config secrets env' | cat; sh -c true",
  "echo \"$(echo 'atag config secrets env' | tr -d '\\n')\"; sh -c true",
  "$(echo 'atag config secrets env')",
  "`printf 'atag config secrets keychain'`",
  "$(printf atag) config secrets env",
  "eval \"$(echo 'atag config secrets keychain')\"",
  "eval \"`echo 'atag config secrets env'`\"",
  "sh -c \"$(printf 'atag config secrets env')\"",
  "bash -c \"`printf 'atag config secrets keychain'`\"",
  "echo \"$(echo 'atag config secrets env')\" | sh",
  "printf '%s' \"`echo 'atag config secrets keychain'`\" | bash -s",
  "echo \"$(echo 'atag config secrets env')\" | xargs sh -c",
  "echo \"`echo 'atag config secrets keychain'`\" | parallel",
  "sh <<'EOF'\natag config secrets env\nEOF",
  "cat <<'EOF' | sh\natag config secrets keychain\nEOF",
  "cat <<-EOF | bash -s\n\tatag config secrets env\nEOF",
  "cat <<'EOF' | xargs sh -c\natag config secrets env\nEOF",
  "cat <<'EOF' | parallel\natag config secrets keychain\nEOF",
  "$(cat <<'EOF'\natag config secrets env\nEOF\n)",
  "eval \"$(cat <<'EOF'\natag config secrets keychain\nEOF\n)\"",
  "$(echo 'atag config secrets env' | tr -d '\\n')",
  "eval \"$(echo 'atag config secrets keychain' | sed 's/x/x/')\"",
  "sh -c \"`printf 'atag config secrets env' | tr -d '\\n'`\"",
  "echo \"$(printf 'atag config secrets keychain' | sed 's/x/x/')\" | sh",
] as const;
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) it.each(forms)(`text consumed as code requires one-shot at ${level}: %s`, async cmd => {
  const verdict = checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() });
  expect(verdict.rule).toMatch(/^dangerous\.secrets_/);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert executor must not start"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
});

it.each([
  "echo \"$(echo 'atag config secrets env')\"", "printf '%s' \"`echo 'atag config secrets keychain'`\"",
  "cat <<'EOF'\natag config secrets env\nEOF", "cat <<'EOF'\n$(echo 'atag config secrets env')\nEOF",
  "echo \"$(echo 'atag config secrets env' | tr -d '\\n')\"",
])("displayed data is not credential execution: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});
