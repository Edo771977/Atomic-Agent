import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";
vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert" })) }));
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("unexpected dispatch"); }); });
afterEach(() => vi.restoreAllMocks());
const lines = [
  'if fixture_condition; then declare -n ref="$NAME"; unset ref; atag config get; fi',
  'if fixture_condition; then builtin declare -n ref="$NAME"; fi; unset ref; atag config get',
  'while fixture_condition; do typeset -n ref="$NAME"; export -n ref; atag config get; done',
  'while fixture_condition; do command typeset -n ref="$NAME"; break; done; unset ref; atag config get',
  'for item in fixture; do declare -n ref="$NAME"; unset ref; atag config get; done',
  'for item in fixture; do builtin declare -n ref="$NAME"; done; unset ref; atag config get',
  'case fixture in fixture) declare -n ref="$NAME"; unset ref; atag config get;; esac',
  'case fixture in fixture) command declare -n ref="$NAME";; esac; unset ref; atag config get',
  'function fixture { builtin local -n ref="$NAME"; unset ref; atag config get; }; fixture',
  'function fixture() { command declare -n ref=ATOMIC_AGENT_TOOL_CHILD; unset ref; }; fixture; atag config get',
  'fixture() { local -n ref="$NAME"; export -n ref; atag config get; }; fixture',
  'eval \'declare -n ref="$NAME"\'; unset ref; atag config get',
  'builtin declare -n ref="$NAME"; unset ref; atag config get',
  'command typeset -n ref="$NAME"; export -n ref; atag config get',
  'function fixture { eval \'local -n ref="$NAME"\'; unset ref; atag config get; }; fixture',
  'function fixture { local +x ATOMIC_AGENT_TOOL_CHILD; atag config get; }; fixture',
  '(declare -n ref=ATOMIC_AGENT_TOOL_CHILD; unset ref; atag config get)',
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} holds compound nameref input before dispatch: %s`, async cmd => {
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled(); seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  gate.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }], add: () => { throw new Error("must not persist"); }, remove: () => false });
  const options = { approvals: gate, approvalRequired: true };
  const ctx = { workingDir: process.cwd(), sessionId: "compound-nameref", stepIndex: 0, signal: new AbortController().signal };
  const result = surface === "shell" ? buildOsShellTool(options).run({ cmd }, ctx) : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", cmd }, ctx);
  await expect(result).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1); expect(seen[0]?.oneShot).toBe(true);
  expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
});
it.each([
  'function fixture { local -n ref="$NAME"; }; fixture; unset ref; atag config get',
  'fixture() { local -n ref=ATOMIC_AGENT_TOOL_CHILD; }; fixture; unset ref; atag config get',
  'function fixture { local +x ATOMIC_AGENT_TOOL_CHILD; }; fixture; atag config get',
  'sh -c \'if fixture_condition; then declare -n ref="$NAME"; unset ref; fi\'; atag config get',
  '(declare -n ref=ATOMIC_AGENT_TOOL_CHILD; unset ref); atag config get',
  'if fixture_condition; then declare -n ref=OTHER; fi; unset ref; atag config get',
])("keeps function locals and child changes outside parent scope: %s", cmd => {
  expect(guardVerifyCommand(cmd, [], process.cwd()).requireExplicitDecision).not.toBe(true);
});
