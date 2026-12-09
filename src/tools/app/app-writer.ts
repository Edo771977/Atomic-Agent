/** #2047 sw3. Inert host API; HTML/JS is never evaluated or registered. */
import { randomBytes } from "node:crypto";
import { constants, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, readdirSync,
  realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync, type BigIntStats } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { isInside } from "../../approval/fanout-scope.js";
import { requireFsApproval, type FsDangerousToolOptions } from "../os/fs/fs-require-approval.js";
import { trashPaths } from "../os/fs/fs-trash.js";
import type { ToolContext } from "../tool-registry.js";
import type { AppReadDependencies } from "./app-reader.js";
import { APP_MANIFEST_MAX_BYTES, APP_MAX_BYTES, appPaths, isAppId, parseAppManifest, serializeAppManifest, type AppManifest } from "./app-format.js";

export const APP_VERSIONS_MAX = 3;
const VERSION_MAX_BYTES = APP_MAX_BYTES * 6 + APP_MANIFEST_MAX_BYTES * 6 + 1024;
export interface AppWriteDependencies extends Omit<AppReadDependencies, "maskOutput"> { approval: FsDangerousToolOptions }
type Pin = { path: string; info: BigIntStats | undefined };
type Current = { raw: string; manifest: AppManifest; html: string };
const refused = () => Error("App mutation refused.");
const key = (path: string) => process.platform === "win32" || process.platform === "darwin" ? path.toLowerCase() : path;
const same = (a: string, b: string) => key(a) === key(b);
const inside = (root: string, path: string) => isInside(key(root), key(path));
const identity = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;
const unchanged = (a: BigIntStats, b: BigIntStats) => identity(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
function local(path: string): void {
  if (!isAbsolute(path) || path.includes("\0") || /^(?:\\\\|\/\/)/.test(path) || process.platform === "win32" && path.slice(2).includes(":")) throw refused();
}
function future(path: string): string {
  local(path); const missing: string[] = []; let parent = path;
  for (;;) {
    try { const result = join(realpathSync.native(parent), ...missing); local(result); return result; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(parent) === parent) throw error;
      try { if (lstatSync(parent).isSymbolicLink()) throw refused(); }
      catch (probe) { if ((probe as NodeJS.ErrnoException).code !== "ENOENT") throw probe; }
      missing.unshift(basename(parent)); parent = dirname(parent);
    }
  }
}
function info(path: string): BigIntStats | undefined {
  try { return lstatSync(path, { bigint: true }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; return undefined; }
}

export function createAppWriter(deps: AppWriteDependencies) {
  if ([deps.stateDir, deps.memoryEnabled, deps.readRoots, deps.protectedInputs, deps.checkRead].some(fn => typeof fn !== "function") ||
      !deps.approval?.approvals || deps.approval.approvalRequired !== true) throw refused();
  const active = (ctx: ToolContext): void => {
    if (ctx.signal.aborted) throw Error("App mutation cancelled.");
    let enabled = false; try { enabled = deps.memoryEnabled(ctx) === true; } catch { /* unknown refuses before lookup */ }
    if (ctx.incognito === true || !enabled) throw Error("App memory disabled.");
  };
  async function mutate(action: "create" | "update" | "restore" | "delete", id: unknown, name: unknown, html: unknown, revision: unknown, ctx: ToolContext): Promise<{ id: string; previousVersion?: string; recycled?: true; untrusted?: true }> {
    active(ctx);
    try {
      if (!isAppId(id) || action === "restore" && (typeof revision !== "string" || !/^[a-f0-9]{32}$/.test(revision))) throw refused();
      // Input size and manifest validation precede the state-directory provider.
      if (action === "create" || action === "update") validate(name, html, id);
      const state = future(deps.stateDir(ctx)), paths = appPaths(state, id); if (!paths) throw refused();
      const root = future(paths.root);
      if (!same(root, join(state, "apps"))) throw refused();
      const pins: Pin[] = [];
      const inspect = (named: string, kind: "dir" | "file", missing = false): Pin => {
        active(ctx); const path = future(named), stat = info(path);
        if (!inside(root, path) || !deps.readRoots(ctx).map(future).some(base => inside(base, path))) throw refused();
        if (!stat && !missing || stat && (stat.isSymbolicLink() || !(kind === "dir" ? stat.isDirectory() : stat.isFile()) || kind === "file" && stat.nlink > 1n)) throw refused();
        for (const input of [...deps.protectedInputs(), ...(deps.approval.trustConfigPaths ?? [])]) {
          const protectedPath = future(input), protectedInfo = info(protectedPath);
          if (inside(protectedPath, path) || stat && protectedInfo && identity(stat, protectedInfo)) throw refused();
        }
        return { path, info: stat };
      };
      const verify = (pin: Pin, kind: "dir" | "file", missing = false) => {
        const now = inspect(pin.path, kind, missing);
        if (!same(now.path, pin.path) || Boolean(now.info) !== Boolean(pin.info) || now.info && pin.info &&
            !(kind === "dir" ? identity(now.info, pin.info) : unchanged(now.info, pin.info))) throw refused();
      };
      const admit = async (named: string, kind: "dir" | "file", missing = false) => {
        const pin = inspect(named, kind, missing);
        if (await deps.checkRead(`app.${action}`, { path: pin.path }, ctx, kind === "dir" ? "os.fs.list" : "os.fs.read") !== null) throw refused();
        verify(pin, kind, missing); pins.push(pin); return pin;
      };
      const read = async (path: string, limit: number): Promise<string> => {
        const pin = await admit(path, "file"); if (!pin.info || pin.info.size > BigInt(limit)) throw refused();
        const fd = openSync(pin.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
          if (!unchanged(fstatSync(fd, { bigint: true }), pin.info)) throw refused();
          const bytes = Buffer.alloc(Number(pin.info.size) + 1); let used = 0, count: number;
          while (used < bytes.length && (count = readSync(fd, bytes, used, bytes.length - used, used)) > 0) used += count;
          if (used !== Number(pin.info.size) || !unchanged(fstatSync(fd, { bigint: true }), pin.info)) throw refused();
          verify(pin, "file"); return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, used));
        } finally { closeSync(fd); }
      };
      const rootPin = await admit(paths.root, "dir", true);
      const directoryPin = await admit(paths.directory, "dir", action === "create");
      if (action === "create" && directoryPin.info) throw refused();
      const directory = directoryPin.path, pagePath = future(join(directory, "index.html")), manifestPath = future(join(directory, "app.json")), versionsDir = future(join(directory, "versions"));
      if (action === "create") { await admit(pagePath, "file", true); await admit(manifestPath, "file", true); }
      let current: Current | undefined;
      if (action !== "create") {
        const raw = await read(manifestPath, APP_MANIFEST_MAX_BYTES), manifest = parseAppManifest(raw, id);
        if (!manifest) throw refused();
        const previousHtml = await read(pagePath, APP_MAX_BYTES);
        if (Buffer.byteLength(previousHtml) !== manifest.bytes) throw refused();
        current = { raw, manifest, html: previousHtml };
        // The entire app directory is recycled; unknown entries cannot piggyback on consent.
        if (readdirSync(directory).some(entry => !["app.json", "index.html", "versions"].includes(entry))) throw refused();
      }
      const versionsPin = await admit(versionsDir, "dir", true);
      const versions: Pin[] = [];
      if (versionsPin.info) {
        const names = readdirSync(versionsDir);
        if (names.length > APP_VERSIONS_MAX || names.some(entry => !/^[a-f0-9]{32}\.json$/.test(entry))) throw refused();
        for (const entry of names) {
          const pin = await admit(join(versionsDir, entry), "file");
          if (!pin.info || pin.info.size > BigInt(VERSION_MAX_BYTES)) throw refused(); versions.push(pin);
        }
      }
      if (action === "restore") {
        if (!versions.some(pin => basename(pin.path) === `${revision}.json`)) throw refused();
        const stored = JSON.parse(await read(join(versionsDir, `${revision}.json`), VERSION_MAX_BYTES)) as Record<string, unknown>;
        if (!stored || Object.keys(stored).sort().join() !== "html,manifest,version" || stored.version !== 1 || typeof stored.manifest !== "string") throw refused();
        const previous = parseAppManifest(stored.manifest, id);
        if (!previous || typeof stored.html !== "string" || Buffer.byteLength(stored.html) !== previous.bytes) throw refused();
        name = previous.name; html = stored.html; validate(name, html, id);
      }
      const token = randomBytes(16).toString("hex"), lockPath = join(root, `.app-lock-${id}`);
      if ((await admit(lockPath, "dir", true)).info) throw refused();
      const nextVersion = current && action !== "delete" ? join(versionsDir, token + ".json") : undefined;
      const targets = [...new Set([directory, pagePath, manifestPath, versionsDir, lockPath, ...versions.map(pin => pin.path), ...(nextVersion ? [nextVersion] : [])])];
      await requireFsApproval(deps.approval, { kind: action === "delete" ? "trash" : "write", paths: targets, targetPaths: targets,
        policyDirectories: [directory, versionsDir], sessionId: ctx.sessionId, tool: `app.${action}`, workingDir: ctx.workingDir,
        trustConfigPaths: deps.approval.trustConfigPaths, reason: action === "delete" ? "Move app and its versions to Trash" : `Store app; retain the latest ${APP_VERSIONS_MAX} previous versions`,
        preview: `app.${action} ${id}`, affectedResources: targets }, ctx.signal);
      active(ctx);
      // Recheck both the named aliases and every canonical target after the approval await.
      if (!same(future(paths.root), root) || !same(future(paths.directory), directory)) throw refused();
      for (const pin of pins) verify(pin, pin.info?.isFile() ? "file" : "dir", !pin.info);
      if (!rootPin.info) mkdirSync(root, { mode: 0o700 });
      const rootIdentity = lstatSync(root, { bigint: true });
      mkdirSync(lockPath, { mode: 0o700 }); const lockIdentity = lstatSync(lockPath, { bigint: true });
      const temporary: Pin[] = [];
      const stillRoot = () => same(future(paths.root), root) && identity(lstatSync(root, { bigint: true }), rootIdentity);
      const removeOwned = (pin: Pin) => {
        if (stillRoot() && pin.info && same(future(dirname(pin.path)), dirname(pin.path))) {
          const now = info(pin.path); if (now && identity(now, pin.info) && !now.isSymbolicLink() && now.nlink === 1n) unlinkSync(pin.path);
        }
      };
      let created: BigIntStats | undefined;
      try {
        if (action === "delete") {
          // Existing platform recycler only. Failure/cancellation has no unlink fallback.
          const result = await trashPaths([directory], ctx.signal); if (!result.ok) throw refused();
          return { id, recycled: true as const };
        }
        if (!directoryPin.info) { mkdirSync(directory, { mode: 0o700 }); created = lstatSync(directory, { bigint: true }); }
        const dirIdentity = lstatSync(directory, { bigint: true });
        const stableDirectory = () => {
          active(ctx); if (!stillRoot() || !same(future(paths.directory), directory) || !identity(lstatSync(directory, { bigint: true }), dirIdentity)) throw refused();
        };
        const stage = (destination: string, bytes: string) => {
          stableDirectory(); const path = join(dirname(destination), `.app-${randomBytes(16).toString("hex")}.tmp`);
          const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
          try {
            temporary.push({ path, info: fstatSync(fd, { bigint: true }) });
            writeFileSync(fd, bytes, "utf8"); fsyncSync(fd);
          } finally { closeSync(fd); }
          stableDirectory(); return path;
        };
        const timestamp = new Date(Math.max(Date.now(), Date.parse(current?.manifest.updatedAt ?? "1970-01-01T00:00:00.000Z") + 1)).toISOString();
        const manifest: AppManifest = { version: 1, id, name: name as string, createdAt: current?.manifest.createdAt ?? timestamp,
          updatedAt: timestamp, entry: "index.html", bytes: Buffer.byteLength(html as string),
          ...(current?.manifest.sourceChatId ? { sourceChatId: current.manifest.sourceChatId } : {}) };
        const pageStage = stage(pagePath, html as string), manifestStage = stage(manifestPath, serializeAppManifest(manifest));
        const rollback = current ? stage(pagePath, current.html) : undefined;
        if (current && nextVersion) {
          if (!versionsPin.info) mkdirSync(versionsDir, { mode: 0o700 });
          const versionStage = stage(nextVersion, JSON.stringify({ version: 1, manifest: current.raw, html: current.html }));
          stableDirectory();
          // Retention is named in the same approval; never recurse or follow a link.
          const expired = versions.sort((a, b) => a.info!.mtimeNs < b.info!.mtimeNs ? -1 : a.info!.mtimeNs > b.info!.mtimeNs ? 1 : a.path.localeCompare(b.path));
          while (expired.length >= APP_VERSIONS_MAX) { const pin = expired.shift()!; verify(pin, "file"); unlinkSync(pin.path); }
          renameSync(versionStage, nextVersion);
        }
        stableDirectory();
        // No await or cancellation boundary between publication and rollback. Each file
        // appears via a same-directory rename of fsynced complete bytes.
        renameSync(pageStage, pagePath);
        try { renameSync(manifestStage, manifestPath); }
        catch (error) { if (rollback) renameSync(rollback, pagePath); else unlinkSync(pagePath); throw error; }
        return { id, ...(nextVersion ? { previousVersion: token } : {}), untrusted: true as const };
      } finally {
        for (const pin of temporary) removeOwned(pin);
        if (created && info(directory) && identity(lstatSync(directory, { bigint: true }), created) && readdirSync(directory).length === 0) rmdirSync(directory);
        if (stillRoot() && info(lockPath) && identity(lstatSync(lockPath, { bigint: true }), lockIdentity)) rmdirSync(lockPath);
      }
    } catch { active(ctx); throw refused(); }
  }
  function validate(name: unknown, html: unknown, id: string): void {
    if (typeof html !== "string" || html.length > APP_MAX_BYTES || Buffer.byteLength(html, "utf8") > APP_MAX_BYTES) throw refused();
    const now = "2026-01-01T00:00:00.000Z";
    if (!parseAppManifest(JSON.stringify({ version: 1, id, name, createdAt: now, updatedAt: now, bytes: Buffer.byteLength(html), entry: "index.html" }))) throw refused();
  }
  return {
    create: (id: unknown, name: unknown, html: unknown, ctx: ToolContext) => mutate("create", id, name, html, undefined, ctx),
    update: (id: unknown, name: unknown, html: unknown, ctx: ToolContext) => mutate("update", id, name, html, undefined, ctx),
    restore: (id: unknown, version: unknown, ctx: ToolContext) => mutate("restore", id, undefined, undefined, version, ctx),
    delete: (id: unknown, ctx: ToolContext) => mutate("delete", id, undefined, undefined, undefined, ctx),
  };
}
