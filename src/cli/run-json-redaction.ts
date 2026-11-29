import { maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";
import type { RunJsonEvent } from "./run-json-events.js";

// JSON output is a public projection: absolute file paths are unnecessary
// execution details and can name credential files. Mask before serialization.
const ABSOLUTE_PATH = /[A-Za-z]:[\\/][^\r\n"'<>]*|\\\\[^\s"'<>]+|(?<![\w:/])\/(?:[^\s"'<>]+)(?:\s+[^\s"'<>]+)?/g;
const SECRET_FIELD = /api.?key|password|authorization|cookie|secret|^owner$|(?:^|_)token$/i;

export function redactRunJsonEvent(event: RunJsonEvent, known: readonly KnownSecret[]): RunJsonEvent {
  const active = new Set<object>();
  const text = (value: string): string => maskSecrets(value, known).replace(ABSOLUTE_PATH, "[redacted:path]");
  const walk = (value: unknown, depth: number): unknown => {
    if (typeof value === "string") return text(value);
    if (value === null || typeof value !== "object") return value;
    if (depth > 16 || active.has(value)) return "[redacted:structure]";
    active.add(value);
    try {
      if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1));
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [
        text(key), SECRET_FIELD.test(key) ? "[redacted:credential]" : walk(item, depth + 1),
      ]));
    } finally { active.delete(value); }
  };
  return walk(event, 0) as RunJsonEvent;
}
