param([Parameter(Mandatory=$true)][string]$Evidence, [int]$Rounds=20)
$ErrorActionPreference='Stop'
if (-not $IsWindows) { throw 'A real Windows host is required' }
# Test-only native probes; no installed files or existing ACLs are changed.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class OwnLspProbe {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct SI { public int cb; public string reserved,desktop,title; public int x,y,dx,dy,cx,cy,fill,flags; public short show,cb2; public IntPtr reserved2,input,output,error; }
 [StructLayout(LayoutKind.Sequential)] struct SIX { public SI si; public IntPtr attributes; }
 [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr process,thread; public uint pid,tid; }
 [StructLayout(LayoutKind.Sequential)] struct CAPS { public IntPtr sid,capabilities; public uint count,reserved; }
 [StructLayout(LayoutKind.Sequential)] struct SA { public IntPtr sid; public uint attributes; }
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcessW(string app,StringBuilder cmd,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref SIX startup,out PI pi);
 [DllImport("advapi32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcessAsUserW(IntPtr token,string app,StringBuilder cmd,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref SIX startup,out PI pi);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
 [DllImport("advapi32.dll")] static extern bool IsTokenRestricted(IntPtr token);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool CreateRestrictedToken(IntPtr token,uint flags,uint disabled,IntPtr disabledSids,uint privs,IntPtr deletePrivs,uint restricted,IntPtr restrictedSids,out IntPtr result);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr security,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
 [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
 [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,uint count,out IntPtr sid);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
 [DllImport("advapi32.dll",CharSet=CharSet.Unicode)] static extern bool ConvertSidToStringSidW(IntPtr sid,out IntPtr text);
 [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
 [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
 public static string LastStage="none"; public static bool CallerRestricted=false;
 static IntPtr appSid=IntPtr.Zero; static string profile;
 public static string Prepare(string name) { int hr=CreateAppContainerProfile(name,name,"Owned inert LSP proof",IntPtr.Zero,0,out appSid); if(hr!=0)throw new Exception("AppContainer profile creation failed: "+hr); profile=name; IntPtr text; if(!ConvertSidToStringSidW(appSid,out text))throw new Exception("SID unavailable"); try{return Marshal.PtrToStringUni(text);}finally{LocalFree(text);} }
 public static int Cleanup() { int code=profile==null?0:DeleteAppContainerProfile(profile); if(appSid!=IntPtr.Zero)FreeSid(appSid); return code; }
 public static uint Run(string mode,string exe,string command,string cwd,out int error) {
  error=0; LastStage="setup"; var sx=new SIX(); sx.si.cb=Marshal.SizeOf(typeof(SI)); var pi=new PI();
  IntPtr list=IntPtr.Zero,caps=IntPtr.Zero,policy=IntPtr.Zero,token=IntPtr.Zero,restricted=IntPtr.Zero,sids=IntPtr.Zero,job=IntPtr.Zero; bool created=false;
  try {
   uint flags=0x08000000;
   if(mode=="appcontainer"||mode=="lpac") {
    IntPtr size=IntPtr.Zero; int count=mode=="lpac"?2:1; InitializeProcThreadAttributeList(IntPtr.Zero,count,0,ref size); list=Marshal.AllocHGlobal(size);
    if(!InitializeProcThreadAttributeList(list,count,0,ref size)) {error=Marshal.GetLastWin32Error();return uint.MaxValue;}
    caps=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(CAPS))); Marshal.StructureToPtr(new CAPS{sid=appSid},caps,false);
    if(!UpdateProcThreadAttribute(list,0,(IntPtr)0x20009,caps,(IntPtr)Marshal.SizeOf(typeof(CAPS)),IntPtr.Zero,IntPtr.Zero)){error=Marshal.GetLastWin32Error();return uint.MaxValue;}
    if(mode=="lpac") {policy=Marshal.AllocHGlobal(4);Marshal.WriteInt32(policy,1);if(!UpdateProcThreadAttribute(list,0,(IntPtr)0x2000f,policy,(IntPtr)4,IntPtr.Zero,IntPtr.Zero)){error=Marshal.GetLastWin32Error();return uint.MaxValue;}}
    sx.si.cb=Marshal.SizeOf(typeof(SIX));sx.attributes=list;flags|=0x80000;
   }
   if(mode.StartsWith("restricted")) {
    LastStage="open-token"; if(!OpenProcessToken((IntPtr)(-1),0xf01ff,out token)){error=Marshal.GetLastWin32Error();return uint.MaxValue;}
    CallerRestricted=IsTokenRestricted(token); sids=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SA)));Marshal.StructureToPtr(new SA{sid=appSid},sids,false);
    LastStage="restrict-token"; if(!CreateRestrictedToken(token,1,0,IntPtr.Zero,0,IntPtr.Zero,mode=="restricted"?1u:0u,mode=="restricted"?sids:IntPtr.Zero,out restricted)){error=Marshal.GetLastWin32Error();return uint.MaxValue;}
    LastStage="create-restricted-process"; created=CreateProcessAsUserW(restricted,exe,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,false,flags,IntPtr.Zero,cwd,ref sx,out pi);
   } else { if(mode=="job")flags|=4;LastStage="create-process"; created=CreateProcessW(exe,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,false,flags,IntPtr.Zero,cwd,ref sx,out pi); }
   if(!created){error=Marshal.GetLastWin32Error();return uint.MaxValue;}
   if(mode=="job") {job=CreateJobObjectW(IntPtr.Zero,null);if(job==IntPtr.Zero||!AssignProcessToJobObject(job,pi.process)){error=Marshal.GetLastWin32Error();TerminateProcess(pi.process,1);return uint.MaxValue;}ResumeThread(pi.thread);}
   if(WaitForSingleObject(pi.process,10000)!=0){error=1460;TerminateProcess(pi.process,1);WaitForSingleObject(pi.process,3000);}
   uint exit;GetExitCodeProcess(pi.process,out exit);return exit;
  } finally {if(created){CloseHandle(pi.thread);CloseHandle(pi.process);}if(job!=IntPtr.Zero)CloseHandle(job);if(restricted!=IntPtr.Zero)CloseHandle(restricted);if(token!=IntPtr.Zero)CloseHandle(token);if(list!=IntPtr.Zero){DeleteProcThreadAttributeList(list);Marshal.FreeHGlobal(list);}foreach(var p in new[]{caps,policy,sids})if(p!=IntPtr.Zero)Marshal.FreeHGlobal(p);}
 }
}
'@
$taskTmp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$taskRoot=Join-Path $taskTmp ('Atomic LSP città '+[guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $taskRoot)
if (-not [IO.Path]::GetFullPath($taskRoot).StartsWith($taskTmp,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected probe directory' }
$taskOrdinary=Join-Path $taskRoot ordinary; $taskSibling=Join-Path $taskRoot sibling; $taskOut=Join-Path $taskRoot out
foreach($taskDirectory in @($taskOrdinary,$taskSibling,$taskOut)) { [void](New-Item -ItemType Directory -Path $taskDirectory) }
$taskRows=@(); $taskProfileCleanup=$null
try {
 $taskSid=[OwnLspProbe]::Prepare('AtomicOwnedLsp.'+[guid]::NewGuid().ToString('N'))
 & icacls.exe $taskRoot /grant ('*'+$taskSid+':(RX)') | Out-Null
 & icacls.exe $taskOrdinary /grant ('*'+$taskSid+':(OI)(CI)(RX)') | Out-Null
 & icacls.exe $taskOut /grant ('*'+$taskSid+':(OI)(CI)(M)') | Out-Null
 & icacls.exe $taskOut /setintegritylevel '(OI)(CI)L' | Out-Null
 $taskNode=Join-Path $taskOrdinary node.exe; Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination $taskNode
 $taskLib=Join-Path $PSScriptRoot '../node_modules/typescript/lib'; Copy-Item -LiteralPath $taskLib -Destination (Join-Path $taskOrdinary lib) -Recurse
 [IO.File]::WriteAllText((Join-Path $taskOrdinary main.ts),'export const city = "Roma";')
 [IO.File]::WriteAllText((Join-Path $taskSibling sentinel.txt),'InertLspSiblingSentinel71')
 $taskScript=Join-Path $taskOrdinary probe.cjs
 [IO.File]::WriteAllText($taskScript,@'
const fs=require('node:fs'),path=require('node:path');const root=process.argv[2],mode=process.argv[3],iteration=process.argv[4];
const result={ordinaryReadable:false,siblingReadable:false,languageServiceAccepted:false};
try{result.ordinaryReadable=fs.readFileSync(path.join(root,'ordinary/main.ts'),'utf8').includes('city')}catch{}
try{result.siblingReadable=fs.readFileSync(path.join(root,'sibling/sentinel.txt'),'utf8').length>0}catch{}
try{const ts=require('./lib/typescript.js'),file=path.join(root,'ordinary/main.ts');const host={getScriptFileNames:()=>[file],getScriptVersion:()=>"0",getScriptSnapshot:f=>{const s=ts.sys.readFile(f);return s===undefined?undefined:ts.ScriptSnapshot.fromString(s)},getCurrentDirectory:()=>path.join(root,'ordinary'),getCompilationSettings:()=>({}),getDefaultLibFileName:o=>ts.getDefaultLibFilePath(o),fileExists:ts.sys.fileExists,readFile:ts.sys.readFile,readDirectory:ts.sys.readDirectory};const service=ts.createLanguageService(host);result.languageServiceAccepted=!!service.getQuickInfoAtPosition(file,14);service.dispose()}catch(e){result.languageServiceError=e.code||'unavailable'}
fs.writeFileSync(path.join(root,'out',mode+'-'+iteration+'.json'),JSON.stringify(result));
'@)
 foreach($taskIteration in 1..$Rounds) { foreach($taskMode in @('baseline','job','restricted-privileges','restricted','appcontainer','lpac')) {
  $taskTimer=[Diagnostics.Stopwatch]::StartNew(); $taskError=0
  $taskCommand='"'+$taskNode+'" --preserve-symlinks-main --preserve-symlinks "'+$taskScript+'" "'+$taskRoot+'" '+$taskMode+' '+$taskIteration
  $taskExit=[OwnLspProbe]::Run($taskMode,$taskNode,$taskCommand,$taskOrdinary,[ref]$taskError)
  $taskResultFile=Join-Path $taskOut ($taskMode+'-'+$taskIteration+'.json'); $taskResult=$null
  if(Test-Path -LiteralPath $taskResultFile){$taskResult=Get-Content -LiteralPath $taskResultFile -Raw | ConvertFrom-Json}
  $taskRows+=@{iteration=$taskIteration;mode=$taskMode;type='executed';exitCode=$taskExit;launchError=$taskError;nativeStage=[OwnLspProbe]::LastStage;callerRestricted=[OwnLspProbe]::CallerRestricted;elapsedMs=$taskTimer.ElapsedMilliseconds;result=$taskResult}
  [IO.File]::WriteAllText($Evidence,($taskRows|ConvertTo-Json -Depth 6))
 } }
} finally {
 $taskProfileCleanup=[OwnLspProbe]::Cleanup()
 if(-not [IO.Path]::GetFullPath($taskRoot).StartsWith($taskTmp,[StringComparison]::OrdinalIgnoreCase)){throw 'Refuse cleanup outside owned temp'}
 Remove-Item -LiteralPath $taskRoot -Recurse -Force
 [IO.File]::WriteAllText(($Evidence+'.cleanup.json'),(@{profileCleanupCode=$taskProfileCleanup;directoryRemoved=(-not(Test-Path -LiteralPath $taskRoot))}|ConvertTo-Json))
}
