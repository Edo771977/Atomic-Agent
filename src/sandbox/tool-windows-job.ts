import { execFileSync } from "node:child_process";
import { dirname, join, win32 } from "node:path";
import { userInfo } from "node:os";

/** Fixed system executable: neither PATH nor the command's environment selects it. */
export function powershellPath(): string {
  // Pure Node cannot query GetWindowsDirectoryW. Refuse non-default system
  // roots instead of letting a modified environment choose our identity probe.
  return win32.join("C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}
export function windowsProbeEnv(): NodeJS.ProcessEnv {
  const home = userInfo().homedir;
  const temp = win32.join(home, "AppData", "Local", "Temp");
  return { SystemRoot: "C:\\Windows", windir: "C:\\Windows", USERPROFILE: home,
    TEMP: temp, TMP: temp, PATH: "C:\\Windows\\System32", PSModulePath: join(dirname(powershellPath()), "Modules") };
}
export function runWindowsProbe(script: string): string {
  return execFileSync(powershellPath(), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    { encoding: "utf8", windowsHide: true, timeout: 15_000, maxBuffer: 8 * 1024 * 1024,
      env: windowsProbeEnv(), stdio: ["ignore", "pipe", "pipe"] });
}
export const WINDOWS_JOB_API = String.raw`
using System;
using System.Runtime.InteropServices;
public static class AtomicToolJob {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [StructLayout(LayoutKind.Sequential)] struct SECURITY_ATTRIBUTES { public int length; public IntPtr descriptor; public bool inherit; }
  [DllImport("kernel32.dll", EntryPoint="CreateJobObjectW", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateSecuredJob(ref SECURITY_ATTRIBUTES attributes, string name);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string sddl, uint revision, out IntPtr descriptor, out uint size);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);
  [StructLayout(LayoutKind.Sequential)] struct BASIC_LIMIT { public long processTime,jobTime; public uint flags; public UIntPtr minWorking,maxWorking; public uint active; public UIntPtr affinity; public uint priority,scheduling; }
  [StructLayout(LayoutKind.Sequential)] struct IO_COUNTERS { public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes; }
  [StructLayout(LayoutKind.Sequential)] struct EXTENDED_LIMIT { public BASIC_LIMIT basic; public IO_COUNTERS io; public UIntPtr processMemory,jobMemory,peakProcessMemory,peakJobMemory; }
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int info, ref EXTENDED_LIMIT limits, int size);
  public static IntPtr CreatePrivate(string name) {
    string sid=System.Security.Principal.WindowsIdentity.GetCurrent().User.Value;
    IntPtr descriptor; uint size;
    if(!ConvertStringSecurityDescriptorToSecurityDescriptor("O:"+sid+"D:P(A;;GA;;;"+sid+")(A;;GA;;;SY)(A;;GA;;;BA)",1,out descriptor,out size)) throw new Exception("Cannot secure tool job");
    try {
      SECURITY_ATTRIBUTES a=new SECURITY_ATTRIBUTES(); a.length=Marshal.SizeOf(a); a.descriptor=descriptor;
      IntPtr job=CreateSecuredJob(ref a,name); int error=Marshal.GetLastWin32Error();
      if(job==IntPtr.Zero || error==183) { if(job!=IntPtr.Zero) CloseHandle(job); throw new Exception("Tool job unavailable or already exists"); }
      EXTENDED_LIMIT limits=new EXTENDED_LIMIT(); limits.basic.flags=0x2000;
      if(!SetInformationJobObject(job,9,ref limits,Marshal.SizeOf(limits))) { CloseHandle(job); throw new Exception("Cannot enforce tool job lifetime"); }
      return job;
    } finally { LocalFree(descriptor); }
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr OpenJobObject(uint access, bool inherit, string name);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, System.Text.StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, uint flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
  [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct STARTUPINFO { public int cb; public string reserved,desktop,title; public int x,y,cx,cy,charsX,charsY,fill,flags; public short show,cbReserved; public IntPtr reserved2,input,output,error; }
  [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO startup; public IntPtr attributes; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr process,thread; public int pid,tid; }
  public static int Run(IntPtr job, string executable, string arguments) {
    STARTUPINFOEX si=new STARTUPINFOEX(); si.startup.cb=Marshal.SizeOf(si); si.startup.flags=0x100; si.startup.input=GetStdHandle(-10); si.startup.output=GetStdHandle(-11); si.startup.error=GetStdHandle(-12);
    IntPtr size=IntPtr.Zero; InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);
    if(size==IntPtr.Zero) throw new Exception("Tool job creation attributes unavailable");
    si.attributes=Marshal.AllocHGlobal(size); IntPtr jobs=Marshal.AllocHGlobal(IntPtr.Size); bool initialized=false;
    try {
      initialized=InitializeProcThreadAttributeList(si.attributes,1,0,ref size);
      if(!initialized) throw new Exception("Cannot initialize tool job attributes");
      Marshal.WriteIntPtr(jobs,job);
      // PROC_THREAD_ATTRIBUTE_JOB_LIST: assign during creation, before the
      // initial thread runs. No suspended child exists between user-mode APIs.
      if(!UpdateProcThreadAttribute(si.attributes,0,new IntPtr(0x0002000D),jobs,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero)) throw new Exception("Tool job creation-time assignment unavailable");
      PROCESS_INFORMATION pi;
      if(!CreateProcess(executable,new System.Text.StringBuilder("\""+executable+"\" "+arguments),IntPtr.Zero,IntPtr.Zero,true,0x08080000,IntPtr.Zero,null,ref si,out pi)) throw new Exception("Cannot start tool runner in job: "+Marshal.GetLastWin32Error());
      try { WaitForSingleObject(pi.process,0xffffffff); int code; GetExitCodeProcess(pi.process,out code); return code; }
      finally { CloseHandle(pi.thread); CloseHandle(pi.process); }
    }
    finally { if(initialized) DeleteProcThreadAttributeList(si.attributes); Marshal.FreeHGlobal(si.attributes); Marshal.FreeHGlobal(jobs); }
  }
  [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job, int info, IntPtr buffer, int size, IntPtr returned);
  public static bool Contains(int pid, string name) {
    IntPtr j=OpenJobObject(4, false, name), p=OpenProcess(0x1000, false, pid);
    try { bool found; if(j==IntPtr.Zero || p==IntPtr.Zero || !IsProcessInJob(p,j,out found)) throw new Exception("Tool job membership unavailable"); return found; }
    finally { if(p!=IntPtr.Zero) CloseHandle(p); if(j!=IntPtr.Zero) CloseHandle(j); }
  }
  public static int Active(IntPtr job) {
    IntPtr b=Marshal.AllocHGlobal(48);
    try { if(!QueryInformationJobObject(job,1,b,48,IntPtr.Zero)) throw new Exception("Cannot query tool job"); return Marshal.ReadInt32(b,40); }
    finally { Marshal.FreeHGlobal(b); }
  }
}`;
export function isProcessInToolJob(pid: number, job: string): boolean {
  if (!Number.isSafeInteger(pid) || !/^Local\\atag-[a-f0-9]{32}$/.test(job)) return false;
  const result = runWindowsProbe(`$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${WINDOWS_JOB_API}\n'@\n[AtomicToolJob]::Contains(${pid}, '${job}')`).trim();
  if (result !== "True" && result !== "False") throw new Error("Tool job membership is indeterminate");
  return result === "True";
}
