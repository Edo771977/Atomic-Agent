import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { guardVerifyCommand } from "./verify-run-guard.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
let cwd: string;
beforeEach(() => {
  vi.clearAllMocks();
  cwd = mkdtempSync(join(tmpdir(), "marker-consent-"));
  writeFileSync(join(cwd, "ordinary.js"), "// inert non-agent fixture\n");
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("inert dispatch"); });
});
afterEach(() => { vi.restoreAllMocks(); rmSync(cwd, { recursive: true, force: true }); });

const resets = [
  (command: string) => `env -u ATOMIC_AGENT_TOOL_CHILD ${command}`,
  (command: string) => `unset ATOMIC_AGENT_TOOL_CHILD; ${command}`,
  (command: string) => `env -i ${command}`,
  (command: string) => `ATOMIC_AGENT_TOOL_CHILD= ${command}`,
];
const invocations = [
  '$CLI config set model fixture',
  '"${CLI}" run fixture',
  '$(printf atag) config set model fixture',
  '`printf atomic-agent` run fixture',
  'node "$ENTRY" config set model fixture',
  'node $(printf ./node_modules/atomic-agent/dist/cli/index.js) run fixture',
  'node ./renamed-agent.js config set model fixture',
  'node --run fixture',
  './node_modules/.bin/atag config set model fixture',
  './node_modules/.bin/atomic-agent run fixture',
  'node ./node_modules/.bin/atag config set model fixture',
  'node ./node_modules/.bin/atomic-agent run fixture',
  'npx -p atomic-agent atag config set model fixture',
  'npx --package=atomic-agent@latest atag run fixture',
];
const lines = [
  ...resets.flatMap(reset => invocations.map(reset)),
  'CLI=atag; unset ATOMIC_AGENT_TOOL_CHILD; "$CLI" config set model fixture',
  'CLI=atomic-agent; env -u ATOMIC_AGENT_TOOL_CHILD "$CLI" run fixture',
  'ENTRY=./node_modules/atomic-agent/dist/cli/index.js; env -i node "$ENTRY" config set model fixture',
];

for (const surface of ["shell", "verify"] as const) for (const level of [1, 5] as const) {
  it.each(lines)(`${surface} ${level} decides one-shot before dispatch: %s`, async cmd => {
    const seen: ApprovalRequest[] = [], add = vi.fn();
    const dispatched = () => surface === "shell" ? vi.mocked(jobs.startCommandJob).mock.calls.length : vi.mocked(runVerify).mock.calls.length;
    const gate = new ApprovalGate({ level, emit: request => {
      expect(dispatched()).toBe(seen.length);
      seen.push(request);
      gate.resolve({ approvalId: request.approvalId, approved: seen.length === 1, grant: "always" });
    } });
    gate.setRules({ list: () => [{ id: "allow", source: "user", createdAt: "", tool: surface === "shell" ? "os.shell.run" : "verify.run", decision: "allow" }], add, remove: () => false });
    const options = { approvals: gate, approvalRequired: true };
    const context = { workingDir: cwd, sessionId: "inert-marker-fixture", stepIndex: 0, signal: new AbortController().signal };
    const result = surface === "shell"
      ? buildOsShellTool(options).run({ cmd }, context)
      : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", cmd }, context);
    if (surface === "shell") await expect(result).rejects.toThrow("inert dispatch");
    else await result;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
    expect(add).not.toHaveBeenCalled();
    expect(dispatched()).toBe(1);
    const repeat = surface === "shell"
      ? buildOsShellTool(options).run({ cmd }, context)
      : buildVerifyRunTool({ ...options, config: {} as never }).run({ kind: "command", cmd }, context);
    await expect(repeat).rejects.toMatchObject({ name: "ApprovalDeniedError" });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatchObject({ category: "shell_dangerous", oneShot: true });
    expect(add).not.toHaveBeenCalled();
    expect(dispatched()).toBe(1);
  });
}

it.each([
  '$CLI config set model fixture', 'node ./ordinary.js run fixture',
  'env -u UNRELATED "$CLI" config set model fixture',
  'env -u ATOMIC_AGENT_TOOL_CHILD printf fixture',
])("does not infer an agent invocation from ordinary unchanged commands: %s", shellLine => {
  for (const verdict of [checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd }), guardVerifyCommand(shellLine, [], cwd)]) {
    expect(verdict.rule).not.toMatch(/^dangerous\.secrets_config_import/);
  }
});

it.each(['env -i "$CLI" run fixture', 'env -i node "$ENTRY" run fixture', 'env -i node ./renamed-agent.js run fixture'])("reports indeterminate agent identity: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd }).reason).toMatch(/indeterminate/i);
  expect(guardVerifyCommand(shellLine, [], cwd).reason).toMatch(/indeterminate/i);
});
