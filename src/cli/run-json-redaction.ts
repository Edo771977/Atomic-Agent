import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";
import type { RunJsonEvent } from "./run-json-events.js";

// URLs are matched first so their slashes and drive-like suffixes stay intact.
// Unquoted paths stop at whitespace; sentence punctuation is kept outside the mask.
const PUBLIC_LOCATION = /https?:\/\/[^\s"'<>]+|(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'<>]+|\\\\[^\s"'<>]+|(?<![\w:/])\/[^\s"'<>]+/gi;

function redactLocations(value: string): string {
  return value.replace(PUBLIC_LOCATION, (match) => {
    if (/^https?:\/\//i.test(match)) {
      return match.replace(/^(https?:\/\/)[^/\s@]+@/i, "$1[redacted:credential]@");
    }
    const punctuation = match.match(/[.,;:!?…\)\]\}]+$/)?.[0] ?? "";
    return `[redacted:path]${punctuation}`;
  });
}

// start.cwd: home and descendants use ~ (forward slashes); other locations
// expose only the final folder name. Never expose an absolute parent path.
function publicCwd(cwd: string): string {
  const paths = win32.isAbsolute(cwd) && !posix.isAbsolute(cwd) ? win32 : posix;
  const home = homedir();
  const relative = paths.relative(home, cwd);
  if (relative === "") return "~";
  if (!paths.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${paths.sep}`)) {
    return `~/${relative.replace(/\\/g, "/")}`;
  }
  return paths.basename(cwd) || "[redacted:path]";
}
const SECRET_FIELD = /api.?key|password|authorization|cookie|secret|^owner$|(?:^|_)token$/i;

export function redactRunJsonEvent(event: RunJsonEvent, known: readonly KnownSecret[]): RunJsonEvent {
  const active = new Set<object>();
  const text = (value: string): string => redactLocations(maskSecrets(value, known));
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
