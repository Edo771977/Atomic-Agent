/** Fixed Windows UIA reader. Host data travels through stdin, never shell source. */
import { spawn, execFile } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
export const WINDOWS_UIA_SCRIPT = String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName System.Management
  [Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
  $t=ConvertFrom-Json ([Console]::In.ReadToEnd())
  if ($t.mode -notin @('identity','capture') -or $t.pid -lt 1 -or $t.window -lt 1) { throw 'Invalid target' }
  function Identity {
    $p=[Diagnostics.Process]::GetProcessById([int]$t.pid)
    if ($p.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) { throw 'Wrong desktop session' }
    $exe=$p.MainModule.FileName
    if ([IO.Path]::GetFileNameWithoutExtension($exe).ToLowerInvariant() -in @('keepass','keepassxc','1password','bitwarden','credentialuibroker','logonui','consent')) { throw 'Protected app' }
    $w=[Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$t.window)
    if ($null -eq $w -or $w.Current.ProcessId -ne [int]$t.pid -or (([long]$w.Current.NativeWindowHandle -band 4294967295L) -ne [long]$t.window)) { throw 'Changed window' }
    $m=[System.Management.ManagementObject]::new(('Win32_Process.Handle='''+[string][int]$t.pid+''''))
    try { $m.Get(); $sid=$m.InvokeMethod('GetOwnerSid',$null,$null); if ($sid.ReturnValue -ne 0 -or $sid.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { throw 'Wrong owner' } }
    finally { $m.Dispose() }
    return ($p.StartTime.ToUniversalTime().Ticks.ToString()+'|'+$exe+'|'+[string]$t.pid+'|'+[string]$t.window)
  }
  $before=Identity
  if ($t.mode -eq 'identity') { [Console]::Out.Write($before); exit 0 }
  $owner=@{version=1;sessionId=$t.sessionId;appId=$t.appId;generation=$t.generation;elements=@()}
  $window=[Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$t.window)
  $walker=[Windows.Automation.TreeWalker]::RawViewWalker
  $queue=[Collections.Generic.Queue[object]]::new()
  $queue.Enqueue(@{node=$window;path=@()})
  $rows=[Collections.Generic.List[object]]::new(); $visited=0; $truncated=$false
  while ($queue.Count -gt 0 -and $visited -lt 2000 -and $rows.Count -lt 200) {
    $item=$queue.Dequeue(); $node=$item.node; $path=@($item.path); $visited++
    $c=$node.Current
    # Do not request Name, ValuePattern or descendants of a password element.
    if ($c.ProcessId -ne [int]$t.pid -or $c.IsPassword) { continue }
    $name=$c.Name; $id=$c.AutomationId
    if (($name+' '+$id) -match '(?i)password|passphrase|secret|token|one.?time|card.?number|cvc|cvv|\bpin\b') { continue }
    if (-not $c.IsOffscreen -and $c.BoundingRectangle.Width -gt 0 -and $c.BoundingRectangle.Height -gt 0) {
      if ($name.Length -gt 120 -or $name -match '[\x00-\x1f\x7f]') { $name='[name omitted: length]'; $truncated=$true }
      $box=$c.BoundingRectangle
      $row=@{path=@($path);role=$c.ControlType.ProgrammaticName;name=$name;x=$box.X;y=$box.Y;width=$box.Width;height=$box.Height;actions=@();enabled=$c.IsEnabled}
      $pattern=$null
      if ($node.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)) {
        $value=$pattern.Current.Value -replace '\r\n|[\r\n\t]',' '
        if ($value.Length -le 1024 -and [Text.Encoding]::UTF8.GetByteCount($value) -le 1024 -and $value -notmatch '[\x00-\x1f\x7f]') { $row.value=$value }
        else { $truncated=$true }
      }
      $rows.Add($row)
    }
    if ($path.Count -lt 14) {
      $child=$walker.GetFirstChild($node); $index=0
      while ($null -ne $child -and $index -lt 200 -and $queue.Count -lt 2000) {
        $queue.Enqueue(@{node=$child;path=@($path)+@($index)}); $index++; $child=$walker.GetNextSibling($child)
      }
      if ($null -ne $child) { $truncated=$true }
    } elseif ($null -ne $walker.GetFirstChild($node)) { $truncated=$true }
  }
  if ($queue.Count -gt 0) { $truncated=$true }
  if ((Identity) -cne $before) { throw 'Changed window or process' }
  do {
    $owner.elements=@($rows.ToArray()); $json=ConvertTo-Json -Depth 24 -Compress @{snapshot=$owner;truncated=$truncated}
    if ([Text.Encoding]::UTF8.GetByteCount($json) -le 65536) { break }
    if ($rows.Count -eq 0) { throw 'Envelope too large' }; $rows.RemoveAt($rows.Count-1); $truncated=$true
  } while ($true)
  [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
  [Console]::Out.Write($json)
} catch { [Console]::Error.Write('Windows UIA unavailable; ask the human to select an ordinary window and retry.'); exit 1 }
`;
export function windowsUiaExecutable(): string { return join(process.env.SystemRoot ?? process.env.SYSTEMROOT ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"); }
export function windowsUiaEnvironment(): NodeJS.ProcessEnv {
  const system = process.env.SystemRoot ?? process.env.SYSTEMROOT ?? "C:\\Windows";
  return { SystemRoot: system, WINDIR: system, PATH: join(system, "System32"), TEMP: tmpdir(), TMP: tmpdir(), PSModulePath: join(system, "System32", "WindowsPowerShell", "v1.0", "Modules") };
}
async function readWindowsUia(target: object, mode: "identity" | "capture", signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(windowsUiaExecutable(), ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(WINDOWS_UIA_SCRIPT, "utf16le").toString("base64")], { windowsHide: true, shell: false, env: windowsUiaEnvironment(), stdio: ["pipe", "pipe", "pipe"] });
    const chunks: Buffer[] = []; let size = 0, refused = false, killRequested = false;
    const fail = () => { refused = true; if (killRequested || !child.pid || child.exitCode !== null) return; killRequested = true;
      // Kill the still-live parent and its tree together; never kill just PowerShell
      // before walking children. The fixed helper loads assemblies only, no compiler.
      execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 2000 }, error => { if (error) { try { child.kill("SIGKILL"); } catch { /* close/error reports failure */ } } });
    };
    const timer = setTimeout(fail, 5000); signal.addEventListener("abort", fail, { once: true });
    child.stdout.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 65536) fail(); else chunks.push(chunk); });
    child.stderr.resume(); child.stdin.on("error", fail);
    child.once("error", () => { clearTimeout(timer); signal.removeEventListener("abort", fail); reject(Error("Windows UIA helper unavailable; ask the human to select a supported window and retry.")); });
    child.once("close", code => { clearTimeout(timer); signal.removeEventListener("abort", fail);
      if (refused || code !== 0 || signal.aborted) reject(Error("Windows UIA snapshot refused or cancelled; ask the human to select the window and retry.")); else resolve(Buffer.concat(chunks).toString("utf8")); });
    child.stdin.end(JSON.stringify({ ...target, mode }));
    if (signal.aborted) fail();
  });
}
export const windowsScreenIdentity = (target: object, signal: AbortSignal) => readWindowsUia(target, "identity", signal);
export const captureWindowsUia = (target: object, signal: AbortSignal) => readWindowsUia(target, "capture", signal);
