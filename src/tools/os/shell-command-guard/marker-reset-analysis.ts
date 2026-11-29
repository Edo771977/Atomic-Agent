import { programName, splitCommandSegments } from "./command-segments.js";
import { isComputedWord, liftSubstitutions } from "./command-substitution.js";
import { lexShellLine } from "./shell-line-lexer.js";
import type { GuardInput } from "./guard-types.js";
import { markerLiteralSource, type MarkerLiteralMode } from "./marker-literal-source.js";

// Object identity and lexer spans prevent input words from forging scope syntax.
const OPEN = new WeakSet<readonly string[]>(), CLOSE = new WeakSet<readonly string[]>();
const SYNTAX = new WeakMap<readonly string[], ReadonlySet<number>>();
const MARKER = "ATOMIC_AGENT_TOOL_CHILD";
const MARKER_PREFIX = "ATOMIC_AGENT_TOOL";

/** Bounded static brace alternatives/sequences; no shell expansion is executed. */
function markerWordEvidence(word: string): boolean {
  const pending = [word];
  let completed = 0;
  const conservative = (current: string) => [word, current, ...pending].some(value => value.includes("ATOMIC_AGENT_"));
  while (pending.length) {
    const current = pending.pop()!;
    if (current.includes(MARKER_PREFIX)) return true;
    let expanded = false;
    for (const match of current.matchAll(/\{([^{}]*)\}/g)) {
      if (current[match.index - 1] === "$") continue;
      const body = match[1]!;
      let alternatives: string[];
      if (body.includes(",")) alternatives = body.split(",");
      else {
        const range = /^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.(-?\d+))?$/.exec(body);
        if (!range) continue;
        const numeric = /^-?\d+$/.test(range[1]!);
        if (numeric !== /^-?\d+$/.test(range[2]!)) continue;
        const start = numeric ? Number(range[1]) : range[1]!.charCodeAt(0);
        const end = numeric ? Number(range[2]) : range[2]!.charCodeAt(0);
        const stride = Math.max(1, Math.abs(Number(range[3] ?? 1)));
        const count = Math.floor(Math.abs(end - start) / stride) + 1;
        if (![start, end, stride, count].every(Number.isSafeInteger) || count > 256) return conservative(current);
        const width = numeric && [range[1]!, range[2]!].some(value => /^-?0\d/.test(value)) ? Math.max(range[1]!.replace("-", "").length, range[2]!.replace("-", "").length) : 0;
        alternatives = Array.from({ length: count }, (_value, index) => {
          const value = start + index * stride * (end < start ? -1 : 1);
          return numeric ? `${value < 0 ? "-" : ""}${String(Math.abs(value)).padStart(width, "0")}` : String.fromCharCode(value);
        });
      }
      if (completed + pending.length + alternatives.length > 256) return conservative(current);
      pending.push(...alternatives.map(value => current.slice(0, match.index) + value + current.slice(match.index + match[0].length)));
      expanded = true; break;
    }
    if (!expanded) completed++;
  }
  return false;
}

/** Literal evidence only; no variable, alias, function or dynamic-scope evaluation. */
export function literalMarkerMention(input: GuardInput, mode: MarkerLiteralMode = "all"): boolean {
  const line = markerLiteralSource(input, mode);
  const normalized = line.replace(/\\\r?\n/g, "").replace(/["'\\]/g, "");
  return normalized.split(/\s+/).some(markerWordEvidence);
}

/** Keep only current-shell syntax; substitution bodies cannot mutate the parent. */
export function outerSegments(line: string): string[][] {
  const outer = liftSubstitutions(line)?.outer ?? line;
  const tokens = lexShellLine(outer, "posix", undefined, false, false, true);
  if (!tokens) return splitCommandSegments(outer);
  const result: string[][] = [];
  let words: string[] = [], marks = new Set<number>(), redirect = false, subshells = 0;
  const flush = () => { if (words.length) { SYNTAX.set(words, marks); result.push(words); } words = []; marks = new Set(); };
  const delimiter = (set: WeakSet<readonly string[]>) => { const token: string[] = []; set.add(token); result.push(token); };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "word") {
      if (!redirect) {
        if (token.span && outer.slice(...token.span) === token.text) marks.add(words.length);
        words.push(token.text);
      }
      redirect = false; continue;
    }
    if (token.kind === "redirect") { redirect = true; continue; }
    redirect = false;
    const after = tokens[i + 2];
    if (token.kind === "open" && tokens[i + 1]?.kind === "close" && after?.kind === "word" &&
        after.text === "{" && words.length === 1 && marks.has(0) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(words[0]!)) {
      const definition = ["function", ...words];
      SYNTAX.set(definition, new Set([0, ...[...marks].map(index => index + 1)]));
      result.push(definition); words = []; marks = new Set(); i++; continue;
    }
    flush();
    if (token.kind === "open") { delimiter(OPEN); subshells++; }
    else if (token.kind === "close" && subshells > 0) { delimiter(CLOSE); subshells--; }
  }
  flush();
  return result;
}

export function builtinWords(words: readonly string[]): readonly string[] {
  if (words[0] === "{") words = words.slice(1);
  while (["builtin", "command"].includes(words[0] ?? "")) {
    const command = words[0] === "command";
    words = words.slice(1);
    while (words[0]?.startsWith("-")) {
      if (command && /^-[pVv]*[Vv][pVv]*$/.test(words[0]!)) return [];
      words = words.slice(1);
    }
  }
  return words;
}

/** Reserved words introduce commands; their operands are not executable names. */
export function compoundWords(words: readonly string[]): readonly string[] {
  const marks = SYNTAX.get(words);
  let start = 0;
  if (words[0] === "function" && marks?.has(0)) {
    const brace = words.findIndex((word, index) => word === "{" && marks.has(index));
    if (brace < 0) return [];
    start = brace + 1;
  }
  while (marks?.has(start) && ["if", "then", "elif", "else", "while", "until", "do", "!", "{", "time"].includes(words[start] ?? "")) {
    const timed = words[start++] === "time";
    if (timed) while (marks?.has(start) && ["-p", "--"].includes(words[start] ?? "")) start++;
  }
  if (marks?.has(start) && ["for", "select", "case", "in", "fi", "done", "esac", "}"].includes(words[start] ?? "")) return [];
  return builtinWords(words.slice(start));
}

interface Scope {
  kind: "root" | "function" | "subshell";
  refs: Map<string, "marker" | "opaque">;
  localMarker: boolean;
  reset: boolean;
}

/** Abstract names/scopes only: never expands a value or executes shell code. */
export function markerResetSegments(segments: readonly (readonly string[])[], scoped?: (words: readonly string[]) => void): boolean {
  const scopes: Scope[] = [{ kind: "root", refs: new Map(), localMarker: false, reset: false }];
  const braces: Array<"group" | "function"> = [];
  let globalReset = false, pendingFunction = false;
  const reset = (local = false) => {
    const child = [...scopes].reverse().find(scope => scope.kind === "subshell");
    if (child) child.reset = true;
    else if (local) scopes.at(-1)!.reset = true;
    else globalReset = true;
  };
  const visit = (parts: readonly (readonly string[])[], depth: number): void => {
    if (depth >= 8) { reset(); return; }
    for (const raw of parts) {
      if (OPEN.has(raw)) { scopes.push({ kind: "subshell", refs: new Map(scopes.at(-1)!.refs), localMarker: false, reset: false }); continue; }
      if (CLOSE.has(raw)) { if (scopes.at(-1)?.kind === "subshell") scopes.pop(); continue; }
      const marks = SYNTAX.get(raw), definition = raw[0] === "function" && marks?.has(0);
      if (definition) {
        scopes.push({ kind: "function", refs: new Map(scopes.at(-1)!.refs), localMarker: false, reset: false }); pendingFunction = true;
      }
      // Braces are syntax only in the command prefix, never in printf/echo data.
      for (let index = definition ? 2 : 0; index < raw.length && marks?.has(index); index++) {
        const word = raw[index]!;
        if (["then", "do", "else"].includes(word)) continue;
        if (word === "{") { braces.push(pendingFunction ? "function" : "group"); pendingFunction = false; }
        else if (word === "}") { if (braces.pop() === "function") scopes.pop(); }
        else break;
      }
      const words = compoundWords(raw), name = programName(words[0] ?? ""), args = words.slice(1);
      const scope = scopes.at(-1)!;
      const declaration = ["declare", "typeset", "local"].includes(name);
      const direct = args.some(arg => new RegExp(`^${MARKER}(?:=|$)`).test(arg));
      const end = args.indexOf("--"), options = end < 0 ? args : args.slice(0, end);
      const nameref = declaration && options.some(arg => /^-[A-Za-z]*n[A-Za-z]*$/.test(arg));
      const removesExport = options.some(arg => /^\+[A-Za-z]*x[A-Za-z]*$/.test(arg));
      if (scope.kind === "function" && declaration && direct) scope.localMarker = true;
      const removal = name === "unset" || name === "export" && options.includes("-n") || declaration && removesExport;
      const directReset = direct && (name === "unset" || name === "export" && options.includes("-n") || declaration && (removesExport || nameref)) ||
        name === "set" && args.some(arg => /^ATOMIC_AGENT_TOOL_CHILD=$/i.test(arg)) ||
        name === "exec" && args.includes("-c") ||
        name === "remove-item" && args.some(arg => /^env:ATOMIC_AGENT_TOOL_CHILD$/i.test(arg)) ||
        words.length > 0 && words.every(word => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) && words.some(word => /^ATOMIC_AGENT_TOOL_CHILD=$/i.test(word));
      if (directReset) reset(scope.kind === "function" && scope.localMarker && direct);
      if (removal) for (const arg of args) {
        const ref = scope.refs.get(arg.split("=")[0]!);
        if (ref) reset(ref === "marker" && scope.kind === "function" && scope.localMarker);
      }
      if (nameref) for (const arg of args) {
        const ref = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/.exec(arg);
        if (!ref) continue;
        const value = ref[2], target = value === MARKER ? "marker" : value === undefined || isComputedWord(value) ? "opaque" : scope.refs.get(value);
        if (target) scope.refs.set(ref[1]!, target); else scope.refs.delete(ref[1]!);
        // Preserve conservative direct-marker references outside local scopes.
        if (target === "marker" && scope.kind !== "function") reset();
      }
      if (name === "eval") visit(outerSegments((args[0] === "--" ? args.slice(1) : args).join(" ")), depth + 1);
      if (words.length && scopes.some(frame => frame.reset)) scoped?.(words);
    }
  };
  visit(segments, 0);
  return globalReset;
}
