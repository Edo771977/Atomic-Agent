import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { it } from "vitest";
import { interpretHookRun } from "./hook-output.js";
import { runHookCommand } from "./hook-runner.js";
import type { HookCommand } from "./hook-types.js";

const host = it.runIf(process.env.ATOMIC_AGENT_HOOK_TREE_HOST === "1");
const probe = `
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const mode = process.argv[2];
if (mode === "background") {
  spawn(process.execPath, [__filename, "0"], { stdio: "ignore", detached: true }).unref();
} else if (mode === "json") {
  console.log(JSON.stringify({decision:"block",reason:"test"}));
} else if (mode === "bulk") {
  process.stdout.write("x".repeat(150000));
  process.stderr.write("y".repeat(150000));
  process.exitCode = 7;
} else if (mode === "deny") {
  console.error("deny");
  process.exitCode = 2;
} else if (+mode > 0) {
  spawn(process.execPath, [__filename, String(mode - 1)], { stdio: "inherit" });
} else {
  process.on("SIGTERM", () => {});
  writeFileSync("started", "yes");
  setTimeout(() => writeFileSync("late", "bad"), process.platform === "win32" ? 1600 : 3600);
}`;

async function fixture(test: (cwd: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "hook project "));
  const cwd = join(root, "sub folder");
  try {
    await mkdir(cwd);
    await writeFile(join(cwd, "probe file.cjs"), probe);
    await test(cwd);
  } finally {
    await rm(root, { force: true, recursive: true, maxRetries: 4 });
  }
}

function hook(mode: string, timeoutMs = 5000): HookCommand {
  return { type: "command", command: mode === "orphan"
    ? (process.platform === "win32" ? 'start "" /b node "probe file.cjs" 0' : 'node "probe file.cjs" 0 &')
    : 'node "probe file.cjs" ' + mode, timeoutMs,
    source: { kind: "user", file: "hooks.json" } };
}

for (const cancel of [false, true]) {
  for (const depth of [0, 1, 2, "orphan"]) {
    host.concurrent((cancel ? "abort " : "timeout ") + depth, ({ expect }) => fixture(async cwd => {
      const controller = new AbortController();
      const command = hook(String(depth), cancel ? 8000 : 900);
      const pending = runHookCommand(command, {}, { cwd, signal: controller.signal });
      await expect.poll(() => readFile(join(cwd, "started"), "utf8").catch(() => undefined), { timeout: 1500 }).toBe("yes");
      const observed = performance.now();
      if (cancel) controller.abort();
      const result = await pending;
      const returned = performance.now();
      await delay(Math.max(0, observed + (process.platform === "win32" ? 1900 : 4000) - returned));
      await expect(readFile(join(cwd, "late"))).rejects.toMatchObject({ code: "ENOENT" });
      if (cancel) {
        expect(returned - observed).toBeLessThan(200);
        expect(result.spawnError).toBe("cancelled");
      } else {
        expect(result.durationMs).toBeLessThan(3500);
        expect(result.timedOut).toBe(true);
        if (process.platform === "win32") expect(result.stopConfirmed).toBe(true);
        expect(interpretHookRun("PreToolUse", command, result)).toMatchObject({
          decision: "none", error: expect.stringContaining("timed out"),
        });
      }
    }), 10000);
  }
}

host.concurrent("preserves a background child after success", ({ expect }) => fixture(async cwd => {
  const result = await runHookCommand(hook("background"), {}, { cwd });
  expect(result.exitCode).toBe(0);
  await expect.poll(() => readFile(join(cwd, "late"), "utf8").catch(() => undefined), { timeout: 5000 }).toBe("bad");
}), 10000);

host("returns within 500 ms of timeout for a cooperative hook", ({ expect }) => fixture(async cwd => {
  const command = { ...hook("simple", 500), command: 'node -e "console.log(1); setTimeout(() => {}, 30000)"' };
  const started = performance.now();
  const result = await runHookCommand(command, {}, { cwd });
  const latency = performance.now() - started - command.timeoutMs;
  console.log("timeout-return-ms", latency);
  expect(result.stdout.trim()).toBe("1");
  expect(result.timedOut).toBe(true);
  expect(result.stopConfirmed).toBe(true);
  expect(latency).toBeLessThan(500);
}));

host("keeps decisions, output limits and exit codes", ({ expect }) => fixture(async cwd => {
  const json = await runHookCommand(hook("json"), {}, { cwd });
  console.log("normal-ms", json.durationMs);
  expect(json.exitCode).toBe(0);
  expect(interpretHookRun("PreToolUse", hook("json"), json)).toEqual({ decision: "deny", reason: "test" });
  const denied = await runHookCommand(hook("deny"), {}, { cwd });
  expect(denied.exitCode).toBe(2);
  expect(interpretHookRun("PreToolUse", hook("deny"), denied)).toEqual({ decision: "deny", reason: "deny" });
  const bulk = await runHookCommand(hook("bulk"), {}, { cwd });
  expect(bulk.exitCode).toBe(7);
  expect(bulk.stdout.length).toBe(65536);
  expect(bulk.stderr.length).toBe(65536);
}));
