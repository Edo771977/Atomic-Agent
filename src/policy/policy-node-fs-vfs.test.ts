import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { interpreterScript } from "../tools/os/shell/org-script-operands.js";
import { analyzeShellRules } from "../tools/os/shell/org-shell-analysis.js";
import { evaluatePolicy, type EffectivePolicy } from "./policy-evaluator.js";
import { shellResources } from "./policy-targets.js";

const cwd = "/work/sub project";
const flags = ["--permission", "--allow-fs-vfs"];
function decision(args: string[], stdin: boolean, resource: string, effect: "ask" | "deny") {
  const policy: EffectivePolicy = { sources: [], mcpAllowlists: [], rules: [
    { source: "system", index: 0, action: "shell", resource, effect },
  ] };
  const analysis = analyzeShellRules("node", args, false, "posix", cwd, stdin, stdin ? "ordinary input" : undefined);
  return evaluatePolicy(policy, "shell", shellResources("node", args, "posix", analysis, cwd), analysis)?.effect;
}

describe("Node filesystem permission options in organization policy", () => {
  beforeEach(() => { vi.stubEnv("NODE_OPTIONS", undefined); });
  afterEach(() => { vi.unstubAllEnvs(); });
  for (const stdin of [false, true]) {
    it(`keeps the script and its explicit deny with stdin=${stdin}`, () => {
      const args = [...flags, "script.cjs"];
      expect(decision(args, stdin, "node *script.cjs", "deny")).toBe("deny");
      expect(interpreterScript(["node", ...args], cwd, "organization", stdin)).toEqual({ kind: "file", operand: "script.cjs" });
      expect(decision(args, stdin, "other*", "ask")).toBeUndefined();
      expect(interpreterScript(["node", ...args], cwd, "personal", stdin)).toEqual({ kind: "stdin" });
    });
    it.each(["--allow-fs-future", "--allow-fs-future=x", "--allow_fs_future"])(
      `asks about uncertain %s with stdin=${stdin}`, option => {
        expect(decision([option, "script.cjs"], stdin, "other*", "ask")).toBe("ask");
        expect(interpreterScript(["node", option, "script.cjs"], cwd, "organization", stdin)).toEqual({ kind: "unknown" });
      });
    it.each(["--allow-fs-read", "--allow-fs-write"])(`accepts repeated %s values with stdin=${stdin}`, option => {
      for (const file of ["nested/path with spaces.cjs", "link/script.cjs", "D:/PROJEC~1/script.cjs"]) {
        const args = [option, "project dir", `${option}=D:/other`, ...flags, file, "-e"];
        expect(interpreterScript(["node", ...args], cwd, "organization", stdin)).toEqual({ kind: "file", operand: file });
        expect(decision(args, stdin, "other*", "ask")).toBeUndefined();
        const line = `node ${option} 'a b' '${option}=c d' --allow_fs_vfs '${file}' -e`;
        expect(analyzeShellRules(line, [], true, "posix", cwd, stdin).unreadable).toBe(false);
      }
    });
  }
});
