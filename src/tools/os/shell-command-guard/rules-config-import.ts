import type { Rule } from "./guard-types.js";
import { programName, splitCommandSegments } from "./command-segments.js";
import { credentialCommandSegments } from "./credential-command-segments.js";
import { isComputedWord } from "./command-substitution.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { credentialEnvCommand } from "./credential-env-command.js";

const cliName = (word: string) => /^(?:atag|atomic-agent)(?:\.cmd)?(?:@[^\s/]+)?$/.test(programName(word));
function resetsMarker(words: readonly string[]): boolean {
  const name = programName(words[0] ?? ""), args = words.slice(1);
  // Privilege tools commonly rebuild the environment even without an explicit
  // env reset. Generic shell_dangerous is auto-consented at level 5.
  if (name === "sudo" || name === "doas") return true;
  if (name === "su" && args.some(arg => /^(?:-[A-Za-z]*c|--command)(?:=|$)/.test(arg))) return true;
  if (name === "unset") return args.includes("ATOMIC_AGENT_TOOL_CHILD");
  if (name === "set") return args.some(arg => /^ATOMIC_AGENT_TOOL_CHILD=$/i.test(arg));
  if (name === "exec" && args.includes("-c")) return true;
  if (name === "export" && args.includes("-n") && args.includes("ATOMIC_AGENT_TOOL_CHILD")) return true;
  if (name === "remove-item" && args.some(arg => /^env:ATOMIC_AGENT_TOOL_CHILD$/i.test(arg))) return true;
  for (const word of words) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) break;
    if (/^ATOMIC_AGENT_TOOL_CHILD=$/i.test(word)) return true;
  }
  if (name !== "env") return false;
  return credentialEnvCommand(args).reset;
}

/** Import writes protected configuration; the CLI independently refuses children. */
export const configImportRule: Rule = {
  id: "dangerous.secrets_config_import",
  layer: "dangerous",
  match(_input, raw) {
    const segments = credentialCommandSegments(raw);
    const reset = segments.some(resetsMarker) || splitCommandSegments(raw.shellLine ?? [raw.cmd, ...raw.rawArgs].join(" ")).some(resetsMarker);
    for (const words of segments) {
      const envTarget = programName(words[0] ?? "") === "env" ? credentialEnvCommand(words.slice(1)).command : words;
      const target = shellWrapperSegments(envTarget).at(-1) ?? envTarget;
      let i = 0;
      const program = programName(target[0] ?? "");
      // A calculated executable can be the agent under any spelling. Do not
      // resolve variables/assignments or execute substitutions to guess it.
      let indeterminate = reset && isComputedWord(target[0] ?? "");
      if (["npx", "bunx", "npm", "pnpm", "yarn"].includes(program)) {
        i = target.findIndex((word, index) => cliName(word) && !["-p", "--package"].includes(target[index - 1] ?? ""));
      } else if (program === "node" || program === "nodejs") {
        i = target.findIndex(word => /(?:^|[\\/])cli[\\/]index\.[cm]?js$/i.test(word) || /(?:^|[\\/])\.bin[\\/](?:atag|atomic-agent)(?:\.cmd)?$/i.test(word));
        // A different basename does not establish a non-agent file identity.
        // Inline, stdin, calculated and renamed entries remain indeterminate;
        // version/help (which select no program) keep their ordinary decision.
        const informational = target.length === 2 && ["-v", "--version", "--help"].includes(target[1]!);
        indeterminate ||= reset && !informational;
        if (i < 0 && !indeterminate) continue;
      }
      if (!indeterminate && (i < 0 || !["node", "nodejs"].includes(program) && !cliName(target[i] ?? ""))) continue;
      const verb = target.slice(i + 1).find(word => !word.startsWith("-"));
      const list = words.some(word => ["xargs", "parallel"].includes(programName(word)));
      if (indeterminate || reset || verb === "import" || verb !== undefined && isComputedWord(verb) || verb === undefined && list) return {
        action: "approval_required", rule: "dangerous.secrets_config_import",
        reason: indeterminate ? "indeterminate program identity after removing the agent child boundary" : reset ? "invoke the agent CLI after removing its child boundary" : "import or dynamically choose an agent CLI operation",
      };
    }
    return null;
  },
};
