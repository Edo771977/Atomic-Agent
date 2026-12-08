import { afterEach, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnToolRunner } from "./tool-runner.js";
import { findToolRunner } from "./tool-runner-registry.js";
import { killProcessTree } from "./kill-process-tree.js";

const roots: string[] = [];
it.runIf(process.platform === "win32")("refuses owner supervision before launch where the LSP backend is unavailable", () => {
  expect(() => spawnToolRunner(process.execPath, ["-e", "0"], { cwd: tmpdir(), env: {}, stateDir: tmpdir(), killOnOwnerExit: true })).toThrow(/unavailable/);
});
it.runIf(process.platform === "linux")("kills a real supervised server when its agent owner receives SIGKILL", async () => {
  const root = mkdtempSync(join(tmpdir(), "lsp-owner-death-")); roots.push(root);
  const module = new URL("./tool-runner.ts", import.meta.url).href;
  const program = `import {spawnToolRunner} from ${JSON.stringify(module)};
    const c=spawnToolRunner(process.execPath,['-e',"console.log(JSON.stringify({serverPid:process.pid}));setInterval(()=>{},1000)"],
      {cwd:${JSON.stringify(root)},stateDir:${JSON.stringify(root)},discoveryDir:${JSON.stringify(join(root, "discovery"))},env:{},killOnOwnerExit:true});
    console.log(JSON.stringify({runnerPid:c.pid}));c.stdout.pipe(process.stdout);c.stderr.pipe(process.stderr);`;
  const owner = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", program], { cwd: root, windowsHide: true });
  const pids: { runnerPid?: number; serverPid?: number } = {};
  let output = "", errors = "";
  owner.stdout!.on("data", bytes => {
    output += bytes;
    for (const line of output.trim().split("\n")) { try { Object.assign(pids, JSON.parse(line)); } catch { /* incomplete line */ } }
  });
  owner.stderr!.on("data", bytes => { errors += bytes; });
  const live = (pid: number) => {
    try { return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; }
  };
  try {
    await expect.poll(() => pids.serverPid, { timeout: 10000, message: errors }).toBeGreaterThan(0);
    expect(live(pids.serverPid!)).toBe(true);
    const exited = new Promise(resolve => owner.once("exit", resolve));
    owner.kill("SIGKILL"); await exited;
    await expect.poll(() => live(pids.serverPid!), { timeout: 5000 }).toBe(false);
    await expect.poll(() => live(pids.runnerPid!), { timeout: 5000 }).toBe(false);
  } finally {
    owner.kill("SIGKILL");
    if (pids.runnerPid) { try { process.kill(-pids.runnerPid, "SIGKILL"); } catch { /* already stopped */ } }
    if (pids.serverPid) { try { process.kill(pids.serverPid, "SIGKILL"); } catch { /* already stopped */ } }
    owner.stdout?.destroy(); owner.stderr?.destroy();
  }
}, 30000);
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
it("preserves inert argv and aggregate environment sizes supported by direct spawn", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-runner-payload-")); roots.push(root);
  // Each variable/argument is small; only their serialized aggregate is large.
  const env = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`INERT_${i}`, "x".repeat(1500)]));
  const args = ["-e", "console.log(Object.values(process.env).filter(v=>v==='x'.repeat(1500)).length,process.argv[1].length)", "y".repeat(2000)];
  const collect = (child: ReturnType<typeof spawn>) => new Promise<{ code: number | null; output: string; error: string }>((resolve, reject) => {
    let output = "", error = "";
    child.stdout!.on("data", bytes => { output += bytes; }); child.stderr!.on("data", bytes => { error += bytes; }); child.stdin?.end();
    child.on("error", reject); child.on("close", code => resolve({ code, output, error }));
  });
  const direct = await collect(spawn(process.execPath, args, { cwd: root, env, windowsHide: true }));
  expect(direct).toEqual({ code: 0, output: "60 2000\n", error: "" });
  expect(await collect(spawnToolRunner(process.execPath, args, { cwd: root, env, stateDir: root, discoveryDir: join(root, "discovery") }))).toEqual(direct);
}, 30_000);
it.skipIf(process.platform !== "linux").each([false, true])("delivers filter and stdin separately (owner supervision: %s)", async killOnOwnerExit => {
  const root = mkdtempSync(join(tmpdir(), "runner-filter-pipe-"));
  roots.push(root);
  const fields = "const fs=require('node:fs'); console.log(fs.readFileSync(0,'utf8') + ':' + fs.readFileSync(3,'utf8'))";
  const child = spawnToolRunner(process.execPath, ["-e", fields], {
    cwd: root, env: {}, stateDir: root, discoveryDir: join(root, "discovery"), killOnOwnerExit,
    seccompFilter: Buffer.from("filter-fixture").toString("base64"),
  });
  let output = "";
  child.stdout!.on("data", bytes => { output += bytes; });
  child.stdin!.end("stdin-fixture");
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  expect(code).toBe(0);
  expect(output.trim()).toBe("stdin-fixture:filter-fixture");
});
it("registers before executing real code, survives empty env and removes its record", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-runner-real-")); roots.push(root);
  const discoveryDir = join(root, "discovery");
  const child = spawnToolRunner(process.execPath, ["-e", "setTimeout(()=>console.log('inert'),1500)"], {
    cwd: root, env: {}, stateDir: root, discoveryDir,
  });
  let output = "", errors = "";
  child.stdout!.on("data", bytes => { output += bytes; });
  child.stderr!.on("data", bytes => { errors += bytes; });
  const code = await new Promise<number | null>((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  expect(errors).toBe(""); expect(code).toBe(0); expect(output.trim()).toBe("inert");
  expect(readdirSync(discoveryDir).filter(name => name.endsWith(".json"))).toEqual([]);
}, 30_000);

it.skipIf(process.platform !== "win32")("publishes exact user ownership on each Windows record before command code", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-record-owner-")); roots.push(root);
  const discoveryDir = join(root, "discovery"), executionId = "a".repeat(32);
  const module = new URL("./tool-runner-registry.ts", import.meta.url).href;
  const paths = [join(discoveryDir, `${executionId}.json`), join(root, "tool-runners", `${executionId}.json`)];
  const code = `import(${JSON.stringify(module)}).then(m=>console.log(${JSON.stringify(paths)}.every(path=>m.ownerOnlyPath(path,false))))`;
  const child = spawnToolRunner(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", code], { cwd: root, env: {}, stateDir: root, discoveryDir, executionId });
  let output = "", error = ""; child.stdout!.on("data", bytes => { output += bytes; }); child.stderr!.on("data", bytes => { error += bytes; }); child.stdin!.end();
  const status = await new Promise((resolve, reject) => { child.on("close", resolve); child.on("error", reject); });
  expect({ status, output: output.trim(), error }).toEqual({ status: 0, output: "true", error: "" });
}, 30_000);

it.skipIf(process.platform !== "linux")("attests a real env -i indirect process and a setsid double fork under the subreaper", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-subreeper-real-")); roots.push(root);
  const discoveryDir = join(root, "discovery");
  const target = join(root, "pid");
  // Python's parent exits; setsid + the second fork are adopted by the subreaper.
  const program = `import os,time\nif os.fork(): os._exit(0)\nos.setsid()\nif os.fork(): os._exit(0)\nopen(${JSON.stringify(target)},'w').write(str(os.getpid()))\ntime.sleep(2)`;
  const child = spawnToolRunner("/usr/bin/env", ["-i", "/usr/bin/python3", "-I", "-c", program], { cwd: root, env: {}, stateDir: root, discoveryDir });
  let errors = ""; child.stderr!.on("data", bytes => { errors += bytes; });
  const done = new Promise<number | null>((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  let pid = 0;
  for (let i = 0; i < 100 && !pid; i++) { try { pid = Number(readFileSync(target, "utf8")); } catch { await new Promise(resolve => setTimeout(resolve, 40)); } }
  expect(pid).toBeGreaterThan(0);
  expect(findToolRunner({ pid, registryDirs: [discoveryDir] })?.executionId).toMatch(/^[a-f0-9]{32}$/);
  expect(await done).toBe(0); expect(errors).toBe("");
}, 15_000);
it.skipIf(process.platform !== "win32")("terminates detached job members if the runner owner is killed", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-job-owner-death-")); roots.push(root);
  const target = join(root, "pid");
  const code = `require('node:fs').writeFileSync(${JSON.stringify(target)},String(process.pid));setInterval(()=>{},1000)`;
  const launcher = `require('node:child_process').spawn(${JSON.stringify(process.execPath)},['-e',${JSON.stringify(code)}],{stdio:'ignore',env:{},detached:true,windowsHide:true}).unref()`;
  const child = spawnToolRunner(process.execPath, ["-e", launcher], { cwd: root, env: {}, stateDir: root, discoveryDir: join(root, "discovery") });
  child.stdout!.resume(); child.stderr!.resume(); child.stdin!.end();
  let pid = 0;
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  try {
    for (let i = 0; i < 100 && !pid; i++) { try { pid = Number(readFileSync(target, "utf8")); } catch { await new Promise(resolve => setTimeout(resolve, 50)); } }
    expect(pid).toBeGreaterThan(0); child.kill("SIGKILL");
    for (let i = 0; i < 40 && alive(); i++) await new Promise(resolve => setTimeout(resolve, 50));
    expect(alive()).toBe(false);
  } finally { if (pid && alive()) process.kill(pid, "SIGKILL"); child.kill("SIGKILL"); }
}, 20_000);

it.skipIf(process.platform === "win32")("keeps fallback group members attested after the direct launcher exits", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-group-lifetime-")); roots.push(root);
  const target = join(root, "pid"), discoveryDir = join(root, "discovery");
  const member = `require('node:fs').writeFileSync(${JSON.stringify(target)},String(process.pid));setTimeout(()=>{},1800)`;
  const launcher = `require('node:child_process').spawn(${JSON.stringify(process.execPath)},['-e',${JSON.stringify(member)}],{env:{},stdio:'ignore'}).unref()`;
  const child = spawnToolRunner(process.execPath, ["-e", launcher], { cwd: root, env: {}, stateDir: root, discoveryDir, linuxSubreaper: false });
  let closed = false; child.stdout!.resume(); child.stderr!.resume(); child.stdin!.end();
  const done = new Promise((resolve, reject) => { child.on("close", code => { closed = true; resolve(code); }); child.on("error", reject); });
  let pid = 0;
  for (let i = 0; i < 80 && !pid; i++) { try { pid = Number(readFileSync(target, "utf8")); } catch { await new Promise(resolve => setTimeout(resolve, 25)); } }
  expect(pid).toBeGreaterThan(0);
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(closed).toBe(false);
  expect(findToolRunner({ pid, registryDirs: [discoveryDir] })?.executionId).toMatch(/^[a-f0-9]{32}$/);
  expect(await done).toBe(0);
}, 15_000);

it.skipIf(process.platform !== "win32")("closes pipes when cancelled during native bootstrap", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-bootstrap-stop-")); roots.push(root);
  for (let attempt = 0; attempt < 12; attempt++) {
    const child = spawnToolRunner(process.execPath, ["-e", "setInterval(()=>{},1000)"], { cwd: root, env: {}, stateDir: root, discoveryDir: join(root, "discovery") });
    child.stdout!.resume(); child.stderr!.resume(); child.stdin!.end();
    const closed = await new Promise<boolean>((resolve, reject) => {
      const stop = setTimeout(() => killProcessTree(child, { force: true }), 500);
      const limit = setTimeout(() => { child.kill("SIGKILL"); child.stdout!.destroy(); child.stderr!.destroy(); resolve(false); }, 3000);
      child.once("error", reject); child.once("close", () => { clearTimeout(stop); clearTimeout(limit); resolve(true); });
    });
    expect(closed, `native bootstrap cancellation attempt ${attempt}`).toBe(true);
  }
}, 30_000);
