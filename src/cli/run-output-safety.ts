/** Run-scoped output projection. None of these inventories grants read authority. */
import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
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

const escaped = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function createRunOutputSafety(options: { workingDir: string; knownSecrets: () => readonly KnownSecret[]; onWarning?: (message: string) => void }) {
  const root = resolve(options.workingDir), names = new Set<string>(), warned = new Set<string>();
  let available = true, dirty = false, matcher: RegExp | null = null;
  const warn = (message: string): void => { if (!warned.has(message)) { warned.add(message); options.onWarning?.(message); } };
  const add = (value: string): void => {
    if (value && !names.has(value)) { names.add(value); dirty = true; }
  };
  // Only host-selected protected inputs enter this inventory. Model tool arguments
  // and ordinary workspace paths never become protected merely by being touched.
  const genericFileNames = new Set(["readme.md", "package.json", "package-lock.json", "tsconfig.json", "jsconfig.json", "config.json", "settings.json", "index.ts", "index.js", "app.ts", "app.js"]);
  const notePaths = (paths: readonly string[]): void => {
    for (const raw of paths) {
      try {
        if (!raw) continue;
        if (raw.includes(String.fromCharCode(0))) { warn("Invalid protected path spelling omitted from JSON masking."); continue; }
        let input = raw;
        if (/^file:/i.test(input)) input = fileURLToPath(input);
        if (/^~[\\/]/.test(input)) input = resolve(homedir(), input.slice(2));
        let path = resolve(root, input);
        if (isInside(root, path) || (process.platform === "win32" && /^[A-Za-z]:[\\/]/.test(path))) {
          try {
            const canonical = realpathSync.native(path);
            if (isInside(root, canonical)) path = canonical;
          } catch { /* Missing input still has a protected spelling. */ }
        }
        let directory = /[\\/]$/.test(raw);
        if (!directory) { try { directory = statSync(path).isDirectory(); } catch { /* Known directory entries carry a trailing separator. */ } }
        const forms = directory
          ? [path, pathToFileURL(path).href]
          : [raw, input, path, relative(root, path), pathToFileURL(path).href];
        const fromHome = relative(homedir(), path);
        if (fromHome && isInside(homedir(), path)) forms.push("~/" + fromHome.replaceAll("\\", "/"));
        for (const form of forms) {
          add(form); add(form.replaceAll("\\", "/")); add(form.replaceAll("/", "\\")); add(encodeURIComponent(form));
        }
        const name = basename(path);
        if (!directory && name.includes(".") && !genericFileNames.has(name.toLowerCase())) {
          add(name); add(encodeURIComponent(name));
        }
      } catch { warn("Unsupported protected path spelling omitted from JSON masking."); }
    }
  };
  const maskPaths = (text: string): string => {
    if (dirty) {
      // Compile once per inventory revision, not once per name per string.
      const alternatives = [...names].sort((a,b) => b.length-a.length).map(escaped).join("|");
      matcher = alternatives ? new RegExp(
        String.raw`(?<![\p{L}\p{N}_])(?:${alternatives})(?![\p{L}\p{N}_])`,
        process.platform === "win32" || process.platform === "darwin" ? "giu" : "gu") : null;
      dirty = false;
    }
    return matcher ? text.replace(matcher, "[redacted:path]") : text;
  };
  return {
    get available() { return available; }, notePaths,
    project(event: RunJsonEvent): RunJsonEvent {
      const closed = (): RunJsonEvent => ({ type: event.type === "result" ? "result" : "error", isError: true, result: null, error: "Run JSON output unavailable." });
      try {
        const redacted = redactRunJsonEvent(event, options.knownSecrets());
        const walk = (value: unknown): unknown => {
          if (typeof value === "string") {
            if (value === "[redacted:structure]") warn("Deep or cyclic JSON event structure was abbreviated.");
            return maskPaths(value);
          }
          if (Array.isArray(value)) return value.map(walk);
          if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key,v]) => [maskPaths(key),walk(v)]));
          return value;
        };
        return walk(redacted) as RunJsonEvent;
      } catch { available = false; return closed(); }
    },
  };
}
