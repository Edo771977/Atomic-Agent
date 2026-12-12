// Test-only Win32 launcher. No ACL APIs; no capabilities; assigned suspended to a kill-on-close job.
using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class AtomicAppContainerStudy {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI { public int cb; public string reserved,desktop,title; public int x,y,dx,dy,cx,cy,fill,flags; public short show,cb2; public IntPtr reserved2,input,output,error; }
 [StructLayout(LayoutKind.Sequential)] struct SIX { public SI si; public IntPtr attributes; }
 [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr process,thread; public uint pid,tid; }
 [StructLayout(LayoutKind.Sequential)] struct CAPS { public IntPtr sid,capabilities; public uint count,reserved; }
 [StructLayout(LayoutKind.Sequential)] struct SECURITY { public int length; public IntPtr descriptor; [MarshalAs(UnmanagedType.Bool)] public bool inherit; }
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcessW(string app,StringBuilder cmd,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref SIX startup,out PI pi);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CreatePipe(out IntPtr read,out IntPtr write,ref SECURITY sa,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr security,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int info,IntPtr data,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int info,IntPtr data,uint size,IntPtr returned);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll")] static extern bool TerminateJobObject(IntPtr job,uint code);
 [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
 [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
 [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
 [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int info,IntPtr data,int size,out int returned);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,uint count,out IntPtr sid);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
 [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
 public sealed class Result { public uint exitCode=uint.MaxValue; public int launchError=0; public bool appContainer=false; public int capabilities=-1; public int remaining=-1; public string stdout=""; public int stderrBytes=0; public uint pid; }
 public static string Create(string name) { IntPtr sid; int hr=CreateAppContainerProfile(name,name,"Owned no-capability study",IntPtr.Zero,0,out sid); if(hr!=0)throw new Exception("Profile creation: "+hr); try{return new System.Security.Principal.SecurityIdentifier(sid).Value;}finally{FreeSid(sid);} }
 public static int Delete(string name) { return DeleteAppContainerProfile(name); }
 static int TokenInt(IntPtr token,int info) { IntPtr data=Marshal.AllocHGlobal(256); try{int returned;if(!GetTokenInformation(token,info,data,256,out returned))throw new Exception("Token attestation: "+Marshal.GetLastWin32Error());return Marshal.ReadInt32(data);}finally{Marshal.FreeHGlobal(data);} }
 static Task<byte[]> Read(IntPtr pipe) { return Task.Run(()=>{using(var file=new FileStream(new SafeFileHandle(pipe,true),FileAccess.Read)){using(var bytes=new MemoryStream()){byte[] b=new byte[1024];int n;while((n=file.Read(b,0,b.Length))>0){if(bytes.Length+n>32768)throw new Exception("Output budget");bytes.Write(b,0,n);}return bytes.ToArray();}}}); }
 public static Result Run(string sidText,string exe,string command,string cwd,bool confined) {
  var result=new Result(); var sx=new SIX();sx.si.cb=Marshal.SizeOf(typeof(SI));sx.si.flags=0x100;
  var pi=new PI();IntPtr list=IntPtr.Zero,caps=IntPtr.Zero,sid=IntPtr.Zero,job=IntPtr.Zero,token=IntPtr.Zero,env=IntPtr.Zero;
  IntPtr outputRead=IntPtr.Zero,outputWrite=IntPtr.Zero,errorRead=IntPtr.Zero,errorWrite=IntPtr.Zero,inputRead=IntPtr.Zero,inputWrite=IntPtr.Zero;bool created=false;Task<byte[]> output=null,errors=null;
  try {
   var sa=new SECURITY{length=Marshal.SizeOf(typeof(SECURITY)),inherit=true};
   if(!CreatePipe(out outputRead,out outputWrite,ref sa,0)||!CreatePipe(out errorRead,out errorWrite,ref sa,0)||!CreatePipe(out inputRead,out inputWrite,ref sa,0))throw new Exception("Pipe creation");
   if(!SetHandleInformation(outputRead,1,0)||!SetHandleInformation(errorRead,1,0)||!SetHandleInformation(inputWrite,1,0))throw new Exception("Pipe inheritance");
   sx.si.input=inputRead;sx.si.output=outputWrite;sx.si.error=errorWrite;
   uint flags=0x08000404; // no window, Unicode environment, suspended
   if(confined){
    var s=new System.Security.Principal.SecurityIdentifier(sidText);byte[] b=new byte[s.BinaryLength];s.GetBinaryForm(b,0);sid=Marshal.AllocHGlobal(b.Length);Marshal.Copy(b,0,sid,b.Length);
    IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);list=Marshal.AllocHGlobal(size);
    if(!InitializeProcThreadAttributeList(list,1,0,ref size))throw new Exception("Attributes");
    caps=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(CAPS)));Marshal.StructureToPtr(new CAPS{sid=sid},caps,false);
    if(!UpdateProcThreadAttribute(list,0,(IntPtr)0x20009,caps,(IntPtr)Marshal.SizeOf(typeof(CAPS)),IntPtr.Zero,IntPtr.Zero))throw new Exception("Capabilities");
    sx.si.cb=Marshal.SizeOf(typeof(SIX));sx.attributes=list;flags|=0x80000;
   }
   // Do not forward credentials, NODE_OPTIONS or search hooks from the operator.
   var entries=new System.Collections.Generic.List<string>();foreach(var key in new[]{"SystemRoot","windir","SystemDrive","USERPROFILE","LOCALAPPDATA","APPDATA","TEMP","TMP","COMSPEC","PATH"}){var value=Environment.GetEnvironmentVariable(key);if(value!=null)entries.Add(key+"="+value);}entries.Sort(StringComparer.OrdinalIgnoreCase);env=Marshal.StringToHGlobalUni(String.Join("\0",entries)+"\0\0");
   if(!CreateProcessW(exe,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,flags,env,cwd,ref sx,out pi)){result.launchError=Marshal.GetLastWin32Error();return result;}
   created=true;result.pid=pi.pid;
   job=CreateJobObjectW(IntPtr.Zero,null);IntPtr limits=Marshal.AllocHGlobal(144);
   try{for(int i=0;i<144;i++)Marshal.WriteByte(limits,i,0);Marshal.WriteInt32(limits,16,0x2000);if(job==IntPtr.Zero||!SetInformationJobObject(job,9,limits,144)||!AssignProcessToJobObject(job,pi.process))throw new Exception("Job setup");}finally{Marshal.FreeHGlobal(limits);}
   if(!OpenProcessToken(pi.process,8,out token))throw new Exception("Token open");
   result.appContainer=TokenInt(token,29)==1;result.capabilities=TokenInt(token,30);
   if(confined&&(!result.appContainer||result.capabilities!=0))throw new Exception("Unexpected token");
   CloseHandle(outputWrite);outputWrite=IntPtr.Zero;CloseHandle(errorWrite);errorWrite=IntPtr.Zero;CloseHandle(inputRead);inputRead=IntPtr.Zero;CloseHandle(inputWrite);inputWrite=IntPtr.Zero;
   output=Read(outputRead);outputRead=IntPtr.Zero;errors=Read(errorRead);errorRead=IntPtr.Zero;
   if(ResumeThread(pi.thread)==uint.MaxValue)throw new Exception("Resume failed");
   if(WaitForSingleObject(pi.process,10000)!=0){result.launchError=1460;TerminateJobObject(job,1);WaitForSingleObject(pi.process,3000);}
   GetExitCodeProcess(pi.process,out result.exitCode);
   TerminateJobObject(job,1); // also close any descendant holding the capture pipe
   if(!Task.WaitAll(new Task[]{output,errors},3000))throw new Exception("Capture timeout");
   result.stdout=Encoding.UTF8.GetString(output.Result);result.stderrBytes=errors.Result.Length;
   IntPtr accounting=Marshal.AllocHGlobal(48);try{if(!QueryInformationJobObject(job,1,accounting,48,IntPtr.Zero))throw new Exception("Job audit");result.remaining=Marshal.ReadInt32(accounting,40);}finally{Marshal.FreeHGlobal(accounting);}
   return result;
  } finally {
   if(created){TerminateProcess(pi.process,1);WaitForSingleObject(pi.process,3000);CloseHandle(pi.thread);CloseHandle(pi.process);}
   if(job!=IntPtr.Zero)CloseHandle(job);if(token!=IntPtr.Zero)CloseHandle(token);
   if(list!=IntPtr.Zero){DeleteProcThreadAttributeList(list);Marshal.FreeHGlobal(list);}
   foreach(var p in new[]{caps,sid,env})if(p!=IntPtr.Zero)Marshal.FreeHGlobal(p);
   foreach(var h in new[]{outputRead,outputWrite,errorRead,errorWrite,inputRead,inputWrite})if(h!=IntPtr.Zero)CloseHandle(h);
  }
 }
}
