import type { Rule } from "./guard-types.js";
import { programName } from "./command-segments.js";
import { credentialCommandSegments } from "./credential-command-segments.js";

/** Import writes protected configuration; the CLI independently refuses children. */
export const configImportRule: Rule = {
  id: "dangerous.secrets_config_import",
  layer: "dangerous",
  match(_input, raw) {
    const segments = credentialCommandSegments(raw);
    for (const words of segments) {
      let i = 0;
      const program = programName(words[0] ?? "");
      if (["npx", "bunx", "npm", "pnpm", "yarn"].includes(program)) {
        i = words.findIndex(word => /^(?:atag|atomic-agent)(?:\.cmd)?$/.test(programName(word)));
      }
      if (i < 0 || !/^(?:atag|atomic-agent)(?:\.cmd)?$/.test(programName(words[i] ?? ""))) continue;
      const verb = words.slice(i + 1).find(word => !word.startsWith("-"));
      if (verb === "import") return { action: "approval_required", rule: "dangerous.secrets_config_import", reason: "import external configuration or agent state" };
    }
    return null;
  },
};
