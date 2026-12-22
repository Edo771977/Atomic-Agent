import { watchEngine } from "./engine-cleanup.fixture.js";
import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const probe = vi.hoisted(() => ({ unreadable: true }));
vi.mock("../core/core-process-identity.js", async original => {
  const actual = await original<typeof import("../core/core-process-identity.js")>();
  return { ...actual, readCoreProcessIdentityAsync: (...args: Parameters<typeof actual.readCoreProcessIdentityAsync>) =>
    probe.unreadable ? Promise.resolve({}) : actual.readCoreProcessIdentityAsync(...args) };
});
vi.mock("./windows-engine-identity.js", async original => {
  const actual = await original<typeof import("./windows-engine-identity.js")>();
  return { readWindowsEngineIdentity: (...args: Parameters<typeof actual.readWindowsEngineIdentity>) => probe.unreadable ? Promise.resolve({}) : actual.readWindowsEngineIdentity(...args) };
});
import { recordEnginePid, readRecordedEnginePid, dropNonEnginePid } from "./engine-pid-identity.js";
import { stopDaemon } from "./daemon-lifecycle.js";
import { isPortOpen } from "./process-release.js";
import { resolvePidFilePath } from "../backend-paths.js";

let observation: ReturnType<typeof watchEngine> | undefined;
const fixtures: Array<{ dir: string; child: ChildProcess }> = [];
afterEach(async () => {
  for (const { dir, child } of fixtures.splice(0)) {
    observation?.sample("before-cleanup");
    if (child.exitCode === null && child.signalCode === null) {
      const closed = new Promise<void>(done => child.once("close", () => done()));
      child.kill("SIGKILL"); await closed;
    }
    try {
      observation?.sample("before-remove");
      rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      observation?.sample("remove-failed");
      throw error;
    } finally { observation?.close(); observation = undefined; }
  }
  probe.unreadable = true;
});
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "owned-engine-"));
  mkdirSync(join(dir, "backend"));
  const bin = join(dir, "backend", process.platform === "win32" ? "llama-server.exe" : "llama-server");
  copyFileSync(process.execPath, bin);
  const child = spawn(bin, ["-e", "require('http').createServer((req,res)=>res.end('{}')).listen(0,'127.0.0.1',function(){console.log(this.address().port)})"], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  fixtures.push({ dir, child });
  const port = await new Promise<number>((done, reject) => {
    child.once("error", reject); child.stdout!.once("data", data => done(Number(String(data).trim())));
  });
  const file = resolvePidFilePath(dir);
  await recordEnginePid(file, child.pid!, bin, child);
  writeFileSync(file, String(child.pid));
  expect(readRecordedEnginePid(file)?.pidStartTimeMs).toBeUndefined();
  return { dir, child, port, file };
}
describe.skipIf(!["linux", "win32"].includes(process.platform))("a managed child with an unreadable start identity", () => {
  it("retries registration when the start reader recovers after readiness, then stops the server", async () => {
    const f = await fixture();
    expect(await isPortOpen(f.port)).toBe(true);
    probe.unreadable = false;
    await vi.waitFor(() => expect(readRecordedEnginePid(f.file)?.pidStartTimeMs).toBeGreaterThan(0), { timeout: 15_000, interval: 100 });
    await stopDaemon(f.dir, { port: f.port, savePromptCache: false, timeoutMs: 500 });
    expect(await isPortOpen(f.port)).toBe(false);
  }, 30_000);
  it("stops through its live ChildProcess handle even if every start read fails", async () => {
    const f = await fixture();
    if (process.platform === "win32" && process.env.ATOMIC_AGENT_ENGINE_OBSERVE === "1")
      observation = watchEngine(f.dir, f.child.pid!, f.port);
    observation?.sample("ready");
    await stopDaemon(f.dir, { port: f.port, savePromptCache: false, timeoutMs: 500 });
    observation?.sample("stop-return");
    expect(await isPortOpen(f.port)).toBe(false);
    expect(existsSync(f.file)).toBe(false);
  }, 30_000);
  it("retains an eleven-minute incomplete record while its own child is alive", async () => {
    const f = await fixture();
    const old = new Date(Date.now() - 11 * 60_000); utimesSync(f.file, old, old);
    await dropNonEnginePid(f.child.pid!, f.file, join(f.dir, "daemon.log"));
    expect(existsSync(f.file)).toBe(true);
    expect(existsSync(`${f.file}.identity.json`)).toBe(true);
    expect(f.child.exitCode).toBeNull();
  }, 30_000);
});
