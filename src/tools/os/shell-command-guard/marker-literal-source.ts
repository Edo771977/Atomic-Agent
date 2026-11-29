import type { GuardInput } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { isComputedWord, liftSubstitutions } from "./command-substitution.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { credentialEnvCommand } from "./credential-env-command.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { analyzeMarkerResetSource } from "./marker-reset-source.js";

export type MarkerLiteralMode = "all" | "reset";

/** Evidence only: do not rewrite commands or the shared echo/heredoc reader. */
export function markerLiteralSource(input: GuardInput, mode: MarkerLiteralMode = "all"): string {
  if (mode === "reset") return analyzeMarkerResetSource(input).evidence.join(" ");
  const line = input.shellLine ?? [input.cmd, ...input.rawArgs].join(" ");
  const shell = input.shellLine !== undefined || /\s/.test(input.cmd) && input.rawArgs.length === 0;
  const wordsEvidence = (words: readonly string[], depth: number): string[] => {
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
      const optionEnd = args.indexOf("--"), options = optionEnd < 0 ? args : args.slice(0, optionEnd);
      const unexports = ["declare", "typeset", "local"].includes(name) && options.some(option => /^\+[A-Za-z]*x[A-Za-z]*$/.test(option));
      if (!unexports && ["export", "declare", "typeset", "local", "readonly"].includes(name)) for (let i = 1; i < part.length; i++) nonempty(offset + i);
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
    return [...words.filter((_word, index) => !omitted.has(index)), ...nested];
  };
  const lineEvidence = (source: string, depth: number): string[] => {
    if (depth >= 8) return [source];
    const masked = maskHeredocBodies(source);
    const clean = masked.text.replace(/\\\r?\n/g, "");
    const lifted = liftSubstitutions(clean, false, false, true);
    if (!lifted) return [source];
    const outer = lifted?.outer ?? clean;
    let tokens = lexShellLine(outer, "posix", undefined, true, false, true);
    if (!tokens) {
      const recovered = lexShellLine(outer, "posix", undefined, true, true, true);
      const last = recovered?.filter(token => token.kind === "word").at(-1);
      if (last?.kind !== "word" || !last.span || !/^[\s;|&()]*$/.test(outer.slice(last.span[1]))) return [source];
      tokens = recovered;
    }
    if (!tokens) return [source];
    const evidence: string[] = [], words: string[] = [];
    const flush = () => { evidence.push(...wordsEvidence(words, depth)); words.length = 0; };
    for (const token of tokens) {
      if (token.kind === "word") {
        words.push(masked.restore(token.text));
      }
      else if (token.kind !== "redirect") flush();
    }
    flush();
    for (const body of lifted?.inner ?? []) evidence.push(...lineEvidence(masked.restore(body), depth + 1));
    return evidence;
  };
  return (shell ? lineEvidence(line, 0) : wordsEvidence([input.cmd, ...input.rawArgs], 0)).join(" ");
}
