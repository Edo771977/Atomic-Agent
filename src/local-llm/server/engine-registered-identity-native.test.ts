import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolvePidFilePath, resolveEmbeddingPidFilePath, resolveVersionFilePath } from "../backend-paths.js";
import { readCoreProcessIdentityAsync } from "../core/core-process-identity.js";
import { judgeEnginePid, ownedEngineChild, readEngineIdentity, readRecordedEnginePid, recordEnginePid } from "./engine-pid-identity.js";
import { stopDaemon, stopEmbeddingDaemon } from "./daemon-lifecycle.js";
import { findPortHolder } from "./port-holder.js";
import { isPortOpen, reclaimManagedPort, stopProcess } from "./port-reclaim.js";

const fixtures: Array<{ child: ChildProcess; dir: string }> = [];
afterEach(async () => {
  for (const { child, dir } of fixtures.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = new Promise<void>(done => child.once("close", () => done()));
      child.kill();
      await closed;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

async function fixture(alias?: string, foreign = false) {
  const dir = mkdtempSync(join(tmpdir(), "w43-native-"));
  const bin = foreign ? process.execPath : join(dir, "backend", process.platform === "win32" ? "llama-server.exe" : "llama-server");
  mkdirSync(join(dir, "backend"));
  if (!foreign) copyFileSync(process.execPath, bin);
  writeFileSync(resolveVersionFilePath(dir), "{}");
  const script = alias === undefined ? "require('net').createServer().listen(0,'127.0.0.1',function(){console.log(this.address().port)})"
    : `require('http').createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url==='/v1/models'?{data:[{id:${JSON.stringify(alias)}}]}:{status:'ok'}))}).listen(0,'127.0.0.1',function(){console.log(this.address().port)})`;
  const child = spawn(bin, ["-e", script], {
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  fixtures.push({ child, dir });
  const port = await new Promise<number>((done, reject) => {
    child.once("error", reject);
    child.stdout!.once("data", data => done(Number(String(data).trim())));
  });
  expect(child.pid).toBeGreaterThan(0);
  expect(port).toBeGreaterThan(0);
  return { dir, bin, child, port, pid: child.pid!, pidPath: resolvePidFilePath(dir) };
}

describe.skipIf(!["linux", "win32"].includes(process.platform))("native registered PID safety, real OS and subprocesses", () => {
  it.skipIf(process.platform !== "win32").each([true, false])("stops or refuses a real provisional child without a lifecycle handle using an injected identity reader: readable=%s", async readable => {
    const f = await fixture("provisional-native");
    writeFileSync(f.pidPath, String(f.pid));
    writeFileSync(`${f.pidPath}.identity.json`, JSON.stringify({ pid: f.pid, pidExecutable: f.bin, recordedAtMs: Date.now() }));
    expect(ownedEngineChild(f.pidPath, f.pid)).toBeUndefined();
    const readIdentity = vi.fn(async () => readable ? { pidStartTimeMs: Date.now() - 10_000, pidExecutable: f.bin } : {});
    // One fixed creation time across the confirmation snapshots.
    const start = Date.now() - 10_000;
    readIdentity.mockImplementation(async () => readable ? { pidStartTimeMs: start, pidExecutable: f.bin } : {});
    const result = await stopDaemon(f.dir, { port: f.port, timeoutMs: 1000, savePromptCache: false }, { readIdentity });
    expect(readIdentity).toHaveBeenCalled();
    if (readable) {
      expect(result).toBeUndefined(); expect(await isPortOpen(f.port)).toBe(false);
      expect(existsSync(f.pidPath)).toBe(false); expect(existsSync(`${f.pidPath}.identity.json`)).toBe(false);
    } else {
      expect(result).toMatchObject({ kind: "not-stopped", pid: f.pid, port: f.port });
      expect(result && result.message).toContain("stop not performed");
      expect(await isPortOpen(f.port)).toBe(true); expect(f.child.exitCode).toBeNull();
      expect(existsSync(f.pidPath)).toBe(true); expect(existsSync(`${f.pidPath}.identity.json`)).toBe(true);
    }
  }, 30_000);
  it("warns to free or change a foreign app's port without recommending a kill", async () => {
    const f = await fixture("foreign-alias", true);
    writeFileSync(f.pidPath, String(f.pid));
    const stopped = await stopDaemon(f.dir, { port: f.port, savePromptCache: false, timeoutMs: 10_000 });
    expect(stopped).toBeUndefined();
    const reclaimed = await reclaimManagedPort({ port: f.port, role: "chat", ownDataDir: f.dir, alias: "foreign-alias", avoidPorts: [] });
    expect(reclaimed).toMatchObject({ kind: "moved" });
    expect(reclaimed.kind === "moved" && reclaimed.why).not.toMatch(/kill -TERM|taskkill/);
    expect(await isPortOpen(f.port)).toBe(true);
  }, 30_000);
  it("reports not-stopped with PID, port and manual command for an unknown legacy stop", async () => {
    const f = await fixture("legacy-alias");
    writeFileSync(f.pidPath, String(f.pid));
    const result = await stopDaemon(f.dir, { port: f.port, savePromptCache: false, timeoutMs: 10_000 });
    expect(result).toMatchObject({ kind: "not-stopped", pid: f.pid, port: f.port });
    expect(result && result.message).toContain(String(f.pid));
    expect(result && result.message).toContain(String(f.port));
    expect(result && result.message).toContain(process.platform === "win32" ? `taskkill /PID ${f.pid}` : `kill -TERM ${f.pid}`);
    expect(await isPortOpen(f.port)).toBe(true);
  }, 30_000);
  it("removes both PID and identity records after a verified stop", async () => {
    const f = await fixture();
    await recordEnginePid(f.pidPath, f.pid, f.bin, f.child); writeFileSync(f.pidPath, String(f.pid));
    await stopDaemon(f.dir, { port: f.port, timeoutMs: 2000 });
    expect(existsSync(f.pidPath)).toBe(false);
    expect(existsSync(`${f.pidPath}.identity.json`)).toBe(false);
  }, 30_000);
  it("adopts a healthy engine in its own backend without a PID file, then records and stops it", async () => {
    const f = await fixture("untracked-alias");
    expect(existsSync(f.pidPath)).toBe(false);
    expect(await reclaimManagedPort({ port: f.port, role: "chat", ownDataDir: f.dir, alias: "untracked-alias", avoidPorts: [] })).toEqual({ kind: "adopted", pid: f.pid });
    expect(readRecordedEnginePid(f.pidPath)?.pidStartTimeMs).toBeGreaterThan(0);
    expect(existsSync(f.pidPath)).toBe(true);
    await stopDaemon(f.dir, { port: f.port, timeoutMs: 10_000 });
    expect(await isPortOpen(f.port)).toBe(false);
  }, 30_000);
  it("adopts a healthy legacy server on its recorded port, registers it, then stops it", async () => {
    const f = await fixture("legacy-alias");
    writeFileSync(f.pidPath, String(f.pid));
    const old = new Date(Date.now() - 20 * 60_000); utimesSync(f.pidPath, old, old);
    expect(await reclaimManagedPort({ port: f.port, role: "chat", ownDataDir: f.dir, alias: "legacy-alias", avoidPorts: [] })).toEqual({ kind: "adopted", pid: f.pid });
    expect(readRecordedEnginePid(f.pidPath)?.pidStartTimeMs).toBeGreaterThan(0);
    await stopDaemon(f.dir, { port: f.port, timeoutMs: 2000 });
    expect(await isPortOpen(f.port)).toBe(false);
  }, 30_000);
  it.skipIf(process.platform !== "linux").each(["replace", "rename"])("reclaims its registered server after a backend %s", async operation => {
    const f = await fixture("replacement-alias");
    await recordEnginePid(f.pidPath, f.pid, f.bin); writeFileSync(f.pidPath, String(f.pid));
    if (operation === "replace") unlinkSync(f.bin);
    else { renameSync(join(f.dir, "backend"), join(f.dir, "backend.old")); mkdirSync(join(f.dir, "backend")); }
    copyFileSync(process.execPath, f.bin);
    expect(await reclaimManagedPort({ port: f.port, role: "chat", ownDataDir: f.dir, alias: "replacement-alias", avoidPorts: [] })).toEqual({ kind: "adopted", pid: f.pid });
    await stopDaemon(f.dir, { port: f.port, timeoutMs: 500 });
    expect(await isPortOpen(f.port)).toBe(false);
  }, 30_000);
  it.skipIf(process.platform !== "linux").each(["replace", "rename"])("stops the same registered process after a backend %s", async operation => {
    const f = await fixture();
    await recordEnginePid(f.pidPath, f.pid, f.bin);
    writeFileSync(f.pidPath, String(f.pid));
    if (operation === "replace") unlinkSync(f.bin);
    else { renameSync(join(f.dir, "backend"), join(f.dir, "backend.old")); mkdirSync(join(f.dir, "backend")); }
    copyFileSync(process.execPath, f.bin);
    await stopDaemon(f.dir, { port: f.port, timeoutMs: 2000 });
    expect(await isPortOpen(f.port)).toBe(false);
    expect(existsSync(f.pidPath)).toBe(false);
  }, 30_000);
  it("registers and stops its child through a real data-directory symlink or junction", async () => {
    const f = await fixture();
    const link = join(f.dir, "alias");
    symlinkSync(f.dir, link, process.platform === "win32" ? "junction" : "dir");
    const pidPath = resolvePidFilePath(link);
    try {
      await recordEnginePid(pidPath, f.pid, join(link, "backend", process.platform === "win32" ? "llama-server.exe" : "llama-server"));
      writeFileSync(pidPath, String(f.pid));
      expect(readRecordedEnginePid(pidPath)?.pidStartTimeMs).toBeGreaterThan(0);
      await stopDaemon(link, { port: f.port, timeoutMs: 2000 });
      expect(await isPortOpen(f.port)).toBe(false);
    } finally { rmSync(link); }
  }, 30_000);
  it("does not signal an unregistered process named llama-server, including its real occupied port", async () => {
    const f = await fixture();
    const identity = await readEngineIdentity(f.pid);
    expect(identity.pidExecutable?.toLowerCase()).toContain("llama-server");
    expect(identity.pidStartTimeMs).toBeGreaterThan(0);
    writeFileSync(f.pidPath, String(f.pid));
    writeFileSync(resolveEmbeddingPidFilePath(f.dir), String(f.pid));
    await stopDaemon(f.dir, { port: f.port, timeoutMs: 100 });
    await stopEmbeddingDaemon(f.dir, { port: f.port, timeoutMs: 100 });
    await stopProcess(f.pid);
    const holder = await findPortHolder(f.port);
    expect(holder?.pid).toBe(f.pid);
    const reclaimed = await reclaimManagedPort({ port: f.port, role: "chat", ownDataDir: f.dir, alias: "fixture", avoidPorts: [] });
    expect(reclaimed.kind).toBe("moved");
    expect(await isPortOpen(f.port)).toBe(true);
    expect(f.child.exitCode).toBeNull();
    expect(existsSync(`${f.pidPath}.identity.json`)).toBe(false);
  }, 30_000);

  it("signals the same registered instance despite path changes, and refuses a changed start time", async () => {
    const f = await fixture();
    await recordEnginePid(f.pidPath, f.pid, f.bin);
    writeFileSync(f.pidPath, String(f.pid));
    const record = readRecordedEnginePid(f.pidPath)!;
    expect(record?.pid).toBe(f.pid);
    expect((await judgeEnginePid(f.pid, { record })).signal).toBe(true);
    expect((await judgeEnginePid(f.pid, { record: { ...record, pidStartTimeMs: record.pidStartTimeMs! - 2000, pidStartId: undefined } })).signal).toBe(false);
    expect((await judgeEnginePid(f.pid, { record: { ...record, pidExecutable: join(f.dir, "other", "llama-server") } })).signal).toBe(true);
    const start = await readCoreProcessIdentityAsync(f.pid);
    expect(start.pidStartTimeMs).toBe(record.pidStartTimeMs);
    await stopDaemon(f.dir, { port: f.port, timeoutMs: 2000 });
    expect(await isPortOpen(f.port)).toBe(false);
  }, 30_000);
});
