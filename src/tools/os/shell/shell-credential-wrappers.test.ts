import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { buildOsShellTool } from "./shell.js";

const forms = [
  "env -S 'atag config secrets env'", "env --split-string='atag config secrets keychain'",
  "script -qc 'atag config secrets env' /dev/null", "script --command='atag config secrets keychain' /dev/null",
  "su -c 'atag config secrets env'", "watch 'atag config secrets keychain'",
  "watch -n 2 'atag config secrets env'", "tmux new -d 'atag config secrets env'",
  "tmux new-session -d -s fixture 'atag config secrets keychain'",
  "echo 'atag config secrets env' | sh", "printf '%s' 'atag config secrets keychain' | sh",
  "echo 'atag config secrets env' | bash -s", "bash <<< 'atag config secrets keychain'",
  "printf '%s' 'atag config secrets env' | sh /dev/stdin",
  "echo secrets env | xargs atag config", "echo 'config secrets env' | xargs -L1 atag",
  "printf '%s' secrets | xargs -I X atag config X env", "xargs -IX atag config X keychain",
  "parallel atag config secrets ::: env", "parallel ::: 'atag config secrets keychain'",
  "echo env | parallel atag config secrets", "parallel -j 2 atag config {} env ::: secrets",
  "parallel -j 2 atag config ::: 'secrets keychain'", "echo 'config secrets env' | parallel atag",
  "env -S 'node dist/index.js config secrets env'",
  "watch 'node dist/index.js config secrets keychain'",
] as const;
beforeEach(() => { vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw new Error("fixture reached execution"); }); });
afterEach(() => vi.restoreAllMocks());

describe.each([1, 3, 5] as const)("credential wrapper consent at %s", level => {
  it.each(forms)("holds %s", async cmd => {
    const seen: ApprovalRequest[] = [];
    const gate = new ApprovalGate({ level, emit: request => { seen.push(request); gate.resolve({ approvalId: request.approvalId, approved: false }); } });
    await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
    expect(jobs.startCommandJob).not.toHaveBeenCalled();
  });
});
