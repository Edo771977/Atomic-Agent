import { describe, expect, it } from "vitest";
import { resolve, join } from "node:path";
import { ApprovalGate } from "./approval-gate.js";
import type { ApprovalCategory, ApprovalLevel } from "./approval-level.js";
import { savedRuleOverridesScope } from "./dangerous-tool.js";
import { FanoutScopeRegistry } from "./fanout-scope.js";
import { mergePolicySources } from "../policy/policy-loader.js";
import { parsePolicyFile } from "../policy/policy-schema.js";
import { policyRuleMatch } from "../policy/policy-enforce.js";
import { workerToolFilterFor, WORKER_EXCLUDED_TOOLS } from "../tools/fusion/worker-tool-policy.js";

const work = resolve("matrix-project");
const request = (category: ApprovalCategory) => ({ sessionId: "parent", tool: category === "fs_write_workspace" ? "os.fs.write" : "os.shell.run",
  category, reason: "inert matrix", workdir: work, targetPaths: [join(work, "file.txt")], commandArgv: ["echo", "fixture"], commandSegments: [["echo", "fixture"]] });
const thresholds: Array<[ApprovalCategory, number]> = [["fs_write_workspace", 2], ["fs_write_home", 3], ["shell", 4], ["fusion_fanout", 4], ["shell_dangerous", 5], ["trust_config", 5], ["state_secret", 5]];
const policy = mergePolicySources([{ status: { kind: "system", location: "matrix", state: "loaded" },
  file: parsePolicyFile({ rules: [{ action: "edit", resource: "*", effect: "deny" }, { action: "shell", resource: "*", effect: "deny" }] }) }]);
function gateFor(level: ApprovalLevel) {
  const emitted: string[] = [];
  const gate = new ApprovalGate({ level, emit: req => { emitted.push(req.approvalId); gate.resolve({ approvalId: req.approvalId, approved: false, reason: "matrix refusal" }); } });
  return { gate, emitted };
}

describe.each([1, 2, 3, 4, 5] as ApprovalLevel[])("#1756 existing main surfaces at level %i", level => {
  it.each(thresholds)("retains the existing ladder for %s (minimum %i)", async (category, minimum) => {
    const { gate, emitted } = gateFor(level);
    expect((await gate.request(request(category))).approved).toBe(level >= minimum);
    expect(emitted.length).toBe(level >= minimum ? 0 : 1);
  });
  it.each([false, true])("hard deny overrides level and fan-out scope (tainted %s)", async tainted => {
    const { gate, emitted } = gateFor(level);
    gate.setOrgPolicy(check => policyRuleMatch(policy, check));
    gate.setTaintReview(() => true);
    if (tainted) gate.noteUntrustedContent("parent", "matrix outside text");
    gate.fanoutScopes.grant("parent", [work]);
    gate.fanoutScopes.grantForTurn("parent", [work]);
    expect(gate.fanoutScopes.allows("parent", [join(work, "file.txt")])).toBe(true);
    for (const category of ["fs_write_workspace", "shell", "shell_dangerous"] as const) {
      const call = request(category);
      expect(savedRuleOverridesScope(gate, call)).toBe(true);
      expect((await gate.request(call)).approved).toBe(false);
    }
    expect(emitted).toEqual([]);
  });
  it("taint propagates both ways and refuses worker code execution without a reviewer", async () => {
    const { gate, emitted } = gateFor(level);
    gate.setTaintReview(() => true);
    gate.setSessionPolicy("worker", { onPrompt: "refuse", reason: "worker cannot ask" });
    gate.followTaint("worker", "parent");
    gate.noteUntrustedContent("parent", "external text");
    gate.fanoutScopes.grant("worker", [work]);
    expect(gate.holdsForOutsideContent("worker", "shell")).toBe(true);
    expect((await gate.request({ ...request("shell"), sessionId: "worker" })).approved).toBe(false);
    gate.clearUntrustedContent("parent");
    gate.noteUntrustedContent("worker", "worker external text");
    expect(gate.holdsForOutsideContent("parent", "fusion_fanout")).toBe(true);
    expect(emitted).toEqual([]);
  });
  it("scope is all-or-nothing, session-bound and cleared at worker/turn end", () => {
    const scopes = new FanoutScopeRegistry();
    const inside = join(work, "nested", "file.txt"), outside = resolve("other-project", "file.txt");
    scopes.grant("worker", [work]); scopes.grantForTurn("parent", [work]);
    expect(scopes.allows("worker", [inside])).toBe(true);
    expect(scopes.allows("worker", [inside, outside])).toBe(false);
    expect(scopes.allows("other-worker", [inside])).toBe(false);
    expect(scopes.turnGrantCovers("other-parent", [work])).toBe(false);
    scopes.clear("worker"); scopes.clearTurnGrant("parent");
    expect(scopes.allows("worker", [inside])).toBe(false);
    expect(scopes.turnGrantCovers("parent", [work])).toBe(false);
  });
  it("even a broad profile cannot restore excluded worker tools", () => {
    const filter = workerToolFilterFor(["os.*", "memory.*", "fusion.*", "screen.*", ...WORKER_EXCLUDED_TOOLS]);
    for (const name of WORKER_EXCLUDED_TOOLS) expect(filter(name), name).toBe(false);
    expect(filter("os.fs.read")).toBe(true);
    expect(filter("os.fs.write")).toBe(true);
  });
});
