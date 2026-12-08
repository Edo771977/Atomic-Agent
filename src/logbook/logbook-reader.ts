import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, type Stats } from "node:fs";
import { join, resolve } from "node:path";
import { ownerOnlyPath } from "../sandbox/tool-runner-registry.js";
import { markUntrustedResult } from "../tools/untrusted-tool-output.js";

import { LOGBOOK_DIR } from "./logbook-settings.js";

export interface LogbookReadOptions {
  stateDir: string;
  /** Private host capabilities; never selected by a tool or HTTP payload. */
  memoryDisabled(): boolean;
  canRead(path: string): boolean;
  mask(text: string): string;
  onUntrusted(): void;
  /** Host-only fixture seam; default checks actual POSIX owner/mode or Windows ACL. */
  permissions?: (path: string, directory: boolean) => boolean;
}
const MAX_DAY_BYTES = 1024 * 1024;
const MAX_ENTRIES = 1000;
const MAX_ENTRY_BYTES = 4096;
const unavailable = () => ({ status: "unavailable" as const, output: "Logbook unavailable." });
const equal = (a: Stats, b: Stats) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const fold = (path: string) => process.platform === "win32" ? path.toLowerCase() : path;

/** Read-only adaptation of upstream day files. No directory creation, capture, writer or cloud query. */
export function createLogbookReader(options: LogbookReadOptions) {
  function canonicalState(): string | undefined {
    try {
      const configured = resolve(options.stateDir);
      const before = lstatSync(configured);
      if (!before.isDirectory() || before.isSymbolicLink()) return;
      const canonical = realpathSync.native(configured);
      if (equal(before, lstatSync(canonical))) return canonical;
    } catch { /* Missing or unverifiable state remains unavailable. */ }
  }
  const permissions = options.permissions ?? ownerOnlyPath;
  const privatePath = (path: string, directory: boolean): Stats => {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) ||
        fold(realpathSync.native(path)) !== fold(path) || !permissions(path, directory)) throw Error("unavailable");
    return stat;
  };
  return Object.freeze({
    readDay(day: string, signal?: AbortSignal): { status: "ok" | "unavailable"; output: string } {
      try {
        // Disabled memory and scope refuse before filesystem observation or ACL subprocesses.
        if (options.memoryDisabled() !== false || signal?.aborted || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return unavailable();
        const date = new Date(day + "T00:00:00Z");
        if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return unavailable();
        const state = canonicalState();
        if (!state) return unavailable();
        const dir = join(state, LOGBOOK_DIR);
        const file = join(dir, day + ".jsonl");
        if (options.canRead(file) !== true) return unavailable();
        const stateBefore = privatePath(state, true), dirBefore = privatePath(dir, true), before = privatePath(file, false);
        if (before.size > MAX_DAY_BYTES) return unavailable();
        const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        let body: string;
        try {
          const opened = fstatSync(fd);
          if (!equal(before, opened) || !opened.isFile()) return unavailable();
          const bytes = Buffer.alloc(before.size + 1);
          let used = 0;
          while (used < bytes.length) {
            const read = readSync(fd, bytes, used, bytes.length - used, null);
            if (!read) break;
            used += read;
          }
          if (used !== before.size || !equal(opened, fstatSync(fd)) || !equal(opened, privatePath(file, false)) ||
              !equal(stateBefore, privatePath(state, true)) || !equal(dirBefore, privatePath(dir, true))) return unavailable();
          body = bytes.subarray(0, used).toString("utf8");
        } finally { closeSync(fd); }
        const lines = body.split("\n").filter(line => line.trim());
        if (lines.length > MAX_ENTRIES) return unavailable();
        const entries: string[] = [];
        for (const line of lines) {
          const record: unknown = JSON.parse(line);
          if (!record || typeof record !== "object" || Array.isArray(record)) return unavailable();
          const e = record as Record<string, unknown>;
          if (typeof e.at !== "string" || !Number.isFinite(Date.parse(e.at)) || typeof e.text !== "string" ||
              Buffer.byteLength(e.text) > MAX_ENTRY_BYTES ||
              ![e.app, e.bundleId].every(value => value === null || typeof value === "string" && value.length <= 200)) return unavailable();
          entries.push(`${e.at} ${e.app ?? ""} ${e.bundleId ?? ""}\n${e.text}`);
        }
        // Mask the complete admitted records before the bounded projection and nonce frame.
        const masked = options.mask(entries.join("\n\n"));
        if (options.memoryDisabled() !== false || options.canRead(file) !== true || signal?.aborted) return unavailable();
        options.onUntrusted();
        const framed = markUntrustedResult({ tool: "logbook.read", status: "ok", summary: masked, details: {}, truncated: false },
          "local logbook notes", { maxBytes: 16000, maxChars: 16000 });
        if (options.memoryDisabled() !== false || options.canRead(file) !== true || signal?.aborted) return unavailable();
        return { status: "ok", output: framed.summary };
      } catch { return unavailable(); }
    },
  });
}
