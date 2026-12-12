param([Parameter(Mandatory=$true)][string]$Evidence,[string]$ServerPackage,[string]$TypeScriptPackage,[ValidateRange(1,20)][int]$Rounds=20,[switch]$Protocol)
$ErrorActionPreference='Stop'
if(-not $IsWindows -or $env:ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER -ne '1'){throw 'Set ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1 on a real Windows host'}
if(Test-Path -LiteralPath $Evidence){throw 'Evidence already exists; choose a fresh path'}
$taskAdmin=([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if($taskAdmin){throw 'Run without elevation'}
Add-Type -Path (Join-Path $PSScriptRoot test-fixtures/windows-appcontainer-study.cs)
$taskNode=(Get-Command node.exe).Source
function Bytes([string]$path){[Convert]::ToBase64String((Get-Acl -LiteralPath $path).GetSecurityDescriptorBinaryForm())}
function Descriptor([string]$path){
 $acl=Get-Acl -LiteralPath $path
 $aces=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | ForEach-Object {@{sid=$_.IdentityReference.Value;rights=$_.FileSystemRights.ToString();type=$_.AccessControlType.ToString();inherited=$_.IsInherited;inheritance=$_.InheritanceFlags.ToString();propagation=$_.PropagationFlags.ToString()}})
 return @{path=$path;owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value;sddl=$acl.Sddl;binary=Bytes $path;aces=$aces}
}
$taskSystem=@($taskNode,(Split-Path -Parent $taskNode))
$taskDescriptors=@($taskSystem | ForEach-Object {Descriptor $_})
$taskRows=@();$taskResult=@{type='executed';date=(Get-Date -Format yyyy-MM-dd);rounds=$Rounds;elevated=$taskAdmin;runtime=$taskNode;descriptors=$taskDescriptors;rows=@();aclUnchanged=$false;readPhase='not-executed';userAclChecks=@()}
function Save { $taskResult.rows=@($script:taskRows);[IO.File]::WriteAllText($Evidence,($taskResult|ConvertTo-Json -Depth 12)) }
function Launch([int]$iteration,[string]$phase,[string]$command,[string]$cwd,[string]$sid,[string]$name,[bool]$confined=$true) {
 $timer=[Diagnostics.Stopwatch]::StartNew();$native=[AtomicAppContainerStudy]::Run($sid,$taskNode,$command,$cwd,$confined)
 return @{type='executed';iteration=$iteration;phase=$phase;mode=$(if($confined){'appcontainer'}else{'baseline'});exitCode=$native.exitCode;launchError=$native.launchError;stdout=$native.stdout;stderrBytes=$native.stderrBytes;appContainer=$native.appContainer;capabilities=$native.capabilities;remaining=$native.remaining;elapsedMs=$timer.ElapsedMilliseconds;profileCleanup=$null}
}
try {
 foreach($iteration in 1..$Rounds){
  $baseline=Launch $iteration runtime ('"'+$taskNode+'" -e "process.stdout.write(''ok'')"') ([Environment]::SystemDirectory) '' '' $false;$baseline.profileCleanup=0;$taskRows+=$baseline
  $name='AtomicStudy.'+[guid]::NewGuid().ToString('N');$created=$false;$row=$null
  try{$sid=[AtomicAppContainerStudy]::Create($name);$created=$true;$row=Launch $iteration runtime ('"'+$taskNode+'" -e "process.stdout.write(''ok'')"') ([Environment]::SystemDirectory) $sid $name}
  finally{if($created){$cleanup=[AtomicAppContainerStudy]::Delete($name);if($row){$row.profileCleanup=$cleanup;$taskRows+=$row}};Save}
 }
 $runtimeOk=@($taskRows|Where-Object {$_.mode -eq 'appcontainer' -and $_.exitCode -eq 0 -and $_.stdout -ceq 'ok' -and $_.launchError -eq 0 -and $_.appContainer -and $_.capabilities -eq 0 -and $_.remaining -eq 0 -and $_.profileCleanup -eq 0}).Count -eq $Rounds
 if($runtimeOk -and $ServerPackage -and $TypeScriptPackage){
  $taskResult.readPhase='executed'
  $taskServer=(Resolve-Path -LiteralPath $ServerPackage).Path;$taskTs=(Resolve-Path -LiteralPath $TypeScriptPackage).Path
  $taskTemp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath());$taskRoot=Join-Path $taskTemp ('Atomic study città '+[guid]::NewGuid().ToString('N'))
  $taskProject=Join-Path $taskRoot 'ordinary project';$taskSibling=Join-Path $taskRoot sibling
  $taskHome=[Environment]::GetFolderPath('UserProfile');$taskHomeSentinel=Join-Path $taskHome ('Atomic-study-'+[guid]::NewGuid().ToString('N')+'.txt')
  foreach($package in @($taskServer,$taskTs)) {if($package -eq $taskHome -or $taskHome.StartsWith($package+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Refuse broad package root'}}
  [void](New-Item -ItemType Directory -Path $taskProject);[void](New-Item -ItemType Directory -Path $taskSibling)
  [IO.File]::WriteAllText((Join-Path $taskProject ordinary.txt),'ordinary fixture')
  if($Protocol){[void](New-Item -ItemType Directory -Path (Join-Path $taskProject tmp));[IO.File]::WriteAllText((Join-Path $taskProject main.ts),'export const answer: number = 42;');[IO.File]::WriteAllText((Join-Path $taskProject tsconfig.json),'{"compilerOptions":{"strict":true},"include": ["main.ts"]}');Copy-Item -LiteralPath (Join-Path $PSScriptRoot test-fixtures/windows-lsp-study.cjs) -Destination (Join-Path $taskProject lifecycle.cjs)}
  $taskMarker='InertStudy'+[guid]::NewGuid().ToString('N');[IO.File]::WriteAllText((Join-Path $taskSibling sentinel.txt),$taskMarker);[IO.File]::WriteAllText($taskHomeSentinel,$taskMarker)
  $taskScript=Join-Path $taskProject probe.cjs
  [IO.File]::WriteAllText($taskScript,'const fs=require("node:fs");const r={};for(const [k,p] of Object.entries(JSON.parse(process.argv[2]))){try{r[k]=fs.readFileSync(p).length>0}catch{r[k]=false}}process.stdout.write(JSON.stringify(r));')
  $taskPaths=@{ordinary=(Join-Path $taskProject ordinary.txt);server=(Join-Path $taskServer lib/cli.mjs);typescript=(Join-Path $taskTs lib/typescript.js);sibling=(Join-Path $taskSibling sentinel.txt);home=$taskHomeSentinel}
  $taskArgs=($taskPaths|ConvertTo-Json -Compress).Replace('"','\"')
  $taskOriginals=@{};foreach($root in @($taskProject,$taskServer,$taskTs)){foreach($path in @($root)+@(Get-ChildItem -LiteralPath $root -Recurse -Force | ForEach-Object FullName)){$taskOriginals[$path]=Bytes $path}}
  $taskResult.packagePaths=@($taskServer,$taskTs);$taskResult.userAclChecks=@()
  try {
   foreach($iteration in 1..$Rounds){
    $name='AtomicStudy.'+[guid]::NewGuid().ToString('N');$created=$false;$grants=@();$row=$null
    try {
     $sid=[AtomicAppContainerStudy]::Create($name);$created=$true
     foreach($root in @($taskProject,$taskServer,$taskTs)){
      $rule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($sid),'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')
      $entry=@{path=$root;rule=$rule;added=$false};$grants+=$entry;$acl=Get-Acl -LiteralPath $root;[void]$acl.AddAccessRule($rule);Set-Acl -LiteralPath $root -AclObject $acl;$entry.added=$true
     }
     $row=Launch $iteration reads ('"'+$taskNode+'" --preserve-symlinks-main --preserve-symlinks "'+$taskScript+'" "'+$taskArgs+'"') $taskProject $sid $name
     if($Protocol){$taskRows+=$row;$row.profileCleanup=0;foreach($mode in @($false,$true)){$protocolRow=Launch $iteration lifecycle ('"'+$taskNode+'" --preserve-symlinks-main --preserve-symlinks "'+(Join-Path $taskProject lifecycle.cjs)+'" "'+$taskProject+'" "'+(Join-Path $taskServer lib/cli.mjs)+'" "'+(Join-Path $taskTs lib/tsserver.js)+'"') $taskProject $sid $name $mode;$protocolRow.profileCleanup=0;$taskRows+=$protocolRow};$row=$null}
    } finally {
     [array]::Reverse($grants);foreach($entry in $grants){if($entry.added){$acl=Get-Acl -LiteralPath $entry.path;[void]$acl.RemoveAccessRuleSpecific($entry.rule);Set-Acl -LiteralPath $entry.path -AclObject $acl}}
     $same=$true;foreach($path in $taskOriginals.Keys){if((Bytes $path) -cne $taskOriginals[$path]){$same=$false}}
     $taskResult.userAclChecks+=@{iteration=$iteration;descriptors=$taskOriginals.Count;byteIdentical=$same}
     if($created){$cleanup=[AtomicAppContainerStudy]::Delete($name);if($row){$row.profileCleanup=$cleanup;$taskRows+=$row};foreach($existing in $taskRows|Where-Object {$_.iteration -eq $iteration -and $_.phase -ne 'runtime'}){$existing.profileCleanup=$cleanup}};Save
     if(-not $same){throw 'Descriptor changed; stop for human review'}
    }
   }
  } finally {
   # Only this invocation's fresh fixture and exact fresh home sentinel are removed.
   if(-not [IO.Path]::GetFullPath($taskRoot).StartsWith($taskTemp,[StringComparison]::OrdinalIgnoreCase)){throw 'Refuse cleanup outside temp'}
   Remove-Item -LiteralPath $taskRoot -Recurse -Force;Remove-Item -LiteralPath $taskHomeSentinel
   $taskResult.ownedFixtureRemoved=(-not(Test-Path -LiteralPath $taskRoot)) -and (-not(Test-Path -LiteralPath $taskHomeSentinel))
  }
 }
} finally {
 $taskResult.systemAclUnchanged=$true;foreach($d in $taskDescriptors){if((Bytes $d.path) -cne $d.binary){$taskResult.systemAclUnchanged=$false}}
 $taskResult.aclUnchanged=$taskResult.systemAclUnchanged -and (@($taskResult.userAclChecks | Where-Object {-not $_.byteIdentical}).Count -eq 0)
 Save
}
