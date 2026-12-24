import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
        expect(errors).toMatch(attached ? /cannot verify shutdown/ : /reserved exit code/);
        expect(JSON.parse(readFileSync(output, "utf8").trim().split("\n").at(-1)!)).toMatchObject({ verified: false });
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);
});
