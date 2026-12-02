import { afterEach, describe, expect, it, vi } from "vitest";

import { cliChildEnv } from "./cli-child-env.js";
import { checkCliVersionOnce, resetCliVersionChecks, type CliVersionCheckInput } from "./cli-version-check.js";
import type { CliRunOptions, CliRunOutcome, CliRunner } from "./run-cli-completion.js";

const answer = (stdout: string): CliRunOutcome => ({ stdout, stderr: "", exitCode: 0, durationMs: 1 });
const input = (run: CliRunner, overrides: Partial<CliVersionCheckInput> = {}): CliVersionCheckInput => ({
  cli: "claude", productName: "Claude Code", binary: "./fixture-cli", cwd: "/inert/a", run,
  installHint: "inert install advice", authHint: "inert sign-in advice", stripEnv: [], platform: "linux", ...overrides,
});

afterEach(() => { resetCliVersionChecks(); vi.useRealTimers(); });

describe("bounded version probe", () => {
  it("aborts the child at the shared deadline, while returning an unknown verdict", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const run: CliRunner = (options) => { signal = options.signal; return new Promise(() => {}); };
    const pending = checkCliVersionOnce(input(run));
    await vi.advanceTimersByTimeAsync(2999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ version: null, outdated: false, message: null });
    expect(signal?.aborted).toBe(true);
  });

  it("never permits an override to hold inference beyond the 3-second cap", async () => {
    vi.useFakeTimers();
    const run: CliRunner = () => new Promise(() => {});
    const pending = checkCliVersionOnce(input(run, { timeoutMs: 60_000 }));
    const done = vi.fn();
    void pending.then(done);
    await vi.advanceTimersByTimeAsync(3000);
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ version: null, outdated: false }));
  });

  it("does not reuse a relative binary verdict across working directories or platforms", async () => {
    const run = vi.fn(async (_options: CliRunOptions) => answer("2.1.328"));
    await checkCliVersionOnce(input(run));
    await checkCliVersionOnce(input(run));
    await checkCliVersionOnce(input(run, { cwd: "/inert/b" }));
    await checkCliVersionOnce(input(run, { platform: "win32" }));
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("uses only --version and the same credential filter with an explicit adapter identity", async () => {
    const base = {
      PATH: "/inert/bin", CODEX_HOME: "/inert/codex", CLAUDE_CONFIG_DIR: "/inert/claude",
      NODE_EXTRA_CA_CERTS: "/inert/ca.pem", DO_NOT_TRACK: "1",
      ATOMIC_AGENT_API_KEY: "inert-owner-secret-123456", ATOMIC_AGENT_LAUNCH_TOKEN: "inert-launch-secret-123456",
      OPENAI_API_KEY: "inert-provider-secret-123456", CLAUDE_CODE_OAUTH_TOKEN: "inert-claude-seat-123456",
    };
    const calls: CliRunOptions[] = [];
    const envs: NodeJS.ProcessEnv[] = [];
    const run: CliRunner = async (options) => {
      calls.push(options);
      envs.push(cliChildEnv(options.stripEnv, base, options.subscriptionCli));
      return answer("2.1.328");
    };
    await checkCliVersionOnce(input(run));
    await checkCliVersionOnce(input(run, { cli: "codex" }));
    expect(calls.map((call) => call.subscriptionCli)).toEqual(["claude", "codex"]);
    for (const call of calls) {
      expect(call.args).toEqual(["--version"]);
      expect(call.input).toBeUndefined();
      expect(call.maxOutputBytes).toBe(64 * 1024);
    }
    for (const env of envs) {
      expect(env).toMatchObject({ CODEX_HOME: base.CODEX_HOME, CLAUDE_CONFIG_DIR: base.CLAUDE_CONFIG_DIR, NODE_EXTRA_CA_CERTS: base.NODE_EXTRA_CA_CERTS, DO_NOT_TRACK: "1" });
      expect(env.ATOMIC_AGENT_API_KEY).toBeUndefined();
      expect(env.ATOMIC_AGENT_LAUNCH_TOKEN).toBeUndefined();
      expect(env.OPENAI_API_KEY).toBeUndefined();
    }
    expect(envs[0]?.CLAUDE_CODE_OAUTH_TOKEN).toBe(base.CLAUDE_CODE_OAUTH_TOKEN);
    expect(envs[1]?.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
  });
});
