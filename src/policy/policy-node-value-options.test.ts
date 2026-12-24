import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalGate } from "../approval/approval-gate.js";
import { analyzeShellRules } from "../tools/os/shell/org-shell-analysis.js";
import { interpreterScript } from "../tools/os/shell/org-script-operands.js";
import { policyRuleMatch } from "./policy-enforce.js";
import { evaluatePolicy, type EffectivePolicy } from "./policy-evaluator.js";
import { toolCallTarget } from "./policy-targets.js";

// Inert fixtures. The two Node versions were probed separately from this suite.
const options = [
  ["--bench-isolation", "process"],
  ["--bench-name-pattern", "only"],
  ["--bench-reporter", "spec"],
  ["--bench-reporter-destination", "stdout"],
  ["--bench-samples", "10"],
  ["--bench-warmup", "10"],
  ["--cpu-prof-interval", "1000"],
  ["--debug-port", "0"],
  ["--disable-proto", "throw"],
  ["--experimental-package-map", "empty.json"],
  ["--experimental-test-isolation", "process"],
  ["--experimental-test-tag-filter", "tag"],
  ["--heap-prof-interval", "1024"],
  ["--heapsnapshot-near-heap-limit", "1"],
  ["--inspect-publish-uid", "stderr"],
  ["--max-old-space-size-percentage", "10"],
  ["--network-family-autoselection-attempt-timeout", "250"],
  ["--process-timeout", "60s"],
  ["--secure-heap-min", "16"],
  ["--test-coverage-branches", "10"],
  ["--test-coverage-exclude", "skip.mjs"],
  ["--test-coverage-functions", "10"],
  ["--test-coverage-include", "ok.cjs"],
  ["--test-coverage-lines", "10"],
  ["--test-global-setup", "./setup.cjs"],
  ["--test-random-seed", "10"],
  ["--test-rerun-failures", "rerun.json"],
  ["--trace-require-module", "all"],
  ["--use-largepages", "off"],
  ["--v8-pool-size", "2"],
] as const;
const cwd = "/work/project folder/sub";
beforeEach(() => { vi.stubEnv("NODE_OPTIONS", undefined); });
afterEach(() => vi.unstubAllEnvs());

describe("organization Node value options with incoming stdin", () => {
  for (const level of [1, 5] as const) for (const effect of ["ask", "deny"] as const) {
    const policy: EffectivePolicy = { sources: [], mcpAllowlists: [], rules: [
      { source: "system", index: 0, action: "shell", resource: "*blocked.cjs*", effect },
    ] };
    function check(args: string[], expected: typeof effect | null) {
      const line = "printf fixture | node " + args.map(arg => `'${arg}'`).join(" ");
      const analysis = analyzeShellRules(line, [], true, "posix", cwd);
      const gate = new ApprovalGate({ level, emit: () => { throw new Error("decision only"); } });
      gate.setOrgPolicy(req => policyRuleMatch(policy, req));
      expect(gate.ruleDecisionFor({
        tool: "os.shell.run", category: "shell", sessionId: "fixture",
        commandSegments: analysis.segments, commandUnreadable: analysis.unreadable,
      }), line).toBe(expected);
      const target = toolCallTarget("verify.run", { cmd: "node", args, stdin: "fixture", cwd })!;
      expect(evaluatePolicy(policy, "shell", target.resources, target)?.effect ?? null, line).toBe(expected);
    }

    for (const joined of [false, true]) {
      const prefix = (flag: string, value: string) => joined ? [`${flag}=${value}`] : [flag, value];
      const label = `${level}/${effect}/${joined ? "joined" : "separate"}`;
      it.each(options)(`${label} locates the file after %s`, (flag, value) => {
        const args = prefix(flag, value);
        for (const file of ["sub folder/normal.cjs", "link/normal.cjs", "D:/PROJEC~1/normal.cjs"]) {
          check([...args, file], null);
          expect(interpreterScript(["node", ...args, file], cwd, "organization", true)).toEqual({ kind: "file", operand: file });
        }
        expect(interpreterScript(["node", ...args, "normal.cjs"], cwd, "personal", true)?.kind).toBe("unknown");
      });
      it.each(options)(`${label} preserves selectors after %s`, (flag, value) => {
        for (const tail of [["-e", "0"], ["--eval", "0"], ["-p", "0"], ["--import", "data:text/javascript,0"],
          ["--import", "./blocked.cjs", "normal.cjs"], [], ["-"], ["blocked.cjs"], ["--", "blocked.cjs"]]) {
          check([...prefix(flag, value), ...tail], effect);
        }
      });
      it.each(["--test-global-setup", "--bench-reporter"])(`${label} checks the module selected by %s`, flag => {
        check([...prefix(flag, "./ordinary.cjs"), "normal.cjs"], null);
        check([...prefix(flag, "./blocked.cjs"), "normal.cjs"], effect);
        check([...prefix(flag, "data:text/javascript,0"), "normal.cjs"], effect);
      });
    }
  }
});
