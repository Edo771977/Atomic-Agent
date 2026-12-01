import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { runVerify } from "./run-verify.js";
import { configImportRule } from "../os/shell-command-guard/rules-config-import.js";

// Deliberately omit the guard engine/configImportRule (#320). Only #307's
// dangerous rule is allowed to supply this credential-consent verdict.
vi.mock("../os/shell-command-guard/index.js", async () => {
  const actual = await vi.importActual<typeof import("../os/shell-command-guard/index.js")>("../os/shell-command-guard/index.js");
  const { dangerousRule } = await import("../os/shell-command-guard/rules-dangerous.js");
  const { normaliseCommand } = await import("../os/shell-command-guard/normalise.js");
  return { ...actual, checkShellCommandGuard: (input: Parameters<typeof actual.checkShellCommandGuard>[0]) => dangerousRule.match(normaliseCommand(input), input) ?? { action: "allow", rule: "fixture.no-credential", reason: "isolated dangerous rule" } };
});
vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

const forms = [
  `env -u ATOMIC_AGENT_TOOL_CHILD $(printf '%s' 'atag import fixture')`,
  "env -u ATOMIC_AGENT_TOOL_CHILD `printf '%s' 'atag import fixture'`",
];
for (const level of [1, 5] as const) for (const surface of ["shell", "verify"] as const) it.each(forms)(`#307 alone holds marker removal/import at ${level}/${surface}: %s`, async cmd => {
  const excluded = vi.spyOn(configImportRule, "match").mockImplementation(() => { throw Error("#320 rule must not participate"); });
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() })).toMatchObject({ rule: "dangerous.secrets_literal_code", requireExplicitDecision: true });
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert dispatch stub"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  gate.setRules({ list: () => [{ id: "fixture", createdAt: "", source: "user", decision: "allow", tool: surface === "shell" ? "os.shell.run" : "verify.run" }], add: () => { throw Error("must not persist"); }, remove: () => false });
  const context = { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
  const tool = surface === "shell" ? buildOsShellTool({ approvals: gate, approvalRequired: true }) : buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never });
  await expect(tool.run({ ...(surface === "verify" ? { kind: "command" } : {}), cmd }, context)).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
  expect(runVerify).not.toHaveBeenCalled();
  expect(excluded).not.toHaveBeenCalled();
});
