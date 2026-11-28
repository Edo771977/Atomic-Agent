import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { credentialScriptUsesInput } from "./credential-script-input-use.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

export const INDETERMINATE_CREDENTIAL_SCRIPT = "__atomic_indeterminate_script_input__";

function inputItems(input: string, nul: boolean, lines = false): string[] | undefined {
  if (nul) { const items = input.split("\0"); if (items.at(-1) === "") items.pop(); return items; }
  const items: string[] = [];
  let word = "", quote = "", started = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i]!;
    if (quote) { if (char === quote) quote = ""; else word += char; }
    else if (char === "'" || char === '"') { quote = char; started = true; }
    else if (char === "\\") { if (++i === input.length) return undefined; word += input[i]; started = true; }
    else if (/\s/.test(char) && (!lines || char === "\n")) { if (started) items.push(word); word = ""; started = false; }
    else { if (char === "\0") return undefined; word += char; started = true; }
  }
  if (quote) return undefined;
  if (started) items.push(word);
  return items;
}

/** Xargs removes its own input quoting before the resulting argv reaches -c. */
export function xargsShellInput(words: readonly string[], input: string | undefined): { scripts: string[]; uncertain: boolean; fixed: boolean } | null {
  const variants = shellWrapperSegments(words);
  const executor = variants.find(segment => programName(segment[0] ?? "") === "xargs");
  const target = variants.at(-1) ?? words;
  if (!executor) return null;
  const child = variants[variants.indexOf(executor) + 1] ?? target;
  const options = executor.slice(1, executor.length - child.length);
  let placeholder = "", unknownPlaceholder = false;
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    if (option === "-I") placeholder = options[++i] ?? "";
    else if (option.startsWith("-I")) placeholder = option.slice(2);
    else if (option === "-i" || option === "--replace") placeholder = "{}";
    else if (option.startsWith("-i")) placeholder = option.slice(2);
    else if (option.startsWith("--replace=")) placeholder = option.slice(10);
    else continue;
    unknownPlaceholder ||= !placeholder || /[$`\\]/.test(placeholder);
  }
  const shell = scanNestedShellOptions(target.slice(1), programName(target[0] ?? ""));
  const isShell = NESTED_SHELL_PROGRAMS.includes(programName(target[0] ?? "")) && shell.runsCommand;
  const direct = placeholder.length > 0 && (target[0] ?? "").includes(placeholder);
  if (!isShell && !direct && !unknownPlaceholder) return null;
  if (!isShell) {
    const scripts = input === undefined || !placeholder ? [] : (inputItems(input, false, true) ?? []).map(item => target.map(word => word.replaceAll(placeholder, item)).join(" "));
    return { scripts, uncertain: true, fixed: false };
  }
  const dynamic = (script: string) => credentialScriptUsesInput(script, placeholder);
  if (shell.scripts.length) {
    const usesInput = shell.scripts.some(dynamic);
    const materialized: string[] = [];
    if (usesInput && placeholder && input !== undefined) {
      const items = inputItems(input, options.some(option => option === "--null" || /^-[^-]*0/.test(option)), true);
      for (const item of items ?? []) for (const script of shell.scripts) materialized.push(script.replaceAll(placeholder, item));
    }
    return { scripts: [...shell.scripts, ...materialized], uncertain: unknownPlaceholder || usesInput, fixed: !usesInput };
  }
  let nul = false, maxArgs: number | undefined, uncertain = false;
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    if (["-r", "--no-run-if-empty", "--"].includes(option)) continue;
    if (option === "--null") { nul = true; continue; }
    if (option === "--max-args" || option.startsWith("--max-args=")) { maxArgs = Number(option.includes("=") ? option.split("=")[1] : options[++i]); continue; }
    if (!option.startsWith("-") || option.startsWith("--")) { uncertain = true; continue; }
    for (let j = 1; j < option.length; j++) {
      const flag = option[j]!;
      if (flag === "0") nul = true;
      else if (flag === "n") { maxArgs = Number(option.slice(j + 1) || options[++i]); break; }
      else if (flag !== "r") uncertain = true;
    }
  }
  if (input === undefined || input.length > 32 * 1024 || maxArgs !== undefined && (!Number.isSafeInteger(maxArgs) || maxArgs < 1)) return { scripts: [], uncertain: true, fixed: false };
  const items = inputItems(input, nul);
  if (!items) return { scripts: [], uncertain: true, fixed: false };
  const scripts: string[] = [];
  const size = maxArgs ?? Math.max(items.length, 1);
  for (let i = 0; i < items.length; i += size) scripts.push(items[i]!);
  return { scripts, uncertain: uncertain || scripts.some(dynamic), fixed: false };
}
