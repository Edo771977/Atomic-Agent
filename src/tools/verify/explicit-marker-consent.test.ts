import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import * as guardModule from "../os/shell-command-guard/index.js";
import { guardVerifyRun } from "./verify-run-guard.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert" })) }));
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("unexpected inert dispatch"); }); });
afterEach(() => vi.restoreAllMocks());
const lines = ['env -i atag "$VERB" secrets status', 'unset ATOMIC_AGENT_TOOL_CHILD; atag "$VERB" secrets status',
  ...["atag", "atomic-agent"].flatMap(cli => ["$VERB", "$(printf config)", '"$VERB"', "${VERB}"].map(verb => `${cli} ${verb} secrets status`)),
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it.each(lines)(`${surface} ${level} keeps precise reason and explicit reset consent: %s`, async cmd => {
  const [program, ...rawArgs] = cmd.split(/\s+/);
  const verdict = surface === "shell"
    ? checkShellCommandGuard({ cmd: program!, rawArgs, shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() })
    : guardVerifyRun({ kind: "command", cmd, timeoutMs: 1000, network: false, seconds: 1 }, process.cwd()).dangerous[0]!.verdict;
  expect(verdict).toMatchObject({ rule: "dangerous.skill_approval_origin", requireExplicitDecision: true });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  gate.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }], add: () => { throw new Error("must not persist"); }, remove: () => false });
  const options = { approvals: gate, approvalRequired: true };
  const ctx = { workingDir: process.cwd(), sessionId: "precise-reason-fixture", stepIndex: 0, signal: new AbortController().signal };
  const result = surface === "shell" ? buildOsShellTool(options).run({ cmd }, ctx) : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", cmd }, ctx);
  await expect(result).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1); expect(seen[0]).toMatchObject({ oneShot: true, category: "shell_dangerous" });
  expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
});
it("preserves explicit consent when verify's env overlay supplies the reset", () => {
  const result = guardVerifyRun({ kind: "command", cmd: 'atag "$VERB" secrets status', env: { ATOMIC_AGENT_TOOL_CHILD: "" }, timeoutMs: 1000, network: false, seconds: 1 }, process.cwd());
  expect(result.dangerous[0]!.verdict).toMatchObject({ rule: "dangerous.skill_approval_origin", requireExplicitDecision: true });
});
for (const surface of ["shell", "verify"] as const) it.each([true, false])(`${surface} level 5 follows only the explicit flag: %s`, async explicit => {
  vi.spyOn(guardModule, "checkShellCommandGuard").mockReturnValue({ action: "approval_required", rule: explicit ? "dangerous.renamed_fixture" : "dangerous.secrets_fixture", reason: "inert flag fixture", ...(explicit ? { requireExplicitDecision: true } : {}) });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 5, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  const ctx = { workingDir: process.cwd(), sessionId: "flag-only-fixture", stepIndex: 0, signal: new AbortController().signal };
  const options = { approvals: gate, approvalRequired: true };
  const run = surface === "shell" ? buildOsShellTool(options).run({ cmd: "inert-fixture" }, ctx) : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", cmd: "inert-fixture" }, ctx);
  if (explicit) await expect(run).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  else if (surface === "shell") await expect(run).rejects.toThrow("unexpected inert dispatch");
  else await expect(run).resolves.toBeDefined();
  expect(seen).toHaveLength(explicit ? 1 : 0);
  if (explicit) expect(seen[0]?.oneShot).toBe(true);
});
