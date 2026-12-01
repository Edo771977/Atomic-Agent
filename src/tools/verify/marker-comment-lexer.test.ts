import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { markerLiteralSource } from "../os/shell-command-guard/marker-literal-source.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const prefixes = [String.raw`echo $'a\' #'`, String.raw`echo $'\' #'`, String.raw`x=$'\' #'`, "cat <<'EOF'\n'\nEOF\necho ' #'" ];
const resets = ['v=ATOMIC_AGENT_TOOL_CHILD; unset $v', "trap 'unset ATOMIC_AGENT_TOOL_CHILD' DEBUG", 'unset ATOMIC_AGENT_TOOL_CHILD{,}'];
const review = prefixes.flatMap(prefix => resets.map(reset => `${prefix}; ${reset}; atag run x`));
const additional = [
  `${String.raw`echo $'\\'`}; v=ATOMIC_AGENT_TOOL_CHILD; unset $v; atag run x`,
  `${String.raw`echo $'\x27 #'`}; v=ATOMIC_AGENT_TOOL_CHILD; unset $v; atag run x`,
  "cat <<EOF\n'\nEOF\necho ' #'; v=ATOMIC_AGENT_TOOL_CHILD; unset $v; atag run x",
  "cat <<\"EOF\"\n'\nEOF\necho ' #'; v=ATOMIC_AGENT_TOOL_CHILD; unset $v; atag run x",
];
const negatives = ["cat <<'EOF'\nATOMIC_AGENT_TOOL_CHILD\nEOF\n$EDITOR file", "cat <<EOF\nATOMIC_AGENT_TOOL_CHILD\nEOF\n$EDITOR file", 'atag --version # unset ATOMIC_AGENT_TOOL_CHILD'];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...review.map(line => ["12", line, true] as const), ...additional.map(line => ["extra", line, true] as const), ...negatives.map(line => ["read", line, false] as const)])(`${surface} L${level} %s: %s`, async (_family, line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "marker-comment", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
it.each(["echo 'unfinished # ATOMIC_AGENT_TOOL_CHILD", 'echo $(unfinished # ATOMIC_AGENT_TOOL_CHILD'])("retains the entire ambiguous source: %s", line => {
  expect(markerLiteralSource({ cmd: line, rawArgs: [], cwd: process.cwd(), shellLine: line })).toBe(line);
});
