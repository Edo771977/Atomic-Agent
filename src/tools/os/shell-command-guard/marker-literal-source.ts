import type { GuardInput } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { isComputedWord, liftSubstitutions } from "./command-substitution.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { credentialEnvCommand } from "./credential-env-command.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

/** A comment starts at an unquoted word boundary, never inside an argv word. */
function withoutComments(line: string): string {
  let result = "", quote = "", boundary = true;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (char === "\\" && quote !== "'") { result += char + (line[++i] ?? ""); boundary = false; continue; }
    if (quote) { result += char; if (char === quote) quote = ""; continue; }
    if (["'", '"'].includes(char)) { quote = char; boundary = false; result += char; continue; }
    if (char === "#" && boundary) { while (i < line.length && line[i] !== "\n") i++; if (i < line.length) result += "\n"; boundary = true; continue; }
    result += char; boundary = /[\s;|&()<>]/.test(char);
  }
  return result;
}

/** Evidence only: do not rewrite commands or the shared echo/heredoc reader. */
export function markerLiteralSource(input: GuardInput, omitEnvironmentReads = false): string {
  const line = input.shellLine ?? [input.cmd, ...input.rawArgs].join(" ");
  const shell = input.shellLine !== undefined || /\s/.test(input.cmd) && input.rawArgs.length === 0;
  const wordsEvidence = (words: readonly string[], depth: number): string[] => {
    const omitted = new Set<number>(), nested: string[] = [];
    const nonempty = (index: number) => {
      const value = /^ATOMIC_AGENT_TOOL_CHILD=(.+)$/s.exec(words[index] ?? "")?.[1];
      if (value !== undefined && !isComputedWord(value)) omitted.add(index);
    };
    for (let i = 0; i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!); i++) nonempty(i);
    for (const part of shellWrapperSegments(words)) {
      const offset = words.length - part.length, name = programName(part[0] ?? ""), args = part.slice(1);
      if (name === "env") {
        const end = part.length - credentialEnvCommand(args).command.length;
        for (let i = 1; i < end; i++) nonempty(offset + i);
      }
      if (["export", "declare", "typeset", "local", "readonly"].includes(name)) for (let i = 1; i < part.length; i++) nonempty(offset + i);
      if (omitEnvironmentReads && ["grep", "egrep", "fgrep", "rg", "ag", "printenv"].includes(name)) for (let i = 1; i < part.length; i++) omitted.add(offset + i);
      const scripts = NESTED_SHELL_PROGRAMS.includes(name) ? scanNestedShellOptions(args, name).scripts : [];
      for (const body of scripts) {
        const index = args.indexOf(body);
        if (index >= 0) { omitted.add(offset + index + 1); nested.push(...lineEvidence(body, depth + 1)); }
      }
      if (name === "eval") {
        for (let i = 1; i < part.length; i++) omitted.add(offset + i);
        nested.push(...lineEvidence((args[0] === "--" ? args.slice(1) : args).join(" "), depth + 1));
      }
      if (name === "trap") {
        const index = args[0] === "--" ? 1 : 0;
        if (args[index] && !args[index]!.startsWith("-") && args.length > index + 1) {
          omitted.add(offset + index + 1); nested.push(...lineEvidence(args[index]!, depth + 1));
        }
      }
      if (name === "alias") for (let i = 0; i < args.length; i++) {
        const equals = args[i]!.indexOf("=");
        if (equals >= 0) { omitted.add(offset + i + 1); nested.push(args[i]!.slice(0, equals), ...lineEvidence(args[i]!.slice(equals + 1), depth + 1)); }
      }
    }
    return [...words.filter((_word, index) => !omitted.has(index)), ...nested];
  };
  const lineEvidence = (source: string, depth: number): string[] => {
    if (depth >= 8) return [source];
    const clean = withoutComments(source.replace(/\\\r?\n/g, ""));
    const lifted = liftSubstitutions(clean);
    const tokens = lexShellLine(lifted?.outer ?? clean, "posix");
    if (!tokens) return [clean];
    const evidence: string[] = [], words: string[] = [];
    const flush = () => { evidence.push(...wordsEvidence(words, depth)); words.length = 0; };
    for (const token of tokens) {
      if (token.kind === "word") words.push(token.text);
      else if (token.kind !== "redirect") flush();
    }
    flush();
    for (const body of lifted?.inner ?? []) evidence.push(...lineEvidence(body, depth + 1));
    return evidence;
  };
  return (shell ? lineEvidence(line, 0) : wordsEvidence([input.cmd, ...input.rawArgs], 0)).join(" ");
}
