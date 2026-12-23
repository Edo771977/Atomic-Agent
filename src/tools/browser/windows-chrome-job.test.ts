import { runInBrowserScope } from "./browser-run-scope.js";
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
  expect(close).not.toHaveBeenCalled();
  await expect(stopChrome(proc, 0)).rejects.toThrow(/retry/i);
  proc.dispose();
  proc.dispose();
  expect(terminate.mock.calls).toEqual([[77n, 1]]);
  expect(close.mock.calls).toEqual([[88n], [77n]]);
});
it("propagates uncertainty through the backend instead of confirming stop", async () => {
  const backend = new PlaywrightBackend({ userDataDir: "unused", channel: "chrome", headless: true, launchTimeoutMs: 1000 });
  const { proc } = fixture([], 0, false);
  Object.assign(backend, { spawnedProc: proc });
  await expect(backend.stopLaunchedBrowser()).rejects.toThrow("uncertain");
  proc.dispose();
});


function recovery() {
  const { proc, query, close } = fixture([], 0, false);
  const launch = vi.fn(async () => "http://127.0.0.1:42");
  const browser = { isConnected: () => true, contexts: () => [context], close: vi.fn(async () => {}) };
  const context = { browser: () => browser, pages: () => [], close: vi.fn(async () => {}) };
  const backend = new PlaywrightBackend({ userDataDir: "unused", channel: "chrome", headless: "auto",
    launchTimeoutMs: 1000, launchChrome: launch, connectOverCdp: async () => browser as never });
  Object.assign(backend, { context, ready: Promise.resolve(), spawnedProc: proc, launchedHeadless: true });
  const drained = () => query.mockImplementation((_job, _type, out) => { out.writeUInt32LE(0, 40); return 1; });
  return { backend, drained, launch, close, context, browser, proc, query };
}

it.each(["offline", "window", "disconnect", "concurrent"])("can retry after an uncertain %s stop", async mode => {
  const { backend, drained, launch, close, context, browser } = recovery();
  const attended = <T>(fn: () => T) => runInBrowserScope({ sessionId: "test", attended: true }, fn);
  if (mode === "disconnect") browser.isConnected = () => false;
  const stop = mode === "offline" ? backend.stopLaunchedBrowser() :
    mode === "concurrent" ? Promise.all([backend.shutdown(), backend.shutdown()]) :
    attended(() => backend.currentUrl());
  await expect(stop).rejects.toThrow("uncertain");
  expect(context.close).toHaveBeenCalledTimes(1);
  await expect(backend.ensureReady()).rejects.toThrow(/retry/i);
  expect(launch).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  drained();
  await attended(() => Promise.all([backend.ensureReady(), backend.ensureReady()]));
  expect(launch.mock.calls).toEqual([[{ headless: false }]]);
  expect(close.mock.calls).toEqual([[88n], [77n]]);
  await backend.shutdown();
});

it("reaps helpers when the root exits unexpectedly and releases each handle once", async () => {
  vi.useFakeTimers();
  try {
    const { proc, close, terminate } = fixture([0]);
    const exited = vi.fn(); proc.on("exit", exited);
    await vi.advanceTimersByTimeAsync(30);
    await Promise.all([proc.stop(0), proc.stop(0)]);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(exited).toHaveBeenCalledTimes(1);
    expect(close.mock.calls).toEqual([[88n], [77n]]);
  } finally { vi.useRealTimers(); }
});

it("keeps checking a late exit and disposes at runtime end without claiming success", async () => {
  vi.useFakeTimers();
  try {
    const late = recovery(), final = recovery();
    await expect(late.backend.shutdown()).rejects.toThrow("uncertain");
    late.drained();
    await vi.advanceTimersByTimeAsync(500);
    expect(late.close.mock.calls).toEqual([[88n], [77n]]);
    await expect(final.backend.shutdown({ final: true })).rejects.toThrow("uncertain");
    expect(final.close.mock.calls).toEqual([[88n], [77n]]);
    await expect(final.backend.ensureReady()).rejects.toThrow();
    expect(final.launch).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it("keeps a still active helper out of a second launch until confirmed empty", async () => {
  const { backend, drained, launch, close, query } = recovery();
  await expect(backend.shutdown()).rejects.toThrow("uncertain");
  query.mockImplementation((_job, _type, out) => { out.writeUInt32LE(1, 40); return 1; });
  await expect(backend.ensureReady()).rejects.toThrow(/retry/i);
  expect(launch).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  drained();
  await backend.ensureReady();
  expect(launch).toHaveBeenCalledTimes(1);
  expect(close.mock.calls).toEqual([[88n], [77n]]);
  await backend.shutdown();
});
