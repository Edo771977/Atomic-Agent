import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { buildOsShellTool } from "./shell.js";
import { installPolicy } from "../../../policy/policy-active.js";

afterEach(() => { vi.restoreAllMocks(); installPolicy(null); });
for (const level of [1, 3, 5] as const) it.each(["atag import atomic-agent --source /fixture", "npx atomic-agent import codex --yes"])(`import is one-shot at ${level}: %s`, async cmd => {
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("fixture reached execution"); });
  const seen: ApprovalRequest[] = [], add = vi.fn();
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  gate.setRules({ list: () => [{ id: "fixture", source: "user", createdAt: "", tool: "os.shell.run", decision: "allow" }], add, remove: () => false });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled(); expect(add).not.toHaveBeenCalled();
});

for (const level of [1, 3, 5] as const) {
  it(`always consents only to the explicit invocation at ${level}`, async () => {
    vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("inert execution stub"); });
    const seen: ApprovalRequest[] = [], add = vi.fn();
    const gate = new ApprovalGate({ level, emit: request => { seen.push(request); } });
    gate.setRules({ list: () => [{ id: "fixture", source: "user", createdAt: "", tool: "os.shell.run", decision: "allow" }], add, remove: () => false });
    const tool = buildOsShellTool({ approvals: gate, approvalRequired: true });
    const context = { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
    const first = tool.run({ cmd: "atag import atomic-agent --yes" }, context);
    const firstResult = expect(first).rejects.toThrow("inert execution stub");
    await new Promise(resolve => setImmediate(resolve));
    expect(jobs.startCommandJob).not.toHaveBeenCalled();
    expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
    gate.resolve({ approvalId: seen[0]!.approvalId, approved: true, grant: "always" });
    await firstResult;
    expect(add).not.toHaveBeenCalled();
    const second = tool.run({ cmd: "atag import atomic-agent --yes" }, context);
    const secondResult = expect(second).rejects.toMatchObject({ name: "ApprovalDeniedError" });
    await new Promise(resolve => setImmediate(resolve));
    expect(seen).toHaveLength(2);
    gate.resolve({ approvalId: seen[1]!.approvalId, approved: false });
    await secondResult;
    expect(jobs.startCommandJob).toHaveBeenCalledTimes(1);
  });
  it(`keeps B1 deny ahead of import approval at ${level}`, async () => {
    installPolicy({ sources: [], mcpAllowlists: [], rules: [{ action: "shell", resource: "*", effect: "deny", source: "system", index: 0 }] });
    vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("inert execution stub"); });
    const emit = vi.fn();
    const gate = new ApprovalGate({ level, emit });
    await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd: "atag import atomic-agent --yes" }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toThrow(/policy/i);
    expect(emit).not.toHaveBeenCalled();
    expect(jobs.startCommandJob).not.toHaveBeenCalled();
  });
}
