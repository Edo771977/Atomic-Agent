import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("keeps collection-key YAML diagnostics in JSON without writing a process warning to real stderr", () => {
  const command = new URL("./recipe-command.ts", import.meta.url).href;
  const yaml = "title: Review\nprompt: Say hello\n? [synthetic-warning-marker]\n: value\n";
  const code = `process.exitCode=await(await import(${JSON.stringify(command)})).recipeCommand(['check','-','--json'],{readStdin:async()=>${JSON.stringify(yaml)}});`;
  const result = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", code], { encoding: "utf8", timeout: 10_000, windowsHide: true });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, error: expect.any(String) });
  expect(result.stderr).toBe("");
});
