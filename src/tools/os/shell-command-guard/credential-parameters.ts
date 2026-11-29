import { liftSubstitutions, matchingClose, PRINTED_PLACEHOLDER, SUBSTITUTION_PLACEHOLDER } from "./command-substitution.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { lexShellLine, type ShellWord } from "./shell-line-lexer.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { credentialPrintfOutput } from "./credential-printf-output.js";
import { credentialSubstitutionInput } from "./credential-substitution-input.js";
import { credentialFunctionPositionals } from "./credential-function-positionals.js";

/** A named Bash printf target and the format/value arguments after it. */
export function credentialPrintfAssignment(words: readonly string[]): { name: string; args: string[] } | undefined {
  if (programName(words[0] ?? "") !== "printf") return undefined;
  let name: string | undefined, index = 1;
  for (; index < words.length; index++) {
    const option = words[index]!;
    if (option === "--") { index++; break; }
    if (!option.startsWith("-") || option === "-") break;
    if (!option.startsWith("-v")) return undefined;
    const destination = option.slice(2) || words[++index] || "";
    name = /^([A-Za-z_]\w*)(?:\[[^\]]+\])?$/.exec(destination)?.[1];
    if (!name) return undefined;
  }
  return name ? { name, args: words.slice(index) } : undefined;
}

export interface CredentialCommandParameter {
  name: string;
  positional: boolean;
  assigns: boolean;
  end: number;
  indirect: boolean;
}

/** Recognize syntax only: never resolve a parameter or consult the process environment. */
export function credentialCommandParameter(word: string): CredentialCommandParameter | undefined {
  let body: string, end: number;
  if (word.startsWith("${")) {
    const close = matchingClose(word, 2, "{", "}");
    if (close < 0) return undefined;
    body = word.slice(2, close);
    end = close + 1;
  } else {
    const simple = /^\$([A-Za-z_]\w*|[0-9@*])/.exec(word);
    if (!simple) return undefined;
    body = simple[1]!;
    end = simple[0].length;
  }
  if (end !== word.length && !/^\$(?:\{IFS\}|IFS\b)/.test(word.slice(end))) return undefined;
  const indirect = body.startsWith("!");
  if (indirect) body = body.slice(1);
  const root = /^([A-Za-z_]\w*|\d+|[@*])/.exec(body);
  if (!root) return undefined;
  return {
    name: root[1]!,
    positional: /^(?:\d+|[@*])$/.test(root[1]!),
    assigns: /^(?:\[[\s\S]*\])?:?=/.test(body.slice(root[0].length)),
    end,
    indirect,
  };
}

function controlWords<T extends ShellWord>(group: readonly T[]): T[] {
  const words = [...group];
  while (["{", "then", "do", "else", "elif", "if", "while", "until", "!"].includes(words[0]?.text ?? "")) words.shift();
  return words;
}

function literalPrintfAssignment(group: readonly ShellWord[]): { name: string; value: string | undefined } | undefined {
  const words = controlWords(group), target = shellWrapperSegments(words.map(word => word.text)).at(-1) ?? [];
  const assignment = credentialPrintfAssignment(target);
  if (!assignment) return undefined;
  const offset = words.length - target.length;
  const literal = offset >= 0 && words.slice(words.length - assignment.args.length).every(word => !word.dynamic);
  return { name: assignment.name, value: literal ? credentialPrintfOutput(assignment.args) : undefined };
}

type ParameterWord = ShellWord & { origins?: string[] };

function parameterCommandWords(line: string, depth = 0): ParameterWord[][] {
  if (depth >= 8) return [];
  const heredocs = maskHeredocBodies(line), masked = heredocs.text;
  const lifted = liftSubstitutions(masked, true, false, true), outer = lifted?.outer ?? masked;
  const tokens = lexShellLine(outer, "posix", undefined, false, true, true) ?? [];
  const result: ParameterWord[][] = [];
  let words: ParameterWord[] = [], skip = false;
  const add = (group: ParameterWord[]) => {
    const command = controlWords(group);
    if (command[0]?.literal && ["for", "select"].includes(command[0].text) && command[2]?.literal && command[2].text === "do") {
      result.push(command.slice(0, 2));
      if (command.length > 3) result.push(command.slice(3));
    } else if (group.length) result.push(group);
  };
  for (const token of tokens) {
    if (token.kind === "word") {
      if (!skip) {
        const origins = lifted?.placements?.filter(part => !part.process && token.span && part.start >= token.span[0] && part.end <= token.span[1])
          .map(part => heredocs.restore(lifted.inner[part.index]!));
        words.push({ ...token, ...(origins?.length ? { origins } : {}) });
      }
      skip = false;
    } else if (token.kind === "redirect") skip = true;
    else { add(words); words = []; skip = false; }
  }
  add(words);
  for (const command of [...result]) {
    const words = command.map(word => word.text);
    while (["{", "then", "do", "else", "elif", "if", "while", "until", "!"].includes(words[0] ?? "")) words.shift();
    for (const target of shellWrapperSegments(words)) {
      const name = programName(target[0] ?? ""), args = target.slice(1), bodies: string[] = [];
      if (NESTED_SHELL_PROGRAMS.includes(name)) bodies.push(...scanNestedShellOptions(args, name).scripts);
      if (name === "eval") bodies.push(args.join(" "));
      if (["script", "su", "flock"].includes(name)) for (let i = 0; i < args.length; i++) {
        if (/^(?:-[A-Za-z]*c|--command)$/.test(args[i] ?? "") && args[i + 1] !== undefined) bodies.push(args[i + 1]!);
        else if (args[i]!.startsWith("--command=")) bodies.push(args[i]!.slice(10));
      }
      for (const body of bodies) result.push(...parameterCommandWords(body, depth + 1));
    }
  }
  return result;
}

/** Literal assignments only; quoted data and inherited IFS never set separators. */
export function credentialLiteralIfs(line: string): ReadonlySet<string> {
  const separators = new Set<string>();
  for (const words of parameterCommandWords(line)) {
    const formatted = literalPrintfAssignment(words);
    if (formatted?.name === "IFS" && formatted.value !== undefined) for (const char of formatted.value) separators.add(char);
    for (const word of words) {
      if (["{", "then", "do", "else", "if", "while", "until", "export", "readonly", "declare", "typeset", "local", "env"].includes(word.text) || word.text.startsWith("-")) continue;
      const assignment = /^([A-Za-z_]\w*)\+?=(.*)$/s.exec(word.text);
      if (!assignment) break;
      if (assignment[1] === "IFS" && !word.dynamic) for (const char of assignment[2]!) separators.add(char);
    }
  }
  return separators;
}

/** One-hop literal producer arguments; no inherited values or computed assignments. */
export function credentialLiteralParameterValues(line: string): ReadonlyMap<string, string> {
  const values = new Map<string, string>();
  for (const words of parameterCommandWords(line)) {
    for (const word of words) {
      if (["{", "then", "do", "else", "if", "while", "until", "export", "readonly", "declare", "typeset", "local", "env"].includes(word.text) || word.text.startsWith("-")) continue;
      const assignment = /^([A-Za-z_]\w*)(?:\[[\s\S]*\])?(\+?=)(.*)$/s.exec(word.text);
      if (!assignment) break;
      if (!word.dynamic) {
        if (assignment[2] === "=") values.set(assignment[1]!, assignment[3]!);
        else if (values.has(assignment[1]!)) values.set(assignment[1]!, values.get(assignment[1]!)! + assignment[3]!);
      }
    }
    const formatted = literalPrintfAssignment(words);
    if (formatted?.value !== undefined) values.set(formatted.name, formatted.value);
  }
  return values;
}

/** Static command fragments from an explicit value or a contributing loop list. */
export function credentialAssignedCommands(line: string, depth = 0): Array<{ name: string; value: string; text: string; loop: boolean }> {
  if (depth >= 8) return [];
  const groups = parameterCommandWords(line), values = credentialLiteralParameterValues(line);
  const loops = new Map<string, string[]>();
  let positionals: string[] = [];
  for (const group of groups) {
    const words = controlWords(group);
    const literalValues = (items: readonly ParameterWord[]) => items.flatMap(word => !word.dynamic ? [word.text] : word.origins ?? []);
    if (words[0]?.text === "set" && words[1]?.text === "--") positionals = literalValues(words.slice(2));
    if (!words[0]?.literal || !["for", "select"].includes(words[0].text) || !/^[A-Za-z_]\w*$/.test(words[1]?.text ?? "")) continue;
    const list = words[2]?.text === "in" ? words.slice(3) : [];
    const usesPositionals = list.length === 0 || list.some(word => credentialCommandParameter(word.text)?.positional);
    const candidates = [...literalValues(list), ...(usesPositionals ? [...positionals, positionals.join(" ")] : [])];
    const name = words[1]!.text;
    loops.set(name, [...(loops.get(name) ?? []), ...candidates]);
  }
  const commands: Array<{ name: string; value: string; text: string; loop: boolean }> = [];
  for (const group of groups) for (const target of shellWrapperSegments(controlWords(group).map(word => word.text))) {
    const parameter = credentialCommandParameter(target[0] ?? "");
    if (!parameter) continue;
    const assigned = values.get(parameter.name);
    for (const source of [...(assigned === undefined ? [] : [{ value: assigned, loop: false }]), ...(loops.get(parameter.name) ?? []).map(value => ({ value, loop: true }))]) {
      const value = parameter.indirect ? values.get(source.value) : source.value;
      if (value !== undefined) commands.push({ ...source, name: parameter.name, text: [value + target[0]!.slice(parameter.end), ...target.slice(1)].join(" ") });
    }
  }
  for (const call of credentialFunctionPositionals(line)) {
    const args = call.values.map(value => "'" + value.replaceAll("'", "'\\''") + "'").join(" ");
    commands.push(...credentialAssignedCommands(`set -- ${args}; ${call.body}`, depth + 1));
  }
  return commands;
}

/** Provenance of a substituted program, plus operands belonging to that command. */
export function credentialSubstitutionCommands(line: string): Array<{ source: string; text: string; readsInput: boolean }> {
  const values = credentialLiteralParameterValues(line), commands: Array<{ source: string; text: string; readsInput: boolean }> = [];
  for (const group of parameterCommandWords(line)) {
    const words = controlWords(group);
    const stages = shellWrapperSegments(words.map(word => word.text));
    for (const target of stages) {
      if (![SUBSTITUTION_PLACEHOLDER, PRINTED_PLACEHOLDER].includes(target[0] ?? "")) continue;
      const word = words[words.length - target.length];
      for (const body of word?.origins ?? []) {
        const referenced = [...body.matchAll(/\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g)]
          .flatMap(match => { const value = values.get(match[1] ?? match[2]!); return value === undefined ? [] : [value]; });
        const source = [body, ...referenced].join(" ");
        const envDataSlot = target.length > 1 && !["import", "config", "secrets"].includes(target[1]!) && stages.some(stage => programName(stage[0] ?? "") === "env");
        commands.push({ source, text: [source, ...target.slice(1)].join(" "), readsInput: credentialSubstitutionInput(line, body, envDataSlot) });
      }
    }
  }
  return commands;
}

/** Full parameter syntax in command position; the shared personal parser stays unchanged. */
export function credentialCommandParameters(line: string): CredentialCommandParameter[] {
  return parameterCommandWords(line).flatMap(group => shellWrapperSegments(controlWords(group).map(word => word.text))
    .flatMap(target => { const parameter = credentialCommandParameter(target[0] ?? ""); return parameter ? [parameter] : []; }));
}

function arrayReader(group: readonly ShellWord[]): { name?: string; delimiter?: string } {
  const words = controlWords(group), target = shellWrapperSegments(words.map(word => word.text)).at(-1) ?? [];
  if (!["mapfile", "readarray"].includes(programName(target[0] ?? ""))) return {};
  const offset = words.length - target.length;
  let name: string | undefined = "MAPFILE", delimiter: string | undefined, options = true;
  for (let i = 1; i < target.length; i++) {
    const text = target[i]!;
    if (options && text === "--") { options = false; continue; }
    if (options && text.startsWith("-")) {
      if (text === "--help") return {};
      for (let flag = 1; flag < text.length; flag++) {
        if (text[flag] === "t") continue;
        if (!"dnOscCu".includes(text[flag]!)) return {};
        const attached = text.slice(flag + 1), valueIndex = attached ? i : ++i;
        const value = attached || target[valueIndex] || "";
        if (text[flag] === "d" && !words[offset + valueIndex]?.dynamic) delimiter = value[0] ?? "\0";
        break;
      }
      continue;
    }
    name = /^([A-Za-z_]\w*)(?:\[[\s\S]*\])?$/.exec(text)?.[1]; break;
  }
  return { name, delimiter };
}

/** Literal array-reader delimiters can separate the command words supplied as elements. */
export function credentialArrayDelimiters(line: string): ReadonlySet<string> {
  return new Set(parameterCommandWords(line).flatMap(group => {
    const reader = arrayReader(group); return reader.name && reader.delimiter !== undefined ? [reader.delimiter] : [];
  }));
}

/** Local assignments/read targets and contributing loop lists, never inherited values. */
export function credentialParameterBindings(line: string, protectedLoops: ReadonlySet<string> = new Set()): ReadonlySet<string> {
  const names = new Set<string>(protectedLoops);
  const target = (word: string) => /^([A-Za-z_]\w*)(?:\[[\s\S]*\])?$/.exec(word)?.[1];
  const groups = parameterCommandWords(line);
  for (const group of groups) {
    const words = controlWords(group);
    if (words[0]?.literal && ["for", "select"].includes(words[0].text)) {
      const name = target(words[1]?.text ?? "");
      if (name && protectedLoops.has(name)) names.add(name);
    }
    for (const command of shellWrapperSegments(words.map(word => word.text))) {
      const assignment = credentialPrintfAssignment(command);
      if (assignment) names.add(assignment.name);
    }
    for (const word of words) {
      const parameter = word.dynamic ? credentialCommandParameter(word.text) : undefined;
      if (parameter?.assigns) names.add(parameter.name);
    }
    let index = 0;
    for (; index < words.length; index++) {
      const text = words[index]!.text;
      if (["export", "readonly", "declare", "typeset", "local", "env"].includes(text) || text.startsWith("-")) continue;
      const assignment = /^([A-Za-z_]\w*)(?:\[[\s\S]*\])?\+?=/.exec(text);
      if (!assignment) break;
      names.add(assignment[1]!);
    }
    const reader = arrayReader(words);
    if (reader.name) { names.add(reader.name); continue; }
    if (words[index]?.text !== "read") continue;
    let operands = false, options = true;
    for (index++; index < words.length; index++) {
      const text = words[index]!.text;
      if (options && text === "--") { options = false; continue; }
      if (options && /^-[A-Za-z]+$/.test(text)) {
        for (let flag = 1; flag < text.length; flag++) {
          if (!"adnNptui".includes(text[flag]!)) continue;
          const value = text.slice(flag + 1) || words[++index]?.text || "";
          if (text[flag] === "a") { const name = target(value); if (name) names.add(name); operands = true; }
          break;
        }
        continue;
      }
      operands = true;
      const name = target(text); if (name) names.add(name);
    }
    if (!operands) names.add("REPLY");
  }
  return names;
}
