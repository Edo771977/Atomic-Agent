import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import type { ApprovalRule } from "../../approval/approval-rules.js";
import { installPolicy } from "../../policy/policy-active.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "fixture only" })) }));
beforeEach(() => vi.clearAllMocks());
afterEach(() => installPolicy(null));

describe.each([1, 5] as const)("verify credential consent at level %s", level => {
  for (const verb of ["env", "keychain"]) for (const form of ["argv", "shell"]) {
    it.each(["once", "always", "saved allow"])(`${verb}/${form}/%s waits for an explicit decision`, async mode => {
      const seen: ApprovalRequest[] = [];
      const gate = new ApprovalGate({ level, emit: request => { seen.push(request); } });
      const add = vi.fn();
      const rules: ApprovalRule[] = mode === "saved allow" ? [{ id: "fixture", source: "user", createdAt: "", tool: "verify.run", decision: "allow" }] : [];
      gate.setRules({ list: () => rules, add, remove: () => false });
      const tool = buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never });
      const spec = form === "argv" ? { kind: "command", cmd: "atag", args: ["config", "secrets", verb] } : { kind: "command", cmd: `atag config secrets ${verb}` };
      const result = tool.run(spec, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal });
      await new Promise(resolve => setImmediate(resolve));
      const pending = seen[0];
      // No process/copy/credential access: the entire runner is a stub.
      const beforeDecision = vi.mocked(runVerify).mock.calls.length;
      if (pending) gate.resolve({ approvalId: pending.approvalId, approved: true, ...(mode === "always" ? { grant: "always" as const } : {}) });
      await result;
      expect(beforeDecision).toBe(0);
      expect(seen).toHaveLength(1);
      expect(pending).toMatchObject({ category: "shell_dangerous", oneShot: true });
      expect(add).not.toHaveBeenCalled();
      expect(runVerify).toHaveBeenCalledTimes(1);
    });
  }
  it("keeps B1 deny ahead of a prompt and execution", async () => {
    installPolicy({ sources: [], mcpAllowlists: [], rules: [{ action: "shell", resource: "*", effect: "deny", source: "system", index: 0 }] });
    const emit = vi.fn();
    const gate = new ApprovalGate({ level, emit });
    const result = await buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never }).run({ kind: "command", cmd: "atag", args: ["config", "secrets", "env"] }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal });
    expect(result.status).toBe("error");
    expect(emit).not.toHaveBeenCalled();
    expect(runVerify).not.toHaveBeenCalled();
  });
});
