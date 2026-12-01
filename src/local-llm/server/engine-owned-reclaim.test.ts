import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
vi.mock("../core/core-process-identity.js", async original => ({ ...await original<typeof import("../core/core-process-identity.js")>(), readCoreProcessIdentityAsync: async () => ({}) }));
vi.mock("./windows-engine-identity.js", () => ({ readWindowsEngineIdentity: async () => ({}) }));
import { startDaemon, stopDaemon } from "./daemon-lifecycle.js";
import { ownedEngineChild, readRecordedEnginePid } from "./engine-pid-identity.js";
import { getLocalModelDef } from "../catalog/models-catalog.js";
import { resolveModelFilePath, resolvePidFilePath, resolveVersionFilePath } from "../backend-paths.js";
import { reclaimManagedPort } from "./port-reclaim.js";
import { isPortOpen } from "./process-release.js";

let base: string, binary: string;
const fixtures: Array<{ dir: string; pid: number; port: number }> = [];
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "owned-reclaim-sea-"));
  binary = join(base, process.platform === "win32" ? "engine.exe" : "engine");
  const main = join(base, "fake.cjs"), config = join(base, "sea.json");
  writeFileSync(main, `const http=require('node:http'); const arg=k=>process.argv[process.argv.indexOf(k)+1]; const alias=arg('-a'); http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/v1/models'?{data:[{id:alias}]}:{status:'ok'}));}).listen(Number(arg('--port')),'127.0.0.1');`);
  writeFileSync(config, JSON.stringify({ main, output: binary, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }));
  execFileSync(process.execPath, ["--build-sea", config], { timeout: 60_000, stdio: "pipe", windowsHide: true });
}, 90_000);
afterAll(() => { if (base) rmSync(base, { recursive: true, force: true }); });
afterEach(async () => {
  for (const f of fixtures.splice(0)) {
    const child = ownedEngineChild(resolvePidFilePath(f.dir), f.pid);
    if (child) { const closed = new Promise<void>(done => child.once("close", () => done())); child.kill("SIGKILL"); await closed; }
    rmSync(f.dir, { recursive: true, force: true });
  }
});
async function launch() {
  const dir = mkdtempSync(join(tmpdir(), "owned-reclaim-data-"));
  mkdirSync(join(dir, "backend"));
  copyFileSync(binary, join(dir, "backend", process.platform === "win32" ? "llama-server.exe" : "llama-server"));
  writeFileSync(resolveVersionFilePath(dir), "{}");
  const model = getLocalModelDef("qwen-3.5-4b");
  const weights = resolveModelFilePath(dir, model.id, model.filename); mkdirSync(dirname(weights), { recursive: true }); writeFileSync(weights, "gguf");
  const server = createServer(); await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port; await new Promise<void>(done => server.close(() => done()));
  const result = await startDaemon({ dataDir: dir, modelId: model.id, engine: "llama-server", port, device: "cpu", contextSize: 512, parallel: 1, throughputProbe: false, promptCache: "suspend", apiKey: "synthetic-test-key" });
  const f = { dir, port, pid: result.pid }; fixtures.push(f);
  expect(readRecordedEnginePid(resolvePidFilePath(dir))?.pidStartTimeMs).toBeUndefined();
  return { ...f, model };
}
it("reclaims the actual startDaemon child with unreadable start by adopting the matching alias", async () => {
  const f = await launch();
  expect(await reclaimManagedPort({ port: f.port, role: "chat", ownDataDir: f.dir, alias: f.model.id, avoidPorts: [] })).toEqual({ kind: "adopted", pid: f.pid });
  expect(ownedEngineChild(resolvePidFilePath(f.dir), f.pid)).toBeDefined();
  expect(await isPortOpen(f.port)).toBe(true);
  await stopDaemon(f.dir, { port: f.port, savePromptCache: false, timeoutMs: 500 });
}, 60_000);
it("reclaims the actual startDaemon child through its handle when the alias differs", async () => {
  const f = await launch();
  expect(await reclaimManagedPort({ port: f.port, role: "chat", ownDataDir: f.dir, alias: "another-model", avoidPorts: [] })).toMatchObject({ kind: "stopped", pid: f.pid });
  expect(await isPortOpen(f.port)).toBe(false);
}, 60_000);
