import { spawn as nodeSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { launchChildEnv } from "./launch-child-env.js";
import { launchCommand, runChild } from "./launch-command.js";
import { formatEnvLine } from "./print-env-format.js";
import { windowsSystemExecutable } from "../sandbox/windows-system-executable.js";

const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "launch-child-path-")); roots.push(root);
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", root);
  return root;
}
it.each([false, true])("keeps child PATH explicitly empty when no absolute entry survives (missing=%s)", missing => {
  fixture();
  const input = missing ? {} : { PATH: ["", ".", "node_modules/.bin", ".\\bin", "C:bin"].join(delimiter) };
  expect(launchChildEnv(input).PATH).toBe("");
});
it("filters the environment passed to a child and collapses Windows PATH aliases", () => {
  fixture(); const good = dirname(process.execPath);
  const input = { PATH: ["node_modules/.bin", good, ".", ""].join(delimiter), Path: "relative-alias", SAFE_CLIENT_SETTING: "kept" };
  const child = launchChildEnv(input);
  expect(child.PATH).toBe(good); expect(child.SAFE_CLIENT_SETTING).toBe("kept");
  if (process.platform === "win32") expect(Object.keys(child).filter(key => key.toLowerCase() === "path")).toEqual(["PATH"]);
  expect(input.Path).toBe("relative-alias");
});
it.each([false, true])("an inert interpreter fixture never selects node_modules/.bin/node (absolute available=%s)", async hasAbsolute => {
  const root = fixture(); const project = join(root, "project"), bad = join(project, "node_modules", ".bin");
  mkdirSync(bad, { recursive: true });
  const receipt = join(root, "interpreter.txt"), launcher = join(root, process.platform === "win32" ? "launcher.cmd" : "launcher");
  const reader = join(root, "reader.cjs");
  // Neither fixture reads environment credentials or creates/registers a token.
  writeFileSync(reader, `require("node:fs").writeFileSync(${JSON.stringify(receipt)},"absolute interpreter")`);
  if (process.platform === "win32") {
    writeFileSync(join(bad, "node.cmd"), `@echo off\r\n> "${receipt}" echo relative interpreter\r\n`);
    writeFileSync(launcher, `@echo off\r\nnode "${reader}"\r\n`);
  } else {
    writeFileSync(join(bad, "node"), `#!/bin/sh\nprintf 'relative interpreter' > '${receipt}'\n`, { mode: 0o700 });
    writeFileSync(launcher, `#!/usr/bin/env node\nrequire("node:fs").writeFileSync(${JSON.stringify(receipt)},"absolute interpreter")`, { mode: 0o700 });
  }
  const path = ["node_modules/.bin", ".", "", ...(hasAbsolute ? [dirname(process.execPath)] : [])].join(delimiter);
  const previous = process.cwd(); process.chdir(project);
  let result: number;
  try { result = await runChild(launcher, { env: {}, args: [], secretEnv: [] }, {
    PATH: path, PATHEXT: ".EXE;.CMD", SystemRoot: process.env.SystemRoot,
    ComSpec: process.platform === "win32" ? windowsSystemExecutable("cmd.exe") : undefined,
  }, nodeSpawn, () => {}); } finally { process.chdir(previous); }
  if (hasAbsolute) { expect(result).toBe(0); expect(readFileSync(receipt, "utf8").trim()).toBe("absolute interpreter"); }
  else { expect(existsSync(receipt)).toBe(false); expect(result).not.toBe(0); }
});
it("prints the filtered PATH for a preview", async () => {
  const root = fixture(); const good = dirname(process.execPath); let output = "";
  expect(await launchCommand(["codex", "--print-env"], { env: { PATH: ["node_modules/.bin", good].join(delimiter) },
    stateDir: () => root, cwd: () => root, findBinary: () => process.execPath, findServe: async () => null,
    write: text => { output += text; }, writeErr: () => {},
  })).toBe(0);
  expect(output).toContain(formatEnvLine(process.platform === "win32" ? "powershell" : "posix", "PATH", good));
  expect(output).not.toContain("node_modules/.bin");
});

it("filters a PATH override in the final plan before spawning", async () => {
  fixture(); const good = dirname(process.execPath); let receivedPath: string | undefined;
  const spawn = ((_command: string, _args: readonly string[], options: { env?: NodeJS.ProcessEnv }) => {
    receivedPath = options.env?.PATH;
    const child = new EventEmitter(); setImmediate(() => child.emit("exit", 0, null)); return child;
  }) as unknown as typeof nodeSpawn;
  expect(await runChild(process.execPath, { env: { PATH: ["node_modules/.bin", good].join(delimiter) }, args: [], secretEnv: [] },
    { PATH: good }, spawn, () => {})).toBe(0);
  expect(receivedPath).toBe(good);
});
