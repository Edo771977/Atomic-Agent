/** Run-scoped output projection. None of these inventories grants read authority. */
import { realpathSync } from "node:fs";
import { basename, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isInside } from "../approval/fanout-scope.js";
import type { KnownSecret } from "../error-reporting/secret-detector.js";
import { redactRunJsonEvent } from "./run-json-redaction.js";
import type { RunJsonEvent } from "./run-json-events.js";

export function createRunTokenAccounting() {
  let promptTokens = 0, completionTokens = 0, reportedTurns = 0, unreportedTurns = 0, overflow = false;
  return {
    add(usage: { promptTokens: number; completionTokens: number } | undefined): void {
      if (!usage || ![usage.promptTokens, usage.completionTokens].every(n => Number.isSafeInteger(n) && n >= 0)) { unreportedTurns++; return; }
      reportedTurns++;
      if (!Number.isSafeInteger(promptTokens + usage.promptTokens) || !Number.isSafeInteger(completionTokens + usage.completionTokens)) overflow = true;
      else { promptTokens += usage.promptTokens; completionTokens += usage.completionTokens; }
    },
    snapshot() {
      if (!reportedTurns && !unreportedTurns) return null;
      const known = reportedTurns > 0 && !overflow;
      return { promptTokens: known ? promptTokens : null, completionTokens: known ? completionTokens : null,
        reportedTurns, unreportedTurns, complete: unreportedTurns === 0 && !overflow };
    },
  };
}
const INPUT_FIELD = /^(?:path|paths|file|files|input|inputs|inputFiles|source|sources|uri|cwd|workingDir|attachments)$/i;
const escaped = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function createRunOutputSafety(options: { workingDir: string; knownSecrets: () => readonly KnownSecret[] }) {
  const root = resolve(options.workingDir), names = new Set<string>();
  let available = true;
  const add = (value: string): void => {
    if (!value || value.length > 32768 || value.includes("\0")) { if (value) available = false; return; }
    names.add(value);
    if (names.size > 16384) available = false;
  };
  const notePaths = (paths: readonly string[]): void => {
    if (paths.length > 2048) { available = false; return; }
    for (const raw of paths) {
      try {
        let input = raw;
        if (/^file:/i.test(input)) input = fileURLToPath(input);
        let path = resolve(root, input);
        // Local drive aliases may use 8.3 even when the lexical root is long.
        // Direct foreign/UNC paths trigger no canonical metadata probe.
        if (isInside(root, path) || (process.platform === "win32" && /^[A-Za-z]:[\\/]/.test(path))) {
          try {
            const canonical = realpathSync.native(path);
            if (isInside(root, canonical)) path = canonical;
          } catch { /* Missing input still has a protected spelling. */ }
        }
        for (const form of [raw, input, path, relative(root, path), pathToFileURL(path).href]) {
          add(form); add(form.replaceAll("\\", "/")); add(form.replaceAll("/", "\\")); add(encodeURIComponent(form));
        }
        const name = basename(path);
        if (name.includes(".")) { add(name); add(encodeURIComponent(name)); }
      } catch { available = false; }
    }
  };
  const noteEvent = (event: unknown): void => {
    const active = new Set<object>(); let nodes = 0;
    const walk = (value: unknown, selected: boolean, depth: number): void => {
      if (++nodes > 10000 || depth > 16) { available = false; return; }
      if (typeof value === "string") { if (selected) notePaths([value]); return; }
      if (value === null || typeof value !== "object") return;
      if (active.has(value)) return;
      active.add(value);
      if (Array.isArray(value)) for (const item of value) walk(item, selected, depth + 1);
      else for (const [key, item] of Object.entries(value)) walk(item, INPUT_FIELD.test(key), depth + 1);
      active.delete(value);
    };
    walk(event, false, 0);
  };
  const maskPaths = (text: string): string => {
    const sorted = [...names].sort((a,b) => b.length-a.length);
    for (const name of sorted) {
      text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped(name)}(?![\\p{L}\\p{N}_])`, process.platform === "win32" ? "giu" : "gu"), "[redacted:path]");
    }
    return text;
  };
  return {
    get available() { return available; }, notePaths, noteEvent,
    project(event: RunJsonEvent): RunJsonEvent {
      const closed = (): RunJsonEvent => ({ type: event.type === "result" ? "result" : "error", isError: true, result: null, error: "Run JSON output unavailable." });
      noteEvent(event);
      if (!available) return closed();
      try {
        const redacted = redactRunJsonEvent(event, options.knownSecrets());
        const walk = (value: unknown): unknown => {
          if (typeof value === "string") return maskPaths(value);
          if (Array.isArray(value)) return value.map(walk);
          if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key,v]) => [maskPaths(key),walk(v)]));
          return value;
        };
        return walk(redacted) as RunJsonEvent;
      } catch { available = false; return closed(); }
    },
  };
}
