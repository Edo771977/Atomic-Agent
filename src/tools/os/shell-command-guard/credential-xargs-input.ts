import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import { credentialScriptUsesInput } from "./credential-script-input-use.js";
import { credentialXargsOptions } from "./credential-xargs-options.js";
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
  const { placeholder, unknownPlaceholder, unknown, nul, maxArgs, opaqueInput } = credentialXargsOptions(options);
  const shell = scanNestedShellOptions(target.slice(1), programName(target[0] ?? ""));
  const isShell = NESTED_SHELL_PROGRAMS.includes(programName(target[0] ?? "")) && shell.runsCommand;
  const direct = placeholder.length > 0 && (target[0] ?? "").includes(placeholder);
  if (!isShell && !direct && !unknownPlaceholder && !unknown) return null;
  if (!isShell) {
    const scripts = input === undefined || input.length > 32 * 1024 || !placeholder ? [] : (inputItems(input, nul, true) ?? []).slice(0, 128).map(item => target.map(word => word.replaceAll(placeholder, item)).join(" "));
    return { scripts, uncertain: true, fixed: false };
  }
  const dynamic = (script: string) => credentialScriptUsesInput(script, placeholder);
  if (shell.scripts.length) {
    const usesInput = shell.scripts.some(dynamic);
    const materialized: string[] = [];
    if (usesInput && placeholder && input !== undefined && input.length <= 32 * 1024) {
      const items = inputItems(input, nul, true);
      for (const item of (items ?? []).slice(0, 128)) for (const script of shell.scripts) materialized.push(script.replaceAll(placeholder, item));
    }
    return { scripts: [...shell.scripts, ...materialized], uncertain: unknownPlaceholder || unknown || usesInput, fixed: !usesInput };
  }
  if (input === undefined || input.length > 32 * 1024 || maxArgs !== undefined && (!Number.isSafeInteger(maxArgs) || maxArgs < 1)) return { scripts: [], uncertain: true, fixed: false };
  const items = inputItems(input, nul);
  if (!items) return { scripts: [], uncertain: true, fixed: false };
  const scripts: string[] = [];
  const size = maxArgs ?? Math.max(items.length, 1);
  for (let i = 0; i < items.length; i += size) scripts.push(items[i]!);
  return { scripts, uncertain: unknown || unknownPlaceholder || opaqueInput || scripts.some(dynamic), fixed: false };
}
