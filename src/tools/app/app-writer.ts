import { readAppLockIdentity, appLockProvenance, type AppLockIdentity } from "./app-lock-identity.js";
/** #2047 sw3. Inert host API; HTML/JS is never evaluated or registered. */
import { createHash, randomBytes } from "node:crypto";
import { constants, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, readdirSync,
  realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync, type BigIntStats } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { requireApproval } from "../../approval/dangerous-tool.js";
import { isInside } from "../../approval/fanout-scope.js";
import { requireFsApproval, type FsDangerousToolOptions } from "../os/fs/fs-require-approval.js";
import { trashPaths } from "../os/fs/fs-trash.js";
import type { ToolContext } from "../tool-registry.js";
import type { AppReadDependencies } from "./app-reader.js";
import { APP_MANIFEST_MAX_BYTES, APP_MAX_BYTES, appPaths, isAppId, parseAppManifest, serializeAppManifest, type AppManifest } from "./app-format.js";

export const APP_VERSIONS_MAX = 3;
const VERSION_MAX_BYTES = APP_MAX_BYTES * 6 + APP_MANIFEST_MAX_BYTES * 6 + 1024;
export interface AppWriteDependencies extends Omit<AppReadDependencies, "maskOutput"> { approval: FsDangerousToolOptions; /** Host-only liveness seam; unknown never authorizes recovery. */ lockOwnerState?: (pid: number) => "dead" | "alive" | "unknown"; lockIdentity?: () => Promise<AppLockIdentity> }
type Pin = { path: string; info: BigIntStats | undefined };
type Current = { raw: string; manifest: AppManifest; html: string };
class DamagedAppPair extends Error {}
const revisionHash = (manifest: AppManifest, html: string): string => createHash("sha256")
  .update(serializeAppManifest(manifest), "utf8").update("\0").update(html, "utf8").digest("hex");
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
  let hostIdentity: Promise<AppLockIdentity> | undefined;
  const active = (ctx: ToolContext): void => {
    if (ctx.signal.aborted) throw Error("App mutation cancelled.");
    let enabled = false; try { enabled = deps.memoryEnabled(ctx) === true; } catch { /* unknown refuses before lookup */ }
    if (ctx.incognito === true || !enabled) throw Error("App memory disabled.");
  };
  async function mutate(action: "create" | "update" | "restore" | "delete", id: unknown, name: unknown, html: unknown, revision: unknown, ctx: ToolContext): Promise<{ id: string; previousVersion?: string; recycled?: boolean; untrusted?: true; recoveryWarnings?: string[] }> {
    active(ctx);
    try {
      if (!isAppId(id) || action === "restore" && (typeof revision !== "string" || !/^[a-f0-9]{32}$/.test(revision))) throw refused();
      // Input size and manifest validation precede the state-directory provider.
      if (action === "create" || action === "update") validate(name, html, id);
      const ownerIdentity = await (hostIdentity ??= (deps.lockIdentity ?? readAppLockIdentity)());
      active(ctx);
      if (!ownerIdentity.host || ownerIdentity.host.length > 255 || ownerIdentity.bootId !== null && (!ownerIdentity.bootId || ownerIdentity.bootId.length > 256)) throw refused();
      const state = future(deps.stateDir(ctx)), paths = appPaths(state, id); if (!paths) throw refused();
      const recoveryWarnings: string[] = [];
      const warn = (message: string) => { if (recoveryWarnings.length < 32) recoveryWarnings.push(message); };
      const identityWarning = ownerIdentity.unavailableReason === "native identity probe wrote to stderr" ? ownerIdentity.unavailableReason : ownerIdentity.unavailableReason === "native identity probe failed" ? ownerIdentity.unavailableReason : undefined;
      const warnings = () => recoveryWarnings.length ? { recoveryWarnings: [...recoveryWarnings] } : {};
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
        const pin = await admit(path, "file"); if (!pin.info) throw refused();
        if (pin.info.size > BigInt(limit)) throw new DamagedAppPair("App file exceeds its format limit.");
        const fd = openSync(pin.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        try {
          if (!unchanged(fstatSync(fd, { bigint: true }), pin.info)) throw refused();
          const bytes = Buffer.alloc(Number(pin.info.size) + 1); let used = 0, count: number;
          while (used < bytes.length && (count = readSync(fd, bytes, used, bytes.length - used, used)) > 0) used += count;
          if (used !== Number(pin.info.size) || !unchanged(fstatSync(fd, { bigint: true }), pin.info)) throw refused();
          verify(pin, "file");
          try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, used)); }
          catch (error) { if (error instanceof TypeError) throw new DamagedAppPair("App file is not UTF-8."); throw error; }
        } finally { closeSync(fd); }
      };
      const readOwner = async (ownerFile: string): Promise<{ current: Current | null; state: "alive" | "dead" | "unknown"; identityReason: string }> => {
        let previous: Current | null;
            const owner = JSON.parse(await read(ownerFile, VERSION_MAX_BYTES)) as Record<string, unknown>;
            const legacy = owner?.version === 1 && Object.keys(owner).sort().join() === "appId,current,pid,version";
            const modern = owner?.version === 2 && Object.keys(owner).sort().join() === "appId,bootId,current,host,pid,version";
            if (!owner || !legacy && !modern || owner.appId !== id || !Number.isSafeInteger(owner.pid) || (owner.pid as number) <= 0) throw refused();
            let status: "alive" | "dead" | "unknown" = "unknown";
            const provenance = modern ? appLockProvenance(owner.host, owner.bootId, ownerIdentity) : "unknown";
            let identityReason = provenance === "foreign-host" ? "lock creato da un altro host" : "identità di avvio non verificabile";
            if (provenance === "prior-linux-boot") { status = "dead"; identityReason = "avvio Linux precedente verificato tramite boot_id"; }
            else if (provenance === "same-boot") {
              if (deps.lockOwnerState) status = deps.lockOwnerState(owner.pid as number);
              else { try { process.kill(owner.pid as number, 0); status = "alive"; } catch (e) { if ((e as NodeJS.ErrnoException).code === "ESRCH") status = "dead"; } }
              identityReason = status === "dead" ? "PID locale non più attivo nello stesso avvio" : "stato del processo locale non verificabile";
            }
            // Unknown identity never authorizes automatic cleanup or a local PID inference.
            if (owner.current === null) previous = null;
            else {
              const c = owner.current as Record<string, unknown>;
              if (!c || Object.keys(c).sort().join() !== "html,raw" || typeof c.raw !== "string" || typeof c.html !== "string") throw refused();
              const manifest = parseAppManifest(c.raw, id); if (!manifest || Buffer.byteLength(c.html) !== manifest.bytes) throw refused();
              previous = { raw: c.raw, html: c.html, manifest };
            }
        return { current: previous, state: status, identityReason: identityReason + (identityWarning ? ` (${identityWarning})` : "") };
      };
      const lockPath = join(root, `.app-lock-${id}`);
      const cleanLockStages = async (): Promise<void> => {
        if (!info(root) || info(paths.root)?.isSymbolicLink()) return;
        const start = pins.length; await admit(root, "dir");
        const stages: { directory: Pin; owner?: Pin; collisionApp?: string }[] = [];
        for (const name of readdirSync(root)) {
          const modern = new RegExp(`^\\.app-lock-stage\\.${id}\\.[a-f0-9]{32}$`).test(name);
          const legacy = new RegExp(`^\\.app-lock-stage-${id}-[a-f0-9]{32}$`).test(name);
          if (!modern && !legacy) continue;
          // A legacy spelling may be another valid app's active lock, even empty.
          const collisionApp = legacy && isAppId(name.slice(".app-lock-".length)) ? join(root, name.slice(".app-lock-".length)) : undefined;
          if (stages.length === 32) { warn("Lock-stage cleanup limited to 32 directories; remaining stages retained."); break; }
          const before = pins.length;
          try {
            if (collisionApp && info(collisionApp)) continue;
            const path = join(root, name), entry = info(path);
            if (!entry || entry.isSymbolicLink() || !entry.isDirectory()) continue;
            const directoryPin = await admit(path, "dir"), names = readdirSync(path);
            if (names.length === 0) stages.push({ directory: directoryPin, collisionApp });
            else if (names.length === 1 && names[0] === "owner.json") {
              const ownerPath = join(path, "owner.json"), ownerInfo = info(ownerPath);
              if (!ownerInfo || ownerInfo.isSymbolicLink() || !ownerInfo.isFile() || ownerInfo.nlink !== 1n) { pins.length = before; continue; }
              const saved = await readOwner(ownerPath);
              if (saved.state === "alive" || saved.state === "unknown" && !legacy) { pins.length = before; continue; }
              stages.push({ directory: directoryPin, owner: await admit(ownerPath, "file"), collisionApp });
            } else { pins.length = before; continue; }
          } catch (error) {
            active(ctx); pins.length = before;
            const code = (error as NodeJS.ErrnoException).code;
            if (code && !["EACCES", "EPERM", "EIO", "ENOENT", "ENOTDIR", "ELOOP"].includes(code)) throw error;
            warn(`Lock stage ${name} retained (${code ?? "unrecognized owner"}).`);
            // Inspection failure never authorizes removal or blocks ordinary work.
          }
        }
        if (!stages.length) { pins.length = start; return; }
        const targets = stages.flatMap(stage => [stage.directory.path, ...(stage.owner ? [stage.owner.path] : [])]);
        await requireApproval(deps.approval, { sessionId: ctx.sessionId, tool: "app.recover", category: "trust_config", workdir: ctx.workingDir,
          reason: "Remove this app's owned interrupted lock stages. Empty stages and legacy owner identities may be unverifiable; ensure no other writer is active.",
          preview: `Remove owned lock stages for ${id}:\n${stages.map(stage => basename(stage.directory.path)).join("\n")}`, targetPaths: targets, affectedResources: targets }, ctx.signal, true);
        active(ctx); if (!same(future(paths.root), root)) throw refused();
        for (const pin of pins.slice(start)) verify(pin, pin.info?.isFile() ? "file" : "dir");
        for (const stage of stages) {
          if (stage.collisionApp && info(stage.collisionApp)) throw refused();
          verify(stage.directory, "dir");
          if (stage.owner) { verify(stage.owner, "file"); unlinkSync(stage.owner.path); }
          rmdirSync(stage.directory.path); // Owner is the last file removed from its pinned directory.
        }
        pins.length = start;
      };
      // Recovery runs on the first enabled host operation after restart, before reading
      // a potentially torn current pair. No background scan of the personal state dir.
      let recoveredIncomplete = false, recoveryRecycled = false;
      const recover = async () => {
        const directory = future(paths.directory), lock = info(lockPath);
        const temporary: Pin[] = [];
        for (const dir of [directory, join(directory, "versions")]) {
          const entry = info(dir); if (!entry) continue;
          if (entry.isSymbolicLink() || !entry.isDirectory()) throw refused();
          const names = readdirSync(dir); if (names.length > 32) throw refused();
          for (const name of names.filter(n => /^\.app-[a-f0-9]{32}\.tmp$/.test(n))) {
            const path = join(dir, name); if (info(path)?.isSymbolicLink()) throw refused();
            temporary.push(await admit(path, "file"));
          }
        }
        if (!lock && !temporary.length) return;
        // Recovery never follows a named app/root/lock alias, even an internal one.
        if (info(paths.root)?.isSymbolicLink() || info(paths.directory)?.isSymbolicLink() || lock?.isSymbolicLink()) throw refused();
        await admit(paths.root, "dir"); await admit(paths.directory, "dir", true);
        let previous: Current | null | undefined;
        let ownerPath: string | undefined;
        let identityReason = "identità di avvio non verificabile" + (identityWarning ? ` (${identityWarning})` : "");
        if (identityWarning) warn(identityWarning);
        if (lock) {
          if (!lock.isDirectory()) throw refused(); await admit(lockPath, "dir");
          const entries = readdirSync(lockPath);
          if (entries.length && (entries.length !== 1 || entries[0] !== "owner.json")) throw refused();
          if (entries.length) {
            ownerPath = join(lockPath, "owner.json"); if (info(ownerPath)?.isSymbolicLink()) throw refused();
            const saved = await readOwner(ownerPath);
            if (saved.state === "alive") throw refused();
            identityReason = saved.identityReason; previous = saved.current;
          }
        }
        // Preserve a valid committed pair, even when no owner record survived.
        // Any unreadable/malformed/size-mismatched pair needs explicit recovery.
        let currentPair: Current | undefined, pairFilesPresent = true;
        for (const name of ["index.html", "app.json"]) {
          const path = join(directory, name); if (info(path)?.isSymbolicLink()) throw refused();
          if (!(await admit(path, "file", true)).info) pairFilesPresent = false;
        }
        try {
          if (pairFilesPresent) {
          const raw = await read(join(directory, "app.json"), APP_MANIFEST_MAX_BYTES), manifest = parseAppManifest(raw, id);
          const page = await read(join(directory, "index.html"), APP_MAX_BYTES);
          if (manifest && Buffer.byteLength(page) === manifest.bytes) currentPair = { raw, manifest, html: page };
          }
        } catch (error) {
          active(ctx);
          if (!(error instanceof DamagedAppPair) && (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        let recoveryVersion = "owner record";
        let recoverySequence = -1;
        if (currentPair) previous = undefined; // Keep it; the next update retains it normally.
        if (lock && !ownerPath && !currentPair && info(join(directory, "versions"))) {
          // Old sw3 crashes kept the prior bundle before the first publication rename.
          const names = readdirSync(join(directory, "versions"));
          if (names.length > APP_VERSIONS_MAX || names.some(n => !/^[a-f0-9]{32}\.json$/.test(n))) throw refused();
          for (const name of names) {
            const path = join(directory, "versions", name); if (info(path)?.isSymbolicLink()) throw refused();
            const stored = JSON.parse(await read(path, VERSION_MAX_BYTES)) as Record<string, unknown>;
            const manifest = typeof stored.manifest === "string" ? parseAppManifest(stored.manifest, id) : null;
            if (stored.version !== 1 || !manifest || typeof stored.html !== "string" || Buffer.byteLength(stored.html) !== manifest.bytes) throw refused();
            const sequence = Number.isSafeInteger(stored.sequence) && (stored.sequence as number) > 0 ? stored.sequence as number : 0;
            if (!previous || sequence > recoverySequence || sequence === recoverySequence && manifest.updatedAt > previous.manifest.updatedAt) {
              previous = { raw: stored.manifest as string, manifest, html: stored.html }; recoverySequence = sequence; recoveryVersion = name;
            }
          }
        }
        if (!currentPair && previous === undefined && lock && !ownerPath && (action === "create" || action === "delete")) previous = null;
        if (!currentPair && !previous && (previous !== null || action === "update" || action === "restore")) throw refused();
        const recoveryPreview = currentPair ? "Keep current version" : previous
          ? `Restore version ${recoveryVersion} because current pair is damaged` : "Move the damaged app directory and all its own files to Trash";
        const targets = [...new Set([directory, lockPath, join(directory, "app.json"), join(directory, "index.html"), ...temporary.map(pin => pin.path), ...(ownerPath ? [ownerPath] : [])])];
        // Legacy empty locks/temps have no owner identity: only the person may
        // authorize their conservative cleanup. Never infer consent from low risk.
        await requireApproval(deps.approval, { sessionId: ctx.sessionId, tool: "app.recover", category: "trust_config", workdir: ctx.workingDir,
          reason: `Recover only this app's interrupted transaction; ${identityReason}. Ensure no other writer is active.`,
          preview: `Recover app ${id}; ${recoveryPreview}; ${identityReason}; discard owned temporary bytes`, targetPaths: targets, affectedResources: targets }, ctx.signal, true);
        if (!same(future(paths.root), root) || !same(future(paths.directory), directory)) throw refused();
        active(ctx); for (const pin of pins) verify(pin, pin.info?.isFile() ? "file" : "dir", !pin.info);
        const replace = (destination: string, value: string) => {
          const path = join(directory, `.app-${randomBytes(16).toString("hex")}.tmp`);
          const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
          try { writeFileSync(fd, value, "utf8"); fsyncSync(fd); } finally { closeSync(fd); }
          renameSync(path, destination);
        };
        if (previous) {
          for (const path of [join(directory, "index.html"), join(directory, "app.json")]) { if (info(path)?.isSymbolicLink()) throw refused(); await admit(path, "file", true); }
          active(ctx); if (!same(future(paths.root), root) || !same(future(paths.directory), directory)) throw refused();
          for (const pin of pins) verify(pin, pin.info?.isFile() ? "file" : "dir", !pin.info);
          replace(join(directory, "index.html"), previous.html); replace(join(directory, "app.json"), previous.raw); }
        else if (previous === null && (action === "create" || action === "delete")) {
          // Even malformed committed bytes belong in Trash, never in unlink cleanup.
          if (info(directory)) {
            for (const name of readdirSync(directory)) {
              if (!["index.html", "app.json"].includes(name) && !/^\.app-[a-f0-9]{32}\.tmp$/.test(name)) throw refused();
              const path = join(directory, name); if (info(path)?.isSymbolicLink()) throw refused(); await admit(path, "file");
            }
            active(ctx); for (const pin of pins) verify(pin, pin.info?.isFile() ? "file" : "dir", !pin.info);
            const result = await trashPaths([directory], ctx.signal); if (!result.ok) throw refused(); recoveryRecycled = true;
          }
          recoveredIncomplete = true;
        }
        if (!recoveredIncomplete) for (const pin of temporary) { verify(pin, "file"); unlinkSync(pin.path); }
        active(ctx); if (!same(future(paths.root), root)) throw refused();
        // Trash is asynchronous; retain the exact lock/owner identity until cleanup.
        for (const pin of pins.filter(pin => pin.path === root || pin.path === lockPath || pin.path === ownerPath))
          verify(pin, pin.info?.isFile() ? "file" : "dir");
        if (ownerPath) { if (info(ownerPath)?.isSymbolicLink()) throw refused(); unlinkSync(ownerPath); }
        if (lock) rmdirSync(lockPath);
        if (previous === null && action === "create" && info(directory) && readdirSync(directory).length === 0) rmdirSync(directory);
        pins.length = 0;
      };
      await cleanLockStages();
      await recover();
      if (recoveredIncomplete && action === "delete") return { id, recycled: recoveryRecycled, ...warnings() };
      const rootPin = await admit(paths.root, "dir", true);
      const directoryPin = await admit(paths.directory, "dir", action === "create");
      if (action === "create" && directoryPin.info) throw refused();
      const directory = directoryPin.path, pagePath = future(join(directory, "index.html")), manifestPath = future(join(directory, "app.json")), versionsDir = future(join(directory, "versions"));
      if (action === "create") { await admit(pagePath, "file", true); await admit(manifestPath, "file", true); }
      let current: Current | undefined;
      if (action !== "create" && !recoveredIncomplete) {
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
      const revisionOrder = new Map<string, { sequence: number; updatedAt: string }>();
      const savedRevisions = new Map<string, string>();
      if (versionsPin.info) {
        const names = readdirSync(versionsDir);
        if (names.length > APP_VERSIONS_MAX || names.some(entry => !/^[a-f0-9]{32}\.json$/.test(entry))) throw refused();
        for (const entry of names) {
          const pin = await admit(join(versionsDir, entry), "file");
          if (!pin.info || pin.info.size > BigInt(VERSION_MAX_BYTES)) throw refused(); versions.push(pin);
          const stored = JSON.parse(await read(pin.path, VERSION_MAX_BYTES)) as Record<string, unknown>;
          const manifest = typeof stored.manifest === "string" ? parseAppManifest(stored.manifest, id) : null;
          if (stored.version !== 1 || !manifest || typeof stored.html !== "string" || Buffer.byteLength(stored.html) !== manifest.bytes) throw refused();
          if (stored.sequence !== undefined && (!Number.isSafeInteger(stored.sequence) || (stored.sequence as number) < 1)) throw refused();
          revisionOrder.set(pin.path, { sequence: stored.sequence as number ?? 0, updatedAt: manifest.updatedAt });
          savedRevisions.set(revisionHash(manifest, stored.html), entry.slice(0, -5));
        }
      }
      if (action === "restore") {
        if (!versions.some(pin => basename(pin.path) === `${revision}.json`)) throw refused();
        const stored = JSON.parse(await read(join(versionsDir, `${revision}.json`), VERSION_MAX_BYTES)) as Record<string, unknown>;
        if (!stored || !["html,manifest,version", "html,manifest,sequence,version"].includes(Object.keys(stored).sort().join()) || stored.version !== 1 || typeof stored.manifest !== "string") throw refused();
        const previous = parseAppManifest(stored.manifest, id);
        if (!previous || typeof stored.html !== "string" || Buffer.byteLength(stored.html) !== previous.bytes) throw refused();
        name = previous.name; html = stored.html; validate(name, html, id);
      }
      const token = randomBytes(16).toString("hex");
      const sequence = Math.max(0, ...[...revisionOrder.values()].map(v => v.sequence)) + 1;
      if (!Number.isSafeInteger(sequence)) throw refused();
      if ((await admit(lockPath, "dir", true)).info) throw refused();
      const existingVersion = current && action !== "delete" ? savedRevisions.get(revisionHash(current.manifest, current.html)) : undefined;
      const nextVersion = current && action !== "delete" && !existingVersion ? join(versionsDir, token + ".json") : undefined;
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
      // Publish the directory only after its complete owner record is fsynced.
      // A crash before rename leaves no ownerless active lock.
      const lockStage = join(root, `.app-lock-stage.${id}.${token}`);
      mkdirSync(lockStage, { mode: 0o700 }); const stageIdentity = lstatSync(lockStage, { bigint: true });
      const stagedOwner = join(lockStage, "owner.json"); let stagedOwnerInfo: BigIntStats | undefined;
      try {
        const fd = openSync(stagedOwner, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
        try {
          stagedOwnerInfo = fstatSync(fd, { bigint: true });
          writeFileSync(fd, JSON.stringify({ version: 2, appId: id, host: ownerIdentity.host, bootId: ownerIdentity.bootId, pid: process.pid, current: current ? { raw: current.raw, html: current.html } : null }), "utf8"); fsyncSync(fd);
        } finally { closeSync(fd); }
        if (info(lockPath)) throw refused();
        renameSync(lockStage, lockPath);
      } catch (error) {
        if (info(lockStage) && identity(lstatSync(lockStage, { bigint: true }), stageIdentity)) {
          const owner = info(stagedOwner);
          if (owner && stagedOwnerInfo && identity(owner, stagedOwnerInfo) && !owner.isSymbolicLink() && owner.nlink === 1n) unlinkSync(stagedOwner);
          if (!readdirSync(lockStage).length) rmdirSync(lockStage);
        }
        throw error;
      }
      const lockIdentity = lstatSync(lockPath, { bigint: true });
      const ownerPin: Pin = { path: join(lockPath, "owner.json"), info: lstatSync(join(lockPath, "owner.json"), { bigint: true }) };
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
          return { id, recycled: true as const, ...warnings() };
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
          const versionStage = stage(nextVersion, JSON.stringify({ version: 1, sequence, manifest: current.raw, html: current.html }));
          stableDirectory();
          // Retention is named in the same approval; never recurse or follow a link.
          const expired = versions.sort((a, b) => revisionOrder.get(a.path)!.sequence - revisionOrder.get(b.path)!.sequence || revisionOrder.get(a.path)!.updatedAt.localeCompare(revisionOrder.get(b.path)!.updatedAt) || a.path.localeCompare(b.path));
          while (expired.length >= APP_VERSIONS_MAX) { const pin = expired.shift()!; verify(pin, "file"); unlinkSync(pin.path); }
          renameSync(versionStage, nextVersion);
        }
        stableDirectory();
        // No await or cancellation boundary between publication and rollback. Each file
        // appears via a same-directory rename of fsynced complete bytes.
        renameSync(pageStage, pagePath);
        try { renameSync(manifestStage, manifestPath); }
        catch (error) { if (rollback) renameSync(rollback, pagePath); else unlinkSync(pagePath); throw error; }
        return { id, ...(existingVersion || nextVersion ? { previousVersion: existingVersion ?? token } : {}), untrusted: true as const, ...warnings() };
      } finally {
        for (const pin of temporary) removeOwned(pin);
        if (created && info(directory) && identity(lstatSync(directory, { bigint: true }), created) && readdirSync(directory).length === 0) rmdirSync(directory);
        if (stillRoot() && info(lockPath) && identity(lstatSync(lockPath, { bigint: true }), lockIdentity)) {
          removeOwned(ownerPin); // Identity survives every earlier cleanup, including failures.
          rmdirSync(lockPath);
        }
      }
    } catch (error) {
      active(ctx); const code = (error as NodeJS.ErrnoException)?.code;
      if (typeof code === "string" && /^E[A-Z]{1,15}$/.test(code) && code !== "ENOENT")
        throw Object.assign(Error(`App mutation refused. (${code})`), { code });
      throw refused();
    }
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
