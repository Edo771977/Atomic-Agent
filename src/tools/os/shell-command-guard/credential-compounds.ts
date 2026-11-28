import { NESTED_SHELL_PROGRAMS, programName, scanNestedShellOptions } from "./command-segments.js";
import type { ShellToken } from "./shell-line-lexer.js";
import { shellWrapperSegments } from "../shell/org-shell-analysis.js";

const CLOSING: Record<string, string> = { if: "fi", for: "done", while: "done", until: "done", select: "done", case: "esac" };
const literal = (token: ShellToken | undefined, word: string) => token?.kind === "word" && token.literal && token.text === word;

/** Recognize compound boundaries only; branches, iterations and function effects stay opaque. */
export function credentialCompound(tokens: readonly ShellToken[], start: number): { end: number; tokens: ShellToken[]; functionName?: string } | undefined {
  const first = tokens[start];
  if (first?.kind !== "word" || !first.literal) return undefined;
  const next = tokens[start + 1];
  const functionName = first.text === "function" && next?.kind === "word"
    ? next.text : next?.kind === "open" && tokens[start + 2]?.kind === "close" ? first.text : undefined;
  if (functionName) {
    let body = start + (first.text === "function" ? 2 : 3);
    while (tokens[body]?.kind === "open" && tokens[body + 1]?.kind === "close") body += 2;
    const paren = tokens[body]?.kind === "open";
    let balance = 0;
    for (let i = body; i < tokens.length; i++) {
      if (paren ? tokens[i]?.kind === "open" : literal(tokens[i], "{")) balance++;
      if (paren ? tokens[i]?.kind === "close" : literal(tokens[i], "}")) {
        if (--balance === 0) return { end: i + 1, tokens: tokens.slice(body, i + 1), functionName };
      }
    }
    return { end: tokens.length, tokens: tokens.slice(body), functionName };
  }
  if (!Object.hasOwn(CLOSING, first.text)) return undefined;
  const stack: string[] = [];
  let commandStart = true;
  for (let i = start; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "redirect") { i++; continue; }
    if (token.kind !== "word") { commandStart = true; continue; }
    if (!token.literal) { commandStart = false; continue; }
    if (commandStart && token.text === stack.at(-1)) {
      stack.pop(); if (!stack.length) return { end: i + 1, tokens: tokens.slice(start, i + 1) };
    } else if (commandStart && Object.hasOwn(CLOSING, token.text)) stack.push(CLOSING[token.text]!);
    commandStart = ["then", "do", "else", "elif", "{"].includes(token.text);
  }
  return { end: tokens.length, tokens: tokens.slice(start) };
}

/** A possible code consumer inside an opaque compound cannot be resolved here. */
export function credentialCompoundConsumesCode(tokens: readonly ShellToken[]): boolean {
  type Word = Extract<ShellToken, { kind: "word" }>;
  let words: Word[] = [];
  const inspect = () => {
    while (words[0]?.literal && ["if", "then", "else", "elif", "do", "while", "until", "!", "{"].includes(words[0].text)) words.shift();
    if (!words.length || words[0]?.literal && ["for", "select", "case", "function", "done", "fi", "esac", "}"].includes(words[0].text)) return false;
    const text = words.map(word => word.text), target = shellWrapperSegments(text).at(-1) ?? text;
    const first = words[text.length - target.length];
    if (first?.dynamic && !["[", "[["].includes(first.text)) return true;
    const name = programName(target[0] ?? "");
    if (["eval", "source", ".", "at", "batch"].includes(name)) return true;
    if (NESTED_SHELL_PROGRAMS.includes(name)) {
      const shell = scanNestedShellOptions(target.slice(1), name);
      return shell.runsCommand || shell.readsStdin;
    }
    return ["xargs", "parallel"].includes(name) && target.length > 1;
  };
  for (let i = 0; i <= tokens.length; i++) {
    const token = tokens[i];
    if (token?.kind === "word") words.push(token);
    else if (token?.kind === "redirect") i++;
    else { if (inspect()) return true; words = []; }
  }
  return false;
}
