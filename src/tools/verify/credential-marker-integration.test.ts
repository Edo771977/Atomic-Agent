import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert" })) }));
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("unexpected inert dispatch"); }); });
afterEach(() => vi.restoreAllMocks());

const cases = [
  "unset ATOMIC_AGENT_TOOL_CHILD; ",
  "read -r name <<< ATOMIC_AGENT_TOOL_CHILD; unset $name; ",
  "sudo ",
  "env -i ",
].flatMap(prefix => [
  ["config secrets get fixture", "dangerous.secrets_value_access"],
  ["config secrets env", "dangerous.secrets_store_move"],
  ['"$VERB" secrets status', "dangerous.skill_approval_origin"],
].map(([verb, rule]) => [`${prefix}atag ${verb}`, rule!] as const));

for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(cases)(`${surface} L${level} preserves combined precedence: %s`, async (line, rule) => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict).toMatchObject({ rule, requireExplicitDecision: true });
  const seen: ApprovalRequest[] = [];
  const approvals = new ApprovalGate({ level, emit: request => { seen.push(request); approvals.resolve({ approvalId: request.approvalId, approved: false }); } });
  approvals.setRules({ list: () => [{ id: "fixture", source: "user", createdAt: "", decision: "allow", tool: surface === "shell" ? "os.shell.run" : "verify.run" }], add: () => { throw Error("must not persist"); }, remove: () => false });
  const ctx = { workingDir: process.cwd(), sessionId: "combined-precedence", stepIndex: 0, signal: new AbortController().signal };
  const result = surface === "shell" ? buildOsShellTool({ approvals, approvalRequired: true }).run({ cmd: line }, ctx) : buildVerifyRunTool({ approvals, approvalRequired: true, config: {} as never }).run({ kind: "command", cmd: line }, ctx);
  await expect(result).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1);
  expect(seen[0]?.oneShot).toBe(true);
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
  expect(runVerify).not.toHaveBeenCalled();
});

for (const surface of ["shell", "verify"] as const) it.each([
  "unset ATOMIC_AGENT_TOOL_CHILD; $X run fixture",
  "unset ATOMIC_AGENT_TOOL_CHILD; atag run fixture",
])(`${surface} retains reset versus indeterminate diagnostics: %s`, line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  expect(verdict.reason).toMatch(line.includes("$X") ? /indeterminate program identity/ : /invoke the agent CLI after removing/);
});

for (const surface of ["shell", "verify"] as const) it.each([
  "printf '%s' 'atag config secrets get fixture'",
  "grep ATOMIC_AGENT_TOOL_CHILD notes; $EDITOR file",
  "export DEBUG=ATOMIC_AGENT_TOOL_CHILD; $EDITOR file",
  "sudo apt-get update && node build.js",
  "unset ATOMIC_AGENT_TOOL_CHILD; node build.js",
])(`${surface} preserves ordinary data and unrelated commands: %s`, line => {
  const [cmd, ...rawArgs] = line.split(/\s+/);
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: cmd!, rawArgs, shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).not.toBe(true);
});
