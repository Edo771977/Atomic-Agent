import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { lexShellLine } from "../os/shell-command-guard/shell-line-lexer.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const prefix = String.raw`echo $'\'' #'`;
const positives = [`${prefix}; v=ATOMIC_AGENT_TOOL_CHILD; unset $v; atag run x`, `${prefix}; atag import x`, `${String.raw`printf '%s' $'\'' #'`}; atag import x`];
const negatives = [String.raw`printf '%s' $'atag import x # data'`, String.raw`printf '%s' $'data; atag import x # ordinary'`, String.raw`echo $'a#b'; $EDITOR file`];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each([...positives.map(line => [line, true] as const), ...negatives.map(line => [line, false] as const)])(`${surface} L${level} unions POSIX quote interpretations: %s`, async (line, explicit) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision === true).toBe(explicit);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "posix-ansi", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
  else expect(seen.some(request => request.oneShot)).toBe(false);
});
it("retains the command under the POSIX reading while preserving the ANSI-C reading", () => {
  const line = `${prefix}; atag import x`;
  const words = (ansi: boolean) => lexShellLine(line, "posix", undefined, false, false, true, ansi)?.flatMap(token => token.kind === "word" ? [token.text] : []);
  expect(words(true)).not.toContain("atag");
  expect(words(false)).toContain("atag");
});
