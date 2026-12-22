import { expect, it, vi } from "vitest";
import { ChromeJob } from "./windows-chrome-job.js";
import { stopChrome } from "./spawn-chrome.js";
import { PlaywrightBackend } from "./playwright-backend.js";

function fixture(active: number[], wait = 0, readable = true) {
  const close = vi.fn(), terminate = vi.fn(() => 1);
  const query = vi.fn((_job, _type, out: Buffer) => {
    out.writeUInt32LE(active.shift() ?? 1, 40);
    return Number(readable);
  });
  const api = { WaitForSingleObject: () => wait, TerminateJobObject: terminate,
    QueryInformationJobObject: query, GetExitCodeProcess: () => 1, CloseHandle: close };
  const proc = new ChromeJob(123, api as never, 77n, 88n);
  return { proc, close, terminate, query };
}

it("waits for helpers even after root exit and drains a job only once", async () => {
  const { proc, close, terminate, query } = fixture([1, 1, 0]);
  const exit = vi.fn(); proc.once("exit", exit);
  await Promise.all([stopChrome(proc), stopChrome(proc)]);
  expect(terminate.mock.calls).toEqual([[77n, 1]]);
  expect(query).toHaveBeenCalledTimes(3);
  expect(exit).toHaveBeenCalledTimes(1);
  expect(close.mock.calls).toEqual([[88n], [77n]]);
  expect(proc.kill()).toBe(false);
});
it.each(["query", "root", "helper"])("reports uncertain shutdown on %s and never signals a reused PID", async mode => {
  const { proc, close, terminate } = fixture([mode === "helper" ? 1 : 0], mode === "root" ? 258 : 0, mode !== "query");
  await expect(stopChrome(proc, 0)).rejects.toThrow("uncertain");
  await expect(stopChrome(proc)).rejects.toThrow("uncertain");
  expect(terminate.mock.calls).toEqual([[77n, 1]]);
  expect(close.mock.calls).toEqual([[88n], [77n]]);
});
it("propagates uncertainty through the backend instead of confirming stop", async () => {
  const backend = new PlaywrightBackend({ userDataDir: "unused", channel: "chrome", headless: true, launchTimeoutMs: 1000 });
  const { proc } = fixture([], 0, false);
  Object.assign(backend, { spawnedProc: proc });
  await expect(backend.stopLaunchedBrowser()).rejects.toThrow("uncertain");
});
