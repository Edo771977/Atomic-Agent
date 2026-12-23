import { afterEach, expect, it, vi } from "vitest";
import { runInBrowserScope } from "./browser-run-scope.js";
import { ChromeJob } from "./windows-chrome-job.js";
import { PlaywrightBackend } from "./playwright-backend.js";

afterEach(() => { vi.useRealTimers(); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function fixture(personal: boolean) {
  const connecting = deferred<void>();
  const gate = deferred<never>();
  const close = vi.fn(async () => {});
  const browser = { isConnected: () => true, contexts: () => [context], close };
  const context = { browser: () => browser, pages: () => [{ url: () => "about:blank", isClosed: () => false }], close: vi.fn(async () => {}) };
  const launch = vi.fn(async () => "http://127.0.0.1:42");
  const backend = new PlaywrightBackend({
    channel: "chrome", headless: "auto", userDataDir: "D:\\TESTPR~1\\sub project", launchTimeoutMs: 60_000,
    ...(personal ? { connect: "user-chrome" as const, cdpUrl: "http://127.0.0.1:42" } : { launchChrome: launch }),
    connectOverCdp: vi.fn(async () => { connecting.resolve(); return gate.promise; }),
  });
  return { backend, gate, browser, context, close, launch, connecting: connecting.promise };
}

for (const personal of [true, false]) {
  it.each(["success", "failure", "overlap"])(
    `bounds final shutdown with a pending ${personal ? "personal" : "agent"} connection (%s)`,
    async outcome => {
      vi.useFakeTimers();
      const f = fixture(personal);
      const ready = f.backend.ensureReady();
      const rejected = ready.then(() => false, () => true);
      await f.connecting;
      const normal = outcome === "overlap" ? f.backend.shutdown() : undefined;
      let done = false;
      if (normal) {
        void normal.then(() => { done = true; });
        await vi.advanceTimersByTimeAsync(1_000);
        expect(done).toBe(false);
      }
      const final = f.backend.shutdown({ final: true });
      void final.then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(500);
      expect(done).toBe(true);
      await Promise.all([normal, final]);
      if (outcome === "failure") f.gate.reject(new Error("late failure"));
      else f.gate.resolve(f.browser as never);
      expect(await rejected).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(f.close).toHaveBeenCalledTimes(outcome === "failure" ? 0 : 1);
      expect(f.context.close).not.toHaveBeenCalled();
      await expect(f.backend.currentUrl()).rejects.toThrow(/shut down/);
    },
  );
}

it.each(["disconnect", "window"])("does not await itself on %s", async mode => {
  const f = fixture(false);
  f.gate.resolve(f.browser as never);
  await runInBrowserScope({ sessionId: "test", attended: false }, () => f.backend.ensureReady());
  if (mode === "disconnect") f.browser.isConnected = () => false;
  await runInBrowserScope({ sessionId: "test", attended: true }, () => f.backend.currentUrl());
  expect(f.launch.mock.calls).toEqual([[{ headless: true }], [{ headless: false }]]);
  expect(f.close).toHaveBeenCalledTimes(1);
  await f.backend.shutdown();
});

it("prevents a waiting page operation from using a launch across an offline switch", async () => {
  const f = fixture(false);
  const waiting = f.backend.currentUrl();
  await f.connecting;
  const stopped = f.backend.stopLaunchedBrowser();
  f.gate.resolve(f.browser as never);
  await expect(waiting).rejects.toThrow(/closing/);
  expect(await stopped).toBe(true);
  expect(f.close).toHaveBeenCalledTimes(1);
});

it("drains the pending job once even if a normal close preceded final shutdown", async () => {
  vi.useFakeTimers();
  const close = vi.fn(), terminate = vi.fn(() => 1);
  const api = {
    TerminateJobObject: terminate, QueryInformationJobObject: () => 1,
    WaitForSingleObject: () => terminate.mock.calls.length ? 0 : 258,
    GetExitCodeProcess: () => 1, CloseHandle: close,
  };
  const f = fixture(false);
  const failed = f.backend.ensureReady().then(() => false, () => true);
  await f.connecting;
  const proc = new ChromeJob(123, api as never, 77n, 88n);
  Object.assign(f.backend, { spawnedProc: proc });
  const normal = f.backend.shutdown();
  const final = f.backend.shutdown({ final: true });
  await vi.advanceTimersByTimeAsync(500);
  expect(close.mock.calls).toEqual([[88n], [77n]]);
  f.gate.reject(new Error("late attach failure"));
  await Promise.all([normal, final, f.backend.shutdown({ final: true })]);
  expect(await failed).toBe(true);
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(2);
});
