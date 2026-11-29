import type { GuardInput } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { isComputedWord, liftSubstitutions } from "./command-substitution.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { credentialEnvCommand } from "./credential-env-command.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { interpreterScript } from "../shell/org-script-operands.js";
import { readGitSubcommand } from "./rules-policy.js";

export type MarkerLiteralMode = "all" | "environment" | "reset";

function readsNodeEnvironment(words: readonly string[]): boolean {
  if (!["node", "nodejs"].includes(programName(words[0] ?? ""))) return false;
  const script = interpreterScript(["node", ...words.slice(1)]);
  if (script?.kind !== "inline" || words.some(word => /^(?:-r|--require|--import|--loader)(?:=|$)/.test(word))) return false;
  const index = words.findIndex((word, i) => i > 0 && /^(?:-[ep]|--eval(?:=|$)|--print(?:=|$))/.test(word));
  if (index < 0) return false;
  const option = words[index]!;
  const code = option.startsWith("--") ? option.includes("=") ? option.slice(option.indexOf("=") + 1) : words[index + 1] : option.length > 2 ? option.slice(2) : words[index + 1];
  if (code === undefined) return false;
  const expression = code.replace(/\s+/g, "").replace(/(?:console\.log|process\.stdout\.write|JSON\.stringify|Object\.(?:keys|values|entries))\(/g, "(");
  return /^\(*process\.env(?:\.[A-Za-z_]\w*|\[['"][A-Za-z_]\w*['"]\])*\)*;?$/.test(expression);
}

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
export function markerLiteralSource(input: GuardInput, mode: MarkerLiteralMode = "all"): string {
  const line = input.shellLine ?? [input.cmd, ...input.rawArgs].join(" ");
  const shell = input.shellLine !== undefined || /\s/.test(input.cmd) && input.rawArgs.length === 0;
  const wordsEvidence = (words: readonly string[], depth: number, substitutions: ReadonlyMap<number, string[]> = new Map()): string[] => {
    const omitted = new Set<number>(), nested: string[] = [];
    const nonempty = (index: number) => {
      const value = /^ATOMIC_AGENT_TOOL_CHILD=(.+)$/s.exec(words[index] ?? "")?.[1];
      if (value !== undefined && !isComputedWord(value)) omitted.add(index);
    };
    for (let i = 0; i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!); i++) nonempty(i);
    let start = 0;
    while (["{", "then", "do", "else", "elif", "if", "while", "until", "!"].includes(words[start] ?? "")) start++;
    for (const part of shellWrapperSegments(words.slice(start))) {
      const offset = words.length - part.length, name = programName(part[0] ?? ""), args = part.slice(1);
      if (name === "env") {
        const end = part.length - credentialEnvCommand(args).command.length;
        for (let i = 1; i < end; i++) nonempty(offset + i);
      }
      if (["export", "declare", "typeset", "local", "readonly"].includes(name)) for (let i = 1; i < part.length; i++) nonempty(offset + i);
      const environmentRead = ["grep", "egrep", "fgrep", "rg", "ag", "printenv"].includes(name);
      const readOnly = environmentRead || ["echo", "cat"].includes(name) || name === "printf" && !/^-[^-]*v/.test(args[0] ?? "") || name === "git" && readGitSubcommand(args)?.verb === "log" || readsNodeEnvironment(part);
      if (mode === "environment" && environmentRead || mode === "reset" && readOnly) for (let i = 1; i < part.length; i++) omitted.add(offset + i);
      if (mode === "reset" && name === "env" && !args.some(arg => arg === "--unset" || arg.startsWith("--unset=") || /^-[^-]*u/.test(arg))) {
        const end = part.length - credentialEnvCommand(args).command.length;
        for (let i = 1; i < end; i++) omitted.add(offset + i);
      }
      const scripts = NESTED_SHELL_PROGRAMS.includes(name) || isComputedWord(part[0] ?? "") ? scanNestedShellOptions(args, name).scripts : [];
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
    if (mode === "reset") for (const [index, bodies] of substitutions) if (!omitted.has(index)) nested.push(...bodies);
    return [...words.filter((_word, index) => !omitted.has(index)), ...nested];
  };
  const lineEvidence = (source: string, depth: number): string[] => {
    if (depth >= 8) return [source];
    const clean = withoutComments(source.replace(/\\\r?\n/g, ""));
    const lifted = liftSubstitutions(clean, false, false, true);
    const outer = lifted?.outer ?? clean;
    let tokens = lexShellLine(outer, "posix", undefined, false, false, true);
    if (!tokens) {
      const recovered = lexShellLine(outer, "posix", undefined, false, true, true);
      const last = recovered?.filter(token => token.kind === "word").at(-1);
      if (last?.kind !== "word" || !last.span || !/^[\s;|&()]*$/.test(outer.slice(last.span[1]))) return [clean];
      tokens = recovered;
    }
    if (!tokens) return [clean];
    const evidence: string[] = [], words: string[] = [], substitutions = new Map<number, string[]>();
    const flush = () => { evidence.push(...wordsEvidence(words, depth, substitutions)); words.length = 0; substitutions.clear(); };
    for (const token of tokens) {
      if (token.kind === "word") {
        const bodies = lifted?.placements?.filter(part => token.span && part.start >= token.span[0] && part.start < token.span[1]).map(part => lifted.inner[part.index]!) ?? [];
        if (bodies.length) substitutions.set(words.length, bodies);
        words.push(token.text);
      }
      else if (token.kind !== "redirect") flush();
    }
    flush();
    for (const body of lifted?.inner ?? []) evidence.push(...lineEvidence(body, depth + 1));
    return evidence;
  };
  return (shell ? lineEvidence(line, 0) : wordsEvidence([input.cmd, ...input.rawArgs], 0)).join(" ");
}
