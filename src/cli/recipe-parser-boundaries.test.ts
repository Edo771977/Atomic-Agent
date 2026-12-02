import { spawn } from "node:child_process";
import { expect, it } from "vitest";

it("keeps collection-key YAML diagnostics in JSON without writing a process warning to real stderr", async () => {
  const command = new URL("./recipe-command.ts", import.meta.url).href;
  const yaml = "title: Review\nprompt: Say hello\n? [synthetic-warning-marker]\n: value\n";
  const code = `process.exitCode=await(await import(${JSON.stringify(command)})).recipeCommand(['check','-','--json'],{readStdin:async()=>${JSON.stringify(yaml)}});`;
  const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", code], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const result = await new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    let stdout = "", stderr = "";
    const deadline = setTimeout(() => { child.kill(); reject(new Error("Recipe parser subprocess did not finish in 10 seconds.")); }, 10_000);
    child.stdout.on("data", bytes => { stdout += bytes; });
    child.stderr.on("data", bytes => { stderr += bytes; });
    child.on("error", error => { clearTimeout(deadline); reject(error); });
    child.on("close", status => { clearTimeout(deadline); resolve({ status, stdout, stderr }); });
  });
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, error: expect.any(String) });
  expect(result.stderr).toBe("");
});
