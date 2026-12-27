/** Host-only #1905 slice 2. No registration, write method or prompt surface. */
import { lstatSync, readdirSync, realpathSync, statSync, type BigIntStats } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isInside } from "../../../../approval/fanout-scope.js";
import type { ReadTargetCheck } from "../../../read-scope/confine-reads.js";
import type { ToolContext } from "../../../tool-registry.js";
import { createLspTextBudget, maskLspText } from "./lsp-safe-text.js";

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_HITS = 2000;
const MAX_OUTPUT_BYTES = 65536;
type RecordValue = Record<string, unknown>;
type Range = { start: { line: number; character: number }; end: { line: number; character: number } };
type Hit = { uri: string; range: Range; name?: string };
type Diagnostic = { range: Range; severity?: number; message: string };
export type LspReadAnswer = ({ kind: "hits"; hits: Hit[] } | { kind: "hover"; text: string | null } |
  { kind: "diagnostics"; diagnostics: Diagnostic[] } | { kind: "definition"; result: null }) & { truncated?: true };
export interface LspReadTransport {
  /** Synchronization is a server notification; never a filesystem write. */
  sync(path: string, languageId: string, text: string): void;
  request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown>;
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
  /** Live host credential masker; no permissive default for an inert embedder. */
  readonly maskOutput: (text: string) => string;
}
const record = (v: unknown): RecordValue | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as RecordValue : null;
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : v == null ? [] : [v];
const refused = () => new Error("LSP read target refused.");
const cancel = (ctx: ToolContext): void => { if (ctx.signal.aborted) throw new Error("LSP read cancelled."); };
function nativePath(uri: string): string {
  if (uri.length > 32768 || /[\x00-\x20]/.test(uri)) throw refused();
  const parsed = new URL(uri);
  if (parsed.protocol !== "file:" || /[?#]/.test(parsed.href) || (parsed.host !== "" && parsed.host !== "localhost")) throw refused();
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
/** Full native file IDs; converting NTFS inode values to Number loses bits. */
export const sameLspFileIdentity = (a: Pick<BigIntStats, "dev" | "ino">, b: Pick<BigIntStats, "dev" | "ino">): boolean => a.dev === b.dev && a.ino === b.ino;
const sameFile = sameLspFileIdentity;

/** Per-call protected-inode admission only, not a persistent/general file index. */
type ProtectedSnapshot = { identities: Set<string>; directories: { path: string; info: BigIntStats }[] };
const identityKey = (info: BigIntStats): string => `${info.dev}:${info.ino}`;
function protectedDirectorySnapshot(root: string, budget: { remaining: number }): ProtectedSnapshot {
  const identities = new Set<string>(), directories: ProtectedSnapshot["directories"] = [];
  const queue = [{ path: root, depth: 0 }];
  while (queue.length) {
    const { path, depth } = queue.pop()!;
    const before = lstatSync(path, { bigint: true });
    if (before.isSymbolicLink() || !before.isDirectory() || depth > 16) throw refused();
    for (const name of readdirSync(path)) {
      if (--budget.remaining < 0) throw refused();
      const child = join(path, name), info = lstatSync(child, { bigint: true });
      // Nested links store no regular-file inode in this directory. Do not
      // traverse them; explicitly named protected links are canonicalized at admission.
      if (info.isSymbolicLink()) continue;
      identities.add(identityKey(info));
      if (info.isDirectory()) queue.push({ path: child, depth: depth + 1 });
    }
    const after = lstatSync(path, { bigint: true });
    if (!sameFile(before, after) || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw refused();
    directories.push({ path, info: after });
  }
  return { identities, directories };
}

export function createLspReadDispatch(deps: LspReadDependencies) {
  // Required capabilities have no permissive defaults, even for an embedder.
  if (typeof deps.checkRead !== "function" || typeof deps.protectedInputs !== "function" || typeof deps.readRoots !== "function" || typeof deps.maskOutput !== "function") throw refused();
  return async (raw: RecordValue, ctx: ToolContext): Promise<LspReadAnswer> => {
    cancel(ctx);
    const action = raw.action;
    if (!["definition", "references", "hover", "symbols", "diagnostics"].includes(String(action))) throw new Error("Unsupported LSP read operation.");
    if (typeof raw.uri !== "string" || typeof raw.languageId !== "string" || raw.languageId.length > 64 ||
      ![raw.line, raw.character].every(n => Number.isSafeInteger(n) && (n as number) >= 0)) throw refused();
    // Per-dispatch cache only; directory identities/timestamps are rechecked
    // around every host await, so newly inserted protected aliases still refuse.
    const protectedSnapshots = new Map<string, ProtectedSnapshot>();
    const observedLinks = new Map<string, bigint>();
    // One finite 16x larger budget across all roots, not one allowance per root.
    // This admits ordinary large prompt caches while bounding private inventory work.
    const inventoryBudget = { remaining: 65536 };
    const protectedDirectoryHasIdentity = (root: string, wanted: BigIntStats): boolean => {
      let snapshot = protectedSnapshots.get(root);
      if (!snapshot) { snapshot = protectedDirectorySnapshot(root, inventoryBudget); protectedSnapshots.set(root, snapshot); }
      for (const pin of snapshot.directories) {
        const now = lstatSync(pin.path, { bigint: true });
        if (now.isSymbolicLink() || !sameFile(now, pin.info) || now.mtimeNs !== pin.info.mtimeNs || now.ctimeNs !== pin.info.ctimeNs) throw refused();
      }
      return snapshot.identities.has(identityKey(wanted));
    };
    const admit = async (value: string, expected?: BigIntStats): Promise<{ path: string; info: BigIntStats }> => {
      cancel(ctx);
      try {
        const path = nativePath(value);
        const info = statSync(path, { bigint: true });
        if (expected && !sameFile(info, expected)) throw refused();
        const checkScope = (info: BigIntStats): void => {
          // A hard link can appear within one directory clock tick. The
          // identity is unchanged, but its previous inventory is stale.
          const key = identityKey(info);
          const previous = observedLinks.get(key);
          if (previous !== undefined && previous !== info.nlink) protectedSnapshots.clear();
          observedLinks.set(key, info.nlink);
          const roots = deps.readRoots(ctx).map(p => realpathSync.native(p));
          if (!roots.some(root => isInside(root, path))) throw refused();
          for (const input of deps.protectedInputs()) {
            const protectedPath = canonicalProtectedPath(input);
            if (isInside(protectedPath, path)) throw refused();
            try {
              const protectedInfo = statSync(protectedPath, { bigint: true });
              if ((protectedInfo.isDirectory() && info.nlink > 1n && protectedDirectoryHasIdentity(protectedPath, info)) || sameFile(protectedInfo, info)) throw refused();
            }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
          }
        };
        checkScope(info);
        if (await deps.checkRead("os.code.lsp", { path }, ctx, "os.fs.read") !== null) throw refused();
        cancel(ctx);
        // Detect retargeting while the host was waiting for an ordinary read decision.
        if (nativePath(value) !== path) throw refused();
        const current = statSync(path, { bigint: true });
        if (!sameFile(current, info)) throw refused();
        checkScope(current);
        return { path, info: current };
      } catch { cancel(ctx); throw refused(); }
    };
    const { path: source, info: sourceIdentity } = await admit(raw.uri);
    const sourceUri = pathToFileURL(source).href;
    const handle = await open(source, "r");
    let text: string;
    try {
      const info = await handle.stat({ bigint: true });
      if (!info.isFile() || info.size > BigInt(MAX_SOURCE_BYTES) || !sameFile(info, sourceIdentity)) throw refused();
      // Recheck the real destination after opening; read from this descriptor only.
      await admit(sourceUri, info);
      const bytes = Buffer.alloc(MAX_SOURCE_BYTES + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead > MAX_SOURCE_BYTES) throw refused();
      text = bytes.subarray(0, bytesRead).toString("utf8");
    } finally { await handle.close(); }
    await admit(sourceUri, sourceIdentity);
    cancel(ctx);
    // Transport cancellation sends $/cancelRequest when supported. The local
    // promise also settles immediately if an embedder ignores the signal.
    const request = (method: string, params: unknown): Promise<unknown> => new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error, value?: unknown): void => {
        if (settled) return; settled = true; clearTimeout(timer);
        ctx.signal.removeEventListener("abort", aborted);
        if (error) reject(error); else resolve(value);
      };
      const aborted = () => finish(new Error("LSP read cancelled."));
      const timer = setTimeout(() => finish(new Error("LSP read request failed.")), 20000);
      ctx.signal.addEventListener("abort", aborted, { once: true });
      if (ctx.signal.aborted) { aborted(); return; }
      try { Promise.resolve(deps.transport.request(method, params, 20000, ctx.signal)).then(value => finish(undefined, value), () => finish(new Error("LSP read request failed."))); }
      catch { finish(new Error("LSP read request failed.")); }
    });
    const textDocument = { uri: sourceUri };
    const position = { line: raw.line, character: raw.character };
    const method = action === "symbols" ? "textDocument/documentSymbol" : action === "diagnostics" ? "textDocument/diagnostic" : `textDocument/${action}`;
    const params = action === "symbols" || action === "diagnostics" ? { textDocument } : { textDocument, position,
      ...(action === "references" ? { context: { includeDeclaration: true } } : {}) };
    let answer: unknown;
    const definitions: string[] = [];
    try {
      deps.transport.sync(source, raw.languageId, text);
      if (action === "hover") {
        // Hover may quote a foreign definition's signature/doc without any URI.
        // Unknown, mixed or refused provenance suppresses the complete hover.
        let locations: unknown[];
        try { locations = list(await request("textDocument/definition", { textDocument, position })); }
        catch { cancel(ctx); return { kind: "hover", text: null }; }
        if (!locations.length || locations.length > MAX_HITS) return { kind: "hover", text: null };
        for (const location of locations) {
          const r = record(location), value = r?.targetUri ?? r?.uri;
          if (typeof value !== "string") return { kind: "hover", text: null };
          try { await admit(value); } catch { cancel(ctx); return { kind: "hover", text: null }; }
          definitions.push(value);
        }
      }
      answer = await request(method, params);
    } catch { cancel(ctx); throw new Error("LSP read request failed."); }
    cancel(ctx);
    if (action === "definition" && answer === null) return { kind: "definition", result: null };
    const textBudget = createLspTextBudget();
    let truncated = false, remaining = MAX_OUTPUT_BYTES - 128;
    const flags = () => truncated ? { truncated: true as const } : {};
    const keep = (entry: unknown): boolean => {
      const bytes = Buffer.byteLength(JSON.stringify(entry)) + 4;
      if (bytes > remaining) { truncated = true; return false; }
      remaining -= bytes; return true;
    };
    const safeText = async (value: string): Promise<string | null> => {
      if (value.length > 32768) truncated = true;
      try { value = deps.maskOutput(value); } catch { throw new Error("LSP output masking failed."); }
      if (value.length > 32768) truncated = true;
      const safe = await maskLspText(value, source, admit, textBudget);
      if (safe.includes("[truncated]")) truncated = true;
      cancel(ctx); return safe;
    };
    if (action === "hover") {
      // Even URI-less hover text belongs to the source whose scope may have changed.
      try { await admit(sourceUri, sourceIdentity); for (const definition of definitions) await admit(definition); }
      catch { cancel(ctx); return { kind: "hover", text: null }; }
      const parts: string[] = [];
      if (list(record(answer)?.contents).length > 100) truncated = true;
      for (const part of list(record(answer)?.contents).slice(0, 100)) {
        const value = typeof part === "string" ? part : record(part)?.value;
        if (typeof value !== "string") continue;
        const safe = await safeText(value);
        if (safe !== null && keep(safe)) parts.push(safe);
      }
      return { kind: "hover", text: parts.length ? parts.join("\n\n") : null, ...flags() };
    }
    if (action === "diagnostics") {
      await admit(sourceUri, sourceIdentity);
      const diagnostics: Diagnostic[] = [], items = record(answer)?.items;
      if (!Array.isArray(items)) return { kind: "diagnostics", diagnostics };
      if (items.length > MAX_HITS) truncated = true;
      for (const item of items.slice(0, MAX_HITS)) {
        const r = record(item), range = rangeOf(r?.range);
        if (!range || typeof r?.message !== "string") continue;
        const message = await safeText(r.message);
        if (message === null) continue;
        const diagnostic = { range, message, ...([1, 2, 3, 4].includes(r.severity as number) ? { severity: r.severity as number } : {}) };
        if (!keep(diagnostic)) break;
        diagnostics.push(diagnostic);
      }
      cancel(ctx); return { kind: "diagnostics", diagnostics, ...flags() };
    }
    const hits: Hit[] = [];
    let visited = 0;
    const walk = async (items: unknown[], depth: number): Promise<void> => {
      for (const item of items) {
        if (++visited > MAX_HITS) { truncated = true; return; }
        const r = record(item); if (!r) continue;
        const location = action === "symbols" ? record(r.location) ?? r : r;
        const value = location.targetUri ?? location.uri ?? (action === "symbols" ? sourceUri : null);
        const range = rangeOf(location.targetSelectionRange ?? location.targetRange ?? location.selectionRange ?? location.range);
        if (typeof value !== "string" || range === null) continue;
        let path: string;
        try { ({ path } = await admit(value)); } catch { cancel(ctx); continue; }
        const name = action === "symbols" && typeof r.name === "string" ? await safeText(r.name) : undefined;
        if (name === null) continue;
        const hit = { uri: pathToFileURL(path).href, range, ...(name === undefined ? {} : { name }) };
        if (!keep(hit)) return;
        hits.push(hit);
        if (action === "symbols" && depth < 3 && Array.isArray(r.children)) await walk(r.children, depth + 1);
        else if (action === "symbols" && Array.isArray(r.children) && r.children.length) truncated = true;
      }
    };
    await walk(list(answer), 0);
    cancel(ctx);
    return { kind: "hits", hits, ...flags() };
  };
}
