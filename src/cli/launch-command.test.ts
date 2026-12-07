import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import type { spawn as nodeSpawn } from "node:child_process";
import { describe, expect, it, vi } from "vitest";

import { LAUNCH_HELP, launchCommand, MASKED, parseLaunchArgs, type LaunchCommandDeps } from "./launch-command.js";
import type { LaunchServe } from "./launch-serve.js";

const pathFixture = process.platform === "win32" ? "C:\\fixture\\bin" : "/bin";
const SERVE: LaunchServe = { baseUrl: "http://127.0.0.1:41234", port: 41234, pid: 4242, started: false };

function fakeSpawn(exitCode: number | null, signal: NodeJS.Signals | null = null) {
  const calls: { cmd: string; args: readonly string[]; env: NodeJS.ProcessEnv | undefined }[] = [];
  const spawn = ((cmd: string, args: readonly string[], options: { env?: NodeJS.ProcessEnv }) => {
    calls.push({ cmd, args, env: options.env });
    const child = new EventEmitter() as EventEmitter & { kill: () => boolean };
    child.kill = () => true;
    setImmediate(() => child.emit("exit", exitCode, signal));
    return child;
  }) as unknown as typeof nodeSpawn;
  return { spawn, calls };
}

async function run(args: string[], over: LaunchCommandDeps = {}) {
  let out = "";
  let err = "";
  const deps: LaunchCommandDeps = {
    platform: "linux", // These existing assertions exercise POSIX output on every host.
    write: (t) => { out += t; },
    writeErr: (t) => { err += t; },
    stateDir: () => "/state",
    cwd: () => "/work",
    env: { PATH: pathFixture },
    findBinary: (b) => `/usr/local/bin/${b}`,
    resolveKey: () => ({ key: "the-serve-key" }),
    findServe: async () => SERVE,
    checkKey: async () => true,
    verifyServe: async () => true,
    issueToken: () => ({ ok: true, token: "dedicated-launch-token", release: () => {} }),
    ...over,
  };
  const code = await launchCommand(args, deps);
  return { code, out, err };
}

describe("atag launch (ATO-2172)", () => {
  it("keeps the launch triage in Italian and avoids duplicate blank lines in fork differences", () => {
    const triage = readFileSync(new URL("../../docs/user/upstream-2026-11-triage.md", import.meta.url), "utf8");
    const row = triage.split("\n").find(line => line.startsWith("| [#1796]"));
    expect(row).toContain("W15.1 importato"); expect(row).not.toContain("three separate cherry-picks");
    expect(readFileSync(new URL("../../docs/user/fork-differences.md", import.meta.url), "utf8")).not.toMatch(/\r?\n(?:[\t ]*\r?\n){2}/);
  });
  it("rechecks reused serve identity and port ownership before sending the owner key", async () => {
    const { spawn, calls } = fakeSpawn(0);
    const checkKey = vi.fn(async () => true);
    const r = await run(["codex"], { spawn, checkKey, verifyServe: async () => false });
    expect(r.code).toBe(1);
    expect(checkKey).not.toHaveBeenCalled(); expect(calls).toHaveLength(0);
    expect(r.err).toContain("cannot verify the target serve");
  });
  it("documents bearer use by any local process and the client lifetime in both launch guides", () => {
    for (const text of [LAUNCH_HELP, readFileSync(new URL("./README.md", import.meta.url), "utf8"),
      readFileSync(new URL("../../docs/user/fork-differences.md", import.meta.url), "utf8")]) {
      expect(text).toContain("any local process that knows the token");
      expect(text).toContain("member");
      expect(text).toContain("six compatibility routes");
      expect(text).toContain("while the launch process is alive");
    }
  });
  it("parses the agent, --model and the args after --", () => {
    const parsed = parseLaunchArgs(["codex", "--model", "qwen", "--", "exec", "--json"]);
    expect(parsed).toMatchObject({ model: "qwen", printEnv: false, extraArgs: ["exec", "--json"] });
    expect(parseLaunchArgs(["nope"])).toEqual({ error: expect.stringContaining("unknown agent nope") });
    expect(parseLaunchArgs([])).toMatchObject({ integration: null, printEnv: false, extraArgs: [] });
    expect(parseLaunchArgs(["claude", "--help"])).toBe("help");
  });

  it("a missing binary exits 1 with the install hint and starts no serve", async () => {
    const startServe = vi.fn();
    const findServe = vi.fn();
    const r = await run(["claude"], { findBinary: () => null, startServe, findServe });
    expect(r.code).toBe(1);
    expect(r.err).toContain("Claude Code is not installed");
    expect(r.err).toContain("npm install -g @anthropic-ai/claude-code");
    expect(findServe).not.toHaveBeenCalled();
    expect(startServe).not.toHaveBeenCalled();
  });

  it("--print-env masks the key and runs nothing", async () => {
    const { spawn, calls } = fakeSpawn(0);
    const startServe = vi.fn();
    const r = await run(["claude", "--print-env"], { spawn, startServe });
    expect(r.code).toBe(0);
    expect(r.out).toContain("export ANTHROPIC_BASE_URL=http://127.0.0.1:41234");
    expect(r.out).toContain(`export ANTHROPIC_AUTH_TOKEN='${MASKED}'`);
    expect(r.out).toContain("export ANTHROPIC_API_KEY=''");
    expect(r.out).not.toContain("the-serve-key");
    expect(r.err).not.toContain("the-serve-key");
    expect(calls).toHaveLength(0);
    expect(startServe).not.toHaveBeenCalled();
  });

  it("--print-env for codex masks the token variable too", async () => {
    const r = await run(["codex", "--print-env"]);
    expect(r.out).toContain(`export ATOMIC_AGENT_TOKEN='${MASKED}'`);
    expect(r.out).not.toContain("the-serve-key");
    expect(r.out).toContain("/usr/local/bin/codex -c");
  });

  it("runs the CLI with the env on top of the inherited one and forwards its exit code", async () => {
    const { spawn, calls } = fakeSpawn(7);
    const r = await run(["claude", "--", "--continue"], { spawn });
    expect(r.code).toBe(7);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe("/usr/local/bin/claude");
    expect(calls[0]?.args).toEqual(["--continue"]);
    expect(calls[0]?.env).toMatchObject({
      PATH: pathFixture,
      ANTHROPIC_BASE_URL: "http://127.0.0.1:41234",
      ANTHROPIC_AUTH_TOKEN: "dedicated-launch-token",
    });
    expect(r.err).not.toContain("the-serve-key");
  });

  it("a CLI killed by a signal exits 128 + the signal number", async () => {
    const { spawn } = fakeSpawn(null, "SIGTERM");
    const r = await run(["opencode"], { spawn });
    expect(r.code).toBe(128 + 15);
  });

  it("starts a serve when none runs in the folder", async () => {
    const { spawn } = fakeSpawn(0);
    const startServe = vi.fn(async () => ({ ...SERVE, started: true }));
    const r = await run(["codex"], { spawn, findServe: async () => null, startServe });
    expect(r.code).toBe(0);
    expect(startServe).toHaveBeenCalledWith("/state", "/work");
  });

  it("a serve that cannot start exits 1 and runs nothing", async () => {
    const { spawn, calls } = fakeSpawn(0);
    const r = await run(["codex"], {
      spawn,
      findServe: async () => null,
      startServe: async () => ({ error: "atag serve stopped while starting (log: x)" }),
    });
    expect(r.code).toBe(1);
    expect(r.err).toContain("atag serve stopped while starting");
    expect(calls).toHaveLength(0);
  });

  it("a serve that refuses the key exits 1 before the CLI runs", async () => {
    const { spawn, calls } = fakeSpawn(0);
    const r = await run(["claude"], { spawn, checkKey: async () => false });
    expect(r.code).toBe(1);
    expect(r.err).toContain("does not accept the key");
    expect(calls).toHaveLength(0);
  });

  it("an unknown agent is a usage error", async () => {
    const r = await run(["gemini"]);
    expect(r.code).toBe(2);
  });
});
