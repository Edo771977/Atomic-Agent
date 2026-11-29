import type { GuardInput } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions, splitCommandSegments } from "./command-segments.js";
import { isComputedWord, liftSubstitutions } from "./command-substitution.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { credentialCommandParameter, credentialPrintfAssignment } from "./credential-parameters.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { builtinWords } from "./marker-command-prefix.js";

interface Stage {
  words: string[];
  dynamic: Set<number>;
  substitutions: Map<number, string[]>;
  inputs: string[];
  outputs: Array<{ path: string; append: boolean }>;
  pipe: boolean;
}
const MARKER = "ATOMIC_AGENT_TOOL_CHILD";
const assignment = /^([A-Za-z_]\w*)(?:\[[^\]]*\])?=(.*)$/s;
const stage = (): Stage => ({ words: [], dynamic: new Set(), substitutions: new Map(), inputs: [], outputs: [], pipe: false });

function commandWords(words: readonly string[]): readonly string[] {
  if (words[0] === "function" && words.includes("{")) words = words.slice(words.indexOf("{") + 1);
  while (["{", "then", "do", "else", "elif", "if", "while", "until", "!"].includes(words[0] ?? "")) words = words.slice(1);
  return builtinWords(words);
}

function parse(source: string, ansiCQuotes: boolean): { stages: Stage[]; bodies: string[]; ambiguous: boolean } {
  const masked = maskHeredocBodies(source);
  const lifted = liftSubstitutions(masked.text.replace(/\\\r?\n/g, ""), true, false, true);
  const outer = lifted?.outer ?? source;
  let tokens = lifted && lexShellLine(outer, "posix", undefined, true, false, true, ansiCQuotes);
  if (!tokens) {
    const recovered = lifted && lexShellLine(outer, "posix", undefined, true, true, true, ansiCQuotes);
    const last = recovered?.filter(token => token.kind === "word").at(-1);
    if (last?.kind === "word" && last.span && /^[\s;|&()]*$/.test(outer.slice(last.span[1]))) tokens = recovered;
  }
  if (!tokens) return { stages: splitCommandSegments(source).map(words => ({ ...stage(), words, dynamic: new Set(words.flatMap((word, index) => isComputedWord(word) ? [index] : [])) })), bodies: [], ambiguous: true };
  const stages: Stage[] = [];
  let current = stage();
  const flush = (pipe = false) => { if (current.words.length || current.inputs.length) { current.pipe = pipe; stages.push(current); } current = stage(); };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "word") {
      const index = current.words.length;
      if (token.dynamic) current.dynamic.add(index);
      const bodies = lifted?.placements?.filter(part => token.span && part.start >= token.span[0] && part.start < token.span[1]).map(part => masked.restore(lifted.inner[part.index]!)) ?? [];
      if (bodies.length) current.substitutions.set(index, bodies);
      current.words.push(masked.restore(token.text));
    } else if (token.kind === "redirect") {
      const value = tokens[++i];
      if (value?.kind !== "word") continue;
      const text = masked.restore(value.text);
      if (token.writes === "here-string") current.inputs.push(text);
      else if (token.writes === "file") current.outputs.push({ path: text, append: token.operator === ">>" });
    } else flush(token.kind === "separator" && token.pipe);
  }
  flush();
  return { stages, bodies: lifted?.inner.map(masked.restore) ?? [], ambiguous: false };
}

/** Small literal producer vocabulary; no command, substitution or file is run. */
function formatLiteral(args: readonly string[]): string | undefined {
  const words = args[0] === "--" ? args.slice(1) : args;
  const format = words[0];
  if (format === undefined || /%(?![%sb])/.test(format)) return undefined;
  let index = 1;
  const text = format.replace(/%([%sb])/g, (_match, type: string) => type === "%" ? "%" : words[index++] ?? "");
  return text.replace(/\\([nrt\\])/g, (_match, escape: string) => ({ n: "\n", r: "\r", t: "\t", "\\": "\\" })[escape]!).slice(0, 16_384);
}

/** Recognize only syntactic reset operands and code inputs, not arbitrary data. */
export function analyzeMarkerResetSource(input: GuardInput): { evidence: string[]; scripts: string[] } {
  const standard = analyzeMode(input, true);
  if (!(input.shellLine ?? [input.cmd, ...input.rawArgs].join(" ")).includes("$'")) return standard;
  const alternative = analyzeMode(input, false);
  return { evidence: [...new Set([...standard.evidence, ...alternative.evidence])], scripts: [...new Set([...standard.scripts, ...alternative.scripts])] };
}

function analyzeMode(input: GuardInput, ansiCQuotes: boolean): { evidence: string[]; scripts: string[] } {
  const evidence: string[] = [], scripts: string[] = [];
  const values = new Map<string, string>();
  let remaining = 2048;
  const resolve = (word: string, dynamic: boolean, bodies: readonly string[] = [], depth = 0): string => {
    let result = word;
    for (const body of bodies) {
      const output = literalOutput(body, depth + 1);
      if (output !== undefined) result = result.replace(/\$__computed__(?:printed__)?/, output.replace(/\n+$/, ""));
    }
    if (!dynamic) return result;
    const parameter = credentialCommandParameter(result);
    if (parameter?.indirect) return values.get(values.get(parameter.name) ?? "") ?? result;
    return result.replace(/\$(?:\{([A-Za-z_]\w*)(?:\[[^\]]*\])?\}|([A-Za-z_]\w*))/g, (whole, braced: string, bare: string) => values.get(braced ?? bare) ?? whole);
  };
  const expanded = (part: Stage, index: number, depth: number) => resolve(part.words[index] ?? "", part.dynamic.has(index), part.substitutions.get(index), depth);
  const literalOutput = (body: string, depth: number): string | undefined => {
    if (depth >= 8) return undefined;
    const parsed = parse(body, ansiCQuotes);
    if (parsed.ambiguous || parsed.stages.length !== 1) return undefined;
    const part = parsed.stages[0]!;
    const target = shellWrapperSegments(commandWords(part.words)).at(-1) ?? [];
    const offset = part.words.length - target.length;
    const args = target.slice(1).map((_word, index) => expanded(part, offset + index + 1, depth));
    if (args.some(word => isComputedWord(word))) return undefined;
    if (programName(target[0] ?? "") === "echo") return args.filter((word, index) => index !== 0 || !/^-[nEe]+$/.test(word)).join(" ") + (args[0]?.includes("n") && args[0].startsWith("-") ? "" : "\n");
    return programName(target[0] ?? "") === "printf" && !credentialPrintfAssignment(target) ? formatLiteral(args) : undefined;
  };
  const visit = (source: string, depth: number, directWords?: readonly string[]): void => {
    if (depth >= 8 || remaining <= 0) { evidence.push(source); return; }
    const parsed = directWords ? { stages: [{ ...stage(), words: [...directWords], dynamic: new Set(directWords.flatMap((word, index) => isComputedWord(word) ? [index] : [])) }], bodies: [], ambiguous: false } : parse(source, ansiCQuotes);
    // Collect only actual assignments and loop lists; data arguments never bind.
    for (const part of parsed.stages) {
      const words = commandWords(part.words), offset = part.words.length - words.length;
      const declaration = ["declare", "typeset", "local", "export", "readonly"].includes(words[0] ?? "");
      for (let i = declaration ? 1 : 0; i < words.length; i++) {
        if (declaration && words[i]!.startsWith("-")) continue;
        const assigned = assignment.exec(words[i]!);
        if (!assigned) { if (!declaration) break; continue; }
        values.set(assigned[1]!, resolve(assigned[2]!, part.dynamic.has(offset + i), part.substitutions.get(offset + i), depth));
      }
      if (["for", "select"].includes(words[0] ?? "") && words[2] === "in" && words[1]) values.set(words[1], words.slice(3).map((_word, index) => expanded(part, offset + index + 3, depth)).join(" "));
    }
    for (const part of parsed.stages) {
      if (--remaining < 0) break;
      const words = commandWords(part.words);
      // `{unset,NAME}` expands to an unset command and its operand.
      const braceUnset = /^\{unset,([^{}]+)\}$/.exec(words[0] ?? "");
      if (braceUnset) evidence.push(braceUnset[1]!);
      // Assignments to the real marker, not DEBUG=marker or printed NAME=value.
      const declaration = ["declare", "typeset", "local", "export", "readonly", "set"].includes(words[0] ?? "");
      for (let i = declaration ? 1 : 0; i < words.length; i++) {
        const assigned = assignment.exec(words[i]!);
        if (assigned?.[1] === MARKER && (assigned[2] === "" || isComputedWord(assigned[2]!))) evidence.push(MARKER);
        if (!declaration && !assigned) break;
      }
      for (const target of shellWrapperSegments(words)) {
        const offset = part.words.length - target.length, name = programName(target[0] ?? ""), args = target.slice(1);
        const end = args.indexOf("--"), options = end < 0 ? args : args.slice(0, end);
        const declarationReset = ["declare", "typeset", "local"].includes(name) && options.some(option => /^\+[A-Za-z]*x[A-Za-z]*$|^-[A-Za-z]*n[A-Za-z]*$/.test(option));
        if (name === "unset" || name === "export" && options.includes("-n") || declarationReset) {
          for (let i = 1; i < target.length; i++) if (!target[i]!.startsWith("-") && !target[i]!.startsWith("+")) evidence.push(expanded(part, offset + i, depth));
        }
        if (name === "local" && !options.some(option => /^-[A-Za-z]*[pfF]/.test(option))) for (const arg of args) if (!arg.startsWith("-") && !arg.startsWith("+") && !arg.includes("=")) evidence.push(arg);
        if (name === "set") for (const arg of args) { const value = /^([^=]+)=(.*)$/s.exec(arg); if (value && (value[2] === "" || isComputedWord(value[2]!))) evidence.push(value[1]!); }
        if (name === "remove-item") for (const arg of args) if (/^env:ATOMIC_AGENT_TOOL_CHILD$/i.test(arg)) evidence.push(arg);
        if (name === "env") for (let i = 0; i < args.length; i++) {
          const arg = args[i]!;
          if (arg === "--unset" || /^-[i]*u$/.test(arg)) evidence.push(expanded(part, offset + ++i + 1, depth));
          else if (arg.startsWith("--unset=")) evidence.push(resolve(arg.slice(8), part.dynamic.has(offset + i + 1), part.substitutions.get(offset + i + 1), depth));
          else { const unset = /^-[A-Za-z]*u(.+)$/.exec(arg); if (unset) evidence.push(resolve(unset[1]!, part.dynamic.has(offset + i + 1), [], depth)); }
        }
        const formatted = credentialPrintfAssignment(target);
        if (formatted) {
          const output = formatted.args.some(isComputedWord) ? undefined : formatLiteral(formatted.args);
          if (output !== undefined) values.set(formatted.name, output);
          if (formatted.name === MARKER && (output === undefined || output === "")) evidence.push(MARKER);
        }
        const code = (body: string) => { scripts.push(body); visit(body, depth + 1); };
        if (name === "eval") code(args.map((_arg, index) => expanded(part, offset + index + 1, depth)).filter((arg, index) => index !== 0 || arg !== "--").join(" "));
        if (NESTED_SHELL_PROGRAMS.includes(name) || isComputedWord(target[0] ?? "")) for (const body of scanNestedShellOptions(args, name).scripts) code(body);
        if (name === "trap") { const index = args[0] === "--" ? 1 : 0; if (args[index] && !args[index]!.startsWith("-") && args.length > index + 1) code(args[index]!); }
        if (name === "alias") for (const arg of args) { const equals = arg.indexOf("="); if (equals >= 0) code(arg.slice(equals + 1)); }
      }
    }
    for (const body of parsed.bodies) visit(body, depth + 1);
  };
  const shell = input.shellLine !== undefined || /\s/.test(input.cmd);
  visit(input.shellLine ?? [input.cmd, ...input.rawArgs].join(" "), 0, shell ? undefined : [input.cmd, ...input.rawArgs]);
  return { evidence, scripts };
}
