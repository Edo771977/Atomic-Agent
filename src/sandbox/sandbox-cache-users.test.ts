import { afterEach, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { readPrivateCacheUsage } from "./sandbox-cache-users.js";
vi.mock("node:child_process", () => ({ spawnSync: vi.fn() }));
const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
afterEach(() => { Object.defineProperty(process, "platform", platform); vi.resetAllMocks(); });
const response = (pid: number, stdout: string, stderr = "") => ({ pid, stdout, stderr, status: 0 } as ReturnType<typeof spawnSync>);
it("excludes only exact Darwin ps observers and retains environment and open-file references", () => {
  Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  vi.mocked(spawnSync).mockReturnValueOnce(response(101, "101 ps observer\n200 worker PIP_CACHE_DIR=/tmp/lease\n"))
    .mockReturnValueOnce(response(102, "p200\nn/tmp/lease/cache\n"))
    .mockReturnValueOnce(response(103, "103 ps observer\n200 worker PIP_CACHE_DIR=/tmp/lease\n"));
  const usage = readPrivateCacheUsage(1000); expect([...usage.pids]).toEqual([200]); expect(usage.references.join()).toContain("/tmp/lease");
});
it.each(["changed", "partial", "failed"])("does not authorize a negative census after %s evidence", mode => {
  Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  vi.mocked(spawnSync).mockReturnValueOnce(response(101, "101 observer\n200 worker\n"))
    .mockReturnValueOnce(mode === "failed" ? { ...response(102, ""), status: 1 } : response(102, "p200\nn/tmp/file\n", mode === "partial" ? "incomplete" : ""))
    .mockReturnValueOnce(response(103, "103 observer\n201 new worker\n"));
  expect(() => readPrivateCacheUsage(1000)).toThrow();
});
