/** #1691 sw3: canonical inert data and content-specific, session-local trust. */
import { replacementPreview } from "./scenario-replacement.js";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, renameSync, unlinkSync, writeFileSync, type BigIntStats } from "node:fs";
import { join } from "node:path";
import { requireApproval } from "../../approval/dangerous-tool.js";
import { isInside } from "../../approval/fanout-scope.js";
import { canonicalTurnWritePath } from "../../approval/turn-write-grants.js";
import { requireFsApproval, type FsDangerousToolOptions } from "../os/fs/fs-require-approval.js";
import type { AppReadDependencies } from "../app/app-reader.js";
import type { ToolContext } from "../tool-registry.js";
import { parseScenarioContract, type ScenarioContract } from "./scenario-contract.js";

export const SCENARIO_STORE_MAX = 50;
const MAX_BYTES = SCENARIO_STORE_MAX * 262144 + 1024;
export interface ScenarioStoreDependencies extends Omit<AppReadDependencies, "maskOutput"> { approval: FsDangerousToolOptions }
const refused = () => Error("Scenario store refused.");
const equal = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
const nativeKey = (s: string) => process.platform === "win32" || process.platform === "darwin" ? s.toLowerCase() : s;
const inside = (a: string, b: string) => isInside(nativeKey(a), nativeKey(b));
function native(path: string): string {
  if (/^(?:\\\\|\/\/)/.test(path)) throw refused();
  const resolved = canonicalTurnWritePath(path);
  if (/^(?:\\\\|\/\/)/.test(resolved)) throw refused(); return resolved;
}
function stat(path: string): BigIntStats | undefined {
  try { return lstatSync(path, { bigint: true }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error; }
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") return "{" + Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
  return JSON.stringify(value);
}
export const serializeScenario = (scenario: Readonly<ScenarioContract>) => canonical(scenario);
export const scenarioDigest = (scenario: Readonly<ScenarioContract>) => createHash("sha256").update(canonical(scenario)).digest("hex");
function parse(raw: string): Readonly<ScenarioContract> {
  const scenario = parseScenarioContract(raw); if (!scenario) throw refused(); return scenario;
}

export function createScenarioStore(deps: ScenarioStoreDependencies) {
  if ([deps.stateDir, deps.memoryEnabled, deps.readRoots, deps.protectedInputs, deps.checkRead].some(fn => typeof fn !== "function") || deps.approval?.approvalRequired !== true || !deps.approval.approvals) throw refused();
  // Never deserialize trust from disk. Restart requires another explicit decision.
  const trusts = new Map<string, string>();
  const active = (ctx: ToolContext) => {
    let enabled = false; try { enabled = deps.memoryEnabled(ctx) === true; } catch { /* unknown refuses */ }
    if (ctx.signal.aborted || ctx.incognito === true || !enabled) throw refused();
  };
  async function load(ctx: ToolContext) {
    active(ctx); const state = native(deps.stateDir(ctx)), directory = join(state, "scenarios"), file = join(directory, "store.json");
    const corrupt = () => Error(`Scenario store is corrupt. File: ${file}. After explicit approval, rename this file to a separate backup (for example store.corrupt.json), then retry. Do not overwrite an existing backup.`);
    const inspect = () => {
      active(ctx); if (nativeKey(native(directory)) !== nativeKey(directory) || nativeKey(native(file)) !== nativeKey(file)) throw refused();
      if (!deps.readRoots(ctx).map(native).some(root => inside(root, file))) throw refused();
      const dirInfo = stat(directory), info = stat(file);
      if (dirInfo && (!dirInfo.isDirectory() || dirInfo.isSymbolicLink()) || info && (!info.isFile() || info.isSymbolicLink() || info.nlink > 1n || info.size > BigInt(MAX_BYTES))) throw refused();
      for (const input of [...deps.protectedInputs(), ...(deps.approval.trustConfigPaths ?? [])]) {
        const path = native(input), other = stat(path);
        if (inside(path, file) || info && other && info.dev === other.dev && info.ino === other.ino) throw refused();
      }
      return { dirInfo, info };
    };
    const before = inspect();
    if (await deps.checkRead("scenario.store", { path: file }, ctx, "os.fs.read") !== null) throw refused();
    const verify = () => {
      const after = inspect();
      if (Boolean(before.info) !== Boolean(after.info) || Boolean(before.dirInfo) !== Boolean(after.dirInfo) ||
          before.info && after.info && !equal(before.info, after.info) || before.dirInfo && after.dirInfo && (before.dirInfo.dev !== after.dirInfo.dev || before.dirInfo.ino !== after.dirInfo.ino)) throw refused();
    };
    verify(); let raw = "";
    if (before.info) {
      const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        if (!equal(fstatSync(fd, { bigint: true }), before.info)) throw refused();
        const bytes = Buffer.alloc(Number(before.info.size) + 1); let used = 0, count: number;
        while (used < bytes.length && (count = readSync(fd, bytes, used, bytes.length - used, used)) > 0) used += count;
        if (used !== Number(before.info.size) || !equal(fstatSync(fd, { bigint: true }), before.info)) throw refused();
        try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used)); } catch { throw corrupt(); }
      } finally { closeSync(fd); }
      verify();
    }
    let scenarios: Readonly<ScenarioContract>[] = [];
    if (raw) {
      let stored: Record<string, unknown>;
      try { stored = JSON.parse(raw) as Record<string, unknown>; } catch { throw corrupt(); }
      if (stored && Number.isSafeInteger(stored.version) && (stored.version as number) > 1) throw Error(`Scenario store version is unsupported. File: ${file}. Use compatible software; preserve this file unchanged.`);
      if (!stored || Object.keys(stored).sort().join() !== "scenarios,version" || stored.version !== 1 || !Array.isArray(stored.scenarios) || stored.scenarios.length > SCENARIO_STORE_MAX) throw corrupt();
      try { scenarios = stored.scenarios.map(value => parse(JSON.stringify(value))); } catch { throw corrupt(); }
      if (new Set(scenarios.map(s => s.name)).size !== scenarios.length) throw corrupt();
    } else if (before.info) throw corrupt();
    return { file, directory, scenarios, verify };
  }
  const trustKey = (file: string, name: string, ctx: ToolContext) => JSON.stringify([ctx.sessionId, nativeKey(file), name]);
  const get = async (name: string, ctx: ToolContext) => {
    const snapshot = await load(ctx), scenario = snapshot.scenarios.find(s => s.name === name); if (!scenario) throw refused();
    const hash = scenarioDigest(scenario), key = trustKey(snapshot.file, name, ctx);
    const trusted = trusts.get(key) === hash; if (!trusted) trusts.delete(key);
    return Object.freeze({ scenario, hash, trusted });
  };
  return {
    /** Explicit human import never inherits even an identical previous content decision. */
    forgetTrust: async (name: string, ctx: ToolContext) => {
      const snapshot = await load(ctx);
      trusts.delete(trustKey(snapshot.file, name, ctx));
    },
    list: async (ctx: ToolContext) => (await load(ctx)).scenarios.map(s => s.name).sort(),
    get,
    save: async (raw: string, ctx: ToolContext, source?: {
      present(preview: string): void;
      verify(): Promise<void>;
    }) => {
      active(ctx); const scenario = parse(raw);
      // JSON escapes unpaired surrogates: validate exactly the encoded representation
      // that load() will parse, before approval or opening any write target.
      parse(canonical(scenario));
      const snapshot = await load(ctx);
      const scenarios = snapshot.scenarios.filter(s => s.name !== scenario.name); scenarios.push(scenario);
      if (scenarios.length > SCENARIO_STORE_MAX) throw refused();
      scenarios.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      const bytes = canonical({ version: 1, scenarios }); if (Buffer.byteLength(bytes) > MAX_BYTES) throw refused();
      const previous = snapshot.scenarios.find(s => s.name === scenario.name);
      const digest = scenarioDigest(scenario);
      const preview = previous ? replacementPreview(previous, scenario, scenarioDigest(previous), digest) : digest;
      if (previous) source?.present(preview);
      await requireFsApproval(deps.approval, { kind: "write", paths: [snapshot.file], targetPaths: [snapshot.file], sessionId: ctx.sessionId,
        tool: "scenario.store", reason: "Save inert scenario data", preview, ...(previous ? { oneShot: true as const } : {}), workingDir: ctx.workingDir, trustConfigPaths: deps.approval.trustConfigPaths }, ctx.signal);
      if (previous && source) await source.verify();
      snapshot.verify();
      if (!stat(snapshot.directory)) mkdirSync(snapshot.directory, { mode: 0o700 });
      const temporary = join(snapshot.directory, `.scenario-${randomBytes(16).toString("hex")}.tmp`);
      const fd = openSync(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
      let staged: BigIntStats | undefined;
      try {
        staged = fstatSync(fd, { bigint: true }); writeFileSync(fd, bytes, "utf8"); fsyncSync(fd); closeSync(fd);
        active(ctx); if (nativeKey(native(snapshot.directory)) !== nativeKey(snapshot.directory)) throw refused();
        // No await after the revision check: concurrent saves cannot overwrite a stale view.
        if (previous) snapshot.verify();
        const current = stat(snapshot.file);
        if (current && (current.isSymbolicLink() || current.nlink > 1n)) throw refused();
        renameSync(temporary, snapshot.file);
      } finally {
        try { closeSync(fd); } catch { /* already closed after fsync */ }
        const remaining = stat(temporary);
        if (remaining && staged && remaining.dev === staged.dev && remaining.ino === staged.ino && !remaining.isSymbolicLink() && nativeKey(native(snapshot.directory)) === nativeKey(snapshot.directory)) unlinkSync(temporary);
      }
      const key = trustKey(snapshot.file, scenario.name, ctx); if (source || trusts.get(key) !== digest) trusts.delete(key);
      return { name: scenario.name, hash: scenarioDigest(scenario), untrusted: true as const };
    },
    trust: async (name: string, ctx: ToolContext) => {
      const before = await get(name, ctx);
      await requireApproval(deps.approval, { sessionId: ctx.sessionId, tool: "scenario.trust", category: "other", askEveryLevel: true,
        reason: "Trust this exact scenario content; every browser step retains its existing guards", preview: before.hash + "\n" + canonical(before.scenario), workdir: ctx.workingDir }, ctx.signal, true);
      const after = await get(name, ctx); if (after.hash !== before.hash) throw refused();
      const snapshot = await load(ctx); if (scenarioDigest(snapshot.scenarios.find(s => s.name === name)!) !== before.hash) throw refused();
      trusts.set(trustKey(snapshot.file, name, ctx), before.hash);
      return Object.freeze({ ...after, trusted: true });
    },
  };
}
