import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runHookCommand } from "../hooks/hook-runner.js";
import { hasConsoleLogin } from "../tui/persona-consent-host.js";
import { expect, it } from "vitest";
import { spawnToolRunner } from "../sandbox/tool-runner.js";

it("a registered child with a bearer and terminal input has no default authority", async () => {
  const root = mkdtempSync(join(tmpdir(), "persona-child-"));
  const discoveryDir = join(root, "discovery");
  const registry = new URL("../sandbox/tool-runner-registry.ts", import.meta.url).href;
  const consent = new URL("./persona-consent.ts", import.meta.url).href;
  const loader = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
  // Isolate only account discovery. All ancestry/start/ACL/Job checks are real.
  const wrapper = `import {findToolRunner as real} from ${JSON.stringify(registry)};
    export const findToolRunner=options=>real({...options,registryDirs:[${JSON.stringify(discoveryDir)}]});`;
  const code = `import {registerHooks} from 'node:module';
    registerHooks({resolve(s,c,next){if(c.parentURL?.includes('/usage-operator-context.')&&s.endsWith('/tool-runner-registry.js'))return {url:${JSON.stringify("data:text/javascript," + encodeURIComponent(wrapper))},shortCircuit:true};return next(s,c)}});
    const {createPersonaConsentAuthority}=await import(${JSON.stringify(consent)});
    for(const k of Object.keys(process.env))if(k.toUpperCase()==='ATOMIC_AGENT_TOOL_CHILD')delete process.env[k];
    let prompts=0;const service=createPersonaConsentAuthority({isInteractive:()=>true,present:async()=>{prompts++;return 'confirm'}});
    const receipt=await service.local.request({operation:'secret_read',resource:'a'.repeat(64),revision:'b'.repeat(64),context:'c'.repeat(64),preview:'Review masked settings'});
    console.log(JSON.stringify({denied:receipt===null,prompts,hasOwnerBearer:process.env.ATOMIC_AGENT_API_KEY==='synthetic-owner-bearer',markerPresent:Object.keys(process.env).some(k=>k.toUpperCase()==='ATOMIC_AGENT_TOOL_CHILD')}));`;
  const child = spawnToolRunner(process.execPath, ["--import", loader, "--input-type=module", "-e", code], {
    cwd: root, stateDir: root, discoveryDir,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ATOMIC_AGENT_API_KEY: "synthetic-owner-bearer" },
  });
  try {
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      let stdout = ""; let stderr = "";
      child.stdout?.on("data", value => { stdout += value; }); child.stderr?.on("data", value => { stderr += value; });
      child.once("error", reject); child.once("close", code => resolve({ code, stdout, stderr })); child.stdin?.end();
    });
    expect(result.code, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout.trim())).toEqual({ denied: true, prompts: 0, hasOwnerBearer: true, markerPresent: false });
  } finally { child.kill(); rmSync(root, { recursive: true, force: true }); }
}, 60_000);

it("requires a system shell chain ending in a privileged console login", () => {
  const console = { group: 10, parent: 8, session: 9, terminal: 1025 };
  function chain(image: string) {
    return hasConsoleLogin(console, pid => pid === 8
      ? { ...console, image, uid: 1000, parent: 2 }
      : { ...console, image: "/usr/bin/login", uid: 0, parent: 1 });
  }
  expect(chain("/usr/bin/bash")).toBe(true);
  expect(chain("/usr/bin/node")).toBe(false);
});

it.skipIf(process.platform !== "linux")("denies a real hook on a pseudo-terminal before presentation", async () => {
  const root = mkdtempSync(join(tmpdir(), "hook-terminal-"));
  const host = new URL("../tui/persona-consent-host.ts", import.meta.url).href;
  const loader = new URL("../../node_modules/tsx/dist/loader.mjs", import.meta.url).href;
  try {
    writeFileSync(join(root, "probe.mjs"), `
      import { composeTuiPersonaConsent } from ${JSON.stringify(host)};
      if (!process.stdin.isTTY || !process.stdout.isTTY) process.exit(2);
      let calls = 0;
      const authority = composeTuiPersonaConsent(async () => { calls++; return "deny"; });
      await authority.local.request({operation:"facts_save", resource:"a".repeat(64),
        revision:"b".repeat(64), context:"c".repeat(64), preview:"Review fixture"});
      if (calls !== 0) process.exit(3);
    `);
    const result = await runHookCommand({ type: "command", timeoutMs: 20000,
      source: { kind: "user", file: "fixture" }, command: `script -qec 'node --import "${loader}" probe.mjs' /dev/null` }, {}, { cwd: root });
    expect(result.exitCode, result.stderr).toBe(0);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30000);
