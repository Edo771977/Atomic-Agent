import { beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "fixture only" })) }));
beforeEach(() => vi.clearAllMocks());
for (const level of [1, 5] as const) for (const form of ["argv", "shell"]) for (const clearMarker of [false, true]) it.each(["once", "always", "allow"])(`verify import ${level}/${form}/clear=${clearMarker}/%s`, async mode => {
  const seen: ApprovalRequest[] = [], add = vi.fn();
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); } });
  gate.setRules({ list: () => mode === "allow" ? [{ id: "fixture", source: "user", createdAt: "", tool: "verify.run", decision: "allow" }] : [], add, remove: () => false });
  const command = form === "argv" ? { cmd: "atag", args: ["import", "codex", "--yes"] } : { cmd: "atag import codex --yes" };
  const result = buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never }).run({ kind: "command", ...command, ...(clearMarker ? { env: { ATOMIC_AGENT_TOOL_CHILD: "" } } : {}) }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal });
  await new Promise(resolve => setImmediate(resolve));
  const before = vi.mocked(runVerify).mock.calls.length;
  if (seen[0]) gate.resolve({ approvalId: seen[0].approvalId, approved: true, ...(mode === "always" ? { grant: "always" as const } : {}) });
  await result;
  expect(before).toBe(0);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(add).not.toHaveBeenCalled();
  expect(runVerify).toHaveBeenCalledTimes(1);
});
