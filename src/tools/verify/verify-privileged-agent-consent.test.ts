import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";
import { installPolicy } from "../../policy/policy-active.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
let cwd: string;
beforeEach(() => {
  vi.clearAllMocks();
  cwd = mkdtempSync(join(tmpdir(), "privileged-agent-consent-"));
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("unexpected inert dispatch"); });
});
afterEach(() => { vi.restoreAllMocks(); installPolicy(null); rmSync(cwd, { recursive: true, force: true }); });
const commands = [
  { cmd: "sudo atag config set model fixture" },
  { cmd: "sudo -u root -- atomic-agent run fixture" },
  { cmd: "doas atag config set model fixture" },
  { cmd: "doas -u root atomic-agent run fixture" },
  { cmd: "su -c 'atag config set model fixture'" },
  { cmd: "su root --command='atomic-agent run fixture'" },
  { cmd: "sudo sh -c 'atag config set model fixture'" },
  { cmd: "env SAMPLE=fixture doas atag config set model fixture" },
  { cmd: "sudo", args: ["-u", "root", "atag", "config", "set", "model", "fixture"] },
  { cmd: "doas", args: ["atag", "config", "set", "model", "fixture"] },
  { cmd: "su", args: ["-c", "atag config set model fixture"] },
];
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) {
  it.each(commands)(`${surface} ${level} requires an explicit privileged agent decision: %j`, async command => {
    const seen: ApprovalRequest[] = [], add = vi.fn();
    const gate = new ApprovalGate({ level, emit: request => {
      expect(jobs.startCommandJob).not.toHaveBeenCalled();
      expect(runVerify).not.toHaveBeenCalled();
      seen.push(request);
      gate.resolve({ approvalId: request.approvalId, approved: false });
    } });
    gate.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }], add, remove: () => false });
    const options = { approvals: gate, approvalRequired: true };
    const context = { workingDir: cwd, sessionId: "privileged-inert-fixture", stepIndex: 0, signal: new AbortController().signal };
    const result = surface === "shell"
      ? buildOsShellTool(options).run(command, context)
      : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", ...command }, context);
    await expect(result).rejects.toMatchObject({ name: "ApprovalDeniedError" });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
    expect(add).not.toHaveBeenCalled();
    expect(jobs.startCommandJob).not.toHaveBeenCalled();
    expect(runVerify).not.toHaveBeenCalled();
  });
  it(`${surface} ${level} keeps organization deny ahead of privileged consent`, async () => {
    installPolicy({ sources: [], mcpAllowlists: [], rules: [{ action: "shell", resource: "*", effect: "deny", source: "system", index: 0 }] });
    const emit = vi.fn(), gate = new ApprovalGate({ level, emit });
    const options = { approvals: gate, approvalRequired: true };
    const command = { cmd: "sudo atag config set model fixture" };
    const context = { workingDir: cwd, sessionId: "privileged-policy-fixture", stepIndex: 0, signal: new AbortController().signal };
    const result = surface === "shell" ? buildOsShellTool(options).run(command, context)
      : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", ...command }, context);
    if (surface === "shell") await expect(result).rejects.toThrow(/policy/i);
    else expect(await result).toMatchObject({ status: "error", summary: expect.stringMatching(/policy/i) });
    expect(emit).not.toHaveBeenCalled();
    expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(runVerify).not.toHaveBeenCalled();
  });
}
