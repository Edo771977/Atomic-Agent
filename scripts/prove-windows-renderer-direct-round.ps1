param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Endpoint,[Parameter(Mandatory=$true)][string]$Chrome,[ValidateSet('baseline','appcontainer')][string]$Mode)
$ErrorActionPreference='Stop'
if(-not $IsWindows -or $env:ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER -ne '1'){throw 'Set ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1'}
if(([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Run without elevation'}
Add-Type -Path (Join-Path $PSScriptRoot test-fixtures/windows-renderer-study.cs)
$node=(Get-Command node.exe).Source;$name='AtomicRenderer.'+[guid]::NewGuid().ToString('N');$created=$false;$grants=@();$result=$null
function Bytes([string]$p){[Convert]::ToBase64String((Get-Acl -LiteralPath $p).GetSecurityDescriptorBinaryForm())}
try {
 $sid=[AtomicAppContainerStudy]::Create($name);$created=$true
 foreach($item in @(@{path=$Root;rights='ReadAndExecute'},@{path=(Join-Path $Root out);rights='Modify'})){
  $rule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($sid),$item.rights,'ContainerInherit,ObjectInherit','None','Allow');$acl=Get-Acl -LiteralPath $item.path
  $g=@{path=$item.path;before=(Bytes $item.path);rule=$rule;added=$false};$grants+=$g;[void]$acl.AddAccessRule($rule);Set-Acl -LiteralPath $item.path -AclObject $acl;$g.added=$true
 }
 # Only a newly-created disposable output directory receives low integrity.
 & icacls.exe (Join-Path $Root out) /setintegritylevel '(OI)(CI)L' | Out-Null
 $url=([uri](Join-Path $Root page.html)).AbsoluteUri
 $html='<!doctype html><meta charset="utf-8"><h1>Ordinary local page</h1><p>AppContainer renderer fixture</p><img src="'+$Endpoint+'/image"><script>fetch("'+$Endpoint+'/fetch").catch(()=>{});</script>'
 [IO.File]::WriteAllText((Join-Path $Root page.html),$html)
 # File is created after the root's RX grant and inherits only that profile SID.
 $command='"'+$Chrome+'" --headless=new --no-sandbox --disable-gpu --disable-background-networking --disable-component-update --disable-extensions --no-first-run --no-default-browser-check --user-data-dir="'+(Join-Path $Root out/profile)+'" --screenshot="'+(Join-Path $Root out/page.jpg)+'" --timeout=8000 --virtual-time-budget=2000 "'+$url+'"'
 $native=[AtomicAppContainerStudy]::Run($sid,$Chrome,$command,$Root,($Mode -eq 'appcontainer'))
 $jpeg=$false;$bytesCount=0
 if(Test-Path -LiteralPath (Join-Path $Root out/page.jpg)){$bytes=[IO.File]::ReadAllBytes((Join-Path $Root out/page.jpg));$bytesCount=$bytes.Length;$jpeg=$bytes.Length -gt 100 -and $bytes[0] -eq 255 -and $bytes[1] -eq 216 -and $bytes[-2] -eq 255 -and $bytes[-1] -eq 217}
 $r=@{started=($native.launchError -eq 0);jpeg=$jpeg;complete=($jpeg -and $native.exitCode -eq 0);stage='direct-chromium';jpegBytes=$bytesCount}; $result=@{mode=$Mode;exitCode=$native.exitCode;launchError=$native.launchError;appContainer=$native.appContainer;capabilities=$native.capabilities;remaining=$native.remaining;result=$r;stderrBytes=$native.stderrBytes;cleanup=$null;aclRestored=$true}
} finally {
 [array]::Reverse($grants);foreach($g in $grants){if($g.added){$acl=Get-Acl -LiteralPath $g.path;[void]$acl.RemoveAccessRuleSpecific($g.rule);Set-Acl -LiteralPath $g.path -AclObject $acl}}
 if($created){$cleanup=[AtomicAppContainerStudy]::Delete($name);if($result){$result.cleanup=$cleanup}}
 if($result){$result.aclRestored=((Bytes $Root) -ceq @($grants|Where-Object path -eq $Root)[0].before);$result|ConvertTo-Json -Depth 6 -Compress}
}
