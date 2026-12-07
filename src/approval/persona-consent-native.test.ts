import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { spawnToolRunner } from "../sandbox/tool-runner.js";

it("a real registered child with the owner bearer and a forged TTY cannot acquire persona consent", async () => {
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
    const receipt=await service.local.request({operation:'secret_read',resource:'a'.repeat(64),revision:'b'.repeat(64),context:'c'.repeat(64)});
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
