import { execFileSync, spawn as nodeSpawn } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { findLaunchBinary } from "./launch-binary.js";
import { posixQuote } from "./print-env-format.js";
import { launchCommand, runChild } from "./launch-command.js";

vi.mock("node:child_process", async importOriginal => ({
  ...await importOriginal<typeof import("node:child_process")>(),
  execFileSync: vi.fn(() => { throw new Error("launch lookup must not probe ACLs"); }),
}));
const dirs: string[] = [];
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fixture(layout = "bin") {
  const root = mkdtempSync(join(tmpdir(), "launch-path-final-")); dirs.push(root);
  const bin = join(root, layout); mkdirSync(bin, { recursive: true });
  const executable = join(bin, process.platform === "win32" ? "codex.cmd" : "codex");
  writeFileSync(executable, "inert fixture", { mode: 0o775 }); chmodSync(bin, 0o775);
  return { root, bin, executable };
}
async function probe(path: string, cwd: string, picked: boolean) {
  const stateDir = mkdtempSync(join(tmpdir(), "launch-probe-state-")); dirs.push(stateDir);
  const resolveKey = vi.fn(() => ({ error: "probe reached credential boundary" }));
  const issueToken = vi.fn(), startServe = vi.fn(), spawn = vi.fn(); const output: string[] = [];
  const result = await launchCommand(picked ? [] : ["codex"], { env: { PATH: path, PATHEXT: ".CMD" },
    cwd: () => cwd, stateDir: () => stateDir, isTTY: () => true, ask: async () => "codex",
    resolveKey, issueToken, startServe, spawn, findServe: async () => null,
    write: text => output.push(text), writeErr: () => {},
  });
  expect(result).toBe(1); expect(issueToken).not.toHaveBeenCalled();
  expect(startServe).not.toHaveBeenCalled(); expect(spawn).not.toHaveBeenCalled();
  return { resolveKey, output: output.join(" ") };
}
it.each(["node_modules/.bin", "", ".", "./bin", ".\\bin", "C:bin"])("ignores %s PATH in named launch and picker", async entry => {
  const f = fixture("node_modules/.bin");
  mkdirSync(join(f.root, "bin"));
  for (const dir of [f.root, join(f.root, "bin")]) writeFileSync(join(dir, process.platform === "win32" ? "codex.cmd" : "codex"), "inert fixture", { mode: 0o700 });
  const previous = process.cwd(); process.chdir(f.root);
  try { for (const picked of [false, true]) {
    const result = await probe(entry, f.root, picked);
    expect(result.resolveKey).not.toHaveBeenCalled();
    if (picked) expect(result.output).not.toMatch(/Codex\s+installed/);
  } } finally { process.chdir(previous); }
});
it.each(["same directory", "parent", "home ancestor", "filesystem root"])("accepts an absolute PATH with cwd at %s", async location => {
  const f = fixture(".local/bin");
  const cwd = location === "same directory" ? f.bin : location === "parent" ? dirname(f.bin) : location === "home ancestor" ? f.root : parse(f.root).root;
  for (const picked of [false, true]) expect((await probe(f.bin, cwd, picked)).resolveKey).toHaveBeenCalledOnce();
});
it.each([".local/bin", "npm-global/bin", ".nvm/versions/node/bin", ".bun/bin", ".volta/bin", "homebrew/bin", "nix/store/bin"])("accepts a 775 absolute installation at %s under the temporary directory", async layout => {
  const f = fixture(layout);
  for (const picked of [false, true]) expect((await probe(f.bin, process.cwd(), picked)).resolveKey).toHaveBeenCalledOnce();
});
it("does not run an ACL process while listing the picker", async () => {
  const f = fixture();
  expect(await launchCommand([], { env: { PATH: f.bin, PATHEXT: ".CMD" }, cwd: () => process.cwd(), isTTY: () => false, write: () => {}, writeErr: () => {} })).toBe(2);
  expect(execFileSync).not.toHaveBeenCalled();
});

it.each([false, true])("distinguishes no admissible PATH entries from a missing executable (picked=%s)", async picked => {
  const f = fixture();
  for (const [path, message] of [["node_modules/.bin", "no absolute PATH entries"], [f.bin, "no `claude` on absolute PATH"]]) {
    let error = "";
    expect(await launchCommand(picked ? [] : ["claude"], { env: { PATH: path, PATHEXT: ".CMD" }, cwd: () => f.root,
      isTTY: () => true, ask: async () => "claude", write: () => {}, writeErr: text => { error += text; },
    })).toBe(1);
    expect(error).toContain(message);
  }
});

function aliasFixture() {
  const f = fixture("physical-target");
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", f.root);
  const aliasDir = join(f.root, "PATH-shim-name"), receipt = join(f.root, "invoked-name.txt");
  const executable = join(aliasDir, process.platform === "win32" ? "codex.cmd" : "codex");
  if (process.platform === "win32") {
    writeFileSync(f.executable, `@echo off\r\n> "${receipt}" echo %~f0\r\n`);
    symlinkSync(f.bin, aliasDir, "junction");
  } else {
    mkdirSync(aliasDir);
    const dispatcher = join(f.bin, "dispatcher");
    writeFileSync(dispatcher, `#!/bin/sh\nprintf '%s' "$0" > ${posixQuote(receipt)}\n`, { mode: 0o700 });
    symlinkSync(dispatcher, executable);
  }
  return { ...f, aliasDir, receipt, executable };
}
it("returns the PATH alias rather than the canonical target", () => {
  const f = aliasFixture();
  expect(findLaunchBinary("codex", { PATH: f.aliasDir, PATHEXT: ".CMD" })).toBe(f.executable);
});
it.each([false, true])("keeps the PATH alias in the command preview (picked=%s)", async picked => {
  const f = aliasFixture(); let output = "";
  expect(await launchCommand(picked ? ["--print-env"] : ["codex", "--print-env"], {
    env: { PATH: f.aliasDir, PATHEXT: ".CMD" }, cwd: () => f.root, stateDir: () => f.root,
    isTTY: () => true, ask: async () => "codex", findServe: async () => null,
    write: text => { output += text; }, writeErr: () => {},
  })).toBe(0);
  const command = output.split("\n").filter(line => !line.startsWith("$env:") && !line.startsWith("export ")).join("\n");
  expect(command).toContain("PATH-shim-name"); expect(command).not.toContain("physical-target");
});
it("invokes a native PATH alias with its own path and name", async () => {
  const f = aliasFixture(); const env = { PATH: f.aliasDir, PATHEXT: ".CMD" };
  const binary = findLaunchBinary("codex", env); expect(binary).not.toBeNull();
  expect(await runChild(binary!, { env: {}, args: [], secretEnv: [] }, env, nodeSpawn, () => {})).toBe(0);
  expect(readFileSync(f.receipt, "utf8").trim()).toBe(f.executable);
});
