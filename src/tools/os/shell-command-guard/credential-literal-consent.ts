import type { GuardInput } from "./guard-types.js";
import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions, splitCommandSegments } from "./command-segments.js";
import { credentialPrintfOutput } from "./credential-printf-output.js";
import { credentialShellSegments } from "./credential-shell-segments.js";
import { credentialArrayDelimiters, credentialAssignedCommands, credentialCommandParameter, credentialCommandParameters, credentialLiteralIfs, credentialLiteralParameterValues, credentialParameterBindings, credentialPrintfAssignment, credentialSubstitutionCommands } from "./credential-parameters.js";
import { credentialScriptPipe } from "./credential-script-pipe.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";
import { liftSubstitutions, PRINTED_PLACEHOLDER, SUBSTITUTION_PLACEHOLDER } from "./command-substitution.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";

function commandWords(segment: readonly string[]): string[] {
  const words = [...segment];
  if (words[0] === "function" && words.includes("{")) words.splice(0, words.indexOf("{") + 1);
  while (["{", "}", "then", "do", "else", "elif", "if", "while", "until", "!"].includes(words[0] ?? "")) words.shift();
  return words;
}

function unquote(text: string): string {
  return text.replace(/\\\r?\n/g, "").replace(/['"]/g, "").replace(/\\(.)/gs, "$1");
}

/** Decode only static character escapes, without expanding parameters or running a helper. */
function characterEscapes(text: string): string {
  return text.replace(/\\(?:[xX]([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|(0[0-7]{1,3}|[0-7]{1,3})|(.))/g, (whole: string, hex: string, unicode: string, wide: string, octal: string, simple: string) => {
    const value = hex ?? unicode ?? wide;
    if (value !== undefined) {
      const code = parseInt(value, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    if (octal !== undefined) return String.fromCharCode(parseInt(octal, 8) & 0xff);
    return ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", a: "\x07", "\\": "\\" } as Record<string, string>)[simple] ?? whole;
  });
}

/** Literal bodies are only text variants, never evaluated substitution results. */
function substitutionBodyText(line: string, depth = 0): string {
  if (depth >= 8) return line;
  const masked = maskHeredocBodies(line), lifted = liftSubstitutions(masked.text, false, false, true);
  if (!lifted?.placements?.length) return line;
  let outer = lifted.outer;
  for (const part of [...lifted.placements].reverse()) {
    outer = outer.slice(0, part.start) + substitutionBodyText(masked.restore(lifted.inner[part.index]!), depth + 1) + outer.slice(part.end);
  }
  return masked.restore(outer);
}

function literalCredentialText(line: string, segments: readonly (readonly string[])[], separators = credentialLiteralIfs(line), requireOperation = true): boolean {
  const source = line.normalize("NFKC").replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").replace(/\\\r?\n/g, "")
    .replace(/\$(?:\{IFS\}|IFS\b)/g, " ");
  const ansi = source.replace(/\$'((?:\\.|[^'\\])*)'/gs, (_whole, body: string) => characterEscapes(body));
  const variants = [source.replace(/['"]/g, ""), unquote(source), unquote(ansi)];
  const bodies = substitutionBodyText(source);
  variants.push(bodies.replace(/['"]/g, ""), unquote(bodies));
  const printed: string[] = [];
  if (/\b(?:printf|echo)\b/.test(source)) variants.push(unquote(characterEscapes(ansi)));
  for (const segment of segments) {
    const command = commandWords(segment), words = shellWrapperSegments(command).at(-1) ?? command;
    if (programName(words[0] ?? "") === "printf") {
      const output = credentialPrintfOutput(credentialPrintfAssignment(words)?.args ?? words.slice(1));
      if (output !== undefined) { variants.push(unquote(output)); printed.push(unquote(output)); }
    }
    if (programName(words[0] ?? "") === "echo") variants.push(unquote(characterEscapes(words.slice(1).join(" "))));
  }
  variants.push(printed.join(""));
  return variants.flatMap(text => separators.size ? [text, [...text].map(char => separators.has(char) ? " " : char).join("")] : [text]).some(text => {
    const normalized = text.replace(/\$(?:\{IFS\}|IFS\b)/g, " ")
      .replace(/\{,([^{}]*)\}|\{([^{}]*),\}/g, (_whole, after: string | undefined, before: string | undefined) => after ?? before ?? "")
      .replace(/[\x00-\x20]+/g, " ").toLowerCase();
    const cli = /(?:^|[\s/\\;=()|&{}<>`,])(?:atag|atomic-agent)(?:\.exe|\.cmd)?(?=@|\s|[;|&(){}<>`,]|$)/.test(normalized)
      || /(?:^|[\s/\\;=()|&{}<>`,])cli[/\\]index\.[cm]?js(?=\s|[;|&(){}<>`,]|$)/.test(normalized);
    return cli && (!requireOperation || /(?:^|\s)(?:secrets|import)(?=\s|[;|&()<>]|$)|\bconfig\s+set\b/.test(normalized));
  });
}

/** Whole-line literal co-presence, deliberately independent of exact script provenance. */
export function credentialLiteralCodeConsent(input: GuardInput): boolean {
  const line = input.shellLine ?? [input.cmd, ...input.rawArgs].join(" ");
  const asLine = input.shellLine !== undefined || /\s/.test(input.cmd) && input.rawArgs.length === 0;
  const segments = asLine ? splitCommandSegments(line) : [[input.cmd, ...input.rawArgs]];
  const separators = new Set([...credentialLiteralIfs(line), ...credentialArrayDelimiters(line)]);
  const assigned = credentialAssignedCommands(line).filter(command =>
    (!command.loop || literalCredentialText(command.value, [[command.value]], separators, false)) &&
    literalCredentialText(command.text, splitCommandSegments(command.text), separators));
  if (!literalCredentialText(line, segments, separators) && assigned.length === 0) return false;
  const bindings = credentialParameterBindings(line, new Set(assigned.filter(command => command.loop).map(command => command.name)));
  if (credentialCommandParameters(line).some(parameter => parameter.positional || parameter.assigns || bindings.has(parameter.name))) return true;
  const literalValues = credentialLiteralParameterValues(line);
  const commands = asLine ? credentialShellSegments(line) : { codeLine: line, segments };
  const scriptInput = /\||<<|[<>]\(/.test(commands.codeLine);
  if (asLine && credentialSubstitutionCommands(line).some(command =>
    command.readsInput || literalCredentialText(command.source, splitCommandSegments(command.source), separators, false) &&
    literalCredentialText(command.text, splitCommandSegments(command.text), separators))) return true;
  for (const segment of commands.segments) {
    for (const words of shellWrapperSegments(commandWords(segment))) {
      const name = programName(words[0] ?? ""), args = words.slice(1);
      if (words[0] === SUBSTITUTION_PLACEHOLDER || words[0] === PRINTED_PLACEHOLDER) continue;
      const parameter = credentialCommandParameter(words[0] ?? "");
      if (parameter && (parameter.positional || parameter.assigns || bindings.has(parameter.name))) return true;
      if (["eval", "source", ".", "trap", "exec", "at", "batch", "watch", "sudo"].includes(name)) return true;
      if (name === "env" && args.some(arg => /^-[A-Za-z0-9]*S/.test(arg) || arg === "--split-string" || arg.startsWith("--split-string="))) return true;
      if (name === "script" && asLine && credentialScriptPipe(line, producer => {
        const values = [...producer.matchAll(/\$(?:\{([A-Za-z_]\w*)|([A-Za-z_]\w*))/g)]
          .map(match => literalValues.get(match[1] ?? match[2]!)).filter(value => value !== undefined);
        const text = [producer, ...values].join(" ");
        return literalCredentialText(text, splitCommandSegments(text), separators);
      })) return true;
      if (["script", "su"].includes(name) && args.some(arg => /^(?:-[A-Za-z]*c|--command)$/.test(arg) || arg.startsWith("--command="))) return true;
      if (["find", "gfind"].includes(name) && args.some(arg => ["-exec", "-execdir"].includes(arg))) return true;
      if (name === "parallel" && (words.length > 1 || scriptInput)) return true;
      if (name === "xargs" && shellWrapperSegments(words).length > 1) return true;
      if (["pwsh", "powershell"].includes(name) && (args.some(arg => /^-(?:c|command)$/i.test(arg)) || scriptInput)) return true;
      if (name === "cmd" && args.some(arg => /^\/[ck]$/i.test(arg))) return true;
      if (NESTED_SHELL_PROGRAMS.includes(name)) {
        const shell = scanNestedShellOptions(args, name);
        if (shell.runsCommand || shell.readsStdin && (scriptInput || args.includes("-s")) || args.some(arg => arg.includes("<("))) return true;
      }
    }
  }
  return false;
}
