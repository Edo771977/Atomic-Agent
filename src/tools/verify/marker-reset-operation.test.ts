import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const marker = "ATOMIC_AGENT_TOOL_CHILD";
const resets = [
  `read -r v <<< ${marker}; unset $v`,
  `while read v; do unset $v; done <<< ${marker}`,
  `IFS=, read a b <<< x,${marker}; unset $b`,
  `v=(${marker}); unset \${v[0]}`,
  `mapfile -t a <<< 'unset ${marker}'; eval "\${a[0]}"`,
  `readarray -t a <<< 'unset ${marker}'; eval "\${a[0]}"`,
  `f() { unset $1; }; f ${marker}`,
  `local_unset() { unset "$1"; }; local_unset ${marker}`,
  `function f { builtin unset "$1"; }; f ${marker}`,
  `a='unset ${marker}'; $a`,
  `a=unset; $a ${marker}`,
  `for d in declare; do $d -n r=${marker}; done; unset r`,
  `alias d='declare -n'; d r=${marker}; unset r`,
  `{declare,-n,r=${marker}}; unset r`,
  `declare -n{,} r=${marker}; unset r`,
  `declare -a ${marker}`,
  `declare -A ${marker}`,
  `mapfile ${marker} < /dev/null`,
  `readarray ${marker}`,
  `read -a ${marker} <<< ''`,
  `mapfile -t ${marker} <<< ''`,
  `export -np ${marker}`,
  `export -pn ${marker}`,
  `export -n -p ${marker}`,
  `export -p -n ${marker}`,
  `declare -gn r=${marker}; unset r`,
  `declare -ng r=${marker}; unset r`,
  `typeset -gn r=${marker}; unset r`,
  `typeset -ng r=${marker}; unset r`,
  `f() { local -n r=$1; unset r; }; f ${marker}`,
  `f() { local -gn r=$1; unset r; }; f ${marker}`,
  `n=${marker}; readonly -a $n`,
  `n=${marker}; export -np $n`,
  `echo 'unset ${marker}' > r.sh; BASH_ENV=r.sh bash -c 'atag run x'`,
  `echo 'unset ${marker}' > r.sh; ENV=r.sh sh -ic 'atag run x'`,
  `printf -v a '%s' 'unset ${marker}'; eval "$a"`,
  `n=${marker}; env -u "$n" atag run x`,
  `n=${marker}; env --unset="$n" atag run x`,
  `f() { eval "$1"; }; f 'unset ${marker}'`,
  `f() { trap "$1" DEBUG; }; f 'unset ${marker}'`,
  `r='unset ${marker}'; alias u="$r"; u`,
  `n=${marker}; command export -pn "$n"`,
  `n=${marker}; builtin typeset +x "$n"`,
  `n=${marker}; builtin local +x "$n"`,
  `unset $(printf '%s' ${marker})`,
];
const consumers = ["atag run x", "$X run x"];
const environmentResets = [
  `printf ${marker}; env --unset="$n" $X run x`,
  `printf ${marker}; env -u"$n" $X run x`,
  `printf ${marker}; env -u "$n" $X run x`,
  `echo 'unset ${marker}' > r.sh; env BASH_ENV=r.sh bash -c 'atag run x'`,
  `echo 'unset ${marker}' > r.sh; env ENV=r.sh sh -ic 'atag run x'`,
  `alias u=unset; u ${marker}; atag run x`,
  `alias u=unset; u ${marker}; $X run x`,
  `alias u='export -n'; u ${marker}; atag run x`,
  `alias u='export -n'; u ${marker}; $X run x`,
  `alias d='declare -n'; d r=${marker}; atag run x`,
  `alias d='declare -n'; d r=${marker}; $X run x`,
];
const negatives = [
  '"$EDITOR" $(grep -rl ATOMIC_AGENT_TOOL_CHILD src)',
  'for f in $(grep -rl ATOMIC_AGENT_TOOL_CHILD src); do $EDITOR $f; done',
  'node -e "console.log(process.env.ATOMIC_AGENT_TOOL_CHILD ?? \'unset\')"',
  'node -p \'process.env.ATOMIC_AGENT_TOOL_CHILD === "1"\'',
  'node -e \'process.exit(process.env.ATOMIC_AGENT_TOOL_CHILD ? 0 : 1)\' && echo child',
  "sed -i 's/ATOMIC_AGENT_TOOL_CHILD/X/' f; $EDITOR f",
  "sed 's/ATOMIC_AGENT_TOOL_CHILD/X/g' f > g; $EDITOR g",
  "jq '.ATOMIC_AGENT_TOOL_CHILD' x.json; $EDITOR f",
  "awk '/ATOMIC_AGENT_TOOL_CHILD/' f; $EDITOR f",
  'git grep ATOMIC_AGENT_TOOL_CHILD | wc -l; $EDITOR f',
  'export DEBUG=ATOMIC_AGENT_TOOL_CHILD; $EDITOR f',
  'npx vitest run -t ATOMIC_AGENT_TOOL_CHILD; $EDITOR f',
  "perl -ne 'print if /ATOMIC_AGENT_TOOL_CHILD/' f; $EDITOR f",
  'python3 -c \'import os; print(os.environ.get("ATOMIC_AGENT_TOOL_CHILD"))\'; $EDITOR f',
  ...["grep", "rg", "echo", "printf", "printenv", "cat", "git grep", "git log --grep=", "sed -n", "awk"].map(program => `${program} ${marker}; $EDITOR f`),
  ...["echo", "printf", "grep", "rg", "cat", "printenv"].flatMap(program => ["atag status", "atag --version", "$EDITOR file", "node build.js", "$MAKE all", "$CC build.c"].map(consumer => `${program} ${marker}; ${consumer}`)),
  `echo 'unset ${marker}'; $EDITOR file`,
  `env echo -u ${marker}; $EDITOR file`,
  `command -pv unset ${marker}; $EDITOR file`,
  `DEBUG=${marker}; $EDITOR file`,
];
const cases = [...resets.flatMap(reset => consumers.map(consumer => [`${reset}; ${consumer}`, true] as const)), ...environmentResets.map(line => [line, true] as const), ...negatives.map(line => [line, false] as const)];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(cases)(`${surface} L${level} reset operation: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "marker-reset-operation", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
