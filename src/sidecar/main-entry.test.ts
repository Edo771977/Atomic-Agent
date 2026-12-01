import { execFile, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { beforeAll, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const entry = join(root, "dist/sidecar/main.js");
beforeAll(async () => {
  // CI also runs this file without a preceding root build. Compile the actual
  // sources, rather than relying on a stale artifact or a replacement launcher.
  if (process.env.ATOMIC_AGENT_SIDECAR_ENTRY_TEST_BUILT !== "1") {
    await promisify(execFile)(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"],
      { cwd: root, windowsHide: true, timeout: 60_000, maxBuffer: 64 * 1024 });
  }
}, 65_000);

async function runProcess(binary: string, imported = false, unrelatedArgv = false) {
  const stateParent = resolve(tmpdir());
  const state = mkdtempSync(join(stateParent, "sidecar-entry-state-"));
  const frames: Record<string, unknown>[] = [];
  let buffer = "";
  let bytes = 0;
  let stderrBytes = 0;
  let timedOut = false;
  let overflow = false;
  let started = false;
  const script = `await import(${JSON.stringify(pathToFileURL(binary).href)}); process.stdout.write(JSON.stringify({ imported: true, marker: process.env.ATOMIC_AGENT_TOOL_CHILD }) + "\\n");`;
  const args = imported ? ["--input-type=module", "--eval", script, ...(unrelatedArgv ? ["other-host.js"] : [])] : [binary];
  const child = spawn(process.execPath, args, { cwd: root, windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"], env: { ...process.env,
      ATOMIC_AGENT_STATE_DIR: state, ATOMIC_AGENT_OFFLINE: "1",
      ...(imported ? { ATOMIC_AGENT_TOOL_CHILD: "1" } : {}),
    } });
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(yes => child.once("close", (code, signal) => yes({ code, signal })));
  child.on("error", () => { /* Exit/assertions report launch failure without raw diagnostics. */ });
  child.stdin.on("error", () => {});
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    bytes += Buffer.byteLength(chunk);
    if (bytes > 128 * 1024) { overflow = true; child.kill("SIGKILL"); return; }
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
      let frame: Record<string, unknown>;
      try { frame = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
      if (!frame || typeof frame !== "object") continue;
      frames.push(frame);
      if (!imported && !started && frame.kind === "response" && frame.correlationId === "entry-ping") {
        started = true;
        child.stdin.end(JSON.stringify({ kind: "request", id: "entry-shutdown", type: "shutdown", payload: {} }) + "\n");
      }
    }
  });
  child.stderr.on("data", (chunk: Buffer) => { stderrBytes += chunk.length; });
  const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, 20_000);
  if (imported) child.stdin.end();
  else child.stdin.write(JSON.stringify({ kind: "request", id: "entry-ping", type: "ping", payload: {} }) + "\n");
  try {
    const exit = await closed;
    return { ...exit, timedOut, overflow, frames, state, stateFiles: readdirSync(state), stderrBytes };
  } finally {
    clearTimeout(timer);
    if (dirname(state) !== stateParent) throw new Error("Unexpected state fixture directory");
    rmSync(state, { recursive: true, force: true });
  }
}

it.each(["normal", "with spaces"])("starts the actual sidecar and answers ping/shutdown: %s", async mode => {
  const parent = dirname(dirname(entry));
  // Physical byte copies preserve the real main body and relative imports.
  // No symlink, argv mutation, bootstrap wrapper or alternate server is used.
  const copy = mode === "with spaces" ? mkdtempSync(join(parent, ".sidecar entry ")) : undefined;
  try {
    if (copy) for (const file of readdirSync(dirname(entry))) {
      if (/\.(?:ts|js)$/.test(file) && !file.endsWith(".test.ts")) copyFileSync(join(dirname(entry), file), join(copy, file));
    }
    const result = await runProcess(copy ? join(copy, "main.js") : entry);
    expect({ code: result.code, signal: result.signal, timedOut: result.timedOut, overflow: result.overflow }).toEqual({ code: 0, signal: null, timedOut: false, overflow: false });
    const responses = result.frames.filter(frame => frame.kind === "response");
    expect(responses.map(frame => frame.correlationId)).toEqual(["entry-ping", "entry-shutdown"]);
    expect(responses[0]).toMatchObject({ ok: true, payload: { ok: true, stateDir: result.state } });
    expect(responses[1]).toMatchObject({ ok: true, payload: { ok: true } });
    expect(result.frames.filter(frame => frame.kind === "event" && frame.type === "log")).toHaveLength(1);
  } finally {
    if (copy) {
      if (dirname(copy) !== parent) throw new Error("Unexpected module fixture directory");
      rmSync(copy, { recursive: true, force: true });
    }
  }
}, 30_000);

it.each([false, true])("imports without bootstrap or marker removal (unrelated argv: %s)", async unrelatedArgv => {
  const result = await runProcess(entry, true, unrelatedArgv);
  expect({ code: result.code, timedOut: result.timedOut, overflow: result.overflow }).toEqual({ code: 0, timedOut: false, overflow: false });
  expect(result.frames).toEqual([{ imported: true, marker: "1" }]);
  expect(result.stateFiles).toEqual([]);
}, 30_000);
