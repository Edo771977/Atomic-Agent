import type { GuardInput, Rule } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { credentialCommandSegments } from "./credential-command-segments.js";
import { isComputedWord } from "./command-substitution.js";
import { builtinWords, compoundWords, literalMarkerMention, markerResetSegments, outerSegments } from "./marker-reset-analysis.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { credentialEnvCommand } from "./credential-env-command.js";
import { interpreterScript } from "../shell/org-script-operands.js";
import { credentialIdentityCommand, credentialIdentityFreshEnvironment, credentialIdentityResets } from "./credential-identity-wrapper.js";
import { matchDangerousArgv } from "./rules-dangerous-argv.js";
import { credentialCommandParameter, credentialParameterBindings } from "./credential-parameters.js";

const cliName = (word: string) => /^(?:atag|atomic-agent)(?:\.cmd)?(?:@[^\s/]+)?$/.test(programName(word));
const cliEntry = (word: string) => cliName(word) || /(?:^|[\\/])dist[\\/]cli[\\/]index\.[cm]?js$/i.test(word);

function topLevelSegments(input: GuardInput): string[][] {
  const line = input.shellLine ?? (/\s/.test(input.cmd) ? [input.cmd, ...input.rawArgs].join(" ") : undefined);
  return line === undefined ? [[input.cmd, ...input.rawArgs]] : outerSegments(line);
}

function literalScripts(words: readonly string[], literalEvidence = false): string[] {
  words = builtinWords(words);
  const name = programName(words[0] ?? ""), args = words.slice(1);
  if (NESTED_SHELL_PROGRAMS.includes(name)) return scanNestedShellOptions(args, name).scripts;
  if (name === "eval") return [(args[0] === "--" ? args.slice(1) : args).join(" ")];
  if (literalEvidence && name === "alias") return args.flatMap(arg => arg.includes("=") ? [arg.slice(arg.indexOf("=") + 1)] : []);
  if (literalEvidence && name === "trap") {
    const values = args[0] === "--" ? args.slice(1) : args;
    return values[0] && !values[0].startsWith("-") && values.length > 1 ? [values[0]] : [];
  }
  const flag = name === "cmd" ? args.findIndex(arg => /^\/[ck]$/i.test(arg))
    : ["pwsh", "powershell"].includes(name) ? args.findIndex(arg => /^-(?:c|command)$/i.test(arg)) : -1;
  if (flag >= 0) return [args.slice(flag + 1).join(" ")];
  if (["su", "script", "flock"].includes(name)) return args.flatMap((arg, i) =>
    /^(?:-[A-Za-z]*c|--command)$/.test(arg) && args[i + 1] !== undefined ? [args[i + 1]!]
      : arg.startsWith("--command=") ? [arg.slice(10)] : []);
  return [];
}

function literalBodyCandidates(segments: readonly (readonly string[])[]): string[][] {
  const result: string[][] = [], seen = new Set<string>();
  let pending = segments;
  for (let depth = 0; depth < 8 && pending.length; depth++) {
    const bodies = pending.flatMap(words => literalScripts(words, true)).filter(body => { if (seen.has(body)) return false; seen.add(body); return true; });
    pending = bodies.flatMap(body => [...outerSegments(body), ...credentialCommandSegments({ cmd: body, rawArgs: [], cwd: "" })])
      .map(words => [...compoundWords(words)]).filter(words => words.length > 0).flatMap(words => [words, ...findCommands(words)]);
    result.push(...pending.map(words => [...words]));
  }
  return result;
}

function boundCommand(word: string, names: ReadonlySet<string>): boolean {
  const parameter = credentialCommandParameter(word);
  return parameter !== undefined && (parameter.positional || parameter.assigns || names.has(parameter.name));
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
  if (boundary && credentialIdentityFreshEnvironment(unwrapped)) boundary.reset = true;
  const identity = credentialIdentityCommand(unwrapped);
  return identity === null ? unwrapped : invocationTarget(identity, depth + 1, boundary);
}

/** Only the first operand of each find execution action is a program. */
function findCommands(words: readonly string[]): string[][] {
  const target = invocationTarget(words);
  if (!["find", "gfind"].includes(programName(target[0] ?? ""))) return [];
  const commands: string[][] = [];
  for (let i = 1; i < target.length; i++) {
    if (!["-exec", "-execdir", "-ok", "-okdir"].includes(target[i]!)) continue;
    const end = target.findIndex((word, index) => index > i && [";", "+"].includes(word));
    const command = target.slice(i + 1, end < 0 ? undefined : end);
    if (command.length) commands.push([...command]);
    if (end < 0) break;
    i = end;
  }
  return commands;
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
      literalScripts(invocationTarget(words)).some(body => markerResetSegments(outerSegments(body), command => explicit.add(JSON.stringify(invocationTarget(command)))));
    const identity = chain.some(part => credentialIdentityResets(part) || programName(part[0] ?? "") === "su" && part.slice(1).some(arg => /^(?:-[A-Za-z]*c|--command)(?:=|$)/.test(arg)));
    if (!clears && !identity) continue;
    const descendants = [
      ...credentialCommandSegments({ cmd: words[0] ?? "", rawArgs: words.slice(1), cwd: "" }),
      ...credentialCommandSegments({ cmd: target[0] ?? "", rawArgs: target.slice(1), cwd: "" }),
    ];
    for (const descendant of [...descendants]) {
      descendants.push(...findCommands(descendant), ...literalScripts(descendant).flatMap(outerSegments).map(part => [...compoundWords(part)]).filter(part => part.length > 0));
    }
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
    const literal = literalMarkerMention(raw);
    const segments = [...top, ...credentialCommandSegments(raw)].map(words => [...compoundWords(words)]).filter(words => words.length > 0).flatMap(words => [words, ...findCommands(words)]);
    if (literal) segments.push(...literalBodyCandidates(segments));
    const localTargets = new Set<string>();
    const persistent = markerResetSegments(top, command => localTargets.add(JSON.stringify(invocationTarget(command))));
    const scoped = resetTargets(segments);
    const bindings = credentialParameterBindings(raw.shellLine ?? [raw.cmd, ...raw.rawArgs].join(" "));
    const literalReset = literal && (persistent || localTargets.size > 0 || scoped.explicit.size > 0 || literalMarkerMention(raw, "reset"));
    for (const words of [...segments, ...scoped.nested]) {
      const target = invocationTarget(words);
      const key = JSON.stringify(target);
      const explicitReset = persistent || localTargets.has(key) || scoped.explicit.has(key);
      const reset = explicitReset || scoped.privileged.has(key);
      let i = 0;
      const program = programName(target[0] ?? "");
      // A calculated executable can be the agent under any spelling. Do not
      // resolve variables/assignments or execute substitutions to guess it.
      let indeterminate = (explicitReset || literalReset || literal && boundCommand(target[0] ?? "", bindings)) && isComputedWord(target[0] ?? "");
      if (["npx", "bunx", "npm", "pnpm", "yarn"].includes(program)) {
        i = target.findIndex((word, index) => cliEntry(word) && !["-p", "--package"].includes(target[index - 1] ?? ""));
      } else if (program === "node" || program === "nodejs") {
        const script = interpreterScript(["node", ...target.slice(1)], raw.cwd);
        const entry = script?.kind === "file" ? script.operand : undefined;
        i = entry === undefined ? -1 : target.indexOf(entry);
        const knownAgent = entry !== undefined && (/(?:^|[\\/])cli[\\/]index\.[cm]?js$/i.test(entry) || /(?:^|[\\/])\.bin[\\/](?:atag|atomic-agent)(?:\.cmd)?$/i.test(entry));
        const informational = target.length === 2 && ["-v", "--version", "--help"].includes(target[1]!);
        indeterminate ||= !informational && ((reset || literalReset) && (entry === undefined || isComputedWord(entry)) || literal && entry !== undefined && isComputedWord(entry) && boundCommand(entry, bindings));
        if (!knownAgent && !indeterminate) continue;
      }
      if (!indeterminate && (i < 0 || !["node", "nodejs"].includes(program) && !cliEntry(target[i] ?? ""))) continue;
      const verb = target.slice(i + 1).find(word => !word.startsWith("-"));
      const list = words.some(word => ["xargs", "parallel"].includes(programName(word)));
      const existingMatch = indeterminate || reset || verb === "import" || verb === "launch" || verb !== undefined && isComputedWord(verb) || verb === undefined && list;
      const informational = target.length === i + 2 && ["--version", "-v", "--help"].includes(target[i + 1] ?? "");
      const literalConsumer = literal && (!informational || reset || literalReset || literalMarkerMention(raw, "environment"));
      if (literalConsumer || existingMatch) {
        // Preserve #307's precise credential reason without losing reset consent.
        const precise = matchDangerousArgv(_input);
        const tail = target.slice(i + 2).filter(word => !word.startsWith("-"));
        const credentialStatus = isComputedWord(verb ?? "") && tail[0]?.toLowerCase() === "secrets" && tail[1]?.toLowerCase() === "status";
        if (precise && (["dangerous.secrets_store_move", "dangerous.secrets_value_access"].includes(precise.rule) || credentialStatus && precise.rule === "dangerous.skill_approval_origin")) return {
          ...precise, requireExplicitDecision: true,
        };
        return {
          action: "approval_required", rule: "dangerous.secrets_config_import", requireExplicitDecision: true,
          reason: indeterminate ? "indeterminate program identity after removing the agent child boundary" : reset ? "invoke the agent CLI after removing its child boundary" : !existingMatch ? "literal agent child-boundary reference requires explicit consent" : "import or dynamically choose an agent CLI operation",
        };
      }
    }
    return null;
  },
};
