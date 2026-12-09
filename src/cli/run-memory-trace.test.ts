import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RUN_MEMORY_TRACE_ENV, startRunMemoryTrace } from "./run-memory-trace.js";

/**
 * Issue #106: the live run was found at 126 GiB after `pending` with no
 * record of when the memory grew or what the process was doing. The trace
 * says it, and keeps saying it from a worker thread when the main loop
 * stops turning.
 */
type TraceRecord = Record<string, unknown> & { kind: string; t: number };

const readTrace = (path: string): TraceRecord[] =>
  readFileSync(path, "utf8").split("\n").filter((line) => line.length > 0).map((line) => JSON.parse(line) as TraceRecord);

const MAIN_FIELDS = ["rss", "heapUsed", "heapTotal", "external", "arrayBuffers", "lagMs"];
const WORKER_FIELDS = ["rss", "heartbeatAgeMs"];

function expectNumbers(record: TraceRecord, fields: string[]): void {
  for (const field of fields) expect(typeof record[field], `${record.kind}.${field}`).toBe("number");
}

function waitForSamples(
  path: string,
  condition: (records: TraceRecord[]) => boolean,
): Promise<void> {
  return vi.waitFor(() => {
    expect(condition(readTrace(path))).toBe(true);
  }, { timeout: 5_000 });
}

describe("the run memory trace (issue #106)", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("is off when the variable is unset or empty: nothing opened, no worker", () => {
    dir = mkdtempSync(join(tmpdir(), "aa-trace-off-"));
    expect(startRunMemoryTrace({})).toBeNull();
    expect(startRunMemoryTrace({ [RUN_MEMORY_TRACE_ENV]: "  " })).toBeNull();
  });

  it("writes a start record, phase pairs in order, and main and worker samples", async () => {
    dir = mkdtempSync(join(tmpdir(), "aa-trace-unit-"));
    const path = join(dir, "trace.ndjson");
    const trace = startRunMemoryTrace({ [RUN_MEMORY_TRACE_ENV]: path }, { argv: ["--cwd", "/secret/place", "--allow-command=x y"], intervalMs: 100 });
    expect(trace).not.toBeNull();
    try {
      const outer = trace!.enter("outer");
      const started = Date.now();
      await trace!.span("inner", async () => {
        await waitForSamples(path, (records) =>
          Date.now() - started >= 200 &&
          records.some((record) => record.kind === "main" && record.phase === "inner") &&
          records.some((record) => record.kind === "worker" && record.phase === "inner"),
        );
      }, { n: 1 });
      expect(() => trace!.span("throws", () => { throw new Error("no"); })).toThrow("no");
      const hook = trace!.phaseHook("shutdown:");
      hook("mcp", "enter");
      hook("mcp", "exit", false);
      outer();
      await waitForSamples(path, (records) =>
        records.filter((record) => record.kind === "main").length >= 3 &&
        records.filter((record) => record.kind === "worker").length >= 2,
      );
    } finally {
      await trace!.stop();
    }
    const records = readTrace(path);
    const start = records[0]!;
    expect(start).toMatchObject({ kind: "start", pid: process.pid, platform: process.platform, node: process.version, flags: ["--cwd", "--allow-command"], argCount: 3 });
    expect(JSON.stringify(start)).not.toContain("/secret/place");
    const phases = records.filter((r) => r.kind === "phase").map((r) => `${String(r.edge)}:${String(r.phase)}${r.edge === "exit" ? `:${String(r.ok)}` : ""}`);
    expect(phases).toEqual([
      "enter:outer", "enter:inner", "exit:inner:true", "enter:throws", "exit:throws:false",
      "enter:shutdown:mcp", "exit:shutdown:mcp:false", "exit:outer:true",
    ]);
    const innerExit = records.find((r) => r.kind === "phase" && r.phase === "inner" && r.edge === "exit")!;
    expect(innerExit.n).toBe(1);
    expect(innerExit.ms as number).toBeGreaterThanOrEqual(200);
    const main = records.filter((r) => r.kind === "main");
    expect(main.length).toBeGreaterThanOrEqual(3);
    for (const sample of main) expectNumbers(sample, MAIN_FIELDS);
    expect(main.some((sample) => sample.phase === "inner")).toBe(true);
    const worker = records.filter((r) => r.kind === "worker");
    expect(worker.length).toBeGreaterThanOrEqual(2);
    for (const sample of worker) expectNumbers(sample, WORKER_FIELDS);
    expect(worker.some((sample) => sample.phase === "inner" || sample.lastPhase === "inner")).toBe(true);
    expect(records.at(-1)!.kind).toBe("stop");
  });

  it("keeps sampling from the worker while the main thread spins, with the phase and a growing heartbeat age", async () => {
    dir = mkdtempSync(join(tmpdir(), "aa-trace-spin-"));
    const path = join(dir, "trace.ndjson");
    const fixture = join(dir, "fixture.mts");
    const preload = join(dir, "rss-source.cjs");
    // RSS can fall after collection, working-set trimming or process teardown.
    // Exercise the real worker's measurement pipeline with a deterministic,
    // non-monotone source; ordinary trace tests above still use native RSS.
    const rssMiB = [256, 128, 160, 144, 176, 168, 184];
    writeFileSync(preload, `if (!require('node:worker_threads').isMainThread) {
      const values = ${JSON.stringify(rssMiB)}; let sample = 0;
      process.memoryUsage.rss = () => values[Math.min(sample++, values.length - 1)] * 1024 * 1024;
    }`);
    writeFileSync(fixture, [
      `import { startRunMemoryTrace } from ${JSON.stringify(pathToFileURL(join(process.cwd(), "src", "cli", "run-memory-trace.ts")).href)};`,
      `const trace = startRunMemoryTrace({ ${RUN_MEMORY_TRACE_ENV}: ${JSON.stringify(path)} }, { intervalMs: 250 });`,
      'import { readFileSync } from "node:fs";',
      // Wait for an actual baseline sample before blocking the main loop.
      `while (!readFileSync(${JSON.stringify(path)}, "utf8").includes('"kind":"worker"')) {`,
      "  await new Promise((resolve) => setTimeout(resolve, 50));",
      "}",
      "trace.enter(\"spin-phase\");",
      // Wait for observed worker progress, without yielding a main-loop turn.
      // A runner timeout remains only a deadlock guard, never a latency assertion.
      `const sampled = () => readFileSync(${JSON.stringify(path)}, 'utf8').split('\\n')`,
      `  .filter(line => line.endsWith('}')).map(line => JSON.parse(line))`,
      `  .filter(record => record.kind === 'worker' && record.phase === 'spin-phase').length;`,
      "while (sampled() < 5) await Promise.resolve();",
      "process.exit(0);",
    ].join("\n"));
    let err = "";
    const code = await new Promise<number | null>((resolve) => {
      const child = spawn(process.execPath, ["--require", preload, "--import", import.meta.resolve("tsx"), fixture], { stdio: ["ignore", "ignore", "pipe"] });
      child.stderr.on("data", (b: Buffer) => { err += b.toString(); });
      const killer = setTimeout(() => child.kill("SIGKILL"), 30_000);
      child.on("close", (exitCode) => {
        clearTimeout(killer);
        resolve(exitCode);
      });
    });
    expect(code, err).toBe(0);
    const records = readTrace(path);
    const entered = records.find((r) => r.kind === "phase" && r.phase === "spin-phase")!;
    expect(entered).toBeDefined();
    const exited = records.findIndex(record => record.kind === "exit");
    expect(exited).toBeGreaterThan(0);
    const during = records.slice(0, exited).filter(r => r.kind === "worker" && r.phase === "spin-phase");
    expect(during.length).toBeGreaterThanOrEqual(5);
    for (const sample of during) expect(sample.phase).toBe("spin-phase");
    const ages = during.map((sample) => sample.heartbeatAgeMs as number);
    for (let i = 1; i < ages.length; i += 1) expect(ages[i]!).toBeGreaterThanOrEqual(ages[i - 1]!);
    expect(ages.at(-1)!).toBeGreaterThan(ages[0]!);
    // The main thread wrote nothing while it spun.
    expect(records.filter(r => r.kind === "main" && r.phase === "spin-phase")).toEqual([]);
    const worker = records.filter(r => r.kind === "worker");
    expect(worker.map(record => record.rss)).toEqual(worker.map((_, index) => rssMiB[Math.min(index, rssMiB.length - 1)]! * 1024 * 1024));
    // The main thread's last record is exit; the independent sampler may
    // append another worker record before the process has finished exiting.
    expect(records.filter((record) => record.kind !== "worker").at(-1)).toMatchObject({ kind: "exit", code: 0, phase: "spin-phase" });
  }, 40_000);
});

/** The real `run` entry, with EOF on stdin: the command itself reads the variable. */
describe("run with ATOMIC_AGENT_RUN_MEMORY_TRACE (issue #106)", () => {
  let stateDir: string;
  let workingDir: string;
  let dir: string;
  afterEach(() => {
    for (const path of [stateDir, workingDir, dir]) rmSync(path, { recursive: true, force: true });
  });

  async function runCli(env: NodeJS.ProcessEnv, path: string): Promise<void> {
    const child = spawn(process.execPath, ["--import", "tsx", join(process.cwd(), "src", "cli", "index.ts"), "run", "--cwd", workingDir], {
      env, stdio: ["pipe", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    const closed = new Promise<number | null>((resolve) => child.once("close", resolve));
    const spawned = new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    const killer = setTimeout(() => child.kill("SIGKILL"), 45_000);
    try {
      await spawned;
      // Keep stdin empty until both threads sampled. Then send EOF and
      // observe the real shutdown, which can finish between sample ticks.
      while (child.exitCode === null && child.signalCode === null) {
        const records = existsSync(path) ? readTrace(path) : [];
        if (records.some((record) => record.kind === "main") &&
            records.some((record) => record.kind === "worker")) {
          child.stdin.end();
          const code = await closed;
          expect(code, stderr).toBe(0);
          return;
        }
        await delay(50);
      }
      await closed;
      throw new Error(`CLI closed before sampling (code ${child.exitCode ?? child.signalCode}): ${stderr}`);
    } finally {
      clearTimeout(killer);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await closed;
    }
  }

  const baseEnv = (): NodeJS.ProcessEnv => {
    stateDir = mkdtempSync(join(tmpdir(), "aa-trace-cli-state-"));
    workingDir = mkdtempSync(join(tmpdir(), "aa-trace-cli-cwd-"));
    dir = mkdtempSync(join(tmpdir(), "aa-trace-cli-out-"));
    mkdirSync(join(workingDir, ".atomic-agent", "skills"), { recursive: true });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ATOMIC_AGENT_STATE_DIR: stateDir,
      ATOMIC_AGENT_GRAMMARS_DIR: join(process.cwd(), "grammars"),
      ATOMIC_AGENT_ANALYTICS: "off",
    };
    delete env.VITEST;
    delete env.VITEST_WORKER_ID;
    delete env[RUN_MEMORY_TRACE_ENV];
    return env;
  };

  it("traces the run from boot through every shutdown step, with samples from both threads", async () => {
    const env = baseEnv();
    const path = join(dir, "run.ndjson");
    await runCli({ ...env, [RUN_MEMORY_TRACE_ENV]: path }, path);
    const records = readTrace(path);
    expect(records[0]).toMatchObject({ kind: "start", flags: ["--cwd"] });
    const entered = records.filter((r) => r.kind === "phase" && r.edge === "enter").map((r) => r.phase as string);
    const main = entered.filter((phase) => !phase.startsWith("shutdown:"));
    expect(main).toEqual(["boot", "stdin-read", "settle-gates", "session-save", "result-print", "hard-exit-arm", "stdin-close", "shutdown"]);
    const steps = entered.filter((phase) => phase.startsWith("shutdown:"));
    for (const step of ["shutdown:compaction", "shutdown:mcp", "shutdown:browser", "shutdown:consolidator", "shutdown:analytics", "shutdown:error-reporter", "shutdown:trace-export"]) {
      expect(steps).toContain(step);
    }
    // Each phase exits after it entered, and the shutdown steps lie inside the shutdown.
    const at = (phase: string, edge: string): number => records.findIndex((r) => r.kind === "phase" && r.phase === phase && r.edge === edge);
    for (const phase of entered) expect(at(phase, "exit")).toBeGreaterThan(at(phase, "enter"));
    expect(at("shutdown:compaction", "enter")).toBeGreaterThan(at("shutdown", "enter"));
    expect(at("shutdown:trace-export", "exit")).toBeLessThan(at("shutdown", "exit"));
    for (const sample of records.filter((r) => r.kind === "main")) expectNumbers(sample, MAIN_FIELDS);
    expect(records.some((r) => r.kind === "main")).toBe(true);
    const worker = records.filter((r) => r.kind === "worker");
    expect(worker.length).toBeGreaterThanOrEqual(1);
    for (const sample of worker) expectNumbers(sample, WORKER_FIELDS);
    // The worker thread samples on its own clock and may write one more line
    // while the process exits (see run-memory-trace.ts): the main thread's last line is the exit.
    expect(records.filter((r) => r.kind !== "worker").at(-1)).toMatchObject({ kind: "exit", code: 0 });
  }, 60_000);
});
