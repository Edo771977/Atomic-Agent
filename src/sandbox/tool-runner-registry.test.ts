import { afterEach, expect, it, vi } from "vitest";
import { chmodSync, closeSync, fstatSync, lstatSync, mkdtempSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findToolRunner, writeToolRunnerRecord, type ToolRunnerRecord } from "./tool-runner-registry.js";
import type { ProcessIdentity } from "./tool-process-identity.js";

vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, readdirSync: vi.fn(fs.readdirSync), lstatSync: vi.fn(fs.lstatSync), openSync: vi.fn(fs.openSync),
    fstatSync: vi.fn(fs.fstatSync), readFileSync: vi.fn(fs.readFileSync), closeSync: vi.fn(fs.closeSync) };
});

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "atag-runtime-")); roots.push(root);
  const registry = join(root, "state", "tool-runners");
  mkdirSync(registry, { recursive: true, mode: 0o700 });
  const record: ToolRunnerRecord = { version: 1, pid: 41, startTime: "boot:123", executionId: "a".repeat(32), stateDir: join(root, "state"), endpoint: "fixture", group: "41", session: "41" };
  const table = new Map<number, ProcessIdentity>([
    [41, { pid: 41, ppid: 1, startTime: "boot:123", group: "41", session: "41" }],
    [42, { pid: 42, ppid: 41, startTime: "boot:124", group: "41", session: "41" }],
    [43, { pid: 43, ppid: 42, startTime: "boot:125", group: "41", session: "41" }],
  ]);
  return { root, registry, record, table };
}
it("finds a live registered ancestor without any environment metadata", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toEqual(f.record);
});
it("ignores a reused PID and a terminated runner", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  f.table.get(41)!.startTime = "boot:999";
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toBeUndefined();
  f.table.delete(41);
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toBeUndefined();
});
it("does not confuse another terminal, desktop or TUI process with a tool child", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  f.table.set(43, { pid: 43, ppid: 1, startTime: "boot:125", group: "90", session: "90" });
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toBeUndefined();
});
it("never searches the working directory for forged records", () => {
  const f = fixture(); writeFileSync(join(f.root, `${f.record.executionId}.json`), JSON.stringify(f.record), { mode: 0o600 });
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toBeUndefined();
});
it.skipIf(process.platform === "win32")("rejects permissive records and directories", () => {
  const f = fixture(); const path = writeToolRunnerRecord(f.registry, f.record);
  chmodSync(path, 0o644);
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toBeUndefined();
  chmodSync(path, 0o600); chmodSync(f.registry, 0o777);
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toBeUndefined();
});
it("keeps verified ancestry even when a later parent is cyclic", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  f.table.get(41)!.ppid = 43;
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toEqual(f.record);
});
it.each(["cycle", "depth"])("refuses an indeterminate %s instead of identifying an unrelated terminal", kind => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  f.table.set(100, { pid: 100, ppid: 101, startTime: "fixture", group: "100", session: "100" });
  for (let pid = 101; pid <= 230; pid++) f.table.set(pid, { pid, ppid: pid + 1, startTime: "fixture" });
  if (kind === "cycle") f.table.get(101)!.ppid = 100;
  expect(() => findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 100 })).toThrow(/indeterminate/i);
});
it("examines a live identity after 4096 stale fixture records", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  for (let i = 0; i < 4096; i++) writeFileSync(join(f.registry, `${i.toString(16).padStart(32, "0")}.json`), JSON.stringify({ ...f.record, pid: 99 }), { mode: 0o600 });
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43 })).toEqual(f.record);
});
it("uses a runner-specific Windows job membership, never an unrelated job", () => {
  const f = fixture(); f.record.job = "Local\\atag-fixture"; writeToolRunnerRecord(f.registry, f.record);
  f.table.get(43)!.ppid = 1;
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "win32", isInJob: () => false })).toBeUndefined();
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "win32", isInJob: (_pid, job) => job === f.record.job })).toEqual(f.record);
});
it("refuses indeterminate Windows membership instead of treating probe failure as a terminal", () => {
  const f = fixture(); f.record.job = `Local\\atag-${f.record.executionId}`; writeToolRunnerRecord(f.registry, f.record);
  f.table.get(43)!.ppid = 1;
  expect(() => findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "win32", isInJob: () => { throw new Error("inert probe unavailable"); } })).toThrow(/indeterminate/i);
});
it("refuses unavailable permission proof for a parsed live identity", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, ownerOnly: (_path, directory) => directory })).toBeUndefined();
  expect(() => findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43,
    ownerOnly: (_path, directory) => { if (!directory) throw new Error("inert permission probe unavailable"); return true; },
  })).toThrow(/indeterminate/i);
});
it("recognizes a reparented POSIX process only in the runner's own session or group", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record); f.table.get(43)!.ppid = 1;
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "darwin" })).toEqual(f.record);
});
it("chooses the nearest registered runner for a nested execution", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  const nearest = { ...f.record, pid: 42, startTime: "boot:124", executionId: "b".repeat(32), group: "42", session: "42" };
  writeToolRunnerRecord(f.registry, nearest);
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "linux" })).toEqual(nearest);
});
it("refuses oversized runner metadata before executing anything", () => {
  const f = fixture();
  expect(() => writeToolRunnerRecord(f.registry, { ...f.record, policyEnv: { ATOMIC_AGENT_POLICY_FILE_PINS: "x".repeat(70000) } })).toThrow(/metadata.*large/i);
});
it("chooses the inner Windows job after detached processes lost their parent chain", () => {
  const f = fixture(); f.record.job = `Local\\atag-${f.record.executionId}`; writeToolRunnerRecord(f.registry, f.record);
  const inner = { ...f.record, pid: 42, startTime: "boot:124", executionId: "b".repeat(32), job: `Local\\atag-${"b".repeat(32)}` };
  writeToolRunnerRecord(f.registry, inner); f.table.get(43)!.ppid = 1;
  const isInJob = (pid: number, job: string) => pid === 43 || pid === 42 && job === f.record.job;
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "win32", isInJob })).toEqual(inner);
});

it.each(["EACCES", "EIO", "ENOTDIR"])("strict discovery refuses %s while legacy discovery keeps its existing result", code => {
  const f = fixture(); const error = Object.assign(new Error("injected enumeration failure"), { code });
  const options = { registryDirs: [f.registry], table: f.table, pid: 43 };
  vi.mocked(readdirSync).mockImplementationOnce(() => { throw error; });
  expect(findToolRunner(options)).toBeUndefined();
  vi.mocked(readdirSync).mockImplementationOnce(() => { throw error; });
  expect(() => findToolRunner({ ...options, strictDiscovery: true })).toThrow(/discovery.*indeterminate/i);
});

it("strict discovery accepts an empty registry and an uncreated registry as verified absence", () => {
  const f = fixture();
  for (const dir of [f.registry, join(f.root, "not-created")]) {
    expect(findToolRunner({ registryDirs: [dir], table: f.table, pid: 43, strictDiscovery: true })).toBeUndefined();
  }
});

const recordIO = { lstatSync, openSync, fstatSync, readFileSync, closeSync };
it.each(Object.keys(recordIO) as Array<keyof typeof recordIO>)("strict record proof refuses %s I/O failure before metadata is returned", async operation => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, ownerOnly: () => true };
  const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
  const fault = () => vi.mocked(recordIO[operation]).mockImplementationOnce((...args: unknown[]) => {
    if (operation === "closeSync") actual.closeSync(args[0] as number);
    throw Object.assign(new Error("injected record I/O failure"), { code: "EACCES" });
  });
  fault(); expect(findToolRunner(options)).toBeUndefined();
  fault(); expect(() => findToolRunner({ ...options, strictDiscovery: true })).toThrow(/indeterminate/i);
});

it.each(["ENOENT", "EIO"])("strict record proof refuses an enumerated record whose open reports %s", code => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, ownerOnly: () => true };
  const fault = () => vi.mocked(openSync).mockImplementationOnce(() => { throw Object.assign(new Error("injected record open failure"), { code }); });
  fault(); expect(findToolRunner(options)).toBeUndefined();
  fault(); expect(() => findToolRunner({ ...options, strictDiscovery: true })).toThrow(/indeterminate/i);
});

it.each(["malformed", "shape", "oversized", "not-file"])("strict record proof refuses unverifiable %s data without changing legacy handling", kind => {
  const f = fixture(); const path = writeToolRunnerRecord(f.registry, f.record);
  if (kind === "not-file") { rmSync(path); mkdirSync(path); }
  else writeFileSync(path, kind === "malformed" ? "{" : kind === "shape" ? "null" : " ".repeat(65537));
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, ownerOnly: () => true };
  expect(findToolRunner(options)).toBeUndefined();
  expect(() => findToolRunner({ ...options, strictDiscovery: true })).toThrow(/indeterminate/i);
});

it.each(["directory", "record"])("strict record proof refuses a negative %s permission attestation", target => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, ownerOnly: (_path: string, directory: boolean) => directory !== (target === "directory") };
  expect(findToolRunner(options)).toBeUndefined();
  expect(() => findToolRunner({ ...options, strictDiscovery: true })).toThrow(/indeterminate/i);
});

it("strict record proof still permits verified stale records and an unrelated operator", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, strictDiscovery: true };
  f.table.get(41)!.startTime = "boot:reused";
  expect(findToolRunner(options)).toBeUndefined();
  f.table.delete(41);
  expect(findToolRunner(options)).toBeUndefined();
  f.table.set(41, { pid: 41, ppid: 1, startTime: f.record.startTime, group: "41", session: "41" });
  f.table.set(43, { pid: 43, ppid: 1, startTime: "boot:125", group: "90", session: "90" });
  expect(findToolRunner({ ...options, platform: "linux" })).toBeUndefined();
});

it("strict record proof keeps positive containment even beside unverifiable metadata", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  writeFileSync(join(f.registry, `${"b".repeat(32)}.json`), "{", { mode: 0o600 });
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "linux", strictDiscovery: true })).toEqual(f.record);
});

it.each(["missing-job", "invalid-job", "mismatched-job", "missing-private-group", "missing-own-group"])("strict record proof refuses incomplete containment data: %s", kind => {
  const f = fixture();
  if (kind === "invalid-job") f.record.job = "Local\\invalid";
  if (kind === "mismatched-job") f.record.job = `Local\\atag-${"b".repeat(32)}`;
  if (kind === "missing-private-group") { f.record.group = "90"; f.record.session = "90"; }
  writeToolRunnerRecord(f.registry, f.record);
  f.table.set(43, { pid: 43, ppid: 1, startTime: "boot:125", ...(kind === "missing-own-group" ? {} : { group: "90", session: "90" }) });
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, ownerOnly: () => true,
    platform: (kind.includes("group") ? "linux" : "win32") as NodeJS.Platform, isInJob: () => false };
  expect(findToolRunner(options)).toBeUndefined();
  expect(() => findToolRunner({ ...options, strictDiscovery: true })).toThrow(/indeterminate/i);
});

function windowsRootFixture() {
  const f = fixture();
  f.record.job = `Local\\atag-${f.record.executionId}`;
  writeFileSync(join(f.registry, `${f.record.executionId}.json`), JSON.stringify(f.record), { mode: 0o600 });
  f.table.get(43)!.ppid = 4;
  f.table.set(4, { pid: 4, ppid: 0, startTime: "system" });
  f.table.set(0, { pid: 0, ppid: 0, startTime: "idle" });
  return { ...f, options: {
    registryDirs: [f.registry],
    table: f.table,
    pid: 43,
    platform: "win32" as const,
    strictDiscovery: true,
    ownerOnly: vi.fn((_path: string, _directory: boolean) => true),
    isInJob: vi.fn((_pid: number, _job: string) => false),
  } };
}

it.each(["live", "stale"])("treats the Windows Idle root as the end of ancestry with a verified %s record", status => {
  const f = windowsRootFixture();
  if (status === "stale") f.table.get(41)!.startTime = "reused";
  expect(findToolRunner(f.options)).toBeUndefined();
  expect(f.options.ownerOnly.mock.calls).toEqual([
    [f.registry, true], [join(f.registry, `${f.record.executionId}.json`), false],
  ]);
  expect(f.options.isInJob.mock.calls).toEqual(status === "live" ? [[43, f.record.job]] : []);
});

it("still requires a determinate Windows record and Job check with an Idle root", () => {
  const f = windowsRootFixture();
  f.options.isInJob.mockReturnValueOnce(true);
  expect(findToolRunner(f.options)).toEqual(f.record);
  f.options.isInJob.mockImplementationOnce(() => { throw new Error("synthetic Job probe failure"); });
  expect(() => findToolRunner(f.options)).toThrow(/indeterminate/i);
  f.options.ownerOnly.mockReturnValueOnce(true).mockReturnValueOnce(false);
  expect(() => findToolRunner(f.options)).toThrow(/indeterminate/i);
  expect(f.options.isInJob).toHaveBeenCalledTimes(2);
});

it("still refuses a Windows cycle between nonzero PIDs with an Idle row elsewhere", () => {
  const f = windowsRootFixture();
  f.table.get(43)!.ppid = 44;
  f.table.set(44, { pid: 44, ppid: 43, startTime: "other" });
  expect(() => findToolRunner(f.options)).toThrow(/indeterminate/i);
  expect(f.options.isInJob).toHaveBeenCalledWith(43, f.record.job);
});

it("strict record proof permits verified negative Windows Job membership", () => {
  const f = fixture(); f.record.job = `Local\\atag-${f.record.executionId}`; writeToolRunnerRecord(f.registry, f.record);
  f.table.get(43)!.ppid = 1;
  expect(findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "win32", strictDiscovery: true, isInJob: () => false })).toBeUndefined();
});

it.each(["reused-false", "reused-throw", "gone-false", "gone-throw"])("strict record proof authenticates metadata before trusting stale identity: %s", kind => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  if (kind.startsWith("reused")) f.table.get(41)!.startTime = "boot:reused";
  else f.table.delete(41);
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, ownerOnly: (_path: string, directory: boolean) => {
    if (directory) return true;
    if (kind.endsWith("throw")) throw new Error("record permission unavailable");
    return false;
  } };
  expect(findToolRunner(options)).toBeUndefined();
  expect(() => findToolRunner({ ...options, strictDiscovery: true })).toThrow(/indeterminate/i);
});

it.each(["live", "stale"])("does not follow a reused Windows parent PID into an apparent cycle (%s record)", status => {
  const f = fixture();
  f.record.job = `Local\\atag-${f.record.executionId}`;
  writeToolRunnerRecord(f.registry, f.record);
  f.table.set(43, { pid: 43, ppid: 42, startTime: "133000000000000200" });
  f.table.set(42, { pid: 42, ppid: 10, startTime: "133000000000000100" });
  // Windows retains the original numeric ParentProcessId after its parent exits.
  // PID 10 now belongs to a newer process whose own parent happens to be 42.
  f.table.set(10, { pid: 10, ppid: 42, startTime: "133000000000000300" });
  if (status === "stale") f.table.get(41)!.startTime = "expired";
  const options = { registryDirs: [f.registry], table: f.table, pid: 43, platform: "win32" as const, strictDiscovery: true, isInJob: () => false, ownerOnly: () => true };
  expect(findToolRunner(options)).toBeUndefined();
  if (status === "live") {
    expect(findToolRunner({ ...options, isInJob: () => true })).toEqual(f.record);
    expect(() => findToolRunner({ ...options, isInJob: () => { throw Error("unavailable"); } })).toThrow(/indeterminate/);
  }
});

it("keeps refusing a Windows cycle when creation identities cannot establish PID reuse", () => {
  const f = fixture(); writeToolRunnerRecord(f.registry, f.record);
  f.table.set(43, { pid: 43, ppid: 42, startTime: "unknown" });
  f.table.set(42, { pid: 42, ppid: 43, startTime: "unknown" });
  expect(() => findToolRunner({ registryDirs: [f.registry], table: f.table, pid: 43, platform: "win32", strictDiscovery: true, ownerOnly: () => true })).toThrow(/indeterminate/);
});
