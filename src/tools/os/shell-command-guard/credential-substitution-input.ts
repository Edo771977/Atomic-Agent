import { liftSubstitutions } from "./command-substitution.js";
import { programName, splitCommandSegments } from "./command-segments.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { lexShellLine } from "./shell-line-lexer.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

const fileName = (word: string) => word.replace(/\\/g, "/").replace(/^\.\//, "");
const readers = ["cat", "head", "tail", "sed", "awk", "grep", "cut"];

/** Visible input channels only: no file, environment or descriptor is actually read. */
export function credentialSubstitutionInput(line: string, body: string, envDataSlot: boolean): boolean {
  const masked = maskHeredocBodies(line).text, outer = liftSubstitutions(masked, true, false, true)?.outer ?? masked;
  const tokens = lexShellLine(outer, "posix", undefined, false, true, true) ?? [];
  const written = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!, value = tokens[i + 1];
    if (token.kind === "redirect" && token.writes === "file" && value?.kind === "word" && !value.dynamic) written.add(fileName(value.text));
  }
  for (const segment of splitCommandSegments(outer)) {
    const words = shellWrapperSegments(segment).at(-1) ?? segment;
    if (programName(words[0] ?? "") === "tee") for (const word of words.slice(1)) {
      if (!word.startsWith("-") && !/[$`*?]/.test(word)) written.add(fileName(word));
    }
  }
  const input = lexShellLine(body, "posix", undefined, false, true, true) ?? [];
  for (let i = 0; i < input.length; i++) {
    const token = input[i]!, value = input[i + 1];
    if (token.kind !== "redirect" || token.writes !== "none" || value?.kind !== "word") continue;
    if (token.operator?.includes("&") || !value.dynamic && written.has(fileName(value.text))) return true;
  }
  for (const segment of splitCommandSegments(body)) {
    const words = shellWrapperSegments(segment).at(-1) ?? segment, name = programName(words[0] ?? ""), args = words.slice(1);
    // `env $(printenv ...) node app.js` supplies environment data before a
    // distinct literal program. It does not make the substitution that program.
    if (!envDataSlot && (name === "printenv" || name === "env" && args.every(arg => arg.startsWith("-")))) return true;
    if (name === "read") return true;
    if (!readers.includes(name)) continue;
    if (args.some(arg => written.has(fileName(arg)) || /^(?:\/dev\/stdin|\/dev\/fd\/\d+|\/proc\/self\/fd\/\d+|-)$/.test(arg))) return true;
    if (["cat", "head", "tail"].includes(name) && args.every(arg => arg.startsWith("-"))) return true;
  }
  return false;
}
