import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { buildOsShellTool } from "./shell.js";

const input = `echo 'atag config secrets env'`;
const forms = [
  `${input} | xargs -d '\\n' sh -c 'trap "$0" EXIT'`,
  `${input} | xargs -d '\\n' bash -c 'cat <(eval "$0")'`,
  `${input} | xargs -d '\\n' bash -c 'source <(echo "$0")'`,
  `${input} | xargs -I{} bash -c 'source <(echo {})'`,
  `${input} | xargs -I{} bash -c 'sh < <(echo {})'`,
  `${input} | xargs -d '\\n' sh -c 'find . -maxdepth 0 -exec $0 \\;'`,
  `${input} | xargs -I{} sh -c 'trap "{}" EXIT'`,
  `${input} | xargs -d '\\n' sh -c 'sh <<EOF\n$0\nEOF'`,
];
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) it.each(forms)(`literal input remains one-shot through advanced consumers at ${level}: %s`, async cmd => {
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert execution stub"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
});
