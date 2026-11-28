import type { ShellToken } from "./shell-line-lexer.js";
import { credentialCompound } from "./credential-compounds.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

export interface CredentialFlowCommand {
  words: string[];
  input: string[];
  unknown: boolean;
  readsFile: boolean;
  body?: CredentialFlowCommand[][];
  opaqueBody?: readonly ShellToken[];
}

/** Bounded grouping of already lexed commands; no evaluation or file access. */
export function credentialFlowGroups(tokens: readonly ShellToken[]): CredentialFlowCommand[][] {
  let index = 0;
  const functions = new Map<string, readonly ShellToken[]>();
  const parse = (depth: number, closing?: "paren" | "brace"): CredentialFlowCommand[][] => {
    const result: CredentialFlowCommand[][] = [];
    let pipeline: CredentialFlowCommand[] = [];
    const fresh = (): CredentialFlowCommand => ({ words: [], input: [], unknown: false, readsFile: false });
    let command = fresh();
    const flushCommand = () => {
      const target = shellWrapperSegments(command.words).at(-1) ?? command.words;
      if (target[0] && functions.has(target[0])) command.opaqueBody = functions.get(target[0]);
      if (command.words.length || command.input.length || command.body || command.opaqueBody) pipeline.push(command);
      command = fresh();
    };
    const flushPipeline = () => { flushCommand(); if (pipeline.length) result.push(pipeline); pipeline = []; };
    while (index < tokens.length) {
      const token = tokens[index++]!;
      const brace = token.kind === "word" && token.literal && token.text === "}";
      if (token.kind === "close" && closing === "paren" || brace && closing === "brace") { flushPipeline(); return result; }
      const compound = command.words.length === 0 && !command.body ? credentialCompound(tokens, index - 1) : undefined;
      if (compound) {
        command.opaqueBody = compound.tokens; command.unknown = true; index = compound.end;
        if (compound.functionName) functions.set(compound.functionName, compound.tokens);
        continue;
      }
      if (token.kind === "open" || token.kind === "word" && token.literal && token.text === "{" && command.words.length === 0) {
        if (depth >= 8) { command.unknown = true; break; }
        command.body = parse(depth + 1, token.kind === "open" ? "paren" : "brace");
      } else if (token.kind === "word") { command.words.push(token.text); command.unknown ||= token.dynamic; }
      else if (token.kind === "redirect") {
        const value = tokens[index++];
        if (token.writes === "here-string" && value?.kind === "word" && (token.inputFd ?? 0) === 0) {
          command.input.push(value.text); command.unknown ||= value.dynamic;
        } else if (token.writes === "none" && (token.inputFd ?? 0) === 0) command.readsFile = true;
      } else if (token.kind === "separator") { if (token.pipe) flushCommand(); else flushPipeline(); }
      else command.unknown = true;
    }
    if (closing) command.unknown = true;
    flushPipeline(); return result;
  };
  return parse(0);
}
