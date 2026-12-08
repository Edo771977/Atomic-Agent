/** Host-only #1905 slice 2. No registration, write method or prompt surface. */
import { realpathSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isInside } from "../../../../approval/fanout-scope.js";
import type { ReadTargetCheck } from "../../../read-scope/confine-reads.js";
import type { ToolContext } from "../../../tool-registry.js";

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_HITS = 2000;
type RecordValue = Record<string, unknown>;
type Range = { start: { line: number; character: number }; end: { line: number; character: number } };
type Hit = { uri: string; range: Range; name?: string };
export type LspReadAnswer = { kind: "hits"; hits: Hit[] } | { kind: "hover"; text: string | null };
export interface LspReadTransport {
  /** Synchronization is a server notification; never a filesystem write. */
  sync(path: string, languageId: string, text: string): void;
  request(method: string, params: unknown, timeoutMs: number): Promise<unknown>;
}
export interface LspReadDependencies {
  /** Must be backed by the isolated lifecycle, not the legacy diagnostics launcher. */
  readonly transport: LspReadTransport;
  /** Required live dispatch check, including the host's read/secret policy. */
  readonly checkRead: ReadTargetCheck;
  /** Exact files or directory roots the host forbids sending to this server. */
  readonly protectedInputs: () => readonly string[];
  /** Current session/worker roots, including only grants owned by that session. */
  readonly readRoots: (ctx: ToolContext) => readonly string[];
}
const record = (v: unknown): RecordValue | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as RecordValue : null;
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : v == null ? [] : [v];
const refused = () => new Error("LSP read target refused.");
const cancel = (ctx: ToolContext): void => { if (ctx.signal.aborted) throw new Error("LSP read cancelled."); };
function nativePath(uri: string): string {
  if (uri.length > 32768 || /[\x00-\x20]/.test(uri)) throw refused();
  const parsed = new URL(uri);
  if (parsed.protocol !== "file:" || /[?#]/.test(parsed.href)) throw refused();
  const path = fileURLToPath(parsed);
  // Alternate streams do not identify an independently protected file.
  if (process.platform === "win32" && path.slice(2).includes(":")) throw refused();
  return realpathSync.native(path);
}
function canonicalProtectedPath(path: string): string {
  if (!isAbsolute(path)) throw refused();
  let parent = path;
  const missing: string[] = [];
  for (;;) {
    try { return join(realpathSync.native(parent), ...missing); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const next = dirname(parent); if (next === parent) throw error;
      missing.unshift(basename(parent)); parent = next;
    }
  }
}
function rangeOf(v: unknown): Range | null {
  const r = record(v), start = record(r?.start), end = record(r?.end);
  if (![start?.line, start?.character, end?.line, end?.character].every(n => Number.isSafeInteger(n) && (n as number) >= 0)) return null;
  return { start: { line: start!.line as number, character: start!.character as number }, end: { line: end!.line as number, character: end!.character as number } };
}

export function createLspReadDispatch(deps: LspReadDependencies) {
  // Required capabilities have no permissive defaults, even for an embedder.
  if (typeof deps.checkRead !== "function" || typeof deps.protectedInputs !== "function" || typeof deps.readRoots !== "function") throw refused();
  return async (raw: RecordValue, ctx: ToolContext): Promise<LspReadAnswer> => {
    cancel(ctx);
    const action = raw.action;
    if (!["definition", "references", "hover", "symbols"].includes(String(action))) throw new Error("Unsupported LSP read operation.");
    if (typeof raw.uri !== "string" || typeof raw.languageId !== "string" || raw.languageId.length > 64 ||
      ![raw.line, raw.character].every(n => Number.isSafeInteger(n) && (n as number) >= 0)) throw refused();
    const admit = async (value: string): Promise<string> => {
      cancel(ctx);
      try {
        const path = nativePath(value);
        const roots = deps.readRoots(ctx).map(p => realpathSync.native(p));
        if (!roots.some(root => isInside(root, path))) throw refused();
        // Missing protected files keep their canonical future identity without
        // blocking unrelated reads. Permission/metadata errors remain refusals.
        if (deps.protectedInputs().some(p => isInside(canonicalProtectedPath(p), path))) throw refused();
        if (await deps.checkRead("os.code.lsp", { path }, ctx, "os.fs.read") !== null) throw refused();
        cancel(ctx);
        // Detect retargeting while the host was waiting for an ordinary read decision.
        if (nativePath(value) !== path) throw refused();
        const currentRoots = deps.readRoots(ctx).map(p => realpathSync.native(p));
        if (!currentRoots.some(root => isInside(root, path)) || deps.protectedInputs().some(p => isInside(canonicalProtectedPath(p), path))) throw refused();
        return path;
      } catch { cancel(ctx); throw refused(); }
    };
    const source = await admit(raw.uri);
    const sourceUri = pathToFileURL(source).href;
    const handle = await open(source, "r");
    let text: string;
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > MAX_SOURCE_BYTES) throw refused();
      // Recheck the real destination after opening; read from this descriptor only.
      if (await admit(sourceUri) !== source) throw refused();
      const current = statSync(source);
      if (current.dev !== info.dev || current.ino !== info.ino) throw refused();
      const bytes = Buffer.alloc(MAX_SOURCE_BYTES + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead > MAX_SOURCE_BYTES) throw refused();
      text = bytes.subarray(0, bytesRead).toString("utf8");
    } finally { await handle.close(); }
    await admit(sourceUri);
    cancel(ctx);
    const textDocument = { uri: sourceUri };
    const position = { line: raw.line, character: raw.character };
    const method = action === "symbols" ? "textDocument/documentSymbol" : `textDocument/${action}`;
    const params = action === "symbols" ? { textDocument } : { textDocument, position,
      ...(action === "references" ? { context: { includeDeclaration: true } } : {}) };
    let answer: unknown;
    try {
      deps.transport.sync(source, raw.languageId, text);
      answer = await deps.transport.request(method, params, 20_000);
    } catch { cancel(ctx); throw new Error("LSP read request failed."); }
    cancel(ctx);
    const safeText = async (value: string): Promise<string | null> => {
      if (value.length > 32768) return null;
      // URI-bearing prose is admitted as a whole; no foreign URI survives clipping.
      let out = "", offset = 0;
      for (const match of value.matchAll(/(?:file:|[a-z][a-z0-9+.-]*:\/\/)[^\s<>"'`\])}]+/gi)) {
        try {
          const path = await admit(match[0]);
          out += value.slice(offset, match.index) + pathToFileURL(path).href;
          offset = match.index + match[0].length;
        } catch { cancel(ctx); return null; }
      }
      return out + value.slice(offset);
    };
    if (action === "hover") {
      // Even URI-less hover text belongs to the source whose scope may have changed.
      try { await admit(sourceUri); } catch { cancel(ctx); return { kind: "hover", text: null }; }
      const parts: string[] = [];
      for (const part of list(record(answer)?.contents).slice(0, 100)) {
        const value = typeof part === "string" ? part : record(part)?.value;
        if (typeof value !== "string") continue;
        const safe = await safeText(value);
        if (safe !== null) parts.push(safe);
      }
      return { kind: "hover", text: parts.length ? parts.join("\n\n") : null };
    }
    const hits: Hit[] = [];
    let visited = 0;
    const walk = async (items: unknown[], depth: number): Promise<void> => {
      for (const item of items) {
        if (++visited > MAX_HITS) return;
        const r = record(item); if (!r) continue;
        const location = action === "symbols" ? record(r.location) ?? r : r;
        const value = location.targetUri ?? location.uri ?? (action === "symbols" ? sourceUri : null);
        const range = rangeOf(location.targetSelectionRange ?? location.targetRange ?? location.selectionRange ?? location.range);
        if (typeof value !== "string" || range === null) continue;
        let path: string;
        try { path = await admit(value); } catch { cancel(ctx); continue; }
        const name = action === "symbols" && typeof r.name === "string" ? await safeText(r.name) : undefined;
        if (name === null) continue;
        hits.push({ uri: pathToFileURL(path).href, range, ...(name === undefined ? {} : { name }) });
        if (action === "symbols" && depth < 3 && Array.isArray(r.children)) await walk(r.children, depth + 1);
      }
    };
    await walk(list(answer), 0);
    cancel(ctx);
    return { kind: "hits", hits };
  };
}
