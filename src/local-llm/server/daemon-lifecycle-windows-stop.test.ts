import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const execSyncMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, execSync: execSyncMock };
});

/**
 * The recorded pid's image as the stop's identity check reads it
 * (ATO-2766): a llama-server unless a test says otherwise.
 */
const imageMock = vi.hoisted(() => vi.fn(async (_pid: number): Promise<string | null> => "C:\\atag\\backend\\llama-server.exe"));
vi.mock("./port-holder.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./port-holder.js")>();
  return { ...actual, runCommand: async () => null, readExecutablePath: (pid: number) => imageMock(pid) };
});

const startIdentityMock = vi.hoisted(() => vi.fn(async (): Promise<{ pidStartTimeMs?: number }> => ({ pidStartTimeMs: 1700000000000 })));
vi.mock("../core/core-process-identity.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../core/core-process-identity.js")>();
  return { ...actual, readCoreProcessIdentityAsync: startIdentityMock };
});

vi.mock("./windows-engine-identity.js", () => ({ readWindowsEngineIdentity: async (pid: number) => ({ ...await startIdentityMock(), ...(await imageMock(pid) ? { pidExecutable: await imageMock(pid) } : {}) }) }));

const registeredHolderMock = vi.hoisted(() => vi.fn(async (): Promise<import("./port-holder.js").PortHolder | null> => null));
vi.mock("./engine-pid-identity.js", async original => ({ ...await original<typeof import("./engine-pid-identity.js")>(), findRegisteredEnginePortHolder: registeredHolderMock }));
import { recordEnginePid } from "./engine-pid-identity.js";

/** The ports `getConfig()` reports; a test sets them before a stop that names none. */
const configPorts = vi.hoisted(() => ({ chat: 0, embedding: 0 }));
vi.mock("../../config/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../config/index.js")>();
  return {
    ...actual,
    getConfig: () =>
      ({
        localModels: {
          apiKey: null,
          managed: { port: configPorts.chat },
          embeddings: { port: configPorts.embedding },
        },
      }) as unknown as ReturnType<typeof actual.getConfig>,
  };
});

import {
  resolveEmbeddingLogFilePath,
  resolveEmbeddingPidFilePath,
  resolveLogFilePath,
  resolvePidFilePath,
} from "../backend-paths.js";
import { stopDaemon, stopEmbeddingDaemon } from "./daemon-lifecycle.js";
import { isPortOpen } from "./process-release.js";
import * as release from "./process-release.js";

/**
 * ATO-304: on Windows `taskkill /F` returns before the server has exited
 * and freed its port, so a model switch started the next server into
 * "address already in use". The stop now waits for both, bounded.
 */

const dirs: string[] = [];
const servers: Server[] = [];

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "win-stop-"));
  dirs.push(dir);
  for (const [path, pid] of [[resolvePidFilePath(dir), 4242], [resolveEmbeddingPidFilePath(dir), 5151]] as const) {
    writeFileSync(`${path}.identity.json`, JSON.stringify({ pid, pidStartTimeMs: 1700000000000, pidExecutable: "C:\\atag\\backend\\llama-server.exe" }));
  }
  return dir;
}

async function listen(): Promise<{ server: Server; port: number }> {
  const server = createServer((sock) => sock.destroy());
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port };
}

async function freePort(): Promise<number> {
  const { server, port } = await listen();
  await new Promise((r) => server.close(() => r(null)));
  return port;
}

/**
 * `process.kill` as the stop sees it: signal 0 answers "alive" for the
 * first `aliveFor` probes, then ESRCH. `onExit` runs once, at the first
 * ESRCH. Every call is recorded.
 */
function fakeProcess(aliveFor: number, onExit?: () => void): Array<string | number | undefined> {
  const calls: Array<string | number | undefined> = [];
  let probes = 0;
  let exited = false;
  vi.spyOn(process, "kill").mockImplementation((_pid, signal) => {
    calls.push(signal);
    if (signal !== 0) return true;
    if (probes++ < aliveFor) return true;
    if (!exited) {
      exited = true;
      onExit?.();
    }
    throw Object.assign(new Error("no such process"), { code: "ESRCH" });
  });
  return calls;
}

function onPlatform(platform: NodeJS.Platform): void {
  vi.spyOn(process, "platform", "get").mockReturnValue(platform);
}

beforeEach(() => {
  registeredHolderMock.mockReset().mockResolvedValue(null);
  execSyncMock.mockReset();
  startIdentityMock.mockReset(); startIdentityMock.mockResolvedValue({ pidStartTimeMs: 1700000000000 });
  imageMock.mockReset();
  imageMock.mockResolvedValue("C:\\atag\\backend\\llama-server.exe");
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((s) => new Promise((r) => (s.listening ? s.close(() => r(null)) : r(null)))),
  );
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("stopDaemon on Windows", () => {
  const stops = [{ role: "chat", stop: stopDaemon, pid: 4242 }, { role: "embedding", stop: stopEmbeddingDaemon, pid: 5151 }];
  const slowCases = [
    { label: "provisional 1.6s", delayMs: 1600, complete: false },
    { label: "provisional 2.5s", delayMs: 2500, complete: false },
    { label: "complete 3.5s", delayMs: 3500, complete: true },
    { label: "two nearly ten-second reads", delayMs: 9500, complete: false },
  ];
  it.each(stops.flatMap(s => slowCases.map(c => ({ ...s, ...c, label: `${s.role}: ${c.label}` }))))("allows cold PowerShell without an explicit caller timeout: $label", async ({ stop, role, pid, delayMs, complete }) => {
    onPlatform("win32"); const dir = dataDir();
    const path = role === "chat" ? resolvePidFilePath(dir) : resolveEmbeddingPidFilePath(dir);
    mkdirSync(join(dir, "backend")); const bin = join(dir, "backend", "llama-server.exe"); writeFileSync(bin, "fixture");
    writeFileSync(join(dir, "backend", "backend-version.json"), "{}"); writeFileSync(path, String(pid));
    writeFileSync(`${path}.identity.json`, JSON.stringify({ pid, pidExecutable: bin, recordedAtMs: Date.now(), ...(complete ? { pidStartTimeMs: 1700000000000 } : {}) }));
    imageMock.mockResolvedValue(bin);
    startIdentityMock.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ pidStartTimeMs: 1700000000000 }), delayMs)));
    let alive = true;
    vi.spyOn(process, "kill").mockImplementation(() => { if (alive) return true; throw Object.assign(new Error("gone"), { code: "ESRCH" }); });
    execSyncMock.mockImplementation(() => { alive = false; });
    vi.spyOn(release, "waitForProcessRelease").mockResolvedValue({ released: true, waitedMs: 0 });
    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = stop(dir, { port: 19821, savePromptCache: false }).then(result => { settled = true; return result; });
      await vi.advanceTimersByTimeAsync(delayMs * (complete ? 1 : 2) + 1);
      expect(settled).toBe(true); expect(await pending).toBeUndefined();
      expect(execSyncMock).toHaveBeenCalledTimes(1);
      expect(existsSync(path)).toBe(false); expect(existsSync(`${path}.identity.json`)).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it.each(stops)("keeps an explicit four-second cap for cold PowerShell: $role", async ({ stop, role, pid }) => {
    onPlatform("win32"); const dir = dataDir();
    const path = role === "chat" ? resolvePidFilePath(dir) : resolveEmbeddingPidFilePath(dir);
    mkdirSync(join(dir, "backend")); const bin = join(dir, "backend", "llama-server.exe"); writeFileSync(bin, "fixture");
    writeFileSync(join(dir, "backend", "backend-version.json"), "{}"); writeFileSync(path, String(pid));
    writeFileSync(`${path}.identity.json`, JSON.stringify({ pid, pidExecutable: bin, recordedAtMs: Date.now() }));
    imageMock.mockResolvedValue(bin); fakeProcess(Infinity);
    startIdentityMock.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ pidStartTimeMs: 1700000000000 }), 2500)));
    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = stop(dir, { port: 19821, savePromptCache: false, timeoutMs: 4000 }).then(result => { settled = true; return result; });
      await vi.advanceTimersByTimeAsync(3999); expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1); expect(settled).toBe(true);
      expect(await pending).toMatchObject({ kind: "not-stopped", pid });
      expect(execSyncMock).not.toHaveBeenCalled(); expect(existsSync(path)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it("preserves the POSIX identity recheck before escalation after the SIGTERM grace", async () => {
    onPlatform("linux"); const dir = dataDir(); writeFileSync(resolvePidFilePath(dir), "4242");
    const signals = fakeProcess(Infinity);
    await stopDaemon(dir, { savePromptCache: false, timeoutMs: 10 });
    expect(signals).toContain("SIGTERM"); expect(signals).toContain("SIGKILL");
  });
  it.each([stopDaemon, stopEmbeddingDaemon])("retains both records and reports not-stopped when taskkill fails and the process lives: %s", async stop => {
    onPlatform("win32"); const dir = dataDir(); const path = stop === stopDaemon ? resolvePidFilePath(dir) : resolveEmbeddingPidFilePath(dir);
    const pid = stop === stopDaemon ? 4242 : 5151; writeFileSync(path, String(pid)); fakeProcess(Infinity);
    execSyncMock.mockImplementation(() => { throw new Error("taskkill refused"); });
    const port = await freePort();
    vi.useFakeTimers();
    try {
      const stopping = stop(dir, { port, timeoutMs: 10, savePromptCache: false });
      await vi.runAllTimersAsync();
      const result = await stopping;
      expect(result).toMatchObject({ kind: "not-stopped", pid });
      expect(result && result.message).toContain("did not exit after taskkill");
      expect(result && result.message).not.toContain("no verified managed process identity");
      expect(execSyncMock).toHaveBeenCalledTimes(1);
      expect(existsSync(path)).toBe(true); expect(existsSync(`${path}.identity.json`)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it.each([stopDaemon, stopEmbeddingDaemon])("cleans records after a taskkill error only when the process has actually gone: %s", async stop => {
    onPlatform("win32"); const dir = dataDir(); const path = stop === stopDaemon ? resolvePidFilePath(dir) : resolveEmbeddingPidFilePath(dir);
    const pid = stop === stopDaemon ? 4242 : 5151; writeFileSync(path, String(pid)); fakeProcess(1);
    execSyncMock.mockImplementation(() => { throw new Error("already gone"); });
    expect(await stop(dir, { port: await freePort(), timeoutMs: 10, savePromptCache: false })).toBeUndefined();
    expect(existsSync(path)).toBe(false); expect(existsSync(`${path}.identity.json`)).toBe(false);  });
  it.each([stopDaemon, stopEmbeddingDaemon])("bounds a stalled diagnostic after a quick unknown identity: %s", async stop => {
    onPlatform("win32"); const dir = dataDir(); const path = stop === stopDaemon ? resolvePidFilePath(dir) : resolveEmbeddingPidFilePath(dir);
    const pid = stop === stopDaemon ? 4242 : 5151; writeFileSync(path, String(pid));
    fakeProcess(Infinity); startIdentityMock.mockResolvedValue({});
    registeredHolderMock.mockImplementation(() => new Promise(() => {})); vi.useFakeTimers();
    try {
      let complete = false;
      const pending = stop(dir, { port: 19821, timeoutMs: 100, savePromptCache: false }).then(result => { complete = true; return result; });
      await vi.advanceTimersByTimeAsync(101); expect(complete).toBe(true);
      expect(await pending).toMatchObject({ kind: "not-stopped", pid });
      expect(execSyncMock).not.toHaveBeenCalled(); expect(existsSync(path)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it.each([stopDaemon, stopEmbeddingDaemon])("bounds all stalled Windows identity and diagnostic reads by the caller budget: %s", async stop => {
    onPlatform("win32"); const dir = dataDir(); const path = stop === stopDaemon ? resolvePidFilePath(dir) : resolveEmbeddingPidFilePath(dir);
    const pid = stop === stopDaemon ? 4242 : 5151;
    mkdirSync(join(dir, "backend")); const bin = join(dir, "backend", "llama-server.exe"); writeFileSync(bin, "fixture");
    writeFileSync(join(dir, "backend", "backend-version.json"), "{}"); writeFileSync(path, String(pid));
    writeFileSync(`${path}.identity.json`, JSON.stringify({ pid, pidExecutable: bin, recordedAtMs: Date.now() }));
    fakeProcess(Infinity); startIdentityMock.mockImplementation(() => new Promise(() => {}));
    registeredHolderMock.mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers();
    try {
      let complete = false;
      const pending = stop(dir, { port: 19821, timeoutMs: 100, savePromptCache: false }).then(result => { complete = true; return result; });
      await vi.advanceTimersByTimeAsync(101);
      expect(complete).toBe(true);
      expect(await pending).toMatchObject({ kind: "not-stopped", pid });
      expect(execSyncMock).not.toHaveBeenCalled(); expect(existsSync(path)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it("stops the owned Windows child tree with one taskkill instead of child.kill", async () => {
    onPlatform("win32"); const dir = dataDir(); const path = resolvePidFilePath(dir);
    const fake = Object.assign(new EventEmitter(), { pid: 4242, exitCode: null as number | null, signalCode: null as NodeJS.Signals | null, kill: vi.fn(() => false) });
    let alive = true;
    try {
      await recordEnginePid(path, 4242, "C:\\atag\\backend\\llama-server.exe", fake as unknown as ChildProcess);
      writeFileSync(path, "4242");
      vi.spyOn(process, "kill").mockImplementation(() => { if (alive) return true; throw Object.assign(new Error("gone"), { code: "ESRCH" }); });
      execSyncMock.mockImplementation(() => { alive = false; fake.exitCode = 0; fake.emit("exit", 0, null); });
      expect(await stopDaemon(dir, { port: await freePort(), savePromptCache: false, timeoutMs: 1 })).toBeUndefined();
      expect(execSyncMock).toHaveBeenCalledTimes(1);
      expect(String(execSyncMock.mock.calls[0]?.[0])).toBe("taskkill /PID 4242 /T /F");
      expect(fake.kill).not.toHaveBeenCalled();
      expect(existsSync(path)).toBe(false);
    } finally { fake.emit("exit", null, "SIGKILL"); }
  });

  it("uses the registered relocation finder for a blocked stop diagnostic", async () => {
    onPlatform("win32"); const dir = dataDir(); const port = await freePort();
    writeFileSync(resolvePidFilePath(dir), "4242"); fakeProcess(1000); startIdentityMock.mockResolvedValue({});
    registeredHolderMock.mockResolvedValue({ pid: 4242, executable: join(dir, "backend.old", "llama-server.exe"), atagDataDir: dir });
    const result = await stopDaemon(dir, { port, savePromptCache: false, timeoutMs: 100 });
    expect(registeredHolderMock).toHaveBeenCalledWith(port, expect.any(Number));
    expect(result && result.message).toContain("taskkill /PID 4242");
  });
  it("reports an owned child that survived termination as a stop failure, not an identity failure", async () => {
    onPlatform("win32"); const dir = dataDir(); const path = resolvePidFilePath(dir);
    const fake = Object.assign(new EventEmitter(), { pid: 4242, exitCode: null, signalCode: null, kill: vi.fn(() => false) });
    try {
      await recordEnginePid(path, 4242, "C:\\atag\\backend\\llama-server.exe", fake as unknown as ChildProcess);
      writeFileSync(path, "4242"); fakeProcess(1000);
      const result = await stopDaemon(dir, { port: await freePort(), savePromptCache: false, timeoutMs: 1 });
      expect(result && result.message).toContain("did not exit");
      expect(result && result.message).not.toContain("no verified managed process identity");
      expect(result && result.message).not.toContain("still holds port");
    } finally { fake.emit("exit", null, "SIGKILL"); }
  });

  it("recovers a provisional Windows record with a stable own image and no spawn handle", async () => {
    onPlatform("win32");
    const dir = dataDir(); const pidPath = resolvePidFilePath(dir);
    const bin = join(dir, "backend", "llama-server.exe");
    mkdirSync(join(dir, "backend")); writeFileSync(bin, "fixture"); writeFileSync(join(dir, "backend", "backend-version.json"), "{}");
    writeFileSync(pidPath, "4242");
    writeFileSync(`${pidPath}.identity.json`, JSON.stringify({ pid: 4242, pidExecutable: bin }));
    startIdentityMock.mockResolvedValueOnce({});
    imageMock.mockResolvedValue(bin);
    let alive = true;
    vi.spyOn(process, "kill").mockImplementation(() => { if (alive) return true; throw Object.assign(new Error("gone"), { code: "ESRCH" }); });
    execSyncMock.mockImplementation(() => { alive = false; });
    const port = await freePort();
    vi.useFakeTimers();
    try {
      const pending = stopDaemon(dir, { port, savePromptCache: false, timeoutMs: 100 });
      await vi.advanceTimersByTimeAsync(100);
      expect(await pending).toBeUndefined();
    } finally { vi.useRealTimers(); }
    expect(execSyncMock).toHaveBeenCalledTimes(1);
    expect(startIdentityMock).toHaveBeenCalledTimes(3);
    expect(existsSync(pidPath)).toBe(false);
    expect(existsSync(`${pidPath}.identity.json`)).toBe(false);
  });
  it("refuses a provisional Windows stop deterministically when identity remains unavailable", async () => {
    onPlatform("win32");
    const dir = dataDir(); const pidPath = resolvePidFilePath(dir);
    writeFileSync(pidPath, "4242");
    writeFileSync(`${pidPath}.identity.json`, JSON.stringify({ pid: 4242, pidExecutable: "C:\\atag\\backend\\llama-server.exe" }));
    startIdentityMock.mockResolvedValue({});
    fakeProcess(1000);
    const result = await stopDaemon(dir, { port: await freePort(), savePromptCache: false, timeoutMs: 100 });
    expect(result).toMatchObject({ kind: "not-stopped", pid: 4242 });
    expect(result && result.message).toContain("stop not performed");
    expect(execSyncMock).not.toHaveBeenCalled();
    expect(existsSync(pidPath)).toBe(true);
  });

  it("after taskkill, waits until the process is gone and its port is free", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolvePidFilePath(dir), "4242", "utf-8");
    const { server, port } = await listen();
    // Alive for the ownership check and two polls; the port is let go
    // only as the process exits, the way a dying server holds it.
    let exited = false;
    const calls = fakeProcess(3, () => {
      exited = true;
      server.close();
    });

    await stopDaemon(dir, { port, timeoutMs: 3000 });

    expect(execSyncMock).toHaveBeenCalledTimes(1);
    expect(String(execSyncMock.mock.calls[0]?.[0])).toBe("taskkill /PID 4242 /T /F");
    expect(calls.filter((s) => s === 0).length).toBeGreaterThanOrEqual(4);
    expect(calls).not.toContain("SIGTERM");
    expect(exited).toBe(true);
    // Returned only once the port binds again: the next start can take it.
    expect(await isPortOpen(port)).toBe(false);
    expect(existsSync(resolvePidFilePath(dir))).toBe(false);
  });

  it("gives up after the bound, notes it in the server log and retains the live process record", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolvePidFilePath(dir), "4242", "utf-8");
    fakeProcess(Number.POSITIVE_INFINITY);

    const started = Date.now();
    expect(await stopDaemon(dir, { port: await freePort(), timeoutMs: 300 })).toMatchObject({ kind: "not-stopped", pid: 4242 });

    expect(Date.now() - started).toBeLessThan(2000);
    expect(execSyncMock).toHaveBeenCalledTimes(1);
    expect(readFileSync(resolveLogFilePath(dir), "utf-8")).toContain("pid 4242 was still running");
    expect(existsSync(resolvePidFilePath(dir))).toBe(true);
  });

  it("waits for a port still held after the process is gone, up to the bound", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolvePidFilePath(dir), "4242", "utf-8");
    const { port } = await listen();
    fakeProcess(1);

    await stopDaemon(dir, { port, timeoutMs: 300 });

    expect(readFileSync(resolveLogFilePath(dir), "utf-8")).toContain(`port ${port} was still in use`);
    expect(existsSync(resolvePidFilePath(dir))).toBe(false);
  });
});

describe("stopEmbeddingDaemon on Windows", () => {
  it("waits the same way after taskkill", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolveEmbeddingPidFilePath(dir), "5151", "utf-8");
    const calls = fakeProcess(2);

    await stopEmbeddingDaemon(dir, { port: await freePort(), timeoutMs: 3000 });

    expect(String(execSyncMock.mock.calls[0]?.[0])).toBe("taskkill /PID 5151 /T /F");
    expect(calls.filter((s) => s === 0).length).toBeGreaterThanOrEqual(3);
    expect(existsSync(resolveEmbeddingPidFilePath(dir))).toBe(false);
  });
});

describe("on Windows, a stop that names no port waits on the configured one", () => {
  // Every production caller omits `port`: the wait has to find it in config.
  it("chat: localModels.managed.port", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolvePidFilePath(dir), "4242", "utf-8");
    const { port } = await listen();
    configPorts.chat = port;
    configPorts.embedding = await freePort();
    fakeProcess(1);

    await stopDaemon(dir, { timeoutMs: 300 });

    expect(readFileSync(resolveLogFilePath(dir), "utf-8")).toContain(`port ${port} was still in use`);
    expect(existsSync(resolvePidFilePath(dir))).toBe(false);
  });

  it("embedding: localModels.embeddings.port", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolveEmbeddingPidFilePath(dir), "5151", "utf-8");
    const { port } = await listen();
    configPorts.embedding = port;
    configPorts.chat = await freePort();
    fakeProcess(1);

    await stopEmbeddingDaemon(dir, { timeoutMs: 300 });

    expect(readFileSync(resolveEmbeddingLogFilePath(dir), "utf-8")).toContain(`port ${port} was still in use`);
    expect(existsSync(resolveEmbeddingPidFilePath(dir))).toBe(false);
  });
});

describe("stopDaemon on macOS and Linux (unchanged)", () => {
  for (const platform of ["darwin", "linux"] as const) {
    it(`${platform}: SIGTERM, no taskkill, no wait on the port`, async () => {
      onPlatform(platform);
      const dir = dataDir();
      writeFileSync(resolvePidFilePath(dir), "4242", "utf-8");
      // Held for the whole stop: a port wait would run to its bound.
      const { port } = await listen();
      const calls = fakeProcess(1);

      const started = Date.now();
      await stopDaemon(dir, { port, timeoutMs: 5000 });

      expect(Date.now() - started).toBeLessThan(2000);
      expect(execSyncMock).not.toHaveBeenCalled();
      expect(calls).toContain("SIGTERM");
      expect(existsSync(resolvePidFilePath(dir))).toBe(false);
      expect(existsSync(resolveLogFilePath(dir))).toBe(false);
    });
  }
});

describe("a recorded pid that is not our llama-server any more (ATO-2766)", () => {
  it("Windows: no taskkill of a reused pid; the pid file is dropped and the log says why", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolvePidFilePath(dir), "4242", "utf-8");
    imageMock.mockResolvedValue("C:\\Program Files\\Atomic Agent\\Atomic Agent.exe");
    const calls = fakeProcess(Number.POSITIVE_INFINITY);

    await stopDaemon(dir, { port: await freePort(), timeoutMs: 300 });

    expect(execSyncMock).not.toHaveBeenCalled();
    expect(calls.filter((s) => s !== 0)).toEqual([]);
    expect(existsSync(resolvePidFilePath(dir))).toBe(false);
    expect(readFileSync(resolveLogFilePath(dir), "utf-8")).toContain("not-engine; not signalled");
  });

  it("Windows: a matching recorded start still permits one stop when the image is unreadable", async () => {
    onPlatform("win32"); const dir = dataDir();
    writeFileSync(resolveEmbeddingPidFilePath(dir), "5151", "utf8");
    imageMock.mockResolvedValue(null); fakeProcess(2);
    await stopEmbeddingDaemon(dir, { port: await freePort(), timeoutMs: 300 });
    expect(execSyncMock).toHaveBeenCalledTimes(1);
  });

  it("Windows: an unreadable start identity fails closed", async () => {
    onPlatform("win32");
    const dir = dataDir();
    writeFileSync(resolveEmbeddingPidFilePath(dir), "5151", "utf-8");
    imageMock.mockResolvedValue(null);
    startIdentityMock.mockResolvedValue({});
    fakeProcess(Number.POSITIVE_INFINITY);

    await stopEmbeddingDaemon(dir, { port: await freePort(), timeoutMs: 300 });

    expect(execSyncMock).not.toHaveBeenCalled();
    expect(existsSync(resolveEmbeddingPidFilePath(dir))).toBe(true);
    expect(readFileSync(resolveEmbeddingLogFilePath(dir), "utf-8")).toContain("unknown; not signalled");
  });

  it("Windows: the agent's own pid and its parent's are never taskkilled", async () => {
    onPlatform("win32");
    for (const pid of [process.pid, process.ppid]) {
      const dir = dataDir();
      writeFileSync(resolvePidFilePath(dir), String(pid), "utf-8");
      fakeProcess(Number.POSITIVE_INFINITY);

      await stopDaemon(dir, { port: await freePort(), timeoutMs: 300 });

      expect(execSyncMock).not.toHaveBeenCalled();
      expect(existsSync(resolvePidFilePath(dir))).toBe(false);
    }
  });

  it("macOS: a reused pid gets no SIGTERM", async () => {
    onPlatform("darwin");
    const dir = dataDir();
    writeFileSync(resolvePidFilePath(dir), "4242", "utf-8");
    imageMock.mockResolvedValue("/Applications/Safari.app/Contents/MacOS/Safari");
    const calls = fakeProcess(Number.POSITIVE_INFINITY);

    await stopDaemon(dir, { port: await freePort(), timeoutMs: 300 });

    expect(calls).not.toContain("SIGTERM");
    expect(calls).not.toContain("SIGKILL");
    expect(existsSync(resolvePidFilePath(dir))).toBe(false);
  });
});
