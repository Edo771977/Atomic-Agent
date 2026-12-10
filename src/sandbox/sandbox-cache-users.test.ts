import { afterEach, expect, it, vi } from "vitest";
import { runCacheCensusCommand } from "./sandbox-cache-census-command.js";
import { readPrivateCacheUsageAsync } from "./sandbox-cache-users.js";
vi.mock("./sandbox-cache-census-command.js", () => ({ runCacheCensusCommand: vi.fn() }));
const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
afterEach(() => { Object.defineProperty(process, "platform", platform); vi.resetAllMocks(); });
const response = (pid: number, stdout: string, stderr = "") => ({ pid, stdout, stderr, status: 0 } as Awaited<ReturnType<typeof runCacheCensusCommand>>);
it("excludes only exact Darwin ps observers and retains environment and open-file references", async () => {
  Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  vi.mocked(runCacheCensusCommand).mockResolvedValueOnce(response(101, "101 ps observer\n200 worker PIP_CACHE_DIR=/tmp/lease\n"))
    .mockResolvedValueOnce(response(102, "p200\nn/tmp/lease/cache\n"))
    .mockResolvedValueOnce(response(103, "103 ps observer\n200 worker PIP_CACHE_DIR=/tmp/lease\n"));
  const usage = await readPrivateCacheUsageAsync(1000); expect([...usage.pids]).toEqual([200]); expect(usage.references.join()).toContain("/tmp/lease");
});
it.each(["changed", "partial", "failed"])("does not authorize a negative census after %s evidence", async mode => {
  Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  vi.mocked(runCacheCensusCommand).mockResolvedValueOnce(response(101, "101 observer\n200 worker\n"))
    .mockResolvedValueOnce(mode === "failed" ? { ...response(102, ""), status: 1 } : response(102, "p200\nn/tmp/file\n", mode === "partial" ? "incomplete" : ""))
    .mockResolvedValueOnce(response(103, "103 observer\n201 new worker\n"));
  await expect(readPrivateCacheUsageAsync(1000)).rejects.toThrow();
});

const proc = vi.hoisted(() => ({ active: false, snapshots: 0, mode: "stable", reads: 0 }));
vi.mock("node:fs", async original => {
  const actual = await original<typeof import("node:fs")>();
  const absent = (code: string) => Object.assign(Error("inert proc disappearance"), { code });
  return { ...actual,
    readdirSync: vi.fn((path: unknown, ...args: unknown[]) => {
      if (!proc.active) return Reflect.apply(actual.readdirSync, actual, [path, ...args]);
      if (path === "/proc") {
        proc.snapshots++;
        if (proc.mode === "churn") return proc.snapshots % 2 ? ["200"] : ["201"];
        if (["ENOENT", "ESRCH", "stat disappearance"].includes(proc.mode) && proc.snapshots === 1) return ["200", "201"];
        return ["200"];
      }
      return ["4"];
    }),
    lstatSync: vi.fn((path: unknown, ...args: unknown[]) => proc.active ? { uid: 1000 } : Reflect.apply(actual.lstatSync, actual, [path, ...args])),
    readFileSync: vi.fn((path: unknown, ...args: unknown[]) => {
      if (!proc.active) return Reflect.apply(actual.readFileSync, actual, [path, ...args]);
      if (String(path).endsWith("/stat")) {
        if (String(path).includes("/201/") && proc.mode === "stat disappearance") throw absent("ENOENT");
        const fields = Array<string>(20).fill("0"); fields[0] = "S"; fields[19] = proc.mode === "reused PID" && proc.snapshots === 1 ? "10" : "20";
        return `200 (ordinary process) ${fields.join(" ")}`;
      }
      proc.reads++;
      if (String(path).includes("/201/") && ["ENOENT", "ESRCH"].includes(proc.mode)) throw absent(proc.mode);
      if (proc.mode === "EACCES") throw absent("EACCES");
      return proc.mode === "reused PID" && proc.snapshots === 1 ? "stale-census-reference" : "ordinary argument";
    }),
    readlinkSync: vi.fn((path: unknown, ...args: unknown[]) => proc.active ? "/ordinary/project with spaces" : Reflect.apply(actual.readlinkSync, actual, [path, ...args])),
  };
});
function linuxFixture(mode: string) {
  Object.defineProperty(process, "platform", { ...platform, value: "linux" });
  Object.assign(proc, { active: true, mode, snapshots: 0, reads: 0 });
}
afterEach(() => { proc.active = false; });
it.each(["ENOENT", "ESRCH"])("retries only churn when a listed same-UID process disappears during reads: %s", async code => {
  linuxFixture(code); const usage = await readPrivateCacheUsageAsync(1000);
  expect([...usage.pids]).toEqual([200]); expect(proc.snapshots).toBe(4);
  expect(usage.references).toContain("ordinary argument");
});
it("ignores a proc entry disappearing between directory enumeration and stat", async () => {
  linuxFixture("stat disappearance"); expect([...(await readPrivateCacheUsageAsync(1000)).pids]).toEqual([200]); expect(proc.snapshots).toBe(2);
});
it("retains uncertainty after exactly three changed before/after snapshots", async () => {
  linuxFixture("churn"); await expect(readPrivateCacheUsageAsync(1000)).rejects.toThrow("changed"); expect(proc.snapshots).toBe(6);
});
it("does not retry or admit EACCES on a live same-UID process", async () => {
  linuxFixture("EACCES"); await expect(readPrivateCacheUsageAsync(1000)).rejects.toThrow("inert proc disappearance"); expect(proc.snapshots).toBe(1);
});
it("discards references from a reused PID attempt and accepts the next stable identity", async () => {
  linuxFixture("reused PID"); const usage = await readPrivateCacheUsageAsync(1000);
  expect([...usage.pids]).toEqual([200]); expect(proc.snapshots).toBe(4); expect(usage.references).not.toContain("stale-census-reference");
});
it("accepts an ordinary stable Linux census without retries", async () => {
  linuxFixture("stable"); expect([...(await readPrivateCacheUsageAsync(1000)).pids]).toEqual([200]); expect(proc.snapshots).toBe(2);
});

it("does not export an unsupported synchronous census API on Darwin", async () => {
  const api = await import("./sandbox-cache-users.js"); expect("readPrivateCacheUsage" in api).toBe(false);
});
