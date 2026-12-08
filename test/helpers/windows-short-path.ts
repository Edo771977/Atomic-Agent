/** Real Windows FSO aliases without starting a PowerShell drive inventory. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export function nativeShortPath(input: string): string {
  const root = mkdtempSync(join(tmpdir(), "native-short-path-"));
  try {
    const script = join(root, "short.vbs");
    writeFileSync(script, 'Set f=CreateObject("Scripting.FileSystemObject")\nIf f.FolderExists(WScript.Arguments(0)) Then\nWScript.Echo f.GetFolder(WScript.Arguments(0)).ShortPath\nElse\nWScript.Echo f.GetFile(WScript.Arguments(0)).ShortPath\nEnd If\n');
    return execFileSync("C:/Windows/System32/cscript.exe", ["//nologo", script, input], { encoding: "utf8", timeout: 10000, windowsHide: true }).trim();
  } finally { rmSync(root, { recursive: true, force: true }); }
}
