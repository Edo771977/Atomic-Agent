import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { getConfig } from "../config/index.js";
import { launchChildEnv } from "./launch-child-env.js";
vi.mock("../config/index.js", () => ({ resolveStateDir: () => "/fixture", getConfig: vi.fn(() => ({})) }));

// Dynamic loading makes the pre-import failure an assertion about the missing command.
const command = async () => {
  const path = "./launch-command.js";
  const mod = await import(path).catch(() => null);
  expect(mod, "launch security entry point must exist").not.toBeNull();
  return mod!;
};
afterEach(() => vi.restoreAllMocks());
const owner = "owner-sentinel-never-in-client";
const token = "atag_" + "L".repeat(43);
function fixture(mode = "exit") {
  let output = ""; let received: NodeJS.ProcessEnv = {}; let argv: string[] = [];
  const release = vi.fn(); const issueToken = vi.fn(() => ({ ok: true, token, release }));
  const findServe = vi.fn(async () => ({ baseUrl: "http://127.0.0.1:41234", port: 41234, pid: 4242, started: false }));
  const spawn = vi.fn((_file, args, options) => {
    received = options.env; argv = args;
    if (mode === "throw") throw new Error(token + owner);
    const child = new EventEmitter(); Object.assign(child, { kill: vi.fn(() => true) });
    setImmediate(() => mode === "error" ? child.emit("error", new Error(token + owner)) : child.emit("exit", mode === "signal" ? null : 7, mode === "signal" ? "SIGTERM" : null));
    return child;
  });
  return { release, issueToken, findServe, spawn, received: () => received, argv: () => argv, output: () => output,
    deps: { env: { PATH: "/bin", LANG: "it_IT", LAUNCH_OUTPUT: "/synthetic/client-output", ATOMIC_AGENT_API_KEY: owner, ANTHROPIC_API_KEY: "anthropic-secret", OPENAI_API_KEY: "openai-secret", AWS_SECRET_ACCESS_KEY: "cloud-secret", AWS_ACCESS_KEY_ID: "cloud-id", GOOGLE_APPLICATION_CREDENTIALS: "/private/credentials", OWNER_ALIAS: owner, CUSTOM_CREDENTIAL: "configured-secret" },
      stateDir: () => "/fixture", cwd: () => "/work", findBinary: () => "/bin/cli", resolveKey: () => ({ key: owner }),
      checkKey: async () => true, findServe, issueToken, spawn,
      write: (t: string) => { output += t; }, writeErr: (t: string) => { output += t; } } };
}
it.each(["claude", "codex", "opencode"])("%s receives only a launch token and non-secret environment", async agent => {
  const { launchCommand } = await command(); const f = fixture();
  vi.mocked(getConfig).mockReturnValue({ llm: { providers: [{ apiKeyEnvVar: "CUSTOM_CREDENTIAL" }] } } as never);
  expect(await launchCommand([agent], f.deps)).toBe(7);
  expect(f.issueToken).toHaveBeenCalledWith("/fixture", 4242);
  expect(Object.values(f.received())).toContain(token);
  expect(f.received()).toMatchObject({ PATH: "/bin", LANG: "it_IT", LAUNCH_OUTPUT: "/synthetic/client-output" });
  for (const secret of [owner, "anthropic-secret", "openai-secret", "cloud-secret", "cloud-id", "/private/credentials", "configured-secret"]) expect(Object.values(f.received())).not.toContain(secret);
  expect(f.argv().join(" ") + f.output()).not.toContain(token);
  expect(f.output()).not.toContain(owner); expect(f.release).toHaveBeenCalledTimes(1);
});
it("keeps authenticated proxy exceptions exclusive to provider CLI runs", () => {
  expect(launchChildEnv({ HTTPS_PROXY: "http://user:synthetic-password@proxy.invalid" }).HTTPS_PROXY).toBeUndefined();
});
it.each(["error", "throw", "signal"])("revokes on child %s without printing credentials", async mode => {
  const { launchCommand } = await command(); const f = fixture(mode);
  expect(await launchCommand(["codex"], f.deps)).toBe(mode === "signal" ? 143 : 1);
  expect(f.release).toHaveBeenCalledTimes(1); expect(f.output()).not.toContain(token); expect(f.output()).not.toContain(owner);
});
it("refuses a marked child before accessing keys, starting a server or issuing a token", async () => {
  const { launchCommand } = await command(); const f = fixture(); f.deps.env = { ...f.deps.env, ATOMIC_AGENT_TOOL_CHILD: "1" } as never;
  expect(await launchCommand(["codex"], f.deps)).toBe(1);
  expect(f.findServe).not.toHaveBeenCalled(); expect(f.issueToken).not.toHaveBeenCalled(); expect(f.spawn).not.toHaveBeenCalled();
});
it("print-env masks by name, creates no token and starts nothing", async () => {
  const { launchCommand, formatPrintEnv } = await command(); const f = fixture();
  expect(await launchCommand(["codex", "--print-env"], f.deps)).toBe(0);
  expect(f.issueToken).not.toHaveBeenCalled(); expect(f.spawn).not.toHaveBeenCalled();
  expect(formatPrintEnv("codex", { env: { ATOMIC_AGENT_TOKEN: token }, args: [], secretEnv: [] })).not.toContain(token);
});
it("never sends the key to a remote, userinfo or redirect URL", async () => {
  const path = "./launch-serve.js"; const mod = await import(path).catch(() => null); expect(mod).not.toBeNull();
  const fetcher = vi.fn(async (_url: string, _options?: RequestInit) => new Response('{"httpLaunchTokens":1}', { status: 200 }));
  for (const url of ["https://example.com", "http://127.0.0.1.evil", "http://user:pass@127.0.0.1:4", "http://@127.0.0.1:4", "http://:@127.0.0.1:4", "http://127.0.0.1:4/path"]) expect(await mod!.serveAcceptsKey(url, owner, fetcher)).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await mod!.serveAcceptsKey("http://127.0.0.1:4", owner, fetcher)).toBe(true);
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: "error" });
});
it("refuses a legacy serve that cannot enforce process-bound launch tokens", async () => {
  const path = "./launch-serve.js"; const mod = await import(path);
  expect(await mod.serveAcceptsKey("http://127.0.0.1:4", owner, async () => new Response("{}"))).toBe(false);
});
it("revokes immediately on a parent signal, before an uncooperative child exits", async () => {
  const { launchCommand } = await command(); const f = fixture();
  const child = new EventEmitter();
  Object.assign(child, { kill: vi.fn(() => { expect(f.release).toHaveBeenCalledTimes(1); setImmediate(() => child.emit("exit", null, "SIGTERM")); return true; }) });
  f.deps.spawn = vi.fn(() => { setImmediate(() => process.emit("SIGTERM", "SIGTERM")); return child; });
  expect(await launchCommand(["codex"], f.deps)).toBe(143);
  expect(f.release).toHaveBeenCalledTimes(1);
});
it("starts its server through the supported credential ingress, without owner aliases or approval bypass flags", async () => {
  const path = "./launch-serve.js"; const { startLaunchServe } = await import(path);
  const dir = mkdtempSync(join(tmpdir(), "launch-server-env-"));
  try {
    let received: NodeJS.ProcessEnv = {}; let argv: string[] = [];
    const end = vi.fn(); const stdin = Object.assign(new EventEmitter(), { end });
    await startLaunchServe(dir, dir, { apiKey: owner, env: { PATH: "/bin", ATOMIC_AGENT_API_KEY: owner, OWNER_ALIAS: owner }, freePort: async () => 41999,
      spawn: ((_file: string, args: string[], options: { env: NodeJS.ProcessEnv }) => { received = options.env; argv = args; return { pid: undefined, stdin, on: () => {}, unref: () => {} }; }) as never });
    expect(received.OWNER_ALIAS).toBeUndefined();
    expect(argv.join(" ")).not.toContain(owner);
    if (process.platform === "win32") {
      expect(received.ATOMIC_AGENT_API_KEY).toBe(owner);
      expect(argv).not.toContain("--api-key-stdin"); expect(end).not.toHaveBeenCalled();
    } else {
      expect(Object.values(received)).not.toContain(owner);
      expect(argv).toContain("--api-key-stdin"); expect(end).toHaveBeenCalledWith(owner + "\n");
    }
    expect(argv).toContain("--refuse-approvals"); expect(argv).not.toContain("--no-approval");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
