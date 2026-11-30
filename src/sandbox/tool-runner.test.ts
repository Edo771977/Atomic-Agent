import { afterEach, expect, it } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnToolRunner } from "./tool-runner.js";
import { findToolRunner } from "./tool-runner-registry.js";

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));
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
