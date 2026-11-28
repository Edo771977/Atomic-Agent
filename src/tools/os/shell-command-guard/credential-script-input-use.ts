import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { lexShellLine, type ShellToken } from "./shell-line-lexer.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

/** Parameters in argv are data; only command words and interpretation sinks run them. */
export function credentialScriptUsesInput(script: string, placeholder = "{}", depth = 0): boolean {
  if (depth >= 8) return true;
  const tokens = lexShellLine(script, "posix", undefined, true, false, true);
  if (!tokens) return true;
  type Word = Extract<ShellToken, { kind: "word" }>;
  let words: Word[] = [], pipedDynamic = false;
  const dynamic = (word: Word) => word.dynamic || placeholder.length > 0 && word.text.includes(placeholder);
  const inspect = () => {
    while (words[0]?.literal && ["do", "then", "else", "elif", "if", "while", "until", "!", "{"].includes(words[0].text)) words.shift();
    if (!words.length || words[0]?.literal && ["for", "select", "case", "done", "fi", "esac", "}"].includes(words[0].text)) return false;
    const text = words.map(word => word.text);
    const target = shellWrapperSegments(text).at(-1) ?? text;
    const offset = text.length - target.length;
    if (words[offset] && !["[", "[["].includes(words[offset]!.text) && dynamic(words[offset]!)) return true;
    const name = programName(target[0] ?? "");
    const args = words.slice(offset + 1);
    if (name === "eval") return args.some(dynamic) || credentialScriptUsesInput(args.map(word => word.text).join(" "), placeholder, depth + 1);
    if (["source", ".", "at", "batch"].includes(name) && pipedDynamic) return true;
    if (NESTED_SHELL_PROGRAMS.includes(name)) {
      const shell = scanNestedShellOptions(target.slice(1), name);
      if (shell.readsStdin && pipedDynamic) return true;
      for (const body of shell.scripts) {
        if (args.some(word => word.text === body && dynamic(word)) || credentialScriptUsesInput(body, placeholder, depth + 1)) return true;
      }
    }
    return false;
  };
  for (let i = 0; i <= tokens.length; i++) {
    const token = tokens[i];
    if (token?.kind === "word") words.push(token);
    else if (token?.kind === "redirect") {
      const input = tokens[++i];
      if (input?.kind === "word" && token.writes === "here-string" && dynamic(input)) pipedDynamic = true;
    } else {
      if (inspect()) return true;
      pipedDynamic = token?.kind === "separator" && token.pipe ? pipedDynamic || words.some(dynamic) : false;
      words = [];
    }
  }
  return false;
}
