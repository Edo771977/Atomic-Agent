import { findOnPath } from "./cloudflared.js";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { formatPrintEnv, launchCommand } from "./launch-command.js";
import { formatEnvLine } from "./print-env-format.js";
import { windowsSystemExecutable } from "../sandbox/windows-system-executable.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe.runIf(process.platform === "win32")("PowerShell literal round trips on Windows", () => {
  it.each(["\u2018", "\u2019", "\u201a", "\u201b"])("keeps %s literal in argument, environment and script path", async quote => {
    const root = mkdtempSync(join(tmpdir(), "preview-literal-")); roots.push(root);
    const script = join(root, `reader${quote}.cmd`);
    const receivedFile = join(root, "received.json");
    writeFileSync(join(root, "reader.cjs"), `require("node:fs").writeFileSync(${JSON.stringify(receivedFile)},JSON.stringify({value:process.argv[2],environment:process.env.ROUND_TRIP,model:process.env.ANTHROPIC_MODEL,path:process.env.PREVIEW_BINARY}))`);
    writeFileSync(script, `@echo off\r\nset "PREVIEW_BINARY=%~f0"\r\n"${process.execPath}" "%~dp0reader.cjs" %*\r\n`);
    const value = `left${quote}; literal $value`;
    let preview = "";
    expect(await launchCommand(["claude", "--model", value, "--print-env", "--shell", "powershell", "--", value], {
      platform: "win32", env: {}, findBinary: () => script, findServe: async () => null,
      stateDir: () => root, cwd: () => root, write: text => { preview += text; }, writeErr: () => {},
    })).toBe(0);
    const command = [
      '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
      formatEnvLine("powershell", "ROUND_TRIP", value),
      preview,
    ].join("\n");
    const result = spawnSync(win32.join(win32.dirname(windowsSystemExecutable("cmd.exe")), "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")],
      { encoding: "utf8", windowsHide: true });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(receivedFile, "utf8"))).toEqual({ value, environment: value, model: value, path: script });
  });
  it("masks a secret before cmd-shim escaping changes its spelling", async () => {
    const root = mkdtempSync(join(tmpdir(), "preview-secret-order-")); roots.push(root);
    const shim = join(root, "codex.cmd"); writeFileSync(shim, "@echo inert fixture");
    const secret = 'preview-secret-fragment"and&literal'; let output = "";
    expect(await launchCommand(["codex", "--print-env", "--", secret], {
      platform: "win32", env: { EXAMPLE_API_KEY: secret }, findBinary: () => shim, findServe: async () => null,
      stateDir: () => root, cwd: () => root, write: text => { output += text; }, writeErr: () => {},
    })).toBe(0);
    expect(output).not.toContain("preview-secret-fragment");
  });
  it.each(["windows-powershell", "pwsh"])("keeps embedded native quotes through an npm shim under %s", async shell => {
    const root = mkdtempSync(join(tmpdir(), "preview-npm-shim-")); roots.push(root);
    const script = join(root, "reader.cjs"), shim = join(root, "codex.cmd");
    const receivedFile = join(root, "received.json");
    writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(receivedFile)},JSON.stringify({args:process.argv.slice(2)}))`);
    writeFileSync(shim, `@echo off\r\n"${process.execPath}" "%~dp0reader.cjs" %*\r\n`);
    let preview = "";
    expect(await launchCommand(["codex", "--print-env", "--shell", "powershell", "--", "literal"], {
      platform: "win32", env: {}, findBinary: () => shim, findServe: async () => null,
      stateDir: () => root, cwd: () => root, write: text => { preview += text; }, writeErr: () => {},
    })).toBe(0);
    const executable = shell === "pwsh" ? findOnPath("pwsh") : win32.join(win32.dirname(windowsSystemExecutable("cmd.exe")), "WindowsPowerShell", "v1.0", "powershell.exe");
    expect(executable).not.toBeNull();
    const result = spawnSync(executable!, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(preview, "utf16le").toString("base64")], { encoding: "utf8", windowsHide: true });
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(receivedFile), JSON.stringify({ preview, stdout: result.stdout, stderr: result.stderr })).toBe(true);
    const received = JSON.parse(readFileSync(receivedFile, "utf8")).args as string[];
    expect(received).toContain('model_provider="atomic"');
    expect(received).toContain('model_providers.atomic.wire_api="responses"');
    expect(received.at(-1)).toBe("literal");
  });

  it.each(["windows-powershell", "pwsh"])("keeps embedded quotes for a native executable under %s", shell => {
    const root = mkdtempSync(join(tmpdir(), "preview-native-argv-")); roots.push(root);
    const receivedFile = join(root, "received.json"), script = join(root, "reader.cjs");
    writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(receivedFile)},JSON.stringify(process.argv.slice(2)))`);
    const values = ['model_provider="atomic"', 'two words', '"quoted"', '', 'trailing\\'];
    const args = [script, ...values];
    const preview = formatPrintEnv(process.execPath, { env: {}, args, secretEnv: [] }, "powershell", [],
      (binary, safeArgs) => ({ command: binary, args: [...safeArgs], windowsVerbatimArguments: false }));
    const executable = shell === "pwsh" ? findOnPath("pwsh") : win32.join(win32.dirname(windowsSystemExecutable("cmd.exe")), "WindowsPowerShell", "v1.0", "powershell.exe");
    expect(executable).not.toBeNull();
    const result = spawnSync(executable!, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(preview, "utf16le").toString("base64")], { encoding: "utf8", windowsHide: true });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(receivedFile, "utf8"))).toEqual(values);
  });

});
