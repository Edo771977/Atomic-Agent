import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";

const readme = readFileSync(new URL("../os/shell/README.md", import.meta.url), "utf8");
it("records runtime closure for local erased, indirect and detached process families", () => {
  const runtime = readFileSync(new URL("../../cli/docs/tool-runtime-boundary.md", import.meta.url), "utf8");
  for (const closed of ["closed families", "environment, indirect execution, detached processes", "operator-only", "macOS"]) expect(runtime).toContain(closed);
});
it.each([
  /## Limiti noti del riconoscimento testuale/,
  /script intermedi/i,
  /nomi di variabili calcolati/i,
  /selezionati per prefisso/i,
  /difesa in profondità/i,
  /wave W5\.3/,
])("documents the textual boundary family: %s", phrase => expect(readme).toMatch(phrase));
it("documents the harmless similar-prefix false positive", () => {
  expect(readme).toContain("unset ATOMIC_AGENT_TOOL_DEBUG; atag status");
});
// This is an unrelated variable, not a test that permits an actual marker reset.
for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) it(`${surface} L${level} retains documented similar-prefix consent`, async () => {
  const line = "unset ATOMIC_AGENT_TOOL_DEBUG; atag status";
  const verdict = surface === "shell" ? checkShellCommandGuard({ cmd: "unset", rawArgs: ["ATOMIC_AGENT_TOOL_DEBUG;", "atag", "status"], shellLine: line, shellQuoting: "posix", cwd: process.cwd() }) : guardVerifyCommand(line, [], process.cwd());
  expect(verdict.requireExplicitDecision).toBe(true);
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
  await gate.request({ tool: surface === "shell" ? "os.shell.run" : "verify.run", sessionId: "known-marker-limit", category: "shell_dangerous", reason: verdict.reason }, { requireExplicitDecision: verdict.requireExplicitDecision });
  expect(seen[0]?.oneShot).toBe(true);
});
