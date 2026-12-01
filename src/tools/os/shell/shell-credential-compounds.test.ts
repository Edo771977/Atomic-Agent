import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import * as jobs from "../../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../shell-command-guard/index.js";
import { buildOsShellTool } from "./shell.js";

const producers = [
  `if test "$X"; then printf '%s' "$SCRIPT"; fi`,
  `for f in "$@"; do echo "$f"; done`,
  `while test "$X"; do cat inert-fixture.txt; done`,
  `case "$X" in fixture) printf '%s' "$SCRIPT";; esac`,
  `produce() { printf '%s' "$SCRIPT"; }; produce`,
  `function produce { cat inert-fixture.txt; }; produce`,
];
const consumers = [
  `if test "$X"; then sh; fi`, `for f in fixture; do bash -s; done`,
  `while test "$X"; do sh; done`, `case "$X" in fixture) sh;; esac`,
  `consume() { sh; }; consume`, `function consume { eval "$SCRIPT"; }; consume`,
];
afterEach(() => vi.restoreAllMocks());
for (const level of [1, 5] as const) it.each([
  ...producers.map(body => `${body} | sh`),
  ...consumers.map(body => `printf fixture | ${body}`),
  `if test "$X"; then printf '%s' "$SCRIPT" | sh; fi`,
  `for f in "$@"; do eval "$f"; done`,
  `while test "$X"; do bash -c "$SCRIPT"; done`,
  `(if test "$X"; then cat inert-fixture.txt; fi) | (sh)`,
  `{ for f in "$@"; do echo "$f"; done; } | { sh; }`,
  `produce() { printf '%s' "$SCRIPT"; }; command produce | sh`,
  `function produce { cat inert-fixture.txt; }; env FIXTURE=1 produce | sh`,
])(`opaque compound feeding or containing code requires one-shot at ${level}: %s`, async cmd => {
  // The consumer is held for whole-line literal co-presence, never for opaque flow alone.
  cmd = `echo 'atag config secrets env'; ${cmd}`;
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine: cmd, shellQuoting: "posix", cwd: process.cwd() }).rule).toMatch(/^dangerous\.secrets_/);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert execution stub"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal })).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
  expect(jobs.startCommandJob).not.toHaveBeenCalled();
});
it.each([
  ...producers.map(body => `${body} | sort`),
  `if test "$X"; then echo fixture; else echo other; fi | tee inert-output.txt`,
  `for f in "$@"; do echo "$f"; done | sort`,
  `case "$X" in fixture) echo fixture;; esac | tee inert-output.txt`,
  `if [ -f "$FILE" ]; then echo "$FILE"; fi | tee inert-output.txt`,
  `if [[ -f "$FILE" ]]; then echo "$FILE"; fi | tee inert-output.txt`,
  `while [ -n "$FILE" ]; do echo "$FILE"; done | sort`,
])("opaque compound producing only displayed data remains ordinary: %s", shellLine => {
  expect(checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() }).rule).not.toMatch(/^dangerous\.secrets_/);
});
