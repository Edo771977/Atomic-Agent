param([Parameter(Mandatory=$true)][string]$Evidence,[int]$Rounds=20)
$ErrorActionPreference='Stop'
if(-not $IsWindows -or $env:ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER -ne '1'){throw 'Set ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1 on a real Windows host'}
if($Rounds -lt 1 -or $Rounds -gt 100){throw 'Rounds must be 1..100'}
# Explicit experiment only; never imported by runtime or the default test suite.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OwnAclProfile {
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr capabilities,uint count,out IntPtr sid);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
 [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
 public static string Create(string name) { IntPtr sid; int hr=CreateAppContainerProfile(name,name,"Owned runtime ACL preflight",IntPtr.Zero,0,out sid); if(hr!=0)throw new Exception("Profile creation refused"); try{return new System.Security.Principal.SecurityIdentifier(sid).Value;}finally{FreeSid(sid);} }
 public static int Delete(string name) { return DeleteAppContainerProfile(name); }
}
'@
function Bytes([string]$path){[Convert]::ToBase64String((Get-Acl -LiteralPath $path).GetSecurityDescriptorBinaryForm())}
$taskNode=(Get-Command node.exe).Source
$taskOriginal=Bytes $taskNode
$taskRows=@()
foreach($iteration in 1..$Rounds){
 $taskName='AtomicOwnedAcl.'+[guid]::NewGuid().ToString('N'); $taskCreated=$false; $taskAdded=$false
 $row=@{iteration=$iteration;type='executed';profileCreated=$false;aceAdded=$false;originalByteIdenticalBefore=((Bytes $taskNode) -ceq $taskOriginal);originalByteIdenticalAfter=$false;profileCleanupCode=$null;refusal='none';processesStarted=0}
 try{
  $taskSid=[OwnAclProfile]::Create($taskName); $taskCreated=$true; $row.profileCreated=$true
  $taskRule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($taskSid),'ReadAndExecute','Allow')
  $acl=Get-Acl -LiteralPath $taskNode; [void]$acl.AddAccessRule($taskRule)
  try { Set-Acl -LiteralPath $taskNode -AclObject $acl; $taskAdded=$true; $row.aceAdded=$true }
  catch [UnauthorizedAccessException] { $row.refusal='runtime-acl-access-denied' }
 } finally {
  if($taskAdded){$acl=Get-Acl -LiteralPath $taskNode; [void]$acl.RemoveAccessRuleSpecific($taskRule); Set-Acl -LiteralPath $taskNode -AclObject $acl}
  $row.originalByteIdenticalAfter=((Bytes $taskNode) -ceq $taskOriginal)
  if($taskCreated){$row.profileCleanupCode=[OwnAclProfile]::Delete($taskName)}
  $taskRows+=$row
  [IO.File]::WriteAllText($Evidence,($taskRows|ConvertTo-Json -Depth 4))
  if(-not $row.originalByteIdenticalAfter){throw 'Original runtime descriptor changed; stop for human review'}
 }
}
