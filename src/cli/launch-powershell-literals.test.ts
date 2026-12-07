import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { launchCommand } from "./launch-command.js";
import { formatEnvLine } from "./print-env-format.js";
import { windowsSystemExecutable } from "../sandbox/windows-system-executable.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe.runIf(process.platform === "win32")("PowerShell literal round trips on Windows", () => {
  it.each(["\u2018", "\u2019", "\u201a", "\u201b"])("keeps %s literal in argument, environment and script path", async quote => {
    const root = mkdtempSync(join(tmpdir(), "preview-literal-")); roots.push(root);
    const script = join(root, `reader${quote}.ps1`);
    writeFileSync(script, 'param([string]$Value)\n[ordered]@{value=$Value; environment=$env:ROUND_TRIP; model=$env:ANTHROPIC_MODEL; path=$PSCommandPath} | ConvertTo-Json -Compress');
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
    expect(JSON.parse(result.stdout.replace(/^\uFEFF/, "").trim())).toEqual({ value, environment: value, model: value, path: script });
  });
});
