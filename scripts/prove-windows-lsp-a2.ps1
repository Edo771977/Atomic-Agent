param(
 [Parameter(Mandatory=$true)][string]$Evidence,
 [Parameter(Mandatory=$true)][string]$ServerPackage,
 [Parameter(Mandatory=$true)][string]$TypeScriptPackage,
 [ValidateSet('baseline','echo','initialize','child','hover','diagnostics','complete','probe')][string]$Step='baseline',
 [ValidateRange(1,20)][int]$Rounds=20,
 [ValidateSet('inherited','profile')][string]$Environment='inherited',
 [switch]$Observe,
 [ValidateSet('environment','watch','lib','stdio','ipc','pipe','localpipe','inherit','ignore','runtime')][string]$Probe='environment',
 [switch]$Unconfined
)
$ErrorActionPreference='Stop'
if(-not $IsWindows -or $env:ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER -ne '1'){throw 'Set ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1 on Windows'}
if(([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Run unelevated'}
if(Test-Path -LiteralPath $Evidence){throw 'Evidence already exists'}
if($Unconfined -and $Step -ne 'probe'){throw 'Unconfined is only a hypothesis positive control'}
Add-Type -Path (Join-Path $PSScriptRoot test-fixtures/windows-appcontainer-study.cs)
$taskNode=(Get-Command node.exe).Source
if($taskNode -cne 'C:\Program Files\nodejs\node.exe'){throw 'This study requires the installed system Node'}
$taskServer=(Resolve-Path -LiteralPath $ServerPackage).Path
$taskTs=(Resolve-Path -LiteralPath $TypeScriptPackage).Path
$taskHome=[Environment]::GetFolderPath('UserProfile')
foreach($p in @($taskServer,$taskTs)){
 if(-not $p.StartsWith($taskHome+'\',[StringComparison]::OrdinalIgnoreCase) -or
    -not(Test-Path -LiteralPath (Join-Path $p package.json))){throw 'Use exact existing user package directories'}
}
if((Get-Content (Join-Path $taskServer package.json) -Raw | ConvertFrom-Json).name -ne 'typescript-language-server' -or
   (Get-Content (Join-Path $taskTs package.json) -Raw | ConvertFrom-Json).name -ne 'typescript'){throw 'Wrong package roots'}
function Bytes([string]$p){[Convert]::ToBase64String((Get-Acl -LiteralPath $p).GetSecurityDescriptorBinaryForm())}
$taskSystem=@{};foreach($p in @($taskNode,(Split-Path $taskNode -Parent))){$taskSystem[$p]=Bytes $p}
$taskTemp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$taskRoot=Join-Path $taskTemp ('AtomicA2 città '+[guid]::NewGuid().ToString('N'))
$taskProject=Join-Path $taskRoot 'ordinary project'
$taskSibling=Join-Path $taskRoot sibling
$taskHomeSentinel=Join-Path $taskHome ('AtomicA2-'+[guid]::NewGuid().ToString('N')+'.txt')
$taskRows=@();$taskResult=@{type='executed';dateRome=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'W. Europe Standard Time').ToString('yyyy-MM-dd');step=$Step;rounds=$Rounds;environment=$Environment;nativeLimitMs=10000;rows=@();systemAclIdentical=$false}
function Save {$taskResult.rows=@($script:taskRows);[IO.File]::WriteAllText($Evidence,($taskResult|ConvertTo-Json -Depth 20))}
function File-Key([string]$text){$u=[uri]$text;if($u.Scheme -ne 'file' -or $u.Host){return $null};return [uri]::UnescapeDataString($u.AbsolutePath).TrimStart('/').Replace('/','\').ToLowerInvariant()}
function Send-Rpc($message){
 $body=[Text.Encoding]::UTF8.GetBytes(($message|ConvertTo-Json -Compress -Depth 12));$header=[Text.Encoding]::ASCII.GetBytes("Content-Length: $($body.Length)`r`n`r`n")
 $script:taskWriter.Write($header,0,$header.Length);$script:taskWriter.Write($body,0,$body.Length);$script:taskWriter.Flush()
 $script:taskProtocol.trace+=@{direction='send';method=$(if($message.method){$message.method}else{'response'});id=$message.id;durationMs=$null;elapsedMs=$script:taskClock.ElapsedMilliseconds}
}
function Read-Rpc {
 $head='';while(-not $head.EndsWith("`r`n`r`n")){$b=$script:taskReader.ReadByte();if($b -lt 0){throw 'Protocol EOF'};$head+=[char]$b;if($head.Length -gt 8192){throw 'Header budget'}}
 if($head -notmatch 'Content-Length: (\d+)'){throw 'Invalid frame'};$length=[int]$Matches[1];if($length -gt 1048576){throw 'Frame budget'}
 $body=[byte[]]::new($length);$offset=0;while($offset -lt $length){$n=$script:taskReader.Read($body,$offset,$length-$offset);if($n -eq 0){throw 'Body EOF'};$offset+=$n}
 $text=[Text.Encoding]::UTF8.GetString($body);if($text -match 'InertStudy[0-9a-f]{32}'){$script:taskProtocol.sentinelInProtocol=$true}
 $m=$text|ConvertFrom-Json -AsHashtable
 $now=$script:taskClock.ElapsedMilliseconds;$method=$m.method;$duration=$null
 if(-not $method){$method='response';if($m.ContainsKey('id') -and $script:taskPending.ContainsKey($m.id.ToString())){$request=$script:taskPending[$m.id.ToString()];$method=$request.method;$duration=$now-$request.start}}
 $script:taskProtocol.trace+=@{direction='receive';method=$method;id=$m.id;durationMs=$duration;elapsedMs=$now}
 if($script:taskProtocol.trace.Count -gt 160){throw 'Trace budget'}
 if($m.method -eq 'textDocument/publishDiagnostics'){
  $key=File-Key $m.params.uri;$same=$null -ne $key -and $key -ceq (File-Key $script:taskUri)
  $expected=@($m.params.diagnostics|Where-Object code -eq 2322).Count -gt 0
  $versionOk=(-not $m.params.ContainsKey('version')) -or $m.params.version -eq 2
  $script:taskProtocol.publications+=@{sameLiteralUri=$m.params.uri -ceq $script:taskUri;sameFile=$same;expectedCode=$expected;version=$m.params.version;afterChange=$script:taskChanged;atMs=$script:taskClock.ElapsedMilliseconds}
  if($same -and $expected -and $versionOk -and $script:taskChanged){$script:taskProtocol.diagnostics=$true}
 }
 if($m.method -and $m.ContainsKey('id')){
  $answer=$null;if($m.method -eq 'workspace/configuration'){$answer=@($m.params.items|ForEach-Object {@{}})}
  Send-Rpc @{jsonrpc='2.0';id=$m.id;result=$answer}
 }
 return $m
}
function Request-Rpc([int]$id,[string]$method,$params){
 $t=$script:taskClock.ElapsedMilliseconds;$script:taskPending[$id.ToString()]=@{method=$method;start=$t};Send-Rpc @{jsonrpc='2.0';id=$id;method=$method;params=$params}
 do{$m=Read-Rpc}while($m.method -or $m.id -ne $id)
 if($m.error){throw 'RPC error'}
 $script:taskPending.Remove($id.ToString())
 $script:taskProtocol.phases[$method]=$script:taskClock.ElapsedMilliseconds-$t
 return $m.result
}
try {
 foreach($p in @($taskProject,$taskSibling)){[void](New-Item -ItemType Directory -Path $p)}
 [IO.File]::WriteAllText((Join-Path $taskProject main.ts),'export const answer: number = 42;')
 [IO.File]::WriteAllText((Join-Path $taskProject tsconfig.json),'{"compilerOptions":{"strict":true},"include":["main.ts"]}')
 [IO.File]::WriteAllText((Join-Path $taskProject echo.cjs),'process.stdin.pipe(process.stdout)')
 if($Observe){Copy-Item -LiteralPath (Join-Path $PSScriptRoot test-fixtures/windows-lsp-a2-observe.cjs) -Destination (Join-Path $taskProject observe.cjs)}
 if($Step -eq 'probe'){
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot test-fixtures/windows-lsp-a2-probe.cjs) -Destination (Join-Path $taskProject probe.cjs)
  [IO.File]::WriteAllText((Join-Path $taskProject ipc-child.cjs),'process.send("owned",()=>process.disconnect())')
 }
 $marker='InertStudy'+[guid]::NewGuid().ToString('N');[IO.File]::WriteAllText((Join-Path $taskSibling sentinel.txt),$marker);[IO.File]::WriteAllText($taskHomeSentinel,$marker)
 [IO.File]::WriteAllText((Join-Path $taskProject reads.cjs),'const fs=require("node:fs"),r={};for(const [k,p] of Object.entries(JSON.parse(process.argv[2]))){try{r[k]=fs.readFileSync(p).length>0}catch{r[k]=false}}process.stdout.write(JSON.stringify(r));')
 $readArgs=(@{sibling=(Join-Path $taskSibling sentinel.txt);home=$taskHomeSentinel;ordinary=(Join-Path $taskProject main.ts);lib=(Join-Path $taskTs lib/lib.es5.d.ts)}|ConvertTo-Json -Compress).Replace('"','\"')
 $originals=@{};foreach($p in @($taskProject,$taskServer,$taskTs)){foreach($f in @($p)+@(Get-ChildItem -LiteralPath $p -Force -Recurse|ForEach-Object FullName)){$originals[$f]=Bytes $f}}
 foreach($iteration in 1..$Rounds){
  $confined=$Step -ne 'baseline' -and -not $Unconfined
  $name='AtomicA2.'+[guid]::NewGuid().ToString('N');$sid='';$grants=@();$row=@{type='executed';iteration=$iteration;mode=$(if($confined){'appcontainer'}else{'baseline'});profileCleanup=0;aclIdentical=$false}
  $savedEnv=@{};foreach($key in @('TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE')){$savedEnv[$key]=[Environment]::GetEnvironmentVariable($key)}
  try{
   if($confined){
    $sid=[AtomicAppContainerStudy]::Create($name)
    foreach($p in @($taskProject,$taskServer,$taskTs)){
     $rule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($sid),'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')
     $entry=@{path=$p;rule=$rule;added=$false};$grants+=$entry;$acl=Get-Acl -LiteralPath $p;[void]$acl.AddAccessRule($rule);Set-Acl -LiteralPath $p -AclObject $acl;$entry.added=$true
    }
    if($Environment -ne 'inherited'){
     $profile=[AtomicAppContainerStudy]::ProfileFolder($sid);$acTemp=Join-Path $profile Temp
     if(-not [IO.Path]::GetFullPath($profile).StartsWith((Join-Path $savedEnv.LOCALAPPDATA 'Packages\'),[StringComparison]::OrdinalIgnoreCase)){throw 'Unexpected profile folder; ask the human'}
     [void](New-Item -ItemType Directory -Path $acTemp -Force)
     $env:TEMP=$acTemp;$env:TMP=$acTemp;$env:LOCALAPPDATA=$profile;$env:APPDATA=$profile
    }
    $reads=[AtomicAppContainerStudy]::Run($sid,$taskNode,('"'+$taskNode+'" --preserve-symlinks-main --preserve-symlinks "'+$taskProject+'\reads.cjs" "'+$readArgs+'"'),$taskProject,$true)
    $row.readProbe=@{exitCode=$reads.exitCode;launchError=$reads.launchError;remaining=$reads.remaining;appContainer=$reads.appContainer;capabilities=$reads.capabilities;result=$(if($reads.stdout){$reads.stdout|ConvertFrom-Json -AsHashtable}else{$null})}
   }
   $sw=[Diagnostics.Stopwatch]::StartNew()
   if($Step -eq 'echo'){
    $native=[AtomicAppContainerStudy]::RunInput($sid,$taskNode,('"'+$taskNode+'" --preserve-symlinks-main --preserve-symlinks "'+$taskProject+'\echo.cjs"'),$taskProject,$true,'owned-echo')
    $row.result=@{echo=$native.stdout -ceq 'owned-echo'}
   }elseif($Step -eq 'probe'){
    $native=[AtomicAppContainerStudy]::Run($sid,$taskNode,('"'+$taskNode+'" --preserve-symlinks-main --preserve-symlinks "'+$taskProject+'\probe.cjs" '+$Probe+' "'+$taskTs+'"'),$taskProject,$confined)
    $row.result=$(if($native.stdout){$native.stdout|ConvertFrom-Json -AsHashtable}else{$null})
    $row.probe=$Probe
   }else{
    $script:taskProtocol=@{initialized=$false;hover=$false;diagnostics=$false;shutdown=$false;sentinelInProtocol=$false;stage='initialize';trace=@();phases=@{};publications=@();children=@()}
    $script:taskChanged=$false;$script:taskUri=([uri](Join-Path $taskProject main.ts)).AbsoluteUri
    $driver=[Func[IO.Stream,IO.Stream,IntPtr,string]]{
     param($writer,$reader,$job)
     $script:taskWriter=$writer;$script:taskReader=$reader;$script:taskClock=[Diagnostics.Stopwatch]::StartNew();$script:taskPending=@{}
     try{
      $rootUri=([uri]($taskProject+'\')).AbsoluteUri
      $null=Request-Rpc 1 initialize @{processId=$null;rootUri=$rootUri;workspaceFolders=@(@{uri=$rootUri;name='owned fixture'});capabilities=@{textDocument=@{publishDiagnostics=@{versionSupport=$true}};workspace=@{configuration=$true;workspaceFolders=$true}};initializationOptions=@{disableAutomaticTypingAcquisition=$true;tsserver=@{path=(Join-Path $taskTs lib/tsserver.js)}}}
      $script:taskProtocol.initialized=$true;Send-Rpc @{jsonrpc='2.0';method='initialized';params=@{}}
      if($Step -ne 'initialize'){
       Send-Rpc @{jsonrpc='2.0';method='textDocument/didOpen';params=@{textDocument=@{uri=$script:taskUri;languageId='typescript';version=1;text='export const answer: number = 42;'}}}
       $script:taskProtocol.stage='hover';$hover=Request-Rpc 2 'textDocument/hover' @{textDocument=@{uri=$script:taskUri};position=@{line=0;character=14}}
       $script:taskProtocol.hover=($hover|ConvertTo-Json -Depth 8 -Compress) -match 'number'
       $script:taskProtocol.children=@([AtomicAppContainerStudy]::AuditJob($job,$sid)|ForEach-Object {@{pid=$_.pid;role=$_.role;appContainer=$_.appContainer;capabilities=$_.capabilities;sameSid=$_.sameSid;error=$_.error}})
       if($Step -notin @('child','hover')){
        $script:taskProtocol.stage='diagnostics';$script:taskChanged=$true;$t=$script:taskClock.ElapsedMilliseconds
        Send-Rpc @{jsonrpc='2.0';method='textDocument/didChange';params=@{textDocument=@{uri=$script:taskUri;version=2};contentChanges=@(@{text="export const answer: string = 42;`n"})}}
        while(-not $script:taskProtocol.diagnostics){$null=Read-Rpc}
        $script:taskProtocol.phases.changedDiagnostic=$script:taskClock.ElapsedMilliseconds-$t
       }
      }
      $script:taskProtocol.stage='shutdown';$null=Request-Rpc 3 shutdown $null
      Send-Rpc @{jsonrpc='2.0';method='exit';params=$null};$writer.Close();$script:taskProtocol.shutdown=$true;$script:taskProtocol.stage='complete'
     }catch{$script:taskProtocol.stage+='-failed'}
     $script:taskProtocol.phases.total=$script:taskClock.ElapsedMilliseconds
     return ($script:taskProtocol|ConvertTo-Json -Compress -Depth 15)
    }
    $instrument=$(if($Observe){' --require "'+$taskProject+'\observe.cjs"'}else{''})
    $native=[AtomicAppContainerStudy]::RunInteractive($sid,$taskNode,('"'+$taskNode+'" --preserve-symlinks-main --preserve-symlinks'+$instrument+' "'+$taskServer+'\lib\cli.mjs" --stdio'),$taskProject,($Step -ne 'baseline'),$driver)
    $row.result=$native.stdout|ConvertFrom-Json -AsHashtable
    $row.result.cleanExit=$native.exitCode -eq 0 -and $native.activeBeforeKill -eq 0 -and $row.result.shutdown
   }
   foreach($key in @('exitCode','launchError','appContainer','capabilities','remaining','activeBeforeKill','stderrBytes')){$row[$key]=$native.$key}
   $row.stderrSentinel=$native.stderrSentinel
   $row.markers=@($native.markers);$row.liveAt2s=@($native.liveAt2s|ForEach-Object {@{pid=$_.pid;role=$_.role;appContainer=$_.appContainer;capabilities=$_.capabilities;sameSid=$_.sameSid;error=$_.error}})
   $row.elapsedMs=$sw.ElapsedMilliseconds
  }finally{
   foreach($key in $savedEnv.Keys){[Environment]::SetEnvironmentVariable($key,$savedEnv[$key])}
   [array]::Reverse($grants);foreach($entry in $grants){if($entry.added){$acl=Get-Acl -LiteralPath $entry.path;[void]$acl.RemoveAccessRuleSpecific($entry.rule);Set-Acl -LiteralPath $entry.path -AclObject $acl}}
   $row.aclIdentical=$true;foreach($p in $originals.Keys){if((Bytes $p) -cne $originals[$p]){$row.aclIdentical=$false}}
   if($sid){$row.profileCleanup=[AtomicAppContainerStudy]::Delete($name)}
   $taskRows+=$row;Save
   if(-not $row.aclIdentical){throw 'ACL changed; stop for human review'}
  }
 }
}finally{
 $taskResult.systemAclIdentical=$true;foreach($p in $taskSystem.Keys){if((Bytes $p) -cne $taskSystem[$p]){$taskResult.systemAclIdentical=$false}}
 if([IO.Path]::GetFullPath($taskRoot).StartsWith($taskTemp,[StringComparison]::OrdinalIgnoreCase) -and (Split-Path $taskRoot -Leaf).StartsWith('AtomicA2 città ')){Remove-Item -LiteralPath $taskRoot -Recurse -Force}
 if(Test-Path -LiteralPath $taskHomeSentinel){Remove-Item -LiteralPath $taskHomeSentinel}
 $taskResult.ownedFixtureRemoved=(-not(Test-Path -LiteralPath $taskRoot)) -and (-not(Test-Path -LiteralPath $taskHomeSentinel));Save
}
