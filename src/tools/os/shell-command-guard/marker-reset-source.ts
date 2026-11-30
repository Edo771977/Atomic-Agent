import type { GuardInput } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions, splitCommandSegments } from "./command-segments.js";
import { isComputedWord, liftSubstitutions } from "./command-substitution.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { credentialCommandParameter, credentialPrintfAssignment } from "./credential-parameters.js";
import { credentialEnvCommand } from "./credential-env-command.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { builtinWords } from "./marker-command-prefix.js";
import { posix } from "node:path";

interface Stage {
  words: string[];
  dynamic: Set<number>;
  substitutions: Map<number, string[]>;
  processInputs: Set<number>;
  inputs: string[];
  outputs: Array<{ path: string; append: boolean }>;
  pipe: boolean;
}
const MARKER = "ATOMIC_AGENT_TOOL_CHILD";
const assignment = /^([A-Za-z_]\w*)(?:\[[^\]]*\])?=(.*)$/s;
const stage = (): Stage => ({ words: [], dynamic: new Set(), substitutions: new Map(), processInputs: new Set(), inputs: [], outputs: [], pipe: false });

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
      const placements = lifted?.placements?.filter(part => token.span && part.start >= token.span[0] && part.start < token.span[1]) ?? [];
      const bodies = placements.map(part => masked.restore(lifted!.inner[part.index]!));
      if (bodies.length) current.substitutions.set(index, bodies);
      if (placements.some(part => part.process === "in")) current.processInputs.add(index);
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
  if (format === undefined || /%(?![%sb])|\\(?![nrt\\])/.test(format)) return undefined;
  const unescape = (text: string) => text.replace(/\\([nrt\\])/g, (_match, escape: string) => ({ n: "\n", r: "\r", t: "\t", "\\": "\\" })[escape]!);
  let index = 1, text = "", passes = 0, unsupported = false;
  do {
    const before = index;
    text += format.replace(/%([%sb])|\\([nrt\\])/g, (_match, type: string | undefined, escape: string | undefined) => {
      if (escape !== undefined) return unescape("\\" + escape);
      if (type === "%") return "%";
      const value = words[index++] ?? "";
      if (type === "b" && /\\(?![nrt\\])/.test(value)) unsupported = true;
      return type === "b" ? unescape(value) : value;
    });
    if (unsupported || text.length > 16_384 || ++passes > 128) return undefined;
    if (index === before) break;
  } while (index < words.length);
  return text;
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
  const files = new Map<string, string>();
  const fileHints = new Map<string, string>();
  let lineContext = "";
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
  const outputOf = (part: Stage, depth: number, stdin?: string): string | undefined => {
    const target = shellWrapperSegments(commandWords(part.words)).at(-1) ?? [];
    const offset = part.words.length - target.length;
    const args = target.slice(1).map((_word, index) => expanded(part, offset + index + 1, depth));
    if (args.some((word, index) => part.dynamic.has(offset + index + 1) && isComputedWord(word))) return undefined;
    if (programName(target[0] ?? "") === "echo") {
      const flags = /^-[nEe]+$/.test(args[0] ?? "") ? args[0]! : "";
      const text = (flags ? args.slice(1) : args).join(" ");
      const output = flags.includes("e") ? formatLiteral(["%b", text]) : text;
      return output === undefined ? undefined : output + (flags.includes("n") ? "" : "\n");
    }
    if (programName(target[0] ?? "") === "cat") {
      if (!args.length) return part.inputs.at(-1) ?? stdin;
      const content = args.map(path => files.get(posix.normalize(path)));
      return content.some(text => text === undefined) ? undefined : content.join("");
    }
    return programName(target[0] ?? "") === "printf" && !credentialPrintfAssignment(target) ? formatLiteral(args) : undefined;
  };
  const literalOutput = (body: string, depth: number): string | undefined => {
    if (depth >= 8) return undefined;
    const parsed = parse(body, ansiCQuotes);
    if (parsed.ambiguous) return undefined;
    let output = "", stdin: string | undefined;
    for (const part of parsed.stages) {
      const text = outputOf(part, depth, stdin);
      if (text === undefined) return undefined;
      if (part.pipe) stdin = text;
      else { if (!part.outputs.length) output += text; stdin = undefined; }
      if (output.length > 16_384) return undefined;
    }
    return output;
  };
  const opaqueCode = (text: string) => {
    // Only reached at a real code-input boundary, never for ordinary data.
    if (text.replace(/["'\\]/g, "").includes("ATOMIC_AGENT_TOOL")) {
      evidence.push(text); scripts.push("$__computed__");
    }
  };
  const visit = (source: string, depth: number, directWords?: readonly string[]): void => {
    if (depth >= 8 || remaining <= 0) { evidence.push(source); return; }
    const parsed = directWords ? { stages: [{ ...stage(), words: [...directWords] }], bodies: [], ambiguous: false } : parse(source, ansiCQuotes);
    // A real reset/reinterpretation operation may receive its target indirectly.
    // Keep data-only lines separate: a quoted program argument is never an op.
    const context = parsed.stages.flatMap(part => [...part.words, ...part.inputs, ...[...part.substitutions.values()].flat()]).join(" ");
    if (depth === 0) lineContext = context;
    const contextEvidence = () => { const text = context + " " + lineContext; if (text.replace(/["'\\]/g, "").includes(MARKER)) evidence.push(text); };
    // Collect only actual assignments and loop lists; data arguments never bind.
    for (const part of parsed.stages) {
      const words = commandWords(part.words), offset = part.words.length - words.length;
      const declaration = ["declare", "typeset", "local", "export", "readonly"].includes(words[0] ?? "");
      for (let i = declaration ? 1 : 0; i < words.length; i++) {
        if (declaration && words[i]!.startsWith("-")) continue;
        const assigned = assignment.exec(words[i]!);
        if (!assigned) { if (!declaration) break; continue; }
        values.set(assigned[1]!, resolve(assigned[2]!, part.dynamic.has(offset + i), part.substitutions.get(offset + i), depth));
        if (["BASH_ENV", "ENV"].includes(assigned[1]!)) contextEvidence();
      }
      if (["for", "select"].includes(words[0] ?? "") && words[2] === "in" && words[1]) values.set(words[1], words.slice(3).map((_word, index) => expanded(part, offset + index + 3, depth)).join(" "));
      for (const target of shellWrapperSegments(words)) if (programName(target[0] ?? "") === "env") {
        const start = part.words.length - target.length;
        const end = target.length - credentialEnvCommand(target.slice(1)).command.length;
        for (let i = 1; i < end; i++) {
          const assigned = assignment.exec(target[i]!);
          if (!assigned) continue;
          values.set(assigned[1]!, resolve(assigned[2]!, part.dynamic.has(start + i), part.substitutions.get(start + i), depth));
          if (["BASH_ENV", "ENV"].includes(assigned[1]!)) contextEvidence();
          if (assigned[1] === MARKER && (assigned[2] === "" || part.dynamic.has(start + i))) evidence.push(MARKER);
        }
      }
    }
    let previousOutput: string | undefined;
    for (let stageIndex = 0; stageIndex < parsed.stages.length; stageIndex++) {
      const part = parsed.stages[stageIndex]!;
      if (--remaining < 0) break;
      const stdin = stageIndex > 0 && parsed.stages[stageIndex - 1]!.pipe ? previousOutput : undefined;
      const words = commandWords(part.words);
      // `{unset,NAME}` expands to an unset command and its operand.
      const braceUnset = /^\{unset,([^{}]+)\}$/.exec(words[0] ?? "");
      if (braceUnset) evidence.push(braceUnset[1]!);
      // Assignments to the real marker, not DEBUG=marker or printed NAME=value.
      const declaration = ["declare", "typeset", "local", "export", "readonly", "set"].includes(words[0] ?? "");
      for (let i = declaration ? 1 : 0; i < words.length; i++) {
        const assigned = assignment.exec(words[i]!);
        if (assigned?.[1] === MARKER && (assigned[2] === "" || part.dynamic.has(part.words.length - words.length + i))) evidence.push(MARKER);
        if (!declaration && !assigned) break;
      }
      for (const target of shellWrapperSegments(words)) {
        const offset = part.words.length - target.length, name = programName(target[0] ?? ""), args = target.slice(1);
        const end = args.indexOf("--"), options = end < 0 ? args : args.slice(0, end);
        const hasFlag = (flag: string) => options.some(option => /^-[A-Za-z]+$/.test(option) && option.slice(1).includes(flag));
        const declarationReset = ["declare", "typeset", "local"].includes(name) && options.some(option => /^\+[A-Za-z]*x[A-Za-z]*$|^-[A-Za-z]*n[A-Za-z]*$/.test(option));
        const declarationCommand = ["export", "declare", "typeset", "local", "readonly"].includes(name);
        const query = (hasFlag("p") || hasFlag("f") || hasFlag("F")) && !hasFlag("n") && !declarationReset;
        const onlyExport = ["declare", "typeset", "local"].includes(name) && options.some(option => /^-[A-Za-z]*x[A-Za-z]*$/.test(option)) && !declarationReset && !hasFlag("a") && !hasFlag("A");
        const operands = args.filter(arg => !arg.startsWith("-") && !arg.startsWith("+"));
        const dataAssignments = operands.length > 0 && operands.every(arg => { const value = assignment.exec(arg); return value && value[2] !== "" && (value[1] !== MARKER || !part.dynamic.has(offset + target.indexOf(arg))); });
        const readingMarker = [...args, ...part.inputs].some(word => word.includes(MARKER) || isComputedWord(word));
        if (name === "unset" || ["read", "mapfile", "readarray"].includes(name) && !args.includes("--help") && readingMarker || declarationCommand && !query && !onlyExport && (!dataAssignments || declarationReset)) contextEvidence();
        if (name === "unset" || name === "export" && hasFlag("n") || declarationReset) {
          for (let i = 1; i < target.length; i++) if (!target[i]!.startsWith("-") && !target[i]!.startsWith("+")) evidence.push(expanded(part, offset + i, depth));
        }
        if (name === "local" && !options.some(option => /^-[A-Za-z]*[pfF]/.test(option))) for (const arg of args) if (!arg.startsWith("-") && !arg.startsWith("+") && !arg.includes("=")) evidence.push(arg);
        if (name === "set") for (const arg of args) { const value = /^([^=]+)=(.*)$/s.exec(arg); if (value && (value[2] === "" || isComputedWord(value[2]!))) evidence.push(value[1]!); }
        if (name === "remove-item") for (const arg of args) if (/^env:ATOMIC_AGENT_TOOL_CHILD$/i.test(arg)) evidence.push(arg);
        if (name === "env") for (let i = 0; i < args.length; i++) {
          if (i >= args.length - credentialEnvCommand(args).command.length) break;
          const arg = args[i]!;
          const retained = args.slice(0, args.length - credentialEnvCommand(args).command.length).some((word, index) => /^ATOMIC_AGENT_TOOL_CHILD=.+$/s.test(word) && !part.dynamic.has(offset + index + 1));
          if (arg === "--unset" || /^-[i]*u$/.test(arg)) { if (!retained) contextEvidence(); evidence.push(expanded(part, offset + ++i + 1, depth)); }
          else if (arg.startsWith("--unset=")) { if (!retained) contextEvidence(); evidence.push(resolve(arg.slice(8), part.dynamic.has(offset + i + 1), part.substitutions.get(offset + i + 1), depth)); }
          else { const unset = /^-[A-Za-z]*u(.+)$/.exec(arg); if (unset) { if (!retained) contextEvidence(); evidence.push(resolve(unset[1]!, part.dynamic.has(offset + i + 1), [], depth)); } }
        }
        const formatted = credentialPrintfAssignment(target);
        if (formatted) {
          const output = formatted.args.some((word, index) => part.dynamic.has(offset + index + 3) && isComputedWord(word)) ? undefined : formatLiteral(formatted.args);
          if (output !== undefined) values.set(formatted.name, output);
          if (formatted.name === MARKER && (output === undefined || output === "")) evidence.push(MARKER);
        }
        const code = (body: string) => { scripts.push(body); visit(body, depth + 1); };
        if (name === "eval") {
          for (let i = 1; i < target.length; i++) if (expanded(part, offset + i, depth).includes("$__computed__")) for (const body of part.substitutions.get(offset + i) ?? []) opaqueCode(body);
          const body = args.map((_arg, index) => expanded(part, offset + index + 1, depth)).filter((arg, index) => index !== 0 || arg !== "--").join(" ");
          if (isComputedWord(body)) contextEvidence();
          code(body);
        }
        if (isComputedWord(target[0] ?? "") && scanNestedShellOptions(args, "sh").scripts.length === 0) {
          const parameter = credentialCommandParameter(target[0]!);
          const body = parameter ? values.get(parameter.name) : undefined;
          if ([body ?? "", ...args].some(word => word.replace(/["'\\]/g, "").includes(MARKER))) contextEvidence();
        }
        if (NESTED_SHELL_PROGRAMS.includes(name) || isComputedWord(target[0] ?? "")) for (const body of scanNestedShellOptions(args, name).scripts) code(body);
        const sourceCommand = name === "." || name === "source";
        const shell = NESTED_SHELL_PROGRAMS.includes(name) ? scanNestedShellOptions(args, name) : undefined;
        if (sourceCommand || shell && !shell.runsCommand) {
          const operand = args.findIndex(arg => !arg.startsWith("-"));
          const index = operand < 0 ? -1 : offset + operand + 1;
          if (index >= 0 && part.processInputs.has(index)) {
            for (const body of part.substitutions.get(index) ?? []) { const text = literalOutput(body, depth + 1); if (text !== undefined) code(text); else opaqueCode(body); }
          } else if (index >= 0) {
            const path = expanded(part, index, depth);
            const content = files.get(posix.normalize(path));
            if (content !== undefined) code(content);
            else { if (sourceCommand) contextEvidence(); const hint = fileHints.get(posix.normalize(path)); if (hint !== undefined) opaqueCode(hint); }
            if (["/dev/stdin", "/dev/fd/0"].includes(path)) { for (const body of part.inputs) code(body); if (stdin !== undefined) code(stdin); }
          }
          if (shell?.readsStdin) {
            for (const body of part.inputs) code(body);
            if (stdin !== undefined) code(stdin);
            else if (stageIndex > 0 && parsed.stages[stageIndex - 1]!.pipe) opaqueCode(parsed.stages[stageIndex - 1]!.words.join(" "));
          }
        }
        if (name === "trap") { const index = args[0] === "--" ? 1 : 0; if (args[index] && !args[index]!.startsWith("-") && args.length > index + 1) { if (isComputedWord(args[index]!)) contextEvidence(); code(args[index]!); } }
        if (name === "alias") for (const arg of args) { const equals = arg.indexOf("="); if (equals >= 0) { const body = arg.slice(equals + 1); if (isComputedWord(body)) contextEvidence(); code(body); } }
      }
      previousOutput = outputOf(part, depth, stdin);
      for (const destination of part.outputs) {
        const path = posix.normalize(resolve(destination.path, isComputedWord(destination.path), [], depth));
        if (previousOutput === undefined) { files.delete(path); fileHints.set(path, part.words.join(" ")); }
        else { files.set(path, destination.append ? (files.get(path) ?? "") + previousOutput : previousOutput); fileHints.delete(path); }
      }
    }
    for (const body of parsed.bodies) visit(body, depth + 1);
  };
  const shell = input.shellLine !== undefined || /\s/.test(input.cmd);
  visit(input.shellLine ?? [input.cmd, ...input.rawArgs].join(" "), 0, shell ? undefined : [input.cmd, ...input.rawArgs]);
  return { evidence, scripts };
}
