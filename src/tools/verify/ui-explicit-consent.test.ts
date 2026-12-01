import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { authorizeVerifyBatch } from "./verify-authorization.js";
import * as guard from "./verify-run-guard.js";
import * as executor from "./spawn-verify-process.js";
vi.mock("./impeccable-check.js", async original => ({
  ...await original<typeof import("./impeccable-check.js")>(),
  resolveImpeccable: vi.fn(async () => ({ candidate: process.execPath, file: process.execPath, identity: "inert-fixture" })),
}));
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) for (const phase of ["detect", "--version"]) it.each(["dangerous.skill_approval_origin", "detector.precise_reason"])(`UI ${level} keeps the ${phase} explicit flag independently of reason: %s`, async rule => {
  const spawn = vi.spyOn(executor, "spawnVerifyProcess").mockImplementation(() => { throw new Error("unexpected dispatch"); });
  vi.spyOn(guard, "guardVerifyCommand").mockImplementation((_cmd, args) => args[0] === phase
    ? { action: "approval_required", rule, reason: "inert detector reason", requireExplicitDecision: true }
    : { action: "allow", rule: "fixture.safe", reason: "inert safe detector phase" });
  const seen: ApprovalRequest[] = [];
  const approvals = new ApprovalGate({ level, emit: request => { expect(spawn).not.toHaveBeenCalled(); seen.push(request); approvals.resolve({ approvalId: request.approvalId, approved: false }); } });
  approvals.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: "verify.run", decision: "allow" }], add: () => { throw new Error("must not persist"); }, remove: () => false });
  await expect(authorizeVerifyBatch([{ kind: "ui", path: "index.html" }], { approvals, approvalRequired: true }, {
    workingDir: process.cwd(), sessionId: "ui-explicit", stepIndex: 0, signal: new AbortController().signal,
  })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1); expect(seen[0]?.oneShot).toBe(true); expect(spawn).not.toHaveBeenCalled();
});
it("does not derive UI one-shot consent from a secrets-looking diagnostic prefix", async () => {
  vi.spyOn(guard, "guardVerifyCommand").mockReturnValue({ action: "approval_required", rule: "dangerous.secrets_detector_fixture", reason: "inert unflagged verdict" });
  const approvals = new ApprovalGate({ level: 5, emit: () => { throw new Error("unflagged fixture unexpectedly prompted"); } });
  await expect(authorizeVerifyBatch([{ kind: "ui", path: "index.html" }], { approvals, approvalRequired: true }, {
    workingDir: process.cwd(), sessionId: "ui-unflagged", stepIndex: 0, signal: new AbortController().signal,
  })).resolves.toHaveLength(1);
});
