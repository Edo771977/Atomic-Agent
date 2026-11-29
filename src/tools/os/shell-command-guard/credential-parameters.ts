import { liftSubstitutions, matchingClose } from "./command-substitution.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { lexShellLine, type ShellWord } from "./shell-line-lexer.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";


/** A named Bash printf target and the format/value arguments after it. */
export function credentialPrintfAssignment(words: readonly string[]): { name: string; args: string[] } | undefined {
  if (programName(words[0] ?? "") !== "printf" || words[1] !== "-v") return undefined;
  const name = /^([A-Za-z_]\w*)(?:\[[^\]]+\])?$/.exec(words[2] ?? "")?.[1];
  return name ? { name, args: words.slice(3) } : undefined;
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

function controlWords(group: readonly ShellWord[]): ShellWord[] {
  const words = [...group];
  while (["{", "then", "do", "else", "elif", "if", "while", "until", "!"].includes(words[0]?.text ?? "")) words.shift();
  return words;
}

function parameterCommandWords(line: string, depth = 0): ShellWord[][] {
  if (depth >= 8) return [];
  const masked = maskHeredocBodies(line).text;
  const outer = liftSubstitutions(masked, true, false, true)?.outer ?? masked;
  const tokens = lexShellLine(outer, "posix", undefined, false, true, true) ?? [];
  const result: ShellWord[][] = [];
  let words: ShellWord[] = [], skip = false;
  for (const token of tokens) {
    if (token.kind === "word") {
      if (!skip) words.push(token);
      skip = false;
    } else if (token.kind === "redirect") skip = true;
    else { if (words.length) result.push(words); words = []; skip = false; }
  }
  if (words.length) result.push(words);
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

/** Local assignments/read targets and contributing loop lists, never inherited values. */
export function credentialParameterBindings(line: string, protectedLoops: ReadonlySet<string> = new Set()): ReadonlySet<string> {
  const names = new Set<string>();
  const target = (word: string) => /^([A-Za-z_]\w*)(?:\[[\s\S]*\])?$/.exec(word)?.[1];
  const groups = parameterCommandWords(line);
  for (const group of groups) {
    const words = controlWords(group);
    if (words[0]?.literal && ["for", "select"].includes(words[0].text) && words[2]?.text === "in") {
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
    const terminal = shellWrapperSegments(words.map(word => word.text)).at(-1) ?? [];
    if (["mapfile", "readarray"].includes(programName(terminal[0] ?? ""))) {
      let name: string | undefined = "MAPFILE", options = true;
      for (let i = 1; i < terminal.length; i++) {
        const text = terminal[i]!;
        if (options && text === "--") { options = false; continue; }
        if (options && text.startsWith("-")) {
          if (text === "--help") { name = undefined; break; }
          for (let flag = 1; flag < text.length; flag++) if ("dnOscCu".includes(text[flag]!)) {
            if (!text.slice(flag + 1)) i++;
            break;
          }
          continue;
        }
        name = target(text); break;
      }
      if (name) names.add(name);
      continue;
    }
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
