import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";
import type { RunJsonEvent } from "./run-json-events.js";

// Quoted locations include spaces. Bare continuations count only when the next
// word contains another path separator, so ordinary prose remains outside.
const QUOTED_PATH = /(["'])((?:[A-Za-z]:[\\/]|\\\\|\/)[^\r\n]*?)\1/g;
const PUBLIC_LOCATION = /https?:\/\/[^\s"'<>`]+|\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'<>`]+(?:[ \t]+(?![A-Za-z][A-Za-z0-9+.-]*:\/\/)(?=[^\s"'<>`]*[\\/])[^\s"'<>`]+)*|(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'<>`]+(?:[ \t]+(?![A-Za-z][A-Za-z0-9+.-]*:\/\/)(?=[^\s"'<>`]*[\\/])[^\s"'<>`]+)*|\\\\[^\s"'<>`]+(?:[ \t]+(?![A-Za-z][A-Za-z0-9+.-]*:\/\/)(?=[^\s"'<>`]*[\\/])[^\s"'<>`]+)*|(?<![\w/])\/[^\s"'<>`]+(?:[ \t]+(?![A-Za-z][A-Za-z0-9+.-]*:\/\/)(?=[^\s"'<>`]*[\\/])[^\s"'<>`]+)*/gi;

function hideHttpUserinfo(value: string, marker: string): string {
  // Authority ends before the path/query/fragment; userinfo ends at its LAST @.
  return value.replace(/^(https?:\/\/)([^/?#]*)/i, (_all, scheme: string, authority: string) => {
    const at = authority.lastIndexOf("@");
    return scheme + (at < 0 ? authority : `${marker}@${authority.slice(at + 1)}`);
  });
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
  return value.replace(QUOTED_PATH, (_all, quote: string) => `${quote}[redacted:path]${quote}`)
    .replace(PUBLIC_LOCATION, match => {
      if (/^https?:\/\//i.test(match)) return redactHttpUrl(match);
      const punctuation = match.match(/[.,;:!?…\)\]\}]+$/)?.[0] ?? "";
      return `[redacted:path]${punctuation}`;
    });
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
