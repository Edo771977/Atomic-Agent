import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../shell-command-guard/index.js";
import { buildOsShellTool } from "./shell.js";

const quote = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'";
const normal = [
  "'at'ag' config sec'rets' env'", '"at"ag" config sec"rets" keychain"',
  "at\\ag\\ con\\fig\\ sec\\rets\\ env",
];
const forms = (shell: string) => [
  ...normal.flatMap(data => ["", "-n1", "-r"].map(mode => `printf '%s\\n' ${quote(data)} | xargs ${mode} ${shell} -c`)),
  ...["-0", "-0n1", "-r0"].map(mode => `printf '%s\\0' 'atag config secrets env' | xargs ${mode} ${shell} -c`),
  `printf '%b' ${quote("'atag config secrets keychain'\\n")} | xargs -n 1 ${shell} -c`,
  `echo 'atag config secrets env'; printf '%s' "$SCRIPT" | xargs -r ${shell} -c`,
  `echo 'atag config secrets env'; cat inert-fixture.txt | xargs -0 ${shell} -c`,
  `printf '%s\\0' ${quote("'atag config secrets env'")} | xargs -0 ${shell} -c`,
  `printf '%s\\0' ${quote("atag\\ config\\ secrets\\ env")} | xargs -0 ${shell} -c`,
];
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) for (const shell of ["sh", "bash"]) it.each(forms(shell))(`xargs literal script ${shell}/${level}: %s`, async cmd => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert execution stub"); });
  const requests: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { requests.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(requests[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
});

it.each([
  "printf '%s\\0' 'echo fixture' | xargs -0 sh -c", "printf '' | xargs -r bash -c",
])("ordinary literal scripts without credential text stay ordinary: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});
