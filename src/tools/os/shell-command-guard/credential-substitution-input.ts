import { liftSubstitutions } from "./command-substitution.js";
import { programName, splitCommandSegments } from "./command-segments.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

const fileName = (word: string) => word.replace(/\\/g, "/").replace(/^\.\//, "");
const readers = ["cat", "head", "tail", "sed", "awk", "grep", "cut"];

/** Visible producer text only: no file, environment or descriptor is actually read. */
export function credentialSubstitutionInput(line: string, body: string, envDataSlot: boolean, values: ReadonlyMap<string, string>, consumerSpan?: readonly [number, number]): string[] {
  const masked = maskHeredocBodies(line).text, outer = liftSubstitutions(masked, true, false, true)?.outer ?? masked;
  const tokens = lexShellLine(outer, "posix", undefined, false, true, true) ?? [];
  const written = new Map<string, string[]>(), exported = new Set<string>();
  let words: string[] = [], paths: string[] = [], upstream: string[] = [], consumerInput: string[] = [], consumer = false;
  const withValues = (text: string) => [text, ...[...text.matchAll(/\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g)]
    .flatMap(match => { const value = values.get(match[1] ?? match[2]!); return value === undefined ? [] : [value]; })].join(" ");
  const flush = (pipe: boolean) => {
    const target = shellWrapperSegments(words).at(-1) ?? words, name = programName(target[0] ?? "");
    if (name === "tee") paths.push(...target.slice(1).filter(word => !word.startsWith("-") && !/[$`*?]/.test(word)));
    if (name === "export") for (const word of target.slice(1)) {
      const key = /^([A-Za-z_]\w*)(?:=|$)/.exec(word)?.[1]; if (key) exported.add(key);
    }
    const text = withValues(words.join(" ")), producers = [...upstream, text];
    for (const path of paths) written.set(fileName(path), [...(written.get(fileName(path)) ?? []), ...producers]);
    if (consumer) consumerInput = [...upstream];
    upstream = pipe ? producers : [];
    words = []; paths = []; consumer = false;
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "word") {
      words.push(token.text);
      if (consumerSpan && token.span?.[0] === consumerSpan[0]) consumer = true;
    } else if (token.kind === "redirect") {
      const value = tokens[++i];
      if (token.writes === "file" && value?.kind === "word" && !value.dynamic) paths.push(value.text);
    } else flush(token.kind === "separator" && token.pipe === true);
  }
  flush(false);
  const sources: string[] = [];
  const input = lexShellLine(body, "posix", undefined, false, true, true) ?? [];
  for (let i = 0; i < input.length; i++) {
    const token = input[i]!, value = input[i + 1];
    if (token.kind !== "redirect" || token.writes !== "none" || value?.kind !== "word") continue;
    if (token.operator?.includes("&")) sources.push(...consumerInput);
    else if (!value.dynamic) sources.push(...(written.get(fileName(value.text)) ?? []));
  }
  for (const segment of splitCommandSegments(body)) {
    const words = shellWrapperSegments(segment).at(-1) ?? segment, name = programName(words[0] ?? ""), args = words.slice(1);
    // `env $(printenv ...) node app.js` supplies environment data before a
    // distinct literal program. It does not make the substitution that program.
    if (!envDataSlot && (name === "printenv" || name === "env" && args.every(arg => arg.startsWith("-")))) {
      const names = name === "printenv" && args.some(arg => !arg.startsWith("-")) ? args.filter(arg => !arg.startsWith("-")) : [...exported];
      for (const key of names) { const value = values.get(key); if (value !== undefined) sources.push(value); }
    }
    if (name === "read") sources.push(...consumerInput);
    if (!readers.includes(name)) continue;
    for (const arg of args) {
      sources.push(...(written.get(fileName(arg)) ?? []));
      if (/^(?:\/dev\/stdin|\/dev\/fd\/\d+|\/proc\/self\/fd\/\d+|-)$/.test(arg)) sources.push(...consumerInput);
    }
    if (["cat", "head", "tail"].includes(name) && args.every(arg => arg.startsWith("-"))) sources.push(...consumerInput);
  }
  return [...new Set(sources)];
}
