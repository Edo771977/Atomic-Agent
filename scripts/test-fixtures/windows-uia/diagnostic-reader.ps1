# Test-only copy of withdrawn prototype, preserved patch SHA-256 in contract.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$clock=[Diagnostics.Stopwatch]::StartNew(); $phase='startup'; $reason='none'
function Phase([string]$name) {
  $script:phase=$name
  [Console]::Error.WriteLine((ConvertTo-Json -Compress @{phase=$name;elapsedMs=[long]$clock.ElapsedMilliseconds;reason=$script:reason}))
  [Console]::Error.Flush()
}
Phase 'startup'
try {
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -AssemblyName System.Management
  [Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
  $t=ConvertFrom-Json ([Console]::In.ReadToEnd())
  Phase 'ready'
  $reason='invalid-target'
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
  $reason='window-unavailable'; Phase 'window'
  $probe=[Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$t.window)
  if ($null -eq $probe) { throw 'Unavailable' }
  $reason='identity-refused'; Phase 'identity'
  $before=Identity
  if ($t.mode -eq 'identity') { [Console]::Out.Write($before); $reason='none'; Phase 'exit'; exit 0 }
  $reason='tree-refused'; Phase 'tree'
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
    if (($name+' '+$id) -match '(?i)password|passphrase|secret|token|api.?key|access.?key|private.?key|one.?time|card.?number|cvc|cvv|\bpin\b') { continue }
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
  $reason='identity-refused'; Phase 'identity'
  if ((Identity) -cne $before) { throw 'Changed window or process' }
  $reason='serialization-refused'; Phase 'serialization'
  do {
    $owner.elements=@($rows.ToArray()); $json=ConvertTo-Json -Depth 24 -Compress @{snapshot=$owner;truncated=$truncated}
    if ([Text.Encoding]::UTF8.GetByteCount($json) -le 65536) { break }
    if ($rows.Count -eq 0) { throw 'Envelope too large' }; $rows.RemoveAt($rows.Count-1); $truncated=$true
  } while ($true)
  [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
  [Console]::Out.Write($json)
  $reason='none'; Phase 'exit'
} catch { Phase $phase; Phase 'exit'; exit 1 }
