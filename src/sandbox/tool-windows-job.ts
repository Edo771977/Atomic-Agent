import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { windowsSystemExecutable } from "./windows-system-executable.js";

/** Fixed system executable: neither PATH nor the command's environment selects it. */
export function powershellPath(): string {
  return join(dirname(windowsSystemExecutable("cmd.exe")), "WindowsPowerShell", "v1.0", "powershell.exe");
}
export function runWindowsProbe(script: string): string {
  return execFileSync(powershellPath(), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    { encoding: "utf8", windowsHide: true, timeout: 15_000, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PSModulePath: join(dirname(powershellPath()), "Modules") }, stdio: ["ignore", "pipe", "pipe"] });
}
export const WINDOWS_JOB_API = String.raw`
using System;
using System.Runtime.InteropServices;
public static class AtomicToolJob {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr OpenJobObject(uint access, bool inherit, string name);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, System.Text.StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct STARTUPINFO { public int cb; public string reserved,desktop,title; public int x,y,cx,cy,charsX,charsY,fill,flags; public short show,cbReserved; public IntPtr reserved2,input,output,error; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr process,thread; public int pid,tid; }
  public static int Run(string executable, string arguments) {
    STARTUPINFO si=new STARTUPINFO(); si.cb=Marshal.SizeOf(si); si.flags=0x100; si.input=GetStdHandle(-10); si.output=GetStdHandle(-11); si.error=GetStdHandle(-12);
    PROCESS_INFORMATION pi;
    if(!CreateProcess(executable,new System.Text.StringBuilder("\""+executable+"\" "+arguments),IntPtr.Zero,IntPtr.Zero,true,0x08000000,IntPtr.Zero,null,ref si,out pi)) throw new Exception("Cannot start tool runner: "+Marshal.GetLastWin32Error());
    try { WaitForSingleObject(pi.process,0xffffffff); int code; GetExitCodeProcess(pi.process,out code); return code; }
    finally { CloseHandle(pi.thread); CloseHandle(pi.process); }
  }
  [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job, int info, IntPtr buffer, int size, IntPtr returned);
  public static bool Contains(int pid, string name) {
    IntPtr j=OpenJobObject(4, false, name), p=OpenProcess(0x1000, false, pid);
    try { bool found; return j!=IntPtr.Zero && p!=IntPtr.Zero && IsProcessInJob(p,j,out found) && found; }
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
  try {
    return runWindowsProbe(`Add-Type -TypeDefinition @'\n${WINDOWS_JOB_API}\n'@\n[AtomicToolJob]::Contains(${pid}, '${job}')`).trim() === "True";
  } catch { return false; }
}
