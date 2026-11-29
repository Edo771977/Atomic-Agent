import { homedir } from "node:os";
import { matchingClose, shellExpressionEnd } from "./command-substitution.js";

/**
 * Which shell a command line is written for. `posix` is `sh -c`'s line;
 * `cmd` is `cmd.exe /c`'s (`"` only, `^` escapes, `%VAR%`); `powershell`
 * is `-Command`'s (`'` and `"`, `#` comments, a backtick escape).
 */
export type ShellDialect = "posix" | "cmd" | "powershell";

/**
 * One word of a command line as the shell would pass it on: quotes
 * taken off, escapes applied, a leading `$HOME` / `${HOME}` expanded.
 * `dynamic` when part of it is only known when the line runs (another
 * variable, a glob, `%VAR%`, brace expansion, a quoted `~`).
 */
export interface ShellWord {
  text: string;
  dynamic: boolean;
  expandHeredoc?: boolean;
  literal?: boolean;
  span?: readonly [number, number];
}

/**
 * What the lexer hands on. A `redirect` is followed by the word it
 * applies to: `file` writes that file (`>`, `>>`, `&>`, `<>`); `dup`
 * names a descriptor when that word is digits or `-` (`2>&1`) and a
 * file otherwise (`>&out.log`); `none` reads it (`<`). Literal script
 * input may also be retained by callers that need to inspect it.
 * Opt-in `inputFd` preserves which descriptor an input operator targets;
 * consumers that omit input-flow metadata retain their established tokens.
 */
export type ShellToken =
  | ({ kind: "word" } & ShellWord)
  | { kind: "separator"; pipe?: true; newline?: true }
  | { kind: "open" }
  | { kind: "close" }
  | { kind: "redirect"; writes: "file" | "dup" | "none" | "here-string"; inputFd?: number; fd?: number; operator?: string };

type Operator =
  | Exclude<ShellToken, { kind: "word" }>
  | { kind: "heredoc"; stripTabs: boolean };

const SEPARATOR: { kind: "separator" } = { kind: "separator" };
const WRITE: Operator = { kind: "redirect", writes: "file" };
const DUP: Operator = { kind: "redirect", writes: "dup" };
const READ: Operator = { kind: "redirect", writes: "none" };

/** Operators outside quotes, longest first so `&&` is not read as `&`. */
const OPERATORS: Record<ShellDialect, readonly (readonly [string, Operator])[]> = {
  posix: [
    ["&&", SEPARATOR],
    ["||", SEPARATOR],
    [";;", SEPARATOR],
    ["|&", { kind: "separator", pipe: true }],
    ["&>>", WRITE],
    ["&>", WRITE],
    ["<<<", { kind: "redirect", writes: "here-string" }],
    ["<<-", { kind: "heredoc", stripTabs: true }],
    ["<<", { kind: "heredoc", stripTabs: false }],
    ["<>", WRITE],
    ["<&", READ],
    [">>", WRITE],
    [">|", WRITE],
    [">&", DUP],
    [">", WRITE],
    ["<", READ],
    [";", SEPARATOR],
    ["|", { kind: "separator", pipe: true }],
    ["&", SEPARATOR],
    ["(", { kind: "open" }],
    [")", { kind: "close" }],
  ],
  // `;` is not a command separator in cmd.exe.
  cmd: [
    ["&&", SEPARATOR],
    ["||", SEPARATOR],
    [">>", WRITE],
    [">&", DUP],
    ["<&", READ],
    [">", WRITE],
    ["<", READ],
    ["|", SEPARATOR],
    ["&", SEPARATOR],
    ["(", { kind: "open" }],
    [")", { kind: "close" }],
  ],
  powershell: [
    ["&&", SEPARATOR],
    ["||", SEPARATOR],
    ["*>>", WRITE],
    ["*>", WRITE],
    [">>", WRITE],
    [">&", DUP],
    [">", WRITE],
    [";", SEPARATOR],
    ["|", SEPARATOR],
    ["&", SEPARATOR],
    ["(", { kind: "open" }],
    [")", { kind: "close" }],
  ],
};

/**
 * Split a command line into words and operators the way its shell
 * would, or `null` for a line this does not read: an unbalanced quote,
 * command substitution (`$(…)`, backticks), complex `${…}` expansion, a redirect or heredoc with nothing after it. Operators,
 * newlines and `#` comments count only outside quotes; a quoted string
 * is part of one word; heredoc bodies are skipped.
 *
 * Deliberately small: it serves `shellWriteTargets`, whose caller asks
 * the user whenever this cannot say, so `null` is always a safe answer.
 */
export function lexShellLine(
  line: string,
  dialect: ShellDialect,
  home = homedir(),
  keepHeredocs = false,
  recoverPrefix = false,
  keepInputFlow = false,
  ansiCQuotes = true,
): ShellToken[] | null {
  const tokens: ShellToken[] = [];
  const incomplete = (): ShellToken[] | null => {
    if (!recoverPrefix) return null;
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      const token = tokens[i]!;
      if (token.kind === "separator" && !token.pipe) return tokens.slice(0, i);
    }
    return null;
  };
  const heredocs: { delimiter: string; stripTabs: boolean; body?: ShellWord }[] = [];
  const operators = OPERATORS[dialect];
  const escape = dialect === "posix" ? "\\" : dialect === "cmd" ? "^" : null;
  const singleQuotes = dialect !== "cmd";
  const variables = dialect !== "cmd";
  let word = "";
  let inWord = false;
  let quoted = false;
  let dynamic = false;
  let escaped = false, wordStart = 0;
  /** Set right after `<<`: the next word is a heredoc delimiter. */
  let pendingHeredoc: { stripTabs: boolean; inputFd?: number } | null = null;

  const endWord = (): void => {
    if (!inWord) return;
    if (pendingHeredoc !== null) {
      const body: ShellToken | undefined = keepHeredocs ? { kind: "word", text: "", dynamic: false, expandHeredoc: !quoted } : undefined;
      if (body) tokens.push({ kind: "redirect", writes: "here-string", ...(keepInputFlow ? { inputFd: pendingHeredoc.inputFd, fd: pendingHeredoc.inputFd, operator: "<<" } : {}) }, body);
      heredocs.push({ delimiter: word, ...pendingHeredoc, body });
      pendingHeredoc = null;
    } else {
      tokens.push({ kind: "word", text: word, dynamic, ...(keepInputFlow ? { literal: !quoted && !escaped && !dynamic, span: [wordStart, i] as const } : {}) });
    }
    word = "";
    inWord = false;
    quoted = false;
    dynamic = false;
    escaped = false;
  };
  /** Start a quoted part; a `~` that opens a word quoted is not home. */
  const openQuote = (first: string | undefined): void => {
    if (!inWord && first === "~") dynamic = true;
    quoted = true;
    inWord = true;
  };
  const appendDollar = (at: number): number | null => {
    const read = readDollar(line, at, word.length === 0, home, recoverPrefix);
    if (read === null) return null;
    word += read.text;
    dynamic ||= read.dynamic;
    inWord = true;
    return read.next;
  };

  let expressionEnd = -1;
  let i = 0;
  while (i < line.length) {
    if (!inWord) wordStart = i;
    const c = line[i]!;
    if (c === "\n") {
      endWord();
      if (pendingHeredoc !== null) return incomplete();
      tokens.push(keepInputFlow ? { kind: "separator", newline: true } : SEPARATOR);
      i = skipHeredocBodies(line, i + 1, heredocs);
      heredocs.length = 0;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      endWord();
      i += 1;
      continue;
    }
    if (escape !== null && c === escape) {
      escaped = true;
      const next = line[i + 1] ?? (dialect === "posix" ? c : undefined);
      if (next === undefined) return incomplete();
      // A line continuation joins the two lines.
      if (next !== "\n") {
        word += next;
        inWord = true;
        if (pendingHeredoc) quoted = true;
      }
      i += 2;
      continue;
    }
    // POSIX command substitution; PowerShell's escape character.
    if (c === "`") return incomplete();
    if (dialect === "posix" && ansiCQuotes && c === "$" && line[i + 1] === "'") {
      openQuote(line[i + 2]);
      let j = i + 2;
      for (;;) {
        const d = line[j];
        if (d === undefined) return incomplete();
        if (d === "'") break;
        if (d !== "\\") { word += d; j += 1; continue; }
        const next = line[j + 1];
        if (next === undefined) return incomplete();
        if ("\\'\"".includes(next)) { word += next; j += 2; continue; }
        const digits = next === "x" ? /^[0-9a-f]{1,2}/i.exec(line.slice(j + 2))?.[0]
          : next === "u" ? /^[0-9a-f]{1,4}/i.exec(line.slice(j + 2))?.[0]
          : next === "U" ? /^[0-9a-f]{1,8}/i.exec(line.slice(j + 2))?.[0] : undefined;
        if (digits !== undefined) {
          const code = Number.parseInt(digits, 16);
          // Unknown/control/locale-dependent encodings cannot name a known program.
          if (code < 32 || code > 126) dynamic = true;
          else word += String.fromCodePoint(code);
          j += 2 + digits.length;
          continue;
        }
        dynamic = true;
        j += 2;
      }
      i = j + 1;
      continue;
    }
    if (dialect === "posix" && c === "$" && line[i + 1] === '"') {
      // Locale translation is not known to the approval parser.
      dynamic = true;
      i += 1;
      continue;
    }
    if (singleQuotes && c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end === -1) return incomplete();
      openQuote(line[i + 1]);
      word += line.slice(i + 1, end);
      i = end + 1;
      continue;
    }
    if (c === '"') {
      openQuote(line[i + 1]);
      let j = i + 1;
      for (;;) {
        const d = line[j];
        if (d === undefined) return incomplete();
        if (d === '"') break;
        if (d === "`") return incomplete();
        if (dialect === "posix" && d === "\\") {
          const next = line[j + 1];
          if (next !== undefined && '"\\$`\n'.includes(next)) {
            if (next !== "\n") word += next;
            j += 2;
            continue;
          }
        }
        if (variables && d === "$") {
          const next = appendDollar(j);
          if (next === null) return incomplete();
          j = next;
          continue;
        }
        if (dialect === "cmd" && d === "%") dynamic = true;
        word += d;
        j += 1;
      }
      i = j + 1;
      continue;
    }
    if (variables && c === "$") {
      const next = appendDollar(i);
      if (next === null) return incomplete();
      i = next;
      continue;
    }
    if (dialect !== "cmd" && c === "#" && !inWord) {
      const newline = line.indexOf("\n", i);
      i = newline === -1 ? line.length : newline;
      continue;
    }
    if (recoverPrefix && dialect === "posix" && !inWord && (c === "(" || c === "[")) {
      expressionEnd = Math.max(expressionEnd, shellExpressionEnd(line, i));
    }
    const match = operators.find(([text]) => line.startsWith(text, i));
    if (match !== undefined) {
      const [text, operator] = match;
      if (operator.kind === "heredoc" && i < expressionEnd) {
        // dash can run parentheses as subshells and brackets as ordinary
        // commands. Keep scanning their words, separators and redirects.
        endWord();
        i += text.length;
        continue;
      }
      const redirect = operator.kind === "redirect" || operator.kind === "heredoc";
      let fd = text.startsWith("<") ? 0 : 1;
      // `2>err.txt`: a word of bare digits right before a redirect is
      // the descriptor it applies to, not a word of the command.
      if (redirect && inWord && !quoted && !dynamic && /^\d+$/.test(word)) {
        fd = Number(word);
        word = "";
        inWord = false;
      }
      endWord();
      if (pendingHeredoc !== null) return incomplete();
      if (operator.kind === "heredoc") {
        pendingHeredoc = { stripTabs: operator.stripTabs, ...(keepInputFlow ? { inputFd: fd } : {}) };
      } else {
        tokens.push(keepInputFlow && operator.kind === "redirect" ? { ...operator, fd, operator: text, ...(text.startsWith("<") ? { inputFd: fd } : {}) }
          : keepInputFlow && text === "|" ? { kind: "separator", pipe: true } : operator);
      }
      i += text.length;
      continue;
    }
    if (dialect === "posix" && /[*?[]/.test(c)) dynamic = true;
    // Brace expansion (`a{1,2}`); a lone `{` is the grouping keyword.
    if (dialect === "posix" && c === "{" && (inWord || !/^\s?$/.test(line[i + 1] ?? ""))) {
      dynamic = true;
    }
    if (dialect === "cmd" && c === "%") dynamic = true;
    word += c;
    inWord = true;
    i += 1;
  }
  endWord();
  if (pendingHeredoc !== null) return incomplete();
  return tokens;
}

/**
 * A `$` at `at`: `$HOME` or `${HOME}` opening a word is the home
 * directory; another variable is kept as text and marks the word
 * dynamic; `$(` and any other `${` are not read (`null`); a `$` with
 * no name after it is a literal dollar.
 */
function readDollar(
  line: string,
  at: number,
  wordStart: boolean,
  home: string,
  allowComplexParameters: boolean,
): { text: string; dynamic: boolean; next: number } | null {
  const next = line[at + 1];
  if (next === "(") return null;
  if (next === "{") {
    const end = matchingClose(line, at + 2, "{", "}");
    if (end === -1) return null;
    const parameter = line.slice(at + 2, end);
    if (!allowComplexParameters && !/^[A-Za-z_]\w*(?:[%#][^{}$]*)?$/.test(parameter)) return null;
    const homeReference = wordStart && parameter === "HOME";
    return { text: homeReference ? home : line.slice(at, end + 1), dynamic: !homeReference, next: end + 1 };
  }
  const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(at + 1))?.[0];
  if (name !== undefined) {
    if (wordStart && name === "HOME") {
      return { text: home, dynamic: false, next: at + 1 + name.length };
    }
    return { text: `$${name}`, dynamic: true, next: at + 1 + name.length };
  }
  if (next !== undefined && /[0-9@*#?$!-]/.test(next)) {
    return { text: `$${next}`, dynamic: true, next: at + 2 };
  }
  return { text: "$", dynamic: false, next: at + 1 };
}

/**
 * Past the bodies of the heredocs opened on the line that just ended,
 * each up to its delimiter line (leading tabs dropped for `<<-`). A body
 * with no delimiter runs to the end, as in the shell.
 */
function skipHeredocBodies(
  line: string,
  from: number,
  heredocs: readonly { delimiter: string; stripTabs: boolean; body?: ShellWord }[],
): number {
  let i = from;
  for (const heredoc of heredocs) {
    while (i < line.length) {
      const newline = line.indexOf("\n", i);
      const end = newline === -1 ? line.length : newline;
      let text = line.slice(i, end).replace(/\r$/, "");
      if (heredoc.stripTabs) text = text.replace(/^\t+/, "");
      i = newline === -1 ? line.length : newline + 1;
      if (text === heredoc.delimiter) break;
      if (heredoc.body) heredoc.body.text += text + "\n";
    }
  }
  return i;
}
