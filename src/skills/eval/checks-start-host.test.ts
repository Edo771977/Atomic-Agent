import { spawn as spawnProcess, type SpawnOptionsWithoutStdio } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { runCheck } from "./checks.js";
import { buildCommandEnv } from "../../sandbox/command-env.js";

const host = it.runIf(process.platform === "win32" && process.env.ATOMIC_AGENT_CHECK_START_HOST === "1");
const probe = vi.hoisted(() => ({ elapsed: 0 }));
// Only inject a pause into the real supervisor. Both shell and job run on Windows.
vi.mock("node:child_process", async original => {
  const real = await original<typeof import("node:child_process")>();
  return { ...real, spawn(file: string, args: string[] | SpawnOptionsWithoutStdio, opts?: SpawnOptionsWithoutStdio) {
    if (!Array.isArray(args)) return real.spawn(file, args);
    const mode = opts?.env?.SKILL_EVAL_TASKS_DIR;
    const script = args.at(-1)!;
    const sleep = "[Threading.Thread]::Sleep(16000)\n";
    if (mode === "slow") args[args.length - 1] = sleep + script;
    if (mode === "gap") {
      const point = "$created=[AtomicToolJob]::CreateProcessW";
      if (!script.includes(point)) throw Error("missing creation point");
      args[args.length - 1] = script.replace(point, "[IO.File]::WriteAllText('gap.txt','yes')\n" + sleep + point);
    }
    const start = performance.now();
    const child = real.spawn(file, args, opts);
    child.stderr.once("data", () => { probe.elapsed = Math.round(performance.now() - start); });
    return child;
  } };
});

async function fixture(test: (workingDir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "check project "));
  const workingDir = join(dir, "sub folder");
  try {
    await mkdir(workingDir);
    await test(workingDir);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

host("matches pre-job shell quoting, expansion and UTF-8 output", () => fixture(async workingDir => {
  await writeFile(join(workingDir, "print args.cjs"), `
    const text = require("node:fs").readFileSync(0, "utf8");
    console.error(JSON.stringify([text, ...process.argv.slice(2)]));
    process.exitCode = 3;
  `);
  const answer = "caffè 🙂";
  const run = 'node -e "process.exit(0)" && node "print args.cjs" "più spazi!" "%SKILL_EVAL_TASKS_DIR%"';
  const tasksDir = "città e perché";
  const legacy = spawnProcess(run, { cwd: workingDir, shell: true, stdio: "pipe",
    env: { ...buildCommandEnv(process.env), SKILL_EVAL_TASKS_DIR: tasksDir } });
  let output = "";
  legacy.stderr.setEncoding("utf8").on("data", data => { output += data; });
  legacy.stdin.end(answer);
  expect(await new Promise(resolve => legacy.once("close", resolve))).toBe(3);
  expect(JSON.parse(output)).toEqual([answer, "più spazi!", tasksDir]);
  const check = await runCheck({ type: "command", run, timeoutMs: 5000 }, { workingDir, answer, tasksDir });
  console.log("ready-ms", probe.elapsed);
  expect(check.detail).toBe("exit 3: " + output.trim());
}), 25000);

for (const mode of ["slow", "gap"]) {
  host.concurrent("does not start late during " + mode, ({ expect }) => fixture(async workingDir => {
    const result = await runCheck({ type: "command", run: "echo bad>late.txt", timeoutMs: 4000 },
      { workingDir, answer: "", tasksDir: mode });
    if (mode === "gap") expect(await readFile(join(workingDir, "gap.txt"), "utf8")).toBe("yes");
    await delay(2500);
    await expect(readFile(join(workingDir, "late.txt"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(result).toEqual({ type: "command", passed: false,
      detail: "Check did not start. Windows supervisor startup exceeded 15000ms." });
  }), 25000);
}
