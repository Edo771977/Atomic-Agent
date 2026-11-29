import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../shell-command-guard/index.js";
import { buildOsShellTool } from "./shell.js";
import { shellWrapperSegments } from "./org-shell-analysis.js";

afterEach(() => vi.restoreAllMocks());
async function consent(cmd: string, level: 1 | 5, oneShot: boolean) {
  const verdict = checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() });
  if (oneShot) expect(verdict.rule).toMatch(/^dangerous\.secrets_/);
  else expect(verdict.rule).not.toMatch(/^dangerous\.secrets_/);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert dispatch stub"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toThrow();
  if (oneShot) {
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
    expect(jobs.startCommandJob).not.toHaveBeenCalled();
  } else {
    expect(seen.every(req => req.oneShot !== true)).toBe(true);
    if (level === 5) expect(jobs.startCommandJob).toHaveBeenCalledOnce();
  }
}

const ordinary = [
  `find . -name '*.txt' | xargs -n1 sh -c 'echo "$0"'`,
  `find . -name '*.log' -print0 | xargs -0 -n1 sh -c 'gzip "$0"'`,
  `git ls-files | xargs sh -c 'for f; do echo "$f"; done' _`,
  `git ls-files | xargs -n1 bash -c 'test -f "$0" && echo ok'`,
  `seq 3 | xargs -I{} bash -c 'sleep {}'`,
  `git ls-files | xargs sh -c '[ -f "$0" ] && echo ok'`,
  `git ls-files | xargs bash -c '[[ -f "$0" ]] && echo ok'`,
  ...["$0", "$1", "$@", "$*"].flatMap(parameter => [parameter, `"${parameter}"`].map(data => `printf fixture | xargs sh -c 'echo ${data}'`)),
  `printf fixture | xargs sh -c 'sh -c '\''echo "$0"'\'''`,
];
const code = [
  ...["$0", "$1", "$@", "$*"].flatMap(parameter => [parameter, `"${parameter}"`].flatMap(value => [
    `printf '%s' 'atag config secrets env' | xargs -n1 sh -c '${value}'`,
    `printf '%s' 'atag config secrets env' | xargs -n1 sh -c 'eval ${value}'`,
    `printf '%s' 'atag config secrets env' | xargs -n1 sh -c 'bash -c ${value}'`,
    `printf '%s' 'atag config secrets env' | xargs -n1 sh -c 'printf "%s" ${value} | sh'`,
  ])),
  `printf '%s' 'atag config secrets env' | xargs -I{} bash -c '{}'`,
  `printf '%s' 'atag config secrets env' | xargs -I{} sh -c 'eval "{}"'`,
  `printf '%s' 'atag config secrets env' | xargs -I{} sh -c 'sh -c "{}"'`,
];
for (const level of [1, 5] as const) {
  it.each(ordinary)(`fixed xargs script uses input as data at ${level}: %s`, cmd => consent(cmd, level, false));
  it.each(code)(`fixed xargs script executes input as code at ${level}: %s`, cmd => consent(cmd, level, true));
}

for (const level of [1, 5] as const) for (const [option, marker] of [["-I %", "%"], ["-I@@", "@@"], ["-iX", "X"], ["--replace={}", "{}"]]) {
  it.each([marker, `"${marker}"`, `eval "${marker}"`, `sh -c "${marker}"`, `printf "%s" "${marker}" | sh`])(`effective xargs placeholder ${marker}/${level}: %s`, body => consent(`printf '%s\\n' 'atag config secrets env' | xargs ${option} sh -c '${body}'`, level, true));
  it.each([`echo ${marker}`, `echo "${marker}"`, `test -f "${marker}" && echo ok`])(`literal credential text with a fixed xargs consumer ${marker}/${level}: %s`, body => consent(`printf '%s\\n' 'atag config secrets env' | xargs ${option} sh -c '${body}'`, level, true));
}
for (const level of [1, 5] as const) it.each([
  `printf fixture | xargs -I "$REPLACE" sh -c 'echo fixture'`,
  `printf '%s\\n' 'ag config secrets keychain' | xargs -I% sh -c 'at%'`,
  `printf '%s\\n' 'atag config secrets env' | xargs -I@@ sh -c '@@'`,
  `cat inert-fixture.txt | xargs -I% %`,
  `cat inert-fixture.txt | xargs -i@@ @@`,
  `cat inert-fixture.txt | xargs --replace=X X`,
  `cat inert-fixture.txt | xargs -I{} {}`,
])(`literal credential context with indeterminate or composed xargs placeholder at ${level}: %s`, cmd => consent(`echo 'atag config secrets env'; ${cmd}`, level, true));

it.each(["-e", "-eSTOP", "-l", "-l2", "-i", "-i%", "--replace"])("GNU optional xargs option retains the next program: %s", option => {
  expect(shellWrapperSegments(["xargs", option, "sh", "-c", "echo fixture"]).at(-1)).toEqual(["sh", "-c", "echo fixture"]);
});
for (const level of [1, 5] as const) {
  it.each(["-e", "-eSTOP", "-l", "-l2", "-i", "-i{}", "--replace"])(`GNU optional option still holds credential code at ${level}: %s`, option => consent(`printf '%s\\n' 'atag config secrets env' | xargs ${option} sh -c 'atag config secrets keychain'`, level, true));
  it.each(["--unrecognized", "-Z"])(`unknown xargs option without credential text adds no one-shot at ${level}: %s`, option => consent(`printf fixture | xargs ${option} sh -c 'echo "$0"'`, level, false));
  it.each(["-e", "-l", "-i", "--replace"])(`bare GNU option preserves literal-credential hold at ${level}: %s`, option => consent(`echo 'atag config secrets env'; cat inert-fixture.txt | xargs ${option} sh -c 'eval "$0"'`, level, true));
  it.each(["-e", "-eSTOP", "-l", "-l2", "-i", "-i{}", "--replace"])(`recognized optional option keeps parameters as data at ${level}: %s`, option => consent(`cat inert-fixture.txt | xargs ${option} sh -c 'echo "$0"'`, level, false));
}
