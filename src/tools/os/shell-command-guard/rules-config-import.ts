import type { Rule } from "./guard-types.js";
import { programName, splitCommandSegments } from "./command-segments.js";
import { credentialCommandSegments } from "./credential-command-segments.js";
import { isComputedWord } from "./command-substitution.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { credentialEnvCommand } from "./credential-env-command.js";
import { matchDangerousArgv } from "./rules-dangerous-argv.js";

const cliName = (word: string) => /^(?:atag|atomic-agent)(?:\.cmd)?(?:@[^\s/]+)?$/.test(programName(word));
function resetsMarker(words: readonly string[]): boolean {
  const name = programName(words[0] ?? ""), args = words.slice(1);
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
      if (["npx", "bunx", "npm", "pnpm", "yarn"].includes(program)) {
        i = target.findIndex(cliName);
      } else if (program === "node" || program === "nodejs") {
        i = target.findIndex(word => /(?:^|[\\/])cli[\\/]index\.[cm]?js$/i.test(word));
        if (i < 0) continue;
      }
      if (i < 0 || !["node", "nodejs"].includes(program) && !cliName(target[i] ?? "")) continue;
      const verb = target.slice(i + 1).find(word => !word.startsWith("-"));
      const list = words.some(word => ["xargs", "parallel"].includes(programName(word)));
      if (reset || verb === "import" || verb === "launch" || verb !== undefined && isComputedWord(verb) || verb === undefined && list) {
        // A calculated top-level verb may still identify a credential operation.
        // Keep that precise reason; unrelated indeterminate/import calls retain
        // this rule's explicit-consent classification.
        const precise = matchDangerousArgv(_input, raw);
        const tail = target.slice(i + 2).filter(word => !word.startsWith("-"));
        const credentialStatus = isComputedWord(verb ?? "") && tail[0]?.toLowerCase() === "secrets" && tail[1]?.toLowerCase() === "status";
        if (precise && (["dangerous.secrets_store_move", "dangerous.secrets_value_access"].includes(precise.rule) || credentialStatus && precise.rule === "dangerous.skill_approval_origin")) return { ...precise, requireExplicitDecision: true };
        return {
          action: "approval_required", rule: "dangerous.secrets_config_import",
          reason: reset ? "invoke the agent CLI after removing its child boundary" : "import or dynamically choose an agent CLI operation",
          requireExplicitDecision: true,
        };
      }
    }
    return null;
  },
};
