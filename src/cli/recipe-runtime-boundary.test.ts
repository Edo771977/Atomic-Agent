import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { spawnToolRunner } from "../sandbox/tool-runner.js";

const GOOD = 'title: Inert runner fixture\nprompt: Summarise the project notes.\n';
function collect(child: ReturnType<typeof spawn>) {
  let stdout = "", stderr = "";
  child.stdout!.on("data", bytes => { stdout += bytes; });
  child.stderr!.on("data", bytes => { stderr += bytes; });
  child.stdin?.end();
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}
it.each(["file", "stdin"])("keeps #351 attestation after erasing the environment (%s recipe)", async source => {
  const root = mkdtempSync(join(tmpdir(), "recipe-runtime-boundary-"));
  try {
    const file = join(root, "recipe.yaml");
    writeFileSync(file, GOOD);
    const discoveryDir = join(root, "discovery");
    const boundary = new URL("./runtime-tool-boundary.ts", import.meta.url).href;
    const command = new URL("./recipe-command.ts", import.meta.url).href;
    const args = ["recipe", "check", source === "file" ? file : "-", "--json"];
    const code = `delete process.env.ATOMIC_AGENT_TOOL_CHILD;
      const {enforceCliToolBoundary}=await import(${JSON.stringify(boundary)});
      const argv=${JSON.stringify(args)};
      const refusal=await enforceCliToolBoundary(argv,{registryDirs:[${JSON.stringify(discoveryDir)}]});
      if(refusal!==undefined) throw new Error('inert operation wrongly requested consent');
      if(process.env.ATOMIC_AGENT_TOOL_CHILD!=='1') throw new Error('attestation did not restore child identity');
      process.exitCode=await(await import(${JSON.stringify(command)})).recipeCommand(argv.slice(1),{readStdin:async()=>${JSON.stringify(GOOD)}});`;
    const result = await collect(spawnToolRunner(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", code], { cwd: root, env: {}, stateDir: root, discoveryDir }));
    if (source === "file") {
      expect(result.code).toBe(1);
      expect(result.stdout).not.toContain("Summarise the project notes");
      expect(result.stderr + result.stdout).toMatch(/operator|person.*terminal/i);
    } else {
      expect(result.code).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, recipe: { title: "Inert runner fixture" } });
      expect(result.stderr).toBe("");
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);

it.skipIf(process.platform === "win32")("refuses a real FIFO without waiting for a writer", async () => {
  const root = mkdtempSync(join(tmpdir(), "recipe-fifo-"));
  try {
    const file = join(root, "input.fifo");
    execFileSync("mkfifo", [file]);
    const command = new URL("./recipe-command.ts", import.meta.url).href;
    const code = `process.exitCode=await(await import(${JSON.stringify(command)})).recipeCommand(['check',${JSON.stringify(file)}]);`;
    const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", code], { cwd: root, env: {}, windowsHide: true });
    let timedOut = false;
    const deadline = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, 5000);
    try {
      const result = await collect(child);
      expect(timedOut).toBe(false);
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/regular file/i);
    } finally { clearTimeout(deadline); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
