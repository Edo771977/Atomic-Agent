import type { GuardInput, Rule } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions, splitCommandSegments } from "./command-segments.js";
import { credentialCommandSegments } from "./credential-command-segments.js";
import { isComputedWord, liftSubstitutions } from "./command-substitution.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { credentialEnvCommand } from "./credential-env-command.js";
import { interpreterScript } from "../shell/org-script-operands.js";
import { credentialIdentityCommand, credentialIdentityResets } from "./credential-identity-wrapper.js";
import { matchDangerousArgv } from "./rules-dangerous-argv.js";

const cliName = (word: string) => /^(?:atag|atomic-agent)(?:\.cmd)?(?:@[^\s/]+)?$/.test(programName(word));
const cliEntry = (word: string) => cliName(word) || /(?:^|[\\/])dist[\\/]cli[\\/]index\.[cm]?js$/i.test(word);

function outerSegments(line: string): string[][] {
  return splitCommandSegments(liftSubstitutions(line)?.outer ?? line);
}

function topLevelSegments(input: GuardInput): string[][] {
  const line = input.shellLine ?? (/\s/.test(input.cmd) ? [input.cmd, ...input.rawArgs].join(" ") : undefined);
  return line === undefined ? [[input.cmd, ...input.rawArgs]] : outerSegments(line);
}

function builtinWords(words: readonly string[]): readonly string[] {
  if (words[0] === "{") words = words.slice(1);
  while (["builtin", "command"].includes(words[0] ?? "")) {
    const command = words[0] === "command";
    words = words.slice(1);
    while (words[0]?.startsWith("-")) {
      if (command && ["-v", "-V"].includes(words[0]!)) return [];
      words = words.slice(1);
    }
  }
  return words;
}

function literalScripts(words: readonly string[]): string[] {
  words = builtinWords(words);
  const name = programName(words[0] ?? ""), args = words.slice(1);
  if (NESTED_SHELL_PROGRAMS.includes(name)) return scanNestedShellOptions(args, name).scripts;
  if (name === "eval") return [args.join(" ")];
  const flag = name === "cmd" ? args.findIndex(arg => /^\/[ck]$/i.test(arg))
    : ["pwsh", "powershell"].includes(name) ? args.findIndex(arg => /^-(?:c|command)$/i.test(arg)) : -1;
  if (flag >= 0) return [args.slice(flag + 1).join(" ")];
  if (["su", "script", "flock"].includes(name)) return args.flatMap((arg, i) =>
    /^(?:-[A-Za-z]*c|--command)$/.test(arg) && args[i + 1] !== undefined ? [args[i + 1]!]
      : arg.startsWith("--command=") ? [arg.slice(10)] : []);
  return [];
}
function persistentMarkerReset(words: readonly string[]): boolean {
  // A declaration may be the first command in a literal function body.
  words = builtinWords(words);
  const name = programName(words[0] ?? ""), args = words.slice(1);
  if (name === "unset") return args.includes("ATOMIC_AGENT_TOOL_CHILD");
  if (name === "set") return args.some(arg => /^ATOMIC_AGENT_TOOL_CHILD=$/i.test(arg));
  if (name === "exec" && args.includes("-c")) return true;
  if (name === "export" && args.includes("-n") && args.includes("ATOMIC_AGENT_TOOL_CHILD")) return true;
  if (["declare", "typeset", "local"].includes(name)) {
    const optionsEnd = args.indexOf("--");
    const options = optionsEnd < 0 ? args : args.slice(0, optionsEnd);
    const removes = options.some(arg => /^\+[A-Za-z]*x[A-Za-z]*$/.test(arg) || /^-[A-Za-z]*n[A-Za-z]*$/.test(arg));
    const nameref = options.some(arg => /^-[A-Za-z]*n[A-Za-z]*$/.test(arg));
    return removes && args.some(arg => /^ATOMIC_AGENT_TOOL_CHILD(?:=|$)/.test(arg)) ||
      nameref && args.some(arg => /^[A-Za-z_][A-Za-z0-9_]*=ATOMIC_AGENT_TOOL_CHILD$/.test(arg));
  }
  if (name === "remove-item" && args.some(arg => /^env:ATOMIC_AGENT_TOOL_CHILD$/i.test(arg))) return true;
  return words.every(word => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) && words.some(word => /^ATOMIC_AGENT_TOOL_CHILD=$/i.test(word));
}

function markerResetSegments(segments: readonly (readonly string[])[], depth = 0): boolean {
  if (depth >= 8) return true;
  const opaqueRefs = new Set<string>();
  for (let words of segments) {
    if (persistentMarkerReset(words)) return true;
    words = builtinWords(words);
    const name = programName(words[0] ?? ""), args = words.slice(1);
    if (name === "eval" && markerResetSegments(outerSegments(args.join(" ")), depth + 1)) return true;
    const declaration = ["declare", "typeset", "local"].includes(name);
    const optionsEnd = args.indexOf("--");
    const options = optionsEnd < 0 ? args : args.slice(0, optionsEnd);
    const removal = name === "unset" || name === "export" && options.includes("-n") ||
      declaration && options.some(arg => /^\+[A-Za-z]*x[A-Za-z]*$/.test(arg));
    if (removal && args.some(arg => opaqueRefs.has(arg.split("=")[0]!))) return true;
    if (declaration && options.some(arg => /^-[A-Za-z]*n[A-Za-z]*$/.test(arg))) {
      for (const arg of args) {
        const ref = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/.exec(arg);
        if (ref && (ref[2] === undefined || isComputedWord(ref[2]))) opaqueRefs.add(ref[1]!);
      }
    }
  }
  return false;
}

function invocationTarget(words: readonly string[], depth = 0, boundary?: { reset: boolean }): readonly string[] {
  if (depth >= 8) return ["atag", "$__computed__"];
  const chain = shellWrapperSegments(words);
  // Use the credential-specific env option boundaries (including -S and -iu).
  const env = chain.find(part => programName(part[0] ?? "") === "env");
  const environment = env ? credentialEnvCommand(env.slice(1)) : undefined;
  if (boundary && chain.some(part => programName(part[0] ?? "") === "env" && credentialEnvCommand(part.slice(1)).reset)) boundary.reset = true;
  const target = environment?.command ?? words;
  const unwrapped = shellWrapperSegments(target).at(-1) ?? target;
  const identity = credentialIdentityCommand(unwrapped);
  return identity === null ? unwrapped : invocationTarget(identity, depth + 1, boundary);
}

/** Scoped resets follow their wrapper's descendants, not unrelated commands. */
function resetTargets(segments: readonly (readonly string[])[]): { explicit: Set<string>; privileged: Set<string>; nested: string[][] } {
  const explicit = new Set<string>(), privileged = new Set<string>();
  const nested: string[][] = [];
  for (const words of segments) {
    const chain = shellWrapperSegments(words);
    const boundary = { reset: false };
    const target = invocationTarget(words, 0, boundary);
    const assignmentEnd = words.findIndex(word => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
    const assignments = words.slice(0, assignmentEnd < 0 ? words.length : assignmentEnd);
    const clears = boundary.reset || assignments.some(word => /^ATOMIC_AGENT_TOOL_CHILD=$/i.test(word)) ||
      chain.some(part => programName(part[0] ?? "") === "env" && credentialEnvCommand(part.slice(1)).reset) ||
      literalScripts(invocationTarget(words)).some(body => markerResetSegments(outerSegments(body)));
    const identity = chain.some(part => credentialIdentityResets(part) || programName(part[0] ?? "") === "su" && part.slice(1).some(arg => /^(?:-[A-Za-z]*c|--command)(?:=|$)/.test(arg)));
    if (!clears && !identity) continue;
    const descendants = [
      ...credentialCommandSegments({ cmd: words[0] ?? "", rawArgs: words.slice(1), cwd: "" }),
      ...credentialCommandSegments({ cmd: target[0] ?? "", rawArgs: target.slice(1), cwd: "" }),
    ];
    nested.push(...descendants);
    for (const descendant of descendants) {
      const descendantBoundary = { reset: false };
      const key = JSON.stringify(invocationTarget(descendant, 0, descendantBoundary));
      if (clears || descendantBoundary.reset) explicit.add(key);
      if (identity) privileged.add(key);
    }
  }
  return { explicit, privileged, nested };
}

/** Import writes protected configuration; the CLI independently refuses children. */
export const configImportRule: Rule = {
  id: "dangerous.secrets_config_import",
  layer: "dangerous",
  match(_input, raw) {
    const top = topLevelSegments(raw);
    const segments = [...top, ...credentialCommandSegments(raw)];
    const persistent = markerResetSegments(top);
    const scoped = resetTargets(segments);
    for (const words of [...segments, ...scoped.nested]) {
      const target = invocationTarget(words);
      const key = JSON.stringify(target);
      const explicitReset = persistent || scoped.explicit.has(key);
      const reset = explicitReset || scoped.privileged.has(key);
      let i = 0;
      const program = programName(target[0] ?? "");
      // A calculated executable can be the agent under any spelling. Do not
      // resolve variables/assignments or execute substitutions to guess it.
      let indeterminate = explicitReset && isComputedWord(target[0] ?? "");
      if (["npx", "bunx", "npm", "pnpm", "yarn"].includes(program)) {
        i = target.findIndex((word, index) => cliEntry(word) && !["-p", "--package"].includes(target[index - 1] ?? ""));
      } else if (program === "node" || program === "nodejs") {
        const script = interpreterScript(["node", ...target.slice(1)], raw.cwd);
        const entry = script?.kind === "file" ? script.operand : undefined;
        i = entry === undefined ? -1 : target.indexOf(entry);
        const knownAgent = entry !== undefined && (/(?:^|[\\/])cli[\\/]index\.[cm]?js$/i.test(entry) || /(?:^|[\\/])\.bin[\\/](?:atag|atomic-agent)(?:\.cmd)?$/i.test(entry));
        const informational = target.length === 2 && ["-v", "--version", "--help"].includes(target[1]!);
        indeterminate ||= reset && !informational && (entry === undefined || isComputedWord(entry));
        if (!knownAgent && !indeterminate) continue;
      }
      if (!indeterminate && (i < 0 || !["node", "nodejs"].includes(program) && !cliEntry(target[i] ?? ""))) continue;
      const verb = target.slice(i + 1).find(word => !word.startsWith("-"));
      const list = words.some(word => ["xargs", "parallel"].includes(programName(word)));
      if (indeterminate || reset || verb === "import" || verb === "launch" || verb !== undefined && isComputedWord(verb) || verb === undefined && list) {
        // Preserve #307's precise credential reason without losing reset consent.
        const precise = matchDangerousArgv(_input);
        const tail = target.slice(i + 2).filter(word => !word.startsWith("-"));
        const credentialStatus = isComputedWord(verb ?? "") && tail[0]?.toLowerCase() === "secrets" && tail[1]?.toLowerCase() === "status";
        if (precise && (["dangerous.secrets_store_move", "dangerous.secrets_value_access"].includes(precise.rule) || credentialStatus && precise.rule === "dangerous.skill_approval_origin")) return {
          ...precise, requireExplicitDecision: true,
        };
        return {
          action: "approval_required", rule: "dangerous.secrets_config_import", requireExplicitDecision: true,
          reason: indeterminate ? "indeterminate program identity after removing the agent child boundary" : reset ? "invoke the agent CLI after removing its child boundary" : "import or dynamically choose an agent CLI operation",
        };
      }
    }
    return null;
  },
};
