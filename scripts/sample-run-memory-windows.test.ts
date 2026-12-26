import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isProcessRunning } from "../test/helpers/process-liveness.js";

const sampler = resolve(import.meta.dirname, "sample-run-memory.mjs");
describe.runIf(process.platform === "win32" && process.env.ATOMIC_AGENT_MEMORY_TEST === "1")("Windows memory guard", () => {
  it("samples before launch and verifies the whole job after its launcher exits", async () => {
    const dir = mkdtempSync(join(tmpdir(), "guard with spaces "));
    const output = join(dir, "run.ndjson");
    try {
      const grow = `
        const fs = require("node:fs");
        const ready = fs.readFileSync(process.argv[1], "utf8").includes('"kind":"sample"');
        setTimeout(() => {
          fs.writeFileSync(process.argv[1] + ".probe", JSON.stringify({ ready, crossed: Date.now(), pid: process.pid }));
          const b = Buffer.alloc(128 * 1024 * 1024, 1);
          setTimeout(() => console.log(b.length), 8000);
        }, 700);
      `;
      // Detach from the launcher's own Node job. The sampler's outer
      // Windows job must retain the child across the launcher's exit.
      const launch = `
        const child = require("node:child_process").spawn(process.execPath,
          ["-e", ${JSON.stringify(grow)}, process.argv[1]], { stdio: "inherit", detached: true, windowsHide: true });
        child.unref();
        setTimeout(() => {}, 400);
      `;
      const watcher = spawn(process.execPath, [sampler, "--output", output, "--interval-ms", "100",
        "--stop-private-mb", "110", "--", process.execPath, "-e", launch, output], { windowsHide: true });
      let errors = "";
      watcher.stderr.on("data", chunk => { errors += chunk; });
      const code = await new Promise(resolve => watcher.once("close", resolve));
      const ended = Date.now();
      expect(code, errors).toBe(4);
      const report = JSON.parse(readFileSync(output + ".probe", "utf8"));
      expect(report.ready).toBe(true);
      expect(ended - report.crossed).toBeLessThan(3000);
      expect(isProcessRunning(report.pid)).toBe(false);
      const rows = readFileSync(output, "utf8").trim().split("\n").map(line => JSON.parse(line));
      expect(rows.find(row => row.kind === "sample").elapsedMs).toBeLessThan(5000);
      const stop = rows.find(row => row.kind === "stop");
      expect(stop.processes).toContainEqual(expect.objectContaining({ pid: report.pid, started: expect.any(String) }));
      expect(stop.processes).toHaveLength(1);
      expect(rows.at(-1)).toMatchObject({ kind: "end", code: 4, verified: true });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);

  it("does not claim a stop on an attached process or propagate an unverified 4", async () => {
    const dir = mkdtempSync(join(tmpdir(), "memory attach "));
    try {
      for (const attached of [true, false]) {
        const output = join(dir, String(attached));
        const args = attached ? ["--pid", String(process.pid), "--stop-private-mb", "1"]
          : ["--", process.execPath, "-e", "process.exit(4)"];
        const watcher = spawn(process.execPath, [sampler, "--output", output, ...args], { windowsHide: true });
        let errors = "";
        watcher.stderr.on("data", chunk => { errors += chunk; });
        const code = await new Promise(resolve => watcher.once("close", resolve));
        expect(code, errors).toBe(attached ? 5 : 1);
        expect(errors).toMatch(attached ? /--pid.*limit.*win32=n\/a/ : /reserved exit code/);
        if (attached) expect(errors).not.toContain("shutdown");
        expect(JSON.parse(readFileSync(output, "utf8").trim().split("\n").at(-1)!)).toMatchObject({ verified: false });
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);

  // Compile a disposable copy. Inject a stale parent link and an access
  // denial without depending on PID reuse, privileges or any system PID.
  it("counts an unreadable candidate without losing the root or inventing rows", async () => {
    const dir = mkdtempSync(join(tmpdir(), "guard partial "));
    const output = join(dir, "run.ndjson");
    const target = spawn(process.execPath, ["-e", "setTimeout(() => {}, 4000)"], { stdio: "ignore" });
    try {
      const copy = join(dir, "sample-run-memory.mjs");
      copyFileSync(sampler, copy);
      const source = "windows-memory-guard.cs";
      const stub = readFileSync(resolve(import.meta.dirname, source), "utf8")
        .replace("return result;", "result[int.MaxValue] = root; return result;")
        .replace("static IntPtr Open(int id)", `[DllImport("kernel32", SetLastError = true)]
            static extern void SetLastError(int error);
            static IntPtr Open(int id)`)
        .replace("var handle = OpenProcess(QueryAndSynchronize, false, id);",
          `IntPtr handle;
           if (id == int.MaxValue) { handle = IntPtr.Zero; SetLastError(5); }
           else handle = OpenProcess(QueryAndSynchronize, false, id);`);
      writeFileSync(join(dir, source), stub);
      const run = spawnSync(process.execPath, [copy, "--output", output, "--pid", String(target.pid),
        "--interval-ms", "200"], { encoding: "utf8", windowsHide: true });
      expect(run.status, run.stderr).toBe(0);
      const rows = readFileSync(output, "utf8").trim().split("\n").map(line => JSON.parse(line));
      const samples = rows.filter(row => row.kind === "sample");
      expect(samples.length).toBeGreaterThanOrEqual(2);
      for (const sample of samples) {
        expect(sample.unreadableProcesses).toBe(1);
        expect(sample.processes).toEqual([expect.objectContaining({ pid: target.pid })]);
        expect(sample.privateBytes).toBe(sample.processes[0].privateBytes);
        expect(sample.residentBytes).toBe(sample.processes[0].residentBytes);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);

  it("identifies a missing root and a failed compiler without disclosing arguments", () => {
    const dir = mkdtempSync(join(tmpdir(), "guard diagnosis "));
    try {
      const output = join(dir, "sensitive-output");
      const copy = join(dir, "sample-run-memory.mjs");
      copyFileSync(sampler, copy);
      for (const script of [sampler, copy]) {
        const run = spawnSync(process.execPath, [script, "--output", output, "--pid", "2147483647"],
          { encoding: "utf8", windowsHide: true });
        expect(run.status, run.stderr).toBe(5);
        expect(run.stderr).toMatch(script === sampler ? /OpenProcess.*win32=87/ : /compile.*exit=1/);
        expect(run.stderr).not.toMatch(/sensitive-output|2147483647|shutdown/);
      }
      copyFileSync(resolve(import.meta.dirname, "windows-memory-guard.cs"), join(dir, "windows-memory-guard.cs"));
      writeFileSync(copy, readFileSync(sampler, "utf8").replace("spawnSync(helper,", "spawnSync(helper + '.missing',"));
      const launch = spawnSync(process.execPath, [copy, "--output", output, "--pid", String(process.pid)],
        { encoding: "utf8", windowsHide: true });
      expect(launch.status, launch.stderr).toBe(5);
      expect(launch.stderr).toMatch(/launch guard.*ENOENT/);
      expect(launch.stderr).not.toMatch(/sensitive-output|shutdown/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
