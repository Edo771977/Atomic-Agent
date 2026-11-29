import { liftSubstitutions } from "./command-substitution.js";
import { maskHeredocBodies } from "./heredoc-bodies.js";
import { lexShellLine, type ShellToken } from "./shell-line-lexer.js";
import { programName } from "./command-segments.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

type Stage = { words: string[]; parts: string[]; reader: boolean; inputOverride: boolean; literalInput?: string; outputOverride: boolean; outputs: string[] };
type Frame = { kind: string; stage: Stage; upstream: string[]; parts: string[]; reader: boolean; redirect?: Extract<ShellToken, { kind: "redirect" }> };
const stage = (): Stage => ({ words: [], parts: [], reader: false, inputOverride: false, outputOverride: false, outputs: [] });
const frame = (kind: string): Frame => ({ kind, stage: stage(), upstream: [], parts: [], reader: false });

/** Only the stdin pipeline of bare script; never execute or infer a file's contents. */
export function credentialScriptPipe(line: string, protectedText: (producer: string) => boolean, inheritedProducer?: string, depth = 0): boolean {
  if (depth >= 8) return protectedText([inheritedProducer ?? "", line].join(" "));
  const masked = maskHeredocBodies(line);
  const lifted = liftSubstitutions(masked.text, true, false, true);
  let outer = lifted?.outer ?? masked.text, prefix = "__atomic_credential_process_";
  while (line.includes(prefix)) prefix += "_";
  const substitutions = new Map<string, { process: "in" | "out"; body: string }>();
  for (const placement of [...(lifted?.placements ?? [])].reverse()) {
    if (!placement.process) continue;
    const key = prefix + placement.index + "__";
    substitutions.set(key, { process: placement.process, body: masked.restore(lifted!.inner[placement.index]!) });
    outer = outer.slice(0, placement.start) + key + outer.slice(placement.end);
  }
  outer = masked.restore(outer);
  const tokens = lexShellLine(outer, "posix", undefined, true, true, true);
  if (!tokens) return /\|/.test(masked.text); // An unreadable connection stays conservative.
  const frames = [frame("root")];
  if (inheritedProducer !== undefined) frames[0]!.upstream.push(inheritedProducer);
  const current = () => frames[frames.length - 1]!;
  let found = false;
  const flush = (): string => {
    const scope = current(), command = scope.stage;
    const words = [...command.words];
    while (["if", "then", "elif", "else", "while", "until", "do", "!"].includes(words[0] ?? "")) words.shift();
    const target = shellWrapperSegments(words).at(-1) ?? words;
    const reader = command.reader || programName(target[0] ?? "") === "script";
    const input = command.inputOverride ? command.literalInput ?? "" : scope.upstream.join(" ");
    if (reader && protectedText(input)) found = true;
    scope.reader ||= reader && !command.inputOverride;
    const text = command.parts.join(" ");
    const producer = [input, text].join(" ");
    for (const body of command.outputs) if (credentialScriptPipe(body, protectedText, producer, depth + 1)) found = true;
    if (text) scope.parts.push(text);
    scope.stage = stage();
    scope.redirect = undefined;
    return command.outputOverride ? "" : producer;
  };
  const close = (kind: string) => {
    if (frames.length === 1 || current().kind !== kind) return;
    flush();
    const nested = frames.pop()!;
    current().stage.parts.push(nested.parts.join(" "));
    current().stage.reader ||= nested.reader;
  };
  for (const token of tokens) {
    if (found) return true;
    if (token.kind === "redirect") { current().redirect = token; continue; }
    if (token.kind === "word") {
      const scope = current(), text = token.span ? outer.slice(...token.span) : token.text;
      if (scope.redirect) {
        const fd = scope.redirect.fd ?? scope.redirect.inputFd;
        const substitution = substitutions.get(token.text);
        const selfCopy = /^(?:<&|>&)$/.test(scope.redirect.operator ?? "") && token.text === String(fd);
        if (fd === 0 && !selfCopy) {
          scope.stage.inputOverride = true;
          scope.stage.literalInput = substitution?.process === "in" ? substitution.body
            : scope.redirect.writes === "here-string" ? token.text : undefined;
        }
        if (fd === 1 && !selfCopy) {
          scope.stage.outputOverride = true;
          scope.stage.outputs = substitution?.process === "out" ? [substitution.body] : [];
        }
        scope.stage.parts.push(text);
        scope.redirect = undefined;
        continue;
      }
      if (token.literal && token.text === "{") { frames.push(frame("brace")); continue; }
      if (token.literal && token.text === "}") { close("brace"); continue; }
      if (token.literal && scope.stage.words.length === 0 && ["for", "select", "while", "until", "if", "case"].includes(token.text)) {
        frames.push(frame(token.text === "if" ? "if" : token.text === "case" ? "case" : "loop"));
      }
      if (token.literal && ["done", "fi", "esac"].includes(token.text)) {
        close(token.text === "fi" ? "if" : token.text === "esac" ? "case" : "loop");
        continue;
      }
      current().stage.words.push(token.text);
      current().stage.parts.push(text);
    } else if (token.kind === "open") frames.push(frame("paren"));
    else if (token.kind === "close") close("paren");
    else {
      const text = flush();
      if (token.pipe) current().upstream = [text];
      else current().upstream = [];
    }
  }
  while (frames.length > 1) close(current().kind);
  flush();
  return found;
}
