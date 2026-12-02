import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  platform: "linux" as NodeJS.Platform,
  environments: [] as NodeJS.ProcessEnv[],
  toolchainCalls: 0,
}));
vi.mock("../../../config/index.js", () => ({ getConfig: () => ({ llm: { providers: [] } }) }));
vi.mock("./host-environment.js", () => ({ hostPlatform: () => state.platform }));
vi.mock("./windows-cli-shim.js", () => ({ resolveWindowsCliInvocation: (options: { binary: string; args: readonly string[] }) => ({ command: options.binary, args: options.args }) }));
vi.mock("../../../sandbox/command-toolchain-env.js", () => ({
  withToolchainEnv: (env: NodeJS.ProcessEnv) => {
    state.toolchainCalls += 1;
    return { ...env, PATH: `${env.PATH}:/inert/toolchain/node/bin`, npm_config_yes: "true", INJECTED_SECRET: "inert-must-not-pass" };
  },
}));
vi.mock("../../../sandbox/command-runner.js", () => ({
  runCommand: async (_command: string, _args: readonly string[], options: { env: NodeJS.ProcessEnv }) => {
    state.environments.push(options.env);
    return { stdout: "", stderr: "", exitCode: 0, durationMs: 1, timedOut: false, truncated: false, inputTruncated: false };
  },
}));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (_command: string, _args: readonly string[], options: { env: NodeJS.ProcessEnv }) => {
      state.environments.push(options.env);
      const child = Object.assign(new EventEmitter(), { pid: 4242, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
      setImmediate(() => { child.stdout.end(); child.stderr.end(); child.emit("close", 0, null); });
      return child;
    },
  };
});

import { runCliCommand } from "./run-cli-completion.js";
import { streamCliCommand } from "./stream-cli-completion.js";

beforeEach(() => {
  state.platform = "linux";
  state.environments = [];
  state.toolchainCalls = 0;
  for (const [key, value] of Object.entries({
    PATH: "/existing/bin", HOME: "/inert/home", CLAUDE_CONFIG_DIR: "/inert/claude", CODEX_HOME: "/inert/codex",
    NODE_EXTRA_CA_CERTS: "/inert/ca.pem", DISABLE_TELEMETRY: "1", DO_NOT_TRACK: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    CLAUDE_CODE_OAUTH_TOKEN: "inert-own-seat-123456", OPENAI_API_KEY: "inert-provider-key-123456",
    ATOMIC_AGENT_API_KEY: "inert-owner-key-123456", ATOMIC_AGENT_LAUNCH_TOKEN: "inert-launch-key-123456",
    ORDINARY: "inert-not-admitted", npm_config_yes: "",
  })) vi.stubEnv(key, value);
});
afterEach(() => vi.unstubAllEnvs());

const options = (cli: "claude" | "codex") => ({ binary: "/inert/cli/fixture", args: ["--version"], cwd: process.cwd(), timeoutMs: 1000, maxOutputBytes: 1024, installHint: "inert", authHint: "inert", subscriptionCli: cli });

describe("both runner environments retain the fork boundary", () => {
  it.each(["claude", "codex"] as const)("appends Node PATH only for %s while retaining its own authentication", async (cli) => {
    await runCliCommand(options(cli));
    for await (const _line of streamCliCommand(options(cli))) { /* drain the inert child */ }
    expect(state.environments).toHaveLength(2);
    expect(state.toolchainCalls).toBe(2);
    for (const env of state.environments) {
      expect(env.PATH).toBe("/existing/bin:/inert/cli:/inert/toolchain/node/bin");
      expect(env).toMatchObject({ CLAUDE_CONFIG_DIR: "/inert/claude", CODEX_HOME: "/inert/codex", NODE_EXTRA_CA_CERTS: "/inert/ca.pem", DISABLE_TELEMETRY: "1", DO_NOT_TRACK: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ATOMIC_AGENT_TOOL_CHILD: "1" });
      expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe(cli === "claude" ? "inert-own-seat-123456" : undefined);
      for (const name of ["OPENAI_API_KEY", "ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_LAUNCH_TOKEN", "ORDINARY", "INJECTED_SECRET"]) expect(env[name], name).toBeUndefined();
      expect(env.npm_config_yes).not.toBe("true");
    }
  });

  it("does not widen the Windows toolchain PATH", async () => {
    state.platform = "win32";
    vi.stubEnv("PATH", "C:\\existing");
    const input = { ...options("codex"), binary: "C:\\inert\\codex.cmd" };
    await runCliCommand(input);
    for await (const _line of streamCliCommand(input)) { /* drain */ }
    expect(state.toolchainCalls).toBe(0);
    expect(state.environments.map(env => env.PATH)).toEqual(["C:\\existing;C:\\inert", "C:\\existing;C:\\inert"]);
  });
});
