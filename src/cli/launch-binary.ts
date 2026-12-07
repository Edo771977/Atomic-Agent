import { execFileSync } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { dirname, posix, win32 } from "node:path";
import { findOnPath } from "./cloudflared.js";
import { windowsSystemExecutable } from "../sandbox/windows-system-executable.js";

/** Resolve only absolute PATH entries; never give a project binary a launch credential. */
export function findLaunchBinary(binary: string, env: NodeJS.ProcessEnv, cwd: string): string | null {
  const path = process.platform === "win32" ? win32 : posix;
  const absolute = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(entry =>
    path.isAbsolute(entry) && (process.platform !== "win32" || /^[a-z]:[\\/]|^\\\\[^\\]+\\[^\\]+/i.test(entry)));
  const candidate = findOnPath(binary, { ...env, PATH: absolute.join(path.delimiter) });
  if (!candidate) return null;
  try {
    const canonical = realpathSync(candidate);
    const relative = path.relative(realpathSync(cwd), canonical);
    if (relative === "" || !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep)) return null;
    return launchBinaryIsPrivate(canonical) ? canonical : null;
  } catch { return null; }
}

/** Unknown permissions fail closed. Same-account writes and OS administrators remain trusted. */
export function launchBinaryIsPrivate(binary: string): boolean {
  if (process.platform === "win32") return privateWindowsPath(binary);
  try {
    const uid = process.getuid?.();
    for (let target = binary;; target = dirname(target)) {
      const st = statSync(target);
      if ((st.mode & 0o022) !== 0 || st.uid !== 0 && st.uid !== uid) return false;
      if (dirname(target) === target) return true;
    }
  } catch { return false; }
}

function privateWindowsPath(binary: string): boolean {
  const encoded = Buffer.from(binary, "utf16le").toString("base64");
  const script = [
    "$ErrorActionPreference='Stop'",
    "$p=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('" + encoded + "'))",
    "$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value",
    "$trusted=@($me,'S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')",
    "$level=0",
    "while ($p) {",
    " $acl=if([IO.Directory]::Exists($p)){[IO.Directory]::GetAccessControl($p)}else{[IO.File]::GetAccessControl($p)}",
    " if ($trusted -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value) { exit 1 }",
    // File and its containing directory: any write, delete or permission change.
    // Ancestors: replacement of an existing child, deletion or ACL takeover.
    " $mask=if($level -le 1){0xD0156}else{0xD0040}",
    " foreach($r in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {",
    "  if($r.AccessControlType -eq 'Allow' -and ($r.PropagationFlags -band 2) -eq 0 -and $trusted -notcontains $r.IdentityReference.Value -and ([int]$r.FileSystemRights -band $mask) -ne 0){exit 1}",
    " }",
    " $parent=[IO.Path]::GetDirectoryName($p)",
    " if(!$parent -or $parent -eq $p){break}; $p=$parent; $level++",
    "}",
  ].join("\n");
  try {
    const powershell = win32.join(win32.dirname(windowsSystemExecutable("cmd.exe")), "WindowsPowerShell", "v1.0", "powershell.exe");
    execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { stdio: "ignore", windowsHide: true, timeout: 5_000 });
    return true;
  } catch { return false; }
}
