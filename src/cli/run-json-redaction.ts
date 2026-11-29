import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";
import type { RunJsonEvent } from "./run-json-events.js";

// Quoted locations are unambiguous; bare paths use bounded word-by-word admission.
const QUOTED_PATH = /(["'])((?:[A-Za-z]:[\\/]|\\\\|\/)[^\r\n]*?)\1/g;
const LOCATION_HEAD = /https?:\/\/[^\s"'<>`]+|\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'<>`]+|(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'<>`]+|\\\\[^\s"'<>`]+|(?<![\w/])\/[^\s"'<>`]+/gi;
const PROSE_WORD = /^(?:and|then|for|in|to|with|or|but|from|as|at|by|on|of|is|are|was|were|a|an|the|please|continue|open|see|use|read|next|now|more|after|before|also|done|details)\b/;
const SYSTEM_FOLDER = /(?:^|[\\/])(?:Users|home|Program(?: Files)?|Documents)(?:[\\/]|$)/i;

function barePathEnd(input: string, start: number, end: number): number {
  const head = input.slice(start, end);
  const systemFolder = SYSTEM_FOLDER.test(head);
  let word = head;
  while (end < input.length) {
    const following = /^[ \t]([^\s"'<>`]+)/.exec(input.slice(end));
    if (!following) break; // A newline, two spaces or a quoting boundary ends the path.
    const next = following[1]!;
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(next) || PROSE_WORD.test(next)) break;
    if (/[.,;:!?…]$/.test(word) && /^\p{Ll}/u.test(next)) break;
    // A complete filename does not consume title-cased prose after it.
    const filename = word.split(/[\\/]/).at(-1) ?? word;
    const completeFile = /\.[\p{L}\p{N}]{1,12}[.,;!?…)]?$/u.test(filename);
    if (!/[\\/]/.test(next) && !(systemFolder && !completeFile && /^(?:\p{Lu}|\()/u.test(next))) break;
    end += following[0].length;
    word = next;
  }
  return end;
}

function hideHttpUserinfo(value: string, marker: string): string {
  const match = /^(https?:\/\/)([^/?#]*)/i.exec(value);
  if (!match) return value;
  const scheme = match[1]!, authority = match[2]!;
  const at = authority.lastIndexOf("@");
  if (at >= 0) return scheme + `${marker}@${authority.slice(at + 1)}` + value.slice(match[0].length);
  // Malformed, credential-shaped authorities can contain unescaped / or # in
  // their password. A numeric host port is ordinary URL syntax, not userinfo.
  const hint = /^[^:@\[\]]+:([^/?#]*)$/.exec(authority);
  if (hint && !/^\d+$/.test(hint[1]!)) {
    const query = value.indexOf("?", match[0].length);
    const lastAt = value.lastIndexOf("@", (query < 0 ? value.length : query) - 1);
    if (lastAt >= match[0].length) return scheme + `${marker}@${value.slice(lastAt + 1)}`;
  }
  return value;
}

function redactHttpUrl(value: string): string {
  return hideHttpUserinfo(value, "[redacted:credential]").replace(/^(https?:\/\/[^/?#]+)\/@fs\/[^?#]*/i, "$1/@fs/[redacted:path]")
    .replace(/([?&][^=&#]+=)([^&#]*)/g, (all, key: string, raw: string) => {
      let decoded: string;
      try { decoded = decodeURIComponent(raw); } catch { return all; }
      return /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(decoded) ? `${key}[redacted:path]` : all;
    });
}

function redactLocations(value: string): string {
  const input = value.replace(QUOTED_PATH, (_all, quote: string) => `${quote}[redacted:path]${quote}`);
  let result = "", cursor = 0;
  for (const match of input.matchAll(LOCATION_HEAD)) {
    const start = match.index;
    if (start < cursor) continue;
    let end = start + match[0].length;
    result += input.slice(cursor, start);
    if (/^https?:\/\//i.test(match[0])) result += redactHttpUrl(match[0]);
    else {
      end = barePathEnd(input, start, end);
      const path = input.slice(start, end);
      const punctuation = path.match(path.includes("(") ? /[.,;:!?…\]\}]+$/ : /[.,;:!?…\)\]\}]+$/)?.[0] ?? "";
      result += `[redacted:path]${punctuation}`;
    }
    cursor = end;
  }
  return result + input.slice(cursor);
}

// start.cwd: home and descendants use ~ (forward slashes); other locations
// expose only the final folder name. Never expose an absolute parent path.
function publicCwd(cwd: string): string {
  const paths = win32.isAbsolute(cwd) && !posix.isAbsolute(cwd) ? win32 : posix;
  const home = homedir();
  if (home === paths.parse(home).root) return paths.basename(cwd) || "[redacted:path]";
  const relative = paths.relative(home, cwd);
  if (relative === "") return "~";
  if (!paths.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${paths.sep}`)) {
    return `~/${relative.replace(/\\/g, "/")}`;
  }
  return paths.basename(cwd) || "[redacted:path]";
}
const SECRET_FIELD = /api.?key|password|authorization|cookie|secret|^owner$|token$/i;

export function redactRunJsonEvent(event: RunJsonEvent, known: readonly KnownSecret[]): RunJsonEvent {
  const active = new Set<object>();
  const text = (value: string): string => redactLocations(maskSecrets(value.replace(/https?:\/\/[^\s"'<>`]+/gi,
    url => hideHttpUserinfo(url, "[redacted]")), known));
  const walk = (value: unknown, depth: number): unknown => {
    if (typeof value === "string") return text(value);
    if (value === null || typeof value !== "object") return value;
    if (depth > 16 || active.has(value)) return "[redacted:structure]";
    active.add(value);
    try {
      if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1));
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [
        text(key), SECRET_FIELD.test(key) ? "[redacted:credential]"
          : depth === 0 && event.type === "start" && key === "cwd" && typeof item === "string"
            ? maskSecrets(publicCwd(item), known) : walk(item, depth + 1),
      ]));
    } finally { active.delete(value); }
  };
  return walk(event, 0) as RunJsonEvent;
}
