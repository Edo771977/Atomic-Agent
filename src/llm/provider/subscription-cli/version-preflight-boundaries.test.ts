import { afterEach, describe, expect, it, vi } from "vitest";

import { isOfflineNetwork, setOfflineNetwork } from "../../offline-network.js";
import { claudeCliAdapter } from "./claude-cli-adapter.js";
import { codexCliAdapter } from "./codex-cli-adapter.js";
import type { CliRunner } from "./run-cli-completion.js";
import { SubscriptionCliProvider } from "./subscription-cli-provider.js";
import { checkSubscriptionCli } from "./subscription-cli-status.js";

// Every runner is inert. These tests never spawn a vendor CLI or read its account.
const success = JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "ok", usage: {} });
const answer = (stdout: string) => ({ stdout, stderr: "", exitCode: 0, durationMs: 1 });
const old = { version: "2.1.0", minimum: "2.1.22", outdated: true, message: "Update Claude Code." };
const current = { version: "2.1.328", minimum: "2.1.22", outdated: false, message: null };
const request = { prompt: "inert fixture", maxTokens: 32 };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => {
  setOfflineNetwork(false);
  vi.useRealTimers();
});

describe("version preflight dispatch boundaries", () => {
  it("probes once before buffered and streamed inference, with the trusted adapter and same binary", async () => {
    const calls: string[] = [];
    const versionCheck = vi.fn(async () => { calls.push("version"); return old; });
    const notices: string[] = [];
    const options = {
      id: "fixture", descriptor: claudeCliAdapter, cwd: process.cwd(), binPath: process.execPath,
      extraArgs: ["--fixture-only"], versionCheck, onNotice: (message: string) => notices.push(message),
      runCliImpl: async () => { calls.push("buffered"); return answer(success); },
      streamCliImpl: async function* () { calls.push("stream"); yield success; },
    };
    const provider = new SubscriptionCliProvider(options);
    await provider.complete(request);
    for await (const _chunk of provider.completeStream(request)) { /* drain */ }
    expect(calls).toEqual(["version", "buffered", "stream"]);
    expect(versionCheck).toHaveBeenCalledTimes(1);
    expect(versionCheck).toHaveBeenCalledWith(expect.objectContaining({
      cli: "claude", binary: process.execPath, cwd: process.cwd(), stripEnv: claudeCliAdapter.billingEnvKeys,
    }));
    expect(notices).toEqual([old.message]);
  });

  it("refuses an already canceled request before probing or starting inference", async () => {
    const controller = new AbortController();
    controller.abort();
    const versionCheck = vi.fn(async () => current);
    const runCliImpl = vi.fn(async () => answer(success));
    const options = { id: "fixture", descriptor: claudeCliAdapter, cwd: process.cwd(), versionCheck, runCliImpl };
    await expect(new SubscriptionCliProvider(options).complete({ ...request, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(versionCheck).not.toHaveBeenCalled();
    expect(runCliImpl).not.toHaveBeenCalled();
  });

  it("cancels a waiter promptly without poisoning the shared version probe", async () => {
    const controller = new AbortController();
    const probe = deferred<typeof current>();
    const started = deferred<void>();
    const versionCheck = vi.fn(() => { started.resolve(); return probe.promise; });
    const runCliImpl = vi.fn(async () => answer(success));
    const options = { id: "fixture", descriptor: claudeCliAdapter, cwd: process.cwd(), versionCheck, runCliImpl };
    const provider = new SubscriptionCliProvider(options);
    const canceled = provider.complete({ ...request, signal: controller.signal });
    const outcome = canceled.then(() => "completed", (error: Error) => error.name);
    // Let a baseline without preflight reach its dispatch too, instead of hanging the test.
    await Promise.race([started.promise, canceled.catch(() => {})]);
    controller.abort();
    expect(await Promise.race([outcome, new Promise((resolve) => setTimeout(() => resolve("still waiting"), 100))])).toBe("AbortError");
    expect(runCliImpl).not.toHaveBeenCalled();
    probe.resolve(current);
    await provider.complete(request);
    expect(versionCheck).toHaveBeenCalledTimes(1);
    expect(runCliImpl).toHaveBeenCalledTimes(1);
  });

  it("rechecks offline mode after the asynchronous probe before starting inference", async () => {
    const runCliImpl = vi.fn(async () => answer(success));
    const options = {
      id: "fixture", descriptor: claudeCliAdapter, cwd: process.cwd(), runCliImpl,
      versionCheck: async () => { setOfflineNetwork(true); return current; },
    };
    await expect(new SubscriptionCliProvider(options).complete(request)).rejects.toThrow(/offline/i);
    expect(runCliImpl).not.toHaveBeenCalled();
  });

  it("a notice observer cannot turn the advisory version check into a failed completion", async () => {
    const onNotice = vi.fn(() => { throw new Error("inert observer failure"); });
    const options = {
      id: "fixture", descriptor: claudeCliAdapter, cwd: process.cwd(), versionCheck: async () => old,
      onNotice, runCliImpl: async () => answer(success),
    };
    await expect(new SubscriptionCliProvider(options).complete(request)).resolves.toMatchObject({ content: "ok" });
    expect(onNotice).toHaveBeenCalledTimes(1);
  });

  it.each(["cancel", "offline"] as const)("rechecks %s at the stream continuation boundary", async (stop) => {
    const unsafeDispatches: number[] = [];
    // Explore adjacent microtask interleavings without depending on one
    // particular number of promise reactions inside the preflight.
    for (let depth = 0; depth < 12; depth += 1) {
      setOfflineNetwork(false);
      const controller = new AbortController();
      const schedule = (remaining: number): void => {
        queueMicrotask(() => {
          if (remaining > 0) schedule(remaining - 1);
          else if (stop === "cancel") controller.abort();
          else setOfflineNetwork(true);
        });
      };
      const options = {
        id: "fixture", descriptor: claudeCliAdapter, cwd: process.cwd(),
        versionCheck: async () => { schedule(depth); return current; },
        streamCliImpl: async function* () {
          if (controller.signal.aborted || isOfflineNetwork()) unsafeDispatches.push(depth);
          yield success;
        },
      };
      try {
        for await (const _chunk of new SubscriptionCliProvider(options).completeStream({ ...request, signal: controller.signal })) { /* drain */ }
      } catch (error) {
        if (!(error instanceof Error) || (error.name !== "AbortError" && !/offline/i.test(error.message))) throw error;
      }
    }
    expect(unsafeDispatches).toEqual([]);
  });
});

describe("version status remains advisory", () => {
  const files = { platform: "win32" as const, home: "C:\\inert", env: {}, exists: () => false, readText: () => null };
  it("marks an old signed-in Codex while retaining its login state", async () => {
    const run: CliRunner = async (options) => answer(options.args[0] === "--version" ? "codex-cli 0.121.0" : "Logged in using ChatGPT");
    const status = await checkSubscriptionCli(codexCliAdapter, { ...files, run });
    expect(status).toMatchObject({ state: "ready", signedIn: true, outdated: { minimum: "0.122.0" } });
  });
  it("compares the numeric version core when status includes a prerelease suffix", async () => {
    const run: CliRunner = async (options) => answer(options.args[0] === "--version" ? "codex-cli 0.122.1-beta.1" : "Logged in using ChatGPT");
    const status = await checkSubscriptionCli(codexCliAdapter, { ...files, run });
    expect(status.state).toBe("ready");
    expect(status.outdated).toBeUndefined();
  });
});
