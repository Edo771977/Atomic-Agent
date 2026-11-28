import { liftSubstitutions } from "./command-substitution.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { lexShellLine, type ShellToken } from "./shell-line-lexer.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions, splitCommandSegments } from "./command-segments.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { credentialPrintfOutput } from "./credential-printf-output.js";
import { INDETERMINATE_CREDENTIAL_SCRIPT, xargsShellInput } from "./credential-xargs-input.js";

const unwrap = (words: readonly string[]) => shellWrapperSegments(words).at(-1) ?? [...words];

/** The substitution's owner, rather than a different command on the line. */
function substitutionFeedsCode(line: string, start: number): boolean {
  type Word = Extract<ShellToken, { kind: "word" }>;
  type Stage = { words: Word[]; inputs: Word[] };
  const tokens = lexShellLine(line, "posix", undefined, true, false, true);
  if (!tokens) return false;
  let stages: Stage[] = [], current: Stage = { words: [], inputs: [] };
  let found = false;
  const owns = (word: Word) => word.span !== undefined && word.span[0] <= start && start < word.span[1];
  const flush = () => {
    stages.push(current);
    for (const [index, stage] of stages.entries()) {
      const wordIndex = stage.words.findIndex(owns), input = stage.inputs.some(owns);
      if (wordIndex < 0 && !input) continue;
      const words = stage.words.map(word => word.text), target = unwrap(words);
      const relative = wordIndex - (words.length - target.length);
      const name = programName(target[0] ?? "");
      const laterCode = stages.slice(index + 1).some(next => consumesCode(next.words.map(word => word.text)));
      const scripts = scanNestedShellOptions(target.slice(1), name).scripts;
      const shellBody = NESTED_SHELL_PROGRAMS.includes(name) && scripts.includes(stage.words[wordIndex]?.text ?? "");
      const psFlag = target.findIndex(word => /^-(?:c|command)$/i.test(word));
      const psBody = ["pwsh", "powershell"].includes(name) && psFlag >= 0 && relative > psFlag;
      found ||= laterCode || input && consumesCode(words) || !input && (
        relative === 0 && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(target[0] ?? "") || name === "eval" && relative > 0 || shellBody || psBody
      );
    }
    stages = []; current = { words: [], inputs: [] };
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "word") current.words.push(token);
    else if (token.kind === "redirect") {
      const value = tokens[++i];
      if (value?.kind === "word") current.inputs.push(value);
    } else if (token.kind === "separator" && token.pipe) { stages.push(current); current = { words: [], inputs: [] }; }
    else flush();
  }
  flush();
  return found;
}

/** Static possible output, never executed and never read from files. */
function printed(words: readonly string[], input: readonly string[]): string | undefined {
  const list = shellWrapperSegments(words).some(segment => ["xargs", "parallel"].includes(programName(segment[0] ?? "")));
  words = unwrap(words);
  if (programName(words[0] ?? "") === "xargs") words = ["echo"];
  const name = programName(words[0] ?? "");
  let args = words.slice(1);
  if (list && ["echo", "printf"].includes(name)) {
    const separator = args.indexOf(":::");
    if (separator >= 0) args = args.slice(0, separator);
    args = [...args, ...input];
  }
  if (name === "cat" && args.every(arg => arg === "-")) return input.join("\n");
  if (name === "echo") return args.filter((arg, i) => i !== 0 || !/^-[neE]+$/.test(arg)).join(" ");
  if (name !== "printf") return undefined;
  return credentialPrintfOutput(args);
}

function consumesCode(words: readonly string[]): boolean {
  if (programName(unwrap(words)[0] ?? "") === "xargs") return false; // implicit echo
  if (["echo", "printf"].includes(programName(unwrap(words)[0] ?? ""))) return false;
  if (shellWrapperSegments(words).some(segment => ["xargs", "parallel"].includes(programName(segment[0] ?? "")))) return true;
  words = unwrap(words);
  const name = programName(words[0] ?? "");
  if (["source", ".", "at", "batch"].includes(name)) return true;
  if (NESTED_SHELL_PROGRAMS.includes(name)) return scanNestedShellOptions(words.slice(1), name).readsStdin || words.some(word => ["/dev/stdin", "/dev/fd/0"].includes(word));
  // A list executor can turn literal input into command/argument words.
  return name === "xargs" || name === "parallel";
}

/** Keep code producers attached to their consumers before discarding print data. */
export function credentialScriptFlow(line: string, depth = 0): { line: string; scripts: string[]; output?: string } {
  if (depth >= 8 || line.length > 128 * 1024) return { line, scripts: [] };
  const masked = maskHeredocBodies(line);
  const lifted = liftSubstitutions(masked.text, true, false, true);
  if (!lifted) return { line: masked.text, scripts: [] };
  const scripts: string[] = [];
  let resolved = lifted.outer;
  for (const placement of [...(lifted.placements ?? [])].reverse()) {
    const body = masked.restore(lifted.inner[placement.index]!);
    scripts.push(body); // The producer itself runs, even when its output is data.
    const output = credentialScriptFlow(body, depth + 1).output;
    if (output === undefined && !placement.process && substitutionFeedsCode(lifted.outer, placement.start)) {
      // Restore a conservative whole-line reading only at an execution sink.
      // It preserves visible credential text without guessing transformed output.
      scripts.push("__credential_visible_code__ " + splitCommandSegments(body).flat().join(" "));
    }
    if (placement.process === "in" && output !== undefined && /^\s*(?:source|\.|sh|bash|zsh|dash|ksh)\s/.test(lifted.outer)) scripts.push(output);
    if (placement.process === "out" && consumesCode(lexShellLine(body, "posix")?.flatMap(token => token.kind === "word" ? [token.text] : []) ?? [])) {
      const words = lexShellLine(lifted.outer, "posix")?.flatMap(token => token.kind === "word" ? [token.text] : []) ?? [];
      const produced = printed(words, []);
      if (produced !== undefined) scripts.push(produced);
    }
    if (!placement.process && output !== undefined) resolved = resolved.slice(0, placement.start) + output + resolved.slice(placement.end);
  }
  const tokens = lexShellLine(masked.restore(resolved), "posix", undefined, true, false, true);
  let stages: Array<{ words: string[]; input: string[]; unknown: boolean }> = [];
  let stage = { words: [] as string[], input: [] as string[], unknown: false };
  let output: string | undefined;
  const flush = () => {
    if (stages.length === 0 && stage.words.length === 0 && stage.input.length === 0) return;
    stages.push(stage);
    let incoming: string[] = [];
    let bytes: string | undefined;
    for (const current of stages) {
      const input = [...incoming, ...current.input];
      const literal = current.unknown ? undefined : current.input.length ? current.input.join("") : bytes;
      const xargs = xargsShellInput(current.words, literal);
      if (xargs) {
        scripts.push(...xargs.scripts);
        if (xargs.uncertain) scripts.push(INDETERMINATE_CREDENTIAL_SCRIPT);
        // Preserve the established conservative hold on visible CLI fragments.
        if (!xargs.fixed) scripts.push(...input.map(text => text.replaceAll("\0", "\n")));
      } else if (consumesCode(current.words)) scripts.push(...input);
      const value = current.unknown ? undefined : printed(current.words, input);
      incoming = value === undefined ? input : [...input, value];
      bytes = value;
      output = value;
    }
    stages = []; stage = { words: [], input: [], unknown: false };
  };
  for (let i = 0; tokens && i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "word") { stage.words.push(token.text); stage.unknown ||= token.dynamic; }
    else if (token.kind === "redirect") {
      const value = tokens[++i];
      if (token.writes === "here-string" && value?.kind === "word" && (token.inputFd ?? 0) === 0) {
        stage.input.push(value.text);
        stage.unknown ||= value.dynamic;
        if (value.expandHeredoc) scripts.push(...(liftSubstitutions(value.text, false, true)?.inner ?? []));
      }
    } else if (token.kind === "separator" && token.pipe) { stages.push(stage); stage = { words: [], input: [], unknown: false }; }
    else flush();
  }
  flush();
  return { line: resolved, scripts, ...(output === undefined ? {} : { output }) };
}
