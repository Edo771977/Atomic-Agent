import { matchingClose } from "./command-substitution.js";
import { splitCommandSegments } from "./command-segments.js";
import { lexShellLine } from "./shell-line-lexer.js";

/** Same-line named function calls only; never invoke a function or inherit arguments. */
export function credentialFunctionPositionals(line: string): Array<{ body: string; values: string[] }> {
  const definitions: Array<{ name: string; body: string }> = [];
  const words = lexShellLine(line, "posix", undefined, false, true, true) ?? [];
  const pattern = /\b(?:function\s+([A-Za-z_]\w*)\s*(?:\(\s*\))?|([A-Za-z_]\w*)\s*\(\s*\))\s*\{/g;
  let outer = line, match: RegExpExecArray | null;
  while ((match = pattern.exec(line))) {
    if (!words.some(word => word.kind === "word" && word.literal && word.span?.[0] === match!.index)) continue;
    const open = pattern.lastIndex - 1, close = matchingClose(line, open + 1, "{", "}");
    if (close < 0) continue;
    definitions.push({ name: (match[1] ?? match[2])!, body: line.slice(open + 1, close) });
    outer = outer.slice(0, match.index) + " ".repeat(close + 1 - match.index) + outer.slice(close + 1);
    pattern.lastIndex = close + 1;
  }
  const calls = splitCommandSegments(outer);
  return definitions.flatMap(definition => calls.flatMap(segment => {
    const words = [...segment];
    while (["{", "then", "do", "else", "if", "!"].includes(words[0] ?? "")) words.shift();
    if (words[0] !== definition.name || words.length < 2) return [];
    const values = words.slice(1).filter(word => !/[$`*?]/.test(word));
    return values.length ? [{ body: definition.body, values }] : [];
  }));
}
