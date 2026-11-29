import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../approval/approval-gate.js";
import { buildOsShellTool } from "../tools/os/shell/shell.js";
import * as jobs from "../sandbox/command-job.js";
import { buildVerifyRunTool } from "../tools/verify/verify-run.js";
import { runVerify } from "../tools/verify/run-verify.js";
vi.mock("../tools/verify/run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
afterEach(() => vi.restoreAllMocks());

for (const surface of ["shell", "verify"] as const) for (const mode of ["deny", "always", "saved-allow"] as const) it(`${surface} launch requires one-shot consent (${mode})`, async () => {
  const spawn = vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("inert execution stub"); });
  vi.mocked(runVerify).mockClear();
  const seen: ApprovalRequest[] = []; const add = vi.fn();
  const gate = new ApprovalGate({ level: 5, emit: request => { seen.push(request); } });
  gate.setRules({ list: () => mode === "saved-allow" ? [{ id: "fixture", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }] : [], add, remove: () => false });
  const context = { workingDir: process.cwd(), sessionId: "launch-consent", stepIndex: 0, signal: new AbortController().signal };
  const options = { approvals: gate, approvalRequired: true, config: {} as never };
  const pending = surface === "shell"
    ? buildOsShellTool(options).run({ cmd: "atag launch codex" }, context)
    : buildVerifyRunTool(options).run({ kind: "command", cmd: "atag", args: ["launch", "codex"] }, context);
  const settled = pending.then(() => null, error => error);
  await new Promise(resolve => setImmediate(resolve));
  const before = spawn.mock.calls.length + vi.mocked(runVerify).mock.calls.length;
  if (seen[0]) gate.resolve({ approvalId: seen[0].approvalId, approved: mode !== "deny", ...(mode === "always" ? { grant: "always" as const } : {}) });
  await settled;
  expect(before).toBe(0);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ oneShot: true, category: "shell_dangerous" });
  expect(add).not.toHaveBeenCalled();
  expect(spawn.mock.calls.length + vi.mocked(runVerify).mock.calls.length).toBe(mode === "deny" ? 0 : 1);
});
