import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { windowsSystemExecutable } from "../sandbox/windows-system-executable.js";
import { findLaunchBinary, launchBinaryIsPrivate } from "./launch-binary.js";
import { launchCommand } from "./launch-command.js";

const dirs: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
it.each(["node_modules/.bin", "", ".", "absolute-cwd"])("refuses %s PATH for both named launch and the picker before credentials", async (entry) => {
  const dir = mkdtempSync(join(tmpdir(), "launch-path-")); dirs.push(dir);
  mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true });
  const name = process.platform === "win32" ? "codex.cmd" : "codex";
  writeFileSync(join(dir, name), "inert fixture", { mode: 0o700 });
  writeFileSync(join(dir, "node_modules", ".bin", name), "inert fixture", { mode: 0o700 });
  const previous = process.cwd();
  process.chdir(dir);
  try {
    for (const args of [["codex"], []]) {
      const resolveKey = vi.fn(() => ({ error: "must not be reached" }));
      const issueToken = vi.fn(); const startServe = vi.fn(); const spawn = vi.fn();
      const output: string[] = [];
      expect(await launchCommand(args, { env: { PATH: entry === "absolute-cwd" ? dir : entry, PATHEXT: ".CMD" },
        cwd: () => dir, stateDir: () => dir, isTTY: () => true, ask: async () => "codex",
        resolveKey, issueToken, startServe, spawn, findServe: async () => null,
        write: text => output.push(text), writeErr: () => {},
      })).toBe(1);
      expect(resolveKey).not.toHaveBeenCalled(); expect(issueToken).not.toHaveBeenCalled();
      expect(startServe).not.toHaveBeenCalled(); expect(spawn).not.toHaveBeenCalled();
      if (args.length === 0) expect(output.join(" ")).not.toMatch(/Codex\s+installed/);
    }
  } finally { process.chdir(previous); }
});

it.runIf(process.platform === "win32")("rejects an absolute installation directory writable by other users", async () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-acl-")); dirs.push(dir);
  writeFileSync(join(dir, "codex.cmd"), "@echo inert fixture");
  const probe = async () => {
    const resolveKey = vi.fn(() => ({ error: "probe reached credential boundary" }));
    const result = await launchCommand(["codex"], { env: { ...process.env, PATH: dir, PATHEXT: ".CMD" },
      cwd: () => process.cwd(), stateDir: () => dir, resolveKey, findServe: async () => null, writeErr: () => {},
    });
    expect(result).toBe(1); return resolveKey;
  };
  const root = process.env.SystemRoot!;
  execFileSync(join(root, "System32", "icacls.exe"), [dir, "/grant", "*S-1-1-0:(OI)(CI)M"], { windowsHide: true, stdio: "ignore" });
  expect(await probe()).not.toHaveBeenCalled();
});

it("admits an absolute system installation and fails closed on unknown permissions", () => {
  // Tool-cache/node installations can legitimately be writable by other users.
  const systemBinary = process.platform === "win32" ? windowsSystemExecutable("cmd.exe") : "/bin/sh";
  expect(findLaunchBinary(basename(systemBinary), { PATH: dirname(systemBinary), PATHEXT: ".EXE" }, process.cwd())).toBe(realpathSync(systemBinary));
  expect(launchBinaryIsPrivate(join(process.cwd(), "does-not-exist"))).toBe(false);
});
it("refuses a directory alias whose canonical binary is inside the project", async () => {
  const dir = mkdtempSync(join(tmpdir(), "launch-junction-")); dirs.push(dir);
  const project = join(dir, "project"); mkdirSync(project);
  const alias = join(dir, "alias"); symlinkSync(project, alias, process.platform === "win32" ? "junction" : "dir");
  writeFileSync(join(project, process.platform === "win32" ? "codex.cmd" : "codex"), "inert fixture", { mode: 0o700 });
  expect(findLaunchBinary("codex", { PATH: alias, PATHEXT: ".CMD" }, project)).toBeNull();
});
