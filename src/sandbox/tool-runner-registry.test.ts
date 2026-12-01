import { afterEach, expect, it, vi } from "vitest";
import { chmodSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findToolRunner, writeToolRunnerRecord, type ToolRunnerRecord } from "./tool-runner-registry.js";
import type { ProcessIdentity } from "./tool-process-identity.js";

vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs, readdirSync: vi.fn(fs.readdirSync) };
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
