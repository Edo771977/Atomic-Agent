import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync, type Stats } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { canonical } from "../tools/read-scope/scratch-paths.js";
import { markUntrustedResult } from "../tools/untrusted-tool-output.js";
import { neutraliseControlMarkers } from "../tools/control-marker-guard.js";
import type { CompressedToolResult } from "../compressor/result-compressor.js";
import { parseMentionKind } from "./mention-kinds.js";
import { createMentionFileIndex, type MentionFileIndex } from "./file-index.js";
import { appendMentionBlock, typedUserWords, type MentionedFile } from "./mention-block.js";

export interface ScopedMentionOptions {
  /** Private host capabilities, recomputed per read; no caller payload selects these. */
  roots(): readonly string[];
  protectedFiles(): readonly string[];
  protectedFolders(): readonly string[];
  mask(text: string): string;
  onRead(path: string, canonicalPath?: string): void;
  onUntrusted(): void;
  offline(): boolean;
  /** The fork's fully decorated registry only. No raw exec/fetch fallback. */
  dispatch?(tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<CompressedToolResult>;
  limits?: { entries: number; entryBytes: number; totalBytes: number };
}
const SOURCE_BYTES = 1024 * 1024;
const DEFAULT_LIMITS = { entries: 8, entryBytes: 32 * 1024, totalBytes: 96 * 1024 };
const unavailable = () => new Error("mention unavailable");
const fold = (path: string) => process.platform === "win32" || process.platform === "darwin" ? path.toLowerCase() : path;
const inside = (root: string, path: string): boolean => {
  const rel = relative(fold(root), fold(path));
  return rel === "" || !rel.startsWith("..") && !isAbsolute(rel);
};
const same = (a: Stats, b: Stats) =>
  a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;

/** Host-only bounded expansion. Unknown or refused inputs never fall back to another reader. */
export function createScopedMentions(options: ScopedMentionOptions) {
  const limits = options.limits ?? DEFAULT_LIMITS;
  if (![limits.entries, limits.entryBytes, limits.totalBytes].every(Number.isSafeInteger) ||
      limits.entries < 1 || limits.entries > 8 || limits.entryBytes < 512 || limits.entryBytes > DEFAULT_LIMITS.entryBytes ||
      limits.totalBytes < limits.entryBytes || limits.totalBytes > DEFAULT_LIMITS.totalBytes) throw unavailable();

  function admitted(path: string): string {
    const written = resolve(path), real = canonical(written);
    if (!options.roots().some(root => (inside(resolve(root), written) || inside(canonical(resolve(root)), written)) && inside(canonical(resolve(root)), real))) throw unavailable();
    if (options.protectedFiles().some(file => file.endsWith("/") || file.at(-1)?.charCodeAt(0) === 92
      ? inside(canonical(resolve(file)), real) : fold(canonical(resolve(file))) === fold(real)) ||
        options.protectedFolders().some(folder => inside(canonical(resolve(folder)), real))) throw unavailable();
    return real;
  }
  function local(path: string, signal: AbortSignal): { text: string; path: string } | null {
    if (signal.aborted) throw unavailable();
    const real = admitted(path);
    let before: Stats;
    try { before = lstatSync(real); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw unavailable();
    }
    if (before.isDirectory()) return { text: list(real, signal), path: real };
    if (!before.isFile() || before.nlink !== 1 || before.size > SOURCE_BYTES) throw unavailable();
    options.onRead(path, real);
    if (signal.aborted) throw unavailable();
    const fd = openSync(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = fstatSync(fd);
      if (!opened.isFile() || !same(before, opened)) throw unavailable();
      const bytes = Buffer.alloc(before.size + 1);
      let used = 0;
      while (used < bytes.length) {
        const n = readSync(fd, bytes, used, bytes.length - used, null);
        if (!n) break;
        used += n;
      }
      if (used !== before.size || !same(opened, fstatSync(fd)) || !same(opened, lstatSync(real)) ||
          admitted(path) !== real || realpathSync.native(path) !== real || signal.aborted || bytes.subarray(0, used).includes(0)) throw unavailable();
      return { text: options.mask(bytes.subarray(0, used).toString("utf8")), path: real };
    } finally { closeSync(fd); }
  }
  function list(root: string, signal: AbortSignal): string {
    const queue = [{ dir: root, depth: 0 }], files: string[] = [];
    let visited = 0;
    while (queue.length && files.length < 200 && visited < 2000) {
      if (signal.aborted) throw unavailable();
      const { dir, depth } = queue.shift()!;
      admitted(dir); options.onRead(dir);
      const handle = opendirSync(dir);
      try {
        for (let entry = handle.readSync(); entry && visited++ < 2000; entry = handle.readSync()) {
          if (entry.isSymbolicLink() || /^(?:\.git|node_modules|\.venv|dist|build|coverage)$/.test(entry.name)) continue;
          const path = join(dir, entry.name);
          try {
            admitted(path);
            if (entry.isDirectory() && depth < 8) queue.push({ dir: path, depth: depth + 1 });
            else if (entry.isFile()) files.push(relative(root, path));
          } catch { /* protected/out-of-scope paths are never listed */ }
          if (files.length >= 200) break;
        }
      } finally { handle.closeSync(); }
    }
    return options.mask(files.sort().join("\n") + (queue.length || files.length >= 200 || visited >= 2000 ? "\n[listing bounded]" : ""));
  }
  return Object.freeze({
    async inventory(workingDir: string, signal: AbortSignal, index: MentionFileIndex = createMentionFileIndex()): Promise<string[]> {
      try {
        const root = admitted(resolve(workingDir));
        const names = await index.list(root);
        admitted(workingDir);
        const files = new Set<string>();
        const folders = options.protectedFolders().map(path => canonical(resolve(path)));
        for (const path of options.protectedFiles()) {
          if (/[\\\\/]$/.test(path)) folders.push(canonical(resolve(path)));
          else files.add(fold(canonical(resolve(path))));
        }
        const visible: string[] = [];
        let batch: string[] = [];
        for (let n = 0; n < names.length; n++) {
          if (n % 256 === 0) {
            if (batch.length) visible.push(...options.mask(batch.join("\n")).split("\n"));
            batch = [];
            await new Promise<void>(done => setImmediate(done));
          }
          if (signal.aborted) return [];
          const name = names[n]!;
          const path = resolve(root, name);
          if (!isAbsolute(name) && inside(root, path) && !files.has(fold(path)) &&
              !folders.some(folder => inside(folder, path))) batch.push(name);
        }
        if (batch.length) visible.push(...options.mask(batch.join("\n")).split("\n"));
        return visible;
      } catch { return []; }
    },
    async expand(text: string, workingDir: string, signal: AbortSignal): Promise<string> {
      text = typedUserWords(text);
      if (signal.aborted || text.length > 65536) return text;
      const tokens = [...text.matchAll(/(^|[\s([{"'`])@([^\s]+)/g)].slice(0, 32).map(match => match[2]!).filter(token => token.length <= 512);
      const files: MentionedFile[] = [], seen = new Set<string>();
      let budget = limits.totalBytes;
      for (const raw of tokens) {
        if (files.length >= limits.entries || budget < 512 || signal.aborted) break;
        const token = raw.replace(/[.,;:!?)\]}"'`]+$/, "");
        if (!token || seen.has(token)) continue;
        seen.add(token);
        const shown = neutraliseControlMarkers(options.mask(token)).replace(/[\u0000-\u001f]/g, "");
        try {
          // A real local file takes precedence, including a refused reserved-name file.
          let got = /^https?:\/\//i.test(token) ? null : local(resolve(workingDir, token), signal);
          const kind = got === null ? parseMentionKind(token) : null;
          if (kind?.kind === "range") {
            got = local(resolve(workingDir, kind.path), signal);
            if (got) got.text = got.text.split("\n").slice(kind.start - 1, kind.end).join("\n");
          } else if (kind?.kind === "diff" || kind?.kind === "git" || kind?.kind === "url") {
            if (!options.dispatch || kind.kind === "url" && options.offline()) throw unavailable();
            const tool = kind.kind === "diff" ? "os.git.diff" : kind.kind === "git" ? "os.git.log" : "os.web.fetch";
            const args = kind.kind === "diff" ? { revisionRange: "HEAD", paths: ["."] }
              : kind.kind === "git" ? { limit: kind.count, path: "." } : { url: kind.url, maxChars: SOURCE_BYTES };
            const result = await options.dispatch(tool, args, signal);
            if (result.status !== "ok" || result.truncated || result.fullOutputTruncated || result.details?.truncated === true || signal.aborted) throw unavailable();
            got = { text: options.mask(result.fullOutput ?? result.summary), path: "" };
          }
          if (!got) continue;
          options.onUntrusted();
          if (signal.aborted) throw unavailable();
          const framed = markUntrustedResult({ tool: "mention", status: "ok", summary: got.text, details: {}, truncated: false }, "a user-mentioned source",
            { maxBytes: Math.min(limits.entryBytes, budget), maxChars: Math.min(limits.entryBytes, budget) });
          budget -= Buffer.byteLength(framed.summary);
          files.push({ path: shown, bytes: Buffer.byteLength(got.text), content: framed.summary,
            ...(framed.truncated ? { truncatedTo: Buffer.byteLength(framed.summary) } : {}) });
        } catch { files.push({ path: shown, bytes: 0, content: "", skipped: "mention unavailable" }); }
      }
      return appendMentionBlock(text, files);
    },
  });
}
