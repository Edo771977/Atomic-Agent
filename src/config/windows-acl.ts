import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";

/** I/O seams, injectable for tests. Production callers omit them. */
export interface WindowsAclDeps {
  platform: NodeJS.Platform;
  username: () => string;
  /** Run `icacls` with the given args; throws on failure. */
  runIcacls: (args: string[]) => void;
  /** Throws when the file cannot be read by the current process. */
  probeRead: (path: string) => void;
}

function defaultDeps(): WindowsAclDeps {
  return {
    platform: process.platform,
    username: () => userInfo().username,
    runIcacls: (args) => {
      execFileSync("icacls", args, {
        stdio: "ignore",
        timeout: 5_000,
        windowsHide: true,
      });
    },
    probeRead: (path) => {
      readFileSync(path);
    },
  };
}

/**
 * On Windows `chmod 0600` does not map to NTFS ACLs (Node only toggles the
 * read-only bit), so a secret file would stay readable by other local
 * users. Best-effort tighten the ACL to the current user only via `icacls`
 * (`/inheritance:r` drops inherited grants).
 *
 * The tightened ACL is then **verified with a probe read**. `icacls`
 * resolves the account name on its own (local vs domain vs Microsoft
 * accounts), and a grant that resolves to a different principal than the
 * one running the agent would leave the file readable by nobody after
 * `/inheritance:r` — the loader would then hit EPERM on every startup.
 * That is one plausible cause of the symptom reported in #59, not a
 * confirmed root cause; the probe closes it off either way. When the
 * probe fails, the ACL is rolled back with `icacls /reset` (restore
 * inherited grants): a secret file with the default user-profile ACL is
 * strictly better than one the agent itself can no longer read.
 *
 * Returns whether the restriction succeeded and the file stayed readable.
 * If `icacls` is unavailable the file keeps
 * the default (inherited) ACL, which is weaker; this is the documented
 * Windows limitation.
 */
export function restrictWindowsAcl(
  path: string,
  deps: WindowsAclDeps = defaultDeps(),
): boolean {
  if (deps.platform !== "win32") return true;
  let username: string;
  try {
    username = deps.username();
  } catch {
    return false;
  }
  if (!username) return false;
  let restricted = false;
  try {
    deps.runIcacls([path, "/inheritance:r", "/grant:r", `${username}:F`]);
    restricted = true;
  } catch {
    // Best-effort: leave the default ACL in place if icacls is missing or
    // rejects (e.g. domain account name mismatch). The probe below still
    // runs — icacls may have applied a partial change before failing.
  }
  try {
    deps.probeRead(path);
    return restricted;
  } catch {
    // The file is no longer readable by this very process. Roll back.
  }
  try {
    deps.runIcacls([path, "/reset"]);
  } catch {
    // Best-effort: nothing else we can safely do here. The startup
    // loader will surface the unreadable file loudly (#59).
  }
  return false;
}

/** Check an existing credential without changing its owner or ACL. */
export function hasOwnerOnlyWindowsAcl(path: string): boolean {
  return runWindowsAclScript(path, [
    "$acl = Get-Acl -LiteralPath $path",
    "$rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])",
    "if ($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid -or",
    "    @($rules | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference -ne $sid }).Count -gt 0) { exit 1 }",
  ]);
}

const verifyPrivateDirectoryAcl = [
  "$acl = [IO.Directory]::GetAccessControl($path)",
  "if ($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid) { exit 1 }",
  "$rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])",
  "foreach ($rule in $rules) { if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference -ne $sid) { exit 1 } }",
];

/** Attest the inherited ACL of an empty child under private scratch. */
export function hasOwnerOnlyWindowsDirectoryAcl(path: string): boolean {
  return runWindowsAclScript(path, verifyPrivateDirectoryAcl);
}

/** Apply and attest an inheritable current-user ACL on a newly created empty directory. */
export function restrictWindowsDirectoryAcl(path: string): boolean {
  return runWindowsAclScript(path, [
    "$acl = [Security.AccessControl.DirectorySecurity]::new()",
    "$acl.SetAccessRuleProtection($true, $false)",
    "$acl.SetOwner($sid)",
    "$rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')",
    "$acl.SetAccessRule($rule)",
    "[IO.Directory]::SetAccessControl($path, $acl)",
    ...verifyPrivateDirectoryAcl,
  ]);
}

function runWindowsAclScript(path: string, commands: readonly string[]): boolean {
  const root = process.env.SystemRoot;
  if (!root) return false;
  const encodedPath = Buffer.from(path, "utf16le").toString("base64");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$path = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('" + encodedPath + "'))",
    "$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User",
    ...commands,
  ].join("\n");
  try {
    execFileSync(join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
      "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64"),
    ], {
      stdio: "ignore", timeout: 5_000, windowsHide: true,
      // Windows PowerShell must load its own Security module even under pwsh.
      env: {
        SystemRoot: root, WINDIR: root, PATH: join(root, "System32"),
        TEMP: process.env.TEMP, TMP: process.env.TMP, USERPROFILE: process.env.USERPROFILE,
        PSModulePath: join(root, "System32", "WindowsPowerShell", "v1.0", "Modules"),
      },
    });
    return true;
  } catch {
    return false;
  }
}
