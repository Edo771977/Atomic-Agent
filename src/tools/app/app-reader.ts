/** #2047 slice 2. Host-only scoped reads; no tool registration or executable content. */
import { constants, realpathSync, statSync, type BigIntStats } from "node:fs";
import { open, opendir } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { isInside } from "../../approval/fanout-scope.js";
import type { ReadTargetCheck } from "../read-scope/confine-reads.js";
import type { ToolContext } from "../tool-registry.js";
import { APP_LIST_MAX, APP_MANIFEST_MAX_BYTES, APP_MAX_BYTES, appPaths, isAppId, parseAppManifest, sortApps, type AppManifest } from "./app-format.js";

const MAX_OUTPUT = 65536, MAX_SCAN = 2000;
export interface AppReadDependencies {
  stateDir: (ctx: ToolContext) => string;
  memoryEnabled: (ctx: ToolContext) => boolean;
  readRoots: (ctx: ToolContext) => readonly string[];
  protectedInputs: () => readonly string[];
  checkRead: ReadTargetCheck;
  maskOutput: (text: string) => string;
}
type Metadata = Omit<AppManifest, "sourceChatId">;
const refused = () => new Error("App read refused.");
function local(path: string): void {
  if (!isAbsolute(path) || path.includes("\0") || /^(?:\\\\|\/\/)/.test(path) || process.platform === "win32" && path.slice(2).includes(":")) throw refused();
}
function future(path: string): string {
  local(path); const missing: string[] = []; let parent = path;
  for (;;) {
    try { const path = join(realpathSync.native(parent), ...missing); local(path); return path; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(parent) === parent) throw error;
      missing.unshift(basename(parent)); parent = dirname(parent);
    }
  }
}
const pathKey = (path: string) => process.platform === "win32" || process.platform === "darwin" ? path.toLowerCase() : path;
const samePath = (a: string, b: string) => pathKey(a) === pathKey(b);
const inside = (root: string, path: string) => isInside(pathKey(root), pathKey(path));
const identity = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;
const unchanged = (a: BigIntStats, b: BigIntStats) => identity(a, b) && a.size === b.size && a.ctimeNs === b.ctimeNs && a.mtimeNs === b.mtimeNs;
const encoded = (v: unknown) => Buffer.byteLength(JSON.stringify(v), "utf8");

export function createAppReader(deps: AppReadDependencies) {
  if ([deps.stateDir, deps.memoryEnabled, deps.readRoots, deps.protectedInputs, deps.checkRead, deps.maskOutput].some(fn => typeof fn !== "function")) throw refused();
  const active = (ctx: ToolContext): void => {
    if (ctx.signal.aborted) throw new Error("App read cancelled.");
    let enabled = false;
    try { enabled = deps.memoryEnabled(ctx) === true; } catch { /* Unknown memory state cannot authorize a read. */ }
    if (ctx.incognito === true || !enabled) throw new Error("App memory disabled.");
  };
  const guarded = async <T>(ctx: ToolContext, fn: () => Promise<T>): Promise<T> => {
    active(ctx);
    try { return await fn(); } catch { active(ctx); throw refused(); }
  };
  async function admit(named: string, ctx: ToolContext, operation: "app.list" | "app.read", kind: "dir" | "file", base?: string, expected?: BigIntStats, missing = false, verifiedRead = false) {
    active(ctx); local(named);
    const snapshot = () => {
      active(ctx); const path = future(named);
      const roots = deps.readRoots(ctx).map(future);
      if (!roots.some(root => inside(root, path)) || base !== undefined && !inside(base, path)) throw refused();
      let info: BigIntStats | undefined;
      try { info = statSync(path, { bigint: true }); }
      catch (error) { if (!missing || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      if (info && !(kind === "dir" ? info.isDirectory() : info.isFile()) || !info && !missing) throw refused();
      if (expected && (!info || !(kind === "dir" ? identity(info, expected) : unchanged(info, expected)))) throw refused();
      for (const input of deps.protectedInputs()) {
        const protectedPath = future(input);
        if (inside(protectedPath, path)) throw refused();
        try {
          const protectedInfo = statSync(protectedPath, { bigint: true });
          if (info && ((protectedInfo.isDirectory() && info.isFile() && info.nlink > 1n) || identity(protectedInfo, info))) throw refused();
        }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      }
      return { path, info };
    };
    const before = snapshot();
    if (!verifiedRead && await deps.checkRead(operation, { path: before.path }, ctx, kind === "dir" ? "os.fs.list" : "os.fs.read") !== null) throw refused();
    const after = snapshot();
    if (!samePath(before.path, after.path) || Boolean(before.info) !== Boolean(after.info) || before.info && after.info &&
        !(kind === "dir" ? identity(before.info, after.info) : unchanged(before.info, after.info))) throw refused();
    return after;
  }
  async function snapshot(named: string, limit: number, base: string, ctx: ToolContext, operation: "app.list" | "app.read") {
    const before = await admit(named, ctx, operation, "file", base);
    if (!before.info || before.info.size > BigInt(limit)) throw refused();
    const file = await open(before.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = await file.stat({ bigint: true });
      if (!opened.isFile() || !unchanged(opened, before.info)) throw refused();
      await admit(named, ctx, operation, "file", base, opened, false, operation === "app.list");
      const bytes = Buffer.alloc(Number(opened.size) + 1); let used = 0;
      while (used < bytes.length) {
        active(ctx); const read = await file.read(bytes, used, bytes.length - used, used);
        if (!read.bytesRead) break; used += read.bytesRead;
      }
      if (used !== Number(opened.size) || !unchanged(await file.stat({ bigint: true }), opened)) throw refused();
      await admit(named, ctx, operation, "file", base, opened, false, operation === "app.list");
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, used));
    } finally { await file.close(); }
  }
  const metadata = (app: AppManifest): Metadata => ({ version: 1, id: deps.maskOutput(app.id), name: deps.maskOutput(app.name),
    createdAt: app.createdAt, updatedAt: app.updatedAt, bytes: app.bytes, entry: "index.html" });
  return {
    read: (id: unknown, ctx: ToolContext, forRender = false) => guarded(ctx, async () => {
      if (!isAppId(id)) throw refused();
      const paths = appPaths(deps.stateDir(ctx), id); if (!paths) throw refused();
      const root = await admit(paths.root, ctx, "app.read", "dir");
      const raw = await snapshot(paths.manifest, APP_MANIFEST_MAX_BYTES, root.path, ctx, "app.read");
      const manifest = parseAppManifest(raw, id); if (!manifest) throw refused();
      const text = await snapshot(paths.page, APP_MAX_BYTES, root.path, ctx, "app.read");
      if (Buffer.byteLength(text, "utf8") !== manifest.bytes || await snapshot(paths.manifest, APP_MANIFEST_MAX_BYTES, root.path, ctx, "app.read") !== raw) throw refused();
      const html = deps.maskOutput(text), app = metadata(manifest);
      if (forRender) { await admit(paths.root, ctx, "app.read", "dir", undefined, root.info); active(ctx); return { kind: "app" as const, app, html, untrusted: true as const, truncated: false }; }
      const answer = { kind: "app" as const, app, html: "", untrusted: true as const, truncated: true };
      let low = 0, high = Math.min(html.length, MAX_OUTPUT);
      const prefix = (n: number) => html.slice(0, n > 0 && /[\ud800-\udbff]/.test(html[n - 1]!) ? n - 1 : n);
      while (low < high) { const mid = Math.ceil((low + high) / 2); if (encoded({ ...answer, html: prefix(mid) }) <= MAX_OUTPUT) low = mid; else high = mid - 1; }
      answer.html = prefix(low); answer.truncated = answer.html.length !== html.length;
      if (encoded(answer) > MAX_OUTPUT) throw refused();
      await admit(paths.root, ctx, "app.read", "dir", undefined, root.info); active(ctx);
      return answer;
    }),
    list: (ctx: ToolContext) => guarded(ctx, async () => {
      const paths = appPaths(deps.stateDir(ctx), "placeholder"); if (!paths) throw refused();
      const root = await admit(paths.root, ctx, "app.list", "dir", undefined, undefined, true);
      const apps: Metadata[] = []; let truncated = false;
      if (!root.info) return { apps, truncated, untrusted: true as const };
      const directory = await opendir(root.path, { bufferSize: 32 }); let scanned = 0;
      for await (const entry of directory) {
        active(ctx); if (++scanned > MAX_SCAN) { truncated = true; break; }
        if (!isAppId(entry.name)) continue;
        try {
          const raw = await snapshot(join(root.path, entry.name, "app.json"), APP_MANIFEST_MAX_BYTES, root.path, ctx, "app.list");
          const app = parseAppManifest(raw, entry.name); if (!app) { truncated = true; continue; }
          const projected = metadata(app);
          if (apps.length >= APP_LIST_MAX || encoded({ apps: [...apps, projected], truncated: true, untrusted: true }) > MAX_OUTPUT) { truncated = true; break; }
          apps.push(projected);
        } catch { active(ctx); truncated = true; }
      }
      await admit(paths.root, ctx, "app.list", "dir", undefined, root.info); active(ctx);
      return { apps: sortApps(apps), truncated, untrusted: true as const };
    }),
  };
}
